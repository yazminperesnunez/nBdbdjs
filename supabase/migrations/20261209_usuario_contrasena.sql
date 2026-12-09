-- Restaurantes: entrar con usuario y contraseña (hash scrypt fuerte) en lugar de celular + PIN (2026-12-09)
alter table hosts add column if not exists username text;
alter table hosts add column if not exists password_hash text;
create unique index if not exists hosts_username_key on hosts (lower(username)) where username is not null;
