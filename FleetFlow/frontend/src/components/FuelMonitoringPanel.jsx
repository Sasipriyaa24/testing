import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Fuel, RefreshCw, TrendingDown, IndianRupee } from "lucide-react";
import { apiRequest } from "../services/api";
import { downloadTablePdf } from "../utils/pdfExport";
import "./FuelMonitoringPanel.css";

const money = (value) => `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const n = (value) => Number(value || 0);
const label = (value) => String(value || "—").replaceAll("_", " ");

export default function FuelMonitoringPanel({ compact = false, refreshKey = 0 }) {
  const [summary, setSummary] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updating, setUpdating] = useState("");
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [metrics, alertResult] = await Promise.all([
        apiRequest("/api/fuel-analytics/summary"),
        apiRequest("/api/fuel-analytics/alerts?status=OPEN&limit=8"),
      ]);
      setSummary({ ...(metrics.summary || {}), vehicles: metrics.vehicles || [] });
      setAlerts(alertResult.alerts || []);
    } catch (e) { setError(e.message || "Unable to load fuel monitoring."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load, refreshKey]);
  const exportVehiclesCsv = () => {
    const rows = summary?.vehicles || [];
    const headers = ["Vehicle", "Vehicle Type", "Fuel Type", "Distance (km)", "Litres", "Fuel Cost (INR)", "Efficiency (km/L)", "Fuel Cost per km (INR)"];
    const csv = [headers, ...rows.map((v) => [v.registrationNumber, v.vehicleType, v.fuelType, v.distanceKm, v.litres, v.fuelCost, v.kmPerLitre ?? "", v.fuelCostPerKm ?? ""])].map((row) => row.map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "fleetflow-fuel-efficiency.csv"; anchor.click(); URL.revokeObjectURL(url);
  };
  const exportVehiclesPdf = () => {
    const rows = summary?.vehicles || [];
    downloadTablePdf("FleetFlow Fuel Efficiency and Vehicle Comparison", ["Vehicle", "Vehicle Type", "Fuel Type", "Distance (km)", "Litres", "Fuel Cost", "Efficiency (km/L)", "Cost/km"], rows.map((v) => [v.registrationNumber, v.vehicleType, v.fuelType, v.distanceKm, v.litres, money(v.fuelCost), v.kmPerLitre == null ? "N/A" : v.kmPerLitre, v.fuelCostPerKm == null ? "N/A" : money(v.fuelCostPerKm)]), "fleetflow-fuel-efficiency");
  };
  const updateStatus = async (alert, status) => {
    setUpdating(alert._id);
    try {
      await apiRequest(`/api/fuel-analytics/alerts/${alert._id}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
      await load();
    } catch (e) { setError(e.message || "Unable to update alert."); }
    finally { setUpdating(""); }
  };
  return <section className={`fuel-monitor-panel${compact ? " compact" : ""}`}>
    <div className="fuel-monitor-heading"><div><h2><Fuel size={19}/> Fuel Efficiency & Unusual Usage</h2><p>Vehicle efficiency, fuel cost and records requiring investigation.</p></div><div className="fuel-monitor-top-actions"><button type="button" onClick={exportVehiclesCsv} disabled={loading || !(summary?.vehicles || []).length}>Export CSV</button><button type="button" onClick={exportVehiclesPdf} disabled={loading || !(summary?.vehicles || []).length}>Export PDF</button><button type="button" onClick={load} disabled={loading} aria-label="Refresh fuel analytics"><RefreshCw size={15}/> Refresh</button></div></div>
    {error && <div className="fuel-monitor-error">{error}</div>}
    <div className="fuel-monitor-metrics">
      <div><span><Fuel size={16}/> Fuel consumed in valid intervals</span><strong>{loading ? "…" : `${n(summary?.litres).toLocaleString("en-IN", { maximumFractionDigits: 2 })} L`}</strong></div>
      <div><span><TrendingDown size={16}/> Average efficiency</span><strong>{loading || summary?.kmPerLitre == null ? "—" : `${summary.kmPerLitre} km/L`}</strong></div>
      <div><span><IndianRupee size={16}/> Fuel cost per km</span><strong>{loading || summary?.fuelCostPerKm == null ? "—" : money(summary.fuelCostPerKm)}</strong></div>
      <div><span><AlertTriangle size={16}/> Open alerts</span><strong>{loading ? "…" : n(summary?.openAlerts)}</strong></div>
    </div>
    <div className="fuel-monitor-subheading"><h3>Open fuel alerts</h3><span>{alerts.length} shown</span></div>
    {loading ? <p className="fuel-monitor-empty">Loading fuel alerts…</p> : alerts.length ? <div className="fuel-monitor-table-wrap"><table><thead><tr><th>Vehicle</th><th>Issue</th><th>Severity</th><th>Detected</th><th>Action</th></tr></thead><tbody>{alerts.map((a) => <tr key={a._id}><td>{a.vehicle?.registrationNumber || a.vehicle?.vehicleNumber || "—"}</td><td><strong>{a.title}</strong><small>{a.message}</small></td><td><span className={`fuel-monitor-badge ${String(a.severity).toLowerCase()}`}>{label(a.severity)}</span></td><td>{a.createdAt ? new Date(a.createdAt).toLocaleDateString() : "—"}</td><td><div className="fuel-monitor-actions">{a.status === "OPEN" && <button type="button" disabled={updating === a._id} onClick={() => updateStatus(a, "ACKNOWLEDGED")}>Acknowledge</button>}<button type="button" disabled={updating === a._id} onClick={() => updateStatus(a, "RESOLVED")}><CheckCircle2 size={14}/> Resolve</button></div></td></tr>)}</tbody></table></div> : <p className="fuel-monitor-empty">No open fuel alerts. New anomalies will appear here.</p>}
    <div className="fuel-monitor-subheading"><h3>Vehicle-wise comparison</h3><span>Highest cost/km first</span></div>
    {!summary?.vehicles?.length ? <p className="fuel-monitor-empty">No vehicle fuel metrics are available yet. Add fuel records with valid odometer readings to calculate efficiency.</p> : <div className="fuel-monitor-table-wrap"><table><thead><tr><th>Vehicle</th><th>Distance</th><th>Litres</th><th>Efficiency</th><th>Fuel cost/km</th></tr></thead><tbody>{(summary.vehicles || []).slice(0, compact ? 5 : 12).map((v) => <tr key={v.vehicleId}><td>{v.registrationNumber}<small>{v.vehicleType} · {v.fuelType}</small></td><td>{v.distanceKm ? `${v.distanceKm.toLocaleString("en-IN")} km` : "—"}</td><td>{v.litres ? `${v.litres} L` : "—"}</td><td>{v.kmPerLitre == null ? "Insufficient data" : `${v.kmPerLitre} km/L`}</td><td>{v.fuelCostPerKm == null ? "—" : money(v.fuelCostPerKm)}</td></tr>)}</tbody></table></div>}
    <p className="fuel-monitor-note">Efficiency is estimated from valid sequential odometer readings and recorded litres. Missing readings and incomplete historical data are not treated as zero-efficiency vehicles. Historical fuel records are needed for reliable comparisons.</p>
  </section>;
}
