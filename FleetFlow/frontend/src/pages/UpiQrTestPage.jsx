import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { apiRequest } from "../services/api";

const money = value => `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export default function UpiQrTestPage() {
  const { token } = useParams();
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const refresh = useCallback(async () => {
    setError("");
    try {
      const result = await apiRequest(`/api/customer/payments/upi-qr/test/${encodeURIComponent(token)}`);
      setSession(result.session);
      setMessage(result.message || "");
    } catch (e) { setError(e.message || "Unable to load test session."); }
    finally { setLoading(false); }
  }, [token]);

  useEffect(() => { refresh(); }, [refresh]);

  const simulate = async action => {
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await apiRequest(`/api/customer/payments/upi-qr/test/${encodeURIComponent(token)}/simulate`, {
        method: "POST", body: JSON.stringify({ action })
      });
      setSession(result.session);
      setMessage(result.message);
    } catch (e) { setError(e.message || "Unable to simulate payment."); }
    finally { setBusy(false); }
  };

  const status = session?.status || "LOADING";
  const statusText = {
    CREATED: "Awaiting test result",
    SUCCEEDED: "Simulated success",
    FAILED: "Simulated failure",
    SUBMITTED: "Submitted for Finance review",
    EXPIRED: "Session expired",
  }[status] || status;

  return <main style={{ minHeight: "100vh", background: "var(--page-bg, #f4f6f9)", padding: "32px 16px", display: "grid", placeItems: "start center" }}>
    <section style={{ width: "min(100%, 520px)", background: "var(--card-bg, #fff)", color: "var(--text-primary, #172033)", border: "1px solid var(--border-color, #dfe4ec)", borderRadius: 18, padding: 28, boxShadow: "0 12px 35px rgba(20,30,50,.08)" }}>
      <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: 1.5, color: "#b45309" }}>FLEET FLOW · TEST MODE</div>
      <h1 style={{ margin: "10px 0 6px", fontSize: 26 }}>UPI QR payment simulator</h1>
      <p style={{ lineHeight: 1.6, opacity: .8 }}>This is a local test simulation. No UPI app is contacted and no money is transferred.</p>
      {loading ? <p>Loading test session…</p> : session && <>
        <div style={{ border: "1px solid var(--border-color, #dfe4ec)", borderRadius: 12, padding: 16, margin: "20px 0" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><span>Invoice</span><strong>{session.invoiceNumber}</strong></div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginTop: 12 }}><span>Test amount</span><strong style={{ fontSize: 22 }}>{money(session.amount)}</strong></div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginTop: 12 }}><span>Session status</span><strong>{statusText}</strong></div>
        </div>
        {session.testReference && <div style={{ background: "#eff6ff", color: "#1d4ed8", padding: 14, borderRadius: 10, overflowWrap: "anywhere" }}>
          <strong>Simulated test reference</strong><div style={{ fontFamily: "monospace", marginTop: 6 }}>{session.testReference}</div>
          <small>Copy this test-only reference into Fleet Flow Billing. It is not a real bank UTR.</small>
        </div>}
        {status === "CREATED" && <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 18 }}>
          <button disabled={busy} onClick={() => simulate("SUCCESS")} style={{ padding: 13, border: 0, borderRadius: 9, color: "white", background: "#15803d", cursor: "pointer", fontWeight: 700 }}>{busy ? "Processing…" : "Simulate Success"}</button>
          <button disabled={busy} onClick={() => simulate("FAILURE")} style={{ padding: 13, border: 0, borderRadius: 9, color: "white", background: "#b91c1c", cursor: "pointer", fontWeight: 700 }}>{busy ? "Processing…" : "Simulate Failure"}</button>
        </div>}
        {(status === "SUCCEEDED" || status === "FAILED" || status === "SUBMITTED") && <button onClick={refresh} disabled={busy} style={{ marginTop: 14, padding: "10px 14px", borderRadius: 8, border: "1px solid var(--border-color, #dfe4ec)", background: "transparent", cursor: "pointer" }}>Refresh status</button>}
      </>}
      {message && <p role="status" style={{ marginTop: 16, color: "#166534", lineHeight: 1.5 }}>{message}</p>}
      {error && <p role="alert" style={{ marginTop: 16, color: "#b91c1c", lineHeight: 1.5 }}>{error}</p>}
      <p style={{ fontSize: 12, opacity: .7, marginTop: 24 }}>Return to the original Fleet Flow Billing tab after simulating success, copy the test reference, and submit it for Finance Manager verification.</p>
    </section>
  </main>;
}
