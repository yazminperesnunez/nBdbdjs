import { db } from '@/lib/supabase-server';
import { handle, json } from '@/lib/http';
import { requireHost, toPublic } from '@/lib/hosts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface P { id: string; bill_id: string; name: string; is_organizer: boolean; amount_cents: number | null; status: string; locked_at: string | null; settled_method: string | null; covered_by_name: string | null }

/**
 * Panel del anfitrión (pensado para la computadora del restaurante):
 *  - active: cobros abiertos con su avance (quién pagó, cuánto falta).
 *  - history: cobros terminados, con lo que entró por CoDi y lo que se cobró por fuera.
 */
export const GET = handle(async (req: Request) => {
  const host = await requireHost(req);
  const { data: links, error } = await db().from('bill_secrets').select('bill_id, admin_token').eq('host_id', host.id);
  if (error) throw error;
  const tokens = new Map((links ?? []).map((l) => [l.bill_id as string, l.admin_token as string]));
  const ids = [...tokens.keys()];
  if (ids.length === 0) return json({ host: toPublic(host), active: [], history: [] });

  const { data: bills, error: e2 } = await db().from('bills')
    .select('id, title, kind, mode, table_label, status, total_cents, created_at, completed_at')
    .in('id', ids).order('created_at', { ascending: false }).limit(200);
  if (e2) throw e2;
  const list = bills ?? [];
  const billIds = list.map((b) => b.id as string);

  const [{ data: items }, { data: people }] = await Promise.all([
    db().from('items').select('bill_id, line_total_cents').in('bill_id', billIds),
    db().from('participants').select('id, bill_id, name, is_organizer, amount_cents, status, locked_at, settled_method, covered_by_name').in('bill_id', billIds),
  ]);
  const consumption = new Map<string, number>();
  for (const i of items ?? []) consumption.set(i.bill_id, (consumption.get(i.bill_id) ?? 0) + (i.line_total_cents ?? 0));
  const byBill = new Map<string, P[]>();
  for (const p of (people ?? []) as P[]) { if (!byBill.has(p.bill_id)) byBill.set(p.bill_id, []); byBill.get(p.bill_id)!.push(p); }

  const rows = list.map((b) => {
    const ps = (byBill.get(b.id) ?? []).filter((p) => !p.is_organizer);
    const payers = ps.filter((p) => (p.amount_cents ?? 0) > 0);
    const paid = payers.filter((p) => p.status === 'paid');
    const sum = (xs: P[]) => xs.reduce((a, p) => a + (p.amount_cents ?? 0), 0);
    const outside = paid.filter((p) => p.settled_method);
    return {
      id: b.id, title: b.title, kind: b.kind, mode: b.mode, table: b.table_label, status: b.status,
      createdAt: b.created_at, completedAt: b.completed_at, adminToken: tokens.get(b.id),
      consumptionCents: consumption.get(b.id) ?? 0,
      totalCents: b.status === 'selecting' ? sum(payers) : (b.total_cents ?? sum(payers)),
      collectedCents: sum(paid), codiCents: sum(paid) - sum(outside), outsideCents: sum(outside),
      people: ps.length, paidPeople: paid.length,
      pending: ps.filter((p) => p.status !== 'paid' && (p.locked_at || b.status === 'collecting')).map((p) => ({ name: p.name, cents: p.amount_cents ?? 0 })),
      choosing: ps.filter((p) => b.status === 'selecting' && !p.locked_at).map((p) => p.name),
      outside: outside.map((p) => ({ name: p.name, method: p.settled_method, cents: p.amount_cents ?? 0 })),
    };
  });
  return json({
    host: toPublic(host),
    active: rows.filter((r) => r.status !== 'complete'),
    history: rows.filter((r) => r.status === 'complete'),
  });
});
