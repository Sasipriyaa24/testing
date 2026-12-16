const Vehicle = require("../models/Vehicle");
const MaintenanceSchedule = require("../models/MaintenanceSchedule");
const MaintenanceRecord = require("../models/MaintenanceRecord");
const MaintenanceWorkOrder = require("../models/MaintenanceWorkOrder");
const VehicleIssue = require("../models/VehicleIssue");
const VehicleInspection = require("../models/VehicleInspection");
const PredictiveMaintenanceAlert = require("../models/PredictiveMaintenanceAlert");
const { notifyRoles } = require("./notificationService");

const DAY_MS = 24 * 60 * 60 * 1000;
const clamp = n => Math.max(0, Math.min(100, Math.round(n)));
const id = value => String(value?._id || value || "");

function severityFor(score, forcedCritical = false) {
  if (forcedCritical) return "CRITICAL";
  if (score >= 80) return "CRITICAL";
  if (score >= 60) return "HIGH";
  if (score >= 30) return "MEDIUM";
  return "LOW";
}

async function createOrUpdateAlert({ vehicle, alertType, severity, riskScore, title, reason, recommendation, sourceRecords = [], io, notify = true }) {
  const fingerprint = `${id(vehicle)}:${alertType}:${sourceRecords.map(id).sort().join(",") || "vehicle"}`;
  let alert = await PredictiveMaintenanceAlert.findOne({ vehicle: vehicle._id, fingerprint, status: { $in: ["NEW", "ACKNOWLEDGED"] } });
  const isNew = !alert;
  if (!alert) alert = new PredictiveMaintenanceAlert({ vehicle: vehicle._id, fingerprint, alertType, firstDetectedAt: new Date() });
  alert.severity = severity;
  alert.riskScore = clamp(riskScore);
  alert.title = title;
  alert.reason = reason;
  alert.recommendation = recommendation;
  alert.sourceRecords = sourceRecords.map(x => x?._id || x).filter(Boolean);
  alert.lastEvaluatedAt = new Date();
  alert.resolvedAt = null;
  await alert.save();
  if (notify && isNew) {
    const priority = severity === "CRITICAL" ? "URGENT" : severity === "HIGH" ? "HIGH" : "NORMAL";
    await notifyRoles({ io, roles: ["MAINTENANCE_MANAGER"], type: "MAINTENANCE_PREDICTIVE_ALERT", title: `Predictive maintenance: ${title}`, message: `${vehicle.registrationNumber || vehicle.vehicleNumber || "Vehicle"}: ${reason}`.slice(0, 490), link: "/maintenance/predictive", data: { alertId: String(alert._id), vehicleId: String(vehicle._id), alertType, severity, riskScore: clamp(riskScore) }, priority });
  }
  return alert;
}

async function evaluatePredictiveMaintenance({ io, notify = true } = {}) {
  const now = new Date();
  const lookback = new Date(now.getTime() - 90 * DAY_MS);
  const vehicles = await Vehicle.find({ status: { $ne: "INACTIVE" } }).select("_id registrationNumber vehicleNumber currentOdometer status safetyHold safetyHoldReason").lean();
  let createdOrUpdated = 0;
  const activeFingerprints = new Set();

  for (const vehicle of vehicles) {
    const [schedules, issues, records, workOrders, inspections] = await Promise.all([
      MaintenanceSchedule.find({ vehicle: vehicle._id, status: { $ne: "COMPLETED" } }).sort({ nextServiceDate: 1 }).lean(),
      VehicleIssue.find({ vehicle: vehicle._id, reportedAt: { $gte: lookback } }).sort({ reportedAt: -1 }).lean(),
      MaintenanceRecord.find({ vehicle: vehicle._id, completionDate: { $gte: lookback } }).select("_id workOrder totalCost completionDate serviceType description").lean(),
      MaintenanceWorkOrder.find({ vehicle: vehicle._id, createdAt: { $gte: lookback }, status: { $ne: "CANCELLED" } }).select("_id totalCost status maintenanceType description priority createdAt").lean(),
      VehicleInspection.find({ vehicle: vehicle._id, submittedAt: { $gte: lookback }, overallStatus: { $in: ["DEFECTS_FOUND", "SAFETY_HOLD"] } }).select("_id defects overallStatus submittedAt").lean(),
    ]);

    const findings = [];
    let servicePoints = 0;
    for (const schedule of schedules) {
      const dateDue = schedule.nextServiceDate ? new Date(schedule.nextServiceDate) : null;
      const kmDue = Number.isFinite(Number(schedule.nextServiceOdometer)) && schedule.nextServiceOdometer != null ? Number(schedule.nextServiceOdometer) : null;
      const km = Number(vehicle.currentOdometer || 0);
      const overdueDate = dateDue && dateDue.getTime() < now.getTime();
      const overdueKm = kmDue != null && km >= kmDue;
      const dueSoonDate = dateDue && dateDue.getTime() <= now.getTime() + 7 * DAY_MS;
      const dueSoonKm = kmDue != null && kmDue - km <= 500 && kmDue - km >= 0;
      if (overdueDate || overdueKm) {
        servicePoints = Math.max(servicePoints, 30);
        findings.push({ alertType: "SERVICE_OVERDUE", severity: "HIGH", points: 30, title: `${schedule.serviceType} overdue`, reason: `${overdueDate ? `Service date ${dateDue.toLocaleDateString()} has passed` : ""}${overdueDate && overdueKm ? " and " : ""}${overdueKm ? `odometer ${km.toLocaleString()} km has reached the ${kmDue.toLocaleString()} km service threshold` : ""}.`, recommendation: "Schedule the service as soon as practical and update the schedule after completion.", sources: [schedule._id] });
      } else if (dueSoonDate || dueSoonKm) {
        servicePoints = Math.max(servicePoints, 15);
        findings.push({ alertType: "SERVICE_DUE", severity: "MEDIUM", points: 15, title: `${schedule.serviceType} due soon`, reason: `${dueSoonDate ? `Scheduled for ${dateDue.toLocaleDateString()}` : ""}${dueSoonDate && dueSoonKm ? "; " : ""}${dueSoonKm ? `${Math.max(0, kmDue - km).toLocaleString()} km remaining` : ""}.`, recommendation: "Plan a workshop slot and confirm parts and mechanic availability.", sources: [schedule._id] });
      }
    }

    const grouped = {};
    for (const issue of issues) {
      const type = String(issue.issueType || "OTHER").toUpperCase();
      grouped[type] ||= [];
      grouped[type].push(issue);
    }
    for (const [type, group] of Object.entries(grouped)) {
      const unresolved = group.filter(x => !["RESOLVED", "CLOSED"].includes(x.status));
      const critical = group.some(x => x.severity === "CRITICAL" && !["RESOLVED", "CLOSED"].includes(x.status));
      if (group.length >= 3 || unresolved.length >= 2) {
        findings.push({ alertType: "RECURRING_FAULT", severity: critical ? "CRITICAL" : "HIGH", points: critical ? 30 : 25, title: `Repeated ${type.toLowerCase()} faults`, reason: `${group.length} ${type.toLowerCase()} fault reports were recorded in the last 90 days; ${unresolved.length} remain unresolved.`, recommendation: "Inspect the root cause, review previous repairs, and avoid treating each occurrence as an unrelated fault.", sources: group.slice(0, 10).map(x => x._id), forceCritical: critical });
      }
    }

    const safetyDefects = inspections.flatMap(item => (item.defects || []).filter(d => ["HIGH", "CRITICAL"].includes(d.severity)).map(d => ({ inspection: item, defect: d })));
    const unresolvedSafetyIssues = issues.filter(x => ["HIGH", "CRITICAL"].includes(x.severity) && !["RESOLVED", "CLOSED"].includes(x.status));
    if (safetyDefects.length || unresolvedSafetyIssues.length || vehicle.safetyHold) {
      const critical = vehicle.safetyHold || safetyDefects.some(x => x.defect.severity === "CRITICAL") || unresolvedSafetyIssues.some(x => x.severity === "CRITICAL");
      const sources = [...safetyDefects.map(x => x.inspection._id), ...unresolvedSafetyIssues.map(x => x._id)];
      findings.push({ alertType: "SAFETY_DEFECT", severity: critical ? "CRITICAL" : "HIGH", points: 25, title: "Safety defect requires review", reason: vehicle.safetyHold ? `Vehicle is on safety hold: ${vehicle.safetyHoldReason || "reason recorded in vehicle file"}.` : `${safetyDefects.length} high/critical inspection defect(s) and ${unresolvedSafetyIssues.length} unresolved high/critical issue(s) need review.`, recommendation: "Review the defect and existing safety-hold workflow before returning the vehicle to service.", sources: sources.slice(0, 10), forceCritical: critical });
    }

    const repairCosts = [...records.map(x => Number(x.totalCost || 0)), ...workOrders.filter(x => x.status === "COMPLETED").map(x => Number(x.totalCost || 0))].filter(x => x > 0);
    const totalSpend = repairCosts.reduce((sum, cost) => sum + cost, 0);
    // Require multiple records before treating spend as an anomaly; avoid double-counting a work order and its matching record.
    const costEntries = [...records.map(x => ({ id: x._id, cost: Number(x.totalCost || 0), date: x.completionDate })), ...workOrders.filter(x => x.status === "COMPLETED" && !records.some(r => String(r.workOrder) === String(x._id))).map(x => ({ id: x._id, cost: Number(x.totalCost || 0), date: x.createdAt }))].filter(x => x.cost > 0);
    const historical = costEntries.filter(x => new Date(x.date || now) < new Date(now.getTime() - 30 * DAY_MS));
    const recent = costEntries.filter(x => new Date(x.date || now) >= new Date(now.getTime() - 30 * DAY_MS));
    if (costEntries.length >= 3 && historical.length >= 2 && recent.length && recent.reduce((s, x) => s + x.cost, 0) >= (historical.reduce((s, x) => s + x.cost, 0) / historical.length) * 1.5) {
      findings.push({ alertType: "HIGH_REPAIR_COST", severity: "MEDIUM", points: 15, title: "Repair spending unusually high", reason: `Recent 30-day repair spend is ${recent.reduce((s, x) => s + x.cost, 0).toLocaleString()} versus historical average repair cost of ${(historical.reduce((s, x) => s + x.cost, 0) / historical.length).toLocaleString()}.`, recommendation: "Review invoices, recurring repairs, parts and labour charges, and compare against similar vehicles before deciding on action.", sources: costEntries.map(x => x.id).slice(0, 10) });
    }

    const totalScore = clamp(Math.min(30, servicePoints) + Math.min(30, findings.filter(x => x.alertType === "RECURRING_FAULT").reduce((m, x) => Math.max(m, x.points), 0)) + Math.min(25, findings.filter(x => x.alertType === "SAFETY_DEFECT").reduce((m, x) => Math.max(m, x.points), 0)) + Math.min(15, findings.filter(x => x.alertType === "HIGH_REPAIR_COST").reduce((m, x) => Math.max(m, x.points), 0)));
    for (const finding of findings) {
      const score = clamp(finding.points + Math.max(0, totalScore - finding.points) * 0.35);
      const alert = await createOrUpdateAlert({ vehicle, alertType: finding.alertType, severity: finding.severity || severityFor(score, finding.forceCritical), riskScore: Math.max(score, totalScore), title: finding.title, reason: finding.reason, recommendation: finding.recommendation, sourceRecords: finding.sources, io, notify });
      activeFingerprints.add(alert.fingerprint);
      createdOrUpdated++;
    }
  }

  // Resolve only automatically generated alerts no longer present in current evaluation.
  await PredictiveMaintenanceAlert.updateMany({ status: { $in: ["NEW", "ACKNOWLEDGED"] }, lastEvaluatedAt: { $lt: new Date(now.getTime() - 60 * 1000) }, fingerprint: { $exists: true } }, { $set: { status: "RESOLVED", resolvedAt: now } });
  const alerts = await PredictiveMaintenanceAlert.find({ status: { $in: ["NEW", "ACKNOWLEDGED"] } }).populate("vehicle", "registrationNumber vehicleNumber currentOdometer status safetyHold").sort({ riskScore: -1, lastEvaluatedAt: -1 }).lean();
  const vehicleScores = new Map();
  for (const alert of alerts) {
    const key = id(alert.vehicle);
    vehicleScores.set(key, Math.max(vehicleScores.get(key) || 0, alert.riskScore || 0));
  }
  return { evaluatedVehicles: vehicles.length, findings: createdOrUpdated, alerts, riskByVehicle: Object.fromEntries(vehicleScores) };
}

module.exports = { evaluatePredictiveMaintenance };
