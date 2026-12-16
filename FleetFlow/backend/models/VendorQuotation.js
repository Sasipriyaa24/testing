const mongoose = require("mongoose");
const schema = new mongoose.Schema({
  quotationNumber: { type: String, required: true, unique: true, trim: true },
  vendor: { type: mongoose.Schema.Types.ObjectId, ref: "Vendor", required: true, index: true },
  workOrder: { type: mongoose.Schema.Types.ObjectId, ref: "MaintenanceWorkOrder", required: true, index: true },
  quotationDate: { type: Date, default: Date.now }, validUntil: { type: Date, default: null },
  description: { type: String, required: true, trim: true }, quantity: { type: Number, min: 1, default: 1 },
  unitPrice: { type: Number, min: 0, required: true }, taxAmount: { type: Number, min: 0, default: 0 },
  totalAmount: { type: Number, min: 0, required: true }, documentUrl: { type: String, trim: true, default: "" },
  status: { type: String, enum: ["RECEIVED", "SELECTED", "REJECTED", "EXPIRED"], default: "RECEIVED" },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true });
module.exports = mongoose.model("VendorQuotation", schema);
