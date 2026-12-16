const LeaveRequest = require("../models/LeaveRequest");
const DriverShift = require("../models/DriverShift");

const dayKey = (value) => new Date(value).toISOString().slice(0, 10);
const timeKey = (value) => {
  const d = new Date(value);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
};

/**
 * Returns a user-facing conflict message when a driver is not available for a trip.
 * Trip timestamps are treated as ISO instants; shift times are interpreted in UTC,
 * matching the date-key convention used by attendance records.
 */
async function driverAvailabilityConflict(driverId, start, end) {
  const startDate = dayKey(start);
  const endDate = dayKey(end || start);
  const leave = await LeaveRequest.findOne({
    driver: driverId,
    status: "APPROVED",
    startDate: { $lte: endDate },
    endDate: { $gte: startDate },
  }).lean();
  if (leave) {
    return `Driver is on approved leave from ${leave.startDate} to ${leave.endDate}. Choose another driver or reschedule the trip.`;
  }

  const shifts = startDate === endDate ? await DriverShift.find({
    driver: driverId,
    status: "SCHEDULED",
    shiftDate: startDate,
  }).lean() : [];

  if (shifts.length) {
    const startTime = timeKey(start);
    const endTime = end ? timeKey(end) : startTime;
    const overlapsShift = shifts.some((shift) => {
      // A trip scheduled on a shift date must overlap the assigned working window.
      if (startDate !== endDate || shift.shiftDate !== startDate) return false;
      const tripStart = startTime;
      const tripEnd = end ? endTime : startTime;
      if (shift.startTime <= shift.endTime) {
        return end ? tripStart < shift.endTime && tripEnd > shift.startTime
          : tripStart >= shift.startTime && tripStart < shift.endTime;
      }
      // Overnight shift: either side of midnight may overlap the trip.
      return end ? (tripStart >= shift.startTime || tripEnd <= shift.endTime)
        : (tripStart >= shift.startTime || tripStart < shift.endTime);
    });
    if (!overlapsShift) {
      return `Driver has a scheduled shift on ${startDate}, but the trip time falls outside that shift.`;
    }
  }
  return null;
}

module.exports = { driverAvailabilityConflict };
