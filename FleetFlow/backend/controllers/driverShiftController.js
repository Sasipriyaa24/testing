const mongoose = require("mongoose");
const DriverShift = require("../models/DriverShift");
const LeaveRequest = require("../models/LeaveRequest");
const User = require("../models/User");
const { validDay, isManager, fail } = require("./driverAttendanceController");
async function getMyShifts(req, res) {
  try {
    const filter = { driver: req.user._id };
    if (validDay(req.query.from)) filter.shiftDate = { ...(filter.shiftDate || {}), $gte: req.query.from };
    if (validDay(req.query.to)) filter.shiftDate = { ...(filter.shiftDate || {}), $lte: req.query.to };
    const shifts = await DriverShift.find(filter).sort({ shiftDate: 1, startTime: 1 }).limit(180).lean();
    return res.json({ success: true, shifts });
  } catch (e) { console.error(e); return fail(res, 500, "Unable to load shifts."); }
}
async function getShifts(req, res) {
  if (!isManager(req)) return fail(res, 403, "Access denied.");
  try {
    const filter = {};
    if (validDay(req.query.from) || validDay(req.query.to)) filter.shiftDate = { ...(validDay(req.query.from) ? { $gte: req.query.from } : {}), ...(validDay(req.query.to) ? { $lte: req.query.to } : {}) };
    if (req.query.status && ["SCHEDULED", "COMPLETED", "CANCELLED"].includes(req.query.status)) filter.status = req.query.status;
    const shifts = await DriverShift.find(filter).populate("driver", "fullName email phone").populate("assignedBy", "fullName").sort({ shiftDate: 1, startTime: 1 }).limit(500).lean();
    return res.json({ success: true, shifts });
  } catch (e) { console.error(e); return fail(res, 500, "Unable to load shifts."); }
}
async function createShift(req, res) {
  if (!isManager(req)) return fail(res, 403, "Access denied.");
  try {
    const { driverId, shiftDate, startTime, endTime, shiftType = "GENERAL", notes = "" } = req.body;
    if (!mongoose.isValidObjectId(driverId) || !validDay(shiftDate)) return fail(res, 400, "Choose a valid driver and shift date.");
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime || "") || !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime || "") || startTime === endTime) return fail(res, 400, "Enter valid start and end times.");
    if (!["MORNING", "EVENING", "NIGHT", "GENERAL"].includes(shiftType)) return fail(res, 400, "Invalid shift type.");
    const driver = await User.findOne({ _id: driverId, role: "DRIVER", isActive: true, accountStatus: "ACTIVE" });
    if (!driver) return fail(res, 404, "Active driver not found.");
    const leave = await LeaveRequest.findOne({ driver: driverId, status: "APPROVED", startDate: { $lte: shiftDate }, endDate: { $gte: shiftDate } });
    if (leave) return fail(res, 409, "This driver is on approved leave for that date.");
    const existing = await DriverShift.find({ driver: driverId, shiftDate, status: "SCHEDULED" });
    const start = startTime, end = endTime;
    const toMinutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
    const ranges = (startValue, endValue) => {
      const a = toMinutes(startValue), b = toMinutes(endValue);
      return b > a ? [[a, b]] : [[a, 1440], [0, b]];
    };
    const overlaps = existing.some(s => ranges(start, end).some(([a, b]) =>
      ranges(s.startTime, s.endTime).some(([c, d]) => a < d && b > c)
    ));
    if (overlaps) return fail(res, 409, "This shift overlaps an existing scheduled shift.");
    const shift = await DriverShift.create({ driver: driverId, shiftDate, startTime, endTime, shiftType, notes: String(notes).slice(0, 500), assignedBy: req.user._id });
    const result = await DriverShift.findById(shift._id).populate("driver", "fullName email phone").populate("assignedBy", "fullName");
    return res.status(201).json({ success: true, message: "Shift assigned.", shift: result });
  } catch (e) { console.error(e); return fail(res, 500, "Unable to assign shift."); }
}
async function updateShift(req, res) {
  if (!isManager(req)) return fail(res, 403, "Access denied.");
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 400, "Invalid shift ID.");
    const { status, notes } = req.body;
    const updates = {};
    if (status !== undefined) {
      if (!["SCHEDULED", "COMPLETED", "CANCELLED"].includes(status)) return fail(res, 400, "Invalid shift status.");
      updates.status = status;
    }
    if (notes !== undefined) updates.notes = String(notes).slice(0, 500);
    const shift = await DriverShift.findByIdAndUpdate(req.params.id, { $set: updates }, { new: true, runValidators: true }).populate("driver", "fullName email phone").populate("assignedBy", "fullName");
    if (!shift) return fail(res, 404, "Shift not found.");
    return res.json({ success: true, message: "Shift updated.", shift });
  } catch (e) { console.error(e); return fail(res, 500, "Unable to update shift."); }
}
module.exports = { getMyShifts, getShifts, createShift, updateShift };
