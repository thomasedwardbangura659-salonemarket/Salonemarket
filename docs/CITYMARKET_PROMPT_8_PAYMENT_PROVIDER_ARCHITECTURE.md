# CITYMarket Prompt 8 — External Payment Provider Architecture

Status: development architecture only. No production credentials, merchant registration, live payment, payout, refund, migration, or deployment is enabled.

## Executive decision

Build a provider-neutral payment boundary and keep the current application in simulated/test mode. Monime is the strongest first sandbox candidate found in the public evidence reviewed on 31 December 2026: its documentation describes a fully isolated Test environment, hosted checkout sessions, payment retrieval, webhooks, idempotency keys, and payouts. Monime states that it is licensed by the Bank of Sierra Leone and that it supports local mobile-money methods including Orange Money and AfriMoney. Its published local transaction pricing is 1.5% plus applicable GST for live local transactions. A test token is prefixed `mon_test_`; a live token is prefixed `mon_`. Never place either token in source code or a `NEXT_PUBLIC_*` variable.

**Critical limitation:** the public material reviewed does not establish that Monime (or the other providers below) contractually offers a safeguarded escrow/trust arrangement or a merchant-controlled delayed marketplace split that guarantees CITYMarket can hold a buyer's purchase funds until the delivery PIN or dispute outcome. Payout APIs, a provider ledger, hosted checkout, and ordinary settlement do not by themselves prove that capability. Therefore no provider is approved for protected marketplace settlement yet. Obtain written confirmation of custody/safeguarding, release controls, refund rights, settlement timing, insolvency treatment, fees, chargebacks, and legal roles before enabling this model.

## Provider feasibility review

| Provider / route | Evidence found | Sandbox / integration position | Protected delayed settlement |
|---|---|---|---|
| **Monime** | Monime's site states it is licensed by BSL. Its API docs describe Orange Money, AfriMoney, bank and card channels, hosted checkout, payment lookup, payouts and webhooks. | Test mode and simulated rails are documented. Test access requires an account, a Space and a test token. Public pricing currently shows 1.5% local live transactions plus GST; no paid onboarding or live account has been requested. | **Not verified.** Payout support and internal financial accounts are not proof of escrow, segregated safeguarding, split settlement or release-on-delivery. Automated API refunds were also not verified; Monime's published WooCommerce/GiveWP instructions describe dashboard/manual refunds. Written confirmation required. |
| **Orange Money Sierra Leone** | Orange's official developer pages state Web Payment is available in Sierra Leone, but access is for registered/KYA-compliant merchants and local operator terms apply. | API access follows merchant subscription/approval. Orange says APIs can be tested by merchants/integrators after subscription. Fees must be confirmed locally; no assumption of free merchant access. | **Not verified.** Merchant collection capability does not establish delayed release or multi-beneficiary settlement. |
| **AfriMoney** | BSL lists AfriMoney among Sierra Leone's mobile-money operators and SaPS describes wallet interoperability. Monime describes AfriMoney as one of its supported payment channels. | No official public direct AfriMoney merchant API/sandbox specification was confirmed in this review. Prefer a regulated aggregator route only after written confirmation of routing and merchant eligibility. | **Not verified.** |
| **Sierra Leone banks / UBA** | UBA Sierra Leone publicly advertises Web Acquiring for e-commerce, reporting and integration support. BSL lists licensed banks and describes SaPS services. | Bank merchant onboarding and integration terms need direct confirmation. No free public sandbox or developer credentials were verified. | **Not verified.** Request contractual settlement, reserve, refund and split-payout terms. |
| **Other aggregators (e.g. Smart Systems / TeraPay)** | Public websites describe collections, disbursements and APIs. Public marketing alone does not establish current BSL licence/participant status or contractual settlement terms. | Treat as discovery leads only. Verify legal entity, BSL licence/authorisation, partner arrangements, sandbox availability, pricing and technical documentation before selecting. | **Not verified.** |

No direct provider has been connected or contacted, and no merchant account has been created.

## Regulatory and operating considerations (not legal advice)

- BSL's National Payment Systems Act 2022 and associated directives govern the national payment ecosystem. BSL's SaPS materials distinguish licensed banks, mobile-money operators and payment service providers, and describe licensing/eligibility and technical onboarding requirements for participation.
- CITYMarket must not issue e-money, accept deposits, operate a stored-value wallet, custody customer money, or represent its database ledger as a real-money wallet without obtaining a written legal/regulatory assessment and the required approvals/partner structure.
- Use a licensed provider as merchant-of-record/payment collector where appropriate, and obtain written agreement covering who legally receives and safeguards the funds, who owns the settlement account, who can initiate payouts/refunds, and what happens on disputes, provider insolvency, reversal or chargeback.
- Confirm the current Sierra Leone legal framework, licensing perimeter, consumer-protection, AML/CFT/KYC/KYB, data-protection, tax, receipts, complaints and record-retention duties with BSL and qualified Sierra Leone counsel before launch. This document is an engineering readiness note, not a legal opinion.
- SaPS pre-production access is described by BSL as restricted to eligible licensed institutions and subject to technical certification. It is not a public merchant sandbox that CITYMarket can assume it may use directly.

## Target architecture

1. **Checkout / order layer** — existing order remains authoritative for buyer, seller, currency and amount. The server calculates amount from the persisted order; never trust a browser-submitted amount.
2. **Payment orchestration** — provider-neutral interface: create payment, verify payment by retrieving it from the provider, request refund, inspect settlement capability and reconcile. Provider adapters are server-only.
3. **Payment intent** — immutable internal reference, order/buyer association, SLE amount in integer minor units, provider, test environment, idempotency key, provider reference, state and timestamps.
4. **Webhook ingress** — HTTPS only; verify provider signature against the raw request bytes before parsing; reject invalid signatures; deduplicate by provider + external event ID; store only a payload digest and minimum event metadata; acknowledge only after durable receipt; process asynchronously/idempotently.
5. **Independent verification** — a webhook is a notification, not sole proof of payment. Retrieve the provider resource server-to-server and verify amount, currency, merchant/Space, provider reference, status and order mapping before marking paid.
6. **Reconciliation** — compare provider-side transactions and settlement reports with internal payment intents and ledger references. Flag missing, duplicate, amount/currency mismatches and unexplained reversals for manual review.
7. **Refund workflow** — request provider refund against the original provider payment reference; record pending/succeeded/failed; verify provider result; reconcile it against the original payment. Never create a real refund merely by posting a CITYMarket ledger entry.
8. **Settlement gate** — payment success only moves an order to payment-confirmed/pending-delivery. It must not release seller/agent allocations. Release remains blocked until delivery PIN confirmation or an authorised Prompt 7 dispute decision, and only if a provider contract actually supports controlled delayed settlement. Otherwise the order must use a clearly disclosed alternative payment model or remain unavailable for online prepayment.

## State model

- Intent: `created -> pending -> requires_action -> processing -> succeeded | failed | cancelled | expired`.
- Refund: `not_requested -> requested -> pending -> succeeded | failed`.
- Settlement: `not_eligible -> eligible_after_delivery_or_decision -> requested -> processing -> settled | failed | manual_review`.
- A duplicate webhook is acknowledged but does not apply a second transition or ledger posting.
- Out-of-order events cannot downgrade a terminal successful payment to failed. Contradictory provider state requires a fresh provider retrieval and manual review.
- A payment is never inferred from the browser success redirect.

## Security and reliability requirements

- Store credentials only in server-side secret storage/environment variables. Never log tokens, webhook secrets, full phone numbers, card data or raw sensitive payloads.
- Keep test and live credentials, webhook secrets, endpoints and data strictly separated. The present implementation supports test/simulated records only.
- Use high-entropy internal references and a unique idempotency key for each logical payment/refund/payout operation.
- Verify webhook HMAC/signature using constant-time comparison over the exact raw body as the provider specifies.
- Apply rate limits, body-size limits, HTTPS, strict provider allowlists, schema validation, timestamp/replay checks where supported, and event deduplication.
- Never trust client-provided provider, amount, currency, status, payout destination or beneficiary allocation.
- Use a server-side provider status lookup to resolve webhook ambiguity; retries use the same idempotency key.
- Keep the existing Prompt 5 double-entry ledger simulated. Provider payment records and ledger journals must be separately traceable; no provider callback can directly modify arbitrary balances.
- Settlement and refunds must be idempotent and transactionally guarded. A dispute blocks automated release. Delivery PIN confirmation alone is not a substitute for post-delivery consumer protection.

## Current implementation boundary

This phase adds provider-neutral domain contracts, test-only simulation helpers, a Monime HMAC-SHA256 raw-body webhook signature verifier, a private additive schema for test payment intents and webhook receipts, and tests. It does **not** add a live provider adapter, public checkout route, live webhook endpoint, payout execution, credential handling, or production enablement. Those require provider documentation, legal/commercial confirmation and a separately authorised later change.

## Source register (reviewed 31 December 2026)

- Monime online payments and licensed status: https://monime.io/products/online-payments/
- Monime Test/Live environments: https://docs.monime.io/docs/developer-resources/api-basics/environment
- Monime checkout quickstart (Test mode): https://docs.monime.io/docs/get-started/quickstart
- Monime webhook signature and deduplication guidance: https://docs.monime.io/docs/developer-resources/guides/webhook/getting-started
- Monime signature header reference: https://docs.monime.io/docs/developer-resources/api-basics/api-headers
- Monime idempotency: https://docs.monime.io/docs/developer-resources/api-basics/idempotency
- Monime payout object: https://docs.monime.io/apis/versions/caph-2025-08-23/payout/object
- Monime WooCommerce refund instructions (manual dashboard refund): https://docs.monime.io/docs/developer-resources/integrations/wordpress/woocommerce/usage-and-order-management
- Monime public pricing: https://monime.io/pricing/
- Orange Money Web Payment FAQ: https://developer.orange.com/apis/om-webpay/faq
- Orange Money merchant access overview: https://developer.orange.com/apis/om-webpay/
- Orange Sierra Leone developer page: https://www.orange.sl/en/orange-developer.html
- BSL SaPS participants and eligibility: https://bsl.gov.sl/saps-participants/
- BSL SaPS developer access and certification: https://bsl.gov.sl/saps-developers/
- BSL national payment switch and interoperability: https://bsl.gov.sl/national-switch/
- BSL legislation register: https://bsl.gov.sl/Legislation.html
- UBA Sierra Leone Web Acquiring: https://www.ubasierraleone.com/personal-banking/digital-banking/web-acquiring/

## Outstanding pre-live checklist

- Obtain written provider confirmation of marketplace/platform eligibility and settlement safeguarding.
- Confirm whether the provider can hold funds under an appropriate arrangement and release multiple beneficiary shares only after a CITYMarket-authorised event.
- Confirm fees, GST treatment, minimums, limits, reversals, disputes, refunds, settlement cycles and payout costs.
- Confirm BSL regulatory perimeter and CITYMarket's legal role with qualified counsel.
- Obtain approved merchant account and sandbox access (test-only first).
- Complete security review, provider certification and end-to-end reconciliation tests.
- Obtain explicit founder approval before any live credential is added or live payment capability is enabled.
