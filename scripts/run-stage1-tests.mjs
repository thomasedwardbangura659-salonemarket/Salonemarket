// Independent Stage 1 verification runner.
//
// Creates an ephemeral in-memory PostgreSQL (PGlite) with the minimal Supabase
// auth stub, applies only the five already-applied base migrations, then:
//   1. applies ONLY 20261214120000_locations.sql and verifies schema/data
//   2. applies ONLY 20261214120100_categories.sql and verifies schema/data
//   3. confirms the pending 20261214120200_listings.sql was NOT applied
//
// Nothing is sent to Supabase and nothing is written to disk by the database.
// Requires the optional dev dependency @electric-sql/pglite (already present
// in node_modules; no package manifest changes needed).
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationsDir = path.join(root, 'supabase', 'migrations');

const baseMigrations = [
  '20261108120000_profiles.sql',
  '20261108120100_seller_profiles.sql',
  '20261108120200_rls_policies.sql',
  '20261108120300_staff_roles.sql',
  '20261108120400_founder_admin.sql',
];
const locationsMigration = '20261214120000_locations.sql';
const categoriesMigration = '20261214120100_categories.sql';
const listingsMigration = '20261214120200_listings.sql';

const authStub = `
  create schema if not exists auth;
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create table auth.users (
    id uuid primary key,
    email text,
    aud text,
    role text,
    raw_user_meta_data jsonb not null default '{}'::jsonb
  );
  create or replace function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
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

let checks = 0;

async function expectText(sql, expected, label) {
  const result = await db.query(sql);
  const row = result.rows[0];
  if (!row) throw new Error(`FAIL [${label}]: query returned no rows`);
  const key = Object.keys(row)[0];
  const value = row[key];
  const actual = value === null || value === undefined ? '<null>' : String(value);
  if (actual !== expected) {
    throw new Error(`FAIL [${label}]: expected ${expected} but got ${actual}`);
  }
  checks += 1;
}

let db;

async function applyMigration(file) {
  const fullPath = path.join(migrationsDir, file);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Missing migration file: ${file}`);
  }
  const sql = fs.readFileSync(fullPath, 'utf8');
  await db.exec(sql);
  console.log(`migration OK: ${file}`);
}

async function main() {
  for (const file of [...baseMigrations, locationsMigration, categoriesMigration, listingsMigration]) {
    if (!fs.existsSync(path.join(migrationsDir, file))) {
      throw new Error(`Expected migration file not found: ${file}`);
    }
  }

  db = new PGlite();
  await db.exec(authStub);

  for (const file of baseMigrations) {
    await applyMigration(file);
  }

  // Baseline: five applied migrations only.
  await expectText(
    `select (
       to_regclass('public.profiles') is not null
       and to_regclass('public.seller_profiles') is not null
       and to_regclass('public.staff_roles') is not null
       and to_regclass('public.districts') is null
       and to_regclass('public.localities') is null
       and to_regclass('public.categories') is null
       and to_regclass('public.category_suggestions') is null
       and to_regclass('public.listings') is null
     )::text`,
    'true',
    'baseline: only base tables exist before Stage 1'
  );
  console.log(`base checks passed: ${checks}`);

  // -------------------------------------------------------------------------
  // Stage 1a: apply ONLY the locations migration
  // -------------------------------------------------------------------------
  const beforeLocations = checks;
  await applyMigration(locationsMigration);

  await expectText(
    `select (
       to_regclass('public.districts') is not null
       and to_regclass('public.localities') is not null
       and to_regclass('public.categories') is null
       and to_regclass('public.category_suggestions') is null
       and to_regclass('public.listings') is null
     )::text`,
    'true',
    'locations: districts/localities created without categories or listings'
  );

  await expectText(
    `select (count(*) = 9)::text from information_schema.columns
     where table_schema = 'public' and table_name = 'districts'
       and column_name in (
         'id', 'slug', 'name', 'province', 'capital', 'sort_order',
         'is_active', 'created_at', 'updated_at'
       )`,
    'true',
    'locations: districts table has expected columns'
  );

  await expectText(
    `select (count(*) = 10)::text from information_schema.columns
     where table_schema = 'public' and table_name = 'localities'
       and column_name in (
         'id', 'district_id', 'slug', 'name', 'kind', 'aliases',
         'is_active', 'created_by', 'created_at', 'updated_at'
       )`,
    'true',
    'locations: localities table has expected columns'
  );

  await expectText(
    `select (
       (select count(*) = 7 from information_schema.columns
        where table_schema = 'public' and table_name = 'profiles'
          and column_name in (
            'id', 'full_name', 'email', 'phone', 'account_type',
            'district_id', 'locality_id'
          ))
       and (select count(*) = 4 from information_schema.columns
            where table_schema = 'public' and table_name = 'seller_profiles'
              and column_name in ('city', 'area', 'district_id', 'locality_id'))
     )::text`,
    'true',
    'locations: profile/seller profile structured and legacy columns preserved'
  );

  await expectText(
    `select bool_and(c.relrowsecurity)::text
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname in ('districts', 'localities')`,
    'true',
    'locations: RLS enabled on districts and localities'
  );

  await expectText(
    `select (count(*) = 4 and count(distinct policyname) = 4)::text
     from pg_policies
     where schemaname = 'public'
       and tablename in ('districts', 'localities')
       and policyname in (
         'districts_select_public', 'districts_select_founder',
         'localities_select_public', 'localities_select_founder'
       )`,
    'true',
    'locations: expected select policies exist'
  );

  await expectText(
    `select (count(*) = 4)::text
     from pg_trigger t
     join pg_class c on c.oid = t.tgrelid
     join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and not t.tgisinternal
       and t.tgname in (
         'districts_set_updated_at', 'localities_set_updated_at',
         'profiles_guard_locality', 'seller_profiles_guard_locality'
       )`,
    'true',
    'locations: expected triggers exist'
  );

  await expectText(
    `select (count(*) = 5)::text
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in (
         'guard_locality_district', 'slugify_text',
         'admin_create_locality', 'admin_update_locality',
         'admin_set_locality_active'
       )`,
    'true',
    'locations: expected functions exist'
  );

  await expectText(
    `select bool_and(
       p.prosecdef
       and coalesce(array_to_string(p.proconfig, ','), '') like '%search_path=""%'
     )::text
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in (
         'guard_locality_district',
         'admin_create_locality', 'admin_update_locality',
         'admin_set_locality_active'
       )`,
    'true',
    'locations: privileged functions are SECURITY DEFINER with empty search_path'
  );

  await expectText(
    `select (
       not has_column_privilege('anon', 'public.localities', 'created_by', 'SELECT')
       and not has_column_privilege('authenticated', 'public.localities', 'created_by', 'SELECT')
     )::text`,
    'true',
    'locations: created_by hidden from anon and authenticated'
  );

  await expectText(
    `select (
       not has_table_privilege('anon', 'public.districts', 'INSERT')
       and not has_table_privilege('anon', 'public.districts', 'UPDATE')
       and not has_table_privilege('anon', 'public.districts', 'DELETE')
       and not has_table_privilege('authenticated', 'public.districts', 'INSERT')
       and not has_table_privilege('authenticated', 'public.districts', 'UPDATE')
       and not has_table_privilege('authenticated', 'public.districts', 'DELETE')
       and not has_table_privilege('anon', 'public.localities', 'INSERT')
       and not has_table_privilege('anon', 'public.localities', 'UPDATE')
       and not has_table_privilege('anon', 'public.localities', 'DELETE')
       and not has_table_privilege('authenticated', 'public.localities', 'INSERT')
       and not has_table_privilege('authenticated', 'public.localities', 'UPDATE')
       and not has_table_privilege('authenticated', 'public.localities', 'DELETE')
     )::text`,
    'true',
    'locations: no direct write privileges for anon or authenticated'
  );

  await expectText(
    `select (
       not has_function_privilege('anon', 'public.admin_create_locality(uuid,text,text)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.admin_update_locality(uuid,text,text)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.admin_set_locality_active(uuid,boolean)', 'EXECUTE')
       and has_function_privilege('authenticated', 'public.admin_create_locality(uuid,text,text)', 'EXECUTE')
       and has_function_privilege('authenticated', 'public.admin_update_locality(uuid,text,text)', 'EXECUTE')
       and has_function_privilege('authenticated', 'public.admin_set_locality_active(uuid,boolean)', 'EXECUTE')
     )::text`,
    'true',
    'locations: admin RPC execute grants restricted to authenticated/service roles'
  );

  await expectText(
    `select (
       exists (
         select 1 from pg_indexes
         where schemaname = 'public' and tablename = 'localities'
           and indexname = 'localities_district_name_unique'
       )
       and exists (
         select 1 from pg_indexes
         where schemaname = 'public' and tablename = 'localities'
           and indexname = 'localities_district_idx'
       )
       and exists (
         select 1 from pg_constraint
         where conrelid = 'public.localities'::regclass and contype = 'u'
       )
     )::text`,
    'true',
    'locations: uniqueness and lookup constraints/indexes exist'
  );

  await expectText(
    `select (count(*) = 5)::text
     from pg_constraint
     where contype = 'f'
       and conname in (
         'localities_district_id_fkey',
         'profiles_district_id_fkey', 'profiles_locality_id_fkey',
         'seller_profiles_district_id_fkey', 'seller_profiles_locality_id_fkey'
       )`,
    'true',
    'locations: location foreign keys exist'
  );

  await expectText('select count(*)::text from public.districts', '16', 'data: 16 districts');
  await expectText('select count(*)::text from public.localities', '285', 'data: 285 localities');
  await expectText(
    `select string_agg(slug, ',' order by sort_order) = 
       'kailahun,kenema,kono,bombali,falaba,koinadugu,tonkolili,kambia,karene,port-loko,bo,bonthe,moyamba,pujehun,western-rural,western-urban'
     from public.districts`,
    'true',
    'data: exact 16 district slugs in order'
  );
  await expectText(
    `select count(*) = 16 from public.districts
     where is_active
       and province in ('Eastern', 'Northern', 'North West', 'Southern', 'Western')`,
    'true',
    'data: all districts active with valid provinces'
  );
  await expectText(
    `select (count(*) = 1)::text
     from public.localities l
     join public.districts d on d.id = l.district_id
     where d.slug = 'western-urban'
       and l.slug = 'freetown'
       and l.name = 'Freetown'
       and l.kind = 'city'
       and l.is_active`,
    'true',
    'data: Western Urban initially contains only active city Freetown'
  );
  await expectText(
    `select count(*)::text
     from public.localities l
     join public.districts d on d.id = l.district_id
     where d.slug = 'western-rural'`,
    '36',
    'data: Western Rural retains 36 seeded localities'
  );
  await expectText(
    `select (count(*) = count(distinct (district_id, lower(name)))
       and count(*) = 285)::text
     from public.localities`,
    'true',
    'data: locality district/name pairs are unique and all seed rows present'
  );
  await expectText(
    `select (count(*) = 285 and count(*) filter (
       where kind in ('city', 'town', 'community', 'village', 'neighbourhood')
     ) = 285)::text
     from public.localities`,
    'true',
    'data: all localities have valid kinds'
  );
  await expectText(
    `select public.slugify_text('  Greater Freetown! ')`,
    'greater-freetown',
    'locations: slugify_text normalizes text'
  );
  console.log(`Stage 1a locations checks passed: ${checks - beforeLocations}`);

  // -------------------------------------------------------------------------
  // Stage 1b: apply ONLY the categories migration
  // -------------------------------------------------------------------------
  const beforeCategories = checks;
  await applyMigration(categoriesMigration);

  await expectText(
    `select (
       to_regclass('public.categories') is not null
       and to_regclass('public.category_suggestions') is not null
       and to_regclass('public.listings') is null
     )::text`,
    'true',
    'categories: categories/suggestions created and listings still absent'
  );

  await expectText(
    `select (count(*) = 11)::text from information_schema.columns
     where table_schema = 'public' and table_name = 'categories'
       and column_name in (
         'id', 'slug', 'name', 'description', 'tagline', 'parent_id',
         'is_active', 'sort_order', 'created_by', 'created_at', 'updated_at'
       )`,
    'true',
    'categories: categories table has expected columns'
  );

  await expectText(
    `select (count(*) = 12)::text from information_schema.columns
     where table_schema = 'public' and table_name = 'category_suggestions'
       and column_name in (
         'id', 'suggested_by', 'name', 'description', 'parent_id', 'status',
         'admin_note', 'reviewed_by', 'reviewed_at', 'created_category_id',
         'created_at', 'updated_at'
       )`,
    'true',
    'categories: category_suggestions table has expected columns'
  );

  await expectText(
    `select bool_and(c.relrowsecurity)::text
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relname in ('categories', 'category_suggestions')`,
    'true',
    'categories: RLS enabled on categories and category_suggestions'
  );

  await expectText(
    `select (count(*) = 5 and count(distinct policyname) = 5)::text
     from pg_policies
     where schemaname = 'public'
       and policyname in (
         'categories_select_public', 'categories_select_founder',
         'category_suggestions_select_own', 'category_suggestions_select_founder',
         'category_suggestions_insert_own'
       )`,
    'true',
    'categories: expected policies exist'
  );

  await expectText(
    `select (count(*) = 3)::text
     from pg_trigger t
     join pg_class c on c.oid = t.tgrelid
     join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and not t.tgisinternal
       and t.tgname in (
         'categories_guard_hierarchy', 'categories_set_updated_at',
         'category_suggestions_set_updated_at'
       )`,
    'true',
    'categories: expected triggers exist'
  );

  await expectText(
    `select (count(*) = 4)::text
     from pg_indexes
     where schemaname = 'public'
       and indexname in (
         'categories_name_unique', 'categories_parent_idx',
         'category_suggestions_pending_unique', 'category_suggestions_status_idx'
       )`,
    'true',
    'categories: expected indexes exist'
  );

  await expectText(
    `select (count(*) = 6)::text
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in (
         'category_is_public', 'guard_category_hierarchy',
         'admin_create_category', 'admin_update_category',
         'admin_set_category_active', 'admin_review_category_suggestion'
       )`,
    'true',
    'categories: expected functions exist'
  );

  await expectText(
    `select bool_and(
       p.prosecdef
       and coalesce(array_to_string(p.proconfig, ','), '') like '%search_path=""%'
     )::text
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in (
         'category_is_public', 'guard_category_hierarchy',
         'admin_create_category', 'admin_update_category',
         'admin_set_category_active', 'admin_review_category_suggestion'
       )`,
    'true',
    'categories: privileged functions are SECURITY DEFINER with empty search_path'
  );

  await expectText(
    `select (
       not has_column_privilege('anon', 'public.categories', 'created_by', 'SELECT')
       and not has_column_privilege('authenticated', 'public.categories', 'created_by', 'SELECT')
     )::text`,
    'true',
    'categories: created_by hidden from anon and authenticated'
  );

  await expectText(
    `select (
       not has_table_privilege('anon', 'public.categories', 'INSERT')
       and not has_table_privilege('anon', 'public.categories', 'UPDATE')
       and not has_table_privilege('anon', 'public.categories', 'DELETE')
       and not has_table_privilege('authenticated', 'public.categories', 'INSERT')
       and not has_table_privilege('authenticated', 'public.categories', 'UPDATE')
       and not has_table_privilege('authenticated', 'public.categories', 'DELETE')
       and not has_table_privilege('anon', 'public.category_suggestions', 'SELECT')
       and not has_table_privilege('anon', 'public.category_suggestions', 'INSERT')
       and not has_table_privilege('anon', 'public.category_suggestions', 'UPDATE')
       and not has_table_privilege('anon', 'public.category_suggestions', 'DELETE')
       and has_table_privilege('authenticated', 'public.category_suggestions', 'SELECT')
       and has_any_column_privilege('authenticated', 'public.category_suggestions', 'INSERT')
       and not has_table_privilege('authenticated', 'public.category_suggestions', 'UPDATE')
       and not has_table_privilege('authenticated', 'public.category_suggestions', 'DELETE')
     )::text`,
    'true',
    'categories: least-privilege grants on categories and suggestions'
  );

  await expectText(
    `select (
       not has_function_privilege('anon', 'public.admin_create_category(text,text,text,text,uuid,integer)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.admin_update_category(uuid,text,text,text,integer)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.admin_set_category_active(uuid,boolean)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.admin_review_category_suggestion(uuid,text,text,text)', 'EXECUTE')
       and has_function_privilege('authenticated', 'public.admin_create_category(text,text,text,text,uuid,integer)', 'EXECUTE')
       and has_function_privilege('authenticated', 'public.admin_update_category(uuid,text,text,text,integer)', 'EXECUTE')
       and has_function_privilege('authenticated', 'public.admin_set_category_active(uuid,boolean)', 'EXECUTE')
       and has_function_privilege('authenticated', 'public.admin_review_category_suggestion(uuid,text,text,text)', 'EXECUTE')
     )::text`,
    'true',
    'categories: admin RPC execute grants restricted to authenticated/service roles'
  );

  await expectText('select count(*)::text from public.categories', '63', 'data: 63 categories seeded');
  await expectText(
    'select count(*)::text from public.categories where parent_id is null',
    '17',
    'data: 17 top-level categories seeded'
  );
  await expectText(
    'select count(*)::text from public.categories where parent_id is not null',
    '46',
    'data: 46 subcategories seeded'
  );
  await expectText(
    `select string_agg(slug, ',' order by sort_order) =
       'food-groceries,fashion,electronics,phones-accessories,vehicles,property,agriculture,home-garden,beauty-personal-care,health-medical,building-construction,education-school,sports-recreation,business-equipment,services,other,jobs'
     from public.categories where parent_id is null`,
    'true',
    'data: exact 17 top-level category slugs in order'
  );
  await expectText(
    `select (
       (select count(*) = 0 from public.categories c
        join public.categories p on p.id = c.parent_id
        where c.parent_id is not null and p.parent_id is not null)
       and (select count(*) = 63 from public.categories where is_active)
       and (select count(*) = 46 from public.categories c
            join public.categories p on p.id = c.parent_id
            where c.parent_id is not null and p.parent_id is null and p.is_active)
     )::text`,
    'true',
    'data: single subcategory level and all seeded categories active'
  );

  // Stage 1 did not disturb location data or legacy columns.
  await expectText(
    `select (
       (select count(*) = 16 from public.districts)
       and (select count(*) = 285 from public.localities)
       and (select count(*) = 2 from information_schema.columns
            where table_schema = 'public' and table_name = 'profiles'
              and column_name in ('district_id', 'locality_id'))
       and (select count(*) = 4 from information_schema.columns
            where table_schema = 'public' and table_name = 'seller_profiles'
              and column_name in ('city', 'area', 'district_id', 'locality_id'))
     )::text`,
    'true',
    'categories: Stage 1 location data and legacy profile fields unchanged'
  );
  console.log(`Stage 1b categories checks passed: ${checks - beforeCategories}`);

  // -------------------------------------------------------------------------
  // Confirm the pending listings migration was NOT applied
  // -------------------------------------------------------------------------
  const beforeListingsAbsence = checks;

  await expectText(
    `select (to_regclass('public.listings') is null)::text`,
    'true',
    'listings: table public.listings does not exist'
  );

  await expectText(
    `select (
       string_agg(tablename, ',' order by tablename) =
       'categories,category_suggestions,districts,localities,profiles,seller_profiles,staff_roles'
     )::text
     from pg_tables where schemaname = 'public'`,
    'true',
    'listings: public tables contain only base and Stage 1 tables'
  );

  await expectText(
    `select (count(*) = 0)::text
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in (
         'listing_features_valid', 'listing_is_public',
         'guard_listing_write', 'sync_listing_seller_snapshot'
       )`,
    'true',
    'listings: no listings functions exist'
  );

  await expectText(
    `select (count(*) = 0)::text
     from pg_trigger t
     join pg_class c on c.oid = t.tgrelid
     join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and not t.tgisinternal
       and t.tgname in (
         'listings_set_updated_at', 'listings_guard_write',
         'seller_profiles_sync_listings'
       )`,
    'true',
    'listings: no listings triggers exist'
  );

  await expectText(
    `select (count(*) = 0)::text
     from pg_policies
     where schemaname = 'public'
       and (tablename = 'listings' or policyname like 'listings\\_%' escape '\\')`,
    'true',
    'listings: no listings policies exist'
  );

  console.log(`listings absence checks passed: ${checks - beforeListingsAbsence}`);
  console.log(`Stage 1 independent tests passed: ${checks} checks`);
  console.log('confirmed: listings migration remains pending');
}

try {
  await main();
  await db?.close();
} catch (error) {
  console.error('Stage 1 tests FAILED:');
  console.error(error?.message ?? error);
  try {
    await db?.close();
  } catch {
    // ignore close errors
  }
  process.exit(1);
}
