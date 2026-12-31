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

## Tests
The Prompt 9 SQL security test file checks permission catalog entries and client/anonymous execution grants for the founder-gated RPCs. The full disposable PGlite migration/security suite must pass before Prompt 9 can be considered complete. Authenticated browser verification of founder and staff access is also required.

## Outstanding verification
- Run full SQL security suite and TypeScript/lint/build.
- Verify founder can load the dashboard and suspend/reactivate a test agent with an audit entry.
- Verify staff, buyer, seller and anonymous accounts cannot access founder-only financial and agent control RPCs.
- Verify staff permissions remain unchanged and no staff member gains financial mutation authority.
- Verify dashboard displays safe empty states when optional records do not exist.
