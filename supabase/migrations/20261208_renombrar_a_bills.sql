-- QuackPay · renombra el modelo de datos a `bills` (nombre anterior de la app: «vaquita»).
-- Solo cambia nombres: los datos, los permisos y las políticas de RLS se conservan.
-- Debe aplicarse junto con el despliegue del código que ya usa `bills` y `bill_id`.

begin;

-- Tablas
alter table vaquitas        rename to bills;
alter table vaquita_secrets rename to bill_secrets;

-- Columnas que apuntan al cobro
alter table items          rename column vaquita_id        to bill_id;
alter table participants   rename column vaquita_id        to bill_id;
alter table claims         rename column vaquita_id        to bill_id;
alter table bill_secrets   rename column vaquita_id        to bill_id;
alter table charges        rename column vaquita_id        to bill_id;
alter table rent_schedules rename column source_vaquita_id to source_bill_id;

-- Restricciones (al renombrar una restricción de llave primaria o única también se renombra su índice)
alter table bills rename constraint vaquitas_pkey                  to bills_pkey;
alter table bills rename constraint vaquitas_kind_check            to bills_kind_check;
alter table bills rename constraint vaquitas_status_check          to bills_status_check;
alter table bills rename constraint vaquitas_tip_percent_check     to bills_tip_percent_check;
alter table bills rename constraint vaquitas_mode_check            to bills_mode_check;
alter table bills rename constraint vaquitas_organizer_pays_check  to bills_organizer_pays_check;
alter table bills rename constraint vaquitas_series_id_fkey        to bills_series_id_fkey;
alter table bill_secrets rename constraint vaquita_secrets_pkey             to bill_secrets_pkey;
alter table bill_secrets rename constraint vaquita_secrets_vaquita_id_fkey  to bill_secrets_bill_id_fkey;
alter table bill_secrets rename constraint vaquita_secrets_host_id_fkey     to bill_secrets_host_id_fkey;
alter table items        rename constraint items_vaquita_id_fkey        to items_bill_id_fkey;
alter table participants rename constraint participants_vaquita_id_fkey to participants_bill_id_fkey;
alter table claims       rename constraint claims_vaquita_id_fkey       to claims_bill_id_fkey;
alter table charges      rename constraint charges_vaquita_id_fkey      to charges_bill_id_fkey;
alter table rent_schedules rename constraint rent_schedules_source_vaquita_id_key  to rent_schedules_source_bill_id_key;
alter table rent_schedules rename constraint rent_schedules_source_vaquita_id_fkey to rent_schedules_source_bill_id_fkey;

-- Índices sueltos
alter index items_vaquita_idx          rename to items_bill_idx;
alter index participants_vaquita_idx   rename to participants_bill_idx;
alter index claims_vaquita_idx         rename to claims_bill_idx;
alter index vaquitas_series_period_idx rename to bills_series_period_idx;
alter index vaquita_secrets_host_idx   rename to bill_secrets_host_idx;

-- Trigger de la propina
alter trigger vaquitas_guard_tip on bills rename to bills_guard_tip;

-- Funciones que nombran las tablas o columnas en su código
create or replace function public.guard_tip_after_lock()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
  if new.tip_percent is distinct from old.tip_percent
     and exists (select 1 from participants where bill_id = new.id and locked_at is not null) then
    raise exception 'TIP_LOCKED';
  end if;
  return new;
end;
$function$;

create or replace function public.lock_participant(p_participant_id uuid, p_portions jsonb, p_amount_cents integer, p_snapshot text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_bill    text;
  v_status  text;
  v_locked  timestamptz;
  v_org     boolean;
  v_snap    text;
begin
  select bill_id into v_bill from participants where id = p_participant_id;
  if v_bill is null then raise exception 'PARTICIPANT_NOT_FOUND'; end if;

  select status into v_status from bills where id = v_bill for update;
  if v_status <> 'selecting' then raise exception 'NOT_SELECTING'; end if;

  select locked_at, is_organizer into v_locked, v_org from participants where id = p_participant_id;
  if v_org then raise exception 'ORGANIZER_CANNOT_LOCK'; end if;
  if v_locked is not null then raise exception 'ALREADY_LOCKED'; end if;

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
$function$;

create or replace function public.record_payment(p_transaction_id text, p_participant_id uuid, p_charge_id uuid, p_amount_cents integer, p_base_cents integer, p_tip_cents integer, p_fee_cents integer, p_tracking_key text, p_paid_at timestamp with time zone, p_raw jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_bill text;
begin
  select bill_id into v_bill from participants where id = p_participant_id for update;
  if v_bill is null then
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

  if not exists (select 1 from participants where bill_id = v_bill and status <> 'paid') then
    update bills set status = 'complete', completed_at = coalesce(completed_at, now())
    where id = v_bill and status = 'collecting';
  end if;
end;
$function$;

commit;
