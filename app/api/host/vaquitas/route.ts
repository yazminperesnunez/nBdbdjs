import { db } from '@/lib/supabase-server';
import { handle, json } from '@/lib/http';
import { requireHost } from '@/lib/hosts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Mis vaquitas como anfitrión (más recientes primero). */
export const GET = handle(async (req: Request) => {
  const host = await requireHost(req);
  const { data: links, error } = await db().from('vaquita_secrets').select('vaquita_id, admin_token').eq('host_id', host.id);
  if (error) throw error;
  const ids = (links ?? []).map((l) => l.vaquita_id);
  if (ids.length === 0) return json({ vaquitas: [] });
  const { data: vaquitas, error: e2 } = await db().from('vaquitas')
    .select('id, title, kind, mode, table_label, status, total_cents, created_at').in('id', ids).order('created_at', { ascending: false }).limit(50);
  if (e2) throw e2;
  // El token de organizador viaja solo a su anfitrión: así puede administrar sus vaquitas desde otro celular.
  const tokens = new Map((links ?? []).map((l) => [l.vaquita_id, l.admin_token]));
  return json({ vaquitas: (vaquitas ?? []).map((v) => ({ ...v, adminToken: tokens.get(v.id) })) });
});
