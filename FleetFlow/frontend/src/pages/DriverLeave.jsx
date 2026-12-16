import { useCallback, useEffect, useState } from "react";
import { CalendarPlus, RefreshCw, Send, XCircle } from "lucide-react";
import DriverLayout from "./DriverLayout";
import { apiRequest } from "../services/api";
import "./DriverAttendance.css";
const dateLabel = (v) => v ? new Date(`${v}T00:00:00`).toLocaleDateString() : "—";
const cls = (s="") => s.toLowerCase().replaceAll("_","-");
export default function DriverLeave() {
  const [leaves,setLeaves]=useState([]),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(""),[success,setSuccess]=useState("");
  const [form,setForm]=useState({startDate:"",endDate:"",leaveType:"CASUAL",reason:""});
  const load=useCallback(async()=>{setLoading(true);setError("");try{const r=await apiRequest("/api/leaves/me");setLeaves(r.leaves||[]);}catch(e){setError(e.message);}finally{setLoading(false);}},[]);
  useEffect(()=>{load();},[load]);
  const change=e=>setForm(p=>({...p,[e.target.name]:e.target.value}));
  const submit=async e=>{e.preventDefault();setSaving(true);setError("");setSuccess("");try{const r=await apiRequest("/api/leaves",{method:"POST",body:JSON.stringify(form)});setSuccess(r.message);setForm({startDate:"",endDate:"",leaveType:"CASUAL",reason:""});await load();}catch(e){setError(e.message);}finally{setSaving(false);}};
  const cancel=async id=>{setError("");setSuccess("");try{const r=await apiRequest(`/api/leaves/${id}/cancel`,{method:"PATCH",body:JSON.stringify({})});setSuccess(r.message);await load();}catch(e){setError(e.message);}};
  return <DriverLayout title="Leave Management" subtitle="Request leave and track manager decisions">
    <div className="da-toolbar"><div><h2>Request Leave</h2><p>Submit leave dates for manager review.</p></div><button className="driver-button" onClick={load} disabled={loading}><RefreshCw size={16}/> Refresh</button></div>
    {error&&<div className="driver-alert error" role="alert">{error}</div>}{success&&<div className="da-success" role="status">{success}</div>}
    <section className="driver-panel da-panel"><form className="da-form" onSubmit={submit}>
      <label>Start date<input type="date" name="startDate" value={form.startDate} onChange={change} required min={new Date().toISOString().slice(0,10)}/></label>
      <label>End date<input type="date" name="endDate" value={form.endDate} onChange={change} required min={form.startDate || new Date().toISOString().slice(0,10)}/></label>
      <label>Leave type<select name="leaveType" value={form.leaveType} onChange={change}><option value="CASUAL">Casual</option><option value="SICK">Sick</option><option value="EMERGENCY">Emergency</option><option value="OTHER">Other</option></select></label>
      <label className="da-wide">Reason<textarea name="reason" value={form.reason} onChange={change} minLength={3} maxLength={1000} required rows="3" placeholder="Briefly explain your leave request"/></label>
      <div className="da-wide"><button className="driver-button primary" disabled={saving}><Send size={16}/>{saving?"Submitting…":"Submit Leave Request"}</button></div>
    </form></section>
    <section className="driver-panel da-panel"><h2>My Leave Requests</h2>{loading?<p>Loading leave requests…</p>:<div className="driver-table-wrap"><table className="driver-table"><thead><tr><th>Dates</th><th>Type</th><th>Reason</th><th>Status</th><th>Manager response</th><th>Action</th></tr></thead><tbody>{leaves.map(l=><tr key={l._id}><td>{dateLabel(l.startDate)} – {dateLabel(l.endDate)}</td><td>{l.leaveType}</td><td>{l.reason}</td><td><span className={`driver-badge ${cls(l.status)}`}>{l.status}</span></td><td>{l.reviewComment||"—"}</td><td>{l.status==="PENDING"?<button className="driver-button" onClick={()=>cancel(l._id)}><XCircle size={15}/> Cancel</button>:"—"}</td></tr>)}{!leaves.length&&<tr><td colSpan="6" className="driver-empty">You have not submitted any leave requests.</td></tr>}</tbody></table></div>}</section>
  </DriverLayout>;
}
