# CITYMarket Prompt 7 — Buyer Protection Status

Status: Prompt 7 implementation forward-ported onto the latest Prompt 6 branch. Combined isolated SQL regression (169 checks), TypeScript, ESLint, production build, and Prompt 6 authenticated seller/buyer desktop/mobile browser journeys passed. A new disposable-Supabase private-evidence integration test also passed: buyer upload and read, seller read, and unrelated-user denial. A fresh rerun is underway after synchronising the latest Prompt 6 security patch. Two-session concurrent-worker execution remains outstanding.
Branch: `feature/citymarket-prompt-7-on-prompt-6`
Integration PR: https://github.com/thomasedwardbangura659-salonemarket/Salonemarket/pull/31

## Confirmed policy

- Buyer complaint window: 2 days (48 hours) after buyer delivery confirmation. The default is 48 hours and only the CITYMarket founder may change it.
- Failed-delivery deadline: 3 days (72 hours) from seller acceptance (`orders.accepted_at`).
- Failed-delivery and dispute refund policy: refundable product payment plus the refundable 90% of the delivery fee; only CITYMarket's 10% platform share is retained. Admin full/partial dispute refund decisions are capped after excluding that 10% service fee.
- Refund eligibility is capped to the amount evidenced by the original simulated payment. If no simulated payment exists, no payment refund is fabricated.
- Delivery PIN confirmation is treated as acceptance after reasonable inspection, while the two-day concealed-defect complaint period remains available.

## Implemented in this branch

- Additive migration for buyer-protection settings, dispute cases, evidence metadata, participant messages and failed-delivery refund eligibility.
- Buyer complaint submission RPC with ownership, status and complaint-window checks.
- Seller response and participant message RPCs.
- Admin dispute decision RPC with order-management permission check and audit record.
- Founder-only complaint-window configuration.
- Service-role-only three-day failed-delivery eligibility worker.
- Refund eligibility calculation excludes the 10% CITYMarket share and is capped to recorded simulated payment value.
- Buyer complaint, seller response, buyer/seller dispute messaging and admin decision UI forms.
- Private dispute evidence bucket with a 10 MB limit and participant/admin-only read policies; participant uploads are scoped to their own dispute folder. Buyer, seller and admin case screens now include evidence upload and signed-file viewing controls.
- Participant-scoped RLS read policies; table mutations are RPC-only.
- Prompt 7 SQL regression suite added to the isolated test runner.

## Outstanding before Prompt 7 can be called complete

1. Isolated PostgreSQL/PGlite migration and security regression suite passed on commit `fc6fde67782482c3d314b3a69c6b3c2e8087abcf`: 169 checks total (123 orders/inventory, 12 delivery-agent, 10 financial-ledger, 9 Prompt 6 delivery-pricing, 15 Prompt 7 buyer-protection).
2. Extend isolated integration coverage to verify dispute refund retries under concurrent worker execution. Full-payment and partial-payment failed-delivery refunds, delayed payment-record retry, seller response, approved partial dispute refund, service-fee retention, duplicate-refund safety and conditional scheduler registration now have end-to-end SQL regression coverage.
3. Confirm pg_cron is available and the 15-minute schedule is actually installed in the isolated database. If unavailable, choose an approved free scheduler before production.
4. Private evidence upload and access integration now passes on disposable Supabase for an authenticated buyer upload, buyer read, seller read and unrelated-user denial (workflow run 52948202789). Still required: admin-session evidence access and closed-case upload/read rejection.
5. Buyer, seller and admin case screens now display the dispute conversation and private evidence list; buyer and seller can add case messages while a dispute remains open.
6. Complete full authenticated Prompt 7 dispute/evidence browser tests. The current API-level private-evidence integration passed on a fresh disposable Supabase database; it is not a substitute for the full buyer/seller/admin browser journey. The inherited js-yaml advisory was fixed by upgrading the lockfile to 4.3.3; `npm ci` reported zero vulnerabilities and the security-fix PR was merged into the Prompt 6 development branch (PR #32), then synchronised into this Prompt 7 branch (PR #33).
7. Resolve any TypeScript, build, SQL, RLS or UI issues found by CI and browser tests.

## Safety

- This phase remains simulated; no real money is held, moved, refunded, paid out or withdrawn.
- An approved refund decision is not a completed refund. The order remains disputed/on hold until the service-role worker successfully posts the simulated ledger refund.
- No production migration, production data change, merge to `main`, or deployment has been performed or authorised.
- Added end-to-end isolated SQL regression cases for failed-delivery refunds, seller dispute response, founder-approved partial dispute refunds, rejection of attempts to refund the 10% service fee, and delayed payment-record retry. The failed-delivery test checks the SLE 60.80 refund / SLE 1.20 retained 10% fee split and duplicate-worker safety.
- Prompt 6 authenticated seller/buyer desktop and mobile browser testing passed on the integrated Prompt 7 branch (run 52946483920).

## Additional verification — 30 December 2026

- Reviewed the failed-delivery and dispute refund worker implementation. Each processor locks its refund/dispute row and corresponding order with `FOR UPDATE`; batch processors use `FOR UPDATE SKIP LOCKED`; stable per-order/per-dispute idempotency keys and unique refund-transaction links prevent duplicate ledger posting on retries. This is a code-level concurrency review, not a two-session concurrent execution test.
- The current isolated SQL regression run completed successfully with 169 checks. It verifies sequential retries and duplicate protection, but does not simulate two independent workers racing at the same time.
- Read-only production preflight: PostgreSQL 17.11 reports `pg_cron` available but not installed; `cron.job` is absent. Prompt 7 dispute and refund tables are also absent. This is expected because Prompt 7 has not been deployed. No production extension was installed and no migration or data change was performed.
- Authenticated browser tests remain outstanding. No browser test environment with isolated buyer, seller and admin sessions is available in this verification run; production accounts must not be used for write testing.


## Additional verification — 31 December 2026

- Prompt 6 authenticated browser workflow: 4/4 tests passed on desktop and mobile for seller delivery pricing and buyer checkout totals (run 52947155369; this preceded the final Prompt 6 security-branch sync).
- Prompt 3 validation, SQL security regression and ticket UI checks passed on the integrated branch (runs 52947155405, 52947155329 and 52947155349).
- Prompt 7 private evidence integration passed on a fresh disposable local Supabase database (run 52948202789): synthetic buyer uploaded a text evidence file, registered its metadata, and could obtain a signed URL; the seller participant could also obtain a signed URL; an unrelated authenticated account was denied.
- js-yaml 4.3.3 security fix merged only into the Prompt 6 development branch in PR #32 and brought into the Prompt 7 development branch via PR #33. The dependency audit reported zero vulnerabilities.
- Latest Prompt 7 branch head is synchronised with Prompt 6 security fix. Fresh Prompt 3, Prompt 6 browser, SQL, ticket UI and Prompt 7 evidence workflows have been triggered and must all pass before integration PR #31 is eligible for merge.
- The actual two-session concurrent refund-worker runtime test, full browser dispute workflow (including admin evidence access), and closed-case evidence rejection remain outstanding. No production deployment or production database change has occurred.
