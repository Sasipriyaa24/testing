const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  vehicle: { type: mongoose.Schema.Types.ObjectId, ref: "Vehicle", required: true, index: true },
  fingerprint: { type: String, required: true, index: true },
  alertType: { type: String, enum: ["SERVICE_DUE", "SERVICE_OVERDUE", "RECURRING_FAULT", "SAFETY_DEFECT", "HIGH_REPAIR_COST"], required: true, index: true },
  severity: { type: String, enum: ["LOW", "MEDIUM", "HIGH", "CRITICAL"], default: "MEDIUM", index: true },
  riskScore: { type: Number, min: 0, max: 100, default: 0 },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  reason: { type: String, required: true, trim: true, maxlength: 1000 },
  recommendation: { type: String, required: true, trim: true, maxlength: 1000 },
  sourceRecords: [{ type: mongoose.Schema.Types.ObjectId }],
  status: { type: String, enum: ["NEW", "ACKNOWLEDGED", "RESOLVED", "DISMISSED"], default: "NEW", index: true },
  firstDetectedAt: { type: Date, default: Date.now },
  lastEvaluatedAt: { type: Date, default: Date.now },
  resolvedAt: { type: Date, default: null },
  acknowledgedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
}, { timestamps: true });

schema.index({ vehicle: 1, fingerprint: 1, status: 1 });
schema.index({ status: 1, severity: 1, lastEvaluatedAt: -1 });
module.exports = mongoose.model("PredictiveMaintenanceAlert", schema);
