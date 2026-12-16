const express = require("express");
const router = express.Router();
const {
  signup,
  login,
  googleLogin,
  logout,
  getCurrentUser,
  requestPasswordReset,
  verifyPasswordResetOtp,
  resetPassword,
  changePassword,
  beginMfaEnrollment, confirmMfaEnrollment, disableMfa, verifyMfaLogin, beginMfaEnrollmentLogin, confirmMfaEnrollmentLogin, listSessions, revokeSession, logoutAll, refreshSession,
} = require("../controllers/authController");
const {
  authenticate,
} = require("../middleware/authMiddleware");
router.post("/signup", signup);
router.post("/login", login);
router.post("/mfa/verify-login", verifyMfaLogin);
router.post("/mfa/enroll-login", beginMfaEnrollmentLogin);
router.post("/mfa/confirm-login", confirmMfaEnrollmentLogin);
router.post("/refresh", refreshSession);
router.post("/google", googleLogin);
router.post("/forgot-password", requestPasswordReset);
router.post("/verify-reset-otp", verifyPasswordResetOtp);
router.post("/reset-password", resetPassword);
router.post("/change-password", authenticate, changePassword);
router.post("/mfa/enroll", authenticate, beginMfaEnrollment);
router.post("/mfa/confirm", authenticate, confirmMfaEnrollment);
router.post("/mfa/disable", authenticate, disableMfa);
router.get("/sessions", authenticate, listSessions);
router.delete("/sessions/:sessionId", authenticate, revokeSession);
router.post("/logout-all", authenticate, logoutAll);
router.post("/logout", logout);
router.get(
  "/me",
  authenticate,
  getCurrentUser
);
module.exports = router;