# Fleet Flow payment gateway setup

## Implemented workflows

- Customer Billing can start a Stripe Checkout payment for an issued invoice's server-calculated outstanding balance.
- Stripe Checkout is created through Stripe's HTTPS API using Node's built-in `fetch`; no additional SDK package is required.
- Stripe webhook signatures are verified against the raw request body and `STRIPE_WEBHOOK_SECRET`. The webhook updates the existing `Payment` and `Invoice` records only after Stripe reports a paid Checkout Session.
- Customers can submit external payment claims for bank transfer, UPI, cash, cheque, or other approved methods. A JPG, PNG, WEBP, or PDF proof is optional, with a 5 MB limit.
- Finance Manager → Payments has a Pending Payment Verification queue with proof access and Approve/Reject actions. Approval requires a reviewer action and updates invoice balances; rejection leaves balances unchanged.
- Payment records store payment channel, proof metadata, reviewer details, and Stripe Checkout/PaymentIntent/event references.
- Payment status values include `PENDING_VERIFICATION`, `PROCESSING`, `RECONCILING`, `COMPLETED`, `FAILED`, `CANCELLED`, and `REJECTED`. A `RECONCILING` record requires Finance review and must not be blindly re-approved.

## Configure Stripe test mode

Add the following to `backend/.env` using the values from your Stripe Dashboard (Developers → API keys). Do not commit real secrets.

```dotenv
STRIPE_SECRET_KEY=sk_test_replace_with_your_test_secret
STRIPE_WEBHOOK_SECRET=whsec_replace_with_your_webhook_signing_secret
STRIPE_CURRENCY=inr
FRONTEND_URL=http://localhost:5173
```

Use test-mode keys until your Stripe account is approved for live processing. The account and payment-method availability for India depends on Stripe's current onboarding and account rules.

## Local webhook testing

1. Install and sign in to Stripe CLI using Stripe's official instructions.
2. Start the backend (`cd backend && npm install && npm run dev`) and frontend (`cd frontend && npm install && npm run dev`).
3. Run `stripe listen --forward-to localhost:5000/api/stripe/webhook`.
4. Copy the CLI's `whsec_...` signing secret into `STRIPE_WEBHOOK_SECRET` in `backend/.env`, then restart the backend.
5. Log in as a customer, open Customer Dashboard → Billing, and click **Pay Online** on an issued invoice with an outstanding balance.
6. Complete Stripe Checkout using a test card documented by Stripe. For example, Stripe's standard successful test card is `4242 4242 4242 4242`, with a future expiry date and any valid test CVC/postal code, where supported by the account.
7. Check the Stripe CLI event output, Finance Manager → Payments, and Customer Dashboard → Billing. The webhook—not the browser redirect—updates the official invoice paid amount.

Stripe test mode does not move real money. Stripe must approve/enable the account before live payments can be accepted.

## Manual payment verification test

1. Log in as a customer and open Customer Dashboard → Billing.
2. Select **External Payment** on an issued invoice.
3. Choose Bank Transfer or UPI, enter a partial/full amount and transaction reference, and optionally attach a proof file.
4. Confirm that the invoice's official balance has not changed yet.
5. Log in as Finance Manager and open Finance Manager → Payments → Pending Payment Verification.
6. Open the proof and verify the real transaction using the company's bank/UPI account or authorized receipt records.
7. Approve the submission. The invoice should become `PARTIALLY_PAID` or `PAID`. Rejecting it should not change the invoice balance.

## Important safeguards and limitations

- Screenshot uploads are supporting evidence, not proof that funds were received.
- Cash collection should be recorded by authorized staff with an official receipt number; a screenshot is not required.
- Stripe is configured for card Checkout in this implementation. Enable other methods only after confirming the Stripe account and country support them.
- The code uses the existing local filesystem for payment proof files in `backend/uploads/payment-proofs`. For production or multiple backend instances, use private object storage and a retention/backup policy.
- If a payment record shows `RECONCILING`, investigate Stripe and the invoice ledger before taking further action. Do not manually mark it completed without checking the actual payment.
- Test refunds, chargebacks, and full production reconciliation separately before going live; these are not automated by this initial integration.
