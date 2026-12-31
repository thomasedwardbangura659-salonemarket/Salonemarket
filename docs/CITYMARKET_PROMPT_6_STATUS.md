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
- Added an immutable per-order allocation snapshot using the planning rule: delivery agent 90% (70% base plus 20% additional agent earnings), CITYMarket Services Fee 5%, provisional tax 5%, unallocated 0%.
- Allocation amounts use cent rounding and assign the residual to the unallocated bucket so the four values reconcile exactly to the delivery fee.
- Added a service-role-only tax planning percentage update function (0–20%). The remaining share is recalculated; the agent allocation cannot fall below 70% and CITYMarket remains 5%.
- Added isolated SQL regression checks for allocation, rounding, zero fee, configurable tax, invalid input, RLS and RPC grants.

## Important boundaries

- This is one flat fee per seller order, not a distance-based or vehicle-based transport calculator.
- The fee is applied to new orders only. Existing orders and historical records are not rewritten.
- The allocation snapshot is a planning/accounting breakdown, not proof that money was paid, received, held or settled.
- No delivery agent payout, CITYMarket commission collection, tax collection/remittance, real payment, wallet transfer or withdrawal is enabled.
- The 5% tax figure remains provisional and is not represented as a confirmed Sierra Leone tax rate.
- The additional 20 percentage points are assigned to the delivery agent, bringing the agent's total allocation to 90%. Nothing remains unallocated under the 90/5/5 planning rule. Existing order allocation snapshots retain the percentages recorded when those orders were created.
- The delivery agent's total allocation includes the 70% base share plus 20 percentage points of additional agent earnings.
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

## Verification update — 30 December 2026

- Prompt 6 SQL integration and application checks listed above were recorded on commit `8eae04887c7a0bc71c72df9d0c635be404c67709`. The subsequent dependency security repair is now included in branch head `36cdfab0f807d8905b213dd70ba3407bb6ab0aab`.
- CI now explicitly includes `orders_inventory_security_tests.sql` in the Prompt 6 delivery-financial test selection. This corrected a coverage gap where the new checkout integration assertions had previously not been selected by that workflow.
- Isolated PGlite migration + SQL regression run passed: 123 checks total:
  - `orders_inventory_security_tests.sql`: 92 checks, including Prompt 6 seller fee isolation, buyer quote, stale quote rejection, inventory rollback, correct order totals, immutable allocation snapshots and incomplete-seller denial.
  - `delivery_agent_security_tests.sql`: 12 checks.
  - `financial_ledger_security_tests.sql`: 10 checks.
  - `citymarket_delivery_pricing_security_tests.sql`: 9 checks.
- TypeScript, ESLint and production build completed successfully on the same commit.
- The earlier CI run reported 8 dependency audit findings (7 moderate, 1 critical). This is superseded by the subsequent dependency security repair merged into this development branch: a full `npm audit` completed with **0 vulnerabilities**. The reviewed repair pins vulnerable development-tool transitive dependencies and regenerates the lockfile; production dependency entries were unchanged.
- Dependency security repair on branch head `36cdfab0f807d8905b213dd70ba3407bb6ab0aab`: `npm audit` reports 0 vulnerabilities; `npm ci`, TypeScript, ESLint and production build passed. ESLint reported existing warnings only and no errors. The package manifests and lockfile match the successful security-repair CI run; no production dependency entries changed.
- The dependency security CI and the Prompt 6 SQL/UI checks are separate evidence: the security repair did not rerun the disposable PGlite 123-check suite on the merged head. Treat the SQL result above as the last verified Prompt 6 integration run, not as a fresh run on the security-merge commit.
- Production Supabase was checked read-only. The Prompt 6 tables and wrapper RPC are not present there, confirming the migration has not been applied. Existing `place_order` remains present. The project security scan returned no critical findings; it did return existing warnings that are outside this migration.
- Full authenticated browser testing against a separate staging database is still outstanding. No safe test credentials or free staging database are currently available, and production data must not be used for write tests.

## Status

Prompt 6 has passed isolated database integration, TypeScript, lint and production-build CI on the development branch. It is not merged and is not deployed to production. It is **not yet fully runtime-validated** until a safe authenticated staging environment is available and buyer, seller, delivery-agent and admin browser flows can be exercised end to end.


## Verification update — 31 December 2026

- Corrected two duplicate Supabase migration version prefixes on this feature branch only:
  - `20261227180000_lock_down_driver_otp_functions.sql` → `20261227180100_lock_down_driver_otp_functions.sql`.
  - `20261227190000_optional_checkout_details.sql` → `20261227190200_optional_checkout_details.sql`.
- The migration contents were preserved; only the versioned filenames changed. This is intended to make clean disposable migration replay deterministic.
- The correction triggered fresh CI runs on the updated branch. At the time of this update, SQL security regression, Prompt 3 checks and ticket UI checks were queued; no result is claimed yet.
- Authenticated seller-pricing and buyer-checkout Playwright journeys are still not implemented or passed. Existing SQL tests cover seller fee isolation, quote calculation, stale quote rejection, order totals and allocation snapshots, but do not prove the rendered authenticated browser journey.
- This correction does not apply migrations to production, merge the PR, or deploy the application.
