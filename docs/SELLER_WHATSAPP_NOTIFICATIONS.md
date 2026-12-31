# CITYMarket seller WhatsApp order notifications

## Implementation status

The server-side WhatsApp Cloud API sender, durable notification outbox, order-insert trigger, and protected batch worker are implemented in this branch.

- A newly inserted order is queued once by a unique `order_id`; an idempotent checkout retry does not create a second queue row.
- Sellers must explicitly opt in from their seller profile before any automated WhatsApp alert can be sent. Existing sellers default to opted out; an order for a seller who has not opted in is marked `skipped`, not repeatedly retried.
- After successful checkout, the server action makes a best-effort request to the protected worker. WhatsApp delivery failure does not undo or block order creation.
- The worker claims a bounded batch, builds the seller order summary, sends an approved template, and records the provider message ID or a retryable failure.
- Failed notifications use increasing retry delays, capped at 60 minutes. Expired processing locks can be reclaimed.
- Existing orders are not backfilled or notified by this migration.

**Autonomous scheduled retries are not configured in this change.** A worker run is kicked after a new checkout; otherwise a trusted scheduler or operator must invoke the protected worker endpoint to process due retries. Do not describe retries as continuously automatic until a scheduler has been configured and verified.

## Required Vercel Production environment variables

Configure these only after setting up and verifying a Meta WhatsApp Business Platform account and an approved message template:

- `WHATSAPP_BUSINESS_PHONE_NUMBER_ID`: Meta phone-number ID (not the visible phone number).
- `WHATSAPP_BUSINESS_ACCESS_TOKEN`: server-only access token. Never use a `NEXT_PUBLIC_` name and never paste the token into chat, source code, or Git.
- `WHATSAPP_SELLER_ORDER_TEMPLATE`: exact approved template name.
- `WHATSAPP_SELLER_ORDER_TEMPLATE_LANGUAGE`: exact approved template language code.
- `WHATSAPP_GRAPH_API_VERSION`: supported Graph API version enabled for the Meta app.
- `SUPABASE_SERVICE_ROLE_KEY`: server-only Supabase service-role key used by the protected outbox worker. Never expose it to the browser.
- `CITYMARKET_WHATSAPP_WORKER_SECRET`: high-entropy bearer secret shared by the checkout kick and protected worker route.

The approved template must have a body text placeholder `{{1}}`; the sender supplies the complete order summary as that variable. Keep the approved template wording clear that this is an automated CITYMarket order alert and that the seller must manage the order in the app. The generated summary includes the order number, buyer, current status, item titles/prices/quantities/totals, subtotal, delivery fee, order total, delivery contact details, district/locality, address, optional buyer note, pending timeline timestamp, and direct seller order URL.

WhatsApp cannot technically prevent a recipient from replying to a message. The template can say **DO NOT REPLY HERE** and direct the seller to CITYMarket, but it cannot disable replies in WhatsApp. Accepting, declining, cancelling, and all status changes remain inside the authenticated CITYMarket seller dashboard.

## Safe activation sequence

1. Create and obtain Meta approval for the seller order notification template.
2. Add all required values above to Vercel Production as encrypted/server-only environment variables. Do not expose tokens or service-role credentials to the browser.
3. Apply both additive migrations to production only after reviewing them and confirming the target project. The consent migration adds an opt-in flag with a default of false, so existing sellers remain opted out.
4. Deploy the application containing the migration-compatible worker.
5. Have a seller explicitly enable WhatsApp order notifications in their seller profile, then invoke the protected worker using that seller-controlled WhatsApp number. Verify the message content, seller order link, opt-out behavior, outbox state, and retry behavior.
6. Configure and verify a trusted scheduler if autonomous retries are required. Do not assume the checkout kick is a scheduled retry mechanism.

No Meta credentials are included in this repository. Until the required credentials and approved template are configured and a controlled test succeeds, WhatsApp sending remains inactive. No real WhatsApp message is sent by this code change alone.
