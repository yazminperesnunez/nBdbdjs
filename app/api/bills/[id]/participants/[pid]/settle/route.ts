import { db } from '@/lib/supabase-server';
import { handle, HttpError, json, readJson } from '@/lib/http';
import { coverableTarget } from '@/lib/cover';
import { formatCents } from '@/lib/money';
import { completeRestaurantIfCovered, getBill } from '@/lib/bills';
import { requireAdmin } from '@/lib/participant-auth';
import { HOUR, clientIpHash, enforce } from '@/lib/rate-limit';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string; pid: string }> };

const METHODS = { efectivo: 'en efectivo', tarjeta: 'con tarjeta', transferencia: 'por transferencia', otro: 'por fuera' } as const;

/**
 * "Lo cobré por fuera": quien organiza (restaurante o persona) marca una parte como pagada fuera de CoDi
 * (efectivo, tarjeta en terminal, transferencia u otro). Solo con el token de organizador. Queda en su historial.
 */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id, pid } = await params;
  const { method } = await readJson<{ method?: string }>(req); // exige JSON (anti-CSRF)
  if (!method || !Object.hasOwn(METHODS, method)) throw new HttpError(400, 'Elige cómo te pagó: efectivo, tarjeta, transferencia u otro.');
  const how = METHODS[method as keyof typeof METHODS];
  const secrets = await requireAdmin(req, id);
  await enforce([{ key: `settle:ip:${clientIpHash(req)}`, max: 30, windowSec: HOUR }]);
  const bill = await getBill(id);
  const target = await coverableTarget(bill, pid);

  const { data: ok, error } = await db().rpc('settle_outside', { p_participant_id: target.id, p_method: method });
  if (error) throw error;
  if (!ok) throw new HttpError(409, `${target.name} ya quedó pagado.`);

  const hostId = (secrets as { host_id?: string | null }).host_id;
  if (hostId) {
    await db().from('host_events').insert({
      host_id: hostId, kind: 'settled_outside',
      detail: `${bill.title}: ${target.name} ${formatCents(target.dueCents)} ${how}`.slice(0, 200),
    });
  }
  await completeRestaurantIfCovered(id);
  return json({ ok: true });
});
