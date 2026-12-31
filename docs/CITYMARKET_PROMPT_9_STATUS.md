# CITYMarket Prompt 9 — Founder Administration and Financial Control

Status: development implementation. The new page is available only through the existing founder-only portal. All financial figures are calculated from simulated SLE ledger records and must never be represented as real funds.

## Delivered in this phase
- Added a founder financial-control dashboard linked from the existing founder control centre.
- Added read-only monitoring of simulated payment volume, pending seller proceeds, pending delivery-agent earnings, platform commissions, provisional tax allocations, disputed balances, refunds, settlement records, payment test intents and delivery-fee allocation snapshots.
- Added delivery-agent oversight with seller ownership context and current status.
- Added founder-only suspend/reactivate controls. Suspension revokes active delivery-agent sessions.
- Every founder agent status change records the actor, agent, seller, previous/new status and reason in the existing append-only administrative audit log.
- No NIN ciphertext, password hashes, activation codes, session tokens or private identity records are displayed.
- Staff permission catalog entries are defined for future least-privilege configuration; the new financial and agent control RPCs remain founder-only. No staff account receives these capabilities automatically.

## Safety boundaries
- Financial figures are simulated ledger values only; no bank transfer or real payment is implied.
- The dashboard is read-only for financial accounts and ledger entries.
- No ability to change balances, edit ledger entries, release disputed funds, execute payouts, or initiate real refunds was added.
- No production database migration was applied, no production data was modified, no live credential was configured, and no production deployment or merge was performed.

## Verification results
- Prompt 9 SQL security checks: 8 passed.
- Delivery and financial regression SQL suite: 187 checks passed in the disposable PGlite database, including Prompt 9.
- TypeScript and ESLint: passed.
- Application production build against disposable Supabase: passed.
- Authenticated Playwright browser journey: 8 passed. This includes the founder financial-control dashboard, first-login policy acceptance, agent suspension/reactivation and audit verification, plus staff access denial.
- Prompt 7 private dispute evidence integration workflow: passed.
- No test used production credentials or production data.

## Known repository-wide test limitation
The full all-suite SQL runner was also attempted, but the legacy `seller_onboarding_security_tests.sql` suite conflicts with the later `20261226120000_seller_registration_minimal.sql` migration: its fixtures expect new sellers to remain incomplete/pending, while the later registration migration automatically approves them. This is a pre-existing test-suite mismatch outside Prompt 9. The legacy test file was restored unchanged. Prompt 9 CI therefore runs the relevant delivery/financial regression set (187 checks), not the incompatible legacy onboarding suite.

## Remaining operational boundary
- PR #38 remains open and unmerged; no production migration or deployment has been performed.
- Vercel preview deployment was blocked by the existing free-plan daily deployment limit. The GitHub build and disposable browser checks passed independently.
- No live payment credentials, real refunds, payouts or financial balance mutation were enabled.

## Delivery-fee allocation revision — 31 December 2026

- Updated the CITYMarket delivery-fee platform commission from 10% to 5%, matching the provisional 5% tax planning allocation.
- Current planning split for new orders: delivery agent 90% (70% base + 20% additional), CITYMarket Services Fee 5%, provisional tax 5%, unallocated 0%.
- Added migration `20261231160000_citymarket_delivery_platform_commission_5_percent.sql` after the Prompt 9 migration. It changes the default rule for future order snapshots only.
- Existing immutable order allocation snapshots and historical ledger records are not rewritten.
- Assigned the previously unallocated 20 percentage points to the delivery agent as additional delivery earnings, making the agent's total share 90%.
- Updated seller delivery-pricing estimate defaults, SQL regression expectations, authenticated browser assertions and Prompt 6 documentation.
- The 5% CITYMarket share is displayed as the CITYMarket Services Fee.
- The provisional tax percentage remains a planning assumption, not a verified Sierra Leone tax rate or tax remittance.
- This revision is development-branch only. No production database migration, merge or deployment has been performed.
