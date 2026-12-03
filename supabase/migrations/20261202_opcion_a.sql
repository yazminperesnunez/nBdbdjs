-- Vaquita · migración "Opción A" (2026-12-02)
-- Idempotente: se puede correr más de una vez. Pégala en Supabase → SQL Editor → Run ANTES de desplegar.

-- ───────────────── 2. "Ya terminé, pagar mi parte" ─────────────────
alter table claims       add column if not exists locked_cents integer check (locked_cents is null or locked_cents >= 0);
alter table participants add column if not exists locked_at timestamptz;

-- Congela la parte de un participante. El cálculo lo hace la app (lib/split.ts → computeLockShare);
-- aquí se aplica dentro de un lock de la vaquita y se rechaza si el estado cambió (LOCK_CONFLICT).
create or replace function lock_participant(
  p_participant_id uuid,
  p_portions       jsonb,     -- [{ "item_id": uuid, "cents": int }]
  p_amount_cents   integer,   -- subtotal + propina
  p_snapshot       text       -- huella calculada por lockSnapshot() en lib/split.ts
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_vaquita text;
  v_status  text;
  v_locked  timestamptz;
  v_org     boolean;
  v_snap    text;
begin
  select vaquita_id into v_vaquita from participants where id = p_participant_id;
  if v_vaquita is null then raise exception 'PARTICIPANT_NOT_FOUND'; end if;

  -- Lock por vaquita: serializa congelados simultáneos y el cierre.
  select status into v_status from vaquitas where id = v_vaquita for update;
  if v_status <> 'selecting' then raise exception 'NOT_SELECTING'; end if;

  select locked_at, is_organizer into v_locked, v_org from participants where id = p_participant_id;
  if v_org then raise exception 'ORGANIZER_CANNOT_LOCK'; end if;
  if v_locked is not null then raise exception 'ALREADY_LOCKED'; end if;

  -- Misma huella que lockSnapshot(): por platillo marcado (orden por item_id)
  --   item_id|suma congelada|participant_id:weight,... (solo claimants sin congelar, orden por participant_id)
  select coalesce(string_agg(s.line, ';' order by s.item_id), '') into v_snap
  from (
    select mine.item_id,
           mine.item_id::text || '|' ||
           (select coalesce(sum(c2.locked_cents), 0) from claims c2 where c2.item_id = mine.item_id)::text || '|' ||
           coalesce((
             select string_agg(c3.participant_id::text || ':' || to_char(c3.weight, 'FM9999990.00'), ',' order by c3.participant_id)
             from claims c3 join participants p3 on p3.id = c3.participant_id
             where c3.item_id = mine.item_id and p3.locked_at is null
           ), '') as line
    from claims mine
    where mine.participant_id = p_participant_id
  ) s;
  if v_snap is distinct from p_snapshot then raise exception 'LOCK_CONFLICT'; end if;

  update claims c set locked_cents = (x->>'cents')::integer
  from jsonb_array_elements(p_portions) x
  where c.participant_id = p_participant_id and c.item_id = (x->>'item_id')::uuid;

  update participants set locked_at = now(), amount_cents = p_amount_cents where id = p_participant_id;
end;
$$;

revoke execute on function lock_participant(uuid, jsonb, integer, text) from public, anon, authenticated;

-- La propina no puede cambiar después de que alguien congeló (su monto ya la incluye).
create or replace function guard_tip_after_lock() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.tip_percent is distinct from old.tip_percent
     and exists (select 1 from participants where vaquita_id = new.id and locked_at is not null) then
    raise exception 'TIP_LOCKED';
  end if;
  return new;
end;
$$;
drop trigger if exists vaquitas_guard_tip on vaquitas;
create trigger vaquitas_guard_tip before update of tip_percent on vaquitas
  for each row execute function guard_tip_after_lock();

-- ───────────────── 4. Organizador paga antes o después ─────────────────
alter table vaquitas add column if not exists organizer_pays text not null default 'before';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'vaquitas_organizer_pays_check') then
    alter table vaquitas add constraint vaquitas_organizer_pays_check check (organizer_pays in ('before', 'after'));
  end if;
end $$;

-- ───────────────── 6. Resumen final ─────────────────
alter table vaquitas add column if not exists completed_at timestamptz;

-- record_payment: ya se puede pagar en 'selecting' (quien congeló), pero la vaquita
-- solo se completa en 'collecting', cuando ya no queda nadie sin pagar. Misma firma.
create or replace function record_payment(
  p_transaction_id text, p_participant_id uuid, p_charge_id uuid, p_amount_cents integer,
  p_base_cents integer, p_tip_cents integer, p_fee_cents integer, p_tracking_key text,
  p_paid_at timestamptz, p_raw jsonb
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_vaquita text;
begin
  select vaquita_id into v_vaquita from participants where id = p_participant_id for update;
  if v_vaquita is null then
    raise exception 'participant % not found', p_participant_id;
  end if;

  insert into pey_transactions (pey_transaction_id, charge_id, participant_id, amount_cents, base_cents,
                                tip_cents, fee_cents, tracking_key, paid_at, raw)
  values (p_transaction_id, p_charge_id, p_participant_id, p_amount_cents, p_base_cents,
          p_tip_cents, p_fee_cents, p_tracking_key, p_paid_at, p_raw)
  on conflict (pey_transaction_id) do nothing;

  if p_charge_id is not null then
    update charges set status = 'paid' where id = p_charge_id;
  end if;

  update participants set status = 'paid', paid_at = coalesce(paid_at, p_paid_at)
  where id = p_participant_id;

  if not exists (select 1 from participants where vaquita_id = v_vaquita and status <> 'paid') then
    update vaquitas set status = 'complete', completed_at = coalesce(completed_at, now())
    where id = v_vaquita and status = 'collecting';
  end if;
end;
$$;

revoke execute on function record_payment(text, uuid, uuid, integer, integer, integer, integer, text, timestamptz, jsonb) from public, anon, authenticated;
