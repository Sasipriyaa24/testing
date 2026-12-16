const mongoose = require("mongoose");
const attendanceSchema = new mongoose.Schema({
  driver: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  workDate: { type: String, required: true },
  checkIn: { type: Date, default: null },
  checkOut: { type: Date, default: null },
  status: { type: String, enum: ["PRESENT", "LATE", "ABSENT", "HALF_DAY", "ON_LEAVE"], default: "PRESENT" },
  notes: { type: String, trim: true, maxlength: 500, default: "" },
  markedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }
}, { timestamps: true });
attendanceSchema.index({ driver: 1, workDate: 1 }, { unique: true });
module.exports = mongoose.model("Attendance", attendanceSchema);
