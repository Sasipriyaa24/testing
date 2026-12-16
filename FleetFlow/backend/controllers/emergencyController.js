const mongoose = require("mongoose");
const VehicleIssue = require("../models/VehicleIssue");
const Vehicle = require("../models/Vehicle");
const User = require("../models/User");
const MaintenanceWorkOrder = require("../models/MaintenanceWorkOrder");
const Trip = require("../models/Trip");
const DriverProfile = require("../models/DriverProfile");
const Assignment = require("../models/Assignment");
const LeaveRequest = require("../models/LeaveRequest");
const TripRequest = require("../models/TripRequest");
const { notifyUsers, safeNotify } = require("../services/notificationService");

const validId = (id) => mongoose.Types.ObjectId.isValid(id);
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const populateIssue = (q) => q.populate("vehicle", "registrationNumber vehicleNumber vehicleType make model status")
  .populate("reportedBy", "fullName email phone")
  .populate("trip", "tripId tripStatus pickupLocation destination scheduledStart scheduledEnd customer vehicle driver")
  .populate("assignedTo", "fullName role")
  .populate("replacementVehicle", "registrationNumber vehicleNumber vehicleType capacity status")
  .populate("replacementDriver", "fullName")
  .populate("replacementConfirmedBy", "fullName role")
  .populate("replacementTrip", "tripId tripStatus")
  .populate("maintenanceWorkOrder", "workOrderNumber status totalCost")
  .populate("resolvedBy", "fullName");

async function list(req, res) {
  try {
    const filter = { emergencyNumber: { $exists: true, $ne: "" } };
    if (req.query.status) filter.status = String(req.query.status).toUpperCase();
    if (req.query.severity) filter.severity = String(req.query.severity).toUpperCase();
    if (req.query.openOnly === "true") filter.status = { $nin: ["RESOLVED", "CLOSED"] };
    const q = String(req.query.search || "").trim();
    let query = VehicleIssue.find(filter).sort({ createdAt: -1 });
    query = populateIssue(query);
    let issues = await query.lean();
    if (q) {
      const needle = q.toLowerCase();
      issues = issues.filter(i => [i.emergencyNumber, i.vehicle?.registrationNumber, i.reportedBy?.fullName, i.issueType, i.emergencyType, i.description, i.status].some(v => String(v || "").toLowerCase().includes(needle)));
    }
    res.json({ success: true, count: issues.length, issues });
  } catch (e) { console.error("Emergency list error:", e); fail(res, 500, "Unable to load emergency cases."); }
}

async function detail(req, res) {
  try {
    if (!validId(req.params.id)) return fail(res, 400, "Invalid emergency ID.");
    const issue = await populateIssue(VehicleIssue.findOne({ _id: req.params.id, emergencyNumber: { $exists: true, $ne: "" } }).select("+attachments.data")).lean();
    if (!issue) return fail(res, 404, "Emergency case not found.");
    // Return attachment data only to authorised emergency managers.
    res.json({ success: true, issue });
  } catch (e) { console.error("Emergency detail error:", e); fail(res, 500, "Unable to load emergency details."); }
}


const ACTIVE_TRIP_STATUSES = ["SCHEDULED", "ASSIGNED", "IN_PROGRESS", "PAUSED"];

function intervalsOverlap(startA, endA, startB, endB) {
  const aStart = startA ? new Date(startA).getTime() : 0;
  const bStart = startB ? new Date(startB).getTime() : 0;
  const aEnd = endA ? new Date(endA).getTime() : aStart + 24 * 60 * 60 * 1000;
  const bEnd = endB ? new Date(endB).getTime() : bStart + 24 * 60 * 60 * 1000;
  return aStart < bEnd && bStart < aEnd;
}

async function replacementEligibility(issue, vehicleId, driverId) {
  const trip = issue.trip ? await Trip.findById(issue.trip).lean() : null;
  if (!trip) return { error: "This breakdown is not linked to a trip. A replacement can be recorded, but trip reassignment cannot be confirmed." };
  const request = await TripRequest.findOne({ trip: trip._id }).select("vehicleType passengerCount cargoWeight serviceType").lean();
  if (["COMPLETED", "CANCELLED"].includes(trip.tripStatus)) return { error: `Trip ${trip.tripId} is ${trip.tripStatus.toLowerCase()} and cannot be reassigned.` };
  if (!validId(vehicleId) || !validId(driverId)) return { error: "Select both a replacement vehicle and a replacement driver." };

  const [vehicle, driver, profile] = await Promise.all([
    Vehicle.findById(vehicleId),
    User.findOne({ _id: driverId, role: "DRIVER", isActive: { $ne: false }, accountStatus: { $ne: "INACTIVE" } }),
    DriverProfile.findOne({ user: driverId }).lean(),
  ]);
  if (!vehicle) return { error: "Replacement vehicle not found." };
  if (!driver) return { error: "Replacement driver was not found or is inactive." };
  if (String(vehicle._id) === String(issue.vehicle)) return { error: "The damaged vehicle cannot be its own replacement." };
  if (vehicle.status !== "AVAILABLE" || vehicle.safetyHold || vehicle.approvalStatus !== "APPROVED") return { error: "Replacement vehicle must be approved, AVAILABLE, and free of safety holds." };
  const now = new Date();
  const expiredDoc = (vehicle.documents || []).some(d => d.expiryDate && new Date(d.expiryDate) < now)
    || (vehicle.insurance?.expiryDate && new Date(vehicle.insurance.expiryDate) < now)
    || (vehicle.registration?.expiryDate && new Date(vehicle.registration.expiryDate) < now);
  if (expiredDoc) return { error: `Vehicle ${vehicle.registrationNumber} has expired documents and cannot be assigned.` };

  const requiredCapacity = Number(request?.passengerCount ?? trip.passengerCount ?? trip.requiredCapacity ?? 0);
  if (requiredCapacity > Number(vehicle.capacity || 0)) return { error: `Vehicle capacity (${vehicle.capacity}) is insufficient for this trip (${requiredCapacity} passengers).` };
  const requiredCargoKg = Number(request?.cargoWeight || 0);
  if (requiredCargoKg > Number(vehicle.payloadCapacityKg || 0)) return { error: `Vehicle payload capacity (${vehicle.payloadCapacityKg || 0} kg) is insufficient for this trip (${requiredCargoKg} kg).` };
  const requiredVehicleType = request?.vehicleType || trip.vehicleType;
  if (requiredVehicleType && vehicle.vehicleType && String(requiredVehicleType).toLowerCase() !== String(vehicle.vehicleType).toLowerCase()) return { error: `Replacement vehicle type must match the trip requirement (${requiredVehicleType}).` };

  if (!profile || !profile.availability || ["INACTIVE", "OFF_DUTY", "ON_TRIP"].includes(profile.status)) return { error: "Replacement driver is not currently available in their driver profile." };
  if (profile.licenseExpiry && new Date(profile.licenseExpiry) < now) return { error: "Replacement driver's licence has expired." };
  const start = trip.scheduledStart || now;
  const end = trip.scheduledEnd || new Date(new Date(start).getTime() + 24 * 60 * 60 * 1000);
  const [vehicleTrips, driverTrips, leave] = await Promise.all([
    Trip.find({ _id: { $ne: trip._id }, vehicle: vehicle._id, tripStatus: { $in: ACTIVE_TRIP_STATUSES } }).select("tripId scheduledStart scheduledEnd").lean(),
    Trip.find({ _id: { $ne: trip._id }, driver: driver._id, tripStatus: { $in: ACTIVE_TRIP_STATUSES } }).select("tripId scheduledStart scheduledEnd").lean(),
    LeaveRequest.findOne({ driver: driver._id, status: "APPROVED", startDate: { $lte: new Date(end).toISOString().slice(0, 10) }, endDate: { $gte: new Date(start).toISOString().slice(0, 10) } }).lean(),
  ]);
  if (vehicleTrips.some(t => intervalsOverlap(start, end, t.scheduledStart, t.scheduledEnd))) return { error: "Replacement vehicle has a conflicting trip during this trip's scheduled period." };
  if (driverTrips.some(t => intervalsOverlap(start, end, t.scheduledStart, t.scheduledEnd))) return { error: "Replacement driver has a conflicting trip during this trip's scheduled period." };
  if (leave) return { error: "Replacement driver has approved leave covering this trip." };
  return { trip, vehicle, driver, profile };
}

async function update(req, res) {
  try {
    if (!validId(req.params.id)) return fail(res, 400, "Invalid emergency ID.");
    const issue = await VehicleIssue.findOne({ _id: req.params.id, emergencyNumber: { $exists: true, $ne: "" } });
    if (!issue) return fail(res, 404, "Emergency case not found.");
    if (["CLOSED"].includes(issue.status)) return fail(res, 409, "Closed emergency cases cannot be changed.");
    const body = req.body || {};
    const notes = String(body.notes || "").trim().slice(0, 1000);
    const role = String(req.user.role || "").toUpperCase();
    const managerRoles = ["FLEET_MANAGER", "TRIP_MANAGER", "MAINTENANCE_MANAGER", "SUPER_ADMIN"];
    if (!managerRoles.includes(role)) return fail(res, 403, "You are not authorised to manage emergencies.");

    if (body.action === "ACKNOWLEDGE") {
      if (issue.status !== "OPEN") return fail(res, 409, "Only open cases can be acknowledged.");
      issue.status = "IN_REVIEW";
      issue.assignedTo = validId(body.assignedTo) ? body.assignedTo : req.user._id;
      issue.acknowledgedAt = new Date();
      issue.statusHistory.push({ status: issue.status, changedBy: req.user._id, notes: notes || "Emergency acknowledged and assigned." });
    } else if (body.action === "STATUS") {
      const next = String(body.status || "").toUpperCase();
      const allowed = { OPEN: ["IN_REVIEW"], IN_REVIEW: ["OPEN", "IN_PROGRESS"], IN_PROGRESS: ["IN_REVIEW", "RESOLVED"], RESOLVED: ["CLOSED"], CLOSED: [] };
      if (!allowed[issue.status]?.includes(next)) return fail(res, 409, `Cannot change emergency from ${issue.status} to ${next}.`);
      if (next === "RESOLVED" && issue.emergencyNumber && issue.safetyCheckStatus !== "PASSED") return fail(res, 409, "A breakdown cannot be resolved until the required vehicle safety check has passed.");
      if (next === "CLOSED" && issue.safetyCheckStatus !== "PASSED" && issue.emergencyNumber) return fail(res, 409, "Complete and pass the safety check before closing this emergency.");
      issue.status = next;
      if (body.resolutionNotes !== undefined) issue.resolutionNotes = String(body.resolutionNotes).trim().slice(0, 2000);
      if (next === "RESOLVED" || next === "CLOSED") { issue.resolvedAt = new Date(); issue.resolvedBy = req.user._id; }
      issue.statusHistory.push({ status: next, changedBy: req.user._id, notes });
    } else if (body.action === "ASSISTANCE") {
      if (!["FLEET_MANAGER", "TRIP_MANAGER", "MAINTENANCE_MANAGER", "SUPER_ADMIN"].includes(role)) return fail(res, 403, "Not authorised to update assistance.");
      if (body.roadsideAssistanceRequired !== undefined) issue.roadsideAssistanceRequired = Boolean(body.roadsideAssistanceRequired);
      if (body.roadsideProvider !== undefined) issue.roadsideProvider = String(body.roadsideProvider).trim().slice(0, 200);
      if (body.assistanceContact !== undefined) issue.assistanceContact = String(body.assistanceContact).trim().slice(0, 100);
      if (body.estimatedArrivalAt !== undefined) issue.estimatedArrivalAt = body.estimatedArrivalAt ? new Date(body.estimatedArrivalAt) : null;
      const next = String(body.assistanceStatus || issue.assistanceStatus).toUpperCase();
      const valid = ["NOT_REQUIRED", "PENDING", "DISPATCHED", "ARRIVED", "COMPLETED", "CANCELLED"];
      if (!valid.includes(next)) return fail(res, 400, "Invalid assistance status.");
      issue.assistanceStatus = next;
      if (next === "DISPATCHED" && !issue.assistanceDispatchedAt) issue.assistanceDispatchedAt = new Date();
      if (next === "ARRIVED" && !issue.assistanceArrivedAt) issue.assistanceArrivedAt = new Date();
      if (body.responseNotes !== undefined) issue.responseNotes = String(body.responseNotes).trim().slice(0, 2000);
      issue.statusHistory.push({ status: issue.status, changedBy: req.user._id, notes: `Roadside assistance updated: ${issue.assistanceStatus}. ${notes}`.trim() });
    } else if (body.action === "REPLACEMENT") {
      if (role !== "FLEET_MANAGER" && role !== "TRIP_MANAGER" && role !== "SUPER_ADMIN") return fail(res, 403, "Only fleet or trip management can coordinate replacement vehicles.");
      issue.replacementRequired = Boolean(body.replacementRequired);
      if (body.replacementVehicle !== undefined) {
        if (body.replacementVehicle && !validId(body.replacementVehicle)) return fail(res, 400, "Invalid replacement vehicle.");
        issue.replacementVehicle = body.replacementVehicle || null;
      }
      if (body.replacementDriver !== undefined) {
        if (body.replacementDriver && !validId(body.replacementDriver)) return fail(res, 400, "Invalid replacement driver.");
        issue.replacementDriver = body.replacementDriver || null;
      }
      if (body.tripImpact !== undefined) {
        const impact = String(body.tripImpact).toUpperCase();
        if (!["NONE", "DELAYED", "INTERRUPTED", "REASSIGNED", "CANCELLED"].includes(impact)) return fail(res, 400, "Invalid trip impact.");
        issue.tripImpact = impact;
      }
      if (body.estimatedDelayMinutes !== undefined) {
        const delay = Number(body.estimatedDelayMinutes);
        if (!Number.isFinite(delay) || delay < 0) return fail(res, 400, "Estimated delay must be zero or more.");
        issue.estimatedDelayMinutes = delay;
      }
      if (body.tripResolutionNotes !== undefined) issue.tripResolutionNotes = String(body.tripResolutionNotes).trim().slice(0, 2000);

      if (body.confirmReassignment === true) {
        if (!issue.replacementRequired) return fail(res, 400, "Mark replacement as required before confirming reassignment.");
        const check = await replacementEligibility(issue, issue.replacementVehicle, issue.replacementDriver);
        if (check.error) return fail(res, 409, check.error);
        const { trip, vehicle, driver, profile } = check;
        const oldVehicleId = trip.vehicle;
        const oldDriverId = trip.driver;
        const now = new Date();

        // Reserve the replacement vehicle with a conditional update to reduce double-assignment races.
        const reservedVehicle = await Vehicle.findOneAndUpdate(
          { _id: vehicle._id, status: "AVAILABLE", safetyHold: { $ne: true }, approvalStatus: "APPROVED" },
          { $set: { status: "ASSIGNED", assignedDriver: driver._id } },
          { new: true }
        );
        if (!reservedVehicle) return fail(res, 409, "The replacement vehicle was just assigned or is no longer available. Refresh and choose another vehicle.");

        let tripUpdateCommitted = false;
        let latestTripId = null;
        try {
          const latestTrip = await Trip.findOne({ _id: trip._id, tripStatus: { $in: ACTIVE_TRIP_STATUSES } });
          if (!latestTrip) throw new Error("Trip is no longer eligible for reassignment.");
          // Re-check conflicts after reserving the vehicle.
          const conflictingTrip = await Trip.findOne({
            _id: { $ne: latestTrip._id }, vehicle: vehicle._id, tripStatus: { $in: ACTIVE_TRIP_STATUSES },
            scheduledStart: { $lt: latestTrip.scheduledEnd || new Date(new Date(latestTrip.scheduledStart).getTime() + 86400000) },
            $or: [{ scheduledEnd: null }, { scheduledEnd: { $gt: latestTrip.scheduledStart } }],
          }).select("tripId").lean();
          if (conflictingTrip) throw new Error(`Replacement vehicle conflicts with trip ${conflictingTrip.tripId}.`);

          latestTrip.rescheduleHistory.push({
            oldScheduledStart: latestTrip.scheduledStart,
            oldScheduledEnd: latestTrip.scheduledEnd,
            newScheduledStart: latestTrip.scheduledStart,
            newScheduledEnd: latestTrip.scheduledEnd,
            oldDriver: oldDriverId || null,
            newDriver: driver._id,
            oldVehicle: oldVehicleId || null,
            newVehicle: vehicle._id,
            reason: `Emergency replacement for ${issue.emergencyNumber || "breakdown"}: ${issue.tripResolutionNotes || issue.description}`,
            rescheduledBy: req.user._id,
            rescheduledAt: now,
            changeType: "BREAKDOWN_REPLACEMENT",
            vehicleIssue: issue._id,
          });
          latestTrip.vehicle = vehicle._id;
          latestTrip.driver = driver._id;
          // A replacement driver must explicitly accept the reassigned trip in
          // the driver portal, including when the original trip was interrupted.
          latestTrip.tripStatus = "ASSIGNED";
          latestTrip.driverAcceptedAt = null;
          latestTrip._statusChangedBy = req.user._id;
          await latestTrip.save();
          tripUpdateCommitted = true;
          latestTripId = latestTrip._id;

          // Keep the damaged vehicle out of service until Maintenance releases it.
          await Vehicle.updateOne({ _id: issue.vehicle }, { $set: {
            status: "MAINTENANCE", safetyHold: true, safetyHoldReason: `Breakdown ${issue.emergencyNumber || issue._id}`,
            safetyHoldIssue: issue._id, assignedDriver: null,
          } });
          if (oldVehicleId && String(oldVehicleId) !== String(issue.vehicle) && String(oldVehicleId) !== String(vehicle._id)) {
            await Vehicle.updateOne({ _id: oldVehicleId, status: { $in: ["ASSIGNED", "ON_TRIP"] } }, { $set: { status: "AVAILABLE", assignedDriver: null } });
          }
          if (oldDriverId && String(oldDriverId) !== String(driver._id)) {
            await DriverProfile.updateOne({ user: oldDriverId, status: { $in: ["ASSIGNED", "ON_TRIP"] } }, { $set: { status: "AVAILABLE", assignedVehicle: null } });
          }
          await DriverProfile.updateOne({ user: driver._id }, { $set: { status: "ASSIGNED", availability: true, assignedVehicle: vehicle._id } });

          // Keep the vehicle-driver relationship visible in the Assignments
          // dashboard. Retire any prior active rows for either resource first
          // to satisfy the schema's unique ACTIVE-per-driver/per-vehicle indexes.
          await Assignment.updateMany(
            { assignmentStatus: "ACTIVE", $or: [
              { vehicle: vehicle._id }, { driver: driver._id },
              ...(oldVehicleId ? [{ vehicle: oldVehicleId }] : []),
              ...(oldDriverId ? [{ driver: oldDriverId }] : []),
            ] },
            { $set: { assignmentStatus: "UNASSIGNED", unassignedAt: now } }
          );
          await Assignment.create({
            vehicle: vehicle._id,
            driver: driver._id,
            assignedBy: req.user._id,
            assignmentStatus: "ACTIVE",
            assignedAt: now,
          });

          issue.replacementVehicle = vehicle._id;
          issue.replacementDriver = driver._id;
          issue.replacementAssignedAt = now;
          issue.replacementStatus = "ASSIGNED";
          issue.replacementConfirmedAt = now;
          issue.replacementConfirmedBy = req.user._id;
          issue.replacementTrip = latestTrip._id;
          issue.tripImpact = "REASSIGNED";
          issue.statusHistory.push({ status: issue.status, changedBy: req.user._id, notes: `Trip ${latestTrip.tripId} reassigned to vehicle ${vehicle.registrationNumber} and driver ${driver.fullName}.` });
          await issue.save();
          await safeNotify(() => notifyUsers({
            io: req.app.get("io"), recipients: [driver._id, issue.reportedBy, req.user._id].filter(Boolean),
            type: "TRIP_REASSIGNED", title: "Emergency trip reassigned",
            message: `Trip ${latestTrip.tripId} has been reassigned due to ${issue.emergencyNumber || "a vehicle breakdown"}.`,
            link: "/driver/trips", data: { tripId: String(latestTrip._id), issueId: String(issue._id), vehicleId: String(vehicle._id) }, priority: "HIGH",
          }));
        } catch (commitError) {
          await Assignment.updateMany(
            { vehicle: vehicle._id, driver: driver._id, assignmentStatus: "ACTIVE" },
            { $set: { assignmentStatus: "UNASSIGNED", unassignedAt: new Date() } }
          ).catch(() => {});
          if (tripUpdateCommitted && latestTripId) {
            await Trip.updateOne({ _id: latestTripId }, { $set: { vehicle: oldVehicleId || null, driver: oldDriverId || null }, $pop: { rescheduleHistory: 1 } }).catch(() => {});
            if (oldDriverId && String(oldDriverId) !== String(driver._id)) {
              await DriverProfile.updateOne({ user: oldDriverId }, { $set: { status: "ASSIGNED", availability: true, assignedVehicle: oldVehicleId || null } }).catch(() => {});
            }
            await DriverProfile.updateOne({ user: driver._id }, { $set: { status: "AVAILABLE", availability: true, assignedVehicle: null } }).catch(() => {});
          }
          await Vehicle.updateOne({ _id: vehicle._id, assignedDriver: driver._id }, { $set: { status: "AVAILABLE", assignedDriver: null } }).catch(() => {});
          throw commitError;
        }
      } else {
        issue.replacementStatus = issue.replacementRequired ? "PENDING" : "NOT_REQUIRED";
        issue.statusHistory.push({ status: issue.status, changedBy: req.user._id, notes: `Replacement selection saved (not yet confirmed). ${notes}`.trim() });
        await issue.save();
        const fresh = await populateIssue(VehicleIssue.findById(issue._id)).lean();
        return res.json({ success: true, message: "Replacement selection saved. Confirm reassignment to update the trip and reserve resources.", issue: fresh });
      }
    } else if (body.action === "DIAGNOSIS") {
      if (!["MAINTENANCE_MANAGER", "SUPER_ADMIN"].includes(role)) return fail(res, 403, "Only maintenance management can record diagnosis.");
      if (body.diagnosis !== undefined) issue.diagnosis = String(body.diagnosis).trim().slice(0, 2000);
      if (body.repairAction !== undefined) issue.repairAction = String(body.repairAction).trim().slice(0, 2000);
      if (body.responseNotes !== undefined) issue.responseNotes = String(body.responseNotes).trim().slice(0, 2000);
      issue.statusHistory.push({ status: issue.status, changedBy: req.user._id, notes: "Diagnosis/repair details updated." });
    } else if (body.action === "SAFETY_CHECK") {
      if (!["MAINTENANCE_MANAGER", "SUPER_ADMIN"].includes(role)) return fail(res, 403, "Only maintenance management can record the safety check.");
      const result = String(body.safetyCheckStatus || "").toUpperCase();
      if (!["PASSED", "FAILED", "PENDING"].includes(result)) return fail(res, 400, "Invalid safety check result.");
      if (result === "PASSED" && !String(body.safetyCheckNotes || "").trim()) return fail(res, 400, "Safety check notes are required.");
      issue.safetyCheckStatus = result;
      issue.safetyCheckNotes = String(body.safetyCheckNotes || "").trim().slice(0, 2000);
      if (result === "FAILED") issue.status = "IN_PROGRESS";
      issue.statusHistory.push({ status: issue.status, changedBy: req.user._id, notes: `Safety check ${result.toLowerCase()}: ${issue.safetyCheckNotes}` });
    } else return fail(res, 400, "Unsupported emergency action.");

    await issue.save();
    const fresh = await populateIssue(VehicleIssue.findById(issue._id)).lean();
    await safeNotify(() => notifyUsers({
      io: req.app.get("io"),
      recipients: [issue.reportedBy],
      type: "VEHICLE_EMERGENCY_UPDATED",
      title: "Emergency breakdown updated",
      message: `${issue.emergencyNumber || "Vehicle issue"} status: ${issue.status.replaceAll("_", " ")}.`,
      link: "/driver/issues",
      data: { issueId: String(issue._id), status: issue.status, assistanceStatus: issue.assistanceStatus },
      priority: issue.responsePriority === "CRITICAL" ? "CRITICAL" : "HIGH",
    }));
    res.json({ success: true, message: "Emergency case updated.", issue: fresh });
  } catch (e) { console.error("Emergency update error:", e); fail(res, 500, "Failed to update emergency case."); }
}


async function resources(req, res) {
  try {
    const now = new Date();
    const [allVehicles, users, profiles] = await Promise.all([
      Vehicle.find({ status: "AVAILABLE", safetyHold: { $ne: true }, approvalStatus: "APPROVED" })
        .select("_id registrationNumber vehicleNumber vehicleType make model capacity status approvalStatus documents insurance registration")
        .sort({ registrationNumber: 1 }).lean(),
      User.find({ role: "DRIVER", isActive: { $ne: false }, accountStatus: { $ne: "INACTIVE" } }).select("_id fullName email").sort({ fullName: 1 }).lean(),
      DriverProfile.find({}).lean(),
    ]);
    const profileMap = new Map(profiles.map(p => [String(p.user), p]));
    const vehicles = allVehicles.filter(v => {
      const expired = (v.documents || []).some(d => d.expiryDate && new Date(d.expiryDate) < now)
        || (v.insurance?.expiryDate && new Date(v.insurance.expiryDate) < now)
        || (v.registration?.expiryDate && new Date(v.registration.expiryDate) < now);
      return !expired;
    });
    const drivers = users.filter(u => {
      const p = profileMap.get(String(u._id));
      return p && p.availability !== false && ["AVAILABLE", "ASSIGNED"].includes(p.status)
        && (!p.licenseExpiry || new Date(p.licenseExpiry) >= now);
    }).map(u => ({ ...u, status: profileMap.get(String(u._id))?.status || "AVAILABLE" }));
    res.json({ success: true, vehicles, drivers });
  } catch (e) { console.error("Emergency resources error:", e); fail(res, 500, "Unable to load replacement options."); }
}

module.exports = { list, detail, update, resources };
