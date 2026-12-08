import { db } from '@/lib/supabase-server';
import { handle, HttpError, json, readJson } from '@/lib/http';
import { createCodiCharge } from '@/lib/charges';
import { saveAutoConsent } from '@/lib/rent';
import { getVaquita } from '@/lib/vaquitas';
import { requireParticipant } from '@/lib/participant-auth';
import { DAY, HOUR, clientIpHash, enforce } from '@/lib/rate-limit';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ id: string }> };

interface PayBody {
  participantId?: string;
  method?: 'pn' | 'qr';
  phone?: string;
  autoMonthly?: boolean; // renta: "cóbrame automático cada mes a este número"
}

/** Espera mínima entre dos cobros push al mismo participante (sin excepción: no hay "reenviar ya"). */
const PUSH_COOLDOWN_SEC = 60;

/**
 * Genera el cobro CoDi de un participante (solo desde SU celular: token secreto).
 *  - pn: notificación push a su app bancaria.
 *  - qr: QR CoDi para escanear desde otro dispositivo o desde la galería en la app del banco.
 */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const body = await readJson<PayBody>(req);
  const vaquita = await getVaquita(id);
  const participant = await requireParticipant(req, id, body.participantId);
  // Se puede pagar cuando el organizador cerró, o antes si la persona ya congeló su parte ("Ya terminé").
  const canPay = vaquita.status === 'collecting' || (vaquita.status === 'selecting' && Boolean(participant.locked_at));
  if (!canPay) throw new HttpError(409, vaquita.status === 'complete' ? 'Este cobro ya está pagado completo.' : 'El organizador todavía no cierra la cuenta.');

  if (participant.status === 'paid') throw new HttpError(409, 'Ya pagaste tu parte.');
  // Si un pago llegó incompleto, solo se cobra lo que falta.
  const paidSoFar = (participant as { paid_cents?: number }).paid_cents ?? 0;
  const amountCents = (participant.amount_cents ?? 0) - paidSoFar;
  if (amountCents <= 0) throw new HttpError(400, 'No tienes monto por pagar.');

  const method = body.method === 'qr' ? 'qr' : 'pn';
  const phone = (body.phone ?? '').replace(/\D/g, '').slice(-10);
  if (method === 'pn' && !/^[0-9]{10}$/.test(phone)) throw new HttpError(400, 'Escribe tu celular a 10 dígitos.');

  // Frenos contra cobros molestos o falsos a números ajenos: por número destino, por IP y por vaquita.
  const ip = clientIpHash(req);
  const rules = [
    { key: `charge:ip:${ip}`, max: 20, windowSec: HOUR },
    { key: `charge:vaquita:${id}`, max: 120, windowSec: HOUR },
  ];
  if (method === 'pn') {
    rules.push({ key: `charge:phone:${phone}`, max: 4, windowSec: HOUR }, { key: `charge:phone-day:${phone}`, max: 10, windowSec: DAY });
  }
  await enforce(rules, 'Se enviaron demasiados cobros. Espera un rato o paga con el QR.');

  // Siempre: un push a la vez por participante (y por número), con 60 s de espera.
  if (method === 'pn') {
    // Atómico: dos toques al mismo tiempo no mandan dos cobros
    await enforce([{ key: `charge:participant:${participant.id}`, max: 1, windowSec: PUSH_COOLDOWN_SEC }],
      'Ya te enviamos el cobro. Revisa la app de tu banco; si no llegó, intenta de nuevo en un minuto.');
    const since = new Date(Date.now() - PUSH_COOLDOWN_SEC * 1000).toISOString();
    const { data: recent } = await db().from('charges').select('id').eq('participant_id', participant.id)
      .eq('kind', 'pn').gte('created_at', since).limit(1);
    if (recent && recent.length > 0) throw new HttpError(429, 'Ya te enviamos el cobro. Revisa la app de tu banco; si no llegó, intenta de nuevo en un minuto.');
  }

  const result = await createCodiCharge({
    vaquitaId: id, vaquitaTitle: vaquita.title, participantId: participant.id, amountCents, method, phone,
  });

  // Renta mensual: si la persona aceptó, guardamos su número para mandarle el cobro CoDi solo cada mes.
  if (body.autoMonthly && method === 'pn' && vaquita.series_id) {
    await saveAutoConsent(vaquita.series_id, participant.name, phone);
  }

  return json({ ...result, autoMonthly: Boolean(body.autoMonthly && method === 'pn' && vaquita.series_id) });
});
