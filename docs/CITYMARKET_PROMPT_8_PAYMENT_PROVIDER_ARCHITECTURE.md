# CITYMarket Prompt 8 — External Payment Provider Architecture

**Status:** Development-only architecture plus Monime Test Mode adapter. No live payment adapter, provider credential, production database change, or real-money operation is enabled.

## 1. Research findings for Sierra Leone

Research reviewed on 30 December 2026. Provider availability, onboarding requirements, fees and legal status must be reconfirmed directly before any commercial commitment.

| Candidate | Publicly documented capability | Free testing / onboarding | Important unknowns / next verification |
|---|---|---|---|
| **Orange Money Sierra Leone** | Orange's official developer material lists Web Payment for Sierra Leone. It is merchant-facing and supports online/mobile-app collection. | Orange says merchants can test before commercial launch, but merchant status and KYA compliance are required. Costs are quoted by the local operator. | Obtain Sierra Leone-specific API documentation, sandbox access, callback/signature details, fees, settlement timing, refund API, marketplace split settlement and safeguarded-hold terms. No assumption of free merchant onboarding. |
| **Afrimoney (Africell)** | Africell officially documents Merchant Pay for goods/services and a merchant payment flow using a reference and customer PIN. | Public page describes free consumer wallet registration, not a free merchant API or developer sandbox. | Request merchant e-commerce/API documentation, sandbox availability, callback/verification method, fees, refunds, settlement timing and whether marketplace split/hold is supported. A customer USSD merchant flow is not by itself a web API. |
| **Monime** | Public API docs describe hosted checkout, payins, webhooks, financial accounts, transfers and payouts; local payment methods include Orange Money and Afrimoney. Monime states it is licensed by the Bank of Sierra Leone. | Test tokens use a separate test environment and simulate payment rails without touching live funds. Account / Space creation and any commercial fees still need confirmation. | Confirm exact Sierra Leone channel availability for CITYMarket, account/KYC requirements, pricing, payout eligibility, refund API behaviour, settlement timing and whether funds can be legally held and released on delivery/dispute events. A platform subledger is not provider escrow. |
| **TenkiPay** | Public merchant API documents hosted checkout, HMAC-signed requests, signed webhooks, status retrieval, idempotency and transfers. Its public site says checkout supports TenkiPay, Orange Money and QMoney. | Test app credentials and simulated success/failure are documented; sandbox keys do not move real funds. | Confirm business eligibility/KYC, commercial fees, direct Afrimoney acceptance (not currently established in reviewed docs), payout availability and marketplace safeguarding/escrow terms. Its platform-wallet pattern is explicitly described as an internal subledger architecture, not a guarantee of escrow. |
| **Smart Systems / SmartPay** | Public developer portal advertises collection, disbursement, transaction lookup and webhooks across Orange Money, AfriMoney, cards and bank transfer. | Portal says sandbox credentials are issued to approved integration requests; no public guarantee of zero-cost access. | Independently confirm licensing/authorisation, provider contract, pricing, sandbox access, settlement model, refund operations and escrow/split support before selection. |
| **Banks / SaPS** | Bank of Sierra Leone describes SaPS participation for licensed banks, mobile-money operators and licensed payment service providers. | SaPS developer sandbox is restricted to licensed institutions and requires technical certification. | CITYMarket should integrate through an eligible licensed partner, not assume it can join SaPS directly. Identify a participating institution and obtain its commercial/API terms. |

### Research conclusion

1. **Best first sandbox candidates to investigate:** Monime and TenkiPay because both publish test-environment API documentation. This is a research priority, not a provider selection or endorsement.
2. **Direct mobile money:** Orange Money has official merchant web-payment material for Sierra Leone, but KYA/merchant onboarding is required and costs must be requested. Afrimoney has a public merchant-payment flow, but the public material reviewed does not establish a free developer API or sandbox.
3. **No provider is yet approved for CITYMarket.** Public API availability does not prove that a provider will onboard this marketplace, permit multi-seller collection, or hold funds pending delivery.
4. **Escrow/safeguarding remains unproven.** A provider collecting funds into a business account plus a CITYMarket database ledger is not automatically escrow or legally safeguarded marketplace settlement.

## 1A. Sandbox access readiness check — 30 December 2026

A closer review of the providers' current official onboarding guides clarifies the first safe test route:

- **Monime test mode:** its official quickstart requires a verified Monimeer personal account and a Monime Space. Account creation accepts a Sierra Leone phone number or email and OTP verification; the profile asks for legal name, gender and date of birth. A Space needs basic business name/alias details. A test token is created in the dashboard with Test Mode enabled and begins `mon_test_`; the API documentation says the test environment simulates payment rails without real money or live networks. The docs do not establish that every commercial feature or account is free, so no fee-free entitlement is assumed. Do not create the account, submit identity information or accept terms on the user's behalf.
  - Account setup: https://docs.monime.io/docs/dashboard-guide/setting-up-your-account
  - Test checkout quickstart: https://docs.monime.io/docs/get-started/quickstart
  - Test/live environment: https://docs.monime.io/docs/developer-resources/api-basics/environment
- **TenkiPay sandbox:** official developer documentation says a business must create an app in its Business Portal → Developer Center, then issue sandbox keys. The keys are explicitly test-only and simulate success/failure without real money. This is a viable second candidate, but developer-app access is tied to a business workspace; the public docs do not establish CITYMarket eligibility or free commercial onboarding. Do not create a business account or submit documents without the user's approval.
  - Developer documentation: https://developers.tenkipay.com/developers/docs
  - Account signup: https://me.tenkipay.com/signup
- **Current recommendation:** if the user is willing to create a test-only account, start with Monime's Test Mode because the documented personal signup supports a Sierra Leone phone/email and the test checkout quickstart is explicit. This is only a sandbox-access recommendation; it is not a provider selection for live CITYMarket payments, an endorsement, or confirmation of escrow/split settlement.
- **No provider account has been created, no OTP has been requested, no identity/business information has been submitted, and no credentials have been generated or stored.**

## 2. Proposed provider-neutral architecture

All provider integration must be server-side. The browser submits only a local order identifier and chosen provider; the server reloads the order, verifies buyer ownership and order status, and calculates the payable amount from trusted order records.

Normalized flow:

1. Create a local payment attempt with a stable merchant reference and idempotency key.
2. Call the selected provider from a server-only adapter.
3. Store the provider reference, environment, expected amount/currency and returned checkout URL.
4. Redirect the buyer to a provider-hosted checkout page where available.
5. Receive webhook on an HTTPS server route.
6. Verify provider signature against the exact raw request body and enforce timestamp/replay protection according to that provider's published specification.
7. Persist a unique provider event ID before processing; duplicate deliveries must be acknowledged without repeating effects.
8. Retrieve authoritative payment status from the provider API where supported.
9. Match provider reference, merchant reference, order, exact amount, currency and environment.
10. Atomically mark the payment attempt successful once only. A browser return URL is never proof of payment.
11. Reconcile provider transactions against local attempts and ledger journals.
12. Request refunds using a separate idempotency key, linked to the original provider payment. Record asynchronous refund status and reconcile it.
13. Keep payment confirmation separate from settlement authorisation. Only the Prompt 4 delivery confirmation and Prompt 7 dispute/refund decision workflows may later authorise release.

### Normalized states

- Payment: created, pending, succeeded, failed, cancelled, expired, refunded, partially_refunded, unknown.
- Refund: requested, pending, succeeded, failed, unknown.
- Settlement: blocked, pending_authorisation, authorised, submitted, completed, failed, reversed.

Unknown or delayed statuses must remain pending/reviewable; never infer success from a redirect, screenshot, customer message, or unverified callback.

### Security requirements

- Never expose provider secret keys or webhook secrets in browser code, mobile bundles, logs or Git.
- Use environment-specific credentials and endpoints; test and live data must never mix.
- Use server-generated idempotency keys, unique provider references and webhook delivery IDs.
- Verify webhook signatures using provider-specific documented rules, raw bytes and timing-safe comparison.
- Reject stale timestamps, invalid signatures, unknown references, amount/currency mismatches and events from the wrong environment.
- Never accept an amount supplied by the browser as authoritative.
- Use least-privilege provider scopes and rotate secrets.
- Do not automatically retry a payout with a new reference after an uncertain result; retrieve/reconcile the original operation.
- Maintain append-only audit and reconciliation records.
- Provider keys are not stored in the database migration; use server-side environment secrets only when a provider is approved.

## 3. Settlement and safeguarding boundary

CITYMarket's intended sequence is provider-confirmed payment → payment pending delivery → verified delivery PIN or authorised dispute decision → provider-supported settlement instruction → confirmed beneficiary outcomes → reconciliation.

A provider must contractually support the actual custody/segregation, release conditions, dispute holds, refunds, split payouts and settlement timing. If not, CITYMarket must not advertise escrow or protected holding. The existing Prompt 5/6/7 financial ledger remains a simulated accounting subledger until an approved real-money model exists.

## 4. Regulatory considerations

The Bank of Sierra Leone's SaPS information says banks and mobile-money operators need relevant BSL licences to participate, while payment service providers need a payment-service-provider licence and PCI DSS compliance for the listed gateway/card services. SaPS technical integration access is restricted to licensed institutions and certification.

The National Payment Systems Act 2022 and applicable regulations govern payment services and electronic money. CITYMarket must not issue e-money, operate an unlicensed payment service, pool or safeguard customer funds itself, or imply it is a bank. Before live operations, obtain written confirmation from the provider and qualified Sierra Leone regulatory counsel / BSL on CITYMarket's role, licensing perimeter, consumer protection, AML/KYC, safeguarding and dispute obligations. The BSL regulatory sandbox is a possible future route to ask about; it is competitive and not guaranteed or assumed free.

## 5. Implementation in this phase

- Keep the provider-neutral TypeScript contract and deterministic no-network simulator for unit/local logic tests.
- Add a **Monime-specific test adapter** using the documented `POST /v1/checkout-sessions` and `GET /v1/checkout-sessions/{id}` endpoints, bearer test token, Space ID, API version pin and request idempotency key.
- The Monime adapter refuses to initialize unless `CITYMARKET_MONIME_TEST_ENABLED=true`, the token begins `mon_test_`, a valid `spc-` Space ID is supplied, and a webhook secret is configured. No live token is accepted by this adapter.
- Buyer checkout is exposed only on an order that the seller has accepted and that has not reached delivery. The server re-reads buyer ownership, status, currency and total from Supabase; it never trusts a browser-supplied amount.
- The checkout session uses one SLE line item in minor units. The browser is redirected only to a HTTPS Monime domain.
- A signed webhook is verified against the raw request bytes with timestamp tolerance and constant-time HMAC comparison. The Monime HMAC secret must be 32–100 characters, matching its dashboard requirement. Event IDs are persisted for deduplication; failed/unprocessed events can be retried.
- A webhook triggers authoritative retrieval of the checkout session. CITYMarket checks provider status, merchant reference, SLE amount and session ID before marking the provider attempt successful.
- Successful test payment status is displayed to the buyer, but this integration does not change the order status, post a ledger entry, release funds, or make payouts. It is a provider integration test, not a real settlement workflow.
- An additive unique partial index prevents concurrent unfinished Monime test attempts for the same buyer/order.
- All payment records remain restricted to `environment='test'`; no secrets are stored in database tables.
- Existing pay-on-delivery order creation remains unchanged. No production migration, merge or deployment is performed.

## 6. Environment configuration

The Monime test adapter requires these **server-only** variables:

- `CITYMARKET_MONIME_TEST_ENABLED=true`
- `CITYMARKET_MONIME_TEST_ACCESS_TOKEN=mon_test_...`
- `CITYMARKET_MONIME_TEST_SPACE_ID=spc-...`
- `CITYMARKET_MONIME_TEST_WEBHOOK_SECRET=[HMAC secret from the Monime Test webhook]`\n- `CITYMARKET_MONIME_TEST_RETURN_BASE_URL=http://localhost:3000` for local browser return, or the temporary HTTPS tunnel URL when the browser must return through that tunnel. In production code the return origin is fixed to `https://ctmarket.vercel.app`.

Never prefix these variables with `NEXT_PUBLIC_`. Do not use a token beginning `mon_` (live). The test button remains hidden unless all required variables are present. The webhook endpoint is `/api/payments/monime/webhook`; subscribe to `checkout_session.completed`, `checkout_session.cancelled` and `checkout_session.expired` in the Monime Test Space. For local testing, expose the local Next.js server with a temporary HTTPS tunnel (Monime's docs mention localtunnel/ngrok) and register the tunnel URL plus `/api/payments/monime/webhook`. Do not deploy the branch to production for this test. The production return origin remains the canonical CITYMarket URL and no production deployment is approved.

The earlier simulator setting `CITYMARKET_PAYMENT_MODE=disabled` (default) or `simulated` remains separate and does not enable Monime.

## 7. Prompt 8 test plan

- Payment mode defaults to disabled.
- Simulated mode returns only test-environment results.
- Live mode is rejected.
- Invalid, zero, negative, fractional-minor-unit and non-SLE amounts are rejected.
- Invalid merchant references and idempotency keys are rejected.
- Simulator never makes HTTP requests or changes financial ledger balances.
- Webhook event IDs are unique per provider and environment.
- Payment attempt amount/currency/order references are constrained.
- Duplicate webhook event storage is rejected/treated idempotently.
- Provider-confirmed payment must not itself release seller/agent funds.
- Refund references must remain linked to the original provider attempt.
- Failed, delayed and unknown provider statuses never become successful by assumption.

## 8. Work not performed

- No provider registration, KYC submission or contract acceptance.
- No fees paid and no paid account created.
- No live API credentials or real-money API calls.
- No production schema migration, data changes, merge or deployment.
- No live escrow, payout, withdrawal or payment capture is enabled.
- Actual Monime sandbox execution remains subject to the user creating/verifying a Monime account and Space, generating a Test Mode token, configuring the Test webhook and supplying the credentials through a secure secret channel. No assumption is made that commercial onboarding is free.

## Verification log — 30 December 2026

- Isolated PGlite runner applied all migrations in timestamp order, including `20261230150000_citymarket_prompt_8_payment_provider_architecture.sql`.
- SQL regression workflow passed **179 checks total**, including 10 Prompt 8 checks for RLS, role privileges, test-only environment constraint, verified-webhook requirement, event deduplication, payment idempotency, refund-to-original-payment linkage, and absence of provider secret columns.
- Latest GitHub Actions validation on PR head `ea3d8ad8fd0d235b2895c0efa08d58ef5acfeb5b` completed successfully: dependency audit, locked dependency installation, TypeScript, ESLint and production build all passed. The SQL security workflow also passed, and the ticket UI type/lint workflow passed.
- SQL execution was isolated in PGlite. No SQL was sent to the production Supabase project.
- The schema deliberately accepts only `environment = 'test'`; a live payment attempt cannot be recorded by this Prompt 8 schema.
- The simulator supports explicit success/failure/cancel test outcomes in memory only. It has no network client and does not post to the financial ledger.


## Monime integration engineering notes — 30 December 2026

Official API details used:
- API base: `https://api.monime.io`; Test/Live is selected by the token. Test tokens begin `mon_test_`.
- Required request headers: `Authorization: Bearer …`, `Monime-Space-Id: spc-…`; checkout creation also uses `Idempotency-Key`. API release pinned to `caph.2025-08-23`.
- Checkout: `POST /v1/checkout-sessions`, line item amount in SLE minor units, redirect URL returned by Monime.
- Verification: `GET /v1/checkout-sessions/{id}`; only a provider-retrieved completed session can be recorded as succeeded.
- Webhook: `monime-signature` contains timestamp `t` and base64 `v1`; HMAC-SHA256 signs `timestamp + "_" + rawBody`. The implementation requires a 32–100 character secret, rejects timestamps older than 5 minutes or more than 60 seconds in the future, and uses constant-time signature comparison.
- Event envelope uses `event.id`, `event.name`, `object.id`, and `object.type`; checkout events are `checkout_session.completed`, `checkout_session.cancelled`, and `checkout_session.expired`.

Official references:
- https://docs.monime.io/docs/developer-resources/api-basics/api-headers
- https://docs.monime.io/docs/developer-resources/api-basics/environment
- https://docs.monime.io/apis/versions/caph-2025-08-23/checkout-session/create-checkout-session
- https://docs.monime.io/apis/versions/caph-2025-08-23/checkout-session/get-checkout-session
- https://docs.monime.io/docs/developer-resources/guides/webhook/getting-started
- https://docs.monime.io/docs/developer-resources/guides/webhook/structure-and-events

The Monime adapter and routes are code-complete for test credentials, but remain unverified against Monime's live sandbox until test credentials and a configured webhook are available. Do not claim sandbox E2E success before that test is performed.


### Refund and settlement limitation

The current Monime adapter is pay-in/checkout only. It does not implement provider refunds, payouts, split settlement or escrow. Monime's public API reference lists payins, checkout sessions and payouts, but no refund resource in the reviewed reference; the Monime WooCommerce guide also describes refunds as manual dashboard actions for that integration. CITYMarket must not infer that this means no private/merchant refund API exists—obtain written confirmation from Monime before designing an automated refund adapter. Until then, no refund is initiated by this code, and no settlement or beneficiary transfer occurs.


### Local sandbox testing without a paid staging environment

A developer can run the feature branch locally and expose only the webhook endpoint through a temporary HTTPS tunnel. Monime requires a public HTTPS domain for webhook delivery; its official guide documents ngrok and localtunnel for local testing. The temporary tunnel URL is used only in the Monime Test Space and is not a Vercel preview or a production deployment. Keep the tunnel process running during the test and remove the webhook after testing.


## Monime test integration branch status — 30 December 2026

- Separate development branch: `feature/citymarket-monime-test-integration`.
- Current implementation includes the server-only Monime test adapter, buyer order-detail test checkout button, authenticated checkout-initiation endpoint, raw-body HMAC webhook verification, provider session retrieval, amount/reference validation, event deduplication/retry, buyer-visible verified test status and an additive partial unique index for one open test attempt per order.
- The feature requires a `mon_test_` token, a Test Space ID, a Test webhook HMAC secret, Supabase service-role storage access and explicit `CITYMARKET_MONIME_TEST_ENABLED=true`. The UI remains hidden if any required setting is absent.
- The code uses the canonical production return URL only in production; local development can use localhost or a temporary HTTPS localtunnel/ngrok URL. It does not require editing `.env.local`; developers can set process environment variables in the terminal session.
- No Monime credentials were supplied or configured. No API call has been made to Monime, no test checkout has been created, and no webhook delivery has been received.
- The checkout route now fails closed if current policy acceptance cannot be verified. Before saving or returning a hosted checkout URL, it validates the provider session ID/status, exact merchant reference, SLE amount and HTTPS Monime checkout hostname on the server. A signed webhook that arrives before its local payment attempt reference is saved is left retryable with HTTP 503 rather than being permanently marked ignored; the retrieved session ID is also checked against the webhook reference. Late cancellation/expiry events cannot downgrade an already verified successful payment.
- The branch has not been opened as a PR and has not been deployed. This avoids triggering a Vercel preview deployment without approval.
- GitHub Actions on the final validated branch head `d4f07180857bb26d8471792625eee6e1d1f62412` passed: Prompt 3 validation run `52712926383` (dependency audit, npm install, TypeScript, ESLint and production build) and isolated SQL run `52712926408` (182 checks total, including 13 Prompt 8 checks). The ticket UI type/lint workflow also passed on this branch. SQL tests ran in ephemeral PGlite; no SQL was sent to a Supabase production project.
- The existing Prompt 8 PR #27 remains open/draft/unmerged; this branch is a separate continuation and is not merged into Prompt 8 yet.
- No production migration, production secret change, production deployment, real payment, refund, payout or settlement has occurred.


### Follow-up hardening — 30 December 2026

- Checkout creation now validates the Monime response on the server before persisting or returning the redirect URL: pending status, matching merchant reference, exact SLE amount, HTTPS and a Monime-owned checkout hostname are all required.
- The webhook status update prevents late cancellation/expiry events from downgrading a payment already verified as succeeded.
- These latest commits have not yet been run through GitHub Actions. The last verified CI run predates these follow-up code changes; do not treat the latest branch head as CI-verified.
- The test Supabase project still has zero payment attempts, webhook events and refund requests. The 13 schema/security checks were re-run successfully after the integration changes.


### Webhook crash recovery hardening — 30 December 2026

- Added `processing_started_at` and an index for in-flight webhook claims in migration `20261230170000_citymarket_monime_webhook_claim_recovery.sql`.
- Webhook workers atomically claim new/failed events and can reclaim a claim left in `processing` for more than five minutes (including legacy null timestamps). Terminal processed/ignored events remain idempotent.
- A concurrent delivery that encounters a fresh in-progress claim now returns HTTP 503 so Monime can retry; it is not acknowledged and silently lost if the first worker crashes.
- The isolated Supabase test project received this additive migration. The updated security test script passed **16 checks**, including a real stale-claim recovery exercise. This test project is separate from production.
- Latest branch commit: `c72bb82e06fc1c70fceb64edcd6a49fb024af83c`. GitHub Actions validation and SQL workflows were queued after this latest route change; the preceding SQL run was in progress. Vercel's status check continues to report the account build-rate limit. Do not describe the latest branch head as fully CI-verified until those GitHub Actions runs complete.
- No Monime sandbox credentials or webhook endpoint are configured. No provider API checkout or live webhook E2E test has been performed.
- No production database, production secrets, production deployment, merge, or real-money transaction has been touched.


### Final CI and webhook cleanup — 30 December 2026

- GitHub Actions completed successfully for the integration validation runs: dependency audit, locked dependency installation, TypeScript, ESLint, production build and isolated PostgreSQL security regression workflow.
- The separate Supabase test project passed **16/16** Prompt 8 security/recovery checks after applying the webhook recovery migration. Payment attempts, webhook events and refund requests remain empty (zero test transactions).
- Final route cleanup ensures all terminal ignored/failed webhook paths clear `processing_started_at`. This last small route-only cleanup commit is newer than the completed CI run and has not yet received its own GitHub Actions result.
- Vercel status checks continue to show an account build-rate-limit failure. No Vercel preview URL is being used or shared, and no deployment was initiated.
- Still outstanding: Monime Test Space credentials, a configured public HTTPS test webhook, authenticated browser checkout, real Monime sandbox checkout/webhook E2E, and provider confirmation of refund capabilities and settlement arrangements.
- This is an integration-ready **test-mode implementation**, not a completed live payment integration. No real payments, refunds, payouts, escrow, or settlement are enabled.


### Hosted-checkout return handling

- Monime's current Next.js integration guide documents a POST to the configured success URL. CITYMarket now sends success and cancellation callbacks through `/api/payments/monime/return`, which supports both GET and POST and redirects the browser to the buyer's order page.
- The return handler is navigation-only. It does not mark an order paid, change an order's delivery state, or credit any ledger. The signed webhook and a server-side retrieval of the Monime checkout session remain the only path that records a verified test payment.
- Official Monime references reviewed:
  - https://docs.monime.io/docs/developer-resources/guides/checkout-session/create-checkout-session-nextjs
  - https://docs.monime.io/apis/versions/caph-2025-08-23/checkout-session/create-checkout-session
  - https://docs.monime.io/docs/developer-resources/guides/webhook/structure-and-events
