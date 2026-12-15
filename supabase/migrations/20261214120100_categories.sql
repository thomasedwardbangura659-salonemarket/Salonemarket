-- Salone Market — dynamic product categories, subcategories and suggestions
-- Additive migration. Preserves the original eight category slugs so existing
-- listings stay attached to the same categories, while adding the expanded
-- category set and subcategories. Administrators manage categories through
-- founder-checked SECURITY DEFINER RPCs. Sellers may suggest new categories;
-- suggestions stay private until an administrator approves them.

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  description text not null default '' check (char_length(description) <= 600),
  tagline text not null default '' check (char_length(tagline) <= 120),
  parent_id uuid references public.categories (id) on delete restrict,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists categories_name_unique
  on public.categories (lower(name));
create index if not exists categories_parent_idx
  on public.categories (parent_id);

-- Enforce the single subcategory level at table level, not only inside RPCs.
create or replace function public.guard_category_hierarchy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.parent_id is not null then
    if not exists (
      select 1
      from public.categories p
      where p.id = new.parent_id
        and p.parent_id is null
    ) then
      raise exception 'Subcategories can only be placed under a top-level category.'
        using errcode = '23514';
    end if;

    if tg_op = 'UPDATE' and exists (
      select 1
      from public.categories c
      where c.parent_id = new.id
    ) then
      raise exception 'A category with subcategories cannot itself become a subcategory.'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_category_hierarchy() from public, anon, authenticated;

drop trigger if exists categories_guard_hierarchy on public.categories;
create trigger categories_guard_hierarchy
  before insert or update of parent_id on public.categories
  for each row execute function public.guard_category_hierarchy();

comment on table public.categories is
  'Marketplace categories and subcategories (parent_id). Slugs are stable and used in public URLs.';

drop trigger if exists categories_set_updated_at on public.categories;
create trigger categories_set_updated_at
  before update on public.categories
  for each row execute function public.set_updated_at();

-- A category is public when it is active and, if it is a subcategory, its
-- parent is active too. SECURITY DEFINER avoids recursive RLS evaluation.
create or replace function public.category_is_public(p_category_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.categories c
    left join public.categories p on p.id = c.parent_id
    where c.id = p_category_id
      and c.is_active
      and (c.parent_id is null or p.is_active)
  );
$$;

comment on function public.category_is_public(uuid) is
  'True when a category is active and its parent (if any) is active.';

revoke all on function public.category_is_public(uuid) from public, anon;
grant execute on function public.category_is_public(uuid) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Seed the expanded category list (existing slugs preserved)
-- ---------------------------------------------------------------------------

insert into public.categories (slug, name, tagline, description, sort_order)
values
  ('food-groceries', 'Food and Groceries', 'Rice, produce & essentials', 'Rice, fresh produce, cooking essentials, drinks and everyday groceries from sellers across Sierra Leone.', 1),
  ('fashion', 'Clothing and Fashion', 'Clothing, shoes & accessories', 'Clothing, footwear, fabrics and accessories — new and pre-loved.', 2),
  ('electronics', 'Electronics', 'Laptops, TVs & gadgets', 'Laptops, televisions, audio and other electronics from sellers across the country.', 3),
  ('phones-accessories', 'Phones and Accessories', 'Smartphones, chargers & cases', 'Smartphones, phone accessories, chargers and repair parts.', 4),
  ('vehicles', 'Vehicles and Motorcycles', 'Cars, bikes & spare parts', 'Cars, motorcycles, pickups and spare parts for work and family life.', 5),
  ('property', 'Property and Real Estate', 'Houses, rentals & land', 'Homes, apartments and land for rent or sale in Sierra Leone''s growing towns.', 6),
  ('agriculture', 'Agriculture and Farming', 'Farm produce, seeds & tools', 'Farm produce, seeds, tools, livestock and supplies from local producers.', 7),
  ('home-garden', 'Furniture and Home Appliances', 'Furniture, appliances & home', 'Furniture, appliances and home essentials for every household.', 8),
  ('beauty-personal-care', 'Beauty and Personal Care', 'Skincare, haircare & cosmetics', 'Skincare, haircare, cosmetics and personal care products.', 9),
  ('health-medical', 'Health and Medical Supplies', 'Medical supplies & wellness', 'Medical supplies, personal health products and wellness essentials.', 10),
  ('building-construction', 'Building and Construction Materials', 'Cement, timber, tools & fixtures', 'Cement, timber, roofing, tools, hardware and construction materials.', 11),
  ('education-school', 'Education and School Supplies', 'Books, uniforms & learning aids', 'Textbooks, stationery, school uniforms and learning materials.', 12),
  ('sports-recreation', 'Sports and Recreation', 'Sports gear & outdoor equipment', 'Sports equipment, fitness gear and outdoor recreation items.', 13),
  ('business-equipment', 'Business Equipment', 'Office, shop & industrial equipment', 'Office equipment, shop fittings, machinery and business supplies.', 14),
  ('services', 'Services', 'Repairs, trades & professional services', 'Repairs, tailoring, cleaning and professional services near you.', 15),
  ('other', 'Other Items', 'Everything else', 'Items that do not fit another category.', 16),
  ('jobs', 'Jobs', 'Full-time & part-time', 'Full-time, part-time and freelance opportunities across the country.', 17)
on conflict (slug) do nothing;

insert into public.categories (slug, name, tagline, description, parent_id, sort_order)
select v.slug, v.name, v.tagline, v.description, p.id, v.sort_order
from (
  values
  ('food-groceries', 'rice-grains', 'Rice & Grains', '', '', 1),
  ('food-groceries', 'cooking-essentials', 'Cooking Essentials', '', '', 2),
  ('food-groceries', 'beverages', 'Beverages', '', '', 3),
  ('food-groceries', 'fresh-produce', 'Fresh Produce', '', '', 4),
  ('fashion', 'mens-clothing', 'Men''s Clothing', '', '', 1),
  ('fashion', 'womens-clothing', 'Women''s Clothing', '', '', 2),
  ('fashion', 'shoes-accessories', 'Shoes & Accessories', '', '', 3),
  ('fashion', 'fabrics-tailoring', 'Fabrics & Tailoring', '', '', 4),
  ('electronics', 'laptops-computers', 'Laptops & Computers', '', '', 1),
  ('electronics', 'audio-video', 'Audio & Video', '', '', 2),
  ('electronics', 'tv-home-electronics', 'TVs & Home Electronics', '', '', 3),
  ('phones-accessories', 'smartphones', 'Smartphones', '', '', 1),
  ('phones-accessories', 'phone-accessories', 'Phone Accessories & Chargers', '', '', 2),
  ('vehicles', 'cars', 'Cars', '', '', 1),
  ('vehicles', 'motorcycles', 'Motorcycles', '', '', 2),
  ('vehicles', 'vehicle-parts', 'Spare Parts & Accessories', '', '', 3),
  ('property', 'houses-sale', 'Houses for Sale', '', '', 1),
  ('property', 'property-rentals', 'Rentals', '', '', 2),
  ('property', 'land-plots', 'Land & Plots', '', '', 3),
  ('agriculture', 'crops-produce', 'Crops & Produce', '', '', 1),
  ('agriculture', 'seeds-farm-tools', 'Seeds & Farm Tools', '', '', 2),
  ('agriculture', 'livestock-poultry', 'Livestock & Poultry', '', '', 3),
  ('home-garden', 'furniture', 'Furniture', '', '', 1),
  ('home-garden', 'kitchen-appliances', 'Kitchen & Home Appliances', '', '', 2),
  ('home-garden', 'home-essentials', 'Home Essentials', '', '', 3),
  ('beauty-personal-care', 'skincare', 'Skincare', '', '', 1),
  ('beauty-personal-care', 'haircare', 'Haircare', '', '', 2),
  ('beauty-personal-care', 'cosmetics-fragrance', 'Cosmetics & Fragrance', '', '', 3),
  ('health-medical', 'medical-supplies', 'Medical Supplies', '', '', 1),
  ('health-medical', 'wellness-personal-health', 'Wellness & Personal Health', '', '', 2),
  ('building-construction', 'cement-building-materials', 'Cement & Building Materials', '', '', 1),
  ('building-construction', 'timber-wood', 'Timber & Wood', '', '', 2),
  ('building-construction', 'tools-hardware', 'Tools & Hardware', '', '', 3),
  ('building-construction', 'plumbing-electrical', 'Plumbing & Electrical', '', '', 4),
  ('education-school', 'books-stationery', 'Books & Stationery', '', '', 1),
  ('education-school', 'school-uniforms-bags', 'School Uniforms & Bags', '', '', 2),
  ('education-school', 'learning-aids', 'Learning Aids', '', '', 3),
  ('sports-recreation', 'sports-gear', 'Sports Gear', '', '', 1),
  ('sports-recreation', 'fitness-equipment', 'Fitness Equipment', '', '', 2),
  ('sports-recreation', 'outdoor-recreation', 'Outdoor & Recreation', '', '', 3),
  ('business-equipment', 'office-equipment', 'Office Equipment', '', '', 1),
  ('business-equipment', 'shop-retail-equipment', 'Shop & Retail Equipment', '', '', 2),
  ('business-equipment', 'industrial-machinery', 'Industrial & Machinery', '', '', 3),
  ('services', 'repairs-maintenance', 'Repairs & Maintenance', '', '', 1),
  ('services', 'professional-services', 'Professional Services', '', '', 2),
  ('services', 'personal-home-services', 'Personal & Home Services', '', '', 3)
) as v(parent_slug, slug, name, tagline, description, sort_order)
join public.categories p on p.slug = v.parent_slug and p.parent_id is null
on conflict (slug) do nothing;

-- ---------------------------------------------------------------------------
-- Seller category suggestions (pending until an administrator approves)
-- ---------------------------------------------------------------------------

create table if not exists public.category_suggestions (
  id uuid primary key default gen_random_uuid(),
  suggested_by uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  description text not null check (char_length(btrim(description)) between 10 and 600),
  parent_id uuid references public.categories (id) on delete set null,
  status text not null default 'pending' check (
    status in ('pending', 'approved', 'rejected')
  ),
  admin_note text check (admin_note is null or char_length(admin_note) <= 400),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  created_category_id uuid references public.categories (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists category_suggestions_pending_unique
  on public.category_suggestions (suggested_by, lower(name))
  where status = 'pending';
create index if not exists category_suggestions_status_idx
  on public.category_suggestions (status, created_at desc);

comment on table public.category_suggestions is
  'Categories suggested by sellers. Only an administrator can approve (publish) or reject them.';

drop trigger if exists category_suggestions_set_updated_at on public.category_suggestions;
create trigger category_suggestions_set_updated_at
  before update on public.category_suggestions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row level security and least-privilege grants
-- ---------------------------------------------------------------------------

alter table public.categories enable row level security;
alter table public.category_suggestions enable row level security;

revoke all on table public.categories from anon, authenticated;
-- Exclude created_by (founder account UUID) from public/founder-readable columns.
grant select (
  id, slug, name, description, tagline, parent_id, is_active, sort_order, created_at, updated_at
) on table public.categories to anon, authenticated;
grant all on table public.categories to service_role;

drop policy if exists "categories_select_public" on public.categories;
create policy "categories_select_public"
  on public.categories for select
  to anon, authenticated
  using (public.category_is_public(id));

drop policy if exists "categories_select_founder" on public.categories;
create policy "categories_select_founder"
  on public.categories for select
  to authenticated
  using (public.is_founder());

revoke all on table public.category_suggestions from anon, authenticated;
grant select on table public.category_suggestions to authenticated;
grant insert (suggested_by, name, description, parent_id)
  on table public.category_suggestions to authenticated;
grant all on table public.category_suggestions to service_role;

drop policy if exists "category_suggestions_select_own" on public.category_suggestions;
create policy "category_suggestions_select_own"
  on public.category_suggestions for select
  to authenticated
  using (auth.uid() = suggested_by);

drop policy if exists "category_suggestions_select_founder" on public.category_suggestions;
create policy "category_suggestions_select_founder"
  on public.category_suggestions for select
  to authenticated
  using (public.is_founder());

drop policy if exists "category_suggestions_insert_own" on public.category_suggestions;
create policy "category_suggestions_insert_own"
  on public.category_suggestions for insert
  to authenticated
  with check (
    auth.uid() = suggested_by
    and status = 'pending'
    and admin_note is null
    and reviewed_by is null
    and reviewed_at is null
    and created_category_id is null
    -- Only accounts with a seller profile may suggest categories.
    and exists (
      select 1
      from public.seller_profiles sp
      where sp.user_id = auth.uid()
    )
    -- A suggested parent must be an active top-level category.
    and (
      parent_id is null
      or exists (
        select 1
        from public.categories c
        where c.id = category_suggestions.parent_id
          and c.parent_id is null
          and c.is_active
      )
    )
  );

-- ---------------------------------------------------------------------------
-- Founder-only category management RPCs
-- ---------------------------------------------------------------------------

create or replace function public.admin_create_category(
  p_name text,
  p_slug text,
  p_description text default '',
  p_tagline text default '',
  p_parent_id uuid default null,
  p_sort_order integer default 0
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_description text := btrim(coalesce(p_description, ''));
  v_tagline text := btrim(coalesce(p_tagline, ''));
  v_sort integer := coalesce(p_sort_order, 0);
  v_parent public.categories%rowtype;
  v_id uuid;
begin
  if not public.is_founder() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'Enter a category name between 2 and 80 characters.'
      using errcode = '22023';
  end if;

  if v_slug = '' then
    v_slug := public.slugify_text(v_name);
  end if;

  if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(v_slug) > 80 then
    raise exception 'Enter a valid slug using lowercase letters, numbers and hyphens.'
      using errcode = '22023';
  end if;

  if char_length(v_description) > 600 then
    raise exception 'Keep the description under 600 characters.' using errcode = '22023';
  end if;

  if char_length(v_tagline) > 120 then
    raise exception 'Keep the tagline under 120 characters.' using errcode = '22023';
  end if;

  if p_parent_id is not null then
    select * into v_parent
    from public.categories
    where id = p_parent_id;

    if not found then
      raise exception 'Parent category not found.' using errcode = 'P0002';
    end if;

    if v_parent.parent_id is not null then
      raise exception 'Subcategories can only be created under a top-level category.'
        using errcode = '22023';
    end if;
  end if;

  begin
    insert into public.categories (
      slug, name, description, tagline, parent_id, sort_order, created_by
    )
    values (
      v_slug, v_name, v_description, v_tagline, p_parent_id, v_sort, auth.uid()
    )
    returning id into v_id;
  exception when unique_violation then
    raise exception 'A category with this name or slug already exists.'
      using errcode = '23505';
  end;

  return v_id;
end;
$$;

comment on function public.admin_create_category(text, text, text, text, uuid, integer) is
  'Founder-only: creates a top-level category or a subcategory (p_parent_id).';

create or replace function public.admin_update_category(
  p_category_id uuid,
  p_name text,
  p_description text default '',
  p_tagline text default '',
  p_sort_order integer default 0
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_description text := btrim(coalesce(p_description, ''));
  v_tagline text := btrim(coalesce(p_tagline, ''));
  v_sort integer := coalesce(p_sort_order, 0);
begin
  if not public.is_founder() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  perform 1
  from public.categories
  where id = p_category_id
  for update;

  if not found then
    raise exception 'Category not found.' using errcode = 'P0002';
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'Enter a category name between 2 and 80 characters.'
      using errcode = '22023';
  end if;

  if char_length(v_description) > 600 then
    raise exception 'Keep the description under 600 characters.' using errcode = '22023';
  end if;

  if char_length(v_tagline) > 120 then
    raise exception 'Keep the tagline under 120 characters.' using errcode = '22023';
  end if;

  begin
    update public.categories
    set name = v_name,
        description = v_description,
        tagline = v_tagline,
        sort_order = v_sort
    where id = p_category_id;
  exception when unique_violation then
    raise exception 'A category with this name already exists.'
      using errcode = '23505';
  end;
end;
$$;

comment on function public.admin_update_category(uuid, text, text, text, integer) is
  'Founder-only: edits a category name, description, tagline and sort order. Slug stays stable.';

create or replace function public.admin_set_category_active(
  p_category_id uuid,
  p_is_active boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_founder() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  update public.categories
  set is_active = coalesce(p_is_active, false)
  where id = p_category_id;

  if not found then
    raise exception 'Category not found.' using errcode = 'P0002';
  end if;
end;
$$;

comment on function public.admin_set_category_active(uuid, boolean) is
  'Founder-only: activates or deactivates a category. Inactive categories are hidden publicly.';

create or replace function public.admin_review_category_suggestion(
  p_suggestion_id uuid,
  p_decision text,
  p_slug text default null,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_suggestion public.category_suggestions%rowtype;
  v_slug text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_parent uuid;
  v_sort integer;
  v_id uuid;
begin
  if not public.is_founder() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception 'Invalid suggestion decision.' using errcode = '22023';
  end if;

  if v_note is not null and char_length(v_note) > 400 then
    raise exception 'Keep the review note under 400 characters.' using errcode = '22023';
  end if;

  select * into v_suggestion
  from public.category_suggestions
  where id = p_suggestion_id
  for update;

  if not found then
    raise exception 'Category suggestion not found.' using errcode = 'P0002';
  end if;

  if v_suggestion.status <> 'pending' then
    raise exception 'This suggestion has already been reviewed.' using errcode = '22023';
  end if;

  if p_decision = 'rejected' then
    update public.category_suggestions
    set status = 'rejected',
        admin_note = v_note,
        reviewed_by = auth.uid(),
        reviewed_at = now()
    where id = v_suggestion.id;

    return null;
  end if;

  v_slug := lower(btrim(coalesce(p_slug, '')));
  if v_slug = '' then
    v_slug := public.slugify_text(v_suggestion.name);
  end if;

  if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(v_slug) > 80 then
    raise exception 'Enter a valid slug using lowercase letters, numbers and hyphens.'
      using errcode = '22023';
  end if;

  v_parent := v_suggestion.parent_id;
  if v_parent is not null then
    if not exists (
      select 1 from public.categories
      where id = v_parent and parent_id is null and is_active
    ) then
      raise exception 'The suggested parent category is no longer available.'
        using errcode = '22023';
    end if;
  end if;

  select coalesce(max(c.sort_order), 0) + 1
  into v_sort
  from public.categories c
  where c.parent_id is not distinct from v_parent;

  begin
    insert into public.categories (
      slug, name, description, tagline, parent_id, sort_order, is_active, created_by
    )
    values (
      v_slug,
      btrim(v_suggestion.name),
      btrim(v_suggestion.description),
      '',
      v_parent,
      v_sort,
      true,
      auth.uid()
    )
    returning id into v_id;
  exception when unique_violation then
    raise exception 'A category with this name or slug already exists. Use a different slug or reject the suggestion.'
      using errcode = '23505';
  end;

  update public.category_suggestions
  set status = 'approved',
      admin_note = v_note,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      created_category_id = v_id
  where id = v_suggestion.id;

  return v_id;
end;
$$;

comment on function public.admin_review_category_suggestion(uuid, text, text, text) is
  'Founder-only: approves (publishes as a category) or rejects a seller category suggestion.';

revoke all on function public.admin_create_category(text, text, text, text, uuid, integer) from public, anon;
revoke all on function public.admin_update_category(uuid, text, text, text, integer) from public, anon;
revoke all on function public.admin_set_category_active(uuid, boolean) from public, anon;
revoke all on function public.admin_review_category_suggestion(uuid, text, text, text) from public, anon;

grant execute on function public.admin_create_category(text, text, text, text, uuid, integer) to authenticated, service_role;
grant execute on function public.admin_update_category(uuid, text, text, text, integer) to authenticated, service_role;
grant execute on function public.admin_set_category_active(uuid, boolean) to authenticated, service_role;
grant execute on function public.admin_review_category_suggestion(uuid, text, text, text) to authenticated, service_role;
