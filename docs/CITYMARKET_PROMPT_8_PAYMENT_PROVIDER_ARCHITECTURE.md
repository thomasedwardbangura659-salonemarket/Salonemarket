# CITYMarket Prompt 8 — External Payment Provider Architecture

**Status:** Development-only architecture and simulator scaffold. No live payment adapter, provider credential, production database change, or real-money operation is enabled.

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

- Add a provider-neutral TypeScript contract and normalized statuses.
- Add a deterministic simulator only; it makes no network calls and moves no real funds.
- Payment mode defaults to disabled. The only supported enabled mode is simulated.
- Explicit live mode is rejected; no real provider adapters are registered.
- Add an additive, service-role-only database schema for test-environment payment attempts and verified webhook-event deduplication. No provider secrets are stored.
- Existing checkout remains unchanged and no payment button is enabled.
- Do not apply the migration to production.

## 6. Environment configuration

Optional local-only setting:

`CITYMARKET_PAYMENT_MODE=disabled` (default) or `simulated`.

No provider keys are required. Do not add live/test provider credentials to `.env.local` or Vercel. Provider-specific variables must be defined only after a provider is selected and sandbox access is explicitly authorised.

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
- Actual provider sandbox execution remains subject to creating a free test account and receiving approved test credentials.

## Verification log — 30 December 2026

- Isolated PGlite runner applied all migrations in timestamp order, including `20261230150000_citymarket_prompt_8_payment_provider_architecture.sql`.
- SQL regression workflow passed **179 checks total**, including 10 Prompt 8 checks for RLS, role privileges, test-only environment constraint, verified-webhook requirement, event deduplication, payment idempotency, refund-to-original-payment linkage, and absence of provider secret columns.
- Latest GitHub Actions validation on PR head `ea3d8ad8fd0d235b2895c0efa08d58ef5acfeb5b` completed successfully: dependency audit, locked dependency installation, TypeScript, ESLint and production build all passed. The SQL security workflow also passed, and the ticket UI type/lint workflow passed.
- SQL execution was isolated in PGlite. No SQL was sent to the production Supabase project.
- The schema deliberately accepts only `environment = 'test'`; a live payment attempt cannot be recorded by this Prompt 8 schema.
- The simulator supports explicit success/failure/cancel test outcomes in memory only. It has no network client and does not post to the financial ledger.
