const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  expenseNumber: { type: String, required: true, unique: true, index: true, trim: true },
  category: { type: String, required: true, enum: ["FUEL", "TOLL", "MAINTENANCE", "REPAIR", "TYRE", "INSURANCE", "PERMIT", "PARKING", "DRIVER_ALLOWANCE", "SALARY", "OFFICE", "TRIP", "OTHER"], index: true },
  description: { type: String, required: true, trim: true, maxlength: 500 },
  amount: { type: Number, required: true, min: 0.01 },
  expenseDate: { type: Date, required: true, index: true },
  vehicle: { type: mongoose.Schema.Types.ObjectId, ref: "Vehicle", default: null, index: true },
  driver: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
  trip: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", default: null, index: true },
  vendor: { type: String, trim: true, default: "" },
  paymentMethod: { type: String, enum: ["CASH", "BANK_TRANSFER", "UPI", "CARD", "CHEQUE", "OTHER"], default: "OTHER" },
  status: { type: String, enum: ["PENDING", "APPROVED", "REJECTED", "PAID"], default: "PENDING", index: true },
  receiptNumber: { type: String, trim: true, default: "" },
  notes: { type: String, trim: true, default: "" },
  proof: {
    storagePath: { type: String, trim: true, default: "" },
    originalName: { type: String, trim: true, default: "" },
    mimeType: { type: String, trim: true, default: "" },
    size: { type: Number, min: 0, default: 0 },
    uploadedAt: { type: Date, default: null },
  },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  approvedAt: { type: Date, default: null },
  rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  rejectedAt: { type: Date, default: null },
  rejectionReason: { type: String, trim: true, maxlength: 500, default: "" },
  paidAt: { type: Date, default: null },
}, { timestamps: true });

schema.index({ status: 1, expenseDate: -1 });
schema.index({ expenseDate: -1, status: 1 });
schema.index({ vehicle: 1, expenseDate: -1 });
schema.index({ createdAt: -1 });

module.exports = mongoose.model("Expense", schema);
