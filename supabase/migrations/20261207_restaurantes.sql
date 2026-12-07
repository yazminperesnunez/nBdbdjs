-- Vaquita · migración "Restaurantes" (2026-12-07). Idempotente.
-- Un anfitrión puede ser persona o restaurante. En modo restaurante cada comensal paga su parte
-- directo a la CLABE del restaurante; el restaurante no es participante y no paga nada.

alter table hosts add column if not exists kind text not null default 'person';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'hosts_kind_check') then
    alter table hosts add constraint hosts_kind_check check (kind in ('person', 'restaurant'));
  end if;
end $$;
alter table hosts add column if not exists slug text;            -- para el QR fijo de cada mesa: /mesa/<slug>/<mesa>
alter table hosts add column if not exists tax_id text;          -- RFC (opcional)
alter table hosts add column if not exists tables_count integer not null default 0 check (tables_count between 0 and 200);
create unique index if not exists hosts_slug_idx on hosts(slug) where slug is not null;

alter table vaquitas add column if not exists mode text not null default 'friends';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'vaquitas_mode_check') then
    alter table vaquitas add constraint vaquitas_mode_check check (mode in ('friends', 'restaurant'));
  end if;
end $$;
alter table vaquitas add column if not exists table_label text;  -- "4", "Terraza 2"…
