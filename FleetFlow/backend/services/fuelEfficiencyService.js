const FuelExpense = require("../models/FuelExpense");
const Expense = require("../models/Expense");
const Vehicle = require("../models/Vehicle");
const FuelAlert = require("../models/FuelAlert");
const { notifyRoles } = require("./notificationService");

const finite = (v) => Number.isFinite(Number(v));
const num = (v) => (finite(v) ? Number(v) : 0);
const median = (values) => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const round = (v) => v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100;
const efficiencyDropThreshold = Math.max(0, Number(process.env.FUEL_EFFICIENCY_DROP_PERCENT || 20)) / 100;
const fuelPriceIncreaseThreshold = Math.max(0, Number(process.env.FUEL_PRICE_INCREASE_PERCENT || 15)) / 100;
const costPerKmIncreaseThreshold = Math.max(0, Number(process.env.FUEL_COST_PER_KM_INCREASE_PERCENT || 25)) / 100;

function buildIntervals(rows) {
  const ordered = [...rows].sort((a, b) => new Date(a.fuelDate) - new Date(b.fuelDate));
  const intervals = [];
  let previous = null;
  for (const row of ordered) {
    const odo = row.odometer == null ? null : num(row.odometer);
    if (previous && odo != null && previous.odometer != null && odo > previous.odometer && num(row.litres) > 0) {
      const distanceKm = odo - previous.odometer;
      intervals.push({ fuelExpense: row, distanceKm, litres: num(row.litres), fuelCost: num(row.totalAmount), kmPerLitre: distanceKm / num(row.litres), costPerKm: num(row.totalAmount) / distanceKm });
    }
    if (odo != null && odo >= 0) previous = { odometer: odo, fuelDate: row.fuelDate, _id: row._id };
  }
  return intervals;
}

async function analyzeFuelRecord(fuel, io) {
  if (!fuel?.vehicle || !fuel?._id) return [];
  const vehicle = await Vehicle.findById(fuel.vehicle).select("registrationNumber vehicleNumber capacity fuelEfficiencyKmPerUnit fuelCostPerUnit").lean();
  if (!vehicle) return [];
  const current = fuel.toObject?.() || fuel;
  const history = await FuelExpense.find({ vehicle: fuel.vehicle, fuelDate: { $lte: new Date(current.fuelDate) } }).sort({ fuelDate: -1, _id: -1 }).limit(200).lean();
  history.reverse();
  if (!history.some((x) => String(x._id) === String(current._id))) history.push(current);
  history.sort((a, b) => new Date(a.fuelDate) - new Date(b.fuelDate) || String(a._id).localeCompare(String(b._id)));
  const currentIndex = history.findIndex((x) => String(x._id) === String(current._id));
  const previous = currentIndex > 0 ? history[currentIndex - 1] : null;
  const previousRows = currentIndex >= 0 ? history.slice(0, currentIndex) : history.filter((x) => new Date(x.fuelDate) < new Date(current.fuelDate));
  const intervals = buildIntervals(previousRows);
  const baselineEfficiency = median(intervals.slice(-10).map((x) => x.kmPerLitre));
  const baselineCostPerKm = median(intervals.slice(-10).map((x) => x.costPerKm));
  const previousPrices = previousRows.slice(-10).map((x) => num(x.pricePerLitre)).filter((x) => x > 0);
  const baselinePrice = median(previousPrices);
  const findings = [];
  const add = (type, severity, title, message, observedValue = null, baselineValue = null) => findings.push({ type, severity, title, message, observedValue, baselineValue });

  if (previous && current.odometer != null && previous.odometer != null && num(current.odometer) < num(previous.odometer)) {
    add("ODOMETER_MISMATCH", "HIGH", "Odometer reading decreased", `Vehicle ${vehicle.registrationNumber || vehicle.vehicleNumber || "vehicle"} has odometer ${num(current.odometer)} km, lower than its previous reading of ${num(previous.odometer)} km. Verify the entry.`, num(current.odometer), num(previous.odometer));
  }

  const receipt = String(current.receiptNumber || "").trim().toLowerCase();
  if (receipt) {
    const duplicate = await FuelExpense.findOne({ _id: { $ne: current._id }, vehicle: current.vehicle, receiptNumber: new RegExp(`^${receipt.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") }).select("_id fuelNumber fuelDate").lean();
    if (duplicate) add("DUPLICATE_ENTRY", "HIGH", "Possible duplicate fuel receipt", `Receipt ${current.receiptNumber} matches another fuel record for this vehicle. Review both transactions before taking action.`, String(current.receiptNumber), String(duplicate.fuelNumber || duplicate._id));
  }

  if (baselinePrice != null && num(current.pricePerLitre) > baselinePrice * (1 + fuelPriceIncreaseThreshold)) {
    add("HIGH_FUEL_PRICE", "MEDIUM", "Fuel price is unusually high", `Recorded price ₹${num(current.pricePerLitre).toFixed(2)}/L is more than ${Math.round(fuelPriceIncreaseThreshold * 100)}% above this vehicle's recent recorded median of ₹${baselinePrice.toFixed(2)}/L. Check the receipt and fuel station.`, num(current.pricePerLitre), round(baselinePrice));
  }

  if (previous && current.odometer != null && previous.odometer != null && num(current.odometer) > num(previous.odometer) && num(current.litres) > 0) {
    const distance = num(current.odometer) - num(previous.odometer);
    const efficiency = distance / num(current.litres);
    const costPerKm = num(current.totalAmount) / distance;
    if (baselineEfficiency != null && intervals.length >= 3 && efficiency < baselineEfficiency * (1 - efficiencyDropThreshold)) {
      add("LOW_EFFICIENCY", "HIGH", "Fuel efficiency dropped", `Calculated efficiency is ${efficiency.toFixed(2)} km/L, more than ${Math.round(efficiencyDropThreshold * 100)}% below the historical median of ${baselineEfficiency.toFixed(2)} km/L. Verify trip distance, fuel quantity and vehicle condition.`, round(efficiency), round(baselineEfficiency));
    }
    if (baselineCostPerKm != null && intervals.length >= 3 && costPerKm > baselineCostPerKm * (1 + costPerKmIncreaseThreshold)) {
      add("HIGH_COST_PER_KM", "MEDIUM", "Fuel cost per kilometre increased", `Calculated fuel cost is ₹${costPerKm.toFixed(2)}/km, more than ${Math.round(costPerKmIncreaseThreshold * 100)}% above the historical median of ₹${baselineCostPerKm.toFixed(2)}/km.`, round(costPerKm), round(baselineCostPerKm));
    }
  }

  // Vehicle.capacity is passenger/payload capacity in this project, not tank capacity.
  // Do not use it to claim that a fuel purchase exceeds tank capacity.
  for (const finding of findings) {
    const fingerprint = `${current._id}:${finding.type}`;
    const existing = await FuelAlert.findOne({ fingerprint }).lean();
    if (existing && ["OPEN", "ACKNOWLEDGED"].includes(existing.status)) continue;
    const alert = await FuelAlert.findOneAndUpdate(
      { fingerprint },
      { $set: { vehicle: current.vehicle, fuelExpense: current._id, alertType: finding.type, severity: finding.severity, title: finding.title, message: finding.message, observedValue: finding.observedValue, baselineValue: finding.baselineValue, status: "OPEN", resolutionNotes: "", resolvedAt: null, lastNotifiedAt: new Date() }, $setOnInsert: { fingerprint } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    const vehicleLabel = vehicle.registrationNumber || vehicle.vehicleNumber || String(vehicle._id);
    await notifyRoles({
      io,
      roles: ["FLEET_MANAGER", "SUPER_ADMIN"],
      type: `FUEL_ALERT_${finding.type}`,
      title: finding.title,
      message: `${vehicleLabel}: ${finding.message}`,
      link: "/fleet-manager",
      data: { fuelAlertId: String(alert._id), vehicleId: String(vehicle._id), fuelExpenseId: String(current._id), alertType: finding.type },
      priority: finding.severity === "URGENT" ? "URGENT" : finding.severity === "HIGH" ? "HIGH" : "NORMAL",
    });
  }
  return findings;
}

async function getFuelAnalytics({ startDate, endDate } = {}) {
  const match = {};
  if (startDate || endDate) {
    match.fuelDate = {};
    if (startDate) match.fuelDate.$gte = new Date(`${startDate}T00:00:00.000`);
    if (endDate) match.fuelDate.$lte = new Date(`${endDate}T23:59:59.999`);
  }
  const legacyMatch = { category: "FUEL" };
  if (startDate || endDate) {
    legacyMatch.expenseDate = {};
    if (startDate) legacyMatch.expenseDate.$gte = new Date(`${startDate}T00:00:00.000`);
    if (endDate) legacyMatch.expenseDate.$lte = new Date(`${endDate}T23:59:59.999`);
  }
  const [vehicles, fuelRows, legacyFuelSpend, alertCounts] = await Promise.all([
    Vehicle.find({}).select("registrationNumber vehicleNumber vehicleType fuelType fuelEfficiencyKmPerUnit").lean(),
    FuelExpense.find(match).sort({ vehicle: 1, fuelDate: 1 }).limit(10000).lean(),
    Expense.aggregate([{ $match: legacyMatch }, { $group: { _id: "$vehicle", fuelCost: { $sum: "$amount" } } }]),
    FuelAlert.aggregate([{ $match: { status: { $in: ["OPEN", "ACKNOWLEDGED"] } } }, { $group: { _id: "$severity", count: { $sum: 1 } } }]),
  ]);
  const grouped = new Map();
  for (const row of fuelRows) {
    const key = String(row.vehicle);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(row);
  }
  const legacySpendByVehicle = new Map(legacyFuelSpend.map((row) => [String(row._id || "unknown"), num(row.fuelCost)]));
  const byVehicle = vehicles.map((vehicle) => {
    const rows = grouped.get(String(vehicle._id)) || [];
    const intervals = buildIntervals(rows);
    const distanceKm = intervals.reduce((sum, item) => sum + item.distanceKm, 0);
    const litres = intervals.reduce((sum, item) => sum + item.litres, 0);
    const nativeFuelCost = rows.reduce((sum, item) => sum + num(item.totalAmount), 0);
    const fuelCost = nativeFuelCost + (legacySpendByVehicle.get(String(vehicle._id)) || 0);
    const intervalFuelCost = intervals.reduce((sum, item) => sum + item.fuelCost, 0);
    return { vehicleId: String(vehicle._id), registrationNumber: vehicle.registrationNumber || vehicle.vehicleNumber || "—", vehicleType: vehicle.vehicleType || "—", fuelType: vehicle.fuelType || "—", distanceKm: round(distanceKm) || 0, litres: round(litres) || 0, fuelCost: round(fuelCost) || 0, intervalFuelCost: round(intervalFuelCost) || 0, kmPerLitre: litres > 0 ? round(distanceKm / litres) : null, fuelCostPerKm: distanceKm > 0 ? round(intervalFuelCost / distanceKm) : null, intervals: intervals.length, configuredEfficiency: num(vehicle.fuelEfficiencyKmPerUnit) || null };
  }).sort((a, b) => (b.fuelCostPerKm || 0) - (a.fuelCostPerKm || 0));
  const summary = byVehicle.reduce((s, v) => ({ distanceKm: s.distanceKm + v.distanceKm, litres: s.litres + v.litres, fuelCost: s.fuelCost + v.fuelCost, intervalFuelCost: s.intervalFuelCost + (v.intervalFuelCost || 0) }), { distanceKm: 0, litres: 0, fuelCost: 0, intervalFuelCost: 0 });
  const openAlerts = alertCounts.reduce((sum, item) => sum + item.count, 0);
  return { summary: { ...summary, kmPerLitre: summary.litres > 0 ? round(summary.distanceKm / summary.litres) : null, fuelCostPerKm: summary.distanceKm > 0 ? round(summary.intervalFuelCost / summary.distanceKm) : null, openAlerts, alertsBySeverity: Object.fromEntries(alertCounts.map((x) => [x._id, x.count])) }, vehicles: byVehicle };
}

module.exports = { analyzeFuelRecord, getFuelAnalytics, round };
