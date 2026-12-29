# CITYMarket Prompt 4 — Buyer delivery-confirmation PIN

## Implemented on the feature branch

- Adds a private PIN record per order, storing a SHA-256 hash and AES-256-GCM encrypted PIN ciphertext.
- Generates a cryptographically random six-digit PIN after the assigned delivery agent marks the order as arrived.
- Uses a dedicated `CITYMARKET_DELIVERY_PIN_KEY` (32-byte base64 key) for PIN encryption, separate from the NIN encryption key.
- Buyer-only API checks ownership through the authenticated order query and returns the PIN with private no-store caching.
- Buyer can enter the PIN on their own order detail page to confirm receipt.
- Server-side verification locks the buyer-owned order and PIN row, checks expiry, limits wrong attempts to five, prevents reuse, records verification time, updates order status to `delivery_confirmed`, and appends an order event.
- Delivery agent never receives the PIN in their assignment API response or dashboard.

## Security and lifecycle rules

- PIN is not generated until the agent marks the order as arrived.
- PIN expires after 24 hours.
- Five failed attempts disable further confirmation for that PIN.
- Only the authenticated buyer who owns the order can retrieve or verify it.
- Only the service role can issue a PIN; only the authenticated buyer can invoke verification.
- The PIN is not a payment, payout, or wallet settlement trigger.
- No notifications/SMS/WhatsApp delivery are implemented. Buyer sees the PIN on their authenticated order page.
- Requires `CITYMARKET_DELIVERY_PIN_KEY` configured in the server environment. Do not reuse the NIN key.

## Required verification before merge or deployment

1. Resolve Prompt 3 TypeScript error and rerun TypeScript, ESLint and production build on the latest branch.
2. Apply Prompt 2, Prompt 3 and Prompt 4 migrations in order to a disposable PostgreSQL/Supabase test database.
3. Verify bytea RPC encoding/decoding through PostgREST.
4. Verify buyer A cannot retrieve or confirm buyer B's PIN.
5. Verify delivery agent cannot retrieve PIN or confirm delivery.
6. Verify wrong PIN increments attempts; fifth failure locks confirmation.
7. Verify correct PIN confirms exactly once and appends one order event.
8. Verify expired PIN, cancelled order, wrong status and repeated confirmation are rejected.
9. Verify PIN encryption key missing/invalid fails closed without exposing PIN or ciphertext.
10. Test order lifecycle and regression checkout/inventory behavior.

## Deployment status

Prompt 4 code and migration are on the feature branch only. The migration has not been applied to any database. No production secrets, database, merge, or deployment have been changed. Prompt 4 is not complete until disposable-database integration tests and CI pass.
