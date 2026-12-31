import { randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { test, expect } from "@playwright/test";

const url = process.env.SUPABASE_URL ?? process.env.API_URL;
const anon = process.env.SUPABASE_ANON_KEY ?? process.env.ANON_KEY;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SERVICE_ROLE_KEY;
const app = process.env.APP_URL ?? "http://127.0.0.1:3000";
if (!url || !anon || !service) throw new Error("Disposable local Supabase credentials are required.");
const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
const suffix = randomBytes(7).toString("hex");
const createdUsers = [];
const accounts = {};

async function createUser(role) {
  const email = `p6-${role}-${suffix}@example.invalid`;
  const password = "P6-Test-" + randomBytes(18).toString("base64url") + "!";
  const { data, error } = await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { full_name: "Prompt 6 " + role, account_type: role === "seller" ? "seller" : "customer", phone: role === "seller" ? "+232760000001" : "+232760000002", ...(role === "seller" ? { district_slug: "western-urban", area: "Freetown" } : {}) },
  });
  if (error) throw error;
  createdUsers.push(data.user.id);
  return { id: data.user.id, email, password };
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  accounts.seller = await createUser("seller");
  accounts.buyer = await createUser("buyer");
  accounts.admin = await createUser("staff");

  const { error: sellerError } = await admin.from("seller_profiles").update({
    seller_type: "individual",
    store_name: "Prompt 6 Synthetic Store " + suffix,
    contact_phone: "+232760000001",
    city: "Freetown",
    description: "Synthetic seller profile created only for disposable browser testing.",
    verification_status: "verified",
    verified_at: new Date().toISOString(),
    onboarding_status: "approved",
    onboarding_approved_at: new Date().toISOString(),
    legal_name: "Prompt 6 Synthetic Seller",
  }).eq("user_id", accounts.seller.id);
  if (sellerError) throw sellerError;

  const [{ data: category, error: categoryError }, { data: district, error: districtError }] = await Promise.all([
    admin.from("categories").select("id").is("parent_id", null).eq("is_active", true).limit(1).single(),
    admin.from("districts").select("id").eq("is_active", true).limit(1).single(),
  ]);
  if (categoryError) throw categoryError;
  if (districtError) throw districtError;
  accounts.districtId = district.id;

  const { data: listing, error: listingError } = await admin.from("listings").insert({
    seller_id: accounts.seller.id,
    category_id: category.id,
    district_id: district.id,
    slug: "p6-synthetic-" + suffix,
    title: "Prompt 6 Browser Test Product",
    description: "A synthetic product used only for the disposable authenticated checkout browser test.",
    price: 125.50,
    status: "published",
  }).select("id,slug").single();
  if (listingError) throw listingError;
  accounts.listing = listing;
  const { error: staffRoleError } = await admin.from("staff_roles").insert({
    user_id: accounts.admin.id, role: "staff",
  });
  if (staffRoleError) throw staffRoleError;
  const { error: staffPermissionError } = await admin.from("admin_staff_permissions").insert({
    user_id: accounts.admin.id, permission: "order_management",
  });
  if (staffPermissionError) throw staffPermissionError;
  accounts.disputeOrderId = randomUUID();
  const { error: disputeOrderError } = await admin.from("orders").insert({
    id: accounts.disputeOrderId,
    buyer_id: accounts.buyer.id,
    seller_id: accounts.seller.id,
    status: "delivery_confirmed",
    currency: "SLE",
    subtotal: 125.50,
    delivery_fee: 37.45,
    total: 162.95,
    contact_name: "Prompt 7 Synthetic Buyer",
    contact_phone: "+232760000002",
    delivery_district_id: district.id,
    delivery_address: "Synthetic dispute test address, Freetown",
    idempotency_key: randomUUID(),
    delivery_confirmed_at: new Date().toISOString(),
  });
  if (disputeOrderError) throw disputeOrderError;
  accounts.sellerName = "Prompt 6 Synthetic Store " + suffix;
});

test.afterAll(async () => {
  // The workflow stops and discards this entire disposable Supabase instance.
  // Do not delete synthetic users individually: delivery-agent fixtures may
  // intentionally reference the synthetic seller and are covered by the reset.
});

async function login(page, user, nextPath) {
  await page.goto(app + "/login?next=" + encodeURIComponent(nextPath));
  await page.getByLabel("Email address").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => url.pathname === nextPath || url.pathname === "/accept-policies", { timeout: 25000 });
  if (new URL(page.url()).pathname === "/accept-policies") {
    const consent = page.locator('input[type="checkbox"]').first();
    await expect(consent).toBeVisible({ timeout: 10000 });
    await consent.check();
    await page.getByRole("button", { name: "Accept and Continue" }).click();
  }
  await page.waitForURL((url) => url.pathname === nextPath, { timeout: 25000 });
}

for (const viewport of [{ name: "desktop", width: 1365, height: 900 }, { name: "mobile", width: 390, height: 844 }]) {
  test("approved seller can save and reload flat delivery pricing on " + viewport.name, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await login(page, accounts.seller, "/account/seller/delivery-pricing");
    await expect(page.getByRole("heading", { name: "Delivery pricing" })).toBeVisible();
    const fee = page.getByLabel("Delivery fee (SLE)");
    await fee.fill("37.45");
    await page.getByRole("button", { name: "Save fee" }).click();
    await expect(page.getByText("Your delivery fee has been saved. It applies to new orders only.", { exact: true })).toBeVisible();
    await page.reload();
    await expect(fee).toHaveValue("37.45");
    await expect(page.getByText("Le 26.22", { exact: true })).toBeVisible();
    await expect(page.getByText("Le 3.75", { exact: true })).toBeVisible();
    await expect(page.getByText("Le 1.87", { exact: true })).toBeVisible();
    await expect(page.getByText("Le 5.61", { exact: true })).toBeVisible();
  });

  test("authenticated buyer sees seller delivery fee and complete checkout total on " + viewport.name, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await login(page, accounts.buyer, "/products");
    // Seed the authenticated buyer's cart before opening checkout. Checkout
    // correctly redirects an empty cart, so seeding it after navigation races
    // the cart guard and leaves the browser on /cart after reload.
    await page.evaluate(({ key, item }) => localStorage.setItem(key, JSON.stringify([item])), {
      key: "salone-market-cart-v1",
      item: {
        listingId: accounts.listing.id,
        slug: accounts.listing.slug,
        title: "Prompt 6 Browser Test Product",
        price: 125.50,
        photoUrl: null,
        sellerName: accounts.sellerName,
        sellerId: accounts.seller.id,
        quantity: 1,
        stock: 8,
      },
    });
    // CartProvider has already initialized its in-memory external store during
    // login. Reload after seeding localStorage so cart-store rehydrates from the
    // persisted test cart before checkout renders.
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.goto(app + "/checkout", { waitUntil: "domcontentloaded" });
    // /products is public, so the login helper may not encounter the policy
    // gate. Checkout is protected: accept the current policies here if this
    // synthetic buyer has not accepted them yet, then continue to checkout.
    await page.waitForURL(
      (url) => url.pathname === "/checkout" || url.pathname === "/accept-policies",
      { timeout: 25000 }
    );
    if (new URL(page.url()).pathname === "/accept-policies") {
      const consent = page.locator('input[type="checkbox"]').first();
      await expect(consent).toBeVisible({ timeout: 10000 });
      await consent.check();
      await page.getByRole("button", { name: "Accept and Continue" }).click();
      await page.waitForURL((url) => url.pathname === "/checkout", { timeout: 25000 });
    }
    await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
    // The product amount appears in both the line item and subtotal summary.
    const productAmounts = page.getByText("Le 125.50", { exact: true });
    await expect(productAmounts).toHaveCount(2);
    await expect(productAmounts.first()).toBeVisible();
    await expect(page.getByText("Le 37.45", { exact: true })).toBeVisible();
    await expect(page.getByText("Le 162.95", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Place order" })).toBeEnabled();
    const size = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
    expect(size.document, "Document overflow: " + JSON.stringify(size)).toBeLessThanOrEqual(size.viewport + 1);
    expect(size.body, "Body overflow: " + JSON.stringify(size)).toBeLessThanOrEqual(size.viewport + 1);
  });
}


// Full authenticated buyer -> seller -> authorised staff dispute journey.
// Uses only synthetic accounts and a disposable local Supabase order.
test("buyer opens a dispute, seller responds, and authorised staff records a final decision", async ({ page }) => {
  await page.setViewportSize({ width: 1365, height: 900 });
  await login(page, accounts.buyer, "/account/orders/" + accounts.disputeOrderId);
  await expect(page.getByRole("heading", { name: /Order #/ })).toBeVisible();
  await page.getByLabel("Complaint type").selectOption("incorrect_item");
  await page.getByLabel("Explain the problem").fill("The synthetic test order contains an incorrect item and needs review.");
  await page.getByRole("button", { name: "Submit complaint" }).click();
  await expect(page.getByText("Your buyer-protection complaint has been submitted.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Buyer-protection case: open/)).toBeVisible();

  await page.context().clearCookies();
  await login(page, accounts.seller, "/account/seller/orders/" + accounts.disputeOrderId);
  await expect(page.getByText(/Buyer complaint: incorrect item/)).toBeVisible();
  await page.getByLabel("Your response").fill("We reviewed the synthetic order and acknowledge the incorrect item report.");
  await page.getByRole("button", { name: "Submit seller response" }).click();
  await expect(page.getByText("Your response has been submitted to CITYMarket.", { exact: true })).toBeVisible();

  await page.context().clearCookies();
  await login(page, accounts.admin, "/admin/orders/" + accounts.disputeOrderId);
  await expect(page.getByRole("heading", { name: "Buyer-protection dispute" })).toBeVisible();
  await expect(page.getByText(/Seller response/)).toBeVisible();
  await page.getByLabel("Decision").selectOption("reject");
  await page.getByLabel("Decision reason").fill("Synthetic test decision: the claim is rejected after reviewing both submissions.");
  await page.getByRole("button", { name: "Record final decision" }).click();
  await expect(page.getByText("Dispute decision recorded. Any approved refund remains pending ledger-backed processing.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Decision: reject/)).toBeVisible();

  const { data: order, error: orderReadError } = await admin.from("orders")
    .select("status").eq("id", accounts.disputeOrderId).single();
  if (orderReadError) throw orderReadError;
  expect(order.status).toBe("delivery_confirmed");
});
