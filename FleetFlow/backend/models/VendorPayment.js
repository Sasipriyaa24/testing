const mongoose = require("mongoose");
const schema = new mongoose.Schema({
  expense: { type: mongoose.Schema.Types.ObjectId, ref: "VendorExpense", required: true, index: true },
  vendor: { type: mongoose.Schema.Types.ObjectId, ref: "Vendor", required: true, index: true },
  paymentDate: { type: Date, default: Date.now }, amount: { type: Number, min: 0.01, required: true },
  method: { type: String, enum: ["BANK_TRANSFER", "UPI", "CHEQUE", "CASH", "OTHER"], default: "BANK_TRANSFER" },
  transactionReference: { type: String, trim: true, default: "" }, proofUrl: { type: String, trim: true, default: "" },
  notes: { type: String, trim: true, default: "" }, recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true });
module.exports = mongoose.model("VendorPayment", schema);
