# CITYMarket Prompt 9 — Founder Administration and Financial Control

## Scope

This phase extends the existing founder administration console. It does not replace existing account, seller, order, staff, transport or audit modules.

## Implemented on the Prompt 9 development branch

- Founder-only financial overview at `/admin/finance`.
- Founder-only seller-managed delivery-agent oversight at `/admin/delivery-agents`.
- Financial overview is read-only and aggregates only posted simulated ledger entries.
- Delivery-agent list excludes encrypted national identity data, password hashes, activation codes and session tokens.
- Founder can suspend active or pending agents and reactivate suspended agents. Deactivated agents cannot be reactivated through this control.
- Every delivery-agent status change writes an append-only administrative audit event with actor, prior/new status and reason.
- Audit filters include financial and delivery-agent events.
- New database RPCs explicitly verify `is_founder()`; direct table access is not granted.

## Financial labels

All values are simulated SLE accounting records. They are not deposits, electronic money, escrow, withdrawable balances, tax remittances or provider settlements. This phase does not add any live-money movement or direct balance-edit capability.

## Database migration

`supabase/migrations/20261230180000_citymarket_prompt_9_founder_financial_control.sql`

Apply to the isolated CITYMarket payment-test database first. Do not apply to production without explicit approval.

## Verification completed

- Prompt 9 migration applied successfully to isolated project `citymarket-payment-test`.
- All three founder RPCs exist.
- Seller delivery-agent table retains RLS enabled.
- Isolated database currently has zero financial transactions and zero delivery-agent records; therefore no real sample transaction or status-change scenario was performed.
- Supabase critical security issue check returned no critical findings; the full linter still reports pre-existing warnings in other project functions and policies.
- All three new founder RPCs reject anonymous execution; non-founder staff are rejected by the Prompt 9 SQL regression test.
- The Prompt 9 SQL regression suite passed 12 checks against the isolated test database, inside a rolled-back transaction.
- The three new SECURITY DEFINER RPCs are executable by authenticated sessions only and each enforces `is_founder()`.
- Authenticated users have no direct SELECT privileges on the delivery-agent or financial-ledger tables.
- The test database currently has zero financial transactions and zero delivery-agent records; no live funds or real agent account was changed.

## Still required before declaring Prompt 9 complete

1. Await the Prompt 9 GitHub Actions TypeScript, ESLint, dependency audit, production build and SQL security runs now triggered for this branch.
2. Test founder and non-founder access with authenticated test accounts.
3. Test agent suspension/reactivation and confirm audit rows.
4. Test read-only financial totals against known simulated journal fixtures, including refunds and settlement entries.
5. Test mobile and desktop views.
6. Verify that existing staff permissions cannot open founder-only finance or delivery-agent routes.
7. Review any warnings from the full Supabase security/performance checks.

No production migration, merge or deployment is authorised by this phase.
