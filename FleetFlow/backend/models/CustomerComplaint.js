const mongoose = require("mongoose");
const attachmentSchema = new mongoose.Schema({
  name: { type: String, required: true, maxlength: 180 },
  mimeType: { type: String, required: true, enum: ["image/jpeg", "image/png", "image/webp", "application/pdf"] },
  data: { type: String, required: true },
  size: { type: Number, required: true, max: 2 * 1024 * 1024 },
}, { _id: true });
const messageSchema = new mongoose.Schema({
  author: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  authorName: { type: String, default: "" },
  authorRole: { type: String, default: "" },
  message: { type: String, required: true, trim: true, maxlength: 3000 },
  visibility: { type: String, enum: ["CUSTOMER", "INTERNAL"], default: "CUSTOMER" },
  createdAt: { type: Date, default: Date.now },
});
const historySchema = new mongoose.Schema({
  action: { type: String, required: true },
  fromStatus: { type: String, default: "" },
  toStatus: { type: String, default: "" },
  note: { type: String, default: "", maxlength: 2000 },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  actorName: { type: String, default: "" },
  createdAt: { type: Date, default: Date.now },
});
const schema = new mongoose.Schema({
  complaintNumber: { type: String, unique: true, index: true },
  requestType: { type: String, enum: ["COMPLAINT", "SERVICE_REQUEST"], required: true, index: true },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  relatedTrip: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", default: null, index: true },
  category: { type: String, required: true, trim: true, maxlength: 80, index: true },
  subject: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, required: true, trim: true, maxlength: 5000 },
  priority: { type: String, enum: ["LOW", "MEDIUM", "HIGH", "URGENT"], default: "MEDIUM", index: true },
  status: { type: String, enum: ["SUBMITTED", "UNDER_REVIEW", "IN_PROGRESS", "WAITING_FOR_CUSTOMER", "RESOLVED", "REOPENED", "CLOSED", "REJECTED"], default: "SUBMITTED", index: true },
  assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
  assignedDepartment: { type: String, default: "FLEET_MANAGER" },
  attachments: { type: [attachmentSchema], default: [] },
  messages: { type: [messageSchema], default: [] },
  activityHistory: { type: [historySchema], default: [] },
  investigationSummary: { type: String, default: "", maxlength: 4000 },
  correctiveAction: { type: String, default: "", maxlength: 4000 },
  resolution: { type: String, default: "", maxlength: 4000 },
  resolvedAt: { type: Date, default: null },
  closedAt: { type: Date, default: null },
  reopenUntil: { type: Date, default: null },
}, { timestamps: true });
schema.index({ customer: 1, createdAt: -1 });
schema.index({ status: 1, priority: 1, createdAt: -1 });
schema.index({ assignedTo: 1, status: 1, createdAt: -1 });
module.exports = mongoose.model("CustomerComplaint", schema);
