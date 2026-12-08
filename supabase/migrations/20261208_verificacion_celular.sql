-- Vaquita/QuackPay · verificación de celular con CoDi y avisos por correo (2026-12-08). Aditiva e idempotente.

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
