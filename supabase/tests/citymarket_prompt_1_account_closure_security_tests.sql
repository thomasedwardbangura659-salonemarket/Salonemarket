-- CITYMarket Prompt 1: account-closure request isolation and retention tests.
-- Runs in PGlite after all migrations and rolls back all fixtures.

begin;
create temporary table _prompt1_results (label text not null);
grant select, insert on _prompt1_results to authenticated;

insert into auth.users (id, email, aud, role, raw_user_meta_data) values
 ('99999999-9999-4999-8999-999999999921','prompt1-owner3@example.test','authenticated','authenticated','{"full_name":"Prompt One Owner"}'::jsonb),
 ('99999999-9999-4999-8999-999999999922','prompt1-other3@example.test','authenticated','authenticated','{"full_name":"Prompt One Other"}'::jsonb);

select set_config(
  'request.jwt.claims',
  '{"role":"authenticated","sub":"99999999-9999-4999-8999-999999999921","email":"prompt1-owner3@example.test"}',
  true
);
set local role authenticated;

insert into public.account_closure_requests (user_id, reason)
values ('99999999-9999-4999-8999-999999999921','Prompt 1 test request');
insert into _prompt1_results values ('P1-1: authenticated user can submit own closure request');

do $$
declare
  own_count integer;
  other_count integer;
begin
  select count(*) into own_count from public.account_closure_requests
  where user_id = '99999999-9999-4999-8999-999999999921';
  select count(*) into other_count from public.account_closure_requests
  where user_id = '99999999-9999-4999-8999-999999999922';
  if own_count <> 1 or other_count <> 0 then
    raise exception 'P1-2 failed: owner/other row visibility was %, %', own_count, other_count;
  end if;
  insert into _prompt1_results values ('P1-2: user sees own request only');
end;
$$;

do $$
begin
  begin
    insert into public.account_closure_requests (user_id, reason)
    values ('99999999-9999-4999-8999-999999999922','Cross-user attempt');
    raise exception 'P1-3 failed: cross-user insert unexpectedly succeeded';
  exception when insufficient_privilege then
    insert into _prompt1_results values ('P1-3: cross-user closure request is denied');
  end;

  begin
    insert into public.account_closure_requests (user_id, reason)
    values ('99999999-9999-4999-8999-999999999921','Duplicate pending request');
    raise exception 'P1-4 failed: duplicate pending request unexpectedly succeeded';
  exception when unique_violation then
    insert into _prompt1_results values ('P1-4: duplicate pending request is denied');
  end;

  begin
    update public.account_closure_requests set status = 'approved'
    where user_id = '99999999-9999-4999-8999-999999999921';
    raise exception 'P1-5 failed: user update unexpectedly succeeded';
  exception when insufficient_privilege then
    insert into _prompt1_results values ('P1-5: user cannot approve or edit a request');
  end;

  begin
    delete from public.account_closure_requests
    where user_id = '99999999-9999-4999-8999-999999999921';
    raise exception 'P1-6 failed: user delete unexpectedly succeeded';
  exception when insufficient_privilege then
    insert into _prompt1_results values ('P1-6: user cannot erase a request');
  end;
end;
$$;

reset role;

do $p1$
declare
  delete_rule text;
begin
  select c.confdeltype::text into delete_rule
  from pg_constraint c
  where c.conrelid = 'public.account_closure_requests'::regclass
    and c.conname = 'account_closure_requests_user_id_fkey';
  if delete_rule is distinct from 'r' then
    raise exception 'P1-7 failed: expected ON DELETE RESTRICT, got %', delete_rule;
  end if;
  insert into _prompt1_results values ('P1-7: closure history is protected by ON DELETE RESTRICT');
end;
$p1$;

select count(*)::integer as passed_checks from _prompt1_results;
select label from _prompt1_results order by label;
rollback;
