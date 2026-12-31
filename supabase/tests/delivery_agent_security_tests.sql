-- CITYMarket Prompts 2-4 delivery-agent and buyer-confirmation regression checks.
-- Runs only in the disposable PGlite database created by run-sql-tests.mjs.
set request.jwt.claim.role = 'service_role';

do $deliverytest$
declare
  v_seller uuid := '10000000-0000-4000-8000-000000000001';
  v_agent uuid;
  v_code text := repeat('a',64);
  v_wrong text := repeat('b',64);
  v_i integer;
  v_failed boolean := false;
begin
  insert into auth.users(id,email) values(v_seller,'prompt-delivery-seller@example.invalid');

  -- Private agent tables must not be directly readable or writable by app roles.
  if not (select relrowsecurity from pg_class where oid='public.seller_delivery_agents'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.seller_delivery_agent_private_data'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.seller_delivery_agent_credentials'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.seller_delivery_agent_sessions'::regclass) then
    raise exception 'Delivery-agent tables must all have RLS enabled.';
  end if;
  if has_table_privilege('anon','public.seller_delivery_agents','select')
     or has_table_privilege('authenticated','public.seller_delivery_agents','select')
     or has_table_privilege('authenticated','public.seller_delivery_agent_private_data','select')
     or has_table_privilege('authenticated','public.seller_delivery_agent_credentials','select')
     or has_table_privilege('authenticated','public.seller_delivery_agent_sessions','select') then
    raise exception 'App roles have direct access to private delivery-agent tables.';
  end if;

  -- Registration stores ciphertext only and enforces adult age/expiry/hash format.
  v_agent := public.seller_delivery_agent_create(
    v_seller,'Test Delivery Agent','+23276000001','Test residential address',
    (current_date - interval '20 years')::date,decode(repeat('ab',32),'hex'),
    v_code,now()+interval '1 hour'
  );
  if v_agent is null then raise exception 'Delivery-agent registration failed.'; end if;
  if (select octet_length(nin_ciphertext) from public.seller_delivery_agent_private_data where agent_id=v_agent) <> 32 then
    raise exception 'Encrypted NIN payload was not stored as expected.';
  end if;
  if (select status from public.seller_delivery_agents where id=v_agent) <> 'pending_activation' then
    raise exception 'New delivery agent did not remain pending activation.';
  end if;

  -- Activation attempts are counted and the one-time activation code is consumed.
  for v_i in 1..3 loop
    if public.seller_delivery_agent_check_activation('+23276000001',v_wrong) then
      raise exception 'Incorrect activation code was accepted.';
    end if;
  end loop;
  if (select activation_attempts from public.seller_delivery_agent_credentials where agent_id=v_agent) <> 3 then
    raise exception 'Failed activation attempts were not counted.';
  end if;
  if public.seller_delivery_agent_activate('+23276000001',v_code,repeat('p',60)) <> v_agent then
    raise exception 'Valid activation code did not activate the agent.';
  end if;
  if (select status from public.seller_delivery_agents where id=v_agent) <> 'active'
     or (select activation_code_hash from public.seller_delivery_agent_credentials where agent_id=v_agent) is not null
     or (select password_hash from public.seller_delivery_agent_credentials where agent_id=v_agent) <> repeat('p',60) then
    raise exception 'Activation did not consume the code and establish active credentials.';
  end if;
  if public.seller_delivery_agent_activate('+23276000001',v_code,repeat('q',60)) is not null then
    raise exception 'A consumed activation code was reusable.';
  end if;

  -- Server-only RPCs are not executable by anonymous/authenticated clients.
  if has_function_privilege('anon','public.seller_delivery_agent_create(uuid,text,text,text,date,bytea,text,timestamp with time zone)','execute')
     or has_function_privilege('authenticated','public.seller_delivery_agent_create(uuid,text,text,text,date,bytea,text,timestamp with time zone)','execute')
     or not has_function_privilege('service_role','public.seller_delivery_agent_create(uuid,text,text,text,date,bytea,text,timestamp with time zone)','execute') then
    raise exception 'Delivery-agent creation RPC grants are unsafe.';
  end if;
  if has_function_privilege('authenticated','public.delivery_agent_update_order(uuid,uuid,text)','execute')
     or not has_function_privilege('service_role','public.delivery_agent_update_order(uuid,uuid,text)','execute') then
    raise exception 'Delivery-agent order status RPC grants are unsafe.';
  end if;

  -- PIN table and verification RPC must remain private to the trusted server path.
  if not (select relrowsecurity from pg_class where oid='public.order_delivery_confirmation_pins'::regclass)
     or has_table_privilege('anon','public.order_delivery_confirmation_pins','select')
     or has_table_privilege('authenticated','public.order_delivery_confirmation_pins','select')
     or has_function_privilege('anon','public.delivery_agent_verify_confirmation_pin(uuid,uuid,text)','execute')
     or has_function_privilege('authenticated','public.delivery_agent_verify_confirmation_pin(uuid,uuid,text)','execute')
     or not has_function_privilege('service_role','public.delivery_agent_verify_confirmation_pin(uuid,uuid,text)','execute') then
    raise exception 'Buyer confirmation PIN storage or verification grants are unsafe.';
  end if;
  if has_function_privilege('authenticated','public.buyer_delivery_confirmation_pin_verify(uuid,uuid,text)','execute') then
    raise exception 'Buyer-facing direct PIN verification should remain disabled; agent verification is the final path.';
  end if;
end;
$deliverytest$;

-- Prompt 3: an active delivery agent must not be assigned two live orders.
do $deliverytest$
declare
  v_seller uuid := '10000000-0000-4000-8000-000000000001';
  v_buyer uuid := '10000000-0000-4000-8000-000000000002';
  v_agent_one uuid;
  v_agent_two uuid;
  v_order_one uuid := '20000000-0000-4000-8000-000000000001';
  v_order_two uuid := '20000000-0000-4000-8000-000000000002';
  v_blocked boolean := false;
begin
  insert into auth.users(id,email) values(v_buyer,'prompt-delivery-buyer@example.invalid');
  insert into public.seller_delivery_agents (
    seller_user_id, full_name, whatsapp_phone, residential_address,
    date_of_birth, status, activated_at
  ) values (
    v_seller, 'Second Test Agent', '+23276000002', 'Test address, Freetown',
    (current_date - interval '20 years')::date, 'active', now()
  ) returning id into v_agent_two;

  select id into v_agent_one
  from public.seller_delivery_agents
  where seller_user_id = v_seller and whatsapp_phone = '+23276000001';

  insert into public.orders (
    id, buyer_id, seller_id, status, subtotal, delivery_fee, total,
    contact_name, contact_phone, delivery_district_id, delivery_address, idempotency_key
  )
  select v_order_one, v_buyer, v_seller, 'pending', 10, 0, 10,
    'Test Buyer', '+23276000003', d.id, 'Test delivery address', gen_random_uuid()
  from public.districts d order by d.name limit 1;

  insert into public.orders (
    id, buyer_id, seller_id, status, subtotal, delivery_fee, total,
    contact_name, contact_phone, delivery_district_id, delivery_address, idempotency_key
  )
  select v_order_two, v_buyer, v_seller, 'pending', 10, 0, 10,
    'Test Buyer', '+23276000003', d.id, 'Second test delivery address', gen_random_uuid()
  from public.districts d order by d.name limit 1;

  perform set_config('request.jwt.claims',
    jsonb_build_object('role','authenticated','sub',v_seller::text)::text, true);

  -- Exercise the required seller lifecycle before assignment.
  perform public.seller_order_action(v_order_one, 'accept', null);
  perform public.seller_order_action(v_order_one, 'prepare', null);
  perform public.seller_order_action(v_order_one, 'ready_for_assignment', null);
  perform public.seller_order_action(v_order_two, 'accept', null);
  perform public.seller_order_action(v_order_two, 'prepare', null);
  perform public.seller_order_action(v_order_two, 'ready_for_assignment', null);
  if (select status from public.orders where id = v_order_one) <> 'awaiting_agent_assignment'
     or (select status from public.orders where id = v_order_two) <> 'awaiting_agent_assignment' then
    raise exception 'Seller acceptance/preparation/assignment-ready lifecycle failed.';
  end if;

  perform public.seller_assign_delivery_agent(v_order_one, v_agent_one);
  if (select delivery_agent_id from public.orders where id = v_order_one) <> v_agent_one then
    raise exception 'First delivery assignment was not recorded.';
  end if;

  begin
    perform public.seller_assign_delivery_agent(v_order_two, v_agent_one);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'A busy delivery agent was assigned a second active order.';
  end if;

  -- Reassignment of the same order is allowed and releases the first agent.
  perform public.seller_assign_delivery_agent(v_order_one, v_agent_two);
  perform public.seller_assign_delivery_agent(v_order_two, v_agent_one);
  if (select delivery_agent_id from public.orders where id = v_order_one) <> v_agent_two
     or (select delivery_agent_id from public.orders where id = v_order_two) <> v_agent_one then
    raise exception 'Agent reassignment or availability release failed.';
  end if;

  -- Each lifecycle event creates private, durable notifications for participants.
  if not (select relrowsecurity from pg_class where oid='public.order_notifications'::regclass)
     or has_table_privilege('authenticated','public.order_notifications','select')
     or has_table_privilege('anon','public.order_notifications','select') then
    raise exception 'Order notifications must remain private to the trusted server API.';
  end if;
  if (select count(*) from public.order_notifications
      where recipient_user_id = v_buyer and order_id in (v_order_one,v_order_two)) < 8 then
    raise exception 'Buyer did not receive notifications for the order lifecycle.';
  end if;
  if (select count(*) from public.order_notifications
      where recipient_agent_id in (v_agent_one,v_agent_two) and status = 'assigned') < 2 then
    raise exception 'Assigned agents did not receive assignment notifications.';
  end if;
end;
$deliverytest$;


-- Prompt 2: suspension and deactivation invalidate existing sessions and
-- prevent new sessions. This is a database-level regression test; the HTTP
-- login/session API is covered separately by browser tests when available.
do $suspensiontest$
declare
  v_seller uuid := '10000000-0000-4000-8000-000000000003';
  v_agent uuid;
  v_session uuid;
  v_new_session uuid;
  v_blocked boolean := false;
begin
  insert into auth.users(id,email)
  values(v_seller,'prompt-suspension-seller@example.invalid');

  insert into public.seller_delivery_agents (
    seller_user_id, full_name, whatsapp_phone, residential_address,
    date_of_birth, status, activated_at
  ) values (
    v_seller, 'Suspension Test Agent', '+23276000004', 'Test address, Freetown',
    (current_date - interval '25 years')::date, 'active', now()
  ) returning id into v_agent;

  -- An active agent can obtain a server-created session.
  v_session := public.seller_delivery_agent_create_session(
    v_agent, repeat('c',64), now() + interval '1 day'
  );
  if v_session is null then
    raise exception 'Active agent could not create a session.';
  end if;

  -- Suspension must revoke every existing session immediately.
  update public.seller_delivery_agents set status = 'suspended' where id = v_agent;
  if (select revoked_at is null from public.seller_delivery_agent_sessions where id = v_session) then
    raise exception 'Suspension did not revoke the existing agent session.';
  end if;

  -- The session-creation RPC must reject suspended agents, including a
  -- login racing with or following the suspension.
  begin
    perform public.seller_delivery_agent_create_session(
      v_agent, repeat('d',64), now() + interval '1 day'
    );
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'A suspended agent was allowed to create a new session.';
  end if;

  -- Reactivation permits a fresh session; it does not resurrect the old one.
  update public.seller_delivery_agents set status = 'active' where id = v_agent;
  v_new_session := public.seller_delivery_agent_create_session(
    v_agent, repeat('e',64), now() + interval '1 day'
  );
  if v_new_session is null
     or (select revoked_at is not null from public.seller_delivery_agent_sessions where id = v_session) then
    raise exception 'Reactivation did not create a fresh session while preserving old-session revocation.';
  end if;

  -- Deactivation must revoke the fresh session too.
  update public.seller_delivery_agents set status = 'deactivated' where id = v_agent;
  if (select revoked_at is null from public.seller_delivery_agent_sessions where id = v_new_session) then
    raise exception 'Deactivation did not revoke the fresh agent session.';
  end if;
end;
$suspensiontest$;

select 25::integer as passed_checks;

