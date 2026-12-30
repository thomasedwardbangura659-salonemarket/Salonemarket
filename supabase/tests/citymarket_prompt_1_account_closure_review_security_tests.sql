-- CITYMarket Prompt 1 founder-only account-closure review tests.
begin;

insert into auth.users (id, email) values
  ('a1000000-0000-4000-8000-000000000001', 'closure-founder@test.invalid'),
  ('a1000000-0000-4000-8000-000000000002', 'closure-owner@test.invalid'),
  ('a1000000-0000-4000-8000-000000000003', 'closure-staff@test.invalid'),
  ('a1000000-0000-4000-8000-000000000004', 'closure-owner-two@test.invalid')
on conflict (id) do nothing;

insert into public.staff_roles (user_id, role, created_by)
values ('a1000000-0000-4000-8000-000000000001', 'founder', 'a1000000-0000-4000-8000-000000000001'),
       ('a1000000-0000-4000-8000-000000000003', 'support', 'a1000000-0000-4000-8000-000000000001')
on conflict do nothing;

insert into public.account_closure_requests (id, user_id, reason)
values
  ('a1000000-0000-4000-8000-000000000011', 'a1000000-0000-4000-8000-000000000002', 'Test review approved'),
  ('a1000000-0000-4000-8000-000000000012', 'a1000000-0000-4000-8000-000000000004', 'Test review rejected');

create temporary table prompt1_closure_review_results (
  test_name text primary key,
  passed boolean not null
);

select set_config('request.jwt.claims',
  '{"sub":"a1000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
do $$
begin
  begin
    perform public.admin_review_account_closure_request(
      'a1000000-0000-4000-8000-000000000011', 'approved', null
    );
    insert into prompt1_closure_review_results values ('ordinary staff denied', false);
  exception when insufficient_privilege then
    insert into prompt1_closure_review_results values ('ordinary staff denied', true);
  end;
end;
$$;

select set_config('request.jwt.claims',
  '{"sub":"a1000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.admin_review_account_closure_request(
  'a1000000-0000-4000-8000-000000000011', 'approved', 'Approved for review only'
);
insert into prompt1_closure_review_results
select 'founder can record approval only',
  status = 'approved'
  and reviewed_by = 'a1000000-0000-4000-8000-000000000001'
  and reviewed_at is not null
  and review_note = 'Approved for review only'
from public.account_closure_requests
where id = 'a1000000-0000-4000-8000-000000000011';

select public.admin_review_account_closure_request(
  'a1000000-0000-4000-8000-000000000012', 'rejected', 'Insufficient information'
);
insert into prompt1_closure_review_results
select 'founder can record rejection',
  status = 'rejected' and reviewed_by = 'a1000000-0000-4000-8000-000000000001'
from public.account_closure_requests
where id = 'a1000000-0000-4000-8000-000000000012';

insert into prompt1_closure_review_results
select 'review does not delete or suspend account',
  exists (select 1 from auth.users where id = 'a1000000-0000-4000-8000-000000000002')
  and not exists (
    select 1 from public.account_suspensions
    where user_id = 'a1000000-0000-4000-8000-000000000002'
  );

select set_config('request.jwt.claims',
  '{"sub":"a1000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$
begin
  begin
    perform public.admin_review_account_closure_request(
      'a1000000-0000-4000-8000-000000000011', 'rejected', null
    );
    insert into prompt1_closure_review_results values ('request owner cannot review', false);
  exception when insufficient_privilege then
    insert into prompt1_closure_review_results values ('request owner cannot review', true);
  end;
end;
$$;

do $$
declare
  v_failed text;
begin
  select string_agg(test_name, ', ') into v_failed
  from prompt1_closure_review_results where not passed;
  if v_failed is not null then
    raise exception 'Prompt 1 closure review checks failed: %', v_failed;
  end if;
end;
$$;

select count(*)::integer as passed_checks from prompt1_closure_review_results;

rollback;
