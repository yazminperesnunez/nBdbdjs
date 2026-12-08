-- Una CLABE se registra en pey UNA sola vez (antes se podía dar de alta repetida y volver a esperar a Banxico).
create table if not exists bank_accounts (
  clabe_hash  text primary key,            -- HMAC de la CLABE (nunca la CLABE en claro)
  pey_id      text not null,
  clabe_last4 text not null,
  holder      text,
  created_at  timestamptz not null default now()
);
alter table bank_accounts enable row level security;
revoke all on table bank_accounts from anon, authenticated;
