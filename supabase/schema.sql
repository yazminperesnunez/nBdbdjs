-- QuackPay · esquema de Supabase (PostgreSQL)
-- Pégalo completo en Supabase → SQL Editor → Run.
-- Lectura pública (anon) solo de lo que se muestra en el cobro; TODA escritura pasa por la API con service role.

create extension if not exists pgcrypto;

-- ───────────────────────── Anfitriones ─────────────────────────
create table if not exists hosts (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  phone            text not null unique check (phone ~ '^[0-9]{10}$'),
  pin_hash         text not null,                          -- scrypt; el PIN nunca se guarda
  bank_account_id  text,                                   -- cuenta registrada en pey (modelo A)
  clabe_last4      text,                                   -- la CLABE completa vive en pey
  account_holder   text,
  codi_status      text,                                   -- PENDING | PROCESSING | ACTIVE | ERROR
  is_owner         boolean not null default false,         -- solo la dueña de la app puede usar la cuenta por defecto
  kind             text not null default 'person'
                   constraint hosts_kind_check check (kind in ('person', 'restaurant')),
  slug             text,                                   -- QR fijo de mesa: /mesa/<slug>/<mesa>
  tax_id           text,                                   -- RFC (opcional)
  tables_count     integer not null default 0 check (tables_count between 0 and 200),
  failed_logins    integer not null default 0,
  locked_until     timestamptz,
  created_at       timestamptz not null default now()
);
create index if not exists hosts_bank_account_idx on hosts(bank_account_id);
create unique index if not exists hosts_slug_idx on hosts(slug) where slug is not null;

create table if not exists host_sessions (
  token_hash   text primary key,                           -- sha256 del token; el token solo vive en la cookie
  host_id      uuid not null references hosts(id) on delete cascade,
  created_at   timestamptz not null default now()
);
create index if not exists host_sessions_host_idx on host_sessions(host_id);


-- ───────────────────────── Bills ─────────────────────────
create table if not exists bills (
  id              text primary key,                       -- slug corto que va en la URL
  kind            text not null check (kind in ('cuenta', 'renta')),
  title           text not null,
  organizer_name  text not null,
  status          text not null default 'selecting'
                  check (status in ('selecting', 'collecting', 'complete')),
  tip_percent     numeric(5,2) not null default 0 check (tip_percent between 0 and 100),
  total_cents     integer not null default 0,              -- se congela al cerrar
  mode            text not null default 'friends'          -- 'friends' (amigos) | 'restaurant' (pagan directo al restaurante)
                  constraint bills_mode_check check (mode in ('friends', 'restaurant')),
  table_label     text,                                    -- mesa (modo restaurante)
  organizer_pays  text not null default 'before'           -- 'before': paga con su tarjeta y cobra después; 'after': espera a juntar todo
                  constraint bills_organizer_pays_check check (organizer_pays in ('before', 'after')),
  created_at      timestamptz not null default now(),
  closed_at       timestamptz,
  completed_at    timestamptz                              -- cuando pagó el último (para el resumen)
);

-- Datos privados del cobro (nunca se exponen al cliente)
create table if not exists bill_secrets (
  bill_id      text primary key references bills(id) on delete cascade,
  admin_token     text not null,
  bank_account_id text,                                    -- ULID de pey (cuenta CLABE del organizador)
  clabe_last4     text,
  host_id         uuid references hosts(id) on delete set null -- anfitrión que recibe el dinero
);
create index if not exists bill_secrets_host_idx on bill_secrets(host_id);

-- Platillos del ticket
create table if not exists items (
  id               uuid primary key default gen_random_uuid(),
  bill_id       text not null references bills(id) on delete cascade,
  name             text not null,
  quantity         integer not null default 1 check (quantity > 0),
  line_total_cents integer not null check (line_total_cents >= 0),
  position         integer not null default 0
);
create index if not exists items_bill_idx on items(bill_id);

-- Personas en el cobro
create table if not exists participants (
  id            uuid primary key default gen_random_uuid(),
  bill_id    text not null references bills(id) on delete cascade,
  name          text not null,
  is_organizer  boolean not null default false,
  amount_cents  integer,                                   -- null mientras están eligiendo
  status        text not null default 'pending' check (status in ('pending', 'charging', 'paid')),
  paid_at       timestamptz,
  locked_at     timestamptz,                               -- congeló su parte ("Ya terminé, pagar mi parte")
  created_at    timestamptz not null default now()
);
create index if not exists participants_bill_idx on participants(bill_id);

-- Quién marcó qué platillo
create table if not exists claims (
  participant_id uuid not null references participants(id) on delete cascade,
  item_id        uuid not null references items(id) on delete cascade,
  bill_id     text not null references bills(id) on delete cascade,
  weight         numeric(6,2) not null default 1 check (weight > 0),
  locked_cents   integer check (locked_cents is null or locked_cents >= 0), -- porción congelada
  primary key (participant_id, item_id)
);
create index if not exists claims_bill_idx on claims(bill_id);

-- ───────────────────────── Renta que se cobra sola ─────────────────────────
-- Calendario de cobro de una renta (privado: sin políticas RLS, solo el servidor lo lee).
create table if not exists rent_schedules (
  id                uuid primary key default gen_random_uuid(),
  source_bill_id text not null unique references bills(id) on delete cascade,
  day_of_month      integer not null check (day_of_month between 1 and 28),
  active            boolean not null default true,
  last_period       text,                                  -- último mes cobrado 'YYYY-MM'
  created_at        timestamptz not null default now()
);

-- Roomies de esa renta y su monto. El teléfono solo se guarda si la persona aceptó el cobro automático.
create table if not exists rent_members (
  schedule_id      uuid not null references rent_schedules(id) on delete cascade,
  name             text not null,
  is_organizer     boolean not null default false,
  amount_cents     integer not null check (amount_cents >= 0),
  phone            text check (phone is null or phone ~ '^[0-9]{10}$'),
  auto_consent_at  timestamptz,
  position         integer not null default 0,
  primary key (schedule_id, name)
);

-- Cada mes es un cobro nueva de la misma serie.
alter table bills add column if not exists series_id uuid references rent_schedules(id) on delete set null;
alter table bills add column if not exists period text;
create unique index if not exists bills_series_period_idx on bills(series_id, period) where series_id is not null;

-- ───────────────────────── pey ─────────────────────────
-- Cobros enviados a pey (privado: lleva el celular)
create table if not exists charges (
  id             uuid primary key default gen_random_uuid(),
  participant_id uuid not null references participants(id) on delete cascade,
  bill_id     text not null references bills(id) on delete cascade,
  kind           text not null check (kind in ('pn', 'qr', 'demo')),
  pey_id         text,                                     -- transactionId (push) o IDC (QR)
  amount_cents   integer not null,
  phone_last4    text,
  num_ref        text,
  status         text not null default 'pending' check (status in ('pending', 'paid', 'expired', 'failed', 'unknown')),
  qr_string      text,
  expires_at     timestamptz,
  error_type     text,
  request_id     text,
  created_at     timestamptz not null default now()
);
create index if not exists charges_participant_idx on charges(participant_id);
create index if not exists charges_pey_idx on charges(pey_id);

create table if not exists pey_transactions (
  pey_transaction_id text primary key,
  charge_id          uuid references charges(id),
  participant_id     uuid references participants(id),
  amount_cents       integer not null,
  base_cents         integer not null,
  tip_cents          integer not null default 0,
  fee_cents          integer not null default 0,
  tracking_key       text,
  paid_at            timestamptz not null,
  raw                jsonb
);

create table if not exists pey_webhook_events (
  webhook_id   text primary key,
  type         text not null,
  payload      jsonb not null,
  received_at  timestamptz not null default now(),
  processed_at timestamptz,
  error        text
);

-- ───────────────────────── Registrar un pago (idempotente y atómico) ─────────────────────────
create or replace function record_payment(
  p_transaction_id text,
  p_participant_id uuid,
  p_charge_id      uuid,
  p_amount_cents   integer,
  p_base_cents     integer,
  p_tip_cents      integer,
  p_fee_cents      integer,
  p_tracking_key   text,
  p_paid_at        timestamptz,
  p_raw            jsonb
) returns void
language plpgsql
security definer
set search_path = public
as $$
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

  -- ¿Ya pagaron todos? → cobro completo (solo después de que el organizador cerró)
  if not exists (select 1 from participants where bill_id = v_bill and status <> 'paid') then
    update bills set status = 'complete', completed_at = coalesce(completed_at, now())
    where id = v_bill and status = 'collecting';
  end if;
end;
$$;

-- ───────────────────────── Congelar mi parte (Opción A) ─────────────────────────
-- Congela la parte de un participante. El cálculo lo hace la app (lib/split.ts → computeLockShare);
-- aquí se aplica dentro de un lock del cobro y se rechaza si el estado cambió (LOCK_CONFLICT).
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
  v_bill text;
  v_status  text;
  v_locked  timestamptz;
  v_org     boolean;
  v_snap    text;
begin
  select bill_id into v_bill from participants where id = p_participant_id;
  if v_bill is null then raise exception 'PARTICIPANT_NOT_FOUND'; end if;

  -- Lock por cobro: serializa congelados simultáneos y el cierre.
  select status into v_status from bills where id = v_bill for update;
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
     and exists (select 1 from participants where bill_id = new.id and locked_at is not null) then
    raise exception 'TIP_LOCKED';
  end if;
  return new;
end;
$$;
drop trigger if exists bills_guard_tip on bills;
create trigger bills_guard_tip before update of tip_percent on bills
  for each row execute function guard_tip_after_lock();

-- ───────────────────────── Seguridad (RLS) ─────────────────────────
alter table bills           enable row level security;
alter table bill_secrets    enable row level security;
alter table items              enable row level security;
alter table participants       enable row level security;
alter table claims             enable row level security;
alter table charges            enable row level security;
alter table pey_transactions   enable row level security;
alter table pey_webhook_events enable row level security;
alter table rent_schedules     enable row level security;
alter table rent_members       enable row level security;
alter table hosts              enable row level security;
alter table host_sessions      enable row level security;

-- Sin políticas = nadie con la anon key puede leer ni escribir: todo pasa por la API del servidor (service role).
-- (Antes había "lectura publica"; se quitó en la migración 20261207_seguridad_b.)

revoke execute on function record_payment from public, anon, authenticated;

-- El navegador ya no usa el tiempo real de Supabase: consulta GET /api/bills/[id]/state cada 3 s.

-- ───────────────────────── Seguridad (2026-12-07) ─────────────────────────

-- ───────────── Límite de intentos atómico (por IP, por celular, por número destino…) ─────────────
create table if not exists rate_limits (
  key          text primary key,           -- p. ej. 'login:ip:<hash>' — las IP se guardan con hash
  window_start timestamptz not null default now(),
  hits         integer not null default 0
);
alter table rate_limits enable row level security;

-- Suma un intento y dice si sigue dentro del límite. Un solo UPDATE atómico: 100 intentos simultáneos
-- cuentan como 100, no como 1.
create or replace function hit_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hits integer;
begin
  insert into rate_limits as r (key, window_start, hits) values (p_key, now(), 1)
  on conflict (key) do update set
    hits = case when r.window_start < now() - make_interval(secs => p_window_seconds) then 1 else r.hits + 1 end,
    window_start = case when r.window_start < now() - make_interval(secs => p_window_seconds) then now() else r.window_start end
  returning hits into v_hits;
  return v_hits <= p_limit;
end;
$$;
revoke execute on function hit_rate_limit(text, integer, integer) from public, anon, authenticated;

-- PIN equivocado: conteo atómico y bloqueo.
create or replace function register_failed_login(p_host uuid, p_max integer, p_lock_minutes integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update hosts set
    failed_logins = case when failed_logins + 1 >= p_max then 0 else failed_logins + 1 end,
    locked_until  = case when failed_logins + 1 >= p_max then now() + make_interval(mins => p_lock_minutes) else locked_until end
  where id = p_host;
end;
$$;
revoke execute on function register_failed_login(uuid, integer, integer) from public, anon, authenticated;

-- ───────────── Sesiones que vencen ─────────────
alter table host_sessions add column if not exists expires_at timestamptz not null default (now() + interval '30 days');

-- ───────────── Cambio de CLABE: PIN + espera de 24 h + aviso ─────────────
alter table hosts add column if not exists pending_bank_account_id text;
alter table hosts add column if not exists pending_clabe_last4 text;
alter table hosts add column if not exists pending_account_holder text;
alter table hosts add column if not exists pending_since timestamptz;

create table if not exists host_events (
  id          bigserial primary key,
  host_id     uuid not null references hosts(id) on delete cascade,
  kind        text not null,               -- 'clabe_change_requested' | 'clabe_change_applied' | 'clabe_change_cancelled' | 'logout_all'
  detail      text,
  created_at  timestamptz not null default now()
);
create index if not exists host_events_host_idx on host_events(host_id, created_at desc);
alter table host_events enable row level security;

-- ───────────── Token secreto por participante y pagos incompletos ─────────────
alter table participants add column if not exists secret_hash text;  -- sha256 del token; el id deja de ser "la contraseña"
alter table participants add column if not exists paid_cents integer not null default 0;

-- Pago que llegó incompleto: se registra la transacción (idempotente) y se suma lo recibido,
-- sin marcar a la persona como pagada.
create or replace function record_partial_payment(
  p_transaction_id text, p_participant_id uuid, p_charge_id uuid, p_amount_cents integer,
  p_base_cents integer, p_tip_cents integer, p_fee_cents integer, p_tracking_key text,
  p_paid_at timestamptz, p_raw jsonb
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inserted text;
begin
  insert into pey_transactions (pey_transaction_id, charge_id, participant_id, amount_cents, base_cents,
                                tip_cents, fee_cents, tracking_key, paid_at, raw)
  values (p_transaction_id, p_charge_id, p_participant_id, p_amount_cents, p_base_cents,
          p_tip_cents, p_fee_cents, p_tracking_key, p_paid_at, p_raw)
  on conflict (pey_transaction_id) do nothing
  returning pey_transaction_id into v_inserted;

  if v_inserted is not null then
    update participants set paid_cents = paid_cents + p_base_cents, status = 'pending' where id = p_participant_id;
    if p_charge_id is not null then update charges set status = 'paid' where id = p_charge_id; end if;
  end if;
end;
$$;
revoke execute on function record_partial_payment(text, uuid, uuid, integer, integer, integer, integer, text, timestamptz, jsonb) from public, anon, authenticated;

-- ───────────── Pesos enteros al marcar platillos ─────────────
update claims set weight = greatest(1, round(weight)) where weight <> trunc(weight) or weight < 1;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'claims_weight_integer') then
    alter table claims add constraint claims_weight_integer check (weight = trunc(weight) and weight between 1 and 20);
  end if;
end $$;

revoke all on table bills, items, participants, claims, bill_secrets, charges, pey_transactions,
  pey_webhook_events, rent_schedules, rent_members, hosts, host_sessions, host_events, rate_limits
  from anon, authenticated;

-- ───────────────────────── Verificación de celular y avisos (2026-12-08) ─────────────────────────

alter table hosts add column if not exists phone_verified_at timestamptz;   -- aprobó el cobro CoDi de $0.01 a su número
alter table hosts add column if not exists email text;                      -- correo opcional para avisos
alter table hosts add column if not exists codi_notified_at timestamptz;    -- ya se le avisó que su CLABE quedó activa ante Banxico

create table if not exists phone_verifications (
  id           uuid primary key default gen_random_uuid(),
  host_id      uuid not null references hosts(id) on delete cascade,
  phone        text not null,
  pey_id       text,                       -- transactionId del cobro push de $0.01
  status       text not null default 'pending' check (status in ('pending', 'verified', 'failed')),
  created_at   timestamptz not null default now(),
  verified_at  timestamptz
);
create index if not exists phone_verifications_host_idx on phone_verifications(host_id, created_at desc);
alter table phone_verifications enable row level security;
revoke all on table phone_verifications from anon, authenticated;

-- Marca verificado de forma atómica (idempotente: el webhook y la consulta manual pueden llegar a la vez).
create or replace function confirm_phone_verification(p_id uuid, p_phone text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_host uuid;
begin
  update phone_verifications set status = 'verified', verified_at = now()
   where id = p_id and status = 'pending' and phone = p_phone
  returning host_id into v_host;
  if v_host is null then return false; end if;
  update hosts set phone_verified_at = coalesce(phone_verified_at, now()) where id = v_host and phone = p_phone;
  return true;
end $$;
revoke execute on function confirm_phone_verification(uuid, text) from public, anon, authenticated;

-- ───────────── Cubrir la parte de otra persona / cobro en efectivo (2026-12-09) ─────────────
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

-- ───────────── Cobro por fuera de CoDi: efectivo, tarjeta, transferencia u otro (2026-12-09) ─────────────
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

-- ───────────── Restaurantes: usuario y contraseña (2026-12-09) ─────────────
alter table hosts add column if not exists username text;
alter table hosts add column if not exists password_hash text;
create unique index if not exists hosts_username_key on hosts (lower(username)) where username is not null;
