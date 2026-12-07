-- Vaquita · migración "Anfitriones" (2026-12-07). Idempotente.
-- Cualquiera se registra como anfitrión (celular + PIN) y su CLABE queda guardada para todas sus vaquitas.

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
  failed_logins    integer not null default 0,
  locked_until     timestamptz,
  created_at       timestamptz not null default now()
);
create index if not exists hosts_bank_account_idx on hosts(bank_account_id);

create table if not exists host_sessions (
  token_hash   text primary key,                           -- sha256 del token; el token solo vive en la cookie
  host_id      uuid not null references hosts(id) on delete cascade,
  created_at   timestamptz not null default now()
);
create index if not exists host_sessions_host_idx on host_sessions(host_id);

alter table vaquita_secrets add column if not exists host_id uuid references hosts(id) on delete set null;
create index if not exists vaquita_secrets_host_idx on vaquita_secrets(host_id);

-- Privadas: sin políticas RLS, solo el servidor (service role) las lee.
alter table hosts         enable row level security;
alter table host_sessions enable row level security;
