-- Salone Market — Sierra Leone location coverage (16 districts + localities)
-- Additive migration. Run once after the founder admin migration.
-- Seeds the 16 districts and verified towns/communities used by the site.
--
-- Sources: Wikipedia district pages (16 districts after Falaba and Karene were
-- created in 2017) and the chiefdom headquarters list on sierra-leone.org.

create table if not exists public.districts (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name text not null unique check (char_length(btrim(name)) between 2 and 80),
  province text not null check (
    province in ('Eastern', 'Northern', 'North West', 'Southern', 'Western')
  ),
  capital text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.localities (
  id uuid primary key default gen_random_uuid(),
  district_id uuid not null references public.districts (id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  kind text not null default 'town' check (
    kind in ('city', 'town', 'community', 'village', 'neighbourhood')
  ),
  aliases text[] not null default '{}',
  is_active boolean not null default true,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (district_id, slug)
);

create unique index if not exists localities_district_name_unique
  on public.localities (district_id, lower(name));
create index if not exists localities_district_idx
  on public.localities (district_id);

comment on table public.districts is
  'The 16 districts of Sierra Leone with province and capital.';
comment on table public.localities is
  'Towns, cities, communities and neighbourhoods within a district. Administrators can add missing places.';

drop trigger if exists districts_set_updated_at on public.districts;
create trigger districts_set_updated_at
  before update on public.districts
  for each row execute function public.set_updated_at();

drop trigger if exists localities_set_updated_at on public.localities;
create trigger localities_set_updated_at
  before update on public.localities
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Seed the 16 districts
-- ---------------------------------------------------------------------------

insert into public.districts (slug, name, province, capital, sort_order)
values
  ('kailahun', 'Kailahun', 'Eastern', 'Kailahun', 1),
  ('kenema', 'Kenema', 'Eastern', 'Kenema', 2),
  ('kono', 'Kono', 'Eastern', 'Koidu Town', 3),
  ('bombali', 'Bombali', 'Northern', 'Makeni', 4),
  ('falaba', 'Falaba', 'Northern', 'Bendugu', 5),
  ('koinadugu', 'Koinadugu', 'Northern', 'Kabala', 6),
  ('tonkolili', 'Tonkolili', 'Northern', 'Magburaka', 7),
  ('kambia', 'Kambia', 'North West', 'Kambia', 8),
  ('karene', 'Karene', 'North West', 'Kamakwie', 9),
  ('port-loko', 'Port Loko', 'North West', 'Port Loko', 10),
  ('bo', 'Bo', 'Southern', 'Bo', 11),
  ('bonthe', 'Bonthe', 'Southern', 'Bonthe', 12),
  ('moyamba', 'Moyamba', 'Southern', 'Moyamba', 13),
  ('pujehun', 'Pujehun', 'Southern', 'Pujehun', 14),
  ('western-rural', 'Western Rural', 'Western', 'Waterloo', 15),
  ('western-urban', 'Western Urban', 'Western', 'Freetown', 16)
on conflict (slug) do nothing;

-- ---------------------------------------------------------------------------
-- Seed verified localities
-- ---------------------------------------------------------------------------

insert into public.localities (district_id, slug, name, kind, aliases)
select d.id, v.slug, v.name, v.kind, v.aliases
from public.districts d
join (
  values
  ('kailahun', 'segbwema', 'Segbwema', 'town', array[]::text[]),
  ('kailahun', 'kailahun', 'Kailahun', 'city', array[]::text[]),
  ('kailahun', 'pendembu', 'Pendembu', 'town', array[]::text[]),
  ('kailahun', 'koindu', 'Koindu', 'town', array[]::text[]),
  ('kailahun', 'daru', 'Daru', 'town', array[]::text[]),
  ('kailahun', 'bunumbu', 'Bunumbu', 'town', array[]::text[]),
  ('kailahun', 'baiwala', 'Baiwala', 'town', array[]::text[]),
  ('kailahun', 'dea', 'Dea', 'town', array[]::text[]),
  ('kailahun', 'kangama', 'Kangama', 'town', array[]::text[]),
  ('kailahun', 'buedu', 'Buedu', 'town', array[]::text[]),
  ('kailahun', 'jojoima', 'Jojoima', 'town', array[]::text[]),
  ('kailahun', 'mobai', 'Mobai', 'town', array[]::text[]),
  ('kailahun', 'manowa', 'Manowa', 'town', array[]::text[]),
  ('kailahun', 'sandaru', 'Sandaru', 'town', array['Sandar']::text[]),
  ('kailahun', 'bandajuma', 'Bandajuma', 'town', array[]::text[]),
  ('kailahun', 'gbeika', 'Gbeika', 'town', array[]::text[]),
  ('kenema', 'kenema', 'Kenema', 'city', array[]::text[]),
  ('kenema', 'tongo', 'Tongo', 'town', array[]::text[]),
  ('kenema', 'blama', 'Blama', 'town', array[]::text[]),
  ('kenema', 'yomboma', 'Yomboma', 'town', array[]::text[]),
  ('kenema', 'boajibu', 'Boajibu', 'town', array[]::text[]),
  ('kenema', 'ngegbema', 'Ngegbema', 'town', array[]::text[]),
  ('kenema', 'tungea', 'Tungea', 'town', array['Tungeh','Tungie']::text[]),
  ('kenema', 'barma', 'Barma', 'town', array[]::text[]),
  ('kenema', 'giehun', 'Giehun', 'town', array[]::text[]),
  ('kenema', 'gorahun', 'Gorahun', 'town', array[]::text[]),
  ('kenema', 'hangha', 'Hangha', 'town', array[]::text[]),
  ('kenema', 'panguma', 'Panguma', 'town', array[]::text[]),
  ('kenema', 'pendemu', 'Pendemu', 'town', array[]::text[]),
  ('kenema', 'tokpombu', 'Tokpombu', 'town', array[]::text[]),
  ('kenema', 'wuima', 'Wuima', 'town', array[]::text[]),
  ('kenema', 'baima', 'Baima', 'town', array[]::text[]),
  ('kenema', 'baoma', 'Baoma', 'town', array[]::text[]),
  ('kenema', 'dodo', 'Dodo', 'town', array[]::text[]),
  ('kenema', 'faala', 'Faala', 'town', array[]::text[]),
  ('kenema', 'faama', 'Faama', 'town', array[]::text[]),
  ('kenema', 'gbado', 'Gbado', 'town', array[]::text[]),
  ('kenema', 'giema', 'Giema', 'town', array[]::text[]),
  ('kenema', 'gaura', 'Gaura', 'town', array[]::text[]),
  ('kenema', 'joru', 'Joru', 'town', array[]::text[]),
  ('kenema', 'sembehun', 'Sembehun', 'town', array[]::text[]),
  ('kenema', 'sundumei', 'Sundumei', 'town', array[]::text[]),
  ('kono', 'koidu-town', 'Koidu Town', 'city', array['Koidu']::text[]),
  ('kono', 'motema', 'Motema', 'town', array[]::text[]),
  ('kono', 'yengema', 'Yengema', 'town', array[]::text[]),
  ('kono', 'tombodu', 'Tombodu', 'town', array[]::text[]),
  ('kono', 'yamandu', 'Yamandu', 'town', array[]::text[]),
  ('kono', 'jaiama-nimikor', 'Jaiama Nimikor', 'town', array[]::text[]),
  ('kono', 'jaiama-sewafe', 'Jaiama Sewafe', 'town', array[]::text[]),
  ('kono', 'sewafe', 'Sewafe', 'town', array[]::text[]),
  ('kono', 'njagbwema', 'Njagbwema', 'town', array[]::text[]),
  ('kono', 'koardu', 'Koardu', 'town', array[]::text[]),
  ('kono', 'ngandorhun', 'Ngandorhun', 'town', array[]::text[]),
  ('kono', 'yardu', 'Yardu', 'town', array[]::text[]),
  ('kono', 'kangama', 'Kangama', 'town', array[]::text[]),
  ('kono', 'siama', 'Siama', 'town', array[]::text[]),
  ('kono', 'kamiendor', 'Kamiendor', 'town', array[]::text[]),
  ('kono', 'njaiama', 'Njaiama', 'town', array[]::text[]),
  ('kono', 'kayima', 'Kayima', 'town', array[]::text[]),
  ('kono', 'kainkordu', 'Kainkordu', 'town', array[]::text[]),
  ('kono', 'bayama', 'Bayama', 'town', array[]::text[]),
  ('kono', 'kondewakor', 'Kondewakor', 'town', array[]::text[]),
  ('kono', 'foindu', 'Foindu', 'town', array[]::text[]),
  ('kono', 'kaima', 'Kaima', 'town', array[]::text[]),
  ('kono', 'kombayendeh', 'Kombayendeh', 'town', array[]::text[]),
  ('kono', 'ndoyogbo', 'Ndoyogbo', 'town', array[]::text[]),
  ('kono', 'nemeseidu', 'Nemeseidu', 'town', array[]::text[]),
  ('kono', 'ngiehun', 'Ngiehun', 'town', array[]::text[]),
  ('kono', 'peyima', 'Peyima', 'town', array[]::text[]),
  ('kono', 'seidu', 'Seidu', 'town', array[]::text[]),
  ('kono', 'simbakoro', 'Simbakoro', 'town', array[]::text[]),
  ('kono', 'tefeya', 'Tefeya', 'town', array[]::text[]),
  ('kono', 'tomendeh', 'Tomendeh', 'town', array[]::text[]),
  ('kono', 'quidadu', 'Quidadu', 'town', array[]::text[]),
  ('kono', 'chenedu', 'Chenedu', 'town', array[]::text[]),
  ('kono', 'faada', 'Faada', 'town', array[]::text[]),
  ('kono', 'koakor', 'Koakor', 'town', array[]::text[]),
  ('bombali', 'makeni', 'Makeni', 'city', array[]::text[]),
  ('bombali', 'kamabai', 'Kamabai', 'town', array[]::text[]),
  ('bombali', 'masongbon', 'Masongbon', 'town', array[]::text[]),
  ('bombali', 'hunduwa', 'Hunduwa', 'town', array[]::text[]),
  ('bombali', 'kamaranka', 'Kamaranka', 'town', array[]::text[]),
  ('bombali', 'kalangba', 'Kalangba', 'town', array[]::text[]),
  ('bombali', 'mapaki', 'Mapaki', 'town', array[]::text[]),
  ('bombali', 'binkolo', 'Binkolo', 'town', array[]::text[]),
  ('bombali', 'karina', 'Karina', 'town', array[]::text[]),
  ('bombali', 'kagber', 'Kagber', 'town', array[]::text[]),
  ('bombali', 'kangbori', 'Kangbori', 'town', array[]::text[]),
  ('bombali', 'lowoma', 'Lowoma', 'town', array[]::text[]),
  ('bombali', 'tambiama', 'Tambiama', 'town', array[]::text[]),
  ('bombali', 'masingbi', 'Masingbi', 'town', array[]::text[]),
  ('bombali', 'moriba', 'Moriba', 'town', array[]::text[]),
  ('bombali', 'rokulan', 'Rokulan', 'town', array[]::text[]),
  ('bombali', 'sanda', 'Sanda', 'town', array[]::text[]),
  ('bombali', 'tonko', 'Tonko', 'town', array[]::text[]),
  ('bombali', 'gbendembu', 'Gbendembu', 'town', array[]::text[]),
  ('falaba', 'bendugu', 'Bendugu', 'city', array[]::text[]),
  ('falaba', 'falaba', 'Falaba', 'town', array[]::text[]),
  ('falaba', 'dankawalie', 'Dankawalie', 'town', array[]::text[]),
  ('falaba', 'sikunia', 'Sikunia', 'town', array[]::text[]),
  ('falaba', 'krubola', 'Krubola', 'town', array[]::text[]),
  ('falaba', 'musaia-ganya', 'Musaia Ganya', 'town', array['Musaia']::text[]),
  ('falaba', 'mansadu', 'Mansadu', 'town', array[]::text[]),
  ('falaba', 'nyedu', 'Nyedu', 'town', array[]::text[]),
  ('falaba', 'kulor-seradu', 'Kulor-Seradu', 'town', array[]::text[]),
  ('falaba', 'seradu', 'Seradu', 'town', array[]::text[]),
  ('falaba', 'morifindugu', 'Morifindugu', 'town', array[]::text[]),
  ('falaba', 'delemandugu', 'Delemandugu', 'town', array[]::text[]),
  ('falaba', 'kabelia', 'Kabelia', 'town', array[]::text[]),
  ('falaba', 'kamadugu-yiraia', 'Kamadugu-Yiraia', 'town', array[]::text[]),
  ('falaba', 'folasaba-kamba', 'Folasaba-Kamba', 'town', array[]::text[]),
  ('koinadugu', 'kabala', 'Kabala', 'city', array[]::text[]),
  ('koinadugu', 'bafodea', 'Bafodea', 'town', array[]::text[]),
  ('koinadugu', 'fadugu', 'Fadugu', 'town', array[]::text[]),
  ('koinadugu', 'gbawuria', 'Gbawuria', 'town', array[]::text[]),
  ('koinadugu', 'kondembaia', 'Kondembaia', 'town', array[]::text[]),
  ('koinadugu', 'yiffin', 'Yiffin', 'town', array[]::text[]),
  ('koinadugu', 'yogomaia', 'Yogomaia', 'town', array[]::text[]),
  ('koinadugu', 'kobaia', 'Kobaia', 'town', array[]::text[]),
  ('koinadugu', 'madogbo', 'Madogbo', 'town', array[]::text[]),
  ('tonkolili', 'magburaka', 'Magburaka', 'city', array[]::text[]),
  ('tonkolili', 'masingbi', 'Masingbi', 'town', array[]::text[]),
  ('tonkolili', 'yele', 'Yele', 'town', array[]::text[]),
  ('tonkolili', 'mile-91', 'Mile 91', 'town', array[]::text[]),
  ('tonkolili', 'bumbuna', 'Bumbuna', 'town', array[]::text[]),
  ('tonkolili', 'yonibana', 'Yonibana', 'town', array[]::text[]),
  ('tonkolili', 'matotoka', 'Matotoka', 'town', array[]::text[]),
  ('tonkolili', 'mathora', 'Mathora', 'town', array[]::text[]),
  ('tonkolili', 'magbass', 'Magbass', 'town', array[]::text[]),
  ('tonkolili', 'masanga', 'Masanga', 'town', array[]::text[]),
  ('tonkolili', 'mar', 'Mar', 'town', array[]::text[]),
  ('tonkolili', 'mabonto', 'Mabonto', 'town', array[]::text[]),
  ('tonkolili', 'bendugu', 'Bendugu', 'town', array[]::text[]),
  ('tonkolili', 'mamunta', 'Mamunta', 'town', array[]::text[]),
  ('tonkolili', 'kasafoni', 'Kasafoni', 'town', array[]::text[]),
  ('tonkolili', 'mabang', 'Mabang', 'town', array[]::text[]),
  ('tonkolili', 'makali', 'Makali', 'town', array[]::text[]),
  ('tonkolili', 'rochin', 'Rochin', 'town', array[]::text[]),
  ('kambia', 'kambia', 'Kambia', 'city', array[]::text[]),
  ('kambia', 'kukuna', 'Kukuna', 'town', array[]::text[]),
  ('kambia', 'tawuya', 'Tawuya', 'town', array['Tawaya']::text[]),
  ('kambia', 'mambolo', 'Mambolo', 'town', array[]::text[]),
  ('kambia', 'kawula', 'Kawula', 'town', array['Kawulia']::text[]),
  ('kambia', 'kychum', 'Kychum', 'town', array['Kychom']::text[]),
  ('kambia', 'madina', 'Madina', 'town', array[]::text[]),
  ('kambia', 'mafaray', 'Mafaray', 'town', array[]::text[]),
  ('kambia', 'kabaya', 'Kabaya', 'town', array[]::text[]),
  ('kambia', 'thala', 'Thala', 'town', array[]::text[]),
  ('kambia', 'rokupr', 'Rokupr', 'town', array[]::text[]),
  ('kambia', 'kasirie', 'Kasirie', 'town', array[]::text[]),
  ('kambia', 'tombowala', 'Tombowala', 'town', array[]::text[]),
  ('kambia', 'kamassassa', 'Kamassassa', 'town', array[]::text[]),
  ('kambia', 'yeliboya', 'Yeliboya', 'town', array[]::text[]),
  ('karene', 'kamakwie', 'Kamakwie', 'city', array[]::text[]),
  ('karene', 'gbinti', 'Gbinti', 'town', array[]::text[]),
  ('karene', 'batkanu', 'Batkanu', 'town', array[]::text[]),
  ('karene', 'foredugu', 'Foredugu', 'town', array[]::text[]),
  ('karene', 'kamalo', 'Kamalo', 'town', array[]::text[]),
  ('karene', 'sendugu', 'Sendugu', 'town', array[]::text[]),
  ('karene', 'mateboi', 'Mateboi', 'town', array[]::text[]),
  ('karene', 'fintonia', 'Fintonia', 'town', array[]::text[]),
  ('port-loko', 'port-loko', 'Port Loko', 'city', array[]::text[]),
  ('port-loko', 'lunsar', 'Lunsar', 'town', array[]::text[]),
  ('port-loko', 'masiaka', 'Masiaka', 'town', array[]::text[]),
  ('port-loko', 'lungi', 'Lungi', 'town', array[]::text[]),
  ('port-loko', 'pepel', 'Pepel', 'town', array[]::text[]),
  ('port-loko', 'kasseh', 'Kasseh', 'town', array[]::text[]),
  ('port-loko', 'konaridie', 'Konaridie', 'town', array[]::text[]),
  ('port-loko', 'magbeni', 'Magbeni', 'town', array[]::text[]),
  ('port-loko', 'mahera', 'Mahera', 'town', array[]::text[]),
  ('port-loko', 'marampa', 'Marampa', 'town', array[]::text[]),
  ('port-loko', 'masiyila', 'Masiyila', 'town', array[]::text[]),
  ('port-loko', 'semanu', 'Semanu', 'town', array[]::text[]),
  ('port-loko', 'sawkta', 'Sawkta', 'town', array[]::text[]),
  ('port-loko', 'mange', 'Mange', 'town', array[]::text[]),
  ('port-loko', 'petifu', 'Petifu', 'town', array[]::text[]),
  ('port-loko', 'masimera', 'Masimera', 'town', array[]::text[]),
  ('port-loko', 'songo', 'Songo', 'town', array[]::text[]),
  ('port-loko', 'bamundu', 'Bamundu', 'town', array[]::text[]),
  ('bo', 'bo', 'Bo', 'city', array[]::text[]),
  ('bo', 'mongeri', 'Mongeri', 'town', array['Mongere']::text[]),
  ('bo', 'baoma', 'Baoma', 'town', array[]::text[]),
  ('bo', 'bumpe', 'Bumpe', 'town', array['Bumpeh']::text[]),
  ('bo', 'serabu', 'Serabu', 'town', array[]::text[]),
  ('bo', 'sumbuya', 'Sumbuya', 'town', array[]::text[]),
  ('bo', 'baiima', 'Baiima', 'town', array[]::text[]),
  ('bo', 'tikonko', 'Tikonko', 'town', array[]::text[]),
  ('bo', 'gondama', 'Gondama', 'town', array[]::text[]),
  ('bo', 'boama', 'Boama', 'town', array[]::text[]),
  ('bo', 'bambima', 'Bambima', 'town', array[]::text[]),
  ('bo', 'bandeh', 'Bandeh', 'town', array[]::text[]),
  ('bo', 'koribondo', 'Koribondo', 'town', array[]::text[]),
  ('bo', 'mamboma', 'Mamboma', 'town', array[]::text[]),
  ('bo', 'mange', 'Mange', 'town', array[]::text[]),
  ('bo', 'momboma', 'Momboma', 'town', array[]::text[]),
  ('bo', 'sembehun', 'Sembehun', 'town', array[]::text[]),
  ('bo', 'telu', 'Telu', 'town', array[]::text[]),
  ('bo', 'tokoronko', 'Tokoronko', 'town', array[]::text[]),
  ('bo', 'jimmi-bagbo', 'Jimmi Bagbo', 'town', array[]::text[]),
  ('bo', 'mondorkor', 'Mondorkor', 'town', array[]::text[]),
  ('bo', 'gandohun', 'Gandohun', 'town', array[]::text[]),
  ('bo', 'ngelehun', 'Ngelehun', 'town', array[]::text[]),
  ('bo', 'jimmi', 'Jimmi', 'town', array[]::text[]),
  ('bo', 'ngarlu', 'Ngarlu', 'town', array[]::text[]),
  ('bo', 'gbo', 'Gbo', 'town', array[]::text[]),
  ('bo', 'kakua', 'Kakua', 'town', array[]::text[]),
  ('bo', 'nengbema', 'Nengbema', 'town', array[]::text[]),
  ('bo', 'dambala', 'Dambala', 'town', array[]::text[]),
  ('bo', 'gboyama', 'Gboyama', 'town', array[]::text[]),
  ('bonthe', 'bonthe', 'Bonthe', 'city', array[]::text[]),
  ('bonthe', 'mattru-jong', 'Mattru Jong', 'town', array['Mattru']::text[]),
  ('bonthe', 'bendu', 'Bendu', 'town', array[]::text[]),
  ('bonthe', 'madina', 'Madina', 'town', array[]::text[]),
  ('bonthe', 'tissana', 'Tissana', 'town', array[]::text[]),
  ('bonthe', 'gbangbama', 'Gbangbama', 'town', array[]::text[]),
  ('bonthe', 'motuo', 'Motuo', 'town', array['Kemo Motuo']::text[]),
  ('bonthe', 'benduma', 'Benduma', 'town', array[]::text[]),
  ('bonthe', 'gbap', 'Gbap', 'town', array[]::text[]),
  ('bonthe', 'yonni', 'Yonni', 'town', array[]::text[]),
  ('bonthe', 'tihun', 'Tihun', 'town', array[]::text[]),
  ('bonthe', 'talia', 'Talia', 'town', array[]::text[]),
  ('moyamba', 'moyamba', 'Moyamba', 'city', array[]::text[]),
  ('moyamba', 'rotifunk', 'Rotifunk', 'town', array[]::text[]),
  ('moyamba', 'shenge', 'Shenge', 'town', array[]::text[]),
  ('moyamba', 'sembehun', 'Sembehun', 'town', array[]::text[]),
  ('moyamba', 'mano', 'Mano', 'town', array[]::text[]),
  ('moyamba', 'gandohun', 'Gandohun', 'town', array[]::text[]),
  ('moyamba', 'senehun', 'Senehun', 'town', array[]::text[]),
  ('moyamba', 'bauya', 'Bauya', 'town', array[]::text[]),
  ('moyamba', 'taiama', 'Taiama', 'town', array[]::text[]),
  ('moyamba', 'njama', 'Njama', 'town', array[]::text[]),
  ('moyamba', 'gbangbantoke', 'Gbangbantoke', 'town', array[]::text[]),
  ('moyamba', 'bradford', 'Bradford', 'town', array[]::text[]),
  ('moyamba', 'bomote', 'Bomote', 'town', array[]::text[]),
  ('moyamba', 'mokelle', 'Mokelle', 'town', array[]::text[]),
  ('pujehun', 'pujehun', 'Pujehun', 'city', array[]::text[]),
  ('pujehun', 'sahn-malen', 'Sahn Malen', 'town', array['Sahn']::text[]),
  ('pujehun', 'zimmi', 'Zimmi', 'town', array[]::text[]),
  ('pujehun', 'jendema', 'Jendema', 'town', array[]::text[]),
  ('pujehun', 'potoru', 'Potoru', 'town', array[]::text[]),
  ('pujehun', 'blama', 'Blama', 'town', array[]::text[]),
  ('pujehun', 'masam', 'Masam', 'town', array['Massam']::text[]),
  ('pujehun', 'gbonjema', 'Gbonjema', 'town', array[]::text[]),
  ('pujehun', 'gobaru', 'Gobaru', 'town', array[]::text[]),
  ('pujehun', 'futta', 'Futta', 'town', array[]::text[]),
  ('pujehun', 'fairo', 'Fairo', 'town', array[]::text[]),
  ('pujehun', 'bandajuma', 'Bandajuma', 'town', array[]::text[]),
  ('pujehun', 'karlu', 'Karlu', 'town', array[]::text[]),
  ('western-rural', 'waterloo', 'Waterloo', 'city', array[]::text[]),
  ('western-rural', 'newton', 'Newton', 'town', array[]::text[]),
  ('western-rural', 'benguema', 'Benguema', 'town', array[]::text[]),
  ('western-rural', 'tombo', 'Tombo', 'town', array[]::text[]),
  ('western-rural', 'leicester', 'Leicester', 'town', array[]::text[]),
  ('western-rural', 'regent', 'Regent', 'town', array[]::text[]),
  ('western-rural', 'bureh-town', 'Bureh Town', 'town', array[]::text[]),
  ('western-rural', 'jui', 'Jui', 'town', array[]::text[]),
  ('western-rural', 'grafton', 'Grafton', 'town', array[]::text[]),
  ('western-rural', 'york', 'York', 'town', array[]::text[]),
  ('western-rural', 'adonkia', 'Adonkia', 'town', array[]::text[]),
  ('western-rural', 'lakka', 'Lakka', 'town', array[]::text[]),
  ('western-rural', 'tokeh', 'Tokeh', 'town', array[]::text[]),
  ('western-rural', 'kwama', 'Kwama', 'town', array[]::text[]),
  ('western-rural', 'samuel-town', 'Samuel Town', 'town', array[]::text[]),
  ('western-rural', 'kola-town', 'Kola Town', 'town', array[]::text[]),
  ('western-rural', 'joe-town', 'Joe Town', 'town', array[]::text[]),
  ('western-rural', 'charlotte', 'Charlotte', 'town', array[]::text[]),
  ('western-rural', 'sussex', 'Sussex', 'town', array[]::text[]),
  ('western-rural', 'bathurst', 'Bathurst', 'town', array[]::text[]),
  ('western-rural', 'baw-baw', 'Baw Baw', 'town', array[]::text[]),
  ('western-rural', 'dublin', 'Dublin', 'town', array[]::text[]),
  ('western-rural', 'ricketts', 'Ricketts', 'town', array[]::text[]),
  ('western-rural', 'fogbo', 'Fogbo', 'town', array[]::text[]),
  ('western-rural', 'gloucester', 'Gloucester', 'town', array[]::text[]),
  ('western-rural', 'kent', 'Kent', 'town', array[]::text[]),
  ('western-rural', 'kerry-town', 'Kerry Town', 'town', array[]::text[]),
  ('western-rural', 'kebbie-town', 'Kebbie Town', 'town', array[]::text[]),
  ('western-rural', 'tissana', 'Tissana', 'town', array[]::text[]),
  ('western-rural', 'bathkump', 'Bathkump', 'town', array[]::text[]),
  ('western-rural', 'kossoh-town', 'Kossoh Town', 'town', array[]::text[]),
  ('western-rural', 'cole-town', 'Cole Town', 'town', array[]::text[]),
  ('western-rural', 'rokel', 'Rokel', 'town', array[]::text[]),
  ('western-rural', 'rokupa', 'Rokupa', 'town', array[]::text[]),
  ('western-rural', 'russell', 'Russell', 'town', array[]::text[]),
  ('western-rural', 'stones-town', 'Stones Town', 'town', array[]::text[]),
  ('western-urban', 'freetown', 'Freetown', 'city', array[]::text[])
) as v(district_slug, slug, name, kind, aliases)
  on v.district_slug = d.slug
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Structured location columns for customer and seller profiles
-- Legacy city/area text columns are kept for backwards compatibility.
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists district_id uuid references public.districts (id) on delete set null,
  add column if not exists locality_id uuid references public.localities (id) on delete set null;

alter table public.seller_profiles
  add column if not exists district_id uuid references public.districts (id) on delete set null,
  add column if not exists locality_id uuid references public.localities (id) on delete set null;

-- Ensure a selected locality belongs to the selected active district, and that
-- new selections only reference active locations.
create or replace function public.guard_locality_district()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.locality_id is not null then
    if new.district_id is null then
      raise exception 'A district is required when a locality is selected.'
        using errcode = '23514';
    end if;

    if not exists (
      select 1
      from public.localities l
      where l.id = new.locality_id
        and l.district_id = new.district_id
    ) then
      raise exception 'The selected locality does not belong to the selected district.'
        using errcode = '23514';
    end if;

    if not exists (
      select 1
      from public.localities l
      join public.districts d on d.id = l.district_id
      where l.id = new.locality_id
        and l.is_active
        and d.is_active
    ) then
      raise exception 'Choose an active town or community in an active district.'
        using errcode = '23514';
    end if;
  elsif new.district_id is not null then
    if not exists (
      select 1
      from public.districts d
      where d.id = new.district_id
        and d.is_active
    ) then
      raise exception 'Choose an active district.' using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_locality_district() from public, anon, authenticated;

drop trigger if exists profiles_guard_locality on public.profiles;
create trigger profiles_guard_locality
  before insert or update of district_id, locality_id on public.profiles
  for each row execute function public.guard_locality_district();

drop trigger if exists seller_profiles_guard_locality on public.seller_profiles;
create trigger seller_profiles_guard_locality
  before insert or update of district_id, locality_id on public.seller_profiles
  for each row execute function public.guard_locality_district();

-- Allow account owners to save their structured location alongside existing fields.
grant insert (id, full_name, email, phone, account_type, district_id, locality_id)
  on table public.profiles to authenticated;
grant update (district_id, locality_id)
  on table public.profiles to authenticated;
grant insert (district_id, locality_id)
  on table public.seller_profiles to authenticated;
grant update (district_id, locality_id)
  on table public.seller_profiles to authenticated;

-- ---------------------------------------------------------------------------
-- Row level security for districts and localities
-- Public visitors can read active locations. Only founder RPCs can write.
-- ---------------------------------------------------------------------------

alter table public.districts enable row level security;
alter table public.localities enable row level security;

revoke all on table public.districts from anon, authenticated;
revoke all on table public.localities from anon, authenticated;
-- Exclude created_by (founder account UUID) from public/founder-readable columns.
grant select (
  id, slug, name, province, capital, sort_order, is_active, created_at, updated_at
) on table public.districts to anon, authenticated;
grant select (
  id, district_id, slug, name, kind, aliases, is_active, created_at, updated_at
) on table public.localities to anon, authenticated;
grant all on table public.districts to service_role;
grant all on table public.localities to service_role;

drop policy if exists "districts_select_public" on public.districts;
create policy "districts_select_public"
  on public.districts for select
  to anon, authenticated
  using (is_active);

drop policy if exists "districts_select_founder" on public.districts;
create policy "districts_select_founder"
  on public.districts for select
  to authenticated
  using (public.is_founder());

drop policy if exists "localities_select_public" on public.localities;
create policy "localities_select_public"
  on public.localities for select
  to anon, authenticated
  using (
    is_active
    and exists (
      select 1
      from public.districts d
      where d.id = localities.district_id
        and d.is_active
    )
  );

drop policy if exists "localities_select_founder" on public.localities;
create policy "localities_select_founder"
  on public.localities for select
  to authenticated
  using (public.is_founder());

-- ---------------------------------------------------------------------------
-- Founder-only location management RPCs
-- ---------------------------------------------------------------------------

create or replace function public.slugify_text(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select btrim(
    regexp_replace(lower(coalesce(p_value, '')), '[^a-z0-9]+', '-', 'g'),
    '-'
  );
$$;

revoke all on function public.slugify_text(text) from public, anon, authenticated;

create or replace function public.admin_create_locality(
  p_district_id uuid,
  p_name text,
  p_kind text default 'town'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_kind text := coalesce(nullif(btrim(coalesce(p_kind, '')), ''), 'town');
  v_slug text;
  v_id uuid;
begin
  if not public.is_founder() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'Enter a town or community name between 2 and 80 characters.'
      using errcode = '22023';
  end if;

  if v_kind not in ('city', 'town', 'community', 'village', 'neighbourhood') then
    raise exception 'Invalid locality type.' using errcode = '22023';
  end if;

  if p_district_id is null
     or not exists (select 1 from public.districts where id = p_district_id) then
    raise exception 'District not found.' using errcode = 'P0002';
  end if;

  if not exists (
    select 1 from public.districts where id = p_district_id and is_active
  ) then
    raise exception 'District is inactive.' using errcode = '22023';
  end if;

  v_slug := public.slugify_text(v_name);

  if v_slug = '' or char_length(v_slug) > 80 then
    raise exception 'Enter a valid town or community name.' using errcode = '22023';
  end if;

  begin
    insert into public.localities (district_id, slug, name, kind, created_by)
    values (p_district_id, v_slug, v_name, v_kind, auth.uid())
    returning id into v_id;
  exception when unique_violation then
    raise exception 'A town or community with this name already exists in the district.'
      using errcode = '23505';
  end;

  return v_id;
end;
$$;

comment on function public.admin_create_locality(uuid, text, text) is
  'Founder-only: adds a missing town or community to a district.';

create or replace function public.admin_update_locality(
  p_locality_id uuid,
  p_name text,
  p_kind text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_locality public.localities%rowtype;
  v_kind text;
begin
  if not public.is_founder() then
    raise exception 'Not authorised.' using errcode = '42501';
  end if;

  select * into v_locality
  from public.localities
  where id = p_locality_id
  for update;

  if not found then
    raise exception 'Locality not found.' using errcode = 'P0002';
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'Enter a town or community name between 2 and 80 characters.'
      using errcode = '22023';
  end if;

  v_kind := coalesce(
    nullif(btrim(coalesce(p_kind, '')), ''),
    v_locality.kind
  );

  if v_kind not in ('city', 'town', 'community', 'village', 'neighbourhood') then
    raise exception 'Invalid locality type.' using errcode = '22023';
  end if;

  begin
    update public.localities
    set name = v_name,
        kind = v_kind
    where id = p_locality_id;
  exception when unique_violation then
    raise exception 'A town or community with this name already exists in the district.'
      using errcode = '23505';
  end;
end;
$$;

comment on function public.admin_update_locality(uuid, text, text) is
  'Founder-only: edits a locality name or type. The slug stays stable.';

create or replace function public.admin_set_locality_active(
  p_locality_id uuid,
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

  update public.localities
  set is_active = coalesce(p_is_active, false)
  where id = p_locality_id;

  if not found then
    raise exception 'Locality not found.' using errcode = 'P0002';
  end if;
end;
$$;

comment on function public.admin_set_locality_active(uuid, boolean) is
  'Founder-only: activates or deactivates a locality.';

revoke all on function public.admin_create_locality(uuid, text, text) from public, anon;
revoke all on function public.admin_update_locality(uuid, text, text) from public, anon;
revoke all on function public.admin_set_locality_active(uuid, boolean) from public, anon;

grant execute on function public.admin_create_locality(uuid, text, text) to authenticated, service_role;
grant execute on function public.admin_update_locality(uuid, text, text) to authenticated, service_role;
grant execute on function public.admin_set_locality_active(uuid, boolean) to authenticated, service_role;
