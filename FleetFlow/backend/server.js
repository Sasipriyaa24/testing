require("dotenv").config();
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const helmet = require("helmet");
const connectDB = require("./config/db");
const authRoutes = require("./routes/authRoutes");
const adminRoutes = require("./routes/adminRoutes");
const vehicleRoutes = require("./routes/vehicleRoutes");
const driverRoutes = require("./routes/driverRoutes");
const assignmentRoutes = require("./routes/assignmentRoutes");
const tripRoutes = require("./routes/tripRoutes");
const fleetDashboardRoutes = require("./routes/fleetDashboardRoutes");
const fleetExtrasRoutes = require("./routes/fleetExtrasRoutes");
const driverPortalRoutes = require("./routes/driverPortalRoutes");
const maintenanceRoutes = require("./routes/maintenanceRoutes");
const emergencyRoutes = require("./routes/emergencyRoutes");
const financeRoutes = require("./routes/financeRoutes");
const stripePaymentRoutes = require("./routes/stripePaymentRoutes");
const stripePaymentController = require("./controllers/stripePaymentController");
const fuelAnalyticsRoutes = require("./routes/fuelAnalyticsRoutes");
const managementDashboardRoutes = require("./routes/managementDashboardRoutes");
const tripRequestRoutes = require("./routes/tripRequestRoutes");
const tripManagerRoutes = require("./routes/tripManagerRoutes");
const mainOverviewRoutes = require("./routes/mainOverviewRoutes");
const customerTripRequestRoutes = require("./routes/customerTripRequestRoutes");
const customerRoutes = require("./routes/customerRoutes");
const trackingRoutes = require("./routes/trackingRoutes");
const routeRoutes = require("./routes/routeRoutes");
const tripRatingRoutes = require("./routes/tripRatingRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const complaintRoutes = require("./routes/complaintRoutes");
const publicDashboardRoutes = require("./routes/publicDashboardRoutes");
const contactRoutes = require("./routes/contactRoutes");
const registerTrackingSocket = require("./realtime/trackingSocket");
const rateLimit = require("express-rate-limit");
const auditRequest = require("./middleware/auditMiddleware");
const { startDocumentExpiryJob } = require("./jobs/documentExpiryJob");
const analyticsRoutes = require("./routes/analyticsRoutes");
const vehicleInspectionRoutes = require("./routes/vehicleInspectionRoutes");
const proofOfDeliveryRoutes = require("./routes/proofOfDeliveryRoutes");
const attendanceRoutes = require("./routes/attendanceRoutes");
const leaveRoutes = require("./routes/leaveRoutes");
const shiftRoutes = require("./routes/shiftRoutes");
const { startDailyAnalyticsReportJob } = require("./jobs/dailyAnalyticsReportJob");
const { startPredictiveMaintenanceJob } = require("./jobs/predictiveMaintenanceJob");
const logger = require("./utils/logger");
const mongoose = require("mongoose");

const app = express();

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.warn(
    "Warning: JWT_SECRET is missing or shorter than 32 characters. Set a strong secret in backend/.env before production use."
  );
}

const server = http.createServer(app);

const FRONTEND_ORIGIN =
  process.env.FRONTEND_ORIGIN || "http://localhost:5173";

const corsOptions = {
  origin: FRONTEND_ORIGIN,
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
};
const io = new Server(server, {
  cors: {
    origin: FRONTEND_ORIGIN,
    credentials: true,
    methods: ["GET", "POST"],
  },
});

app.set("io", io);

registerTrackingSocket(io);

connectDB();
app.use(
  helmet({
    crossOriginOpenerPolicy: {
      policy: "same-origin-allow-popups",
    },
  })
);

app.use(cors(corsOptions));

// Stripe signature verification requires the original raw request body. Keep this before express.json().
app.post("/api/stripe/webhook", express.raw({ type: "application/json", limit: "1mb" }), stripePaymentController.webhook);

app.use(express.json({ limit: "12mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

app.use((req, res, next) => {
  const started = Date.now();
  const requestId = require("crypto").randomUUID();
  req.requestId = requestId;
  res.setHeader("X-Request-Id", requestId);
  res.on("finish", () => logger.info("http_request", { requestId, method: req.method, path: req.path, statusCode: res.statusCode, durationMs: Date.now() - started }));
  next();
});
app.use(auditRequest);

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many authentication attempts. Please try again later.",
  },
});

app.use("/api/auth/login", authLimiter);
app.use("/api/auth/google", authLimiter);
app.use("/api/auth/forgot-password", authLimiter);
app.use("/api/auth/mfa/verify-login", authLimiter);
app.use("/api/auth/mfa/enroll-login", authLimiter);
app.use("/api/auth/mfa/confirm-login", authLimiter);
app.use("/api/auth/refresh", rateLimit({ windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: "draft-7", legacyHeaders: false }));

app.get("/", (req, res) => {
  res.json({
    message: "FleetFlow Backend API is running.",
  });
});
app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/vehicles", vehicleRoutes);
app.use("/api/drivers", driverRoutes);
app.use("/api/assignments", assignmentRoutes);
app.use("/api/trips", tripRoutes);
app.use("/api/fleet-manager/dashboard", fleetDashboardRoutes);
app.use("/api/fleet-manager/extras", fleetExtrasRoutes);
app.use("/api/driver", driverPortalRoutes);
app.use("/api/maintenance", maintenanceRoutes);
app.use("/api/emergencies", emergencyRoutes);
app.use("/api/finance", financeRoutes);
app.use("/api/stripe", stripePaymentRoutes);
app.use("/api/fuel-analytics", fuelAnalyticsRoutes);
app.use("/api/management/dashboard", managementDashboardRoutes);
app.use("/api/trip-requests", tripRequestRoutes);
app.use("/api/trip-manager", tripManagerRoutes);
app.use("/api/admin/overview-extras", mainOverviewRoutes);
app.use("/api/customer", customerRoutes);
app.use("/api/customer/trip-requests", customerTripRequestRoutes);
app.use("/api/gps", trackingRoutes);
app.use("/api/routes", routeRoutes);
app.use("/api/ratings", tripRatingRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/complaints", complaintRoutes);
app.use("/api/public/dashboard-overview", publicDashboardRoutes);
app.use("/api/contact", contactRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/inspections", vehicleInspectionRoutes);
app.use("/api/proof-of-delivery", proofOfDeliveryRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/leaves", leaveRoutes);
app.use("/api/shifts", shiftRoutes);
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
});
app.use((error, req, res, next) => {
  logger.error("unhandled_api_error", { requestId: req.requestId, status: error.status || 500, code: error.code || "INTERNAL_ERROR", message: error.message });

  if (res.headersSent) return next(error);

  const status = Number(error.status || 500);

  return res
    .status(status >= 400 && status < 600 ? status : 500)
    .json({
      success: false,
      message:
        status === 500
          ? "Internal server error. Please try again."
          : error.message || "Request failed.",
    });
});

const PORT = process.env.PORT || 5000;
let stopDocumentExpiryJob = null;
let stopDailyAnalyticsReportJob = null;
let stopPredictiveMaintenanceJob = null;

server.listen(PORT, () => {
  logger.info("server_started", { port: PORT, environment: process.env.NODE_ENV || "development" });
  stopDocumentExpiryJob = startDocumentExpiryJob({ io });
  stopDailyAnalyticsReportJob = startDailyAnalyticsReportJob();
  stopPredictiveMaintenanceJob = startPredictiveMaintenanceJob({ io });
});
const shutdown = async (signal) => { logger.info("server_shutdown_started", { signal }); try { if (typeof stopDocumentExpiryJob === "function") stopDocumentExpiryJob(); else if (stopDocumentExpiryJob) clearTimeout(stopDocumentExpiryJob); if (stopDailyAnalyticsReportJob) clearInterval(stopDailyAnalyticsReportJob); if (typeof stopPredictiveMaintenanceJob === "function") stopPredictiveMaintenanceJob(); } catch (error) { logger.warn("job_shutdown_warning", { message: error.message }); } server.close(async () => { try { await mongoose.connection.close(); logger.info("server_shutdown_complete", {}); process.exit(0); } catch (error) { logger.error("server_shutdown_failed", { message: error.message }); process.exit(1); } }); setTimeout(() => process.exit(1), 15000).unref(); };
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
mongoose.connection.on("disconnected", () => logger.error("database_disconnected", {}));
mongoose.connection.on("error", (error) => logger.error("database_connection_error", { message: error.message }));
