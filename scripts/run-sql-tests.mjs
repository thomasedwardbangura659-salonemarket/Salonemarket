// Ephemeral local runner for supabase/tests/*_security_tests.sql
//
// Requires the optional dev dependencies (not part of the app runtime):
//   @electric-sql/pglite and @electric-sql/pglite-postgis
//
// It applies every migration in supabase/migrations in timestamp order to an
// in-memory PostgreSQL (PGlite with a minimal Supabase auth stub and PostGIS),
// then runs the SQL security test suites. Nothing is sent to Supabase and
// nothing is written to disk by the database.
import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationsDir = path.join(root, 'supabase', 'migrations');
const allTestFiles = [
  'marketplace_security_tests.sql',
  'orders_inventory_security_tests.sql',
  'seller_onboarding_security_tests.sql',
  'advertisements_security_tests.sql',
  'favourites_security_tests.sql',
  'transport_security_tests.sql',
  'whatsapp_legal_security_tests.sql',
  'founder_supremacy_security_tests.sql',
  'ticketing_security_tests.sql',
  'ticket_owner_tasks_security_tests.sql',
  'financial_ledger_security_tests.sql',
  'delivery_agent_security_tests.sql',
  'citymarket_delivery_pricing_security_tests.sql',
  'citymarket_buyer_protection_security_tests.sql',
  'citymarket_payment_provider_security_tests.sql',
  'citymarket_prompt_9_founder_financial_control_security_tests.sql',
  'citymarket_prompt_1_account_closure_security_tests.sql',
  'citymarket_prompt_1_account_closure_review_security_tests.sql',
];
const ticketOnly = process.argv.includes('--ticket-only');
const financialOnly = process.argv.includes('--financial-only');
const deliveryFinancialOnly = process.argv.includes('--delivery-financial-only');
const selectedTests = deliveryFinancialOnly
  ? ['orders_inventory_security_tests.sql', 'delivery_agent_security_tests.sql', 'financial_ledger_security_tests.sql', 'citymarket_delivery_pricing_security_tests.sql', 'citymarket_buyer_protection_security_tests.sql', 'citymarket_payment_provider_security_tests.sql', 'citymarket_prompt_9_founder_financial_control_security_tests.sql', 'citymarket_prompt_1_account_closure_security_tests.sql', 'citymarket_prompt_1_account_closure_review_security_tests.sql']
  : financialOnly
    ? ['financial_ledger_security_tests.sql', 'citymarket_delivery_pricing_security_tests.sql']
    : ticketOnly
    ? ['ticketing_security_tests.sql', 'ticket_owner_tasks_security_tests.sql']
    : allTestFiles;
const testFiles = selectedTests.map((file) => path.join(root, 'supabase', 'tests', file));

const authStub = `
  create schema if not exists auth;
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create table auth.users (
    id uuid primary key,
    email text,
    created_at timestamptz not null default now(),
    last_sign_in_at timestamptz,
    aud text,
    role text,
    raw_user_meta_data jsonb not null default '{}'::jsonb
  );
  create or replace function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
  $$;
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(auth.jwt() ->> 'sub', '')::uuid
  $$;
  create or replace function auth.role() returns text language sql stable as $$
    select auth.jwt() ->> 'role'
  $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.jwt(), auth.uid(), auth.role() to public;
`;

const storageStub = `
  create schema if not exists storage;
  create table storage.buckets (
    id text primary key,
    name text not null,
    public boolean not null default false,
    file_size_limit bigint,
    allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text not null references storage.buckets (id),
    name text not null,
    owner uuid,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );
  alter table storage.objects enable row level security;
  create or replace function storage.foldername(name text) returns text[]
  language sql immutable as $$
    select (string_to_array(name, '/'))[1:greatest(array_length(string_to_array(name, '/'), 1) - 1, 0)]
  $$;
  grant usage on schema storage to anon, authenticated, service_role;
  grant execute on function storage.foldername(text) to public;
  grant all on table storage.buckets to anon, authenticated, service_role;
  grant all on table storage.objects to anon, authenticated, service_role;
`;

const db = new PGlite({ extensions: { postgis } });
await db.exec(authStub);
await db.exec(storageStub);

const migrations = fs
  .readdirSync(migrationsDir)
  .filter((f) => f.endsWith('.sql'))
  .sort();

for (const file of migrations) {
  const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
  try {
    await db.exec(sql);
    console.log(`migration OK: ${file}`);
  } catch (error) {
    console.error(`migration FAILED: ${file}
${error.message}`);
    await db.close();
    process.exit(1);
  }
}

let totalPassed = 0;
for (const testFile of testFiles) {
  const testSql = fs.readFileSync(testFile, 'utf8');
  try {
    const results = await db.exec(testSql);
    const summary = results.find((r) => r?.rows?.[0] && 'passed_checks' in r.rows[0]);
    const passed = summary?.rows?.[0]?.passed_checks;
    if (typeof passed !== 'number' && typeof passed !== 'bigint') {
      throw new Error('Test suite did not report passed_checks.');
    }
    if (Number(passed) <= 0) {
      throw new Error(`Unexpected passed_checks value: ${passed}`);
    }
    totalPassed += Number(passed);
    console.log(`${path.basename(testFile)}: passed ${passed} checks`);
  } catch (error) {
    console.error(`security tests FAILED (${path.basename(testFile)}):`);
    console.error(error.message);
    await db.close();
    process.exit(1);
  }
}
console.log(`security tests passed: ${totalPassed} checks total`);

await db.close();
