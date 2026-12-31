# CITYMarket Prompt 4 — Buyer delivery-confirmation PIN

## Implemented on the feature branch

- Adds a private PIN record per order, storing a keyed HMAC-SHA256 hash and AES-256-GCM encrypted PIN ciphertext.
- Generates a cryptographically random six-digit PIN after the assigned delivery agent marks the order as arrived.
- Uses a dedicated `CITYMARKET_DELIVERY_PIN_KEY` (32-byte base64 key) for both PIN encryption and keyed hashing, separate from the NIN encryption key.
- Buyer-only GET API checks order ownership and returns the PIN with private no-store caching.
- Buyer order page displays the PIN only; the buyer must first receive and inspect the order, then provide the PIN to the agent.
- Delivery-agent dashboard now includes an **Enter buyer delivery PIN** section for orders awaiting buyer confirmation.
- Delivery-agent POST verification requires the authenticated delivery-agent session and passes the exact agent ID and order ID to a service-role-only database RPC.
- Database RPC locks the assigned order and PIN record, checks assignment, order status, expiry, attempt count and one-time use, then records confirmation and an order event.
- The buyer-only verification RPC has had public, anon and authenticated execution revoked. The delivery agent cannot retrieve the PIN through the agent assignment API.

## Security and lifecycle rules

- PIN is not generated until the agent marks the order as arrived.
- PIN expires after 24 hours.
- Five failed attempts disable further confirmation for that PIN.
- Only the authenticated buyer who owns the order can retrieve the PIN.
- Only the assigned, active delivery agent can submit the PIN for verification.
- Sellers and other agents cannot verify an order outside the authenticated agent's exact assignment.
- Correct PIN can confirm only once; cancelled, disputed, expired, wrong-status and already-confirmed orders are rejected.
- The PIN is not a payment, payout, wallet or settlement trigger.
- No SMS/WhatsApp notification delivery is implemented. Buyer sees the PIN on their authenticated order page.
- Requires `CITYMARKET_DELIVERY_PIN_KEY` configured in the server environment. Do not reuse the NIN key.

## Required verification before merge or deployment

1. Run TypeScript, ESLint and production build on the latest branch commit.
2. Apply Prompt 2, Prompt 3 and Prompt 4 migrations in order to a disposable PostgreSQL/Supabase test database.
3. Verify bytea RPC encoding/decoding through PostgREST.
4. Verify buyer A cannot retrieve buyer B's PIN.
5. Verify an unassigned agent, suspended agent, seller and buyer cannot submit the PIN as an agent.
6. Verify wrong PIN increments attempts; fifth failure locks confirmation.
7. Verify correct PIN confirms exactly once and appends one order event.
8. Verify expired PIN, cancelled order, wrong status and repeated confirmation are rejected.
9. Verify missing/invalid PIN key fails closed without exposing PIN or ciphertext.
10. Test order lifecycle and checkout/inventory regression behavior.

## Deployment status

Prompt 4 code and migration are on the feature branch only. The migrations have not been applied to any database. No production secrets, database, merge or deployment have been changed. Prompt 4 is not complete until CI and disposable-database integration tests pass.
