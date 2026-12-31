# CITYMarket Prompt 10 — Complete Integration, Security Audit and Deployment Readiness

Status: in progress. This is a development-only integration and audit phase. It does not authorise a merge, production migration, deployment, live payment, real refund, payout, withdrawal, provider registration or paid service.

## Scope and baseline

Prompt 10 verifies the existing Prompt 1–9 implementation rather than replacing working marketplace features. The integration baseline includes buyer/seller accounts, seller-owned delivery agents, order assignment, delivery PIN confirmation, simulated double-entry ledger, seller delivery pricing, buyer disputes and simulated refunds, provider-neutral test payment architecture, and founder-only financial/agent oversight.

Current approved delivery allocation for new orders:
- Delivery agent: 90% (70% base plus 20 percentage points additional agent earnings).
- CITYMarket Services Fee: 5%.
- Provisional tax allocation: 5%.
- Unallocated: 0%.

The 5% tax remains a planning assumption only. Existing immutable order allocation snapshots must not be rewritten.

## Safety and deployment boundary

- All financial tests use simulated SLE values or test-only provider events.
- No live payment or payout capability may be activated.
- Do not add live credentials, merchant registration or paid services.
- Do not apply migrations to production or alter production records.
- Do not merge or deploy without explicit founder approval.
- Do not claim real escrow, safeguarded funds or actual settlement.
- Existing marketplace accounts, products, orders, images and working features must remain intact.

## Verification matrix

| Area | Required evidence | Status |
|---|---|---|
| Buyer/seller authentication and role separation | Existing auth, profile, RLS and browser regression checks | Pending fresh Prompt 10 run |
| Seller delivery agents | Ownership, invitation/activation, suspension and session-revocation checks | Pending fresh Prompt 10 run |
| Orders and assignment | Buyer order lifecycle, seller assignment and agent-only access checks | Pending fresh Prompt 10 run |
| Delivery PIN | Correct/incorrect/expired/replayed PIN, agent/order binding and no premature settlement | Pending fresh Prompt 10 run |
| Financial ledger | Double-entry balance, idempotency, reversals, pending/available separation and reconciliation | Pending fresh Prompt 10 run |
| Delivery allocation | 90/5/5/0 calculation, cent rounding, tax configurability and immutable historical snapshots | Pending fresh Prompt 10 run |
| Buyer protection | Dispute hold, evidence privacy, refund eligibility, retry/idempotency and audit | Pending fresh Prompt 10 run |
| Payment architecture | Test-only intent, provider event signature, duplicate event and release-gate tests | Pending fresh Prompt 10 run |
| Founder controls | Founder-only access, staff denial, audit log and no arbitrary balance mutation | Pending fresh Prompt 10 run |
| Application quality | TypeScript, ESLint, dependency audit and production build | Pending fresh Prompt 10 run |
| Mobile/desktop | Authenticated Chromium journeys at desktop and mobile viewports | Pending fresh Prompt 10 run |
| Production compatibility | Read-only production checks only; no mutation | Not yet performed in this phase |

## Initial issue found and corrected

The first CI run on the revised 90/5/5 allocation branch exposed a migration-ordering defect: the new 5% platform constraint was added before the existing default row had been changed from 10% to 5%. That prevented the disposable database from applying the migration, so dependent browser and evidence workflows stopped before their tests ran.

The development migration was corrected to update the default allocation row first and add the stricter 5% constraint afterwards. The fix is on the Prompt 9 development branch and is included as the starting point for Prompt 10. Fresh CI results are required before treating the correction as verified.

## Known inherited verification gaps

- The full legacy all-suite SQL runner has a known seller-onboarding fixture mismatch: old tests expect pending/incomplete new sellers while a later migration auto-approves the registration profile. Do not alter that unrelated legacy suite merely to force a green result. Report it separately and keep the targeted delivery/financial regression suite explicit.
- The public Vercel preview may be unavailable because the account previously reached its free daily deployment limit. Do not upgrade or pay to bypass it.
- Real provider sandbox transactions have not been executed. Provider credentials and merchant registration remain unconfigured.
- Provider custody/safeguarding and contractual delayed marketplace settlement remain unverified; no real escrow claim is permitted.
- A production deployment smoke test is intentionally excluded because deployment is not authorised.

## Completion gate

Prompt 10 may be declared complete only after fresh CI evidence confirms the targeted SQL/migration suite, TypeScript, ESLint, dependency audit, payment unit tests, production build, authenticated desktop/mobile journeys, and private evidence access tests pass. Any failing or skipped tests must be listed with their actual cause. A passing CI suite does not itself authorise merge or production deployment.


## Additional issues found and corrected during Prompt 10

- The first lint run found one unescaped apostrophe in the delivery allocation explanation. The JSX text is now escaped.
- The first financial SQL regression run found an outdated failed-delivery refund assertion that still retained a 10% platform fee. New orders now use the approved 5% CITYMarket Services Fee snapshot; the corresponding test expectation is product refund plus 95% of delivery fee, retaining 5%. For the SLE 12 delivery test this is SLE 11.40 refundable and SLE 0.60 retained, with SLE 50 product refund (SLE 61.40 total simulated refund).
- Refund processing descriptions now refer to the order's snapshotted CITYMarket Services Fee rather than hard-coding a 10% platform fee. Historical order allocation snapshots remain unchanged.
- Fresh CI reruns are in progress for the latest commit; the earlier failed/cancelled runs are not treated as final verification.
