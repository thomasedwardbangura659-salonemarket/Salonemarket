# CITYMarket Prompt 4 — Buyer delivery-confirmation PIN

## Implemented on the feature branch

- Adds a private PIN record per order, storing a keyed HMAC-SHA256 hash and AES-256-GCM encrypted PIN ciphertext.
- Generates a cryptographically random six-digit PIN after the assigned delivery agent marks the order as arrived.
- Uses a dedicated server-only `CITYMARKET_DELIVERY_PIN_KEY` (32-byte base64 key) for PIN encryption and keyed hashing, separate from the NIN encryption key.
- Buyer-only GET API checks order ownership and returns the PIN with private no-store caching.
- Buyer order page displays the PIN; the buyer should receive and inspect the order before sharing it with the agent.
- Delivery-agent dashboard includes an Enter buyer delivery PIN section for orders awaiting buyer confirmation.
- Delivery-agent POST verification requires the authenticated delivery-agent session and passes the exact agent ID and order ID to a service-role-only database RPC.
- Database RPC locks the assigned order, active agent and PIN record; independently rechecks current agent status and assignment; checks order status, expiry, attempt count and one-time use; then records confirmation and an order event.
- Public, anon and authenticated execution of privileged PIN issue/agent-verification RPCs is revoked. The buyer-only verification RPC is also disabled; the buyer retrieves the PIN and the assigned agent submits it.
- Repeated PIN issuance cannot reset a failed-attempt lockout.

## Security and lifecycle rules

- PIN is not generated until the assigned agent marks the order as arrived.
- PIN expires after 24 hours.
- Five failed attempts disable further confirmation for that PIN.
- Only the authenticated buyer who owns the order can retrieve the PIN.
- Only the assigned, active delivery agent can submit the PIN for verification.
- Sellers and other agents cannot verify an order outside the authenticated agent's exact assignment.
- Correct PIN can confirm only once; cancelled, disputed, expired, wrong-status and already-confirmed orders are rejected.
- The PIN is not itself a payment, payout, wallet or settlement trigger.
- No SMS/WhatsApp delivery is implemented; the buyer sees the PIN on their authenticated order page.
- Requires `CITYMARKET_DELIVERY_PIN_KEY` configured in the server environment. Do not reuse the NIN key.

## Validation completed

- Latest branch head at this validation: `a1b38c0da4a100d73f614038790e071289d8c3c8` (adds the new disposable local PostgREST integration harness; CI is pending).
- GitHub Actions workflow #52929230013 (**CITYMarket Prompt 4 delivery PIN checks**) completed successfully on this latest head: locked dependency installation, TypeScript, ESLint, Next.js production build, and isolated PostgreSQL delivery PIN plus financial-ledger security regression suites all passed.
- GitHub Actions workflow #52928769923 (**CITYMarket Prompt 4 bytea regression**) completed successfully. Dependency installation and the isolated delivery PIN plus financial-ledger SQL regression suites passed.
- The synthetic SQL lifecycle suite covers wrong-agent denial, wrong-PIN attempt counting, successful one-time confirmation, replay rejection, five-attempt lockout, expiry, cancellation, dispute blocking, suspended-agent denial, prevention of lockout reset, and PostgreSQL bytea text-format round-trip.
- Latest-head application validation workflow #52929489392 completed successfully: locked dependency installation, TypeScript, ESLint, Next.js production build and isolated PostgreSQL delivery/ledger security tests all passed.
- Latest-head SQL security workflow #52929489477 completed successfully.
- Latest-head push validation workflow #52929483393 completed successfully, including TypeScript, ESLint, Next.js production build and isolated PostgreSQL delivery/ledger security tests.
- The Prompt 4 migration has been applied only to the separate disposable Supabase test project `citymarket-payment-test` (`ixnvcxnzykbjtvyhqexf`), not production.
- A Vercel Preview deployment was reported READY by the Vercel GitHub integration. This is a preview, not the official CITYMarket website, and it has not been authenticated-browser-tested.

## New integration harness added — CI result pending

- Added `supabase/config.toml` for a disposable local Supabase stack in GitHub Actions; it does not connect to or modify the production project.
- Added `scripts/citymarket-prompt4-postgrest.integration.mjs` to create synthetic seller, buyer and delivery-agent identities, exercise actual HTTP PostgREST bytea RPC input/output, decrypt the returned AES-GCM ciphertext, and check buyer ownership and agent assignment through the running Next.js API routes.
- The harness also checks one-time PIN replay rejection, authenticated buyer RLS isolation, and fail-closed responses when the PIN encryption key is missing or invalid.
- Added `.github/workflows/citymarket-prompt4-postgrest-integration.yml` to run the harness against a fresh local Supabase stack plus three isolated Next.js instances on GitHub-hosted CI. Test keys and identities are ephemeral and are not stored in Git or Vercel.
- The first attempt failed before tests because the latest Supabase CLI rejected the obsolete `[inbucket]` config section. The config was corrected to `[local_smtp]`. The latest run is starting the disposable Supabase stack; no integration pass is claimed yet.

## Outstanding verification — Prompt 4 is not yet complete

1. Actual HTTP/PostgREST RPC bytea serialization and encrypted PIN retrieval/decryption have not been verified end to end.
2. Authenticated HTTP tests for buyer A versus buyer B ownership and agent A versus agent B assignment have not been run.
3. Authenticated browser E2E and Android/mobile plus desktop interaction have not been run.
4. Request-source/IP rate limiting is not implemented; the five-attempt per-order lockout does not replace network-level throttling.
5. Missing/invalid key fail-closed behavior and runtime operation with the Preview encryption key still need integration tests.
6. A fresh TypeScript, ESLint and production build validation on the latest head should be recorded.
7. Full order lifecycle and checkout/inventory regression should be verified against the Prompt 2/3 foundation.

## Safeguards

- No production migration has been applied.
- No production environment variable or secret has been changed.
- No production data or customer identity was used.
- No real payment, wallet settlement, payout or withdrawal is enabled.
- Keep PR #29 draft and unmerged. Do not deploy to production or apply production migrations without explicit approval.
