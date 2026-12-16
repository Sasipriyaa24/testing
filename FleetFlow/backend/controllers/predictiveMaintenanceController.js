const PredictiveMaintenanceAlert = require("../models/PredictiveMaintenanceAlert");
const { evaluatePredictiveMaintenance } = require("../services/predictiveMaintenanceService");

async function list(req, res) {
  try {
    const filter = {};
    if (req.query.status && req.query.status !== "ALL") filter.status = req.query.status;
    if (req.query.severity && req.query.severity !== "ALL") filter.severity = req.query.severity;
    const alerts = await PredictiveMaintenanceAlert.find(filter)
      .populate("vehicle", "registrationNumber vehicleNumber vehicleType make model currentOdometer status safetyHold")
      .sort({ riskScore: -1, lastEvaluatedAt: -1 }).limit(500).lean();
    const active = alerts.filter(a => ["NEW", "ACKNOWLEDGED"].includes(a.status));
    const stats = {
      total: active.length,
      critical: active.filter(a => a.severity === "CRITICAL").length,
      high: active.filter(a => a.severity === "HIGH").length,
      service: active.filter(a => ["SERVICE_DUE", "SERVICE_OVERDUE"].includes(a.alertType)).length,
      recurringFaults: active.filter(a => a.alertType === "RECURRING_FAULT").length,
    };
    res.json({ success: true, alerts, stats });
  } catch (error) {
    console.error("Predictive maintenance list failed:", error);
    res.status(500).json({ success: false, message: "Could not load predictive maintenance alerts." });
  }
}

async function run(req, res) {
  try {
    const result = await evaluatePredictiveMaintenance({ io: req.app.get("io"), notify: true });
    res.json({ success: true, message: `Evaluated ${result.evaluatedVehicles} vehicles.`, evaluatedVehicles: result.evaluatedVehicles, findings: result.findings, alerts: result.alerts, stats: { total: result.alerts.length, critical: result.alerts.filter(a => a.severity === "CRITICAL").length, high: result.alerts.filter(a => a.severity === "HIGH").length } });
  } catch (error) {
    console.error("Predictive maintenance evaluation failed:", error);
    res.status(500).json({ success: false, message: "Predictive maintenance evaluation failed. Check backend logs." });
  }
}

async function updateStatus(req, res) {
  try {
    const { status } = req.body || {};
    if (!["ACKNOWLEDGED", "RESOLVED", "DISMISSED", "NEW"].includes(status)) return res.status(400).json({ success: false, message: "Invalid alert status." });
    const alert = await PredictiveMaintenanceAlert.findById(req.params.id);
    if (!alert) return res.status(404).json({ success: false, message: "Predictive maintenance alert not found." });
    alert.status = status;
    alert.acknowledgedBy = status === "ACKNOWLEDGED" ? req.user._id : alert.acknowledgedBy;
    alert.resolvedAt = ["RESOLVED", "DISMISSED"].includes(status) ? new Date() : null;
    await alert.save();
    res.json({ success: true, alert });
  } catch (error) {
    console.error("Predictive maintenance alert update failed:", error);
    res.status(500).json({ success: false, message: "Could not update alert." });
  }
}

module.exports = { list, run, updateStatus };
