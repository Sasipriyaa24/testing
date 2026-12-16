const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  token: { type: String, required: true, unique: true, index: true },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  invoice: { type: mongoose.Schema.Types.ObjectId, ref: "Invoice", required: true, index: true },
  amount: { type: Number, required: true, min: 0.01 },
  invoiceNumber: { type: String, required: true },
  status: { type: String, enum: ["CREATED", "SUCCEEDED", "FAILED", "SUBMITTED", "EXPIRED"], default: "CREATED", index: true },
  testReference: { type: String, default: "", trim: true },
  payment: { type: mongoose.Schema.Types.ObjectId, ref: "Payment", default: null },
  expiresAt: { type: Date, required: true, index: true },
  simulatedAt: { type: Date, default: null },
}, { timestamps: true });

schema.index({ expiresAt: 1 }, { expireAfterSeconds: 86400 });
module.exports = mongoose.model("UpiQrTestSession", schema);
