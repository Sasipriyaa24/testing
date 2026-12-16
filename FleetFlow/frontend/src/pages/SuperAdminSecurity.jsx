import {useCallback,useEffect,useState} from "react";import {RefreshCw,ShieldCheck,KeyRound} from "lucide-react";
import {apiRequest} from "../services/api";import "../Dashboard.css";
const resources=["users","vehicles","drivers","trips","expenses","maintenance","customers","fuel","invoices"],
actions=["view","create","edit","delete","approve"];
export default function SuperAdminSecurity()
{const[data,setData]=useState(null),[users,setUsers]=useState([]),
    [loading,setLoading]=useState(true),[error,setError]=useState(""),[saving,setSaving]=useState(""),
    [msg,setMsg]=useState(""),[mfaSecret,setMfaSecret]=useState(""),[mfaPassword,setMfaPassword]=useState(""),[mfaCode,setMfaCode]=useState(""),[recoveryCodes,setRecoveryCodes]=useState([]),[sessions,setSessions]=useState([]);const load=useCallback(async()=>{setLoading(true);
        try{const [p,u]=await Promise.all([apiRequest("/api/admin/permissions"),apiRequest("/api/admin/users?limit=100")]);
            setData(p);setUsers(u.users||[])}catch(e){setError(e.message)}finally{setLoading(false)}},[]);useEffect(()=>{Promise.resolve().then(load)},[load]);
            const toggle=async(role,k)=>{const row=data.roles.find(x=>x.role===role);const permissions={...row.permissions,[k]:!row.permissions[k]};setSaving(role);
            try{await apiRequest(`/api/admin/permissions/${role}`,{method:"PUT",body:JSON.stringify({permissions})});
            setData({...data,roles:data.roles.map(x=>x.role===role?{...x,permissions}:x)});
            setMsg(`${role} permissions saved.`)}catch(e){setError(e.message)}finally{setSaving("")}};
            const reset=async u=>{if(!confirm(`Reset access for ${u.fullName}? Existing sessions will be revoked.`))return;
            try{const r=await apiRequest(`/api/admin/users/${u._id||u.id}/reset-access`,{method:"POST",body:JSON.stringify({})});
            alert(`Access reset. Temporary password: ${r.temporaryPassword}`);setMsg("User access reset successfully.")}catch(e){setError(e.message)}};
            const beginMfa=async()=>{try{const r=await apiRequest("/api/auth/mfa/enroll",{method:"POST",body:JSON.stringify({currentPassword:mfaPassword})});setMfaSecret(r.secret);setMsg("Enter the setup key in Google Authenticator, then confirm with the generated code.");}catch(e){setError(e.message)}};
            const confirmMfa=async()=>{try{const r=await apiRequest("/api/auth/mfa/confirm",{method:"POST",body:JSON.stringify({code:mfaCode})});setRecoveryCodes(r.recoveryCodes||[]);setMfaSecret("");setMfaCode("");setMsg(r.message);}catch(e){setError(e.message)}};
            const loadSessions=async()=>{try{const r=await apiRequest("/api/auth/sessions");setSessions(r.sessions||[])}catch(e){setError(e.message)}};
            const revokeSession=async id=>{try{await apiRequest(`/api/auth/sessions/${id}`,{method:"DELETE"});setMsg("Session revoked.");await loadSessions()}catch(e){setError(e.message)}};
            return <div className="dashboard-page"><main className="dashboard-main" style={{width:"100%"}}><header className="dashboard-header"><div><p className="dashboard-eyebrow">SUPER ADMIN</p><h1>Permissions & Access Security</h1>
            <p className="dashboard-subtitle">Persisted role permissions and secure user-access reset controls.</p></div>
            <button className="dashboard-refresh-button" onClick={load}><RefreshCw size={17}/> Refresh</button></header>
            {error&&<div className="dashboard-alert error">{error}</div>}{msg&&<div className="dashboard-alert success">{msg}</div>}{loading?<div className="dashboard-loading">Loading permissions...</div>:<><section className="dashboard-card">
                <div className="dashboard-card-header"><h2><ShieldCheck size={18}/> Permission Management</h2><span>Changes are enforced by backend middleware on protected operations.</span></div><div className="table-wrapper">
                    <table className="dashboard-table"><thead><tr><th>Role / Resource</th>
            {actions.map(a=><th key={a}>{a.toUpperCase()}</th>)}</tr></thead><tbody>{data?.roles?.map(role=><>{resources.map(r=><tr key={`${role.role}-${r}`}><td><strong>{role.role}</strong><br/><small>{r}</small></td>
            {actions.map(a=>{const k=`${r}:${a}`;return <td key={k}><input type="checkbox" checked={role.permissions?.[k]===true} disabled={role.role==="SUPER_ADMIN"||saving===role.role} onChange={()=>toggle(role.role,k)}/></td>})}</tr>)}</>)}</tbody></table></div></section>
            <section className="dashboard-card"><div className="dashboard-card-header"><h2><KeyRound size={18}/> Reset User Access</h2><span>Revokes existing sessions and requires a password change.</span></div><div className="table-wrapper">
                <table className="dashboard-table"><thead><tr><th>User</th><th>Role</th><th>Status</th><th>Action</th></tr></thead><tbody>{users.map(u=><tr key={u._id||u.id}><td>{u.fullName}<small>{u.email}</small></td><td>{u.role}</td>
            <td>{u.accountStatus||"ACTIVE"}</td><td><button className="sa-small-action" onClick={()=>reset(u)}>Reset Access</button></td></tr>)}</tbody></table></div></section>
            <section className="dashboard-card"><div className="dashboard-card-header"><h2><ShieldCheck size={18}/> Administrator Multi-Factor Authentication</h2><span>Use Google Authenticator. Save recovery codes somewhere secure.</span></div>
            <div style={{padding:"16px",display:"grid",gap:"12px",maxWidth:"620px"}}><label>Current password<input type="password" value={mfaPassword} onChange={e=>setMfaPassword(e.target.value)} autoComplete="current-password" /></label><button className="sa-small-action" onClick={beginMfa}>Start MFA enrollment</button>
            {mfaSecret&&<div><p>In Google Authenticator choose “Enter a setup key”, account: FleetFlow, then enter this secret:</p><code style={{wordBreak:"break-all"}}>{mfaSecret}</code><label>Six-digit authenticator code<input value={mfaCode} onChange={e=>setMfaCode(e.target.value)} inputMode="numeric" maxLength={6}/></label><button className="sa-small-action" onClick={confirmMfa}>Confirm and enable MFA</button></div>}
            {recoveryCodes.length>0&&<div><strong>One-time recovery codes — shown only now</strong><pre style={{whiteSpace:"pre-wrap"}}>{recoveryCodes.join("\n")}</pre><button className="sa-small-action" onClick={()=>navigator.clipboard?.writeText(recoveryCodes.join("\n"))}>Copy recovery codes</button></div>}
            <div><button className="sa-small-action" onClick={loadSessions}>Load active sessions</button>{sessions.map((session,i)=><div key={session._id||i} style={{display:"flex",gap:"12px",alignItems:"center",padding:"8px 0"}}><span>{session.userAgent||"Unknown device"} · Last used {new Date(session.lastUsedAt).toLocaleString()}</span><button className="sa-small-action" onClick={()=>revokeSession(session._id)}>Revoke</button></div>)}</div></div></section></>}</main></div>}
