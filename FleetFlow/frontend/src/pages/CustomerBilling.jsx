import { useCallback, useEffect, useState } from "react";
import { Eye, RefreshCw, WalletCards, CreditCard, Upload, ExternalLink, FileText } from "lucide-react";
import { apiRequest, authFetch } from "../services/api";
import CustomerLayout from "./CustomerLayout";
import "./CustomerDashboard.css";
import { Pagination } from "../components/Pagination";

const money = (v) => `₹${Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const date = (v) => v ? new Date(v).toLocaleDateString("en-IN") : "—";
const badge = (v) => String(v || "").toLowerCase().replaceAll("_", "-");
const payable = (i) => ["ISSUED", "PARTIALLY_PAID", "OVERDUE"].includes(i?.status) && Number(i?.balanceAmount) > 0;

export default function CustomerBilling() {
  const [data, setData] = useState(null), [loading, setLoading] = useState(true), [error, setError] = useState("");
  const [selected, setSelected] = useState(null), [page, setPage] = useState(1), [limit, setLimit] = useState(10), [pagination, setPagination] = useState(null);
  const [manualInvoice, setManualInvoice] = useState(null), [manualForm, setManualForm] = useState({ amount: "", paymentMethod: "UPI", referenceNumber: "", paymentDate: new Date().toISOString().slice(0, 10), notes: "" });
  const [manualQrDataUrl, setManualQrDataUrl] = useState(""), [manualUpiId, setManualUpiId] = useState(""), [manualQrLoading, setManualQrLoading] = useState(false), [manualQrTestMode, setManualQrTestMode] = useState(false);
  const [proof, setProof] = useState(null), [submitting, setSubmitting] = useState(false), [notice, setNotice] = useState("");
  const [qrInvoice, setQrInvoice] = useState(null), [qrSession, setQrSession] = useState(null), [qrReference, setQrReference] = useState(""), [qrProof, setQrProof] = useState(null), [qrBusy, setQrBusy] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { const r = await apiRequest(`/api/customer/invoices?page=${page}&limit=${limit}`); setData(r); setPagination(r.pagination || null); }
    catch (e) { setError(e.message); } finally { setLoading(false); }
  }, [page, limit]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get("session_id");
    const stripeState = params.get("stripe");
    if (stripeState === "cancelled") setNotice("Checkout was cancelled. No payment was recorded as received.");
    if (stripeState === "success" && sessionId) {
      setNotice("Checking Stripe payment confirmation. Your invoice will update after Fleet Flow receives and verifies Stripe's webhook.");
      apiRequest(`/api/stripe/payment-status/${encodeURIComponent(sessionId)}`)
        .then((r) => setNotice(r.payment?.status === "COMPLETED" ? "Stripe payment confirmed successfully." : "Payment is awaiting Stripe confirmation. Refresh Billing in a moment if it does not update."))
        .catch(() => setNotice("Checkout returned successfully, but payment confirmation is still being checked. Refresh Billing shortly."));
      load();
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, [load]);

  const startStripe = async (invoice) => {
    setError(""); setNotice("");
    try {
      const r = await apiRequest("/api/stripe/create-checkout-session", { method: "POST", body: JSON.stringify({ invoiceId: invoice._id }) });
      if (!r.checkoutUrl) throw new Error("Stripe did not return a Checkout URL.");
      window.location.assign(r.checkoutUrl);
    } catch (e) { setError(e.message || "Unable to start Stripe Checkout."); }
  };

  const openManual = async (invoice) => {
    setManualInvoice(invoice);
    setManualForm({ amount: String(invoice.balanceAmount || ""), paymentMethod: "UPI", referenceNumber: "", paymentDate: new Date().toISOString().slice(0, 10), notes: "" });
    setProof(null); setManualQrDataUrl(""); setManualUpiId(""); setManualQrTestMode(false); setError(""); setNotice(""); setManualQrLoading(true);
    try {
      const result = await apiRequest("/api/customer/payments/upi-qr", {
        method: "POST",
        body: JSON.stringify({ invoiceId: invoice._id })
      });
      setManualQrDataUrl(result.qrDataUrl || "");
      setManualUpiId(result.upiId || "");
    } catch (e) {
      // If no merchant VPA is configured, reuse the project's existing UPI QR simulator for development/testing.
      try {
        const testResult = await apiRequest("/api/customer/payments/upi-qr/sessions", {
          method: "POST",
          body: JSON.stringify({ invoiceId: invoice._id, amount: Number(invoice.balanceAmount || 0) })
        });
        setManualQrDataUrl(testResult.qrDataUrl || "");
        setManualUpiId("Fleet Flow UPI QR Test Simulator");
        setManualQrTestMode(true);
        setError("");
      } catch (testError) {
        setError(testError.message || e.message || "Unable to generate the UPI QR. Enable UPI_QR_TEST_MODE=true for local testing or configure a real merchant UPI ID.");
      }
    } finally {
      setManualQrLoading(false);
    }
  };

  const submitManual = async (event) => {
    event.preventDefault();
    if (!manualInvoice) return;
    if (!manualForm.referenceNumber.trim()) { setError("Enter the UTR / UPI transaction reference from your UPI app."); return; }
    if (!proof) { setError("Upload a screenshot of the successful UPI payment."); return; }
    if (!["image/jpeg", "image/png", "image/webp"].includes(proof.type)) { setError("Upload a JPG, PNG or WEBP payment screenshot."); return; }
    setSubmitting(true); setError("");
    try {
      let proofBase64 = "";
      if (proof) {
        if (proof.size > 5 * 1024 * 1024) throw new Error("Payment proof must be smaller than 5 MB.");
        proofBase64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || "").split(",")[1] || "");
          reader.onerror = () => reject(new Error("Unable to read payment proof file."));
          reader.readAsDataURL(proof);
        });
      }
      const response = await authFetch("/api/customer/payments/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoiceId: manualInvoice._id, ...manualForm, proofBase64, proofMimeType: proof?.type || "", proofOriginalName: proof?.name || "" })
      });
      let result = {};
      try { result = await response.json(); } catch {}
      if (!response.ok) throw new Error(result.message || "Unable to submit payment.");
      setManualInvoice(null);
      setNotice("Payment submitted for Finance Manager verification. Your invoice balance will change only after approval.");
      await load();
    } catch (e) { setError(e.message || "Unable to submit payment."); }
    finally { setSubmitting(false); }
  };

  const startQr = async (invoice) => {
    setError(""); setNotice(""); setQrBusy(true);
    try {
      const result = await apiRequest("/api/customer/payments/upi-qr/sessions", {
        method: "POST", body: JSON.stringify({ invoiceId: invoice._id, amount: invoice.balanceAmount })
      });
      setManualInvoice(null);
      setQrInvoice(invoice);
      setQrSession({ ...result.session, qrDataUrl: result.qrDataUrl, testUrl: result.testUrl });
      setQrReference(""); setQrProof(null);
    } catch (e) { setError(e.message || "Unable to create test QR."); }
    finally { setQrBusy(false); }
  };

  const refreshQr = async () => {
    if (!qrSession?.token) return;
    setQrBusy(true); setError("");
    try {
      const result = await apiRequest(`/api/customer/payments/upi-qr/sessions/${encodeURIComponent(qrSession.token)}`);
      setQrSession(current => ({ ...current, ...result.session }));
      if (result.session?.testReference) setQrReference(result.session.testReference);
    } catch (e) { setError(e.message || "Unable to refresh test payment status."); }
    finally { setQrBusy(false); }
  };

  const submitQr = async (event) => {
    event.preventDefault();
    if (!qrSession?.token) return;
    setQrBusy(true); setError("");
    try {
      let proofBase64 = "";
      if (qrProof) {
        if (qrProof.size > 5 * 1024 * 1024) throw new Error("Payment proof must be smaller than 5 MB.");
        proofBase64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || "").split(",")[1] || "");
          reader.onerror = () => reject(new Error("Unable to read payment proof file."));
          reader.readAsDataURL(qrProof);
        });
      }
      const response = await authFetch(`/api/customer/payments/upi-qr/sessions/${encodeURIComponent(qrSession.token)}/submit`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ testReference: qrReference.trim(), proofBase64, proofMimeType: qrProof?.type || "", proofOriginalName: qrProof?.name || "" })
      });
      let result = {};
      try { result = await response.json(); } catch {}
      if (!response.ok) throw new Error(result.message || "Unable to submit test payment.");
      setQrSession(current => ({ ...current, status: "SUBMITTED" }));
      setNotice("Simulated UPI QR payment submitted for Finance Manager verification. Invoice balance changes only after approval.");
      setQrInvoice(null); setQrSession(null); setQrProof(null); setQrReference("");
      await load();
    } catch (e) { setError(e.message || "Unable to submit test payment."); }
    finally { setQrBusy(false); }
  };

  const openProof = async (paymentId) => {
    try {
      const response = await authFetch(`/api/customer/payments/${paymentId}/proof`);
      if (!response.ok) { let d = {}; try { d = await response.json(); } catch {} throw new Error(d.message || "Unable to open proof."); }
      const url = URL.createObjectURL(await response.blob());
      const win = window.open(url, "_blank", "noopener,noreferrer");
      if (!win) { const a = document.createElement("a"); a.href = url; a.download = "payment-proof"; a.click(); }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) { setError(e.message); }
  };

  return <CustomerLayout title="Billing" subtitle="View invoices, pay online, or submit external payment proof">
    <div className="customer-toolbar"><div><h2>Billing</h2><p>Stripe payments are confirmed automatically. External payments require Finance Manager verification.</p></div><button className="customer-button" onClick={load} disabled={loading}><RefreshCw size={16}/> Refresh</button></div>
    {error && <div className="customer-alert error">{error}</div>}
    {notice && <div className="customer-alert">{notice}</div>}
    {loading && !data ? <div className="customer-loading"><div className="customer-loading-inner"><div className="customer-spinner"/>Loading billing...</div></div> : <>
      <div className="customer-stats">{[[WalletCards, "Total Invoiced", money(data?.summary?.totalInvoiced)], [WalletCards, "Total Paid", money(data?.summary?.totalPaid)], [WalletCards, "Outstanding", money(data?.summary?.outstandingAmount)], [WalletCards, "Invoices", data?.invoices?.length || 0]].map(([Icon, label, value]) => <div className="customer-stat" key={label}><div className="customer-stat-icon"><Icon size={19}/></div><div><span>{label}</span><strong>{value}</strong></div></div>)}</div>
      <section className="customer-card"><div className="customer-table-wrap"><table className="customer-table"><thead><tr><th>Invoice</th><th>Trip</th><th>Trip Charges</th><th>Additional</th><th>Total</th><th>Paid</th><th>Outstanding</th><th>Due Date</th><th>Status</th><th>Actions</th></tr></thead><tbody>
        {data?.invoices?.length ? data.invoices.map((i) => {
          const tripCharges = i.items?.filter(x => /trip/i.test(x.description || "")).reduce((sum, x) => sum + Number(x.amount || 0), 0) || 0;
          const additional = Math.max(0, Number(i.subtotal || 0) - tripCharges);
          return <tr key={i._id}><td>{i.invoiceNumber}</td><td>{i.trip?.tripId || "—"}</td><td>{money(tripCharges)}</td><td>{money(additional)}</td><td>{money(i.totalAmount)}</td><td>{money(i.paidAmount)}</td><td>{money(i.balanceAmount)}</td><td>{date(i.dueDate)}</td><td><span className={`customer-badge ${badge(i.status)}`}>{String(i.status || "").replaceAll("_", " ")}</span></td><td><div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}><button className="customer-button" onClick={() => setSelected(i)}><Eye size={14}/> Details</button>{payable(i) && <><button className="customer-button" onClick={() => startStripe(i)}><CreditCard size={14}/> Pay Online</button><button className="customer-button" onClick={() => openManual(i)}><Upload size={14}/> External Payment</button></>}</div></td></tr>;
        }) : <tr><td colSpan="10" className="customer-empty">No invoices available.</td></tr>}
      </tbody></table></div><Pagination page={pagination?.page || page} totalPages={pagination?.totalPages || 1} total={pagination?.total || data?.invoices?.length || 0} limit={pagination?.limit || 10} onPageChange={setPage} onLimitChange={(value) => { setLimit(value); setPage(1); }}/></section>
    </>}
    {selected && <div className="customer-modal-backdrop" onMouseDown={() => setSelected(null)}><div className="customer-modal" onMouseDown={e => e.stopPropagation()}><div className="customer-modal-head"><h2>{selected.invoiceNumber}</h2><button onClick={() => setSelected(null)}>✕</button></div><div className="customer-modal-body"><div className="customer-detail-grid">{[["Customer", selected.customer?.fullName || "—"], ["Trip", selected.trip?.tripId || "—"], ["Invoice Date", date(selected.invoiceDate)], ["Due Date", date(selected.dueDate)], ["Subtotal", money(selected.subtotal)], ["Tax", money(selected.taxAmount)], ["Discount", money(selected.discount)], ["Total Amount", money(selected.totalAmount)], ["Paid Amount", money(selected.paidAmount)], ["Outstanding", money(selected.balanceAmount)], ["Payment Status", <span className={`customer-badge ${badge(selected.status)}`}>{String(selected.status || "").replaceAll("_", " ")}</span>], ["Notes", selected.notes || "—"]].map(([a, b]) => <div className="customer-detail" key={a}><span>{a}</span><strong>{b}</strong></div>)}</div><div className="customer-payment-list"><h3 className="customer-section-title" style={{ marginTop: 18 }}>Payment History</h3>{selected.payments?.length ? selected.payments.map(p => <div className="customer-payment-row" key={p._id}><strong>{p.paymentNumber}</strong><span>{money(p.amount)}</span><span>{date(p.paymentDate)}</span><span>{p.paymentMethod}</span><span>{p.referenceNumber || "—"} · {p.status}</span>{p.proofOriginalName && <button className="customer-button" onClick={() => openProof(p._id)}><FileText size={14}/> Proof</button>}{p.rejectionReason && <span>Reason: {p.rejectionReason}</span>}</div>) : <div className="customer-empty">No payment records available.</div>}</div></div></div></div>}
    {manualInvoice && <div className="customer-modal-backdrop" onMouseDown={() => !submitting && setManualInvoice(null)}><div className="customer-modal customer-external-payment-modal" onMouseDown={e => e.stopPropagation()}>
      <div className="customer-modal-head customer-external-payment-head"><div><span className="customer-payment-eyebrow">INVOICE PAYMENT</span><h2>Pay by UPI</h2><p>Scan the QR code, complete payment in your UPI app, then submit your UTR and screenshot for verification.</p></div><button type="button" aria-label="Close payment" onClick={() => !submitting && setManualInvoice(null)}>✕</button></div>
      <form className="customer-modal-body customer-external-payment-body" onSubmit={submitManual}>
        <div className="customer-payment-invoice-summary"><div><span>Invoice number</span><strong>{manualInvoice.invoiceNumber}</strong></div><div><span>Amount to pay</span><strong className="customer-payment-balance">{money(manualInvoice.balanceAmount)}</strong></div></div>
        <div className="customer-upi-qr-banner"><div className="customer-upi-qr-icon"><WalletCards size={22}/></div><div className="customer-upi-qr-copy"><strong>UPI Scan & Pay</strong><p>External payment supports UPI only. Other payment methods are not available here.</p></div></div>
        <div className="customer-qr-code-panel">
          {manualQrLoading ? <div className="customer-loading-inner"><div className="customer-spinner"/>Generating UPI QR...</div> : manualQrDataUrl ? <div className="customer-qr-image-frame"><img src={manualQrDataUrl} alt="UPI QR code for this invoice"/><span className="customer-qr-image-caption"><WalletCards size={14}/> Scan with your UPI app</span></div> : <div className="customer-alert error">UPI QR could not be generated. Please check the merchant UPI configuration and try again.</div>}
          {manualUpiId && <p className="customer-qr-step-note"><strong>{manualQrTestMode ? "Test mode:" : "Pay to:"}</strong> {manualUpiId}</p>}
          {manualQrTestMode ? <div className="customer-alert warning">Development test QR only — this QR opens Fleet Flow's existing simulator and does not transfer money. Use it to test the workflow; enter a test reference and upload a sample screenshot for Finance review.</div> : <p>Pay the exact amount shown above. After payment, open the transaction details in your UPI app and manually enter the UTR/reference number below.</p>}
        </div>
        <div className="customer-external-payment-section"><div className="customer-payment-section-heading"><strong>Submit payment for verification</strong><span>All fields below are required.</span></div><div className="customer-detail-grid">
          <label className="customer-detail"><span>UTR / UPI transaction reference <em>Required</em></span><input required minLength="6" maxLength="120" value={manualForm.referenceNumber} onChange={e => setManualForm({ ...manualForm, referenceNumber: e.target.value })} placeholder="Enter the UTR from your UPI app" autoComplete="off"/></label>
          <label className="customer-detail"><span>Payment date <em>Required</em></span><input type="date" required value={manualForm.paymentDate} onChange={e => setManualForm({ ...manualForm, paymentDate: e.target.value })}/></label>
          <label className="customer-detail"><span>Payment screenshot <em>Required</em> <small>(JPG, PNG or WEBP; max 5 MB)</small></span><input type="file" required accept="image/jpeg,image/png,image/webp" onChange={e => setProof(e.target.files?.[0] || null)}/>{proof && <small>{proof.name}</small>}</label>
          <label className="customer-detail"><span>Notes (optional)</span><input maxLength="500" value={manualForm.notes} onChange={e => setManualForm({ ...manualForm, notes: e.target.value })} placeholder="Additional payment details"/></label>
        </div></div>
        <div className="customer-payment-info-note"><FileText size={17}/><p><strong>Finance verification required</strong><span>Your invoice remains unpaid until Finance verifies the actual receipt and approves this submission. A QR scan or screenshot alone does not confirm receipt.</span></p></div>
        {error && <div className="customer-alert error">{error}</div>}
        <div className="customer-external-payment-actions"><button type="button" className="customer-button" disabled={submitting} onClick={() => setManualInvoice(null)}>Cancel</button><button type="submit" className="customer-button customer-payment-submit" disabled={submitting || manualQrLoading || !manualQrDataUrl}><Upload size={15}/>{submitting ? "Submitting..." : "Submit for Verification"}</button></div>
      </form></div></div>}
    {qrInvoice && qrSession && <div className="customer-modal-backdrop customer-qr-backdrop" onMouseDown={() => !qrBusy && setQrInvoice(null)}><div className="customer-modal customer-qr-modal" onMouseDown={e => e.stopPropagation()}><div className="customer-modal-head customer-qr-head"><div><span className="customer-payment-eyebrow">SECURE TEST CHECKOUT</span><h2>UPI QR <span className="customer-test-pill">TEST MODE</span></h2><p>Scan to open Fleet Flow's simulated payment page.</p></div><button type="button" aria-label="Close QR payment" onClick={() => !qrBusy && setQrInvoice(null)}>✕</button></div><form className="customer-modal-body customer-qr-body" onSubmit={submitQr}>
      <div className="customer-qr-notice"><WalletCards size={18}/><p><strong>Simulation only</strong><span>No real UPI payment or money transfer occurs. The invoice balance changes only after Finance Manager approval.</span></p></div>
      <div className="customer-qr-summary-grid">
        <div className="customer-qr-summary-item"><span>Invoice</span><strong>{qrSession.invoiceNumber || qrInvoice.invoiceNumber}</strong></div>
        <div className="customer-qr-summary-item"><span>Amount</span><strong className="customer-qr-amount">{money(qrSession.amount)}</strong></div>
        <div className="customer-qr-summary-item"><span>Session status</span><strong><span className={`customer-qr-status ${String(qrSession.status || "CREATED").toLowerCase()}`}>{String(qrSession.status || "CREATED").replaceAll("_", " ")}</span></strong></div>
        <div className="customer-qr-summary-item"><span>Expires</span><strong>{qrSession.expiresAt ? new Date(qrSession.expiresAt).toLocaleString() : "—"}</strong></div>
      </div>
      {qrSession.qrDataUrl && <div className="customer-qr-code-panel"><div className="customer-qr-image-frame"><img src={qrSession.qrDataUrl} alt="Fleet Flow simulated UPI QR code"/><span className="customer-qr-image-caption"><WalletCards size={14}/> Fleet Flow test QR</span></div><p>Use your phone camera to scan this code, or <a href={qrSession.testUrl} target="_blank" rel="noreferrer">open the test page in a new tab <ExternalLink size={12}/></a>.</p></div>}
      {qrSession.status === "CREATED" && <div className="customer-qr-step-note"><strong>Next step</strong><span>On the test page, choose <b>Simulate Success</b> or <b>Simulate Failure</b>. After success, refresh this status and submit the test reference below.</span></div>}
      {qrSession.status === "SUCCEEDED" && <label className="customer-detail customer-qr-field"><span>Test transaction reference <em>Required</em></span><input required value={qrReference} onChange={e => setQrReference(e.target.value)} placeholder="Paste the TESTUPI reference shown on the test page"/><small>This is a simulated reference, not a real bank UTR.</small></label>}
      {qrSession.status === "FAILED" && <div className="customer-alert error customer-qr-state-message">Simulated payment failed. Close this window and generate a new test QR to retry.</div>}
      {qrSession.status === "EXPIRED" && <div className="customer-alert error customer-qr-state-message">This test QR has expired. Close it and generate a new session.</div>}
      {qrSession.status === "SUBMITTED" && <div className="customer-alert customer-qr-state-message">Submitted for Finance Manager verification.</div>}
      {qrSession.status === "SUCCEEDED" && <label className="customer-detail customer-qr-field"><span>Optional payment proof <small>(JPG, PNG, WEBP or PDF; max 5 MB)</small></span><input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e => setQrProof(e.target.files?.[0] || null)}/></label>}
      {error && <div className="customer-alert error">{error}</div>}
      <div className="customer-qr-actions"><button type="button" className="customer-button" disabled={qrBusy} onClick={refreshQr}><RefreshCw size={14}/>{qrBusy ? "Refreshing..." : "Refresh Status"}</button>{qrSession.status === "SUCCEEDED" && <button type="submit" className="customer-button primary" disabled={qrBusy || !qrReference.trim()}><Upload size={14}/>{qrBusy ? "Submitting..." : "Submit for Verification"}</button>}<button type="button" className="customer-button" disabled={qrBusy} onClick={() => setQrInvoice(null)}>Close</button></div>
    </form></div></div>}
  </CustomerLayout>;
}
