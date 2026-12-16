const mongoose = require("mongoose");

const ISSUE_TYPES = ["ENGINE", "BRAKE", "TYRE", "ELECTRICAL", "AC", "TRANSMISSION", "OTHER"];
const SEVERITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
const ISSUE_STATUSES = ["OPEN", "IN_REVIEW", "IN_PROGRESS", "RESOLVED", "CLOSED"];
const ATTACHMENT_CATEGORIES = ["BREAKDOWN_PHOTO", "DAMAGE", "REPAIR_EVIDENCE", "OTHER"];

const vehicleIssueSchema = new mongoose.Schema(
  {
    vehicle: { type: mongoose.Schema.Types.ObjectId, ref: "Vehicle", required: true, index: true },
    reportedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    trip: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", default: null, index: true },
    issueType: { type: String, enum: ISSUE_TYPES, required: true },
    severity: { type: String, enum: SEVERITIES, required: true },
    description: { type: String, required: true, trim: true, minlength: 5, maxlength: 2000 },
    status: { type: String, enum: ISSUE_STATUSES, default: "OPEN", index: true },
    reportedAt: { type: Date, default: Date.now },
    resolvedAt: { type: Date, default: null },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    resolutionNotes: { type: String, trim: true, default: "" },
    emergencyNumber: { type: String, unique: true, sparse: true, index: true },
    emergencyType: { type: String, enum: ["BREAKDOWN", "ENGINE_BREAKDOWN", "TYRE_PUNCTURE", "BRAKE_FAILURE", "OVERHEATING", "ELECTRICAL_FAILURE", "ACCIDENT", "OTHER"], default: "BREAKDOWN" },
    location: {
      latitude: { type: Number, min: -90, max: 90, default: null },
      longitude: { type: Number, min: -180, max: 180, default: null },
      address: { type: String, trim: true, maxlength: 500, default: "" },
      landmark: { type: String, trim: true, maxlength: 300, default: "" },
      source: { type: String, enum: ["GPS", "MANUAL", "TELEMATICS", "UNKNOWN"], default: "UNKNOWN" },
      capturedAt: { type: Date, default: null },
    },
    passengerSafety: { type: String, enum: ["SAFE", "AT_RISK", "ASSISTANCE_REQUIRED"], default: "SAFE" },
    attachments: [{
      data: { type: String, required: true, select: false },
      originalName: { type: String, trim: true, maxlength: 255, default: "photo" },
      mimeType: { type: String, enum: ["image/jpeg", "image/png", "image/webp"], required: true },
      size: { type: Number, min: 0, max: 1200000, required: true },
      category: { type: String, enum: ATTACHMENT_CATEGORIES, default: "BREAKDOWN_PHOTO" },
      uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      uploadedAt: { type: Date, default: Date.now },
    }],
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    acknowledgedAt: { type: Date, default: null },
    responsePriority: { type: String, enum: ["NORMAL", "HIGH", "URGENT", "CRITICAL"], default: "NORMAL" },
    roadsideAssistanceRequired: { type: Boolean, default: false },
    roadsideProvider: { type: String, trim: true, default: "" },
    assistanceContact: { type: String, trim: true, default: "" },
    assistanceStatus: { type: String, enum: ["NOT_REQUIRED", "PENDING", "DISPATCHED", "ARRIVED", "COMPLETED", "CANCELLED"], default: "NOT_REQUIRED" },
    assistanceDispatchedAt: { type: Date, default: null },
    assistanceArrivedAt: { type: Date, default: null },
    estimatedArrivalAt: { type: Date, default: null },
    responseNotes: { type: String, trim: true, maxlength: 2000, default: "" },
    replacementRequired: { type: Boolean, default: false },
    replacementVehicle: { type: mongoose.Schema.Types.ObjectId, ref: "Vehicle", default: null },
    replacementDriver: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    replacementAssignedAt: { type: Date, default: null },
    replacementStatus: { type: String, enum: ["NOT_REQUIRED", "PENDING", "SUGGESTED", "ASSIGNED", "FAILED", "CANCELLED"], default: "NOT_REQUIRED", index: true },
    replacementConfirmedAt: { type: Date, default: null },
    replacementConfirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    replacementTrip: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", default: null },
    replacementError: { type: String, trim: true, maxlength: 1000, default: "" },
    replacementReason: { type: String, trim: true, maxlength: 1000, default: "" },
    tripImpact: { type: String, enum: ["NONE", "DELAYED", "INTERRUPTED", "REASSIGNED", "CANCELLED"], default: "NONE" },
    estimatedDelayMinutes: { type: Number, min: 0, default: 0 },
    tripResumeAt: { type: Date, default: null },
    tripResolutionNotes: { type: String, trim: true, maxlength: 2000, default: "" },
    maintenanceWorkOrder: { type: mongoose.Schema.Types.ObjectId, ref: "MaintenanceWorkOrder", default: null },
    diagnosis: { type: String, trim: true, maxlength: 2000, default: "" },
    repairAction: { type: String, trim: true, maxlength: 2000, default: "" },
    safetyCheckStatus: { type: String, enum: ["PENDING", "PASSED", "FAILED"], default: "PENDING" },
    safetyCheckNotes: { type: String, trim: true, maxlength: 2000, default: "" },
    statusHistory: [{
      status: { type: String, enum: ISSUE_STATUSES },
      changedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      changedAt: { type: Date, default: Date.now },
      notes: { type: String, trim: true, maxlength: 1000, default: "" },
    }],
  },
  { timestamps: true }
);

vehicleIssueSchema.index({ reportedBy: 1, createdAt: -1 });
vehicleIssueSchema.index({ vehicle: 1, createdAt: -1 });

module.exports = mongoose.model("VehicleIssue", vehicleIssueSchema);
module.exports.ISSUE_TYPES = ISSUE_TYPES;
module.exports.SEVERITIES = SEVERITIES;
module.exports.ISSUE_STATUSES = ISSUE_STATUSES;