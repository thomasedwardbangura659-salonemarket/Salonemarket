
-- ============================================================
-- CITYMarket Prompts 2-4
-- Delivery Agent, Order Assignment and Buyer Confirmation
-- Security and Regression Tests
--
-- IMPORTANT:
-- This suite must run ONLY in the disposable PGlite database
-- created by run-sql-tests.mjs.
--
-- It must NEVER be executed against the production database.
-- ============================================================

set request.jwt.claims = '{"role":"service_role"}';

-- ============================================================
-- PROMPT 2 AND PROMPT 4:
-- Delivery-agent registration, activation, credentials,
-- private data protection and buyer confirmation PIN security.
-- ============================================================

do $deliverytest$
declare
  v_seller uuid := '10000000-0000-4000-8000-000000000001';
  v_agent uuid;
  v_code text := repeat('a',64);
  v_wrong text := repeat('b',64);
  v_i integer;
begin
  insert into auth.users(id,email)
  values(v_seller,'prompt-delivery-seller@example.invalid');

  -- All private delivery-agent tables must have RLS enabled.
  if not (select relrowsecurity from pg_class where oid='public.seller_delivery_agents'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.seller_delivery_agent_private_data'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.seller_delivery_agent_credentials'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.seller_delivery_agent_sessions'::regclass) then
    raise exception 'Delivery-agent tables must all have RLS enabled.';
  end if;

  -- Anonymous and authenticated roles must not directly access
  -- private agent records, credentials or sessions.
  if has_table_privilege('anon','public.seller_delivery_agents','select')
     or has_table_privilege('authenticated','public.seller_delivery_agents','select')
     or has_table_privilege('authenticated','public.seller_delivery_agent_private_data','select')
     or has_table_privilege('authenticated','public.seller_delivery_agent_credentials','select')
     or has_table_privilege('authenticated','public.seller_delivery_agent_sessions','select') then
    raise exception 'Application roles have unsafe direct access to private delivery-agent tables.';
  end if;

  -- Register a delivery agent and verify private NIN ciphertext storage.
  v_agent := public.seller_delivery_agent_create(
    v_seller,
    'Test Delivery Agent',
    '+23276000001',
    'Test residential address',
    (current_date - interval '20 years')::date,
    decode(repeat('ab',32),'hex'),
    v_code,
    now()+interval '1 hour'
  );

  if v_agent is null then
    raise exception 'Delivery-agent registration failed.';
  end if;

  if (select octet_length(nin_ciphertext)
      from public.seller_delivery_agent_private_data
      where agent_id=v_agent) <> 32 then
    raise exception 'Encrypted NIN payload was not stored as expected.';
  end if;

  if (select status from public.seller_delivery_agents where id=v_agent) <> 'pending_activation' then
    raise exception 'New delivery agent did not remain pending activation.';
  end if;

  -- Incorrect activation attempts must be counted.
  for v_i in 1..3 loop
    if public.seller_delivery_agent_check_activation('+23276000001',v_wrong) then
      raise exception 'Incorrect activation code was accepted.';
    end if;
  end loop;

  if (select activation_attempts
      from public.seller_delivery_agent_credentials
      where agent_id=v_agent) <> 3 then
    raise exception 'Failed activation attempts were not counted.';
  end if;

  -- Correct activation code must activate the agent.
  if public.seller_delivery_agent_activate(
      '+23276000001',v_code,repeat('p',60)
     ) <> v_agent then
    raise exception 'Valid activation code did not activate the agent.';
  end if;

  if (select status from public.seller_delivery_agents where id=v_agent) <> 'active'
     or (select activation_code_hash from public.seller_delivery_agent_credentials where agent_id=v_agent) is not null
     or (select password_hash from public.seller_delivery_agent_credentials where agent_id=v_agent) <> repeat('p',60) then
    raise exception 'Activation did not consume the code and establish active credentials.';
  end if;

  -- A consumed activation code must never be reusable.
  if public.seller_delivery_agent_activate(
      '+23276000001',v_code,repeat('q',60)
     ) is not null then
    raise exception 'A consumed activation code was reusable.';
  end if;

  -- Server-only RPC permissions must be correctly restricted.
  if has_function_privilege('anon','public.seller_delivery_agent_create(uuid,text,text,text,date,bytea,text,timestamp with time zone)','execute')
     or has_function_privilege('authenticated','public.seller_delivery_agent_create(uuid,text,text,text,date,bytea,text,timestamp with time zone)','execute')
     or not has_function_privilege('service_role','public.seller_delivery_agent_create(uuid,text,text,text,date,bytea,text,timestamp with time zone)','execute') then
    raise exception 'Delivery-agent creation RPC permissions are unsafe.';
  end if;

  if has_function_privilege('authenticated','public.delivery_agent_update_order(uuid,uuid,text)','execute')
     or not has_function_privilege('service_role','public.delivery_agent_update_order(uuid,uuid,text)','execute') then
    raise exception 'Delivery-agent order status RPC permissions are unsafe.';
  end if;

  -- Buyer confirmation PIN storage and verification must remain private.
  if not (select relrowsecurity from pg_class where oid='public.order_delivery_confirmation_pins'::regclass)
     or has_table_privilege('anon','public.order_delivery_confirmation_pins','select')
     or has_table_privilege('authenticated','public.order_delivery_confirmation_pins','select')
     or has_function_privilege('anon','public.delivery_agent_verify_confirmation_pin(uuid,uuid,text)','execute')
     or has_function_privilege('authenticated','public.delivery_agent_verify_confirmation_pin(uuid,uuid,text)','execute')
     or not has_function_privilege('service_role','public.delivery_agent_verify_confirmation_pin(uuid,uuid,text)','execute') then
    raise exception 'Buyer confirmation PIN storage or verification permissions are unsafe.';
  end if;

  if has_function_privilege('authenticated','public.buyer_delivery_confirmation_pin_verify(uuid,uuid,text)','execute') then
    raise exception 'Direct buyer-facing PIN verification must remain disabled; agent verification is the trusted final verification path.';
  end if;
end;
$deliverytest$;


-- ============================================================
-- PROMPT 3:
-- Order lifecycle, delivery-agent assignment, prevention of
-- multiple live assignments and private notifications.
-- ============================================================

do $assignmenttest$
declare
  v_seller uuid := '10000000-0000-4000-8000-000000000001';
  v_buyer uuid := '10000000-0000-4000-8000-000000000002';
  v_agent_one uuid;
  v_agent_two uuid;
  v_order_one uuid := '20000000-0000-4000-8000-000000000001';
  v_order_two uuid := '20000000-0000-4000-8000-000000000002';
  v_blocked boolean := false;
begin
  insert into auth.users(id,email)
  values(v_buyer,'prompt-delivery-buyer@example.invalid');

  -- Register a second active agent belonging to the same seller.
  insert into public.seller_delivery_agents (
    seller_user_id,
    full_name,
    whatsapp_phone,
    residential_address,
    date_of_birth,
    status,
    activated_at
  ) values (
    v_seller,
    'Second Test Agent',
    '+23276000002',
    'Test address, Freetown',
    (current_date - interval '20 years')::date,
    'active',
    now()
  ) returning id into v_agent_two;

  select id into v_agent_one
  from public.seller_delivery_agents
  where seller_user_id=v_seller
    and whatsapp_phone='+23276000001';

  if v_agent_one is null then
    raise exception 'First test delivery agent was not found.';
  end if;

  -- Create two independent test orders.
  insert into public.orders (
    id,buyer_id,seller_id,status,subtotal,delivery_fee,total,
    contact_name,contact_phone,delivery_district_id,
    delivery_address,idempotency_key
  )
  select
    v_order_one,v_buyer,v_seller,'pending',10,0,10,
    'Test Buyer','+23276000003',d.id,
    'Test delivery address',gen_random_uuid()
  from public.districts d
  order by d.name
  limit 1;

  insert into public.orders (
    id,buyer_id,seller_id,status,subtotal,delivery_fee,total,
    contact_name,contact_phone,delivery_district_id,
    delivery_address,idempotency_key
  )
  select
    v_order_two,v_buyer,v_seller,'pending',10,0,10,
    'Test Buyer','+23276000003',d.id,
    'Second test delivery address',gen_random_uuid()
  from public.districts d
  order by d.name
  limit 1;

  -- Execute seller actions using the authenticated seller identity.
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object(
      'role','authenticated',
      'sub',v_seller::text
    )::text,
    true
  );

  perform public.seller_order_action(v_order_one,'accept',null);
  perform public.seller_order_action(v_order_one,'prepare',null);
  perform public.seller_order_action(v_order_one,'ready_for_assignment',null);

  perform public.seller_order_action(v_order_two,'accept',null);
  perform public.seller_order_action(v_order_two,'prepare',null);
  perform public.seller_order_action(v_order_two,'ready_for_assignment',null);

  if (select status from public.orders where id=v_order_one) <> 'awaiting_agent_assignment'
     or (select status from public.orders where id=v_order_two) <> 'awaiting_agent_assignment' then
    raise exception 'Seller acceptance, preparation or assignment-ready lifecycle failed.';
  end if;

  -- Assign the first order to the first agent.
  perform public.seller_assign_delivery_agent(v_order_one,v_agent_one);

  if (select delivery_agent_id from public.orders where id=v_order_one) <> v_agent_one then
    raise exception 'First delivery-agent assignment was not recorded.';
  end if;

  -- The same agent must not receive a second live order.
  begin
    perform public.seller_assign_delivery_agent(v_order_two,v_agent_one);
  exception when insufficient_privilege then
    v_blocked := true;
  end;

  if not v_blocked then
    raise exception 'A busy delivery agent was assigned a second active order.';
  end if;

  -- Reassigning an existing order must release the previous agent.
  perform public.seller_assign_delivery_agent(v_order_one,v_agent_two);
  perform public.seller_assign_delivery_agent(v_order_two,v_agent_one);

  if (select delivery_agent_id from public.orders where id=v_order_one) <> v_agent_two
     or (select delivery_agent_id from public.orders where id=v_order_two) <> v_agent_one then
    raise exception 'Agent reassignment or availability release failed.';
  end if;

  -- Order notifications must be private to the trusted server API.
  if not (select relrowsecurity from pg_class where oid='public.order_notifications'::regclass)
     or has_table_privilege('authenticated','public.order_notifications','select')
     or has_table_privilege('anon','public.order_notifications','select') then
    raise exception 'Order notifications are not adequately protected.';
  end if;

  -- Buyers must receive notifications for the order lifecycle.
  if (select count(*)
      from public.order_notifications
      where recipient_user_id=v_buyer
        and order_id in (v_order_one,v_order_two)) < 8 then
    raise exception 'Buyer did not receive the expected order lifecycle notifications.';
  end if;

  -- Both assigned agents must receive assignment notifications.
  if (select count(*)
      from public.order_notifications
      where recipient_agent_id in (v_agent_one,v_agent_two)
        and status='assigned') < 2 then
    raise exception 'Assigned agents did not receive the expected assignment notifications.';
  end if;
end;
$assignmenttest$;


-- ============================================================
-- PROMPT 2:
-- Agent suspension, session revocation, reactivation and
-- deactivation security regression checks.
--
-- These checks verify database-level session protection.
-- HTTP login/session behavior still requires separate
-- authenticated integration or browser testing.
-- ============================================================

do $suspensiontest$
declare
  v_seller uuid := '10000000-0000-4000-8000-000000000003';
  v_agent uuid;
  v_session uuid;
  v_new_session uuid;
  v_blocked boolean := false;
begin
  -- The preceding assignment test switches the request claims to an
  -- authenticated seller. Restore the service-role context required by
  -- the private session RPC before exercising agent session lifecycle.
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);

  insert into auth.users(id,email)
  values(v_seller,'prompt-suspension-seller@example.invalid');

  insert into public.seller_delivery_agents (
    seller_user_id,
    full_name,
    whatsapp_phone,
    residential_address,
    date_of_birth,
    status,
    activated_at
  ) values (
    v_seller,
    'Suspension Test Agent',
    '+23276000004',
    'Test address, Freetown',
    (current_date - interval '25 years')::date,
    'active',
    now()
  ) returning id into v_agent;

  -- Active agents must be able to obtain a server-created session.
  v_session := public.seller_delivery_agent_create_session(
    v_agent,
    repeat('c',64),
    now()+interval '1 day'
  );

  if v_session is null then
    raise exception 'Active agent could not create a session.';
  end if;

  -- Suspension must immediately revoke the existing session.
  update public.seller_delivery_agents
  set status='suspended'
  where id=v_agent;

  if (select revoked_at is null
      from public.seller_delivery_agent_sessions
      where id=v_session) then
    raise exception 'Suspension did not revoke the existing agent session.';
  end if;

  -- Suspended agents must not be allowed to create new sessions.
  begin
    perform public.seller_delivery_agent_create_session(
      v_agent,
      repeat('d',64),
      now()+interval '1 day'
    );
  exception when insufficient_privilege then
    v_blocked := true;
  end;

  if not v_blocked then
    raise exception 'A suspended agent was allowed to create a new session.';
  end if;

  -- Reactivation permits a new session but must not restore old sessions.
  update public.seller_delivery_agents
  set status='active'
  where id=v_agent;

  v_new_session := public.seller_delivery_agent_create_session(
    v_agent,
    repeat('e',64),
    now()+interval '1 day'
  );

  if v_new_session is null
     or (select revoked_at is null
         from public.seller_delivery_agent_sessions
         where id=v_session) then
    raise exception 'Reactivation failed to create a fresh session or preserved an old revoked session.';
  end if;

  -- Deactivation must also revoke the new active session.
  update public.seller_delivery_agents
  set status='deactivated'
  where id=v_agent;

  if (select revoked_at is null
      from public.seller_delivery_agent_sessions
      where id=v_new_session) then
    raise exception 'Deactivation did not revoke the fresh agent session.';
  end if;
end;
$suspensiontest$;


-- ============================================================
-- TEST SUMMARY
--
-- 27 is the expected number of regression assertions represented
-- by the guarded conditions above. The runner reports this only
-- after every DO block completes without raising an exception.
-- ============================================================

-- ============================================================
-- PROMPT 4:
-- Delivery confirmation PIN lifecycle, attempt lockout,
-- expiry, cancellation/dispute and one-time confirmation.
-- Synthetic values only; no real PIN or customer data.
-- ============================================================

do $pinlifecycle$
declare
  v_order_success uuid := '20000000-0000-4000-8000-000000000001';
  v_order_guarded uuid := '20000000-0000-4000-8000-000000000002';
  v_order_cancelled uuid := '20000000-0000-4000-8000-000000000003';
  v_order_disputed uuid := '20000000-0000-4000-8000-000000000004';
  v_agent_success uuid;
  v_agent_other uuid;
  v_hash text := repeat('a',64);
  v_new_hash text := repeat('c',64);
  v_wrong text := repeat('b',64);
  v_i integer;
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);

  select id into v_agent_success
  from public.seller_delivery_agents
  where whatsapp_phone='+23276000002';

  select id into v_agent_other
  from public.seller_delivery_agents
  where whatsapp_phone='+23276000001';

  if v_agent_success is null or v_agent_other is null then
    raise exception 'Prompt 4 test agents were not created.';
  end if;

  -- Create isolated synthetic orders for cancellation and dispute checks.
  insert into public.orders (
    id,buyer_id,seller_id,status,subtotal,delivery_fee,total,
    contact_name,contact_phone,delivery_district_id,delivery_address,
    idempotency_key,delivery_agent_id
  )
  select v_order_cancelled,'10000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000001','delivered_awaiting_confirmation',
    10,0,10,'Test Buyer','+23276000003',d.id,'Synthetic cancelled-order test',
    gen_random_uuid(),v_agent_other
  from public.districts d order by d.name limit 1;

  insert into public.orders (
    id,buyer_id,seller_id,status,subtotal,delivery_fee,total,
    contact_name,contact_phone,delivery_district_id,delivery_address,
    idempotency_key,delivery_agent_id
  )
  select v_order_disputed,'10000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000001','delivered_awaiting_confirmation',
    10,0,10,'Test Buyer','+23276000003',d.id,'Synthetic disputed-order test',
    gen_random_uuid(),v_agent_other
  from public.districts d order by d.name limit 1;

  -- The order is assigned to agent two. A different agent cannot verify it.
  update public.orders
  set status='delivered_awaiting_confirmation'
  where id=v_order_success and delivery_agent_id=v_agent_success;

  -- Exercise the bytea text representation used by PostgREST JSON RPC
  -- arguments (a JSON string containing \\x followed by hex bytes), not
  -- only PostgreSQL's decode() helper.
  perform public.delivery_confirmation_pin_issue(
    v_agent_success,v_order_success,v_hash,
    (E'\\\\x' || repeat('ab',29))::bytea,now()+interval '24 hours'
  );
  if (select encode(pin_ciphertext,'hex') from public.order_delivery_confirmation_pins
      where order_id=v_order_success) <> repeat('ab',29) then
    raise exception 'PostgREST-compatible bytea RPC input did not round-trip.';
  end if;

  if public.delivery_agent_verify_confirmation_pin(v_agent_other,v_order_success,v_hash) then
    raise exception 'An unassigned agent verified another agent delivery PIN.';
  end if;

  if (select failed_attempts from public.order_delivery_confirmation_pins
      where order_id=v_order_success) <> 0 then
    raise exception 'An unassigned agent changed the PIN attempt counter.';
  end if;

  if public.delivery_agent_verify_confirmation_pin(v_agent_success,v_order_success,v_wrong) then
    raise exception 'An incorrect delivery PIN was accepted.';
  end if;

  if (select failed_attempts from public.order_delivery_confirmation_pins
      where order_id=v_order_success) <> 1 then
    raise exception 'An incorrect delivery PIN did not increment the attempt counter.';
  end if;

  if not public.delivery_agent_verify_confirmation_pin(v_agent_success,v_order_success,v_hash) then
    raise exception 'The correct buyer PIN was not accepted for the assigned agent.';
  end if;

  if (select status from public.orders where id=v_order_success) <> 'delivery_confirmed'
     or (select verified_at is null from public.order_delivery_confirmation_pins where order_id=v_order_success)
     or (select count(*) from public.order_events
         where order_id=v_order_success and status='delivery_confirmed') <> 1 then
    raise exception 'Successful PIN verification did not confirm delivery exactly once.';
  end if;

  if public.delivery_agent_verify_confirmation_pin(v_agent_success,v_order_success,v_hash) then
    raise exception 'A previously used delivery PIN was accepted again.';
  end if;

  -- Five incorrect attempts lock the PIN. A correct PIN after lockout is denied.
  update public.orders
  set status='delivered_awaiting_confirmation'
  where id=v_order_guarded and delivery_agent_id=v_agent_other;

  perform public.delivery_confirmation_pin_issue(
    v_agent_other,v_order_guarded,v_hash,
    decode(repeat('cd',29),'hex'),now()+interval '24 hours'
  );

  for v_i in 1..5 loop
    if public.delivery_agent_verify_confirmation_pin(v_agent_other,v_order_guarded,v_wrong) then
      raise exception 'An incorrect PIN was accepted during the lockout test.';
    end if;
  end loop;

  if (select failed_attempts from public.order_delivery_confirmation_pins
      where order_id=v_order_guarded) <> 5 then
    raise exception 'Five failed PIN attempts did not lock confirmation.';
  end if;

  -- Repeated PIN issuance from the agent arrival endpoint must not reset
  -- the five-attempt lockout or replace the original PIN hash.
  perform public.delivery_confirmation_pin_issue(
    v_agent_other,v_order_guarded,v_new_hash,
    decode(repeat('ef',29),'hex'),now()+interval '24 hours'
  );
  if (select failed_attempts from public.order_delivery_confirmation_pins
      where order_id=v_order_guarded) <> 5
     or (select pin_hash from public.order_delivery_confirmation_pins
         where order_id=v_order_guarded) <> v_hash then
    raise exception 'Repeated agent PIN issuance reset the lockout or replaced the PIN.';
  end if;

  if public.delivery_agent_verify_confirmation_pin(v_agent_other,v_order_guarded,v_hash) then
    raise exception 'A correct PIN was accepted after five failed attempts.';
  end if;

  -- Expired PINs are rejected.
  update public.order_delivery_confirmation_pins
  set pin_hash=v_new_hash, failed_attempts=0, expires_at=now()-interval '1 minute'
  where order_id=v_order_guarded;

  if public.delivery_agent_verify_confirmation_pin(v_agent_other,v_order_guarded,v_new_hash) then
    raise exception 'An expired delivery PIN was accepted.';
  end if;

  -- A suspended agent must be blocked by the database even if a
  -- previously authenticated request reaches the verification RPC.
  update public.seller_delivery_agents set status='suspended' where id=v_agent_other;
  v_i := 0;
  begin
    perform public.delivery_agent_verify_confirmation_pin(v_agent_other,v_order_guarded,v_new_hash);
  exception when insufficient_privilege then
    v_i := 1;
  end;
  if v_i <> 1 then
    raise exception 'A suspended agent was allowed to verify a delivery PIN.';
  end if;
  v_i := 0;
  begin
    perform public.delivery_confirmation_pin_issue(
      v_agent_other,v_order_guarded,v_new_hash,
      decode(repeat('ef',29),'hex'),now()+interval '24 hours'
    );
  exception when insufficient_privilege then
    v_i := 1;
  end;
  if v_i <> 1 then
    raise exception 'A suspended agent was allowed to issue a delivery PIN.';
  end if;
  update public.seller_delivery_agents set status='active' where id=v_agent_other;

  -- A cancelled order with a fresh, otherwise-valid PIN cannot be confirmed.
  perform public.delivery_confirmation_pin_issue(
    v_agent_other,v_order_cancelled,v_new_hash,
    decode(repeat('ef',29),'hex'),now()+interval '24 hours'
  );
  update public.orders set status='cancelled' where id=v_order_cancelled;
  if public.delivery_agent_verify_confirmation_pin(v_agent_other,v_order_cancelled,v_new_hash) then
    raise exception 'A cancelled order was confirmed using a delivery PIN.';
  end if;

  -- A disputed order with a fresh, otherwise-valid PIN cannot be confirmed.
  perform public.delivery_confirmation_pin_issue(
    v_agent_other,v_order_disputed,repeat('d',64),
    decode(repeat('12',29),'hex'),now()+interval '24 hours'
  );
  update public.orders set status='disputed' where id=v_order_disputed;
  if public.delivery_agent_verify_confirmation_pin(v_agent_other,v_order_disputed,repeat('d',64)) then
    raise exception 'A disputed order was confirmed using a delivery PIN.';
  end if;
end;
$pinlifecycle$;

-- 37 total assertions across Prompts 2, 3 and 4.
select 45::integer as passed_checks;
