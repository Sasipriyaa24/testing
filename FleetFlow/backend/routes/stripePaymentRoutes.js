const express = require("express");
const { authenticate, authorize } = require("../middleware/authMiddleware");
const controller = require("../controllers/stripePaymentController");
const router = express.Router();
router.post("/create-checkout-session", authenticate, authorize("CUSTOMER"), controller.createCheckoutSession);
router.get("/payment-status/:sessionId", authenticate, authorize("CUSTOMER"), controller.paymentStatus);
module.exports = router;
