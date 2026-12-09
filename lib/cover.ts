import 'server-only';
import { db } from './supabase-server';
import { HttpError } from './http';
import { isUuid } from './bills';
import type { Participant, Bill } from './types';

/**
 * ¿Se puede pagar / marcar la parte de esta persona por fuera de ella?
 * Solo partes ya fijas: cuenta cerrada por quien organiza, o restaurante con la parte congelada ("Ya terminé").
 */
export async function coverableTarget(bill: Bill, targetId: string): Promise<Participant & { dueCents: number }> {
  if (!isUuid(targetId)) throw new HttpError(404, 'No encontramos a esa persona en la mesa.');
  const { data } = await db().from('participants').select('*').eq('id', targetId).eq('bill_id', bill.id).maybeSingle();
  const t = data as (Participant & { paid_cents?: number }) | null;
  if (!t) throw new HttpError(404, 'No encontramos a esa persona en la mesa.');
  if (t.is_organizer) throw new HttpError(400, 'Esa persona organiza la cuenta.');
  if (t.status === 'paid') throw new HttpError(409, `${t.name} ya quedó pagado.`);
  const fixed = bill.status === 'collecting' || (bill.status === 'selecting' && Boolean(t.locked_at));
  if (!fixed) throw new HttpError(409, `${t.name} todavía está eligiendo sus platillos. Espera a que termine.`);
  const dueCents = (t.amount_cents ?? 0) - (t.paid_cents ?? 0);
  if (dueCents <= 0) throw new HttpError(400, `${t.name} no tiene monto por pagar.`);
  return { ...t, dueCents };
}
