-- CITYMarket Prompt 5 financial ledger regression checks.
-- Runs only in the disposable PGlite database created by run-sql-tests.mjs.
set local request.jwt.claim.role = 'service_role';

do $$
declare
  v_debit uuid;
  v_credit uuid;
  v_tx uuid;
  v_retry uuid;
  v_reversal uuid;
  v_count integer;
  v_failed boolean := false;
begin
  v_debit := public.financial_ensure_system_account('clearing','clearing');
  v_credit := public.financial_ensure_system_account('platform','commission');

  if v_debit is null or v_credit is null then
    raise exception 'System account provisioning returned no account id.';
  end if;
  if (select normal_balance from public.financial_accounts where id=v_debit) <> 'debit'
     or (select normal_balance from public.financial_accounts where id=v_credit) <> 'credit' then
    raise exception 'System account normal-balance configuration is incorrect.';
  end if;

  v_tx := public.financial_post_simulated_transaction(
    'TEST-P5-0001','TEST-P5-IDEM-0001','simulated_payment',null,
    'Prompt 5 balanced test journal',null,
    jsonb_build_array(
      jsonb_build_object('account_id',v_debit,'direction','debit','amount',125.50),
      jsonb_build_object('account_id',v_credit,'direction','credit','amount',125.50)
    )
  );
  if v_tx is null then raise exception 'Balanced journal was not posted.'; end if;

  v_retry := public.financial_post_simulated_transaction(
    'TEST-P5-0001','TEST-P5-IDEM-0001','simulated_payment',null,
    'Prompt 5 balanced test journal',null,
    jsonb_build_array(
      jsonb_build_object('account_id',v_debit,'direction','debit','amount',125.50),
      jsonb_build_object('account_id',v_credit,'direction','credit','amount',125.50)
    )
  );
  if v_retry <> v_tx then raise exception 'Idempotent retry created a second transaction.'; end if;

  begin
    perform public.financial_post_simulated_transaction(
      'TEST-P5-UNBAL-01','TEST-P5-IDEM-UNBAL-01','simulated_payment',null,
      'Prompt 5 unbalanced test journal',null,
      jsonb_build_array(
        jsonb_build_object('account_id',v_debit,'direction','debit','amount',10),
        jsonb_build_object('account_id',v_credit,'direction','credit','amount',9)
      )
    );
  exception when others then v_failed := true;
  end;
  if not v_failed then raise exception 'Unbalanced journal was accepted.'; end if;

  v_reversal := public.financial_reverse_simulated_transaction(
    v_tx,'TEST-P5-REV-0001','TEST-P5-REV-IDEM-0001',
    'Prompt 5 reversal regression test',null
  );
  if v_reversal is null then raise exception 'Reversal journal was not created.'; end if;
  if public.financial_reverse_simulated_transaction(
    v_tx,'TEST-P5-REV-0001','TEST-P5-REV-IDEM-0001',
    'Prompt 5 reversal regression test',null
  ) <> v_reversal then raise exception 'Reversal retry was not idempotent.'; end if;
  if (select status from public.financial_transactions where id=v_tx) <> 'reversed' then
    raise exception 'Original journal was not marked reversed.';
  end if;
  if (select reverses_transaction_id from public.financial_transactions where id=v_reversal) <> v_tx then
    raise exception 'Reversal reference was not recorded.';
  end if;

  select count(*) into v_count
  from public.financial_ledger_entries
  where transaction_id in (v_tx,v_reversal)
    and account_id in (v_debit,v_credit);
  if v_count <> 4 then raise exception 'Expected two original and two reversal ledger lines.'; end if;

  if exists (
    select 1 from public.financial_ledger_entries
    where account_id in (v_debit,v_credit)
    group by account_id
    having sum(case when direction='debit' then amount else -amount end) <> 0
  ) then raise exception 'Original and reversal journals do not net to zero.'; end if;

  v_failed := false;
  begin
    update public.financial_ledger_entries set amount=999 where transaction_id=v_tx;
  exception when others then v_failed := true;
  end;
  if not v_failed then raise exception 'Ledger entry mutation was accepted.'; end if;

  v_failed := false;
  begin
    delete from public.financial_transactions where id=v_tx;
  exception when others then v_failed := true;
  end;
  if not v_failed then raise exception 'Transaction deletion was accepted.'; end if;

  if has_table_privilege('authenticated','public.financial_accounts','select')
     or has_table_privilege('authenticated','public.financial_transactions','select')
     or has_table_privilege('authenticated','public.financial_ledger_entries','select') then
    raise exception 'Authenticated role has direct financial table access.';
  end if;
end;
$$;

select 9::integer as passed_checks;
