-- Vaquita · esquema de Supabase (PostgreSQL)
-- Pégalo completo en Supabase → SQL Editor → Run.
-- Lectura pública (anon) solo de lo que se muestra en la vaquita; TODA escritura pasa por la API con service role.

create extension if not exists pgcrypto;

-- ───────────────────────── Vaquitas ─────────────────────────
create table if not exists vaquitas (
  id              text primary key,                       -- slug corto que va en la URL
  kind            text not null check (kind in ('cuenta', 'renta')),
  title           text not null,
  organizer_name  text not null,
  status          text not null default 'selecting'
                  check (status in ('selecting', 'collecting', 'complete')),
  tip_percent     numeric(5,2) not null default 0 check (tip_percent between 0 and 100),
  total_cents     integer not null default 0,              -- se congela al cerrar
  created_at      timestamptz not null default now(),
  closed_at       timestamptz
);

-- Datos privados de la vaquita (nunca se exponen al cliente)
create table if not exists vaquita_secrets (
  vaquita_id      text primary key references vaquitas(id) on delete cascade,
  admin_token     text not null,
  bank_account_id text,                                    -- ULID de pey (cuenta CLABE del organizador)
  clabe_last4     text
);

-- Platillos del ticket
create table if not exists items (
  id               uuid primary key default gen_random_uuid(),
  vaquita_id       text not null references vaquitas(id) on delete cascade,
  name             text not null,
  quantity         integer not null default 1 check (quantity > 0),
  line_total_cents integer not null check (line_total_cents >= 0),
  position         integer not null default 0
);
create index if not exists items_vaquita_idx on items(vaquita_id);

-- Personas en la vaquita
create table if not exists participants (
  id            uuid primary key default gen_random_uuid(),
  vaquita_id    text not null references vaquitas(id) on delete cascade,
  name          text not null,
  is_organizer  boolean not null default false,
  amount_cents  integer,                                   -- null mientras están eligiendo
  status        text not null default 'pending' check (status in ('pending', 'charging', 'paid')),
  paid_at       timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists participants_vaquita_idx on participants(vaquita_id);

-- Quién marcó qué platillo
create table if not exists claims (
  participant_id uuid not null references participants(id) on delete cascade,
  item_id        uuid not null references items(id) on delete cascade,
  vaquita_id     text not null references vaquitas(id) on delete cascade,
  weight         numeric(6,2) not null default 1 check (weight > 0),
  primary key (participant_id, item_id)
);
create index if not exists claims_vaquita_idx on claims(vaquita_id);

-- ───────────────────────── pey ─────────────────────────
-- Cobros enviados a pey (privado: lleva el celular)
create table if not exists charges (
  id             uuid primary key default gen_random_uuid(),
  participant_id uuid not null references participants(id) on delete cascade,
  vaquita_id     text not null references vaquitas(id) on delete cascade,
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

  -- ¿Ya pagaron todos? → vaquita completa
  if not exists (select 1 from participants where vaquita_id = v_vaquita and status <> 'paid') then
    update vaquitas set status = 'complete' where id = v_vaquita;
  end if;
end;
$$;

-- ───────────────────────── Seguridad (RLS) ─────────────────────────
alter table vaquitas           enable row level security;
alter table vaquita_secrets    enable row level security;
alter table items              enable row level security;
alter table participants       enable row level security;
alter table claims             enable row level security;
alter table charges            enable row level security;
alter table pey_transactions   enable row level security;
alter table pey_webhook_events enable row level security;

-- Quien tiene el link de la vaquita puede verla (los IDs son aleatorios).
drop policy if exists "lectura publica" on vaquitas;
create policy "lectura publica" on vaquitas     for select using (true);
drop policy if exists "lectura publica" on items;
create policy "lectura publica" on items        for select using (true);
drop policy if exists "lectura publica" on participants;
create policy "lectura publica" on participants for select using (true);
drop policy if exists "lectura publica" on claims;
create policy "lectura publica" on claims       for select using (true);
-- vaquita_secrets, charges, pey_transactions y pey_webhook_events: sin políticas = solo service role.

revoke execute on function record_payment from public, anon, authenticated;

-- ───────────────────────── Tiempo real ─────────────────────────
-- La barra de progreso se actualiza sola cuando alguien paga o marca un platillo.
do $$
declare t text;
begin
  foreach t in array array['vaquitas', 'participants', 'claims'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
      execute format('alter publication supabase_realtime add table %I', t);
    end if;
  end loop;
end $$;
