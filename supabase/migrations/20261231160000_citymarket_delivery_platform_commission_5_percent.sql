-- CITYMarket delivery allocation revision: lower platform commission to 5%.
-- Future orders only. Existing immutable order allocation snapshots are intentionally untouched.
-- Development branch migration; do not apply to production without explicit approval.

alter table public.citymarket_delivery_allocation_rules
  drop constraint if exists citymarket_delivery_allocation_rules_platform_percent_check;

alter table public.citymarket_delivery_allocation_rules
  add constraint citymarket_delivery_allocation_rules_platform_percent_check
  check (platform_percent = 5);

update public.citymarket_delivery_allocation_rules
set platform_percent = 5,
    unallocated_percent = 100 - agent_percent - 5 - tax_percent,
    updated_at = now()
where rule_key = 'default';

comment on column public.citymarket_delivery_allocation_rules.platform_percent is
  'CITYMarket delivery-fee platform allocation. Revised to 5 percent for new orders; historical snapshots remain unchanged.';
comment on column public.citymarket_delivery_allocation_rules.unallocated_percent is
  'Residual delivery-fee percentage not assigned to a beneficiary; 20 percent under the current 70/5/5 planning rule.';
