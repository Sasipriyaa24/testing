const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const QRCode = require("qrcode");
const mongoose = require("mongoose");
const Invoice = require("../models/Invoice");
const Payment = require("../models/Payment");
const User = require("../models/User");
const Notification = require("../models/Notification");

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const proofDir = path.join(__dirname, "..", "uploads", "payment-proofs");
fs.mkdirSync(proofDir, { recursive: true });
const makeNumber = () => `PAY-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
const allowedProofTypes = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
};
async function saveProof(body) {
  if (!body?.proofBase64) return null;
  const mime = String(body.proofMimeType || "").toLowerCase();
  if (!allowedProofTypes[mime]) throw new Error("Payment proof must be a JPG, PNG, WEBP image or PDF.");
  const encoded = String(body.proofBase64).replace(/^data:[^;]+;base64,/, "");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) throw new Error("Invalid payment proof file.");
  const buffer = Buffer.from(encoded, "base64");
  if (!buffer.length || buffer.length > 5 * 1024 * 1024) throw new Error("Payment proof must be smaller than 5 MB.");
  const validSignature =
    (mime === "image/jpeg" && buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) ||
    (mime === "image/png" && buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
    (mime === "image/webp" && buffer.length > 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") ||
    (mime === "application/pdf" && buffer.subarray(0, 5).toString("ascii") === "%PDF-");
  if (!validSignature) throw new Error("The uploaded file content does not match its declared type.");
  const fileName = `${Date.now()}-${crypto.randomBytes(12).toString("hex")}${allowedProofTypes[mime]}`;
  const filePath = path.join(proofDir, fileName);
  await fs.promises.writeFile(filePath, buffer, { flag: "wx", mode: 0o600 });
  return { relativePath: path.relative(path.join(__dirname, ".."), filePath).replace(/\\/g, "/"), originalName: path.basename(String(body.proofOriginalName || `payment-proof${allowedProofTypes[mime]}`)).slice(0, 180) };
}


async function notifyPayment(recipient, title, message, link, data = {}) {
  if (!recipient) return;
  try { await Notification.create({ recipient, type: "PAYMENT", category: "PAYMENT", title, message, link, data }); }
  catch (error) { console.error("Payment notification failed:", error.message); }
}
async function notifyFinance(title, message, link, data = {}) {
  try {
    const users = await User.find({ role: "FINANCE_MANAGER", isActive: { $ne: false } }).select("_id").lean();
    await Promise.all(users.map(user => notifyPayment(user._id, title, message, link, data)));
  } catch (error) { console.error("Finance payment notification failed:", error.message); }
}

async function createManualUpiQr(req, res) {
  try {
    const { invoiceId } = req.body || {};
    if (!mongoose.Types.ObjectId.isValid(invoiceId)) return fail(res, 400, "A valid invoice is required.");
    const invoice = await Invoice.findOne({ _id: invoiceId, customer: req.user._id });
    if (!invoice) return fail(res, 404, "Invoice not found for your account.");
    if (!["ISSUED", "PARTIALLY_PAID", "OVERDUE"].includes(invoice.status) || Number(invoice.balanceAmount) <= 0) {
      return fail(res, 409, "This invoice is not currently payable.");
    }
    const pendingPayments = await Payment.countDocuments({
      invoice: invoice._id,
      type: "RECEIVED",
      paymentChannel: "MANUAL",
      status: "PENDING_VERIFICATION",
    });
    if (pendingPayments > 0) return fail(res, 409, "This invoice already has a payment awaiting verification. Wait for Finance Manager review before submitting another payment.");
    const merchantVpa = String(process.env.UPI_MERCHANT_VPA || "").trim();
    if (!merchantVpa || !/^[A-Za-z0-9.\-_]{2,256}@[A-Za-z0-9]{2,64}$/.test(merchantVpa)) {
      return fail(res, 503, "UPI merchant QR is not configured. Set a valid UPI_MERCHANT_VPA in the backend environment.");
    }
    const merchantName = String(process.env.UPI_MERCHANT_NAME || "Fleet Flow").trim().slice(0, 80);
    const amount = Number(invoice.balanceAmount).toFixed(2);
    const params = new URLSearchParams({
      pa: merchantVpa,
      pn: merchantName,
      am: amount,
      cu: "INR",
      tn: `Invoice ${invoice.invoiceNumber}`.slice(0, 80),
    });
    const upiUri = `upi://pay?${params.toString()}`;
    const qrDataUrl = await QRCode.toDataURL(upiUri, { errorCorrectionLevel: "M", margin: 2, width: 320 });
    return res.json({
      success: true,
      invoice: { id: invoice._id, invoiceNumber: invoice.invoiceNumber, amount: Number(amount), balanceAmount: Number(amount) },
      qrDataUrl,
      upiId: merchantVpa,
      merchantName,
      upiUri,
    });
  } catch (error) {
    console.error("Create customer UPI QR failed:", error);
    return fail(res, 500, "Unable to generate the UPI QR code.");
  }
}

async function submitManualPayment(req, res) {
  try {
    const { invoiceId, amount, paymentMethod, referenceNumber, paymentDate, notes } = req.body || {};
    if (!mongoose.Types.ObjectId.isValid(invoiceId)) return fail(res, 400, "A valid invoice is required.");
    const method = String(paymentMethod || "").toUpperCase();
    if (method !== "UPI") return fail(res, 400, "Only UPI payments are accepted for external payment submissions.");

    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0 || Math.round(value * 100) !== value * 100) return fail(res, 400, "Enter a valid payment amount.");
    const invoice = await Invoice.findOne({ _id: invoiceId, customer: req.user._id });
    if (!invoice) return fail(res, 404, "Invoice not found for your account.");
    if (!["ISSUED", "PARTIALLY_PAID", "OVERDUE"].includes(invoice.status) || invoice.balanceAmount <= 0) return fail(res, 409, "This invoice is not currently payable.");
    if (value > Number(invoice.balanceAmount) + 0.0001) return fail(res, 409, "Payment cannot exceed the outstanding invoice balance.");
    const pending = await Payment.aggregate([
      { $match: { invoice: invoice._id, status: "PENDING_VERIFICATION", paymentChannel: "MANUAL" } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]);
    if (value + Number(pending[0]?.total || 0) > Number(invoice.balanceAmount) + 0.0001) return fail(res, 409, "This amount plus your other pending payment submissions exceeds the outstanding balance.");
    const normalizedReference = String(referenceNumber || "").trim();
    if (!normalizedReference) return fail(res, 400, "Enter the UTR / UPI transaction reference manually.");
    if (!req.body?.proofBase64) return fail(res, 400, "Upload the successful UPI payment screenshot.");
    if (!["image/jpeg", "image/png", "image/webp"].includes(String(req.body?.proofMimeType || "").toLowerCase())) {
      return fail(res, 400, "UPI payment proof must be a JPG, PNG or WEBP screenshot.");
    }
    if (normalizedReference.length < 6 || normalizedReference.length > 120) return fail(res, 400, "Enter a valid UTR / UPI transaction reference.");
    const duplicateReference = await Payment.findOne({ referenceNumber: normalizedReference, status: { $nin: ["REJECTED", "FAILED", "CANCELLED"] } }).select("_id").lean();
    if (duplicateReference) return fail(res, 409, "This UTR / transaction reference has already been submitted.");

    const date = paymentDate ? new Date(paymentDate) : new Date();
    if (Number.isNaN(date.getTime())) return fail(res, 400, "Invalid payment date.");
    const savedProof = await saveProof(req.body);
    const payment = await Payment.create({
      paymentNumber: makeNumber(), type: "RECEIVED", invoice: invoice._id, customer: invoice.customer,
      amount: value, paymentDate: date, paymentMethod: method, referenceNumber: normalizedReference,
      notes: String(notes || "").trim(), status: "PENDING_VERIFICATION", paymentChannel: "MANUAL",
      proofPath: savedProof?.relativePath || "",
      proofOriginalName: savedProof?.originalName || "",
      submittedAt: new Date(), createdBy: req.user._id,
    });
    await notifyPayment(req.user._id, "Payment submitted for verification", `Payment ${payment.paymentNumber} for invoice ${invoice.invoiceNumber} was submitted for Finance Manager review.`, "/customer/billing", { paymentId: payment._id, invoiceId: invoice._id });
    await notifyFinance("Payment awaiting verification", `A customer submitted payment ${payment.paymentNumber} for invoice ${invoice.invoiceNumber}.`, "/finance-manager/payments", { paymentId: payment._id, invoiceId: invoice._id });
    return res.status(201).json({ success: true, message: "Payment submitted for Finance Manager verification. The invoice balance will update after approval.", payment });
  } catch (error) {
    console.error("Manual payment submission failed:", error);
    return fail(res, error.code === 11000 ? 409 : 400, error.code === 11000 ? "Duplicate payment reference." : error.message || "Unable to submit payment.");
  }
}

async function listPendingVerification(_req, res) {
  try {
    const payments = await Payment.find({ type: "RECEIVED", paymentChannel: "MANUAL", status: "PENDING_VERIFICATION" })
      .populate("invoice", "invoiceNumber totalAmount paidAmount balanceAmount status")
      .populate("customer", "fullName email")
      .sort({ submittedAt: 1 }).limit(300).lean();
    return res.json({ success: true, payments });
  } catch (error) {
    console.error("Unable to list pending payment verification:", error);
    return fail(res, 500, "Unable to load pending payment submissions.");
  }
}

async function approveManualPayment(req, res) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return fail(res, 400, "Invalid payment ID.");
    const payment = await Payment.findOneAndUpdate(
      { _id: req.params.id, paymentChannel: "MANUAL", type: "RECEIVED", status: "PENDING_VERIFICATION" },
      { $set: { status: "RECONCILING" } },
      { new: true }
    );
    if (!payment) return fail(res, 409, "This payment is no longer awaiting verification. Refresh the list.");
    const invoice = await Invoice.findOneAndUpdate(
      { _id: payment.invoice, customer: payment.customer, status: { $in: ["ISSUED", "PARTIALLY_PAID", "OVERDUE"] }, balanceAmount: { $gte: payment.amount } },
      { $inc: { paidAmount: payment.amount, balanceAmount: -payment.amount } },
      { new: true }
    );
    if (!invoice) {
      await Payment.updateOne({ _id: payment._id, status: "RECONCILING" }, { $set: { status: "PENDING_VERIFICATION" } });
      return fail(res, 409, "Invoice balance changed or the invoice is no longer payable. Refresh and reconcile this submission.");
    }
    invoice.status = invoice.balanceAmount <= 0.005 ? "PAID" : "PARTIALLY_PAID";
    await invoice.save();
    payment.status = "COMPLETED";
    payment.verifiedBy = req.user._id;
    payment.verifiedAt = new Date();
    payment.notes = [payment.notes, `Verified and approved by ${req.user.fullName || "Finance Manager"}.`].filter(Boolean).join(" ");
    await payment.save();
    await notifyPayment(payment.customer, "Payment approved", `Payment ${payment.paymentNumber} was approved. Invoice ${invoice.invoiceNumber} balance is now ${invoice.balanceAmount}.`, "/customer/billing", { paymentId: payment._id, invoiceId: invoice._id });
    await notifyFinance("Payment approval recorded", `Payment ${payment.paymentNumber} for invoice ${invoice.invoiceNumber} was approved.`, "/finance-manager/payments", { paymentId: payment._id, invoiceId: invoice._id });
    return res.json({ success: true, message: "Payment verified and invoice balance updated.", payment, invoice });
  } catch (error) {
    console.error("Manual payment approval failed:", error);
    return fail(res, 500, "Unable to approve payment. If the record shows RECONCILING, review it before retrying to avoid duplicate accounting.");
  }
}

async function rejectManualPayment(req, res) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return fail(res, 400, "Invalid payment ID.");
    const reason = String(req.body?.reason || "").trim();
    if (reason.length < 3) return fail(res, 400, "Provide a rejection reason of at least 3 characters.");
    const payment = await Payment.findOneAndUpdate(
      { _id: req.params.id, paymentChannel: "MANUAL", type: "RECEIVED", status: "PENDING_VERIFICATION" },
      { $set: { status: "REJECTED", rejectionReason: reason, verifiedBy: req.user._id, verifiedAt: new Date() } },
      { new: true }
    );
    if (!payment) return fail(res, 404, "Pending payment submission not found.");
    await notifyPayment(payment.customer, "Payment rejected", `Payment ${payment.paymentNumber} was rejected. Reason: ${reason}`, "/customer/billing", { paymentId: payment._id, invoiceId: payment.invoice });
    await notifyFinance("Payment rejection recorded", `Payment ${payment.paymentNumber} was rejected.`, "/finance-manager/payments", { paymentId: payment._id, invoiceId: payment.invoice });
    return res.json({ success: true, message: "Payment submission rejected. Invoice balance was not changed.", payment });
  } catch (error) {
    console.error("Manual payment rejection failed:", error);
    return fail(res, 500, "Unable to reject payment.");
  }
}

async function downloadProof(req, res) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return fail(res, 400, "Invalid payment ID.");
    const payment = await Payment.findById(req.params.id).select("customer proofPath proofOriginalName").lean();
    if (!payment || !payment.proofPath) return fail(res, 404, "Payment proof not found.");
    if (req.user.role !== "FINANCE_MANAGER" && String(payment.customer) !== String(req.user._id)) return fail(res, 403, "You are not allowed to view this payment proof.");
    const root = path.resolve(__dirname, "..");
    const filePath = path.resolve(root, payment.proofPath);
    if (!filePath.startsWith(path.join(root, "uploads", "payment-proofs") + path.sep)) return fail(res, 400, "Invalid proof path.");
    if (!fs.existsSync(filePath)) return fail(res, 404, "Payment proof file is missing.");
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.download(filePath, payment.proofOriginalName || "payment-proof");
  } catch (error) {
    console.error("Payment proof download failed:", error);
    return fail(res, 500, "Unable to retrieve payment proof.");
  }
}

module.exports = { createManualUpiQr, submitManualPayment, listPendingVerification, approveManualPayment, rejectManualPayment, downloadProof, saveProof };
