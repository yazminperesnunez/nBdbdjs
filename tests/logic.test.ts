// Pruebas de la lógica pura. Correr con: npm test  (node --test, Node 22.6+ con type stripping)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { allocate, splitBill, splitEqually } from '../lib/split.ts';
import { isValidClabe, clabeCheckDigit } from '../lib/clabe.ts';
import { parsePesosToCents } from '../lib/money.ts';
import { InvalidWebhookError, verifyPeyWebhook } from '../lib/pey/webhook.ts';
import { parseReceiptJson } from '../lib/receipt-parse.ts';
import { parseReceiptText } from '../lib/ocr-parse.ts';
import { isPhoneNotCodi } from '../lib/pey-errors.ts';

test('pey: teléfono sin CoDi se detecta por tipo + mensaje', () => {
  assert.equal(isPhoneNotCodi({ type: 'CREATE_CODI_PN_ERROR', message: 'El teléfono no está registrado en Banxico.' }), true);
  assert.equal(isPhoneNotCodi({ type: 'CREATE_CODI_PN_ERROR', message: 'Servicio no disponible' }), false);
  assert.equal(isPhoneNotCodi({ type: 'INVALID_PARAMETER', message: 'no está registrado' }), false);
});

test('OCR local: ticket típico con basura, IVA, total y errores de OCR', () => {
  const text = `TAQUERIA EL GUERO
RFC GUE850101AB1
MESA 4   MESERO: JUAN
FECHA 14/11/2026 20:15
2 ORD TACOS PASTOR      190.00
1 GRINGA ARRACHERA      $145.0O
PAPAS FRANCESA  89,00
2 x AGUA HORCHATA 45.00 90.00
.. ~~ 12.00
SUBTOTAL               514.00
IVA 16%                 82.24
TOTAL                 $514.00
EFECTIVO               600.00
CAMBIO                  86.00
GRACIAS POR SU VISITA`;
  const r = parseReceiptText(text);
  assert.deepEqual(r.items, [
    { name: 'Ord Tacos Pastor', quantity: 2, lineTotalCents: 19000 },
    { name: 'Gringa Arrachera', quantity: 1, lineTotalCents: 14500 },
    { name: 'Papas Francesa', quantity: 1, lineTotalCents: 8900 },
    { name: 'Agua Horchata', quantity: 2, lineTotalCents: 9000 },
  ]);
  assert.equal(r.totalCents, 51400);
});

test('lectura del ticket: JSON envuelto, precios como texto y líneas basura', () => {
  const r = parseReceiptJson('Aquí está:\n```json\n{"items":[{"name":"Orden tacos al pastor","quantity":2,"line_total":"$190.00"},{"name":"","line_total":10},{"name":"Agua","quantity":"x","line_total":45.5},{"name":"Cortesía","line_total":0}],"total":"235.50"}\n```');
  assert.deepEqual(r.items, [
    { name: 'Orden tacos al pastor', quantity: 2, lineTotalCents: 19000 },
    { name: 'Agua', quantity: 1, lineTotalCents: 4550 },
  ]);
  assert.equal(r.totalCents, 23550);
  assert.throws(() => parseReceiptJson('no pude leerlo'));
});

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

test('allocate nunca pierde centavos', () => {
  for (const [amount, weights] of [[100, [1, 1, 1]], [1, [1, 1]], [99999, [3, 7, 1, 2]], [0, [1, 2]]] as const) {
    const parts = allocate(amount, [...weights]);
    assert.equal(sum(parts), amount);
  }
  assert.deepEqual(allocate(100, [1, 1, 1]), [34, 33, 33]);
});

test('cada quien paga lo suyo, lo compartido se divide y la propina es proporcional', () => {
  const r = splitBill({
    items: [
      { id: 'tacos', lineTotalCents: 12000 },  // Ana
      { id: 'agua', lineTotalCents: 3000 },    // Luis
      { id: 'papas', lineTotalCents: 9000 },   // compartidas por los 3
    ],
    claims: [
      { participantId: 'ana', itemId: 'tacos', weight: 1 },
      { participantId: 'luis', itemId: 'agua', weight: 1 },
      { participantId: 'ana', itemId: 'papas', weight: 1 },
      { participantId: 'luis', itemId: 'papas', weight: 1 },
      { participantId: 'meli', itemId: 'papas', weight: 1 },
    ],
    participantIds: ['ana', 'luis', 'meli'],
    tipPercent: 10,
  });
  const by = Object.fromEntries(r.shares.map((s) => [s.participantId, s]));
  assert.equal(by.ana.subtotalCents, 15000);
  assert.equal(by.luis.subtotalCents, 6000);
  assert.equal(by.meli.subtotalCents, 3000);
  assert.equal(r.tipCents, 2400);
  assert.equal(by.ana.tipCents, 1500);
  assert.equal(sum(r.shares.map((s) => s.totalCents)), r.totalCents);
  assert.equal(r.totalCents, 26400);
});

test('lo que nadie marcó se reparte parejo o lo absorbe el organizador', () => {
  const base = {
    items: [{ id: 'a', lineTotalCents: 1000 }, { id: 'sin-dueño', lineTotalCents: 301 }],
    claims: [{ participantId: 'p1', itemId: 'a', weight: 1 }],
    participantIds: ['p1', 'p2'],
    tipPercent: 0,
  };
  const eq = splitBill(base);
  assert.equal(eq.unclaimedCents, 301);
  assert.deepEqual(eq.shares.map((s) => s.totalCents), [1151, 150]);
  const org = splitBill({ ...base, unclaimedPolicy: 'organizer', organizerId: 'p2' });
  assert.deepEqual(org.shares.map((s) => s.totalCents), [1000, 301]);
});

test('pesos: 2 de 3 tacos', () => {
  const r = splitBill({
    items: [{ id: 't', lineTotalCents: 9000 }],
    claims: [{ participantId: 'a', itemId: 't', weight: 2 }, { participantId: 'b', itemId: 't', weight: 1 }],
    participantIds: ['a', 'b'], tipPercent: 0,
  });
  assert.deepEqual(r.shares.map((s) => s.totalCents), [6000, 3000]);
});

test('renta pareja', () => {
  assert.deepEqual(splitEqually(1000001, ['a', 'b', 'c']).map((s) => s.totalCents), [333334, 333334, 333333]);
});

test('CLABE con dígito verificador', () => {
  assert.equal(isValidClabe('032180000118359719'), true);
  assert.equal(isValidClabe('032180000118359718'), false);
  assert.equal(isValidClabe('12345'), false);
  assert.equal(clabeCheckDigit('03218000011835971'), 9);
});

test('montos capturados a centavos', () => {
  assert.equal(parsePesosToCents('$1,250.5'.replace(',', '')), 125050);
  assert.equal(parsePesosToCents('99,90'), 9990);
  assert.equal(parsePesosToCents('abc'), null);
});

test('webhook Standard Webhooks: firma válida, cuerpo alterado y timestamp viejo', () => {
  const secret = 'whsec_' + Buffer.from('super-secreto-de-prueba').toString('base64');
  const body = JSON.stringify({ type: 'codi.pn.payment_received', transactionId: '01HXYZ' });
  const sign = (payload: string, ts = Math.floor(Date.now() / 1000), id = 'msg_1') => {
    const key = Buffer.from(secret.slice(6), 'base64');
    const sig = createHmac('sha256', key).update(`${id}.${ts}.${payload}`).digest('base64');
    return { id, timestamp: String(ts), signature: `v1,${sig}` };
  };
  assert.equal(verifyPeyWebhook(body, sign(body), secret).type, 'codi.pn.payment_received');
  assert.throws(() => verifyPeyWebhook(body + ' ', sign(body), secret), InvalidWebhookError);
  assert.throws(() => verifyPeyWebhook(body, sign(body, Math.floor(Date.now() / 1000) - 3600), secret), InvalidWebhookError);
});
