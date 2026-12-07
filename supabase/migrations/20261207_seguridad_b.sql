-- Vaquita · migración de seguridad, parte B (2026-12-07). Idempotente.
-- Se aplica DESPUÉS de desplegar el código que ya lee todo por la API del servidor.
-- Quita la lectura pública: con la anon key ya no se puede descargar ninguna vaquita.

drop policy if exists "lectura publica" on vaquitas;
drop policy if exists "lectura publica" on items;
drop policy if exists "lectura publica" on participants;
drop policy if exists "lectura publica" on claims;

-- Sin políticas + RLS activo = anon y authenticated no ven nada. Por si acaso, también sin permisos de tabla.
revoke all on table vaquitas, items, participants, claims, vaquita_secrets, charges, pey_transactions,
  pey_webhook_events, rent_schedules, rent_members, hosts, host_sessions, host_events, rate_limits
  from anon, authenticated;

-- El navegador ya no usa tiempo real de Supabase (consulta la API cada pocos segundos).
do $$
declare t text;
begin
  foreach t in array array['vaquitas', 'participants', 'claims'] loop
    if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
      execute format('alter publication supabase_realtime drop table %I', t);
    end if;
  end loop;
end $$;
