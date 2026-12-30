# CITYMarket Prompt 7 — Buyer Protection Status

Status: foundation implemented; full verification and completion pending.
Branch: `feature/citymarket-prompt-7-buyer-protection`
Draft PR: https://github.com/thomasedwardbangura659-salonemarket/Salonemarket/pull/26

## Confirmed policy

- Buyer complaint window: 2 days (48 hours) after buyer delivery confirmation. The default is 48 hours and only the CITYMarket founder may change it.
- Failed-delivery deadline: 3 days (72 hours) from seller acceptance (`orders.accepted_at`).
- Failed-delivery refund policy: refundable product payment plus the refundable 90% of the delivery fee; only CITYMarket's 10% platform share is retained.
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
- Buyer complaint, seller response and admin decision UI forms.
- Participant-scoped RLS read policies; table mutations are RPC-only.
- Prompt 7 SQL regression suite added to the isolated test runner.

## Outstanding before Prompt 7 can be called complete

1. Verify the complete migration sequence and Prompt 7 tests in isolated PostgreSQL/PGlite. The latest GitHub Actions run must complete successfully.
2. Verify the new ledger refund processor and the scheduled worker against realistic test orders, including no-payment, retry, duplicate invocation, partial payment and retained 10% fee cases.
3. Confirm pg_cron is available and the 15-minute schedule is actually installed in the isolated database. If unavailable, choose an approved free scheduler before production.
4. Provision a private evidence Storage bucket and implement upload/download policies and file validation. Evidence metadata exists, but evidence upload is not enabled.
5. Add buyer/seller/admin evidence and conversation views where appropriate.
6. Complete authenticated browser tests. No production data may be used for write testing.
7. Resolve any TypeScript, build, SQL, RLS or UI issues found by CI and browser tests.

## Safety

- This phase remains simulated; no real money is held, moved, refunded, paid out or withdrawn.
- An approved refund decision is not a completed refund. The order remains disputed/on hold until a ledger-backed refund operation is available.
- No production migration, production data change, merge to `main`, or deployment has been performed or authorised.
- Prompt 6 authenticated browser testing also remains outstanding.
