const mongoose = require("mongoose");
const shiftSchema = new mongoose.Schema({
  driver: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  shiftDate: { type: String, required: true, index: true },
  startTime: { type: String, required: true },
  endTime: { type: String, required: true },
  shiftType: { type: String, enum: ["MORNING", "EVENING", "NIGHT", "GENERAL"], default: "GENERAL" },
  status: { type: String, enum: ["SCHEDULED", "COMPLETED", "CANCELLED"], default: "SCHEDULED", index: true },
  notes: { type: String, trim: true, maxlength: 500, default: "" },
  assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }
}, { timestamps: true });
shiftSchema.index({ driver: 1, shiftDate: 1, startTime: 1 });
module.exports = mongoose.model("DriverShift", shiftSchema);
