import { useCallback, useEffect, useMemo, useState } from "react";
import { Bot, Calendar, CheckCircle, Eye, RefreshCw, Search, Sparkles, Truck, X, XCircle } from "lucide-react";
import FleetManagerLayout from "./FleetManagerLayout";
import { apiRequest } from "../services/api";
import { Pagination } from "../components/Pagination";
import DashboardExportButtons from "../components/DashboardExportButtons";

const STATUSES = ["PENDING", "REVIEWED", "ACCEPTED", "TRIP_CREATED", "REJECTED", "CANCELLED"];
const emptySchedule = { vehicle: "", driver: "", scheduledStart: "", scheduledEnd: "", distance: 0, estimatedOperatingCost: "", notes: "" };

function dateTimeValue(request) {
  const base = request?.requestedDate ? new Date(request.requestedDate) : new Date(Date.now() + 3600000);
  if (Number.isNaN(base.getTime())) return new Date(Date.now() + 3600000).toISOString().slice(0, 16);
  if (request?.requestedTime && /^\d{1,2}:\d{2}$/.test(request.requestedTime)) {
    const [h, m] = request.requestedTime.split(":").map(Number);
    base.setHours(h, m, 0, 0);
  }
  const local = new Date(base.getTime() - base.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

const fmtDate = (value) => value ? new Date(value).toLocaleString() : "—";

export default function TripRequestsPage() {
  const [requests, setRequests] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [modal, setModal] = useState(null);
  const [schedule, setSchedule] = useState(emptySchedule);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [pagination, setPagination] = useState(null);
  const [saving, setSaving] = useState(false);
  const [aiAssigning, setAiAssigning] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [r, v, d] = await Promise.all([
        apiRequest(`/api/trip-requests?search=${encodeURIComponent(search)}&status=${status}&page=${page}&limit=${limit}`),
        apiRequest("/api/vehicles?status=AVAILABLE&page=1&limit=100"),
        apiRequest("/api/drivers?status=AVAILABLE&page=1&limit=100"),
      ]);
      setRequests(r.requests || []);
      setPagination(r.pagination || null);
      setVehicles(v.vehicles || []);
      setDrivers(d.drivers || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [search, status, page, limit]);

  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);

  const counts = useMemo(() => STATUSES.reduce((acc, key) => ({ ...acc, [key]: requests.filter(r => r.status === key).length }), {}), [requests]);
  const eligibleVehicles = vehicles.filter((v) => (v.ownershipType !== "DRIVER_OWNED" || v.approvalStatus === "APPROVED") && !["MAINTENANCE", "INACTIVE", "ON_TRIP"].includes(v.status));
  const selectedVehicle = eligibleVehicles.find((v) => v._id === schedule.vehicle);
  useEffect(() => {
    if (selectedVehicle?.ownershipType === "DRIVER_OWNED") {
      const ownerId = selectedVehicle.ownerId?._id || selectedVehicle.ownerId || "";
      setSchedule((current) => current.driver === ownerId ? current : ({ ...current, driver: ownerId }));
    }
  }, [selectedVehicle?._id, selectedVehicle?.ownershipType, selectedVehicle?.ownerId?._id, selectedVehicle?.ownerId]);

  const updateStatus = async (request, nextStatus) => {
    try {
      const body = { status: nextStatus };
      if (nextStatus === "REJECTED") {
        const reason = window.prompt("Reason for rejecting this request:", "") || "";
        body.rejectionReason = reason;
      }
      const result = await apiRequest(`/api/trip-requests/${request._id}/status`, { method: "PATCH", body: JSON.stringify(body) });
      setSuccess(result.message);
      load();
    } catch (e) {
      setError(e.message);
    }
  };

  const openSchedule = (request) => {
    setSchedule({ ...emptySchedule, scheduledStart: dateTimeValue(request), notes: request.specialInstructions || "", estimatedOperatingCost: request.aiAssignment?.estimatedCost != null ? String(Math.round(Number(request.aiAssignment.estimatedCost))) : "" });
    setModal({ type: "schedule", request });
  };

  const aiAssign = async (request) => {
    if (!request?._id || aiAssigning) return;
    setAiAssigning(request._id);
    setError("");
    setSuccess("");
    try {
      const result = await apiRequest(`/api/trip-requests/${request._id}/ai-assign`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      const score = result.ai?.score != null ? ` Match score: ${result.ai.score}/100.` : "";
      setSuccess(`${result.message}${score}`);
      load();
    } catch (e) {
      setError(e.message || "AI could not assign this trip.");
    } finally {
      setAiAssigning(null);
    }
  };

  const submitSchedule = async (e) => {
    e.preventDefault();
    if (!modal?.request) return;
    setSaving(true);
    setError("");
    try {
      const result = await apiRequest(`/api/trip-requests/${modal.request._id}/schedule`, { method: "POST", body: JSON.stringify(schedule) });
      setSuccess(result.message);
      setModal(null);
      load();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <FleetManagerLayout title="Trip Requests">
      <div className="fm-toolbar">
        <div><h2>Customer Trip Requests</h2></div>
        <div className="fm-actions"><button onClick={load}><RefreshCw size={16}/> Refresh</button></div>
      </div>

      {error && <div className="fm-alert error">{error}<button onClick={() => setError("")}><X size={14}/></button></div>}
      {success && <div className="fm-alert success">{success}<button onClick={() => setSuccess("")}><X size={14}/></button></div>}

      <div className="fm-stats">
        <div className="fm-stat"><div className="fm-stat-icon"><Calendar size={18}/></div><div><span>Pending</span><strong>{counts.PENDING || 0}</strong></div></div>
        <div className="fm-stat"><div className="fm-stat-icon"><Eye size={18}/></div><div><span>Reviewed</span><strong>{counts.REVIEWED || 0}</strong></div></div>
        <div className="fm-stat"><div className="fm-stat-icon"><CheckCircle size={18}/></div><div><span>Accepted</span><strong>{counts.ACCEPTED || 0}</strong></div></div>
        <div className="fm-stat"><div className="fm-stat-icon"><Truck size={18}/></div><div><span>Scheduled</span><strong>{counts.TRIP_CREATED || 0}</strong></div></div>
        <div className="fm-stat"><div className="fm-stat-icon"><XCircle size={18}/></div><div><span>Rejected</span><strong>{counts.REJECTED || 0}</strong></div></div>
      </div>

      <div className="fm-card">
        <div className="fm-filters">
          <div className="fm-search"><Search size={17}/><input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} placeholder="Search request, customer, pickup, destination..."/></div>
          <select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="">All Status</option>{STATUSES.map(s => <option key={s} value={s}>{s.replaceAll("_", " ")}</option>)}</select>
        </div>
        {loading ? <div className="fm-loading"><div className="spinner"/>Loading customer requests...</div> : !requests.length ? <div className="fm-empty-state"><Calendar size={34}/><h3>No customer trip requests</h3><p>New requests submitted by customers will appear here.</p></div> : (
          <div className="fm-table-wrap"><table className="fm-table"><thead><tr><th>Request</th><th>Customer</th><th>Route</th><th>Requested</th><th>Service</th><th>Vehicle Requirement</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>{requests.map(r => <tr key={r._id}>
              <td><strong>{r.requestNumber}</strong></td>
              <td>{r.customer?.fullName || "Unknown"}<small>{r.customer?.email || ""}</small></td>
              <td>{r.pickupLocation} → {r.destination}</td>
              <td>{fmtDate(r.requestedDate)}{r.requestedTime ? <small>{r.requestedTime}</small> : null}</td>
              <td>{r.serviceType || "—"}</td>
              <td>{r.vehicleType || "Any suitable vehicle"}</td>
              <td><span className={`fm-badge ${r.status.toLowerCase().replaceAll("_", "-")}`}>{r.status.replaceAll("_", " ")}</span></td>
              <td><div className="fm-icon-actions">
                <button title="View" onClick={() => setModal({ type: "view", request: r })}><Eye size={16}/></button>
                {r.status === "PENDING" && <button title="Mark reviewed" onClick={() => updateStatus(r, "REVIEWED")}><Eye size={16}/></button>}
                {!["TRIP_CREATED", "REJECTED", "CANCELLED"].includes(r.status) && <button className="activate" title="Accept" onClick={() => updateStatus(r, "ACCEPTED")}><CheckCircle size={16}/></button>}
                {!["TRIP_CREATED", "REJECTED", "CANCELLED"].includes(r.status) && <button className="primary" title="Schedule trip manually" onClick={() => openSchedule(r)}><Truck size={16}/></button>}
                {!["TRIP_CREATED", "REJECTED", "CANCELLED"].includes(r.status) && <button className="ai-action" title="AI auto-assign best vehicle and driver" onClick={() => aiAssign(r)} disabled={aiAssigning === r._id || !!aiAssigning}><Bot size={16}/>{aiAssigning === r._id ? <span>AI...</span> : null}</button>}
                {!["TRIP_CREATED", "REJECTED", "CANCELLED"].includes(r.status) && <button className="danger" title="Reject" onClick={() => updateStatus(r, "REJECTED")}><XCircle size={16}/></button>}
              </div></td>
            </tr>)}</tbody>
          </table><Pagination page={pagination?.page||page} totalPages={pagination?.totalPages||1} total={pagination?.total||requests.length} limit={pagination?.limit||10} onPageChange={setPage} onLimitChange={(value)=>{setLimit(value);setPage(1)}}/></div>
        )}
        <DashboardExportButtons title="Fleet Manager Trip Requests" headers={["Request","Customer","Pickup","Destination","Requested Date","Requested Time","Service","Vehicle Requirement","Status"]} rows={requests.map(r=>[r.requestNumber || r._id,r.customer?.fullName || "—",r.pickupLocation || "—",r.destination || "—",r.requestedDate ? fmtDate(r.requestedDate) : "—",r.requestedTime || "—",r.serviceType || "—",r.vehicleType || "—",r.status || "—"])} />
      </div>

      {modal && <div className="fm-modal-backdrop" onMouseDown={() => setModal(null)}><div className="fm-modal wide" onMouseDown={e => e.stopPropagation()}>
        {modal.type === "view" ? <>
          <div className="fm-modal-head"><h2>{modal.request.requestNumber}</h2><button onClick={() => setModal(null)}><X/></button></div>
          <div className="fm-detail-grid">
            {[['Customer', modal.request.customer?.fullName || '—'], ['Email', modal.request.customer?.email || '—'], ['Pickup', modal.request.pickupLocation], ['Destination', modal.request.destination], ['Requested', `${fmtDate(modal.request.requestedDate)} ${modal.request.requestedTime || ''}`], ['Service Type', modal.request.serviceType || '—'], ['Vehicle Requirement', modal.request.vehicleType || '—'], ['Passengers', modal.request.passengerCount || 0], ['Cargo', modal.request.cargoDetails || '—'], ['Cargo Weight', modal.request.cargoWeight ? `${modal.request.cargoWeight} kg` : '—'], ['Status', modal.request.status.replaceAll('_', ' ')], ['Special Instructions', modal.request.specialInstructions || '—']].map(([a,b]) => <div key={a}><span>{a}</span><strong>{b}</strong></div>)}
          </div>
          {modal.request.assignmentSource === "AI" && modal.request.aiAssignment?.score != null && (
            <div className="fm-ai-result">
              <div className="fm-ai-result-head"><Sparkles size={17}/><strong>AI-Assisted Assignment</strong><span>{modal.request.aiAssignment.score}/100 match</span></div>
              <div className="fm-ai-metrics">
                <div><span>Vehicle</span><strong>{modal.request.aiAssignment.vehicle?.registrationNumber || "Assigned"}</strong></div>
                <div><span>Driver</span><strong>{modal.request.aiAssignment.driver?.fullName || "Assigned"}</strong></div>
                <div><span>Distance</span><strong>{modal.request.aiAssignment.estimatedDistanceKm != null ? `${Number(modal.request.aiAssignment.estimatedDistanceKm).toFixed(1)} km` : "Unavailable"}</strong></div>
                <div><span>ETA</span><strong>{modal.request.aiAssignment.estimatedDurationMinutes != null ? `${Math.round(Number(modal.request.aiAssignment.estimatedDurationMinutes))} min` : "Unavailable"}</strong></div>
                <div><span>Est. Cost</span><strong>{modal.request.aiAssignment.estimatedCost != null ? `₹${Math.round(Number(modal.request.aiAssignment.estimatedCost)).toLocaleString("en-IN")}` : "Unavailable"}</strong></div>
                <div><span>Candidates</span><strong>{modal.request.aiAssignment.candidateCount || "—"}</strong></div>
              </div>
              {modal.request.aiAssignment.components ? <div className="fm-ai-components">{Object.entries(modal.request.aiAssignment.components).map(([key,value]) => <span key={key}>{key.replace(/([A-Z])/g," $1").replace(/^./,x=>x.toUpperCase())}: <strong>{value}</strong></span>)}</div> : null}
              {modal.request.aiAssignment.reasons?.length ? <ul>{modal.request.aiAssignment.reasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul> : null}
            </div>
          )}
          {modal.request.trip && <div className="fm-alert success">Trip {modal.request.trip.tripId || "created"} is already associated with this request.</div>}
        </> : <form onSubmit={submitSchedule}>
          <div className="fm-modal-head"><h2>Schedule {modal.request.requestNumber}</h2><button type="button" onClick={() => setModal(null)}><X/></button></div>
          <div className="fm-detail-grid"><div><span>Customer</span><strong>{modal.request.customer?.fullName || "—"}</strong></div><div><span>Route</span><strong>{modal.request.pickupLocation} → {modal.request.destination}</strong></div></div>
          <div className="fm-form-grid">
            <label>Vehicle<select required value={schedule.vehicle} onChange={e => { const value=e.target.value; const next=eligibleVehicles.find(v=>v._id===value); setSchedule({...schedule, vehicle:value, driver:next?.ownershipType === "DRIVER_OWNED" ? (next.ownerId?._id || next.ownerId || "") : schedule.driver}); }}><option value="">Select available vehicle</option>{eligibleVehicles.map(v => <option key={v._id} value={v._id}>{v.vehicleNumber || v.registrationNumber} — {v.registrationNumber} ({v.ownershipType === "DRIVER_OWNED" ? `Owner: ${v.ownerId?.fullName || "Unknown"}` : "Company"})</option>)}</select></label>
            <label>Driver<select required disabled={selectedVehicle?.ownershipType === "DRIVER_OWNED"} value={schedule.driver} onChange={e => setSchedule({...schedule, driver: e.target.value})}><option value="">{selectedVehicle?.ownershipType === "DRIVER_OWNED" ? "Owner-driver selected automatically" : "Select available driver"}</option>{drivers.map(d => <option key={d._id} value={d._id}>{d.fullName} ({d.status})</option>)}</select>{selectedVehicle?.ownershipType === "DRIVER_OWNED" && <small>Driver-owned vehicle: only {selectedVehicle.ownerId?.fullName || "the owner-driver"} can be assigned.</small>}</label>
            <label>Scheduled Start<input required type="datetime-local" value={schedule.scheduledStart} onChange={e => setSchedule({...schedule, scheduledStart: e.target.value})}/></label>
            <label>Scheduled End<input type="datetime-local" value={schedule.scheduledEnd} onChange={e => setSchedule({...schedule, scheduledEnd: e.target.value})}/></label>
            <label>Distance (km)<input type="number" min="0" value={schedule.distance} onChange={e => setSchedule({...schedule, distance: e.target.value})}/></label>
            <label>Estimated Trip Budget (₹)<input type="number" min="0" step="0.01" placeholder="Enter estimated operating cost" value={schedule.estimatedOperatingCost} onChange={e => setSchedule({...schedule, estimatedOperatingCost: e.target.value})}/><small>Used by Finance Manager to compare actual approved costs against the estimate.</small></label>
            <label>Notes<textarea value={schedule.notes} onChange={e => setSchedule({...schedule, notes: e.target.value})}/></label>
          </div>
          <div className="fm-modal-foot"><button type="button" onClick={() => setModal(null)}>Cancel</button><button className="primary" disabled={saving}>{saving ? "Scheduling..." : "Accept & Schedule Trip"}</button></div>
        </form>}
      </div></div>}
    </FleetManagerLayout>
  );
}