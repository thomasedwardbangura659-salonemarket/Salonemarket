-- CITYMarket delivery allocation revision: 90% agent, 5% services fee, 5% provisional tax.
-- Future orders only. Existing immutable order allocation snapshots are intentionally untouched.
-- Development branch migration; do not apply to production without explicit approval.

alter table public.citymarket_delivery_allocation_rules
  drop constraint if exists citymarket_delivery_allocation_rules_platform_percent_check;

-- Update the existing default row before adding the stricter 5% constraint.
-- The update is atomic with the percentage total check: 90 + 5 + tax + residual = 100.
update public.citymarket_delivery_allocation_rules
set agent_percent = 90,
    platform_percent = 5,
    unallocated_percent = 100 - 90 - 5 - tax_percent,
    updated_at = now()
where rule_key = 'default';

alter table public.citymarket_delivery_allocation_rules
  add constraint citymarket_delivery_allocation_rules_platform_percent_check
  check (platform_percent = 5);

comment on column public.citymarket_delivery_allocation_rules.agent_percent is
  'Delivery agent total allocation, including the additional 20 percentage points; 90 percent under the current planning rule.';
comment on column public.citymarket_delivery_allocation_rules.platform_percent is
  'CITYMarket Services Fee allocation for new delivery orders; 5 percent under the current planning rule.';
comment on column public.citymarket_delivery_allocation_rules.unallocated_percent is
  'Residual delivery-fee percentage. Zero under the current 90/5/5 planning rule.';
