import { db } from '@/lib/supabase-server';
import { handle, HttpError, json, readJson } from '@/lib/http';
import { coverableTarget } from '@/lib/cover';
import { formatCents } from '@/lib/money';
import { completeRestaurantIfCovered, getBill } from '@/lib/bills';
import { requireAdmin } from '@/lib/participant-auth';
import { HOUR, clientIpHash, enforce } from '@/lib/rate-limit';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string; pid: string }> };

/**
 * "Lo cobré en efectivo": quien organiza (restaurante o persona) marca una parte como pagada fuera de la app.
 * Solo con el token de organizador. Queda en el historial del anfitrión.
 */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id, pid } = await params;
  await readJson<Record<string, never>>(req); // exige JSON (anti-CSRF)
  const secrets = await requireAdmin(req, id);
  await enforce([{ key: `cash:ip:${clientIpHash(req)}`, max: 30, windowSec: HOUR }]);
  const bill = await getBill(id);
  const target = await coverableTarget(bill, pid);

  const { data: ok, error } = await db().rpc('settle_cash', { p_participant_id: target.id });
  if (error) throw error;
  if (!ok) throw new HttpError(409, `${target.name} ya quedó pagado.`);

  const hostId = (secrets as { host_id?: string | null }).host_id;
  if (hostId) {
    await db().from('host_events').insert({
      host_id: hostId, kind: 'cash_settled',
      detail: `${bill.title}: ${target.name} ${formatCents(target.dueCents)} en efectivo`.slice(0, 200),
    });
  }
  await completeRestaurantIfCovered(id);
  return json({ ok: true });
});
