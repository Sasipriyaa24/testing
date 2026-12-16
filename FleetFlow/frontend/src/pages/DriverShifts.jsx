import { useCallback, useEffect, useState } from "react";
import { CalendarDays, RefreshCw } from "lucide-react";
import DriverLayout from "./DriverLayout";
import { apiRequest } from "../services/api";
import "./DriverAttendance.css";
const dateLabel = v => v ? new Date(`${v}T00:00:00`).toLocaleDateString() : "—";
export default function DriverShifts(){
 const [shifts,setShifts]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState("");
 const load=useCallback(async()=>{setLoading(true);setError("");try{const r=await apiRequest("/api/shifts/me");setShifts(r.shifts||[]);}catch(e){setError(e.message);}finally{setLoading(false);}},[]);
 useEffect(()=>{load();},[load]);
 return <DriverLayout title="My Shifts" subtitle="View your upcoming assigned work schedule">
  <div className="da-toolbar"><div><h2>Assigned Shifts</h2><p>Check dates and shift timings before your workday.</p></div><button className="driver-button" onClick={load} disabled={loading}><RefreshCw size={16}/> Refresh</button></div>
  {error&&<div className="driver-alert error" role="alert">{error}</div>}
  {loading?<div className="driver-loading">Loading shifts…</div>:<section className="driver-panel da-panel"><div className="driver-table-wrap"><table className="driver-table"><thead><tr><th>Date</th><th>Shift</th><th>Start</th><th>End</th><th>Status</th><th>Notes</th></tr></thead><tbody>{shifts.map(s=><tr key={s._id}><td>{dateLabel(s.shiftDate)}</td><td>{s.shiftType}</td><td>{s.startTime}</td><td>{s.endTime}</td><td><span className={`driver-badge ${(s.status||"").toLowerCase()}`}>{s.status}</span></td><td>{s.notes||"—"}</td></tr>)}{!shifts.length&&<tr><td colSpan="6" className="driver-empty"><CalendarDays size={24}/><p>No shifts have been assigned to you yet.</p></td></tr>}</tbody></table></div></section>}
 </DriverLayout>;
}
