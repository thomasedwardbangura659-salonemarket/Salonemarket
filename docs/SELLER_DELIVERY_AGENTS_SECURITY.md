# CITYMarket seller delivery agents — security and implementation contract

Status: Prompt 2 in progress. The schema migration is additive and exists only on
`feature/seller-delivery-agents-prompt-2`. It has not been applied to Supabase.

## Identity and ownership

- A delivery agent is not a marketplace buyer/seller auth user and is not a
  CITYMarket Transport passenger driver.
- Each agent belongs to exactly one seller account through
  `seller_delivery_agents.seller_user_id`.
- Seller routes must obtain the seller identity from the verified Supabase session,
  never from a submitted seller ID. Every read/update/deactivation query must include
  both agent ID and the authenticated seller ID.
- Agent login uses a normalized WhatsApp number plus a password. The number is a
  login identifier, not proof of identity. Activation is through a random,
  single-use code handed privately to the agent by the seller.
- Activation codes must be generated with a cryptographically secure random source,
  stored only as a one-way hash, expire quickly, be single-use, and have strict
  attempt limits. Do not send or log them through application logs.
- Passwords must be hashed with a modern password KDF (Argon2id preferred; scrypt
  acceptable where Argon2id is unavailable). Never store or log plaintext passwords.
- Agent sessions must use high-entropy random bearer tokens; store only SHA-256
  token hashes, use HttpOnly, Secure, SameSite cookies, rotate/revoke sessions, and
  check agent status on every authenticated request. Suspended/deactivated agents
  must be denied immediately.

## Personal information and NIN

- Full name, WhatsApp number, residential address and date of birth are required.
- The server must validate that the agent is an adult and normalize phone numbers
  before persistence.
- NIN must be encrypted in the application server before insertion using
  authenticated encryption (AES-256-GCM) and a dedicated server-only key. The
  key must not be committed to Git, sent to the browser, or stored in the same
  database row as the ciphertext.
- The migration stores NIN only in a separate private table as ciphertext bytes.
  No seller/agent client role has direct table privileges. Do not expose NIN in
  seller or agent dashboards, API responses, logs, analytics or exports.
- Before NIN persistence is enabled, configure and verify a dedicated encryption
  secret in the server environment and document a key-rotation/version procedure.
  If the secret is absent, registration must fail safely rather than save plaintext.

## Required server-side endpoints and controls

1. Seller creates an agent: require an authenticated, policy-compliant seller;
   validate all fields; generate activation code; hash it; encrypt NIN; insert the
   profile, private data and credential rows transactionally; return the activation
   code once only to the seller for private sharing.
2. Seller lists/updates/deactivates agents: always scope by authenticated seller ID.
   Seller must not retrieve NIN or credential/session records.
3. Agent activation: rate-limit by phone and request source; verify unexpired code
   hash in constant time; consume the code atomically; set password hash; create
   session. No account enumeration through different error messages.
4. Agent login/logout: rate-limit attempts; check suspension/deactivation and lock
   status; set/revoke secure cookies and hashed sessions.
5. Agent dashboard: resolve the session server-side and return only that agent's
   profile and delivery records. Do not trust agent IDs submitted by the browser.

## Required verification before release

- Cross-seller isolation tests for list, view, edit, suspend, reactivate and deactivate.
- Agent A cannot read Agent B's profile, assignments, history or session.
- Suspended and deactivated agents cannot log in or use existing sessions.
- Activation codes expire, cannot be reused, and are throttled after failed attempts.
- Passwords, activation codes, NIN and raw session tokens never appear in database
  plaintext, logs, browser payloads or error messages.
- Missing NIN encryption key fails closed.
- Existing marketplace auth, seller dashboard, checkout, orders and Transport driver
  flows remain unchanged.
- Run lint, TypeScript/build checks and migration tests in a disposable local database
  before proposing a merge. Do not apply this migration to production as part of
  Prompt 2 implementation.

## Current limitation

The migration creates the isolated data foundation only. It does not yet implement
the seller UI, agent activation/login routes, session handling, delivery assignment
tables, or tests. These must be completed and verified before Prompt 2 can be marked
complete. No production database or live deployment changes are authorized.
