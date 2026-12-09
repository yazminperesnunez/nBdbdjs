import { db } from '@/lib/supabase-server';
import { handle, HttpError } from '@/lib/http';
import { MIN, clientIpHash, enforce } from '@/lib/rate-limit';
import { isBillId } from '@/lib/bills';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

const PARTICIPANT_COLS = 'id, bill_id, name, is_organizer, amount_cents, status, paid_at, locked_at, created_at, paid_cents, covered_by_name, settled_cash_at, settled_method, secret_hash';

/**
 * Estado de UNA bill (quien tiene la liga). Reemplaza la lectura pública de Supabase:
 * ya no se puede listar ni descargar otras bills, y nunca salen tokens ni hashes.
 */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  if (!isBillId(id)) throw new HttpError(404, 'No encontramos este cobro.');
  await enforce([{ key: `state:ip:${clientIpHash(req)}`, max: 240, windowSec: MIN }], 'Demasiadas consultas. Espera un momento.');
  const [v, i, p, c] = await Promise.all([
    db().from('bills').select('*').eq('id', id).maybeSingle(),
    db().from('items').select('*').eq('bill_id', id).order('position'),
    db().from('participants').select(PARTICIPANT_COLS).eq('bill_id', id).order('created_at'),
    db().from('claims').select('participant_id, item_id, bill_id, weight, locked_cents').eq('bill_id', id),
  ]);
  if (v.error) throw v.error;
  if (!v.data) throw new HttpError(404, 'No encontramos este cobro.');
  const participants = ((p.data ?? []) as Array<Record<string, unknown>>).map(({ secret_hash, ...rest }) => ({ ...rest, claimed: Boolean(secret_hash) }));
  return Response.json({ bill: v.data, items: i.data ?? [], participants, claims: c.data ?? [] }, { headers: { 'Cache-Control': 'no-store' } });
});
