-- Vaquita · migración de seguridad, parte A (aditiva, 2026-12-07). Idempotente.
-- Se aplica ANTES de desplegar el código nuevo. La parte B (quitar la lectura pública) va DESPUÉS.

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
