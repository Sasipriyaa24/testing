const mongoose = require("mongoose");
const LeaveRequest = require("../models/LeaveRequest");
const Attendance = require("../models/Attendance");
const DriverShift = require("../models/DriverShift");
const User = require("../models/User");
const Trip = require("../models/Trip");
const { validDay, isManager, fail } = require("./driverAttendanceController");
const managerRoles = ["SUPER_ADMIN", "FLEET_MANAGER", "TRIP_MANAGER", "DISPATCHER"];
async function createLeave(req, res) {
  try {
    const { startDate, endDate, leaveType, reason } = req.body;
    if (!validDay(startDate) || !validDay(endDate) || startDate > endDate) return fail(res, 400, "Choose valid leave dates. The end date must not precede the start date.");
    if (!["SICK", "CASUAL", "EMERGENCY", "OTHER"].includes(leaveType)) return fail(res, 400, "Choose a valid leave type.");
    if (typeof reason !== "string" || reason.trim().length < 3 || reason.trim().length > 1000) return fail(res, 400, "Enter a reason between 3 and 1000 characters.");
    const conflict = await LeaveRequest.findOne({ driver: req.user._id, status: { $in: ["PENDING", "APPROVED"] }, startDate: { $lte: endDate }, endDate: { $gte: startDate } });
    if (conflict) return fail(res, 409, "These dates overlap an existing pending or approved leave request.");
    const leave = await LeaveRequest.create({ driver: req.user._id, startDate, endDate, leaveType, reason: reason.trim() });
    return res.status(201).json({ success: true, message: "Leave request submitted.", leave });
  } catch (e) { console.error(e); return fail(res, 500, "Unable to submit leave request."); }
}
async function getMyLeaves(req, res) {
  try { const leaves = await LeaveRequest.find({ driver: req.user._id }).sort({ createdAt: -1 }).limit(100).populate("reviewedBy", "fullName").lean(); return res.json({ success: true, leaves }); }
  catch (e) { console.error(e); return fail(res, 500, "Unable to load leave requests."); }
}
async function getLeaves(req, res) {
  if (!isManager(req)) return fail(res, 403, "Access denied.");
  try {
    const filter = req.query.status && ["PENDING","APPROVED","REJECTED","CANCELLED"].includes(req.query.status) ? { status: req.query.status } : {};
    const leaves = await LeaveRequest.find(filter).populate("driver", "fullName email phone").populate("reviewedBy", "fullName").sort({ status: 1, createdAt: -1 }).limit(300).lean();
    return res.json({ success: true, leaves });
  } catch (e) { console.error(e); return fail(res, 500, "Unable to load leave requests."); }
}
async function reviewLeave(req, res) {
  if (!isManager(req)) return fail(res, 403, "Access denied.");
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 400, "Invalid leave request ID.");
    const { comment = "" } = req.body || {};
    if (typeof comment !== "string" || comment.length > 1000) return fail(res, 400, "Review comment must be under 1000 characters.");
    const decision = req.params.action === "approve" ? "APPROVED" : req.params.action === "reject" ? "REJECTED" : null;
    if (!decision) return fail(res, 400, "Invalid review action.");
    const leave = await LeaveRequest.findById(req.params.id);
    if (!leave) return fail(res, 404, "Leave request not found.");
    if (leave.status !== "PENDING") return fail(res, 409, "Only pending requests can be reviewed.");
    if (decision === "APPROVED") {
      const shiftConflict = await DriverShift.findOne({ driver: leave.driver, status: "SCHEDULED", shiftDate: { $gte: leave.startDate, $lte: leave.endDate } });
      if (shiftConflict) return fail(res, 409, "This driver has scheduled shifts during the requested leave. Reschedule or cancel the conflicting shifts before approving.");
      const rangeStart = new Date(`${leave.startDate}T00:00:00.000Z`);
      const rangeEnd = new Date(`${leave.endDate}T23:59:59.999Z`);
      const tripConflict = await Trip.findOne({
        driver: leave.driver,
        tripStatus: { $nin: ["COMPLETED", "CANCELLED"] },
        scheduledStart: { $lte: rangeEnd },
        $or: [{ scheduledEnd: null }, { scheduledEnd: { $gte: rangeStart } }]
      }).select("tripId scheduledStart scheduledEnd").lean();
      if (tripConflict) return fail(res, 409, `This driver has trip ${tripConflict.tripId} during the requested leave. Reassign or reschedule the trip before approving.`);
    }
    const updated = await LeaveRequest.findOneAndUpdate({ _id: leave._id, status: "PENDING" }, { $set: { status: decision, reviewedBy: req.user._id, reviewedAt: new Date(), reviewComment: comment.trim() } }, { new: true, runValidators: true }).populate("driver", "fullName email").populate("reviewedBy", "fullName");
    if (!updated) return fail(res, 409, "This request was already reviewed by another manager.");
    if (decision === "APPROVED") {
      // Mark only existing records as leave; never invent attendance for days not yet worked.
      await Attendance.updateMany({ driver: leave.driver, workDate: { $gte: leave.startDate, $lte: leave.endDate }, checkIn: null }, { $set: { status: "ON_LEAVE", markedBy: req.user._id } });
    }
    return res.json({ success: true, message: `Leave request ${decision.toLowerCase()}.`, leave: updated });
  } catch (e) { console.error(e); return fail(res, 500, "Unable to review leave request."); }
}
async function cancelMyLeave(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 400, "Invalid leave request ID.");
    const leave = await LeaveRequest.findOneAndUpdate({ _id: req.params.id, driver: req.user._id, status: "PENDING" }, { $set: { status: "CANCELLED" } }, { new: true });
    if (!leave) return fail(res, 404, "Pending leave request not found.");
    return res.json({ success: true, message: "Leave request cancelled.", leave });
  } catch (e) { console.error(e); return fail(res, 500, "Unable to cancel leave request."); }
}
module.exports = { createLeave, getMyLeaves, getLeaves, reviewLeave, cancelMyLeave };
