const mongoose = require("mongoose");
const Vendor = require("../models/Vendor");
const Quotation = require("../models/VendorQuotation");
const PurchaseOrder = require("../models/VendorPurchaseOrder");
const Expense = require("../models/VendorExpense");
const Payment = require("../models/VendorPayment");
const WorkOrder = require("../models/MaintenanceWorkOrder");

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const validId = id => mongoose.isValidObjectId(id);
const n = value => Number(value || 0);

async function dashboard(req, res) {
  try {
    const [vendors, orders, expenses, pending, recent] = await Promise.all([
      Vendor.countDocuments({ status: "ACTIVE" }), PurchaseOrder.countDocuments({ status: { $in: ["DRAFT", "PENDING_APPROVAL", "APPROVED", "PARTIALLY_RECEIVED"] } }),
      Expense.aggregate([{ $group: { _id: null, billed: { $sum: "$totalAmount" }, paid: { $sum: "$amountPaid" } } }]),
      Expense.countDocuments({ verificationStatus: "PENDING" }),
      Expense.find().populate("vendor", "vendorId name").populate("workOrder", "workOrderNumber").sort({ createdAt: -1 }).limit(8).lean(),
    ]);
    const totals = expenses[0] || { billed: 0, paid: 0 };
    res.json({ success: true, kpis: { activeVendors: vendors, openPurchaseOrders: orders, pendingVerification: pending, outstanding: Math.max(0, n(totals.billed) - n(totals.paid)) }, recent });
  } catch (e) { console.error(e); fail(res, 500, "Unable to load vendor dashboard."); }
}

async function financeQueue(req, res) {
  try {
    const [purchaseOrders, expenses] = await Promise.all([
      PurchaseOrder.find({ status: "PENDING_APPROVAL" }).populate("vendor", "vendorId name category").populate("workOrder", "workOrderNumber maintenanceType vehicle").sort({ createdAt: -1 }).limit(300).lean(),
      Expense.find({ verificationStatus: { $in: ["PENDING", "VERIFIED"] }, paymentStatus: { $ne: "PAID" } }).populate("vendor", "vendorId name").populate("workOrder", "workOrderNumber maintenanceType vehicle").populate("purchaseOrder", "poNumber status").sort({ createdAt: -1 }).limit(500).lean(),
    ]);
    res.json({ success: true, purchaseOrders, expenses });
  } catch (e) { console.error(e); fail(res, 500, "Unable to load vendor finance queue."); }
}

async function listVendors(req, res) {
  try {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.query.category) filter.category = req.query.category;
    if (req.query.search) { const q = String(req.query.search).trim().slice(0, 100); filter.$or = [{ name: new RegExp(escapeRegex(q), "i") }, { vendorId: new RegExp(escapeRegex(q), "i") }, { phone: new RegExp(escapeRegex(q), "i") }, { email: new RegExp(escapeRegex(q), "i") }]; }
    const vendors = await Vendor.find(filter).sort({ createdAt: -1 }).limit(500).lean();
    const ids = vendors.map(v => v._id);
    const balances = await Expense.aggregate([{ $match: { vendor: { $in: ids } } }, { $group: { _id: "$vendor", billed: { $sum: "$totalAmount" }, paid: { $sum: "$amountPaid" } } }]);
    const bm = Object.fromEntries(balances.map(b => [String(b._id), Math.max(0, b.billed - b.paid)]));
    res.json({ success: true, vendors: vendors.map(v => ({ ...v, outstanding: bm[String(v._id)] || 0 })) });
  } catch (e) { console.error(e); fail(res, 500, "Unable to load vendors."); }
}
async function createVendor(req, res) {
  try {
    const body = pick(req.body, ["name", "category", "contactPerson", "phone", "email", "address", "taxId", "services", "status", "notes"]);
    if (!body.name || !body.category || !body.phone) return fail(res, 400, "Vendor name, category, and phone are required.");
    const vendor = await Vendor.create({ ...body, createdBy: req.user._id });
    res.status(201).json({ success: true, vendor, message: "Vendor registered successfully." });
  } catch (e) { console.error(e); fail(res, e.name === "ValidationError" ? 400 : 500, e.name === "ValidationError" ? e.message : "Unable to create vendor."); }
}
async function updateVendor(req, res) {
  try {
    if (!validId(req.params.id)) return fail(res, 400, "Invalid vendor ID.");
    const body = pick(req.body, ["name", "category", "contactPerson", "phone", "email", "address", "taxId", "services", "status", "notes"]);
    const vendor = await Vendor.findByIdAndUpdate(req.params.id, { $set: body }, { new: true, runValidators: true });
    if (!vendor) return fail(res, 404, "Vendor not found.");
    res.json({ success: true, vendor, message: "Vendor updated successfully." });
  } catch (e) { fail(res, e.name === "ValidationError" ? 400 : 500, e.message || "Unable to update vendor."); }
}
async function vendorDetail(req, res) {
  try {
    if (!validId(req.params.id)) return fail(res, 400, "Invalid vendor ID.");
    const [vendor, quotations, purchaseOrders, expenses, payments] = await Promise.all([
      Vendor.findById(req.params.id).lean(), Quotation.find({ vendor: req.params.id }).populate("workOrder", "workOrderNumber maintenanceType").sort({ createdAt: -1 }).lean(),
      PurchaseOrder.find({ vendor: req.params.id }).populate("workOrder", "workOrderNumber maintenanceType").sort({ createdAt: -1 }).lean(),
      Expense.find({ vendor: req.params.id }).populate("workOrder", "workOrderNumber maintenanceType").populate("purchaseOrder", "poNumber").sort({ createdAt: -1 }).lean(),
      Payment.find({ vendor: req.params.id }).populate("expense", "invoiceNumber totalAmount").sort({ createdAt: -1 }).lean(),
    ]);
    if (!vendor) return fail(res, 404, "Vendor not found.");
    res.json({ success: true, vendor, quotations, purchaseOrders, expenses, payments });
  } catch (e) { console.error(e); fail(res, 500, "Unable to load vendor details."); }
}
async function workOrders(req, res) {
  try { const rows = await WorkOrder.find({ status: { $ne: "CANCELLED" } }).select("workOrderNumber vehicle maintenanceType description status totalCost createdAt").populate("vehicle", "vehicleNumber registrationNumber").sort({ createdAt: -1 }).limit(500).lean(); res.json({ success: true, workOrders: rows }); }
  catch (e) { fail(res, 500, "Unable to load maintenance work orders."); }
}
async function createQuotation(req, res) {
  try {
    const b = req.body || {};
    if (!b.quotationNumber || !validId(b.vendor) || !validId(b.workOrder) || !b.description || n(b.unitPrice) < 0) return fail(res, 400, "Quotation number, vendor, work order, description, and unit price are required.");
    const [vendorExists, workOrderExists] = await Promise.all([Vendor.exists({ _id: b.vendor, status: "ACTIVE" }), WorkOrder.exists({ _id: b.workOrder })]);
    if (!vendorExists) return fail(res, 400, "Select an active vendor.");
    if (!workOrderExists) return fail(res, 400, "Select an existing maintenance work order.");
    const totalAmount = n(b.unitPrice) * Math.max(1, n(b.quantity) || 1) + n(b.taxAmount);
    const quotation = await Quotation.create({ quotationNumber: String(b.quotationNumber).trim(), vendor: b.vendor, workOrder: b.workOrder, quotationDate: b.quotationDate || new Date(), validUntil: b.validUntil || null, description: b.description, quantity: Math.max(1, n(b.quantity) || 1), unitPrice: n(b.unitPrice), taxAmount: n(b.taxAmount), totalAmount, documentUrl: b.documentUrl || "", createdBy: req.user._id });
    res.status(201).json({ success: true, quotation, message: "Quotation recorded." });
  } catch (e) { fail(res, e.code === 11000 ? 409 : 400, e.code === 11000 ? "Quotation number already exists." : e.message || "Unable to record quotation."); }
}
async function createPurchaseOrder(req, res) {
  try {
    const b = req.body || {};
    if (!b.poNumber || !validId(b.vendor) || !validId(b.workOrder) || !b.description || n(b.totalAmount) < 0) return fail(res, 400, "PO number, vendor, work order, description, and amount are required.");
    if (b.quotation && !validId(b.quotation)) return fail(res, 400, "Invalid quotation.");
    const [vendorExists, workOrderExists] = await Promise.all([Vendor.exists({ _id: b.vendor, status: "ACTIVE" }), WorkOrder.exists({ _id: b.workOrder })]);
    if (!vendorExists) return fail(res, 400, "Select an active vendor.");
    if (!workOrderExists) return fail(res, 400, "Select an existing maintenance work order.");
    if (b.quotation) { const q = await Quotation.findById(b.quotation); if (!q || String(q.vendor) !== String(b.vendor) || String(q.workOrder) !== String(b.workOrder)) return fail(res, 400, "Quotation must belong to the selected vendor and work order."); }
    const po = await PurchaseOrder.create({ poNumber: String(b.poNumber).trim(), vendor: b.vendor, workOrder: b.workOrder, quotation: b.quotation || null, orderDate: b.orderDate || new Date(), expectedDeliveryDate: b.expectedDeliveryDate || null, description: b.description, totalAmount: n(b.totalAmount), status: "PENDING_APPROVAL", documentUrl: b.documentUrl || "", notes: b.notes || "", createdBy: req.user._id });
    if (b.quotation) await Quotation.findByIdAndUpdate(b.quotation, { $set: { status: "SELECTED" } });
    res.status(201).json({ success: true, purchaseOrder: po, message: "Purchase order submitted for approval." });
  } catch (e) { fail(res, e.code === 11000 ? 409 : 400, e.code === 11000 ? "Purchase order number already exists." : e.message || "Unable to create purchase order."); }
}
async function updatePurchaseOrder(req, res) {
  try {
    if (!validId(req.params.id)) return fail(res, 400, "Invalid purchase order ID.");
    const po = await PurchaseOrder.findById(req.params.id); if (!po) return fail(res, 404, "Purchase order not found.");
    const next = String(req.body.status || "").toUpperCase();
    if (!["APPROVED", "REJECTED", "PARTIALLY_RECEIVED", "COMPLETED", "CANCELLED"].includes(next)) return fail(res, 400, "Unsupported purchase order status.");
    if (next === "APPROVED") { po.status = "APPROVED"; po.approvedBy = req.user._id; po.approvedAt = new Date(); }
    else if (next === "REJECTED") { po.status = "CANCELLED"; po.notes = `${po.notes ? po.notes + "\n" : ""}Rejected: ${String(req.body.notes || "").slice(0, 500)}`; }
    else po.status = next;
    await po.save(); res.json({ success: true, purchaseOrder: po, message: "Purchase order updated." });
  } catch (e) { fail(res, 500, "Unable to update purchase order."); }
}
async function createExpense(req, res) {
  try {
    const b = req.body || {};
    if (!b.invoiceNumber || !validId(b.vendor) || !validId(b.workOrder) || !b.description || n(b.subtotal) < 0) return fail(res, 400, "Invoice number, vendor, work order, description, and subtotal are required.");
    if (b.purchaseOrder && !validId(b.purchaseOrder)) return fail(res, 400, "Invalid purchase order.");
    if (b.purchaseOrder) { const po = await PurchaseOrder.findById(b.purchaseOrder); if (!po || String(po.vendor) !== String(b.vendor) || String(po.workOrder) !== String(b.workOrder)) return fail(res, 400, "Purchase order must belong to the selected vendor and work order."); if (po.status !== "APPROVED" && po.status !== "PARTIALLY_RECEIVED" && po.status !== "COMPLETED") return fail(res, 400, "The linked purchase order must be approved before recording an invoice."); }
    const [vendorExists, workOrderExists] = await Promise.all([Vendor.exists({ _id: b.vendor }), WorkOrder.exists({ _id: b.workOrder })]);
    if (!vendorExists) return fail(res, 400, "Select an existing vendor.");
    if (!workOrderExists) return fail(res, 400, "Select an existing maintenance work order.");
    const subtotal = n(b.subtotal), taxAmount = n(b.taxAmount), totalAmount = subtotal + taxAmount;
    const expense = await Expense.create({ invoiceNumber: String(b.invoiceNumber).trim(), vendor: b.vendor, workOrder: b.workOrder, purchaseOrder: b.purchaseOrder || null, invoiceDate: b.invoiceDate || new Date(), dueDate: b.dueDate || null, category: b.category || "OTHER", description: b.description, subtotal, taxAmount, totalAmount, documentUrl: b.documentUrl || "", notes: b.notes || "", createdBy: req.user._id });
    res.status(201).json({ success: true, expense, message: "Invoice expense recorded and sent for verification." });
  } catch (e) { fail(res, e.code === 11000 ? 409 : 400, e.code === 11000 ? "This vendor invoice number already exists." : e.message || "Unable to record invoice."); }
}
async function verifyExpense(req, res) {
  try {
    if (!validId(req.params.id)) return fail(res, 400, "Invalid invoice ID.");
    const status = String(req.body.status || "").toUpperCase(); if (!["VERIFIED", "REJECTED"].includes(status)) return fail(res, 400, "Status must be VERIFIED or REJECTED.");
    const expense = await Expense.findById(req.params.id); if (!expense) return fail(res, 404, "Invoice not found.");
    expense.verificationStatus = status; expense.verifiedBy = req.user._id; expense.verifiedAt = new Date(); await expense.save();
    res.json({ success: true, expense, message: `Invoice ${status.toLowerCase()}.` });
  } catch (e) { fail(res, 500, "Unable to verify invoice."); }
}
async function createPayment(req, res) {
  try {
    const b = req.body || {}; if (!validId(b.expense) || n(b.amount) <= 0) return fail(res, 400, "Select an invoice and enter a payment amount greater than zero.");
    const expense = await Expense.findById(b.expense); if (!expense) return fail(res, 404, "Invoice not found.");
    if (expense.verificationStatus !== "VERIFIED") return fail(res, 400, "Only verified invoices can be paid.");
    if (n(b.amount) > expense.totalAmount - expense.amountPaid + 0.001) return fail(res, 400, "Payment exceeds the outstanding invoice balance.");
    const payment = await Payment.create({ expense: expense._id, vendor: expense.vendor, paymentDate: b.paymentDate || new Date(), amount: n(b.amount), method: b.method || "BANK_TRANSFER", transactionReference: b.transactionReference || "", proofUrl: b.proofUrl || "", notes: b.notes || "", recordedBy: req.user._id });
    expense.amountPaid = n(expense.amountPaid) + n(b.amount); expense.paymentStatus = expense.amountPaid >= expense.totalAmount - 0.001 ? "PAID" : "PARTIALLY_PAID"; await expense.save();
    res.status(201).json({ success: true, payment, expense, message: "Payment recorded." });
  } catch (e) { console.error(e); fail(res, 500, "Unable to record payment."); }
}
function pick(obj, keys) { const out = {}; for (const key of keys) if (obj[key] !== undefined) out[key] = obj[key]; if (typeof out.services === "string") out.services = out.services.split(",").map(s => s.trim()).filter(Boolean); return out; }
function escapeRegex(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
module.exports = { dashboard, financeQueue, listVendors, createVendor, updateVendor, vendorDetail, workOrders, createQuotation, createPurchaseOrder, updatePurchaseOrder, createExpense, verifyExpense, createPayment };
