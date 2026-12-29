-- Prompt 3 database transition tests. Run only in a disposable test database
-- after the existing orders and Prompt 2 delivery-agent migrations.
do $$
begin
  if not public.order_status_transition_allowed('pending','accepted') then
    raise exception 'Expected pending -> accepted to be allowed';
  end if;
  if not public.order_status_transition_allowed('accepted','preparing') then
    raise exception 'Expected accepted -> preparing to be allowed';
  end if;
  if not public.order_status_transition_allowed('preparing','awaiting_agent_assignment') then
    raise exception 'Expected preparing -> awaiting_agent_assignment to be allowed';
  end if;
  if not public.order_status_transition_allowed('assigned','ready_for_collection') then
    raise exception 'Expected assigned -> ready_for_collection to be allowed';
  end if;
  if not public.order_status_transition_allowed('ready_for_collection','collected') then
    raise exception 'Expected ready_for_collection -> collected to be allowed';
  end if;
  if not public.order_status_transition_allowed('collected','out_for_delivery') then
    raise exception 'Expected collected -> out_for_delivery to be allowed';
  end if;
  if not public.order_status_transition_allowed('out_for_delivery','delivered_awaiting_confirmation') then
    raise exception 'Expected out_for_delivery -> delivered_awaiting_confirmation to be allowed';
  end if;
  if public.order_status_transition_allowed('pending','delivered_awaiting_confirmation') then
    raise exception 'A pending order must not jump directly to delivered';
  end if;
  if public.order_status_transition_allowed('cancelled','collected') then
    raise exception 'A cancelled order must not be collected';
  end if;
  if public.order_status_transition_allowed('delivered_awaiting_confirmation','refunded') then
    raise exception 'A delivered-awaiting-confirmation order must not be refunded directly';
  end if;
end;
$$;
