const crypto = require("crypto");
const mongoose = require("mongoose");
const QRCode = require("qrcode");
const Invoice = require("../models/Invoice");
const Payment = require("../models/Payment");
const UpiQrTestSession = require("../models/UpiQrTestSession");
const User = require("../models/User");
const Notification = require("../models/Notification");
const { saveProof } = require("./paymentWorkflowController");

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const testModeEnabled = () => process.env.UPI_QR_TEST_MODE === "true";
const requireTestMode = res => testModeEnabled() ? null : fail(res, 403, "UPI QR simulator is disabled. Set UPI_QR_TEST_MODE=true only in your local test environment.");
const makeNumber = () => `PAY-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
const testRef = () => `TESTUPI-${Date.now()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

async function notify(recipient, title, message, link, data = {}) {
  if (!recipient) return;
  try {
    await Notification.create({ recipient, type: "PAYMENT", category: "PAYMENT", title, message, link, data });
  } catch (error) {
    console.error("UPI QR notification failed:", error.message);
  }
}
async function notifyFinance(title, message, link, data = {}) {
  try {
    const financeUsers = await User.find({ role: "FINANCE_MANAGER", isActive: { $ne: false } }).select("_id").lean();
    await Promise.all(financeUsers.map(user => notify(user._id, title, message, link, data)));
  } catch (error) {
    console.error("Finance payment notification failed:", error.message);
  }
}
function publicSession(session) {
  return {
    success: true,
    session: {
      token: session.token,
      invoiceNumber: session.invoiceNumber,
      amount: session.amount,
      status: session.status,
      testReference: session.status === "SUCCEEDED" || session.status === "SUBMITTED" ? session.testReference : "",
      expiresAt: session.expiresAt,
      simulatedAt: session.simulatedAt,
      paymentId: session.payment || null,
    },
  };
}
async function createSession(req, res) {
  if (requireTestMode(res)) return;
  try {
    if (!mongoose.Types.ObjectId.isValid(req.body?.invoiceId)) return fail(res, 400, "A valid invoice is required.");
    const invoice = await Invoice.findOne({ _id: req.body.invoiceId, customer: req.user._id });
    if (!invoice) return fail(res, 404, "Invoice not found for your account.");
    if (!["ISSUED", "PARTIALLY_PAID", "OVERDUE"].includes(invoice.status) || Number(invoice.balanceAmount) <= 0) return fail(res, 409, "This invoice is not currently payable.");
    const amount = req.body?.amount === undefined || req.body?.amount === "" ? Number(invoice.balanceAmount) : Number(req.body.amount);
    if (!Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) !== amount * 100) return fail(res, 400, "Enter a valid payment amount.");
    if (amount > Number(invoice.balanceAmount) + 0.0001) return fail(res, 409, "Payment cannot exceed the outstanding invoice balance.");
    const pending = await Payment.aggregate([
      { $match: { invoice: invoice._id, type: "RECEIVED", status: "PENDING_VERIFICATION" } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]);
    if (amount + Number(pending[0]?.total || 0) > Number(invoice.balanceAmount) + 0.0001) return fail(res, 409, "This amount plus pending payment submissions exceeds the outstanding balance.");
    const token = crypto.randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    const session = await UpiQrTestSession.create({ token, customer: req.user._id, invoice: invoice._id, invoiceNumber: invoice.invoiceNumber, amount, expiresAt });
    const origin = String(process.env.FRONTEND_ORIGIN || "http://localhost:5173").split(",")[0].trim().replace(/\/$/, "");
    const testUrl = `${origin}/test-upi-qr/${token}`;
    const qrDataUrl = await QRCode.toDataURL(testUrl, { errorCorrectionLevel: "M", margin: 2, width: 320 });
    return res.status(201).json({ success: true, message: "Test QR session created. This is a simulator and does not transfer money.", session: session.toObject(), testUrl, qrDataUrl });
  } catch (error) {
    console.error("Create UPI QR test session failed:", error);
    return fail(res, 500, "Unable to create UPI QR test session. Ensure backend dependencies are installed.");
  }
}
async function getPublicSession(req, res) {
  if (requireTestMode(res)) return;
  try {
    const session = await UpiQrTestSession.findOne({ token: req.params.token }).lean();
    if (!session) return fail(res, 404, "Test payment session not found.");
    if (session.status === "CREATED" && session.expiresAt <= new Date()) {
      await UpiQrTestSession.updateOne({ _id: session._id, status: "CREATED" }, { $set: { status: "EXPIRED" } });
      session.status = "EXPIRED";
    }
    return res.json({ ...publicSession(session), message: "Simulation only — no money has been transferred." });
  } catch (error) {
    return fail(res, 500, "Unable to load test payment session.");
  }
}
async function simulate(req, res) {
  if (requireTestMode(res)) return;
  try {
    const action = String(req.body?.action || "").toUpperCase();
    if (!["SUCCESS", "FAILURE"].includes(action)) return fail(res, 400, "Choose simulated success or failure.");
    const token = String(req.params.token || "");
    const now = new Date();
    const update = {
      status: action === "SUCCESS" ? "SUCCEEDED" : "FAILED",
      simulatedAt: now,
    };
    update.testReference = action === "SUCCESS" ? testRef() : "";
    const session = await UpiQrTestSession.findOneAndUpdate(
      { token, status: "CREATED", expiresAt: { $gt: now } },
      { $set: update },
      { new: true }
    );
    if (!session) {
      const existing = await UpiQrTestSession.findOne({ token });
      if (!existing) return fail(res, 404, "Test payment session not found.");
      if (existing.status === "CREATED" && existing.expiresAt <= now) {
        await UpiQrTestSession.updateOne({ _id: existing._id, status: "CREATED" }, { $set: { status: "EXPIRED" } });
        return fail(res, 410, "This test QR session has expired. Generate a new QR from Billing.");
      }
      return fail(res, 409, "This session has already been used or is no longer active.");
    }
    return res.json({ success: true, message: action === "SUCCESS" ? "Simulated test payment succeeded. No money was transferred." : "Simulated test payment failed. No money was transferred.", session: publicSession(session).session });
  } catch (error) {
    return fail(res, 500, "Unable to simulate test payment.");
  }
}
async function refreshOwnedSession(req, res) {
  if (requireTestMode(res)) return;
  try {
    const session = await UpiQrTestSession.findOne({ token: req.params.token, customer: req.user._id });
    if (!session) return fail(res, 404, "Test payment session not found for your account.");
    if (session.status === "CREATED" && session.expiresAt <= new Date()) {
      session.status = "EXPIRED"; await session.save();
    }
    return res.json(publicSession(session));
  } catch (error) {
    return fail(res, 500, "Unable to refresh test payment status.");
  }
}
async function submitSession(req, res) {
  if (requireTestMode(res)) return;
  try {
    const token = String(req.params.token || "");
    const reference = String(req.body?.testReference || "").trim();
    if (!reference) return fail(res, 400, "Enter the test transaction reference shown after simulated success.");
    const session = await UpiQrTestSession.findOne({ token, customer: req.user._id });
    if (!session) return fail(res, 404, "Test payment session not found for your account.");
    if (session.status !== "SUCCEEDED") return fail(res, 409, "Only a successful simulated payment can be submitted.");
    if (session.expiresAt <= new Date()) return fail(res, 410, "This test payment session has expired.");
    if (!session.testReference || reference !== session.testReference) return fail(res, 400, "The reference does not match the backend-generated test transaction reference.");
    const invoice = await Invoice.findOne({ _id: session.invoice, customer: req.user._id });
    if (!invoice || !["ISSUED", "PARTIALLY_PAID", "OVERDUE"].includes(invoice.status) || Number(invoice.balanceAmount) + 0.0001 < session.amount) return fail(res, 409, "Invoice balance changed or the invoice is no longer payable. Refresh Billing.");
    const duplicate = await Payment.findOne({ referenceNumber: reference });
    if (duplicate) return fail(res, 409, "This test reference has already been submitted.");
    const pending = await Payment.aggregate([
      { $match: { invoice: invoice._id, type: "RECEIVED", status: "PENDING_VERIFICATION" } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]);
    if (session.amount + Number(pending[0]?.total || 0) > Number(invoice.balanceAmount) + 0.0001) return fail(res, 409, "This amount plus pending submissions exceeds the current invoice balance.");
    const savedProof = await saveProof(req.body || {});
    const claimed = await UpiQrTestSession.findOneAndUpdate(
      { _id: session._id, customer: req.user._id, status: "SUCCEEDED" },
      { $set: { status: "SUBMITTED" } },
      { new: true }
    );
    if (!claimed) return fail(res, 409, "This test payment session has already been submitted.");
    let payment;
    try {
      payment = await Payment.create({
        paymentNumber: makeNumber(), type: "RECEIVED", invoice: invoice._id, customer: invoice.customer,
        amount: session.amount, paymentDate: session.simulatedAt || new Date(), paymentMethod: "UPI",
        referenceNumber: reference, notes: "SIMULATED UPI QR TEST — not a real bank transaction. Finance approval is required.",
        status: "PENDING_VERIFICATION", paymentChannel: "MANUAL",
        proofPath: savedProof?.relativePath || "", proofOriginalName: savedProof?.originalName || "",
        submittedAt: new Date(), createdBy: req.user._id,
      });
      claimed.payment = payment._id; await claimed.save();
    } catch (createError) {
      await UpiQrTestSession.updateOne({ _id: claimed._id, status: "SUBMITTED", payment: null }, { $set: { status: "SUCCEEDED" } });
      throw createError;
    }
    await notify(req.user._id, "UPI QR test payment submitted", `Test payment for invoice ${invoice.invoiceNumber} was submitted for Finance Manager review. No real money was transferred.`, "/customer/billing", { paymentId: payment._id, invoiceId: invoice._id });
    await notifyFinance("UPI QR test payment awaiting review", `A simulated UPI QR payment for invoice ${invoice.invoiceNumber} was submitted. Review the test reference and approve or reject it.`, "/finance-manager/payments", { paymentId: payment._id, invoiceId: invoice._id });
    return res.status(201).json({ success: true, message: "Test payment submitted for Finance Manager verification. Invoice balance changes only after approval.", payment });
  } catch (error) {
    console.error("Submit UPI QR test payment failed:", error);
    return fail(res, error.code === 11000 ? 409 : 400, error.code === 11000 ? "Duplicate test payment reference." : error.message || "Unable to submit test payment.");
  }
}
module.exports = { createSession, getPublicSession, simulate, refreshOwnedSession, submitSession };
