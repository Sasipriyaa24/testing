const mongoose = require("mongoose");
const schema = new mongoose.Schema({
  poNumber: { type: String, required: true, unique: true, trim: true },
  vendor: { type: mongoose.Schema.Types.ObjectId, ref: "Vendor", required: true, index: true },
  workOrder: { type: mongoose.Schema.Types.ObjectId, ref: "MaintenanceWorkOrder", required: true, index: true },
  quotation: { type: mongoose.Schema.Types.ObjectId, ref: "VendorQuotation", default: null },
  orderDate: { type: Date, default: Date.now }, expectedDeliveryDate: { type: Date, default: null },
  description: { type: String, required: true, trim: true }, totalAmount: { type: Number, min: 0, required: true },
  status: { type: String, enum: ["DRAFT", "PENDING_APPROVAL", "APPROVED", "PARTIALLY_RECEIVED", "COMPLETED", "CANCELLED"], default: "PENDING_APPROVAL" },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }, approvedAt: { type: Date, default: null },
  documentUrl: { type: String, trim: true, default: "" }, notes: { type: String, trim: true, default: "" },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true });
module.exports = mongoose.model("VendorPurchaseOrder", schema);
