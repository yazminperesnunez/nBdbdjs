import { db } from '@/lib/supabase-server';
import { handle, HttpError, json, readJson } from '@/lib/http';
import { adminToken, shortId } from '@/lib/ids';
import { splitEqually } from '@/lib/split';
import { createRentSchedule } from '@/lib/rent';
import { currentHost } from '@/lib/hosts';
import { newParticipantToken } from '@/lib/participant-auth';
import { DAY, HOUR, clientIpHash, enforce } from '@/lib/rate-limit';
import { assertSafeText } from '@/lib/abuse';
import type { ReceiptItem } from '@/lib/types';

export const runtime = 'nodejs';

interface CreateBody {
  kind: 'cuenta' | 'renta';
  title?: string;
  organizerName: string;
  tipPercent?: number;
  organizerPays?: 'before' | 'after';           // cuenta: paga antes con su tarjeta, o espera a juntar todo
  items?: ReceiptItem[];                        // cuenta
  tableLabel?: string;                          // restaurante: mesa
  rent?: {                                      // renta
    totalCents: number;
    roommates: Array<{ name: string; amountCents?: number }>; // sin amountCents = parejo
    recurring?: { dayOfMonth: number };          // "cobrar automático cada mes"
  };
}

// Sin caracteres de control ni < > (nada que parezca HTML en nombres, títulos o platillos)
const clean = (s: unknown, max = 60) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '');

export const POST = handle(async (req: Request) => {
  const body = await readJson<CreateBody>(req);
  const host = await currentHost(req); // la vaquita cobra a la CLABE del anfitrión con sesión
  // Sin cuenta para recibir, los demás marcarían todo y al final no podrían pagar: se pide desde el principio.
  if (!host) throw new HttpError(401, 'Para cobrar necesitas tu cuenta (es gratis y tarda un minuto). Así el dinero te llega a ti.');
  if (!host.bank_account_id && !host.is_owner) throw new HttpError(400, 'Antes de cobrar guarda tu CLABE en tu cuenta: ahí te llega el dinero.');
  if (body.kind !== 'cuenta' && body.kind !== 'renta') throw new HttpError(400, 'Tipo de vaquita inválido.');
  // Límites: CoDi acepta hasta $1,000,000 por cobro; nada de montos absurdos ni listas gigantes.
  if ((body.items ?? []).length > 100) throw new HttpError(400, 'Máximo 100 platillos por cuenta.');
  for (const i of body.items ?? []) {
    if (!Number.isInteger(i.lineTotalCents) || i.lineTotalCents < 0 || i.lineTotalCents > MAX_ITEM_CENTS) throw new HttpError(400, `Revisa el precio de "${clean(i.name, 40) || 'un platillo'}": debe ser mayor a $0 y de máximo $100,000.`);
    if (i.quantity !== undefined && (!Number.isFinite(Number(i.quantity)) || Number(i.quantity) < 1 || Number(i.quantity) > 99)) throw new HttpError(400, 'La cantidad de cada platillo va de 1 a 99.');
  }
  const itemsTotal = (body.items ?? []).reduce((a, i) => a + (Number(i.lineTotalCents) || 0), 0);
  if (itemsTotal > MAX_TOTAL_CENTS) throw new HttpError(400, 'La cuenta no puede pasar de $999,999.99.');
  // Límite de creación por IP (las cuentas de anfitrión tienen uno más amplio, propio).
  const ip = clientIpHash(req);
  await enforce(host
    ? [{ key: `create:host:${host.id}`, max: 200, windowSec: DAY }]
    : [{ key: `create:ip:${ip}`, max: 15, windowSec: HOUR }, { key: `create:ip-day:${ip}`, max: 40, windowSec: DAY }],
    'Creaste demasiadas vaquitas seguidas. Espera un rato.');
  // El título viaja como concepto del cobro CoDi: nada que parezca de un banco o una autoridad.
  assertSafeText(clean(body.title), 'El título');
  assertSafeText(clean(body.organizerName, 40), 'Tu nombre');
  assertSafeText(clean(body.tableLabel, 20), 'La mesa');

  const id = shortId(10);
  const token = adminToken();

  // ── Restaurante: la cuenta de una mesa. El restaurante no es participante: cada comensal paga
  //    su parte directo a la CLABE del restaurante (y elige su propina al pagar).
  if (host?.kind === 'restaurant') {
    if (body.kind !== 'cuenta') throw new HttpError(400, 'Los restaurantes solo crean cuentas de mesa.');
    // Sin CLABE el comensal no podría pagar: se pide antes de abrir mesas.
    if (!host.bank_account_id && !host.is_owner) throw new HttpError(400, 'Guarda tu CLABE en tu cuenta de anfitrión antes de abrir mesas: ahí llega el dinero.');
    const items = (body.items ?? []).filter((i) => clean(i.name) && Number.isInteger(i.lineTotalCents) && i.lineTotalCents > 0);
    if (items.length === 0) throw new HttpError(400, 'Agrega al menos un platillo.');
    const table = clean(body.tableLabel, 20);
    if (!table) throw new HttpError(400, 'Escribe el número o nombre de la mesa.');
    await insert('vaquitas', {
      id, kind: 'cuenta', mode: 'restaurant', table_label: table, title: `Mesa ${table}`,
      organizer_name: host.name, tip_percent: 0, organizer_pays: 'before',
    });
    await insert('vaquita_secrets', { vaquita_id: id, admin_token: token, host_id: host.id });
    await insert('items', items.map((i, position) => ({
      vaquita_id: id, name: clean(i.name, 80), quantity: Math.max(1, Math.floor(i.quantity || 1)),
      line_total_cents: i.lineTotalCents, position,
    })));
    return json({ id, adminToken: token, participantId: null });
  }

  const organizerName = clean(body.organizerName, 40);
  if (!organizerName) throw new HttpError(400, 'Escribe tu nombre.');

  if (body.kind === 'cuenta') {
    const items = (body.items ?? []).filter((i) => clean(i.name) && Number.isInteger(i.lineTotalCents) && i.lineTotalCents > 0);
    if (items.length === 0) throw new HttpError(400, 'Agrega al menos un platillo.');
    const tip = Math.min(30, Math.max(0, Math.round(Number(body.tipPercent ?? 10)) || 0));

    const organizerPays = body.organizerPays === 'after' ? 'after' : 'before';
    await insert('vaquitas', { id, kind: 'cuenta', title: clean(body.title) || 'La cuenta', organizer_name: organizerName, tip_percent: tip, organizer_pays: organizerPays });
    await insert('vaquita_secrets', { vaquita_id: id, admin_token: token, host_id: host?.id ?? null });
    await insert('items', items.map((i, position) => ({
      vaquita_id: id, name: clean(i.name, 80), quantity: Math.max(1, Math.floor(i.quantity || 1)),
      line_total_cents: i.lineTotalCents, position,
    })));
    const me = newParticipantToken();
    const organizer = await insert('participants', { vaquita_id: id, name: organizerName, is_organizer: true, secret_hash: me.hash });
    return json({ id, adminToken: token, participantId: organizer[0].id, participantToken: me.token });
  }

  // Renta: los montos se fijan desde el inicio y se empieza a cobrar de inmediato.
  const rent = body.rent;
  const roommates = (rent?.roommates ?? []).map((r) => ({ ...r, name: clean(r.name, 40) })).filter((r) => r.name);
  if (!rent || !Number.isInteger(rent.totalCents) || rent.totalCents <= 0) throw new HttpError(400, 'Escribe el monto de la renta.');
  if (rent.totalCents > MAX_TOTAL_CENTS) throw new HttpError(400, 'La renta no puede pasar de $999,999.99.');
  if (roommates.length > 20) throw new HttpError(400, 'Máximo 20 roomies.');
  for (const r of roommates) {
    if (r.amountCents !== undefined && (!Number.isInteger(r.amountCents) || r.amountCents < 0 || r.amountCents > rent.totalCents)) {
      throw new HttpError(400, `Revisa el monto de ${r.name}.`);
    }
  }
  if (roommates.length === 0) throw new HttpError(400, 'Agrega al menos a un roomie.');
  for (const r of roommates) assertSafeText(r.name, 'El nombre de cada roomie');

  const people = [{ name: organizerName, is_organizer: true, amountCents: undefined as number | undefined }, ...roommates.map((r) => ({ name: r.name, is_organizer: false, amountCents: r.amountCents }))];
  // Cada mes se reconoce a cada roomie por su nombre: no puede haber dos iguales.
  const lower = people.map((p) => p.name.toLowerCase());
  if (new Set(lower).size !== lower.length) throw new HttpError(400, 'Usa un nombre distinto para cada roomie (por ejemplo "Ana P." y "Ana G.").');
  let amounts: number[];
  if (people.every((p) => p.amountCents === undefined)) {
    amounts = splitEqually(rent.totalCents, people.map((_, i) => String(i))).map((s) => s.totalCents);
  } else {
    // Montos personalizados: al organizador le queda lo que falta para completar la renta.
    const others = people.slice(1).map((p) => p.amountCents ?? 0);
    const rest = rent.totalCents - others.reduce((a, b) => a + b, 0);
    if (rest < 0) throw new HttpError(400, 'La suma de los roomies supera el total de la renta.');
    amounts = [rest, ...others];
  }

  const now = new Date().toISOString();
  await insert('vaquitas', {
    id, kind: 'renta', title: clean(body.title) || 'Renta del mes', organizer_name: organizerName,
    status: 'collecting', total_cents: rent.totalCents, closed_at: now,
  });
  await insert('vaquita_secrets', { vaquita_id: id, admin_token: token, host_id: host?.id ?? null });
  const me = newParticipantToken();
  const inserted = await insert('participants', people.map((p, i) => ({
    vaquita_id: id, name: p.name, is_organizer: p.is_organizer, amount_cents: amounts[i],
    secret_hash: p.is_organizer ? me.hash : null, // cada roomie reclama su lugar desde su celular
    status: p.is_organizer || amounts[i] === 0 ? 'paid' : 'pending',
    paid_at: p.is_organizer || amounts[i] === 0 ? now : null,
  })));
  const organizer = inserted.find((p) => p.is_organizer)!;

  let seriesId: string | null = null;
  if (rent.recurring) {
    const day = Number(rent.recurring.dayOfMonth);
    if (!Number.isInteger(day) || day < 1 || day > 28) throw new HttpError(400, 'Elige un día de cobro entre el 1 y el 28.');
    seriesId = await createRentSchedule(id, day, people.map((p, i) => ({ name: p.name, isOrganizer: p.is_organizer, amountCents: amounts[i] })));
  }
  return json({ id, adminToken: token, participantId: organizer.id, participantToken: me.token, seriesId });
});

const MAX_ITEM_CENTS = 10_000_000;   // $100,000 por platillo
const MAX_TOTAL_CENTS = 99_999_999;  // $999,999.99 (límite de un cobro CoDi)

async function insert(table: string, rows: object | object[]) {
  const { data, error } = await db().from(table).insert(rows).select();
  if (error) throw error;
  return data as Array<{ id: string; is_organizer?: boolean }>;
}
