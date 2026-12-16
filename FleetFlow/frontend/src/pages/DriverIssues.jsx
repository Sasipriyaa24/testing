import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Eye, Plus, RefreshCw, MapPin, Camera, X, Navigation, ShieldAlert } from "lucide-react";
import { apiRequest } from "../services/api";
import DriverLayout from "./DriverLayout";
import "./DriverDashboard.css";

const cls = (s = "") => String(s).toLowerCase().replaceAll("_", "-");
const emergencyTypes = [
  ["BREAKDOWN", "General breakdown"], ["ENGINE_BREAKDOWN", "Engine breakdown"],
  ["TYRE_PUNCTURE", "Tyre puncture"], ["BRAKE_FAILURE", "Brake failure"],
  ["OVERHEATING", "Overheating"], ["ELECTRICAL_FAILURE", "Electrical failure"],
  ["ACCIDENT", "Accident"], ["OTHER", "Other"],
];
const emptyForm = () => ({
  issueType: "ENGINE", emergencyType: "ENGINE_BREAKDOWN", severity: "HIGH",
  description: "", passengerSafety: "SAFE",
  location: { latitude: "", longitude: "", address: "", landmark: "" }, attachments: [],
});

function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ data: reader.result, originalName: file.name });
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

export default function DriverIssues() {
  const [issues, setIssues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setIssues((await apiRequest("/api/driver/issues")).issues || []); }
    catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const captureLocation = () => {
    if (!navigator.geolocation) { setError("GPS is not available in this browser. Enter your location manually."); return; }
    setLocating(true); setError("");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setForm(f => ({ ...f, location: { ...f.location, latitude: String(coords.latitude), longitude: String(coords.longitude) } }));
        setLocating(false);
      },
      () => { setError("Unable to get GPS location. Allow location access or enter the location manually."); setLocating(false); },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
    );
  };

  const addPhotos = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (form.attachments.length + files.length > 5) { setError("You can upload a maximum of 5 photographs per breakdown report."); return; }
    const valid = files.filter(file => ["image/jpeg", "image/png", "image/webp"].includes(file.type));
    if (valid.length !== files.length) { setError("Only JPEG, PNG and WebP images are supported."); return; }
    if (valid.some(file => file.size > 1200000)) { setError("Each photo must be 1.2 MB or smaller."); return; }
    try {
      const added = await Promise.all(valid.map(readFile));
      setForm(f => ({ ...f, attachments: [...f.attachments, ...added] }));
      setError("");
    } catch (e) { setError(e.message); }
  };

  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      const payload = {
        ...form,
        location: {
          ...form.location,
          latitude: form.location.latitude === "" ? null : Number(form.location.latitude),
          longitude: form.location.longitude === "" ? null : Number(form.location.longitude),
        },
      };
      const r = await apiRequest("/api/driver/issues", { method: "POST", body: JSON.stringify(payload) });
      setIssues(x => [r.issue, ...x]);
      setMessage(r.message || "Emergency report submitted successfully.");
      setOpen(false); setForm(emptyForm());
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const statusDetail = (i) => [
    i.location?.address, i.location?.landmark,
    i.location?.latitude != null && i.location?.longitude != null ? `${i.location.latitude}, ${i.location.longitude}` : null,
  ].filter(Boolean).join(" · ");

  return <DriverLayout title="Emergency Breakdown Assistance" subtitle="Report a vehicle emergency and track the response until resolution">
    <div className="driver-toolbar">
      <div><h2>My Emergency Reports</h2><p>Report breakdowns, share the location and track maintenance progress.</p></div>
      <div className="driver-actions">
        <button className="driver-button" onClick={load}><RefreshCw size={16}/> Refresh</button>
        <button className="driver-button primary" onClick={() => { setForm(emptyForm()); setOpen(true); }}><Plus size={16}/> Report Emergency</button>
      </div>
    </div>
    <div className="driver-alert" style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
      <ShieldAlert size={20}/><span>If anyone is in danger, move to a safe place and contact local emergency services. Do not delay urgent safety action to submit this report.</span>
    </div>
    {error && <div className="driver-alert error">{error}</div>}
    {message && <div className="driver-alert success">{message}</div>}
    {loading ? <div className="driver-loading"><div className="driver-loading-text"><div className="driver-spinner"/><p>Loading emergency reports...</p></div></div> : <section className="driver-panel">
      {issues.length ? <div className="driver-issue-list">{issues.map(i => <div className="driver-issue-item" key={i._id}>
        <div className="driver-issue-item-head"><div className="driver-inline"><AlertTriangle size={18}/><h3>{i.emergencyNumber || "Vehicle issue"} · {String(i.emergencyType || i.issueType).replaceAll("_", " ")}</h3><span className={`driver-badge ${cls(i.status)}`}>{String(i.status).replaceAll("_", " ")}</span></div><span className="driver-muted">{new Date(i.reportedAt || i.createdAt).toLocaleString()}</span></div>
        <p>{i.description}</p>
        <div className="driver-inline" style={{ marginTop: 10, fontSize: 12 }}>
          <span>Vehicle: <strong>{i.vehicle?.registrationNumber || i.vehicle?.vehicleNumber || "—"}</strong></span>
          {i.trip?.tripId && <span>Trip: <strong>{i.trip.tripId}</strong></span>}
          <span>Severity: <strong>{i.severity}</strong></span>
        </div>
        {statusDetail(i) && <p className="driver-muted" style={{ marginTop: 8 }}><MapPin size={14} style={{ verticalAlign: "middle" }}/> {statusDetail(i)}</p>}
        <div className="driver-inline" style={{ marginTop: 8, fontSize: 12 }}>
          <span>Roadside assistance: <strong>{String(i.assistanceStatus || "NOT_REQUIRED").replaceAll("_", " ")}</strong></span>
          <span>Safety check: <strong>{String(i.safetyCheckStatus || "PENDING").replaceAll("_", " ")}</strong></span>
        </div>
        <div className="driver-actions" style={{ marginTop: 10 }}><button className="driver-button" onClick={() => setSelected(i)}><Eye size={15}/> View Details</button></div>
      </div>)}</div> : <div className="driver-empty"><AlertTriangle size={38}/><h3>No emergency reports</h3><p>Use Report Emergency if your assigned vehicle breaks down or an emergency occurs.</p></div>}
    </section>}

    {open && <div className="driver-modal-backdrop"><div className="driver-modal" style={{ maxWidth: 760, maxHeight: "92vh", overflowY: "auto" }}>
      <div className="driver-modal-head"><h2>Report an Emergency</h2><button type="button" className="driver-icon-button" onClick={() => setOpen(false)}>×</button></div>
      <form className="driver-form" onSubmit={submit}>
        <div className="driver-form-group"><label>Emergency type</label><select className="driver-select" value={form.emergencyType} onChange={e => setForm({ ...form, emergencyType: e.target.value, issueType: e.target.value.includes("ENGINE") || e.target.value === "OVERHEATING" ? "ENGINE" : e.target.value.includes("TYRE") ? "TYRE" : e.target.value.includes("BRAKE") ? "BRAKE" : e.target.value.includes("ELECTRICAL") ? "ELECTRICAL" : e.target.value === "ACCIDENT" ? "OTHER" : form.issueType })}>{emergencyTypes.map(([v,l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <div className="driver-form-group"><label>Severity</label><select className="driver-select" value={form.severity} onChange={e => setForm({ ...form, severity: e.target.value })}><option value="MEDIUM">Medium</option><option value="HIGH">High</option><option value="CRITICAL">Critical</option></select></div>
        <div className="driver-form-group"><label>Safety condition</label><select className="driver-select" value={form.passengerSafety} onChange={e => setForm({ ...form, passengerSafety: e.target.value })}><option value="SAFE">Everyone is safe</option><option value="AT_RISK">Someone may be at risk</option><option value="ASSISTANCE_REQUIRED">Immediate assistance required</option></select></div>
        <div className="driver-form-group full"><label>Problem description</label><textarea className="driver-input" required minLength="5" maxLength="2000" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="Describe the problem, warning lights, vehicle symptoms and what happened."/></div>
        <div className="driver-form-group full">
          <label>Breakdown location</label>
          <div className="driver-actions"><button type="button" className="driver-button" onClick={captureLocation} disabled={locating}><Navigation size={15}/>{locating ? "Getting location..." : "Use my GPS location"}</button></div>
          <div className="driver-inline" style={{ marginTop: 8 }}>
            <input className="driver-input" placeholder="Latitude" value={form.location.latitude} onChange={e => setForm(f => ({ ...f, location: { ...f.location, latitude: e.target.value } }))}/>
            <input className="driver-input" placeholder="Longitude" value={form.location.longitude} onChange={e => setForm(f => ({ ...f, location: { ...f.location, longitude: e.target.value } }))}/>
          </div>
          <input className="driver-input" style={{ marginTop: 8 }} placeholder="Road / address / town" value={form.location.address} onChange={e => setForm(f => ({ ...f, location: { ...f.location, address: e.target.value } }))}/>
          <input className="driver-input" style={{ marginTop: 8 }} placeholder="Nearby landmark (optional)" value={form.location.landmark} onChange={e => setForm(f => ({ ...f, location: { ...f.location, landmark: e.target.value } }))}/>
        </div>
        <div className="driver-form-group full">
          <label><Camera size={15} style={{ verticalAlign: "middle" }}/> Breakdown photographs ({form.attachments.length}/5)</label>
          <p className="driver-muted">Optional. JPEG, PNG or WebP. Maximum 5 images, 1.2 MB each.</p>
          <input className="driver-input" type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={form.attachments.length >= 5} onChange={addPhotos}/>
          {form.attachments.length > 0 && <div className="driver-inline" style={{ flexWrap: "wrap", marginTop: 10 }}>{form.attachments.map((photo, idx) => <div key={`${photo.originalName}-${idx}`} style={{ width: 112, position: "relative" }}>
            <img src={photo.data} alt={photo.originalName} style={{ width: 112, height: 82, objectFit: "cover", borderRadius: 8 }}/>
            <button type="button" className="driver-icon-button" aria-label="Remove photo" onClick={() => setForm(f => ({ ...f, attachments: f.attachments.filter((_, n) => n !== idx) }))} style={{ position: "absolute", top: 2, right: 2 }}><X size={14}/></button>
            <small style={{ display: "block", overflowWrap: "anywhere" }}>{photo.originalName}</small>
          </div>)}</div>}
        </div>
        <div className="driver-form-actions"><button type="button" className="driver-button" onClick={() => setOpen(false)}>Cancel</button><button className="driver-button primary" disabled={busy}>{busy ? "Submitting..." : "Submit Emergency"}</button></div>
      </form>
    </div></div>}

    {selected && <div className="driver-modal-backdrop"><div className="driver-modal" style={{ maxWidth: 680, maxHeight: "90vh", overflowY: "auto" }}><div className="driver-modal-head"><h2>{selected.emergencyNumber || "Issue details"}</h2><button className="driver-icon-button" onClick={() => setSelected(null)}>×</button></div>
      <p><strong>Status:</strong> {String(selected.status).replaceAll("_", " ")} · <strong>Severity:</strong> {selected.severity}</p>
      <p>{selected.description}</p>
      <p><strong>Location:</strong> {statusDetail(selected) || "Not provided"}</p>
      <p><strong>Roadside assistance:</strong> {String(selected.assistanceStatus || "NOT_REQUIRED").replaceAll("_", " ")}</p>
      {selected.estimatedArrivalAt && <p><strong>Estimated assistance arrival:</strong> {new Date(selected.estimatedArrivalAt).toLocaleString()}</p>}
      <p><strong>Safety check:</strong> {String(selected.safetyCheckStatus || "PENDING").replaceAll("_", " ")}</p>
      {selected.resolutionNotes && <p><strong>Resolution:</strong> {selected.resolutionNotes}</p>}
      {selected.statusHistory?.length > 0 && <><h3>Status history</h3>{selected.statusHistory.map((h, idx) => <p key={idx}>{new Date(h.changedAt).toLocaleString()} — <strong>{String(h.status).replaceAll("_", " ")}</strong> {h.notes}</p>)}</>}
      <div className="driver-form-actions"><button className="driver-button" onClick={() => setSelected(null)}>Close</button></div>
    </div></div>}
  </DriverLayout>;
}
