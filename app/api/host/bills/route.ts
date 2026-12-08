import { db } from '@/lib/supabase-server';
import { handle, json } from '@/lib/http';
import { requireHost } from '@/lib/hosts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Mis cobros como anfitrión (más recientes primero). */
export const GET = handle(async (req: Request) => {
  const host = await requireHost(req);
  const { data: links, error } = await db().from('bill_secrets').select('bill_id, admin_token').eq('host_id', host.id);
  if (error) throw error;
  const ids = (links ?? []).map((l) => l.bill_id);
  if (ids.length === 0) return json({ bills: [] });
  const { data: bills, error: e2 } = await db().from('bills')
    .select('id, title, kind, mode, table_label, status, total_cents, created_at').in('id', ids).order('created_at', { ascending: false }).limit(50);
  if (e2) throw e2;
  // El token de organizador viaja solo a su anfitrión: así puede administrar sus cobros desde otro celular.
  const tokens = new Map((links ?? []).map((l) => [l.bill_id, l.admin_token]));
  return json({ bills: (bills ?? []).map((v) => ({ ...v, adminToken: tokens.get(v.id) })) });
});
