-- CITYMarket Prompts 2-4 delivery-agent and buyer-confirmation regression checks.
-- Runs only in the disposable PGlite database created by run-sql-tests.mjs.
set request.jwt.claim.role = 'service_role';

do $$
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
$$;

select 12::integer as passed_checks;
