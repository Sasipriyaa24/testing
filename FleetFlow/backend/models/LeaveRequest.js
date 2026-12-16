const mongoose = require("mongoose");
const leaveSchema = new mongoose.Schema({
  driver: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  startDate: { type: String, required: true },
  endDate: { type: String, required: true },
  leaveType: { type: String, enum: ["SICK", "CASUAL", "EMERGENCY", "OTHER"], required: true },
  reason: { type: String, required: true, trim: true, maxlength: 1000 },
  status: { type: String, enum: ["PENDING", "APPROVED", "REJECTED", "CANCELLED"], default: "PENDING", index: true },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  reviewedAt: { type: Date, default: null },
  reviewComment: { type: String, trim: true, maxlength: 1000, default: "" }
}, { timestamps: true });
leaveSchema.index({ driver: 1, startDate: 1, endDate: 1, status: 1 });
module.exports = mongoose.model("LeaveRequest", leaveSchema);
