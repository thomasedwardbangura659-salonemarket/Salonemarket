# CITYMarket Prompt 7 — Buyer Protection Policy

Status: policy decisions captured; implementation and verification are pending.
Branch: `feature/citymarket-prompt-7-buyer-protection`

## 1. Delivery confirmation and complaint window

- The buyer has 2 days after confirming successful delivery to open a complaint about concealed defects, missing or incorrect items, material misdescription, suspected fraud, or another legitimate order problem.
- The 2-day complaint window is a configurable policy setting controlled only by an authorised CITYMarket founder.
- A complaint submitted within the applicable window must be recorded and must prevent any automatic simulated settlement while the dispute is open.
- The platform must record the deadline and decision history. A case must not remain frozen indefinitely; authorised resolution and documented outcomes are required.
- Delivery confirmation PIN is evidence of acceptance after reasonable inspection, but it does not remove the stated 2-day complaint right for concealed or otherwise legitimate issues.

## 2. Failed-delivery refund deadline

- The 3-day delivery deadline starts at the exact timestamp when the seller accepts and confirms the order (the order's seller acceptance timestamp, `accepted_at`).
- If successful delivery has not been recorded by the end of that 3-day period, the buyer becomes eligible for a failed-delivery refund.
- The system must retain the acceptance timestamp, calculated deadline, delivery status and any recorded delivery attempts.
- A successful delivery recorded within the deadline prevents this automatic failed-delivery eligibility. An order already under an authorised dispute must follow the dispute-resolution workflow rather than being silently settled.

## 3. Failed-delivery refund calculation

- The buyer's product payment is refundable in full.
- Of the delivery-fee allocation, exactly CITYMarket's 10% platform share is non-refundable.
- The remaining 90% of the delivery fee is refundable. This includes all other allocation buckets; the provisional tax and unallocated buckets are not treated as additional non-refundable fees under this policy.
- Example: for a SLE 100 delivery fee, SLE 10 is retained as CITYMarket's platform share and SLE 90 is refundable. The buyer also receives the refundable product-payment amount.
- Refunds are simulated ledger entries only during this development phase. No real payment, payout, wallet transfer or cash movement is performed.
- Refund operations must be atomic, balanced, idempotent and reconciled to the original order/payment record. Repeated deadline processing or API retries must not create duplicate refunds.
- If the order was never paid or no simulated payment record exists, the system must not fabricate a payment refund; it must record the eligibility and the actual refundable amount as zero until a supported payment record exists.

## 4. Refund and dispute governance

- Buyers may submit supported complaints and evidence; sellers may respond and provide evidence.
- Only authorised CITYMarket administrators may make final dispute decisions or authorise full/partial refunds, returns, replacements or rejected claims.
- Every decision must include the actor, timestamp, reason, amount and relevant evidence references.
- Evidence access must be limited to the buyer, relevant seller, and authorised administrators as appropriate.
- Generic ledger-posting functions remain unavailable to ordinary buyers, sellers and staff APIs. Prompt 7 must add policy-bound, permission-checked operations.
- This policy does not authorise real-money custody or settlement. A licensed payment partner and approved safeguarding arrangement are prerequisites for any future live-money implementation.
