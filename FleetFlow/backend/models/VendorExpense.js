const mongoose = require("mongoose");
const schema = new mongoose.Schema({
  invoiceNumber: { type: String, required: true, trim: true },
  vendor: { type: mongoose.Schema.Types.ObjectId, ref: "Vendor", required: true, index: true },
  workOrder: { type: mongoose.Schema.Types.ObjectId, ref: "MaintenanceWorkOrder", required: true, index: true },
  purchaseOrder: { type: mongoose.Schema.Types.ObjectId, ref: "VendorPurchaseOrder", default: null },
  invoiceDate: { type: Date, default: Date.now }, dueDate: { type: Date, default: null },
  category: { type: String, enum: ["SPARE_PARTS", "LABOUR", "TYRES", "REPAIR", "OTHER"], default: "OTHER" },
  description: { type: String, required: true, trim: true }, subtotal: { type: Number, min: 0, required: true },
  taxAmount: { type: Number, min: 0, default: 0 }, totalAmount: { type: Number, min: 0, required: true },
  documentUrl: { type: String, trim: true, default: "" }, verificationStatus: { type: String, enum: ["PENDING", "VERIFIED", "REJECTED"], default: "PENDING" },
  verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }, verifiedAt: { type: Date, default: null },
  amountPaid: { type: Number, min: 0, default: 0 }, paymentStatus: { type: String, enum: ["UNPAID", "PARTIALLY_PAID", "PAID"], default: "UNPAID" },
  notes: { type: String, trim: true, default: "" }, createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true });
schema.index({ vendor: 1, invoiceNumber: 1 }, { unique: true });
module.exports = mongoose.model("VendorExpense", schema);
