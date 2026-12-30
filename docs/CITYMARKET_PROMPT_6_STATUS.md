# CITYMarket Prompt 6 — Delivery pricing and allocation rules

## Implemented on the Prompt 6 development branch

- Added seller-controlled flat delivery pricing in SLE, from SLE 0.00 to SLE 5,000.00.
- Only approved, non-suspended seller accounts can view or change their own fee.
- A zero fee represents free delivery.
- Added a seller dashboard tab and delivery-pricing settings page.
- Added a server-derived checkout quote based on the first public listing in the cart. Existing single-seller checkout validation remains authoritative.
- Checkout displays product subtotal, seller delivery fee and total payable before order placement.
- Checkout submits the displayed fee as an expected quote. The database wrapper and order trigger reject the order if the seller's fee changed after the buyer saw the quote.
- New orders snapshot the seller's configured delivery fee. Existing orders are not updated.
- Added an immutable per-order allocation snapshot using the planning rule: agent 70%, CITYMarket 10%, provisional tax 5%, unallocated 15%.
- Allocation amounts use cent rounding and assign the residual to the unallocated bucket so the four values reconcile exactly to the delivery fee.
- Added a service-role-only tax planning percentage update function (0–20%). The remaining share is recalculated; the agent allocation cannot fall below 70% and CITYMarket remains 10%.
- Added isolated SQL regression checks for allocation, rounding, zero fee, configurable tax, invalid input, RLS and RPC grants.

## Important boundaries

- This is one flat fee per seller order, not a distance-based or vehicle-based transport calculator.
- The fee is applied to new orders only. Existing orders and historical records are not rewritten.
- The allocation snapshot is a planning/accounting breakdown, not proof that money was paid, received, held or settled.
- No delivery agent payout, CITYMarket commission collection, tax collection/remittance, real payment, wallet transfer or withdrawal is enabled.
- The 5% tax figure remains provisional and is not represented as a confirmed Sierra Leone tax rate.
- The remaining 15% stays unallocated.
- No automatic extra agent compensation beyond the base 70% is implemented in this phase.
- Seller pricing defaults to SLE 0.00 until the seller chooses a fee.
- No production database migration, merge or production deployment is authorised by this work.

## Required verification

1. Apply all migrations in timestamp order in the disposable PGlite test runner.
2. Run the delivery-agent, financial-ledger and Prompt 6 SQL suites.
3. Run TypeScript, ESLint and production build.
4. Test seller A cannot change seller B's fee.
5. Test only approved sellers can configure pricing.
6. Test buyer checkout displays the current fee and total.
7. Change a seller fee after quote and verify checkout rejects the stale quote.
8. Verify new orders retain the fee and allocation snapshot that applied at creation.
9. Verify old orders remain unchanged.
10. Verify no financial ledger journal or real-money settlement is created by Prompt 6.

## Status

Prompt 6 is implemented on its own development branch and awaits automated CI and further integration verification. It is not merged or deployed to production.
