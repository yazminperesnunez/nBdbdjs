-- "Yo pago lo de Manuel" y "Lo cobré en efectivo" (2026-12-09)
-- Quién cubrió la parte de otra persona, o si el restaurante la cobró fuera de la app.
alter table participants add column if not exists covered_by_name text;          -- nombre de quien pagó por esta persona
alter table participants add column if not exists settled_cash_at timestamptz;    -- el organizador la marcó como cobrada en efectivo
alter table charges add column if not exists covered_by uuid references participants(id) on delete set null; -- quién paga este cobro (si no es el dueño)

-- Marca una parte como cobrada en efectivo (solo el servidor la llama, tras validar el token del organizador).
create or replace function settle_cash(p_participant_id uuid) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bill text;
  v_status text;
begin
  select bill_id, status into v_bill, v_status from participants where id = p_participant_id for update;
  if v_bill is null or v_status = 'paid' then return false; end if;

  update participants set status = 'paid', paid_at = now(), settled_cash_at = now() where id = p_participant_id;

  if not exists (select 1 from participants where bill_id = v_bill and status <> 'paid') then
    update bills set status = 'complete', completed_at = coalesce(completed_at, now())
    where id = v_bill and status = 'collecting';
  end if;
  return true;
end;
$$;
revoke execute on function settle_cash from public, anon, authenticated;
