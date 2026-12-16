import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, CalendarClock, CheckCircle2, RefreshCw, ShieldAlert, Wrench } from "lucide-react";
import { apiRequest } from "../services/api";
import "./PredictiveMaintenance.css";

const money = value => `₹${Number(value || 0).toLocaleString("en-IN")}`;
const dateTime = value => value ? new Date(value).toLocaleString("en-IN") : "—";
const pretty = value => String(value || "").replaceAll("_", " ").toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

export default function PredictiveMaintenance() {
  const [alerts, setAlerts] = useState([]);
  const [stats, setStats] = useState({ total: 0, critical: 0, high: 0, service: 0, recurringFaults: 0 });
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [statusFilter, setStatusFilter] = useState("ACTIVE");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const result = await apiRequest("/api/maintenance/predictive");
      setAlerts(result.alerts || []); setStats(result.stats || { total: 0, critical: 0, high: 0, service: 0, recurringFaults: 0 });
    } catch (e) { setError(e.message || "Could not load predictive maintenance data."); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => alerts.filter(alert => statusFilter === "ALL" || (statusFilter === "ACTIVE" ? ["NEW", "ACKNOWLEDGED"].includes(alert.status) : alert.status === statusFilter)), [alerts, statusFilter]);

  const runEvaluation = async () => {
    setRunning(true); setError(""); setNotice("");
    try {
      const result = await apiRequest("/api/maintenance/predictive/run", { method: "POST", body: JSON.stringify({}) });
      setNotice(result.message || "Predictive maintenance evaluation completed.");
      await load();
    } catch (e) { setError(e.message || "Evaluation failed."); }
    finally { setRunning(false); }
  };

  const updateStatus = async (alert, status) => {
    setError(""); setNotice("");
    try {
      await apiRequest(`/api/maintenance/predictive/alerts/${alert._id}/status`, { method: "PUT", body: JSON.stringify({ status }) });
      setNotice(`Alert marked ${pretty(status).toLowerCase()}.`); await load();
    } catch (e) { setError(e.message || "Could not update alert."); }
  };

  return <div className="pm-page">
    <div className="pm-intro">
      <div><h2>Predictive Maintenance</h2><p>Rule-based service forecasting, recurring-fault detection, safety review, and repair-cost monitoring.</p></div>
      <button className="pm-primary" onClick={runEvaluation} disabled={running}><RefreshCw size={16} className={running ? "pm-spin" : ""}/>{running ? "Evaluating vehicles…" : "Run evaluation now"}</button>
    </div>
    <div className="pm-note"><Activity size={18}/><span>Uses service dates, odometer readings, the last 90 days of fault and repair data, and existing safety holds. These are rule-based recommendations, not exact breakdown predictions.</span></div>
    {error && <div className="pm-message pm-error" role="alert">{error}</div>}
    {notice && <div className="pm-message pm-success" role="status">{notice}</div>}
    <div className="pm-stats">
      <div className="pm-stat"><span>Active alerts</span><strong>{stats.total}</strong><Activity size={20}/></div>
      <div className="pm-stat pm-stat-critical"><span>Critical</span><strong>{stats.critical}</strong><ShieldAlert size={20}/></div>
      <div className="pm-stat pm-stat-high"><span>High risk</span><strong>{stats.high}</strong><AlertTriangle size={20}/></div>
      <div className="pm-stat"><span>Service due</span><strong>{stats.service}</strong><CalendarClock size={20}/></div>
      <div className="pm-stat"><span>Recurring faults</span><strong>{stats.recurringFaults}</strong><Wrench size={20}/></div>
    </div>
    <section className="pm-panel">
      <div className="pm-panel-head"><div><h3>Maintenance recommendations</h3><p>Review the reason and recommended next action for every alert.</p></div><label className="pm-filter">Show <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}><option value="ACTIVE">Active alerts</option><option value="ALL">All alerts</option><option value="NEW">New</option><option value="ACKNOWLEDGED">Acknowledged</option><option value="RESOLVED">Resolved</option><option value="DISMISSED">Dismissed</option></select></label></div>
      {loading ? <div className="pm-empty">Loading predictive maintenance alerts…</div> : filtered.length === 0 ? <div className="pm-empty"><CheckCircle2 size={28}/><strong>No alerts in this view</strong><span>Run an evaluation to check vehicles against current service and fault records.</span></div> : <div className="pm-table-wrap"><table className="pm-table"><thead><tr><th>Vehicle</th><th>Finding</th><th>Risk</th><th>Why it was flagged</th><th>Recommended action</th><th>Last checked</th><th>Status / action</th></tr></thead><tbody>{filtered.map(alert => <tr key={alert._id}>
        <td><strong>{alert.vehicle?.registrationNumber || alert.vehicle?.vehicleNumber || "Vehicle"}</strong><span className="pm-sub">{alert.vehicle?.make || ""} {alert.vehicle?.model || ""}</span><span className="pm-sub">{Number(alert.vehicle?.currentOdometer || 0).toLocaleString("en-IN")} km</span></td>
        <td><strong>{alert.title}</strong><span className="pm-sub">{pretty(alert.alertType)}</span></td>
        <td><span className={`pm-risk pm-risk-${String(alert.severity || "LOW").toLowerCase()}`}>{pretty(alert.severity)}</span><span className="pm-score">{alert.riskScore || 0}/100</span></td>
        <td>{alert.reason}</td><td>{alert.recommendation}</td><td>{dateTime(alert.lastEvaluatedAt)}</td>
        <td><span className="pm-status">{pretty(alert.status)}</span><div className="pm-actions">{alert.status === "NEW" && <button onClick={() => updateStatus(alert, "ACKNOWLEDGED")}>Acknowledge</button>}{["NEW", "ACKNOWLEDGED"].includes(alert.status) && <><button onClick={() => updateStatus(alert, "RESOLVED")}>Resolve</button><button className="pm-text-button" onClick={() => updateStatus(alert, "DISMISSED")}>Dismiss</button></>}</div></td>
      </tr>)}</tbody></table></div>}
      <div className="pm-footer"><span>Default rules: service due within 7 days or 500 km; recurring faults in 90 days; repair-cost anomalies require multiple records.</span><button onClick={load} disabled={loading}><RefreshCw size={14}/> Refresh</button></div>
    </section>
  </div>;
}
