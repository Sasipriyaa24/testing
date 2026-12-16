# Fleet Flow — External UPI Payment Setup

External Payment now uses a merchant UPI QR and requires the customer to submit the UTR/reference manually with a screenshot. The existing Stripe **Pay Online** flow is unchanged.

## Required backend environment variables

Set these in `backend/.env` using your real, verified business UPI merchant details:

```env
UPI_MERCHANT_VPA=your-verified-merchant-vpa@bank
UPI_MERCHANT_NAME=Your Business Name
```

Do not leave the sample VPA above in production. The QR endpoint returns a configuration error until `UPI_MERCHANT_VPA` is set to a valid VPA. Restart the backend after changing `.env`.

## Customer workflow

1. Customer opens an unpaid invoice and clicks **External Payment**.
2. Fleet Flow generates a QR containing the configured merchant VPA, the invoice's outstanding amount, INR currency and invoice number.
3. Customer scans the QR with their UPI application and completes the payment.
4. Customer manually enters the UTR / transaction reference from the UPI app and uploads a JPG, PNG or WEBP screenshot (maximum 5 MB).
5. The submission is saved as `PENDING_VERIFICATION`; invoice balances are not changed at submission time.
6. Finance Manager verifies the payment against the actual merchant/bank records, then approves or rejects it.
7. Only approval updates the payment to `COMPLETED` and updates invoice paid/balance/status values. Rejected submissions leave the invoice balance unchanged.

## Important verification note

A QR code, customer-entered UTR or screenshot is not independent proof that funds arrived. Finance must confirm the transaction using the business's UPI merchant/bank records before approving. This implementation generates a standard UPI payment URI QR; it does not itself receive bank webhooks or independently confirm real-time UPI settlement.

## Test checklist

- Confirm the QR opens your UPI application and shows the configured merchant and invoice amount.
- Confirm empty UTR and missing screenshot submissions are rejected.
- Confirm pending submissions do not change the invoice balance.
- Confirm Finance Manager approval updates both dashboards after their data refreshes.
- Confirm rejection leaves the invoice unpaid and records the rejection reason.
- Confirm Pay Online / Stripe still works independently.
