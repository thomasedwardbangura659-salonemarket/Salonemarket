import { randomBytes, randomUUID, scryptSync } from "node:crypto";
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
const agentPassword = "P6-Agent-Test-" + randomBytes(16).toString("base64url") + "!";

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
  accounts.founder = await createUser("founder");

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
  accounts.districtId = district.id;
  const { error: staffRoleError } = await admin.from("staff_roles").insert([
    { user_id: accounts.admin.id, role: "staff" },
    { user_id: accounts.founder.id, role: "founder" },
  ]);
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

  // Seed an active synthetic delivery agent in the disposable local database.
  const agentPhone = "+23277" + String(1000000 + Math.floor(Math.random() * 8999999));
  const agentSalt = randomBytes(16);
  const agentDerived = scryptSync(agentPassword, agentSalt, 64, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const { data: agent, error: agentError } = await admin.from("seller_delivery_agents").insert({
    seller_user_id: accounts.seller.id,
    full_name: "Prompt 6 Synthetic Agent",
    whatsapp_phone: agentPhone,
    residential_address: "Synthetic test address, Freetown",
    date_of_birth: "1990-01-01",
    status: "active",
    activated_at: new Date().toISOString(),
  }).select("id").single();
  if (agentError) throw agentError;
  accounts.agent = { id: agent.id, phone: agentPhone };
  const { error: credentialError } = await admin.from("seller_delivery_agent_credentials").insert({
    agent_id: agent.id,
    password_hash: `scrypt$32768$8$1$${agentSalt.toString("base64url")}$${agentDerived.toString("base64url")}`,
    password_changed_at: new Date().toISOString(),
  });
  if (credentialError) throw credentialError;
});

test.afterAll(async () => {
  // The workflow stops and discards the disposable Supabase instance.
  // Keep synthetic rows intact until teardown because delivery-agent records
  // intentionally reference the synthetic seller account.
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
    await expect(page.getByText("Le 33.71", { exact: true })).toBeVisible();
    await expect(page.getByText("Le 1.87", { exact: true })).toHaveCount(2);
    await expect(page.getByText("CITYMarket Services Fee — 5%", { exact: true })).toBeVisible();
    await expect(page.getByText("Le 0.00", { exact: true })).toBeVisible();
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


test("active delivery agent can sign in and access only their own dashboard on desktop", async ({ page }) => {
  await page.setViewportSize({ width: 1365, height: 900 });
  await page.goto(app + "/delivery-agent/login");
  await page.getByLabel("WhatsApp number").fill(accounts.agent.phone);
  await page.getByLabel("Password").fill(agentPassword);
  const loginResponsePromise = page.waitForResponse((response) =>
    response.url().endsWith("/api/delivery-agent/login") && response.request().method() === "POST"
  );
  await page.getByRole("button", { name: "Sign in" }).click();
  const loginResponse = await loginResponsePromise;
  const loginPayload = await loginResponse.json();
  expect(loginResponse.status(), "Delivery-agent login response: " + JSON.stringify(loginPayload)).toBe(200);
  await page.waitForURL((url) => url.pathname === "/delivery-agent/dashboard", { timeout: 25000 });
  const policyDialog = page.getByRole("dialog");
  if (await policyDialog.count()) {
    await page.locator("#policy-acceptance-consent").check();
    await page.getByRole("button", { name: "Accept and Continue" }).click();
    await expect(policyDialog).toBeHidden({ timeout: 10000 });
  }
  await expect(page.getByRole("heading", { name: "Delivery agent dashboard" })).toBeVisible();
  await expect(page.getByText("Prompt 6 Synthetic Agent", { exact: false })).toBeVisible();
  await expect(page.getByText("You have no active delivery assignments.", { exact: true })).toBeVisible();
  const response = await page.request.get(app + "/api/delivery-agent/assignments");
  expect(response.status()).toBe(200);
  const payload = await response.json();
  expect(payload.assignments).toEqual([]);
  expect(payload.history).toEqual([]);
});

test("authenticated buyer cannot access founder order administration", async ({ page }) => {
  await login(page, accounts.buyer, "/products");
  await page.goto(app + "/admin/orders");
  await expect(page.getByRole("heading", { name: "Admin Dashboard" })).toHaveCount(0);
  const pageText = await page.locator("body").innerText();
  expect(pageText).not.toContain("Founder admin");
  expect(pageText).not.toContain("Orders placed by buyers");
  expect(pageText).not.toContain(accounts.disputeOrderId);
});


// Full authenticated buyer -> seller -> authorised staff dispute journey.
test("buyer opens a dispute, seller responds, and authorised staff records a final decision", async ({ page }) => {
  await page.setViewportSize({ width: 1365, height: 900 });
  await login(page, accounts.buyer, "/account/orders/" + accounts.disputeOrderId);
  await expect(page.getByRole("heading", { name: /Order #/ })).toBeVisible();
  await page.getByLabel("Complaint type").selectOption("incorrect_item");
  await page.getByLabel("Explain the problem").fill("The synthetic test order contains an incorrect item and needs review.");
  await page.getByRole("button", { name: "Submit complaint" }).click();
  await expect(page.getByText(/Buyer-protection case: open/)).toBeVisible();

  await page.context().clearCookies();
  await login(page, accounts.seller, "/account/seller/orders/" + accounts.disputeOrderId);
  await expect(page.getByText(/Buyer complaint: incorrect item/)).toBeVisible();
  await page.getByLabel("Your response").fill("We reviewed the synthetic order and acknowledge the incorrect item report.");
  await page.getByRole("button", { name: "Submit seller response" }).click();
  await expect(page.getByText("We reviewed the synthetic order and acknowledge the incorrect item report.", { exact: true })).toBeVisible();

  await page.context().clearCookies();
  await login(page, accounts.admin, "/admin/orders/" + accounts.disputeOrderId);
  await expect(page.getByRole("heading", { name: "Buyer-protection dispute" })).toBeVisible();
  await expect(page.getByText(/Seller response/)).toBeVisible();
  await page.locator('select[name="decision"]').selectOption("reject");
  await page.locator('textarea[name="reason"]').fill("Synthetic test decision: the claim is rejected after reviewing both submissions.");
  await page.getByRole("button", { name: "Record final decision" }).click();
  await expect(page.getByText(/Decision: reject/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Decision: reject/)).toBeVisible();

  const { data: order, error: orderReadError } = await admin.from("orders")
    .select("status").eq("id", accounts.disputeOrderId).single();
  if (orderReadError) throw orderReadError;
  expect(order.status).toBe("delivery_confirmed");
});


test("founder financial control is private and delivery agent actions are audited", async ({ page }) => {
  await page.setViewportSize({ width: 1365, height: 900 });
  await login(page, accounts.founder, "/founder/financial-control");
  const founderPolicyDialog = page.getByRole("dialog");
  if (await founderPolicyDialog.count()) {
    await page.locator("#policy-acceptance-consent").check();
    await page.getByRole("button", { name: "Accept and Continue" }).click();
    await expect(founderPolicyDialog).toBeHidden({ timeout: 10000 });
  }
  await expect(page.getByRole("heading", { name: "Financial & delivery control" })).toBeVisible();
  await expect(page.getByText("SIMULATED ONLY", { exact: true })).toBeVisible();
  await expect(page.getByText("Simulated financial monitoring", { exact: true })).toBeVisible();
  await expect(page.getByText("Prompt 6 Synthetic Agent", { exact: true })).toBeVisible();

  const agentForm = page.locator(`form:has(input[name="agentId"][value="${accounts.agent.id}"])`);
  await expect(agentForm.getByRole("button", { name: "Suspend agent" })).toBeVisible();
  await agentForm.getByLabel("Reason").fill("Synthetic founder suspension test for Prompt 9.");
  await agentForm.getByRole("button", { name: "Suspend agent" }).click();
  await expect(page.getByText("Delivery agent status updated and recorded in the audit log.", { exact: true })).toBeVisible();
  await expect(page.getByText(/Status: suspended/)).toBeVisible();

  const restoreForm = page.locator(`form:has(input[name="agentId"][value="${accounts.agent.id}"])`);
  await restoreForm.getByLabel("Reason").fill("Synthetic founder reactivation test for Prompt 9.");
  await restoreForm.getByRole("button", { name: "Reactivate agent" }).click();
  await expect(page.getByText("Delivery agent status updated and recorded in the audit log.", { exact: true })).toBeVisible();
  await expect(page.getByText(/Status: active/)).toBeVisible();

  const { data: auditRows, error: auditError } = await admin.from("admin_audit_log")
    .select("action,target_id").eq("target_id", accounts.agent.id);
  if (auditError) throw auditError;
  expect(auditRows.map((row) => row.action)).toEqual(expect.arrayContaining([
    "delivery_agent.suspend", "delivery_agent.reinstate",
  ]));

  await page.context().clearCookies();
  await login(page, accounts.admin, "/admin/orders/" + accounts.disputeOrderId);
  await page.goto(app + "/founder/financial-control");
  await expect(page.getByRole("heading", { name: "Financial & delivery control" })).toHaveCount(0);
  const restrictedPage = await page.locator("body").innerText();
  expect(restrictedPage).not.toContain("SIMULATED ONLY");
  expect(restrictedPage).not.toContain("Prompt 6 Synthetic Agent");
});
