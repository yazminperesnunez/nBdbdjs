import { db } from '@/lib/supabase-server';
import { handle, HttpError, json, readJson } from '@/lib/http';
import { createCodiCharge } from '@/lib/charges';
import { coverableTarget } from '@/lib/cover';
import { getBill } from '@/lib/bills';
import { requireParticipant } from '@/lib/participant-auth';
import { DAY, HOUR, clientIpHash, enforce } from '@/lib/rate-limit';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string; pid: string }> };

const PUSH_COOLDOWN_SEC = 60;

/**
 * "Yo pago lo de Manuel": alguien de la mesa (con SU token) paga la parte de otra persona con CoDi.
 * El cobro queda a nombre de la persona cubierta (así su parte se marca pagada) y guarda quién pagó.
 */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id, pid } = await params;
  const body = await readJson<{ participantId?: string; method?: 'pn' | 'qr'; phone?: string }>(req);
  const bill = await getBill(id);
  const payer = await requireParticipant(req, id, body.participantId);
  if (payer.id === pid) throw new HttpError(400, 'Para tu propia parte usa el botón de pagar.');
  const target = await coverableTarget(bill, pid);

  const method = body.method === 'qr' ? 'qr' : 'pn';
  const phone = (body.phone ?? '').replace(/\D/g, '').slice(-10);
  if (method === 'pn' && !/^[0-9]{10}$/.test(phone)) throw new HttpError(400, 'Escribe tu celular a 10 dígitos.');

  const ip = clientIpHash(req);
  const rules = [
    { key: `charge:ip:${ip}`, max: 20, windowSec: HOUR },
    { key: `charge:bill:${id}`, max: 120, windowSec: HOUR },
  ];
  if (method === 'pn') rules.push({ key: `charge:phone:${phone}`, max: 4, windowSec: HOUR }, { key: `charge:phone-day:${phone}`, max: 10, windowSec: DAY });
  await enforce(rules, 'Se enviaron demasiados cobros. Espera un rato o paga con el QR.');

  if (method === 'pn') {
    await enforce([{ key: `charge:participant:${target.id}`, max: 1, windowSec: PUSH_COOLDOWN_SEC }],
      'Ya se envió un cobro por esta parte. Revisa la app de tu banco; si no llegó, intenta en un minuto.');
    const since = new Date(Date.now() - PUSH_COOLDOWN_SEC * 1000).toISOString();
    const { data: recent } = await db().from('charges').select('id').eq('participant_id', target.id)
      .eq('kind', 'pn').gte('created_at', since).limit(1);
    if (recent && recent.length > 0) throw new HttpError(429, 'Ya se envió un cobro por esta parte. Revisa la app de tu banco; si no llegó, intenta en un minuto.');
  }

  const result = await createCodiCharge({
    billId: id, billTitle: bill.title, participantId: target.id, amountCents: target.dueCents, method, phone, coveredBy: payer.id,
  });
  return json({ ...result, targetId: target.id });
});
