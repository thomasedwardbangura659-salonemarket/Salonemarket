# CITYMarket Prompt 3 — Order management and delivery assignment

## Scope added on this branch

- Extends the existing buyer-created `orders` and `order_events` tables; does not create a parallel checkout/order system.
- Adds a nullable `delivery_agent_id` and order lifecycle timestamps.
- Adds seller RPCs to accept, reject (with reason and stock restoration), begin preparation, mark an order ready for agent assignment, and assign an active delivery agent registered by that seller.
- Adds a service-role-only delivery-agent progress RPC. The API first validates the delivery agent's private session; the RPC rechecks the active agent and exact order assignment.
- Adds delivery-agent session hardening: status changes revoke existing sessions, and session creation locks/rechecks the active agent.
- Displays the assigned agent to the seller and permits reassignment before collection if the original agent becomes unavailable.
- Adds seller fulfilment controls to the existing seller order detail page.
- Adds a private assignment API and progress controls to the delivery-agent dashboard.
- Extends order status labels for buyer and seller order views.

## Important safeguards

- Existing buyer checkout, order items, totals, stock locking, and idempotency remain in place.
- Seller assignment is checked in PostgreSQL against both the order's seller and the active agent's `seller_user_id`. The agent row is locked during assignment, an agent can hold only one active delivery at a time, and reassignment of the same order is permitted before collection.
- Agents cannot list or update orders belonging to another agent.
- A delivery agent can only advance an assigned order through the permitted collection and delivery stages.
- Reaching `delivered_awaiting_confirmation` does not mark the order as buyer-confirmed and does not release or settle money. Prompt 4 owns the buyer PIN confirmation.
- No real payment, wallet, payout, delivery fee, or financial settlement is implemented in this phase.
- Adds durable in-app order notifications generated from order events. Buyer and seller account pages and the delivery-agent dashboard display notifications, refresh automatically, and support marking notifications as read. No paid SMS, WhatsApp or email provider is required; external push delivery is not included.

## Required verification before merge or deployment

1. Prompt 2 and Prompt 3 migrations were applied to the isolated `citymarket-payment-test` Supabase project; production was not touched.
2. Verify the SQL migration parses and all functions compile against the actual Prompt 2 schema.
3. Run checkout regression tests: order placement, idempotency, inventory decrement, buyer cancellation and restocking.
4. Test seller A cannot view/manage seller B's orders or assign seller B's agents.
5. Test pending -> confirmed/rejected -> preparing -> awaiting agent assignment, assignment to an available own agent, prevention of double-booking, reassignment before collection, and rejection of suspended/foreign agents.
6. Test session revocation on suspension/deactivation and that reactivation does not revive old sessions.
7. Test agent session access, assignment isolation, and each permitted/denied delivery status transition.
8. Test buyer/seller order pages with all new status values.
9. Verify notification creation for buyer, seller and assigned agent; verify RLS denies direct client reads and only the server API can access recipient-scoped notifications.
10. Run the repository's TypeScript, ESLint and production build checks against the latest branch commit. The last pre-fix CI run passed, but the latest changes still need a fresh run.

## Deployment status

The Prompt 3 migrations and notification migration have been applied only to the isolated `citymarket-payment-test` Supabase project for validation. No production database writes, environment-variable changes, merges, or deployments were performed as part of Prompt 3. The connected GitHub repository reported no push workflow runs for the checked commit, so a successful build/test run has not been established.


## Review fixes added on 31 December 2026

- Added an explicit seller transition from **Preparing** to **Awaiting agent assignment**; assignment is no longer allowed directly from the accepted/preparing state.
- Seller assignment now locks the selected active agent row and rejects a second concurrent/live assignment for that agent. Reassigning the same order remains allowed before collection.
- The seller assignment selector now hides agents already handling another active delivery, while retaining the agent currently assigned to the order.
- Buyer/seller order labels now show **Awaiting seller acceptance** and **Accepted** instead of ambiguous internal status labels.
- Added disposable SQL regression coverage for the seller lifecycle, busy-agent rejection, reassignment, private notification access and notification generation.
- Added a durable `order_notifications` table and an `order_events` trigger. Notifications are created for the buyer, seller and assigned agent according to event type.
- Added a server-only, recipient-scoped notification API and notification panels to buyer orders, seller account and delivery-agent dashboard pages.
- Applied the updated Prompt 3 migration and notification migration to the isolated test Supabase project. The combined SQL regression script returned **20 passed checks**; direct privilege inspection confirmed RLS enabled, no `anon`/`authenticated` table SELECT access, service-role read access, trigger installed, and no direct app-role execution of the trigger function.

## Remaining Prompt 3 gaps

- Buyer, seller and agent notifications are not yet delivered. Order timeline events and dashboard refreshes are not a substitute for the requested notification system.
- Full authenticated browser end-to-end tests and mobile/desktop interaction tests remain outstanding. The hosted disposable Supabase migration and SQL regression tests have now been run.
- The latest application changes still need a fresh GitHub Actions TypeScript, ESLint and production build run. The connector currently returns no workflow runs for the latest commit; do not mark Prompt 3 complete until application CI and browser tests pass.
