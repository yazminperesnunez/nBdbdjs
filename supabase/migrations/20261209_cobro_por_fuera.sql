-- "Lo cobré por fuera": efectivo, tarjeta (terminal), transferencia u otro (2026-12-09)
alter table participants add column if not exists settled_method text
  check (settled_method is null or settled_method in ('efectivo', 'tarjeta', 'transferencia', 'otro'));
update participants set settled_method = 'efectivo' where settled_cash_at is not null and settled_method is null;

create or replace function settle_outside(p_participant_id uuid, p_method text) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bill text;
  v_status text;
begin
  if p_method not in ('efectivo', 'tarjeta', 'transferencia', 'otro') then raise exception 'BAD_METHOD'; end if;
  select bill_id, status into v_bill, v_status from participants where id = p_participant_id for update;
  if v_bill is null or v_status = 'paid' then return false; end if;

  update participants set status = 'paid', paid_at = now(), settled_cash_at = now(), settled_method = p_method
  where id = p_participant_id;

  if not exists (select 1 from participants where bill_id = v_bill and status <> 'paid') then
    update bills set status = 'complete', completed_at = coalesce(completed_at, now())
    where id = v_bill and status = 'collecting';
  end if;
  return true;
end;
$$;
revoke execute on function settle_outside from public, anon, authenticated;
drop function if exists settle_cash(uuid);
