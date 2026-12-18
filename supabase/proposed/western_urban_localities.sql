-- Salone Market — PROPOSED Western Urban locality additions (NOT APPLIED)
-- ---------------------------------------------------------------------------
-- This file is intentionally outside supabase/migrations so it is never
-- applied automatically by `supabase db push`. It is prepared separately for
-- review and approval. Only apply it after the Stage 1 locations migration
-- (20261214120000_locations.sql) has been applied and tested.
--
-- Purpose: broaden verified coverage of Western Urban (Freetown), which the
-- initial directory seed only covers with the city of Freetown itself.
-- Freetown (city) is already seeded and is not repeated.
--
-- Authoritative district evidence (National Electoral Commission / Electoral
-- Commission for Sierra Leone ward delimitation reports):
--   - NEC 2017 Ward Boundary Delimitation Report:
--     https://necsl.org/files/pdf/documents/bd-ward%20description%20and%20maps.pdf
--     * "Western Area Rural District Council" section (wards 372-398):
--       wards 386, 389 and 390 cover Goderich-Funkia, Gbendembu and
--       Goderich-Adonkia/Milton Margai Areas. Goderich is therefore in
--       Western Area Rural, NOT Western Urban, and is deliberately excluded.
--     * "Freetown City Council" section (wards 399-446):
--       wards 436 and 437 include Hill Station (with New England/Hill Cut and
--       Wilberforce); wards 442, 444 and 445 include Lumley Area. Freetown
--       City Council wards correspond to Western Urban/Freetown.
--   - NEC 2008 Local Council Ward Boundary Delimitation Report
--     (mirrored at https://www.electionpassport.com/files/2008-Local-Council-Ward-Boundary-Delimitation-v2.pdf):
--     * Wards 332-335 are labelled "(Western Rural District Council)" and
--       cover Goderich-Gbendembu, Goderich Adonkia/Milton Margai and
--       Goderich-Funkia Sections.
--     * Wards 385/386 and 393/394 are labelled "(Freetown City Council)" and
--       cover Hill Station/New England-Hill Cut and Lumley Section.
--
-- Supporting Wikipedia evidence for the remaining entries (no names invented):
--   - https://en.wikipedia.org/wiki/Category:Neighbourhoods_in_Freetown
--     lists Aberdeen, Allen Town, Brookfields, Cline Town, Kissy, Kroo Bay,
--     Maroon Town, Murray Town, Settler Town, Tower Hill, Wellington and
--     Wilberforce (Goderich was removed from this proposal).
--   - https://en.wikipedia.org/wiki/Freetown
--     describes Hill Station as a West End neighbourhood (supporting kind
--     'neighbourhood') and refers to the Aberdeen-Lumley area.
--   - https://en.wikipedia.org/wiki/Fourah_Bay
--     describes Fourah Bay as a neighbourhood in the East end of Freetown.
--   - https://en.wikipedia.org/wiki/Goderich,_Sierra_Leone
--     also places Goderich in Western Area Rural District.
--
-- All entries are idempotent and non-destructive (on conflict do nothing).
-- They attach to the existing western-urban district by slug.
--
-- Suggested post-apply verification:
--   select count(*) from public.localities l
--   join public.districts d on d.id = l.district_id
--   where d.slug = 'western-urban';            -- expected: 16 (Freetown + 15)
--   select count(*) from public.localities;    -- expected: 300 (285 + 15)
--
-- Goderich is intentionally not inserted into any district by this proposal.
-- If a Western Rural addition is desired later, it should be reviewed and
-- approved separately (adding it there would make Western Rural 37 and the
-- overall total 301).
-- ---------------------------------------------------------------------------

insert into public.localities (district_id, slug, name, kind, aliases)
select d.id, v.slug, v.name, v.kind, v.aliases
from public.districts d
join (
  values
    ('aberdeen', 'Aberdeen', 'neighbourhood', array[]::text[]),
    ('allen-town', 'Allen Town', 'neighbourhood', array[]::text[]),
    ('brookfields', 'Brookfields', 'neighbourhood', array[]::text[]),
    ('cline-town', 'Cline Town', 'neighbourhood', array[]::text[]),
    ('fourah-bay', 'Fourah Bay', 'neighbourhood', array[]::text[]),
    ('hill-station', 'Hill Station', 'neighbourhood', array[]::text[]),
    ('kissy', 'Kissy', 'neighbourhood', array[]::text[]),
    ('kroo-bay', 'Kroo Bay', 'community', array[]::text[]),
    ('lumley', 'Lumley', 'neighbourhood', array[]::text[]),
    ('maroon-town', 'Maroon Town', 'neighbourhood', array[]::text[]),
    ('murray-town', 'Murray Town', 'neighbourhood', array[]::text[]),
    ('settler-town', 'Settler Town', 'neighbourhood', array[]::text[]),
    ('tower-hill', 'Tower Hill', 'neighbourhood', array[]::text[]),
    ('wellington', 'Wellington', 'neighbourhood', array[]::text[]),
    ('wilberforce', 'Wilberforce', 'neighbourhood', array[]::text[])
) as v(slug, name, kind, aliases)
  on true
where d.slug = 'western-urban'
on conflict do nothing;
