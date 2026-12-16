const mongoose = require("mongoose");
const crypto = require("crypto");
const Invoice = require("../models/Invoice");
const Payment = require("../models/Payment");

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const stripeConfigured = () => Boolean(process.env.STRIPE_SECRET_KEY);
async function stripeApi(path, { method = "GET", params, idempotencyKey } = {}) {
  const headers = { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` };
  let url = `https://api.stripe.com/v1${path}`;
  if (method === "POST") {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
    const body = new URLSearchParams();
    for (const [key, value] of Object.entries(params || {})) body.append(key, String(value));
    const response = await fetch(url, { method, headers, body });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || "Stripe API request failed.");
    return data;
  }
  const response = await fetch(url, { headers });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || "Stripe API request failed.");
  return data;
}
function verifyStripeSignature(rawBody, signatureHeader, secret) {
  if (!Buffer.isBuffer(rawBody) || !signatureHeader || !secret) return false;
  const parts = String(signatureHeader).split(",").map(x => x.trim());
  const timestamp = parts.find(x => x.startsWith("t="))?.slice(2);
  const signatures = parts.filter(x => x.startsWith("v1=")).map(x => x.slice(3));
  if (!timestamp || !signatures.length || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${timestamp}.`).update(rawBody).digest("hex");
  return signatures.some(sig => {
    try { const a = Buffer.from(sig, "hex"); const b = Buffer.from(expected, "hex"); return a.length === b.length && crypto.timingSafeEqual(a, b); }
    catch { return false; }
  });
}
const makePaymentNumber = () => `PAY-${Date.now()}-${require("crypto").randomBytes(3).toString("hex").toUpperCase()}`;
const cents = (amount) => Math.round(Number(amount) * 100);

async function createCheckoutSession(req, res) {
  try {
    if (!stripeConfigured()) return fail(res, 503, "Stripe is not configured. Add STRIPE_SECRET_KEY to backend/.env.");
    const { invoiceId } = req.body || {};
    if (!mongoose.Types.ObjectId.isValid(invoiceId)) return fail(res, 400, "A valid invoice ID is required.");
    const invoice = await Invoice.findOne({ _id: invoiceId, customer: req.user._id });
    if (!invoice) return fail(res, 404, "Invoice not found for your account.");
    if (!["ISSUED", "PARTIALLY_PAID", "OVERDUE"].includes(invoice.status) || Number(invoice.balanceAmount) <= 0) {
      return fail(res, 409, "This invoice is not currently payable.");
    }
    const amount = Number(invoice.balanceAmount);
    if (!Number.isFinite(amount) || amount <= 0 || cents(amount) < 50) return fail(res, 400, "The payable amount is invalid or below Stripe's minimum.");
    const existing = await Payment.findOne({ invoice: invoice._id, customer: req.user._id, paymentChannel: "STRIPE", status: "PROCESSING", stripeCheckoutSessionId: { $exists: true, $ne: null } }).sort({ createdAt: -1 });
    if (existing) {
      try {
        const activeSession = await stripeApi(`/checkout/sessions/${encodeURIComponent(existing.stripeCheckoutSessionId)}`);
        if (activeSession.status === "open" && activeSession.url) return res.json({ success: true, checkoutUrl: activeSession.url, sessionId: activeSession.id, reused: true });
        if (activeSession.status === "expired") { existing.status = "CANCELLED"; existing.notes = "Stripe Checkout session expired before payment."; await existing.save(); }
        if (activeSession.payment_status === "paid") return res.status(409).json({ success: false, message: "Payment was received and is being reconciled. Refresh Billing shortly." });
      } catch (lookupError) {
        console.warn("Unable to reuse previous Stripe Checkout session:", lookupError.message);
      }
    }
    const frontendUrl = (process.env.FRONTEND_URL || process.env.FRONTEND_ORIGIN || "http://localhost:5173").replace(/\/+$/, "");
    const currency = (process.env.STRIPE_CURRENCY || "inr").toLowerCase();
    const session = await stripeApi("/checkout/sessions", {
      method: "POST",
      idempotencyKey: `fleetflow-checkout-${invoice._id}-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`,
      params: {
        mode: "payment",
        "line_items[0][price_data][currency]": currency,
        "line_items[0][price_data][product_data][name]": `Fleet Flow Invoice ${invoice.invoiceNumber}`,
        "line_items[0][price_data][unit_amount]": cents(amount),
        "line_items[0][quantity]": 1,
        client_reference_id: invoice._id.toString(),
        ...(req.user.email ? { customer_email: req.user.email } : {}),
        "metadata[invoiceId]": invoice._id.toString(),
        "metadata[customerId]": req.user._id.toString(),
        "payment_intent_data[metadata][invoiceId]": invoice._id.toString(),
        "payment_intent_data[metadata][customerId]": req.user._id.toString(),
        success_url: `${frontendUrl}/customer/billing?stripe=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${frontendUrl}/customer/billing?stripe=cancelled`,
      },
    });

    await Payment.create({
      paymentNumber: makePaymentNumber(), type: "RECEIVED", invoice: invoice._id, customer: invoice.customer,
      amount, paymentDate: new Date(), paymentMethod: "STRIPE", referenceNumber: session.id,
      status: "PROCESSING", paymentChannel: "STRIPE", stripeCheckoutSessionId: session.id,
      notes: "Stripe Checkout session created; awaiting verified webhook.", createdBy: req.user._id,
    });
    return res.status(201).json({ success: true, checkoutUrl: session.url, sessionId: session.id });
  } catch (error) {
    console.error("Stripe Checkout creation failed:", error);
    return fail(res, error.code === 11000 ? 409 : 500, error.code === 11000 ? "This Stripe Checkout session is already registered." : "Unable to start Stripe Checkout.");
  }
}

async function paymentStatus(req, res) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.sessionId) && !String(req.params.sessionId || "").startsWith("cs_")) {
      return fail(res, 400, "Invalid payment session ID.");
    }
    const payment = await Payment.findOne({ stripeCheckoutSessionId: req.params.sessionId, customer: req.user._id, type: "RECEIVED" })
      .populate("invoice", "invoiceNumber totalAmount paidAmount balanceAmount status").lean();
    if (!payment) return fail(res, 404, "Payment session not found for your account.");
    return res.json({ success: true, payment });
  } catch (error) {
    console.error("Stripe payment status failed:", error);
    return fail(res, 500, "Unable to retrieve payment status.");
  }
}

async function finalizeStripeSession(session, eventId) {
  if (!session || !session.id) return;
  const payment = await Payment.findOne({ stripeCheckoutSessionId: session.id, paymentChannel: "STRIPE" });
  if (!payment || payment.status === "COMPLETED" || payment.status === "RECONCILING") return;
  if (session.payment_status !== "paid") {
    if (session.status === "expired") {
      payment.status = "CANCELLED";
      payment.notes = "Stripe Checkout session expired before payment.";
      await payment.save();
    }
    return;
  }
  const amountReceived = Number(session.amount_total || 0) / 100;
  const currency = String(session.currency || "").toLowerCase();
  const expectedCurrency = String(process.env.STRIPE_CURRENCY || "inr").toLowerCase();
  if (currency !== expectedCurrency || cents(payment.amount) !== Number(session.amount_total || 0)) {
    payment.status = "RECONCILING";
    payment.notes = `Stripe payment requires reconciliation: received ${amountReceived} ${currency}; expected ${payment.amount} ${expectedCurrency}.`;
    payment.stripeEventId = eventId || payment.stripeEventId;
    await payment.save();
    return;
  }
  // Claim this payment before touching the invoice so duplicate webhook deliveries cannot credit it twice.
  const claimed = await Payment.findOneAndUpdate(
    { _id: payment._id, status: "PROCESSING" },
    { $set: { status: "RECONCILING", stripeEventId: eventId || payment.stripeEventId } },
    { new: true }
  );
  if (!claimed) return;
  const invoice = await Invoice.findOne({ _id: claimed.invoice, customer: claimed.customer });
  if (!invoice) {
    claimed.notes = "Stripe payment succeeded but its invoice could not be found; manual reconciliation required.";
    await claimed.save();
    return;
  }
  // Atomic balance guard prevents two payment events from over-crediting the same invoice.
  const updated = await Invoice.findOneAndUpdate(
    { _id: invoice._id, status: { $in: ["ISSUED", "PARTIALLY_PAID", "OVERDUE"] }, balanceAmount: { $gte: payment.amount } },
    { $inc: { paidAmount: payment.amount, balanceAmount: -payment.amount } },
    { new: true }
  );
  if (!updated) {
    claimed.notes = "Stripe reports a successful payment, but the invoice balance changed. Finance reconciliation is required.";
    await claimed.save();
    return;
  }
  updated.status = updated.balanceAmount <= 0.005 ? "PAID" : "PARTIALLY_PAID";
  await updated.save();
  claimed.status = "COMPLETED";
  claimed.paymentDate = new Date((session.created || Math.floor(Date.now() / 1000)) * 1000);
  claimed.stripePaymentIntentId = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id || undefined;
  claimed.stripeEventId = eventId || claimed.stripeEventId;
  claimed.referenceNumber = claimed.stripePaymentIntentId || session.id;
  claimed.notes = "Payment confirmed by verified Stripe webhook.";
  await claimed.save();
  // Customer billing refreshes from the canonical invoice/payment records.
}

async function webhook(req, res) {
  if (!stripeConfigured()) return res.status(503).send("Stripe is not configured.");
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return res.status(503).send("Stripe webhook secret is not configured.");
  let event;
  try {
    const signature = req.headers["stripe-signature"];
    if (!verifyStripeSignature(req.body, signature, secret)) throw new Error("Invalid or expired signature.");
    event = JSON.parse(req.body.toString("utf8"));
  } catch (error) {
    console.warn("Stripe webhook signature verification failed:", error.message);
    return res.status(400).send("Invalid Stripe webhook signature.");
  }
  try {
    if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
      await finalizeStripeSession(event.data.object, event.id);
    } else if (event.type === "checkout.session.expired") {
      await finalizeStripeSession({ ...event.data.object, status: "expired" }, event.id);
    }
    return res.json({ received: true });
  } catch (error) {
    console.error("Stripe webhook processing failed:", error);
    return res.status(500).send("Webhook processing failed.");
  }
}

module.exports = { createCheckoutSession, paymentStatus, webhook };