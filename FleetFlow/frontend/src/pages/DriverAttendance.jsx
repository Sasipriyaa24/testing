import { useCallback, useEffect, useState } from "react";
import { CalendarCheck, Clock3, LogIn, LogOut, RefreshCw } from "lucide-react";
import DriverLayout from "./DriverLayout";
import { apiRequest } from "../services/api";
import "./DriverAttendance.css";
const dateLabel = (v) => v ? new Date(`${v}T00:00:00`).toLocaleDateString() : "—";
const timeLabel = (v) => v ? new Date(v).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—";
export default function DriverAttendance() {
  const [data, setData] = useState({ records: [], today: null });
  const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false);
  const [error, setError] = useState(""); const [success, setSuccess] = useState("");
  const load = useCallback(async () => { setLoading(true); setError(""); try { setData(await apiRequest("/api/attendance/me")); } catch(e) { setError(e.message); } finally { setLoading(false); } }, []);
  useEffect(() => { load(); }, [load]);
  const act = async (kind) => { setBusy(true); setError(""); setSuccess(""); try { const r = await apiRequest(`/api/attendance/${kind}`, { method: "POST", body: JSON.stringify({}) }); setSuccess(r.message); await load(); } catch(e) { setError(e.message); } finally { setBusy(false); } };
  const today = data.today;
  return <DriverLayout title="Driver Attendance" subtitle="Record your workday and review your attendance history">
    <div className="da-toolbar"><div><h2>Today's Attendance</h2><p>Attendance date: {new Date().toLocaleDateString()}</p></div><button className="driver-button" onClick={load} disabled={loading}><RefreshCw size={16}/> Refresh</button></div>
    {error && <div className="driver-alert error" role="alert">{error}</div>}{success && <div className="da-success" role="status">{success}</div>}
    <div className="da-summary">
      <div className="driver-card"><div className="driver-card-icon"><CalendarCheck size={20}/></div><div><span>Status</span><strong>{today?.checkOut ? "Completed" : today?.checkIn ? "Present" : "Not checked in"}</strong></div></div>
      <div className="driver-card"><div className="driver-card-icon"><LogIn size={20}/></div><div><span>Check-in</span><strong>{timeLabel(today?.checkIn)}</strong></div></div>
      <div className="driver-card"><div className="driver-card-icon"><LogOut size={20}/></div><div><span>Check-out</span><strong>{timeLabel(today?.checkOut)}</strong></div></div>
      <div className="driver-card"><div className="driver-card-icon"><Clock3 size={20}/></div><div><span>Hours worked</span><strong>{today?.checkIn && today?.checkOut ? `${((new Date(today.checkOut)-new Date(today.checkIn))/3600000).toFixed(2)} hrs` : "—"}</strong></div></div>
    </div>
    <section className="driver-panel da-panel"><h2>Mark Attendance</h2><p>Check in when your workday starts and check out when it ends.</p><div className="da-actions"><button className="driver-button primary" onClick={() => act("check-in")} disabled={busy || loading || Boolean(today?.checkIn)}><LogIn size={17}/> {busy ? "Please wait…" : "Check In"}</button><button className="driver-button" onClick={() => act("check-out")} disabled={busy || loading || !today?.checkIn || Boolean(today?.checkOut)}><LogOut size={17}/> Check Out</button></div><small>Attendance is recorded by the server using the current date. Approved leave prevents check-in.</small></section>
    <section className="driver-panel da-panel"><h2>Attendance History</h2>{loading ? <p>Loading attendance…</p> : <div className="driver-table-wrap"><table className="driver-table"><thead><tr><th>Date</th><th>Check-in</th><th>Check-out</th><th>Status</th><th>Hours</th></tr></thead><tbody>{data.records.map(r => <tr key={r._id}><td>{dateLabel(r.workDate)}</td><td>{timeLabel(r.checkIn)}</td><td>{timeLabel(r.checkOut)}</td><td><span className={`driver-badge ${(r.status || "").toLowerCase().replaceAll("_","-")}`}>{(r.status || "PRESENT").replaceAll("_"," ")}</span></td><td>{r.checkIn && r.checkOut ? `${((new Date(r.checkOut)-new Date(r.checkIn))/3600000).toFixed(2)} hrs` : "—"}</td></tr>)}{!data.records.length && <tr><td colSpan="5" className="driver-empty">No attendance records yet.</td></tr>}</tbody></table></div>}</section>
  </DriverLayout>;
}
