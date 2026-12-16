const mongoose = require("mongoose");
const FuelAlert = require("../models/FuelAlert");
const FuelExpense = require("../models/FuelExpense");
const { getFuelAnalytics } = require("../services/fuelEfficiencyService");
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const validId = (id) => mongoose.Types.ObjectId.isValid(id);

async function summary(req, res) {
  try { return res.json({ success: true, ...(await getFuelAnalytics({ startDate: req.query.startDate, endDate: req.query.endDate })) }); }
  catch (error) { console.error("Fuel analytics summary error:", error); return fail(res, 500, "Unable to calculate fuel analytics."); }
}
async function vehicleDetail(req, res) {
  try {
    if (!validId(req.params.id)) return fail(res, 400, "Invalid vehicle id.");
    const rows = await FuelExpense.find({ vehicle: req.params.id }).sort({ fuelDate: -1 }).limit(100).populate("driver", "fullName").populate("trip", "tripId").lean();
    const alerts = await FuelAlert.find({ vehicle: req.params.id }).sort({ createdAt: -1 }).limit(50).lean();
    return res.json({ success: true, fuelRecords: rows, alerts });
  } catch (error) { console.error("Fuel vehicle detail error:", error); return fail(res, 500, "Unable to load vehicle fuel history."); }
}
async function listAlerts(req, res) {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page || "1", 10));
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit || "20", 10)));
    const filter = {};
    if (["OPEN", "ACKNOWLEDGED", "RESOLVED", "DISMISSED"].includes(req.query.status)) filter.status = req.query.status;
    if (["LOW", "MEDIUM", "HIGH", "URGENT"].includes(req.query.severity)) filter.severity = req.query.severity;
    if (req.query.vehicle && validId(req.query.vehicle)) filter.vehicle = req.query.vehicle;
    if (req.query.startDate || req.query.endDate) { filter.createdAt = {}; if (req.query.startDate) filter.createdAt.$gte = new Date(`${req.query.startDate}T00:00:00.000`); if (req.query.endDate) filter.createdAt.$lte = new Date(`${req.query.endDate}T23:59:59.999`); }
    const [alerts, total] = await Promise.all([FuelAlert.find(filter).populate("vehicle", "registrationNumber vehicleNumber").populate("fuelExpense", "fuelNumber fuelDate litres pricePerLitre totalAmount odometer receiptNumber").populate("assignedTo", "fullName email").sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), FuelAlert.countDocuments(filter)]);
    return res.json({ success: true, alerts, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (error) { console.error("Fuel alerts error:", error); return fail(res, 500, "Unable to load fuel alerts."); }
}
async function updateAlertStatus(req, res) {
  try {
    if (!validId(req.params.id)) return fail(res, 400, "Invalid fuel alert id.");
    const status = String(req.body.status || "").toUpperCase();
    if (!["ACKNOWLEDGED", "RESOLVED", "DISMISSED", "OPEN"].includes(status)) return fail(res, 400, "Invalid alert status.");
    const alert = await FuelAlert.findById(req.params.id);
    if (!alert) return fail(res, 404, "Fuel alert not found.");
    alert.status = status;
    if (status === "RESOLVED" || status === "DISMISSED") alert.resolvedAt = new Date(); else alert.resolvedAt = null;
    if (req.body.resolutionNotes != null) alert.resolutionNotes = String(req.body.resolutionNotes).slice(0, 1000);
    alert.assignedTo = req.user._id;
    await alert.save();
    return res.json({ success: true, alert, message: "Fuel alert updated." });
  } catch (error) { console.error("Fuel alert update error:", error); return fail(res, 500, "Unable to update fuel alert."); }
}
module.exports = { summary, vehicleDetail, listAlerts, updateAlertStatus };
