import { createHash, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { test, expect } from "@playwright/test";

const url = process.env.SUPABASE_URL ?? process.env.API_URL;
const anon = process.env.SUPABASE_ANON_KEY ?? process.env.ANON_KEY;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SERVICE_ROLE_KEY;
const app = process.env.APP_URL ?? "http://127.0.0.1:3000";
if (!url || !anon || !service) throw new Error("Disposable Supabase credentials are required.");
const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
const suffix = randomBytes(8).toString("hex");
const users = [];
const agents = [];
const sessions = [];
const data = {};

async function user(role, label) {
  const email = "p5-" + role + "-" + label + "-" + suffix + "@example.invalid";
  const password = "Wallet-Test-" + randomBytes(18).toString("base64url") + "!";
  const { data: created, error } = await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { full_name: "Prompt 5 " + role + " " + label, account_type: role === "seller" ? "seller" : "customer", ...(role === "seller" ? { phone: "+232760000001", district_slug: "western-urban", area: "Freetown" } : {}) },
  });
  if (error) throw error;
  users.push(created.user.id);
  if (role === "seller") {
    const { error: profileError } = await admin.from("profiles").update({ account_type: "seller" }).eq("id", created.user.id);
    if (profileError) throw profileError;
  }
  const { error: policyError } = await admin.from("policy_acceptances").insert({
    user_id: created.user.id, terms_version: "1.0", privacy_version: "1.0",
    policy_revision: "2026-12-18", acceptance_status: "accepted",
  });
  if (policyError) throw policyError;
  return { id: created.user.id, email, password };
}

async function wallet(type, id, pending, available, label) {
  const accountIds = {};
  for (const bucket of ["pending", "available", "paid", "refunded", "disputed"]) {
    const { data: account, error } = await admin.rpc("financial_ensure_account", {
      p_owner_type: type, p_owner_id: id, p_bucket: bucket,
    });
    if (error) throw error;
    accountIds[bucket] = account;
  }
  const { data: clearing, error: clearingError } = await admin.rpc("financial_ensure_system_account", {
    p_owner_type: "clearing", p_bucket: "clearing",
  });
  if (clearingError) throw clearingError;
  data[label].refs = [];
  for (const item of [["pending", pending, "pending_credit"], ["available", available, "release_to_available"]]) {
    const ref = "P5-" + label + "-" + item[0].toUpperCase() + "-" + suffix;
    const { error } = await admin.rpc("financial_post_simulated_transaction", {
      p_reference: ref, p_idempotency_key: ref + "-IDEM", p_transaction_type: item[2],
      p_order_id: null, p_description: "Synthetic " + label + " " + item[0] + " wallet test",
      p_created_by: type === "delivery_agent" ? null : id,
      p_entries: [
        { account_id: clearing, direction: "debit", amount: item[1] },
        { account_id: accountIds[item[0]], direction: "credit", amount: item[1] },
      ],
    });
    if (error) throw error;
    data[label].refs.push(ref);
  }
}

async function agent(label, sellerId) {
  const phone = "+23276" + String(1000000 + Math.floor(Math.random() * 8999999));
  const { data: row, error } = await admin.from("seller_delivery_agents").insert({
    seller_user_id: sellerId, full_name: "Prompt 5 " + label,
    whatsapp_phone: phone, residential_address: "Synthetic CI test address",
    date_of_birth: "1990-01-01", status: "active", activated_at: new Date().toISOString(),
  }).select("id").single();
  if (error) throw error;
  agents.push(row.id);
  const token = randomBytes(32).toString("base64url");
  const hash = createHash("sha256").update(token, "utf8").digest("hex");
  const { data: session, error: sessionError } = await admin.from("seller_delivery_agent_sessions").insert({
    agent_id: row.id, token_hash: hash, expires_at: new Date(Date.now() + 3600000).toISOString(),
  }).select("id").single();
  if (sessionError) throw sessionError;
  sessions.push(session.id);
  return { id: row.id, token };
}

test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  for (const key of ["buyer", "buyerOther", "seller", "sellerOther", "agent", "agentOther"]) data[key] = { refs: [] };
  data.buyer.user = await user("buyer", "primary");
  data.buyerOther.user = await user("buyer", "other");
  data.seller.user = await user("seller", "primary");
  data.sellerOther.user = await user("seller", "other");
  await wallet("buyer", data.buyer.user.id, 111.11, 22.22, "buyer");
  await wallet("buyer", data.buyerOther.user.id, 999.99, 888.88, "buyerOther");
  await wallet("seller", data.seller.user.id, 333.33, 44.44, "seller");
  await wallet("seller", data.sellerOther.user.id, 777.77, 666.66, "sellerOther");
  data.agent.session = await agent("agent primary", data.seller.user.id);
  data.agentOther.session = await agent("agent other", data.sellerOther.user.id);
  await wallet("delivery_agent", data.agent.session.id, 555.55, 66.66, "agent");
  await wallet("delivery_agent", data.agentOther.session.id, 444.44, 33.33, "agentOther");
});

test.afterAll(async () => {
  for (const id of sessions) await admin.from("seller_delivery_agent_sessions").delete().eq("id", id);
  for (const id of agents) await admin.from("seller_delivery_agents").delete().eq("id", id);
  for (const id of users) await admin.auth.admin.deleteUser(id);
  // Ledger journals are append-only; this local Supabase stack is destroyed after CI.
});

async function marketplaceLogin(page, account) {
  await page.goto(app + "/login?next=%2Faccount%2Fwallet");
  await page.getByLabel("Email address").fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => url.pathname === "/account/wallet" || url.pathname === "/accept-policies", { timeout: 20000 });
  if (new URL(page.url()).pathname === "/accept-policies") {
    const consent = page.getByRole("checkbox", { name: "I have read and accept the Terms & Conditions and the Privacy Policy." });
    await consent.check();
    await page.getByRole("button", { name: "Accept and Continue" }).click();
  }
  await page.waitForURL((url) => url.pathname === "/account/wallet", { timeout: 20000 });
}

async function verifyWallet(page, kind, own, other, viewport) {
  await page.setViewportSize({ width: viewport.width, height: viewport.height });
  if (kind === "agent") {
    await page.context().addCookies([{
      name: "citymarket_delivery_agent_session", value: own.session.token, url: app,
      httpOnly: true, sameSite: "Lax",
    }]);
    await page.goto(app + "/delivery-agent/wallet");
    const policyConsent = page.getByRole("checkbox", { name: "I have read and accept the Terms & Conditions and the Privacy Policy." });
    if (await policyConsent.isVisible().catch(() => false)) {
      await policyConsent.check();
      await page.getByRole("button", { name: "Accept and Continue" }).click();
    }
  } else {
    await marketplaceLogin(page, own.user);
    await page.goto(app + "/account/wallet");
  }
  await expect(page.getByRole("heading", { name: kind === "agent" ? "My wallet" : "Wallet overview" })).toBeVisible();
  const pending = kind === "buyer" ? "SLE 111.11" : kind === "seller" ? "SLE 333.33" : "SLE 555.55";
  const available = kind === "buyer" ? "SLE 22.22" : kind === "seller" ? "SLE 44.44" : "SLE 66.66";
  await expect(page.getByText(pending, { exact: true })).toBeVisible();
  await expect(page.getByText(available, { exact: true })).toBeVisible();
  for (const ref of own.refs) await expect(page.getByText("Ref: " + ref, { exact: true })).toBeVisible();
  for (const ref of other.refs) await expect(page.getByText("Ref: " + ref, { exact: true })).toHaveCount(0);
  await expect(page.getByText(/withdrawals.*disabled|cash-out.*disabled/i)).toBeVisible();
  const size = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
  expect(size.document, "Document overflow: " + JSON.stringify(size)).toBeLessThanOrEqual(size.viewport + 1);
  expect(size.body, "Body overflow: " + JSON.stringify(size)).toBeLessThanOrEqual(size.viewport + 1);
}

for (const viewport of [{ name: "desktop", width: 1365, height: 900 }, { name: "mobile", width: 390, height: 844 }]) {
  test("buyer wallet privacy and layout on " + viewport.name, async ({ page }) => verifyWallet(page, "buyer", data.buyer, data.buyerOther, viewport));
  test("seller wallet privacy and layout on " + viewport.name, async ({ page }) => verifyWallet(page, "seller", data.seller, data.sellerOther, viewport));
  test("delivery-agent wallet privacy and layout on " + viewport.name, async ({ page }) => verifyWallet(page, "agent", data.agent, data.agentOther, viewport));
}
