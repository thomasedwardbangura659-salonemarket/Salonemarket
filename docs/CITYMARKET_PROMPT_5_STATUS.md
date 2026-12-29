# CITYMarket Prompt 5 — Internal wallet and financial ledger

## Scope

Prompt 5 establishes the accounting foundation only. It does not connect a payment provider, collect money, issue electronic money, hold customer funds, or enable withdrawals.

## Implemented on the feature branch

- Added `financial_accounts` for buyer, seller, delivery-agent and system accounting buckets.
- Added simulated transaction headers and append-only double-entry ledger entries.
- Restricted direct table access to public, anonymous and authenticated users; trusted server functions own ledger writes.
- Added service-role-only account provisioning with owner validation against existing buyer/seller profiles and delivery-agent records.
- Added an idempotent simulated journal-posting RPC that validates account existence, currency, positive amounts and exact debit/credit equality.
- Added reversal as a new opposite journal, rather than editing or deleting historical ledger entries.
- Added immutable-ledger triggers and a read-only authenticated buyer/seller wallet summary RPC.
- Added buyer/seller wallet overview at `/account/wallet`.
- Added delivery-agent wallet overview at `/delivery-agent/wallet`.
- Added owner-scoped transaction history for buyer/seller wallets and session-scoped history for delivery agents.
- Added a dedicated financial ledger SQL regression suite to the isolated test runner, covering balanced/unbalanced journals, idempotent posting and reversal retries, reversal netting, immutable records and direct-table access restrictions.
- All visible balances are labelled simulated and non-withdrawable. No live deposit, withdrawal, payout or payment provider is present.

## Accounting model

- Currency: SLE, matching the existing order schema.
- Each journal must balance: total debits equal total credits.
- Idempotency keys prevent duplicate postings from retried requests.
- Corrections are represented by reversal journals.
- Pending, available, paid, refunded and disputed are separate account buckets.
- Wallet balances are projections of posted ledger entries, not manually editable balance fields.
- System accounts support platform commission, tax accounting and clearing.
- Real payment settlement is deliberately out of scope.

## Dependencies and limitations

- Prompt 6 will define the approved allocation rules and the business events that create journal entries.
- Prompt 7 will define dispute/refund decisions and their ledger posting workflows.
- No opening balances or historical order balances have been imported; existing orders remain untouched.
- Wallet accounts are provisioned when a signed-in user opens their wallet page. Delivery-agent accounts are provisioned on the agent wallet page.
- Transaction history displays posted simulated journal entries only; reversed originals are excluded from current balances and history.
- This migration is additive and has not been applied to production.

## Required verification before Prompt 5 can be marked complete

1. Run TypeScript, ESLint and production build against the latest branch.
2. Run the full isolated SQL regression suite, including `financial_ledger_security_tests.sql`, and confirm every migration applies in timestamp order.
3. Apply all migrations in timestamp order to a disposable PostgreSQL/Supabase database.
4. Verify buyer, seller and agent account provisioning and cross-account isolation.
5. Post balanced and deliberately unbalanced journals; only balanced journals should succeed.
6. Retry idempotent posting and reversal requests and confirm no duplicate journals are created.
7. Reverse a posted journal and verify the original plus reversal net to zero without editing ledger entries.
8. Verify transaction and ledger mutation is rejected.
9. Verify wallet balances exclude reversed journals.
10. Verify unauthenticated users and one account cannot read another account's wallet.
11. Verify no real-money or withdrawal operation is exposed.

## Production status

No production migration, data change, secret change, merge or deployment has been performed. The feature remains on the development branch pending validation.
