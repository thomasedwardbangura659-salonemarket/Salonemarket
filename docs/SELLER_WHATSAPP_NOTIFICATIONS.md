# CITYMarket seller WhatsApp order notifications

## Current state

The server-side WhatsApp Cloud API sender is implemented in
`src/lib/whatsapp-cloud.ts`. It is intentionally inactive unless all required
server environment variables are present. It does not affect checkout or order
creation when configuration is missing.

**This module is not yet connected to the order-creation flow.** That connection
must use a durable, uniquely keyed notification outbox so an idempotent checkout
retry cannot send duplicate seller alerts and a temporary Meta outage does not
silently lose an order notification. Do not call the sender directly from
`placeOrderAction` as a substitute for that outbox.

## Required Vercel Production environment variables

Add these only after setting up and verifying a Meta WhatsApp Business Platform
account and an approved message template:

- `WHATSAPP_BUSINESS_PHONE_NUMBER_ID`: Meta phone-number ID (not the visible phone number).
- `WHATSAPP_BUSINESS_ACCESS_TOKEN`: server-only access token. Never use a
  `NEXT_PUBLIC_` name and never paste the token into chat, source code, or Git.
- `WHATSAPP_SELLER_ORDER_TEMPLATE`: exact approved template name.
- `WHATSAPP_SELLER_ORDER_TEMPLATE_LANGUAGE`: exact approved template language code.
- `WHATSAPP_GRAPH_API_VERSION`: supported Graph API version enabled for the Meta app.
- `SUPABASE_SERVICE_ROLE_KEY`: server-only Supabase service-role key used by the protected outbox worker. Never expose it to the browser.
- `CITYMARKET_WHATSAPP_WORKER_SECRET`: high-entropy bearer secret shared by the checkout kick and protected worker route.

The approved template must have one body text placeholder, `{{1}}`. CITYMarket
will pass the complete seller order summary as that variable. The message should
clearly say:

> CITYMarket ORDER ALERT — DO NOT REPLY HERE. Open CITYMarket to manage this order.

It must also include the exact seller order URL, buyer name, order number,
item titles, unit prices, quantities and line totals, delivery contact and
phone, district/locality, address, optional buyer note, and submitted timeline
entry. Order acceptance, decline, cancellation and every other status change
must remain inside the authenticated CITYMarket seller dashboard.

WhatsApp cannot technically prevent a recipient from replying to a message.
The approved template can tell the seller not to reply and direct them to the
app, but it cannot disable replies in WhatsApp.

## Safe activation sequence

1. Create and get Meta approval for the template described above.
2. Add all five variables to Vercel Production as encrypted/server-only values.
3. Implement an additive outbox table with a unique order/event key, retry
   state, attempt count, and provider message ID. Restrict enqueue/claim/update
   operations to authorized server-side paths.
4. Wire order creation to enqueue once, then process pending notifications with
   bounded retries and failure logging. Never block checkout on WhatsApp.
5. Test with a seller-controlled number before enabling general production sends.

No WhatsApp credentials are included in this repository. No messages are sent by
this preparation change.
