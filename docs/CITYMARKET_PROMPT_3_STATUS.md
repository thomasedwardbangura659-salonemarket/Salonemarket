# CITYMarket Prompt 3 — Order management and delivery assignment

## Implemented on the current branch

- Extends the existing buyer-created `orders` and `order_events` tables; does not create a parallel checkout/order system.
- Adds seller actions to accept, reject (with reason and stock restoration), begin preparation, mark an order ready for agent assignment, and assign an active delivery agent registered by that seller.
- Adds a service-role-only delivery-agent progress RPC. The API validates the private delivery-agent session and the RPC rechecks the active agent and exact order assignment.
- Adds delivery-agent session hardening: status changes revoke existing sessions, and session creation locks/rechecks the active agent.
- Seller assignment is checked in PostgreSQL against both the order's seller and the active agent's `seller_user_id`. The agent row is locked during assignment, an agent can hold only one active delivery at a time, and reassignment of the same order is permitted before collection.
- Agents cannot list or update orders belonging to another agent.
- Adds a durable `order_notifications` table and an `order_events` trigger. Recipient-specific in-app notifications are generated for buyers, sellers and assigned agents.
- Adds a server-only, recipient-scoped notification API. Buyer/seller access is scoped to the authenticated Supabase user; agent access is scoped to the independently authenticated agent session.
- Adds notification panels to buyer orders, seller account and delivery-agent dashboard pages. They refresh automatically and support marking notifications as read.

## Automated validation completed

Latest branch head checked: `1a2154a43514701f88c5fa44cbe39820cd27d0fe`.

- Push application workflow `52921425877`: dependency installation, TypeScript, ESLint and Next.js production build passed.
- Pull-request application workflow `52921430023`: dependency installation, TypeScript, ESLint and Next.js production build passed.
- Pull-request SQL security workflow `52921429729`: isolated PostgreSQL security tests passed.
- Hosted disposable test project `citymarket-payment-test`: Prompt 3 migration and notification migration applied; the combined SQL regression script returned **20 passed checks**. An additional transaction-scoped hosted SQL probe passed **4 further assertions**: seller B cannot accept seller A's order, seller B cannot assign seller A's agent, rejection without a reason is denied, and duplicate acceptance is denied. The probe rolled back all fixture writes.
- Notification privilege inspection confirmed RLS enabled; `anon` and `authenticated` cannot SELECT the notification table; service role can read; the notification trigger is installed; app roles cannot execute the trigger function.

These checks are automated CI and isolated SQL/integration checks. They are not authenticated browser end-to-end tests.

## Scope and safeguards

- Existing buyer checkout, order items, totals, stock locking and idempotency remain in place.
- Reaching `delivered_awaiting_confirmation` does not mark the order as buyer-confirmed and does not release or settle money. Prompt 4 owns buyer PIN confirmation.
- No real payment, wallet, payout, delivery fee or financial settlement is implemented in this phase.
- Notifications are in-app only. SMS, WhatsApp, email and external push delivery are not included.
- No production database writes, environment-variable changes, merges or deployments were performed for Prompt 3.

## Remaining verification gaps

1. Authenticated browser E2E has not been run. Current connected tools do not provide a browser automation session to complete the buyer, seller and agent UI workflows.
2. Android/mobile and desktop browser interaction remains unverified.
3. Full lifecycle runtime E2E coverage remains outstanding for cancellation, every allowed/denied role transition beyond the four additional SQL probes, suspension/reactivation, session revocation and notification visibility/read-state behaviour.
4. The disposable hosted test project SQL checks cover core lifecycle, assignment, busy-agent rejection/reassignment and notification privacy/generation, but do not replace the authenticated UI tests above.

## Release status

Prompt 3 has passed its current automated application and SQL checks, but it is **not fully verified for release** until the authenticated browser and remaining lifecycle tests are completed. Keep PR #20 draft and unmerged. Do not apply migrations to production, change production secrets, deploy, or enable real-money operations as part of this validation.
