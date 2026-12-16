const mongoose = require("mongoose");
const Attendance = require("../models/Attendance");
const LeaveRequest = require("../models/LeaveRequest");
const DriverShift = require("../models/DriverShift");
const User = require("../models/User");
const dayKey = (date = new Date()) => date.toISOString().slice(0, 10);
const validDay = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00.000Z`)) && new Date(`${v}T00:00:00.000Z`).toISOString().slice(0, 10) === v;
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const managerRoles = ["SUPER_ADMIN", "FLEET_MANAGER", "TRIP_MANAGER", "DISPATCHER"];
const isManager = (req) => managerRoles.includes(req.user.role);

async function checkIn(req, res) {
  try {
    const date = dayKey();
    const leave = await LeaveRequest.findOne({ driver: req.user._id, status: "APPROVED", startDate: { $lte: date }, endDate: { $gte: date } });
    if (leave) return fail(res, 409, "You are on approved leave today. Contact your manager if this is incorrect.");
    let record = await Attendance.findOne({ driver: req.user._id, workDate: date });
    if (record?.checkIn) return fail(res, 409, "You have already checked in today.");
    if (record) {
      record.checkIn = new Date();
      record.checkOut = null;
      record.status = "PRESENT";
      await record.save();
    } else {
      record = await Attendance.create({ driver: req.user._id, workDate: date, checkIn: new Date(), status: "PRESENT" });
    }
    return res.status(201).json({ success: true, message: "Check-in recorded.", attendance: record });
  } catch (e) {
    if (e.code === 11000) return fail(res, 409, "Attendance has already been marked for today.");
    console.error("Attendance check-in:", e); return fail(res, 500, "Unable to record check-in.");
  }
}
async function checkOut(req, res) {
  try {
    const date = dayKey();
    const record = await Attendance.findOne({ driver: req.user._id, workDate: date });
    if (!record || !record.checkIn) return fail(res, 409, "Check in before checking out.");
    if (record.checkOut) return fail(res, 409, "You have already checked out today.");
    record.checkOut = new Date();
    await record.save();
    return res.json({ success: true, message: "Check-out recorded.", attendance: record });
  } catch (e) { console.error("Attendance check-out:", e); return fail(res, 500, "Unable to record check-out."); }
}
async function getMyAttendance(req, res) {
  try {
    const from = validDay(req.query.from) ? req.query.from : undefined;
    const to = validDay(req.query.to) ? req.query.to : undefined;
    const filter = { driver: req.user._id };
    if (from || to) filter.workDate = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
    const records = await Attendance.find(filter).sort({ workDate: -1 }).limit(180).lean();
    return res.json({ success: true, today: records.find(r => r.workDate === dayKey()) || null, records });
  } catch (e) { console.error(e); return fail(res, 500, "Unable to load attendance."); }
}
async function getAttendanceManagement(req, res) {
  if (!isManager(req)) return fail(res, 403, "Access denied.");
  try {
    const date = validDay(req.query.date) ? req.query.date : dayKey();
    const [records, drivers, pendingLeaves, approvedToday, shifts] = await Promise.all([
      Attendance.find({ workDate: date }).populate("driver", "fullName email phone role").sort({ checkIn: -1 }).lean(),
      User.find({ role: "DRIVER", isActive: true, accountStatus: "ACTIVE" }).select("fullName email phone").sort({ fullName: 1 }).lean(),
      LeaveRequest.find({ status: "PENDING" }).populate("driver", "fullName email").sort({ createdAt: 1 }).lean(),
      LeaveRequest.find({ status: "APPROVED", startDate: { $lte: date }, endDate: { $gte: date } }).populate("driver", "fullName email").lean(),
      DriverShift.find({ shiftDate: date, status: "SCHEDULED" }).populate("driver", "fullName email").lean()
    ]);
    const presentIds = new Set(records.filter(r => r.checkIn).map(r => String(r.driver?._id || r.driver)));
    const onLeaveIds = new Set(approvedToday.map(r => String(r.driver?._id || r.driver)));
    const attendanceRows = drivers.map(driver => ({
      driver, attendance: records.find(r => String(r.driver?._id) === String(driver._id)) || null,
      onLeave: onLeaveIds.has(String(driver._id)),
      expected: shifts.some(s => String(s.driver?._id) === String(driver._id))
    }));
    const present = records.filter(r => r.checkIn && !r.checkOut).length + records.filter(r => r.checkIn && r.checkOut).length;
    return res.json({ success: true, date, rows: attendanceRows, pendingLeaves, approvedLeaves: approvedToday, shifts, summary: {
      totalDrivers: drivers.length, checkedIn: presentIds.size, onLeave: onLeaveIds.size,
      absent: drivers.filter(d => shifts.some(sh => String(sh.driver?._id) === String(d._id)) && !presentIds.has(String(d._id)) && !onLeaveIds.has(String(d._id))).length,
      scheduled: shifts.length, pendingLeaveRequests: pendingLeaves.length
    }});
  } catch (e) { console.error("Attendance management:", e); return fail(res, 500, "Unable to load driver attendance management."); }
}
async function markAttendance(req, res) {
  if (!isManager(req)) return fail(res, 403, "Access denied.");
  try {
    const { driverId, workDate, status, notes } = req.body;
    if (!mongoose.isValidObjectId(driverId) || !validDay(workDate)) return fail(res, 400, "A valid driver and work date are required.");
    if (!["PRESENT", "LATE", "ABSENT", "HALF_DAY", "ON_LEAVE"].includes(status)) return fail(res, 400, "Invalid attendance status.");
    const driver = await User.findOne({ _id: driverId, role: "DRIVER" });
    if (!driver) return fail(res, 404, "Driver not found.");
    const record = await Attendance.findOneAndUpdate({ driver: driverId, workDate }, { $set: { status, notes: String(notes || "").slice(0, 500), markedBy: req.user._id, ...(status === "ABSENT" || status === "ON_LEAVE" ? { checkIn: null, checkOut: null } : {}) } }, { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true });
    return res.json({ success: true, message: "Attendance updated.", attendance: record });
  } catch (e) { if (e.code === 11000) return fail(res, 409, "Attendance record already exists."); console.error(e); return fail(res, 500, "Unable to update attendance."); }
}
module.exports = { checkIn, checkOut, getMyAttendance, getAttendanceManagement, markAttendance, validDay, dayKey, isManager, fail };
