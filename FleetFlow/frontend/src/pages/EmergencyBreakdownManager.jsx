import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, RefreshCw, MapPin, Wrench, Truck, CheckCircle2, Clock, ShieldAlert, ExternalLink } from "lucide-react";
import { apiRequest, getStoredUser } from "../services/api";
import "./EmergencyBreakdownManager.css";

const label = v => String(v || "—").replaceAll("_", " ");
const dt = v => v ? new Date(v).toLocaleString("en-IN") : "—";

export default function EmergencyBreakdownManager() {
  const [user] = useState(getStoredUser() || {});
  const [issues, setIssues] = useState([]);
  const [resources, setResources] = useState({ vehicles: [], drivers: [] });
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [form, setForm] = useState({ roadsideAssistanceRequired: true, roadsideProvider: "", assistanceContact: "", assistanceStatus: "PENDING", estimatedArrivalAt: "", responseNotes: "", diagnosis: "", repairAction: "", safetyCheckStatus: "PENDING", safetyCheckNotes: "", resolutionNotes: "", tripImpact: "NONE", estimatedDelayMinutes: 0, tripResolutionNotes: "", replacementRequired: false, replacementVehicle: "", replacementDriver: "" });
  const role = String(user.role || "").toUpperCase();

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [r, options] = await Promise.all([apiRequest("/api/emergencies"), apiRequest("/api/emergencies/resources")]);
      setIssues(r.issues || []);
      setResources({ vehicles: options.vehicles || [], drivers: options.drivers || [] });
    }
    catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const openCase = async (item) => {
    setError(""); setMessage("");
    try {
      const r = await apiRequest(`/api/emergencies/${item._id}`);
      setSelected(r.issue);
      const i = r.issue;
      setForm({
        roadsideAssistanceRequired: Boolean(i.roadsideAssistanceRequired),
        roadsideProvider: i.roadsideProvider || "", assistanceContact: i.assistanceContact || "",
        assistanceStatus: i.assistanceStatus || "NOT_REQUIRED",
        estimatedArrivalAt: i.estimatedArrivalAt ? new Date(i.estimatedArrivalAt).toISOString().slice(0,16) : "",
        responseNotes: i.responseNotes || "", diagnosis: i.diagnosis || "", repairAction: i.repairAction || "",
        safetyCheckStatus: i.safetyCheckStatus || "PENDING", safetyCheckNotes: i.safetyCheckNotes || "",
        resolutionNotes: i.resolutionNotes || "", tripImpact: i.tripImpact || "NONE",
        estimatedDelayMinutes: i.estimatedDelayMinutes || 0, tripResolutionNotes: i.tripResolutionNotes || "",
        replacementRequired: Boolean(i.replacementRequired), replacementVehicle: i.replacementVehicle?._id || "",
        replacementDriver: i.replacementDriver?._id || "",
      });
    } catch (e) { setError(e.message); }
  };

  const act = async (payload) => {
    if (!selected) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const r = await apiRequest(`/api/emergencies/${selected._id}`, { method: "PATCH", body: JSON.stringify(payload) });
      setSelected(r.issue); setMessage(r.message || "Emergency updated."); await load();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const saveAssistance = () => act({ action: "ASSISTANCE", roadsideAssistanceRequired: form.roadsideAssistanceRequired, roadsideProvider: form.roadsideProvider, assistanceContact: form.assistanceContact, assistanceStatus: form.assistanceStatus, estimatedArrivalAt: form.estimatedArrivalAt || null, responseNotes: form.responseNotes });
  const saveDiagnosis = () => act({ action: "DIAGNOSIS", diagnosis: form.diagnosis, repairAction: form.repairAction, responseNotes: form.responseNotes });
  const saveReplacement = (confirmReassignment = false) => act({ action: "REPLACEMENT", replacementRequired: form.replacementRequired, replacementVehicle: form.replacementVehicle || null, replacementDriver: form.replacementDriver || null, tripImpact: form.tripImpact, estimatedDelayMinutes: Number(form.estimatedDelayMinutes), tripResolutionNotes: form.tripResolutionNotes, confirmReassignment });
  const saveSafety = () => act({ action: "SAFETY_CHECK", safetyCheckStatus: form.safetyCheckStatus, safetyCheckNotes: form.safetyCheckNotes });
  const createWorkOrder = async () => {
    setBusy(true); setError(""); setMessage("");
    try {
      const r = await apiRequest("/api/maintenance/work-orders", { method: "POST", body: JSON.stringify({ maintenanceRequest: selected._id, vehicle: selected.vehicle?._id, maintenanceType: "Emergency breakdown repair", priority: selected.severity || "HIGH", description: selected.description, notes: form.diagnosis || selected.diagnosis || "" }) });
      setMessage(`Work order ${r.workOrder?.workOrderNumber || r.order?.workOrderNumber || "created"} created.`);
      await openCase(selected); await load();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const visible = issues.filter(i => [i.emergencyNumber, i.vehicle?.registrationNumber, i.reportedBy?.fullName, i.description, i.status].some(v => String(v || "").toLowerCase().includes(search.toLowerCase())));
  const counts = { open: issues.filter(i => !["RESOLVED", "CLOSED"].includes(i.status)).length, critical: issues.filter(i => i.severity === "CRITICAL" && !["RESOLVED", "CLOSED"].includes(i.status)).length, repair: issues.filter(i => i.status === "IN_PROGRESS").length, resolved: issues.filter(i => ["RESOLVED", "CLOSED"].includes(i.status)).length };
  const updateForm = (key, value) => setForm(f => ({ ...f, [key]: value }));

  return <div className="eba-page">
    <header className="eba-header"><div><div className="eba-eyebrow">FLEET FLOW · INCIDENT RESPONSE</div><h1>Emergency Breakdown Assistance</h1><p>Coordinate roadside assistance, replacement vehicles, repairs and safety checks.</p></div><button className="eba-btn" onClick={load}><RefreshCw size={16}/> Refresh</button></header>
    {error && <div className="eba-alert error">{error}</div>}{message && <div className="eba-alert success">{message}</div>}
    <div className="eba-kpis">
      <div><span>Open cases</span><strong>{counts.open}</strong><small>Awaiting closure</small></div>
      <div className="danger"><span>Critical active</span><strong>{counts.critical}</strong><small>Require urgent attention</small></div>
      <div><span>In progress</span><strong>{counts.repair}</strong><small>Response or repair underway</small></div>
      <div><span>Resolved / closed</span><strong>{counts.resolved}</strong><small>Completed cases</small></div>
    </div>
    <div className="eba-layout">
      <section className="eba-panel eba-list-panel">
        <div className="eba-panel-head"><div><h2>Emergency queue</h2><p>All authorised vehicle issue reports</p></div><input aria-label="Search cases" placeholder="Search cases..." value={search} onChange={e => setSearch(e.target.value)}/></div>
        {loading ? <p className="eba-muted">Loading cases…</p> : visible.length ? visible.map(i => <button key={i._id} className={`eba-case ${selected?._id === i._id ? "selected" : ""}`} onClick={() => openCase(i)}>
          <div className="eba-case-top"><strong>{i.emergencyNumber || "Vehicle issue"}</strong><span className={`eba-pill ${String(i.severity).toLowerCase()}`}>{i.severity}</span></div>
          <div className="eba-case-title">{label(i.emergencyType || i.issueType)}</div>
          <p>{i.vehicle?.registrationNumber || i.vehicle?.vehicleNumber || "Vehicle"} · {i.reportedBy?.fullName || "Driver"}</p>
          <div className="eba-case-bottom"><span>{label(i.status)}</span><time>{dt(i.reportedAt || i.createdAt)}</time></div>
        </button>) : <div className="eba-empty"><AlertTriangle size={28}/><p>No emergency cases found.</p></div>}
      </section>
      <section className="eba-panel eba-detail-panel">
        {!selected ? <div className="eba-empty"><ShieldAlert size={34}/><h2>Select an emergency</h2><p>Open a case from the queue to view details and coordinate the response.</p></div> : <>
          <div className="eba-detail-head"><div><div className="eba-eyebrow">{selected.emergencyNumber || "BREAKDOWN CASE"}</div><h2>{label(selected.emergencyType || selected.issueType)}</h2><p>{selected.vehicle?.registrationNumber || selected.vehicle?.vehicleNumber} · Reported by {selected.reportedBy?.fullName || "Driver"}</p></div><span className={`eba-pill ${String(selected.severity).toLowerCase()}`}>{selected.severity}</span></div>
          <div className="eba-status-line"><span className={`eba-status ${String(selected.status).toLowerCase()}`}>{label(selected.status)}</span><span>Reported {dt(selected.reportedAt || selected.createdAt)}</span></div>
          <p className="eba-description">{selected.description}</p>
          <div className="eba-facts">
            <div><MapPin size={16}/><span><b>Location</b>{selected.location?.address || selected.location?.landmark || "Not provided"}{selected.location?.latitude != null && <small>{selected.location.latitude}, {selected.location.longitude}</small>}</span>{selected.location?.latitude != null && <a href={`https://www.google.com/maps?q=${selected.location.latitude},${selected.location.longitude}`} target="_blank" rel="noreferrer" aria-label="Open map"><ExternalLink size={15}/></a>}</div>
            <div><Truck size={16}/><span><b>Trip / impact</b>{selected.trip?.tripId || "No trip linked"} · {label(selected.tripImpact)}</span></div>
            <div><Clock size={16}/><span><b>Assistance</b>{label(selected.assistanceStatus)}{selected.estimatedArrivalAt && <small>ETA: {dt(selected.estimatedArrivalAt)}</small>}</span></div>
          </div>
          {selected.attachments?.length > 0 && <div className="eba-photos"><h3>Incident photographs ({selected.attachments.length}/5)</h3><div>{selected.attachments.map((a, idx) => <a key={idx} href={a.data} target="_blank" rel="noreferrer"><img src={a.data} alt={a.originalName || `Breakdown photo ${idx+1}`}/></a>)}</div></div>}
          <div className="eba-actions">
            {selected.status === "OPEN" && <button className="eba-btn primary" disabled={busy} onClick={() => act({ action: "ACKNOWLEDGE", notes: "Emergency acknowledged." })}><CheckCircle2 size={15}/> Acknowledge case</button>}
            {selected.status === "IN_REVIEW" && <button className="eba-btn primary" disabled={busy} onClick={() => act({ action: "STATUS", status: "IN_PROGRESS", notes: "Response started." })}>Start response</button>}
            {role === "MAINTENANCE_MANAGER" || role === "SUPER_ADMIN" ? <button className="eba-btn" disabled={busy || Boolean(selected.maintenanceWorkOrder)} onClick={createWorkOrder}><Wrench size={15}/>{selected.maintenanceWorkOrder ? `Work order ${selected.maintenanceWorkOrder.workOrderNumber || "linked"}` : "Create work order"}</button> : null}
          </div>
          <details open><summary>Roadside assistance</summary><div className="eba-form-grid">
            <label className="eba-check"><input type="checkbox" checked={form.roadsideAssistanceRequired} onChange={e => updateForm("roadsideAssistanceRequired", e.target.checked)}/> Assistance required</label>
            <label>Provider / vendor<input value={form.roadsideProvider} onChange={e => updateForm("roadsideProvider", e.target.value)} placeholder="Roadside service provider"/></label>
            <label>Contact number<input value={form.assistanceContact} onChange={e => updateForm("assistanceContact", e.target.value)} placeholder="Provider contact"/></label>
            <label>Assistance status<select value={form.assistanceStatus} onChange={e => updateForm("assistanceStatus", e.target.value)}>{["NOT_REQUIRED","PENDING","DISPATCHED","ARRIVED","COMPLETED","CANCELLED"].map(x => <option key={x} value={x}>{label(x)}</option>)}</select></label>
            <label>Estimated arrival<input type="datetime-local" value={form.estimatedArrivalAt} onChange={e => updateForm("estimatedArrivalAt", e.target.value)}/></label>
            <label className="wide">Response notes<textarea value={form.responseNotes} onChange={e => updateForm("responseNotes", e.target.value)} placeholder="Dispatch updates and coordination notes"/></label>
          </div><button className="eba-btn primary" disabled={busy} onClick={saveAssistance}>Save assistance details</button></details>
          <details><summary>Replacement vehicle and trip impact</summary>
          <p className="eba-muted">Select the replacement resources and save them first. Confirm reassignment only after reviewing the trip details; confirmation updates the trip assignment and records the breakdown history.</p>
          {selected.replacementStatus && <div className="eba-status-line"><span className={`eba-status ${String(selected.replacementStatus).toLowerCase()}`}>Replacement: {label(selected.replacementStatus)}</span>{selected.replacementConfirmedAt && <span>Confirmed {dt(selected.replacementConfirmedAt)}</span>}</div>}
          <div className="eba-form-grid">
            <label className="eba-check"><input type="checkbox" checked={form.replacementRequired} onChange={e => updateForm("replacementRequired", e.target.checked)}/> Replacement required</label>
            <label>Replacement vehicle<select value={form.replacementVehicle} onChange={e => updateForm("replacementVehicle", e.target.value)}><option value="">Select available vehicle</option>{resources.vehicles.map(v => <option key={v._id} value={v._id}>{v.registrationNumber || v.vehicleNumber} · {v.vehicleType}</option>)}</select></label>
            <label>Replacement driver<select value={form.replacementDriver} onChange={e => updateForm("replacementDriver", e.target.value)}><option value="">Select driver</option>{resources.drivers.map(d => <option key={d._id} value={d._id}>{d.fullName}{d.email ? ` · ${d.email}` : ""}</option>)}</select></label>
            <label>Trip impact<select value={form.tripImpact} onChange={e => updateForm("tripImpact", e.target.value)}>{["NONE","DELAYED","INTERRUPTED","REASSIGNED","CANCELLED"].map(x => <option key={x}>{x}</option>)}</select></label>
            <label>Estimated delay (minutes)<input type="number" min="0" value={form.estimatedDelayMinutes} onChange={e => updateForm("estimatedDelayMinutes", e.target.value)}/></label>
            <label className="wide">Trip resolution notes<textarea value={form.tripResolutionNotes} onChange={e => updateForm("tripResolutionNotes", e.target.value)}/></label>
          </div><div className="eba-actions"><button className="eba-btn" disabled={busy} onClick={() => saveReplacement(false)}>Save replacement selection</button><button className="eba-btn primary" disabled={busy || !form.replacementRequired || !form.replacementVehicle || !form.replacementDriver || !selected.trip} onClick={() => saveReplacement(true)}><CheckCircle2 size={15}/> Confirm trip reassignment</button></div></details>
          {(role === "MAINTENANCE_MANAGER" || role === "SUPER_ADMIN") && <details><summary>Diagnosis and repair</summary><div className="eba-form-grid">
            <label className="wide">Diagnosis<textarea value={form.diagnosis} onChange={e => updateForm("diagnosis", e.target.value)} placeholder="Technical diagnosis"/></label>
            <label className="wide">Repair action<textarea value={form.repairAction} onChange={e => updateForm("repairAction", e.target.value)} placeholder="Work performed / parts replaced"/></label>
          </div><button className="eba-btn primary" disabled={busy} onClick={saveDiagnosis}>Save diagnosis</button></details>}
          {(role === "MAINTENANCE_MANAGER" || role === "SUPER_ADMIN") && <details><summary>Safety inspection and resolution</summary><div className="eba-form-grid">
            <label>Safety result<select value={form.safetyCheckStatus} onChange={e => updateForm("safetyCheckStatus", e.target.value)}><option value="PENDING">Pending</option><option value="PASSED">Passed</option><option value="FAILED">Failed</option></select></label>
            <label className="wide">Safety check notes<textarea value={form.safetyCheckNotes} onChange={e => updateForm("safetyCheckNotes", e.target.value)} placeholder="Inspection results (required when passed)"/></label>
            <label className="wide">Resolution notes<textarea value={form.resolutionNotes} onChange={e => updateForm("resolutionNotes", e.target.value)}/></label>
          </div><div className="eba-actions"><button className="eba-btn primary" disabled={busy} onClick={saveSafety}>Save safety check</button>{selected.status === "IN_PROGRESS" && <button className="eba-btn primary" disabled={busy || form.safetyCheckStatus !== "PASSED"} onClick={() => act({ action: "STATUS", status: "RESOLVED", resolutionNotes: form.resolutionNotes, notes: "Repair and safety inspection completed." })}>Mark resolved</button>}{selected.status === "RESOLVED" && <button className="eba-btn primary" disabled={busy || selected.safetyCheckStatus !== "PASSED"} onClick={() => act({ action: "STATUS", status: "CLOSED", notes: "Emergency case closed after review." })}>Close case</button>}</div></details>}
          <details><summary>Case timeline</summary><div className="eba-timeline">{(selected.statusHistory || []).map((h, idx) => <div key={idx}><span className="dot"/><div><b>{label(h.status)}</b><small>{dt(h.changedAt)}</small>{h.notes && <p>{h.notes}</p>}</div></div>)}</div></details>
        </>}
      </section>
    </div>
  </div>;
}
