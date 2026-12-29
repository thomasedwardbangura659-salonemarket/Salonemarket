# CITYMarket Prompt 3 — Order Management and Delivery Assignment

## Scope
This phase extends the existing single-seller checkout and order records. It does not replace checkout, inventory, buyer/seller authentication, the existing order history, or CITYMarket Transport passenger drivers.

## Implemented in this branch
- Additive migration extends the existing order status set and adds delivery-agent assignment metadata.
- Assignment history is stored in `order_delivery_assignments`; only one active assignment is allowed per order.
- Seller assignment RPC locks the order and agent, verifies that the agent belongs to the authenticated seller and is active, and records the assignment and order timeline event atomically.
- Sellers can mark an assigned order ready for collection.
- Delivery-agent API authenticates the separate delivery-agent session and exposes only that agent's assignments.
- Delivery agents can progress an assigned order through collected, out for delivery, and delivered-awaiting-customer-confirmation.
- Database RPC rechecks active agent status and active assignment before every agent status change.
- Buyer and seller order events generate durable in-app notification records in `order_notifications`.
- Suspending or deactivating an agent revokes that agent's existing delivery-agent sessions.
- Existing checkout still creates the existing pending order and preserves its current stock reservation and idempotency logic. The buyer-facing label now describes pending as awaiting seller acceptance.
- No delivery price, distance calculation, wallet, payment, payout or settlement was introduced.

## Status workflow
- Buyer checkout: pending (displayed as Awaiting seller acceptance).
- Seller accepts: accepted (legacy confirmed remains supported).
- Seller prepares: preparing (legacy processing remains supported).
- Seller may move to awaiting agent assignment or assign an active agent directly.
- Seller assigns one of their own active agents: assigned.
- Seller marks ready: ready for collection.
- Assigned agent: collected → out for delivery → delivered, awaiting confirmation.
- Prompt 4 will implement the customer confirmation PIN. This phase does not mark delivery as financially settled or release money.

Cancellation is supported before delivery progress and uses the existing inventory restock helper. Reassignment ends the previous active assignment and creates a new history row.

## Security boundaries
- Seller assignment is authenticated and seller-owned inside PostgreSQL.
- Agent status updates require a valid server-side agent session, and the database rechecks active agent and assignment state.
- Assignment and private delivery tables are not directly writable by browser roles.
- Buyer and seller access to order details continues to use the existing order RLS and ownership checks.
- Delivery agent dashboard receives only safe profile fields, not seller ownership identifiers.
- Agent delivery screens display buyer contact/address information only for orders currently assigned to that agent.
- No payment status is changed by delivery updates.

## Required environment and migration
The migration depends on the Prompt 2 seller delivery-agent tables and service-role environment configuration. It has been committed to this feature branch only. It has not been run against production or a test database. No production environment variable or database setting was changed.

## Verification status
Source files were inspected and changes were committed to an isolated feature branch. Runtime verification remains outstanding. In particular:
- Execute the new migration in a disposable Supabase/PGlite test database with Prompt 2 migrations applied first.
- Confirm PostgreSQL accepts the migration and all functions/triggers.
- Test seller A cannot assign seller B's agent.
- Test pending, suspended and deactivated agents cannot be assigned.
- Test an agent cannot read or update another agent's assignment.
- Test status transitions, reassignment, cancellation/restocking and event/notification writes.
- Test that suspension revokes old sessions and prevents later delivery updates.
- Run TypeScript, ESLint and production build.
- Test buyer, seller and agent flows on mobile and desktop.

No automated test or build result is claimed in this document.
