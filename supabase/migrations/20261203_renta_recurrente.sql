-- Vaquita · migración "Renta que se cobra sola" (2026-12-03). Idempotente.

-- Calendario de cobro de una renta (privado: sin políticas RLS, solo el servidor lo lee).
create table if not exists rent_schedules (
  id                uuid primary key default gen_random_uuid(),
  source_vaquita_id text not null unique references vaquitas(id) on delete cascade,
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

-- Cada mes es una vaquita nueva de la misma serie.
alter table vaquitas add column if not exists series_id uuid references rent_schedules(id) on delete set null;
alter table vaquitas add column if not exists period text;
create unique index if not exists vaquitas_series_period_idx on vaquitas(series_id, period) where series_id is not null;

alter table rent_schedules enable row level security;
alter table rent_members   enable row level security;
