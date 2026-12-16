const mongoose = require("mongoose");

const fuelAlertSchema = new mongoose.Schema({
  fingerprint: { type: String, required: true, unique: true, index: true },
  vehicle: { type: mongoose.Schema.Types.ObjectId, ref: "Vehicle", required: true, index: true },
  fuelExpense: { type: mongoose.Schema.Types.ObjectId, ref: "FuelExpense", required: true, index: true },
  alertType: { type: String, enum: ["LOW_EFFICIENCY", "ODOMETER_MISMATCH", "DUPLICATE_ENTRY", "HIGH_FUEL_PRICE", "HIGH_COST_PER_KM", "EXCESS_FUEL_QUANTITY"], required: true, index: true },
  severity: { type: String, enum: ["LOW", "MEDIUM", "HIGH", "URGENT"], default: "MEDIUM", index: true },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  message: { type: String, required: true, trim: true, maxlength: 1000 },
  observedValue: { type: mongoose.Schema.Types.Mixed, default: null },
  baselineValue: { type: mongoose.Schema.Types.Mixed, default: null },
  status: { type: String, enum: ["OPEN", "ACKNOWLEDGED", "RESOLVED", "DISMISSED"], default: "OPEN", index: true },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  resolutionNotes: { type: String, trim: true, maxlength: 1000, default: "" },
  resolvedAt: { type: Date, default: null },
  lastNotifiedAt: { type: Date, default: null },
}, { timestamps: true });

fuelAlertSchema.index({ status: 1, createdAt: -1 });
fuelAlertSchema.index({ vehicle: 1, status: 1, createdAt: -1 });
module.exports = mongoose.model("FuelAlert", fuelAlertSchema);
