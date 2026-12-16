const express = require("express");
const c = require("../controllers/customerController");
const { authenticate, authorize } = require("../middleware/authMiddleware");
const payments = require("../controllers/paymentWorkflowController");
const upiQrTest = require("../controllers/upiQrTestController");

const router = express.Router();
const customer = [authenticate, authorize("CUSTOMER")];

// Public endpoints are protected by an unguessable, expiring test-session token; they never process real payments.
router.get("/payments/upi-qr/test/:token", upiQrTest.getPublicSession);
router.post("/payments/upi-qr/test/:token/simulate", upiQrTest.simulate);
router.post("/payments/upi-qr/sessions", ...customer, upiQrTest.createSession);
router.get("/payments/upi-qr/sessions/:token", ...customer, upiQrTest.refreshOwnedSession);
router.post("/payments/upi-qr/sessions/:token/submit", ...customer, upiQrTest.submitSession);

router.get("/dashboard", ...customer, c.getCustomerDashboard);
router.post("/trip-requests", ...customer, c.createTripRequest);
router.get("/trip-requests", ...customer, c.getTripRequests);
router.get("/trip-requests/:id", ...customer, c.getTripRequest);
router.get("/trips", ...customer, c.getCustomerTrips);
router.get("/trips/:id", ...customer, c.getCustomerTrip);
router.get("/trips/:id/charges", ...customer, c.getCustomerTripCharges);
router.get("/trips/:id/tracking", ...customer, c.getCustomerTracking);
router.get("/trip-history", ...customer, c.getTripHistory);
router.get("/invoices", ...customer, c.getCustomerInvoices);
router.get("/invoices/:id", ...customer, c.getCustomerInvoice);
router.post("/payments/upi-qr", ...customer, payments.createManualUpiQr);
router.post("/payments/manual", ...customer, payments.submitManualPayment);
router.get("/payments/:id/proof", ...customer, payments.downloadProof);
router.get("/profile", ...customer, c.getCustomerProfile);
router.put("/profile", ...customer, c.updateCustomerProfile);

module.exports = router;
