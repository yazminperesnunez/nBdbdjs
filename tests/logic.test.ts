// Pruebas de la lógica pura. Correr con: npm test  (node --test, Node 22.6+ con type stripping)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { allocate, splitBill, splitEqually, computeLockShare, lockSnapshot, closeShares, isBillCovered, type SplitClaim } from '../lib/split.ts';
import { isValidClabe, clabeCheckDigit } from '../lib/clabe.ts';
import { parsePesosToCents, formatCentsShort, formatDuration } from '../lib/money.ts';
import { InvalidWebhookError, verifyPeyWebhook } from '../lib/pey/webhook.ts';
import { parseReceiptJson } from '../lib/receipt-parse.ts';
import { parseReceiptText } from '../lib/ocr-parse.ts';
import { isPhoneNotCodi } from '../lib/pey-errors.ts';
import { newlyPaid } from '../lib/notify.ts';
import { buildComprobante, comprobanteText } from '../lib/comprobante.ts';
import { isDue, mxDate, monthLabel, nextChargeLabel, nextPeriod, periodOf } from '../lib/rent-dates.ts';
import { hashPin, verifyPin, isValidPin, isValidPhone, readCookie, sessionCookie, hashToken, newSessionToken, HOST_COOKIE, hashPassword, verifyPassword, passwordProblem, isValidUsername, DISABLED_PIN } from '../lib/host-auth.ts';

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

// ───────────────── Opción A: congelar mi parte ─────────────────

const sumTotals = (shares: Array<{ totalCents: number }>) => shares.reduce((a, s) => a + s.totalCents, 0);

test('congelar con platillo compartido: A congela 1 de 2 tacos y luego C se suma, sin cobrar de más', () => {
  const items = [{ id: 'tacos', lineTotalCents: 20001 }];
  const claims: SplitClaim[] = [
    { participantId: 'a', itemId: 'tacos', weight: 1 },
    { participantId: 'b', itemId: 'tacos', weight: 1 },
  ];
  const a = computeLockShare({ items, claims, participantId: 'a', tipPercent: 10, lockedParticipantIds: [] });
  assert.deepEqual(a.portions, [{ itemId: 'tacos', cents: 10001 }]);
  assert.equal(a.tipCents, 1000);
  assert.equal(a.totalCents, 11001);

  // A queda congelado; C se suma al mismo platillo después
  claims[0].lockedCents = 10001;
  claims.push({ participantId: 'c', itemId: 'tacos', weight: 1 });
  const close = closeShares({
    items, claims, tipPercent: 10, mode: 'items', unclaimedPolicy: 'split_equally',
    participants: [
      { id: 'org', isOrganizer: true, lockedAmountCents: null },
      { id: 'a', isOrganizer: false, lockedAmountCents: 11001 },
      { id: 'b', isOrganizer: false, lockedAmountCents: null },
      { id: 'c', isOrganizer: false, lockedAmountCents: null },
    ],
  });
  const by = Object.fromEntries(close.shares.map((s) => [s.participantId, s]));
  // Porciones del platillo: A 10001 + B 5000 + C 5000 = 20001 (= total de la línea)
  assert.equal(by.a.subtotalCents + by.b.subtotalCents + by.c.subtotalCents, 20001);
  assert.equal(by.a.totalCents, 11001); // A conserva su monto
  assert.equal(by.a.locked, true);
  assert.equal(sumTotals(close.shares), close.totalCents);
  assert.equal(close.totalCents, 20001 + 2000);
});

test('congelar: un segundo congelado toma su parte de lo restante con pesos', () => {
  const items = [{ id: 't', lineTotalCents: 9000 }];
  const claims: SplitClaim[] = [
    { participantId: 'a', itemId: 't', weight: 1, lockedCents: 3000 }, // ya congeló 1 de 3
    { participantId: 'b', itemId: 't', weight: 2 },
  ];
  const b = computeLockShare({ items, claims, participantId: 'b', tipPercent: 0, lockedParticipantIds: ['a'] });
  assert.deepEqual(b.portions, [{ itemId: 't', cents: 6000 }]);
});

test('huella del congelado: cambia si alguien más marca o congela el mismo platillo', () => {
  const claims: SplitClaim[] = [
    { participantId: 'b', itemId: 'i2', weight: 2 },
    { participantId: 'a', itemId: 'i1', weight: 1 },
    { participantId: 'a', itemId: 'i2', weight: 1 },
  ];
  const base = { claims, participantId: 'a', lockedParticipantIds: [] as string[] };
  assert.equal(lockSnapshot(base), 'i1|0|a:1.00;i2|0|a:1.00,b:2.00');
  assert.notEqual(lockSnapshot({ ...base, claims: [...claims, { participantId: 'c', itemId: 'i2', weight: 1 }] }), lockSnapshot(base));
  assert.equal(lockSnapshot({ ...base, claims: [claims[1], claims[2], { ...claims[0], lockedCents: 500 }], lockedParticipantIds: ['b'] }), 'i1|0|a:1.00;i2|500|a:1.00');
});

const mixed = () => {
  // Org pidió papas; A y B comparten pizza; A congeló su mitad; C no marcó nada; nadie marcó el postre.
  const items = [
    { id: 'pizza', lineTotalCents: 30001 },
    { id: 'papas', lineTotalCents: 8900 },
    { id: 'postre', lineTotalCents: 7703 },
  ];
  const claims: SplitClaim[] = [
    { participantId: 'a', itemId: 'pizza', weight: 1 },
    { participantId: 'b', itemId: 'pizza', weight: 1 },
    { participantId: 'org', itemId: 'papas', weight: 1 },
  ];
  const lockA = computeLockShare({ items, claims, participantId: 'a', tipPercent: 15, lockedParticipantIds: [] });
  claims[0].lockedCents = lockA.portions[0].cents;
  const participants = [
    { id: 'org', isOrganizer: true, lockedAmountCents: null },
    { id: 'a', isOrganizer: false, lockedAmountCents: lockA.totalCents },
    { id: 'b', isOrganizer: false, lockedAmountCents: null },
    { id: 'c', isOrganizer: false, lockedAmountCents: null },
  ];
  return { items, claims, participants, lockA };
};

test('cerrar con congelados y sin congelar: suma = cuenta + propina al centavo (repartir y organizador)', () => {
  for (const unclaimedPolicy of ['split_equally', 'organizer'] as const) {
    const { items, claims, participants, lockA } = mixed();
    const r = closeShares({ items, claims, participants, tipPercent: 15, mode: 'items', unclaimedPolicy });
    const bill = 30001 + 8900 + 7703;
    assert.equal(r.totalCents, bill + Math.round(bill * 0.15));
    assert.equal(sumTotals(r.shares), r.totalCents, unclaimedPolicy);
    assert.equal(r.unclaimedCents, 7703);
    const by = Object.fromEntries(r.shares.map((s) => [s.participantId, s]));
    assert.equal(by.a.totalCents, lockA.totalCents); // el congelado no recibe nada más
    if (unclaimedPolicy === 'organizer') assert.equal(by.c.totalCents, 0);
    else assert.ok(by.c.subtotalCents > 0); // el postre se reparte solo entre los que no congelaron
  }
});

test('propina: la de los congelados + la del resto = propina total', () => {
  const { items, claims, participants, lockA } = mixed();
  const r = closeShares({ items, claims, participants, tipPercent: 15, mode: 'items', unclaimedPolicy: 'split_equally' });
  const bill = 30001 + 8900 + 7703;
  const tipTotal = Math.round(bill * 0.15);
  const lockedTip = r.shares.filter((s) => s.locked).reduce((a, s) => a + s.tipCents, 0);
  const restTip = r.shares.filter((s) => !s.locked).reduce((a, s) => a + s.tipCents, 0);
  assert.equal(lockedTip, lockA.tipCents);
  assert.equal(lockedTip + restTip, tipTotal);
});

test('cerrar parejo con un congelado: el resto se reparte parejo entre los demás', () => {
  const { items, claims, participants, lockA } = mixed();
  const r = closeShares({ items, claims, participants, tipPercent: 15, mode: 'equal', unclaimedPolicy: 'split_equally' });
  assert.equal(sumTotals(r.shares), r.totalCents);
  const unlocked = r.shares.filter((s) => !s.locked).map((s) => s.totalCents);
  assert.ok(Math.max(...unlocked) - Math.min(...unlocked) <= 1);
  assert.equal(r.shares.find((s) => s.locked)!.totalCents, lockA.totalCents);
});

test('platillos sin dueño "Asignar a…": todo va a esa persona y la invariante se cumple', () => {
  const { items, claims, participants } = mixed();
  const r = closeShares({ items, claims, participants, tipPercent: 15, mode: 'items', unclaimedPolicy: 'assign', assignTo: 'c' });
  const by = Object.fromEntries(r.shares.map((s) => [s.participantId, s]));
  assert.equal(by.c.subtotalCents, 7703); // C no marcó nada: solo el postre asignado
  assert.equal(sumTotals(r.shares), r.totalCents);
  // No se puede asignar a alguien que ya congeló
  assert.throws(() => closeShares({ items, claims, participants, tipPercent: 15, mode: 'items', unclaimedPolicy: 'assign', assignTo: 'a' }));
  assert.throws(() => closeShares({ items, claims, participants, tipPercent: 15, mode: 'items', unclaimedPolicy: 'assign' }));
});

test('invariante con las 3 políticas y muchos montos raros', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const rnd = (n: number) => { seed = (seed * 9301 + 49297) % 233280; return Math.floor((seed / 233280) * n); };
    const ids = ['org', 'p1', 'p2', 'p3', 'p4'];
    const items = Array.from({ length: 2 + rnd(5) }, (_, k) => ({ id: `i${k}`, lineTotalCents: 1 + rnd(50000) }));
    const claims: SplitClaim[] = [];
    for (const it of items) for (const id of ids) if (rnd(3) === 0) claims.push({ participantId: id, itemId: it.id, weight: 1 + rnd(3) });
    const tip = [0, 10, 15, 12.5][rnd(4)];
    const lockedIds: string[] = [];
    const amounts: Record<string, number> = {};
    for (const id of ['p1', 'p2']) {
      if (rnd(2) === 0) continue;
      const share = computeLockShare({ items, claims, participantId: id, tipPercent: tip, lockedParticipantIds: lockedIds });
      if (share.portions.length === 0) continue;
      for (const p of share.portions) claims.find((c) => c.participantId === id && c.itemId === p.itemId)!.lockedCents = p.cents;
      lockedIds.push(id); amounts[id] = share.totalCents;
    }
    const participants = ids.map((id) => ({ id, isOrganizer: id === 'org', lockedAmountCents: amounts[id] ?? null }));
    for (const unclaimedPolicy of ['split_equally', 'organizer', 'assign'] as const) {
      for (const mode of ['items', 'equal'] as const) {
        const r = closeShares({ items, claims, participants, tipPercent: tip, mode, unclaimedPolicy, assignTo: 'p3' });
        assert.equal(sumTotals(r.shares), r.totalCents, `seed ${seed} ${unclaimedPolicy} ${mode}`);
        for (const id of lockedIds) assert.equal(r.shares.find((s) => s.participantId === id)!.totalCents, amounts[id]);
      }
    }
  }
});

test('avisos en vivo: solo cambios a pagado, nunca en la primera carga ni del organizador', () => {
  const p = (id: string, status: string, is_organizer = false) => ({ id, name: id.toUpperCase(), status, amount_cents: 4100, is_organizer });
  assert.deepEqual(newlyPaid(null, [p('ana', 'paid')]), []);
  const prev = [p('ana', 'charging'), p('beto', 'paid'), p('org', 'pending', true)];
  const next = [p('ana', 'paid'), p('beto', 'paid'), p('org', 'paid', true), p('caro', 'paid')];
  assert.deepEqual(newlyPaid(prev, next), [{ id: 'ana', name: 'ANA', amountCents: 4100 }]);
});

test('resumen final: montos cortos y duración legible', () => {
  assert.equal(formatCentsShort(845000), '$8,450');
  assert.equal(formatCentsShort(845050), '$8,450.50');
  assert.equal(formatDuration(6 * 60_000 + 10_000), '6 min');
  assert.equal(formatDuration(5_000), '1 min');
  assert.equal(formatDuration(65 * 60_000), '1 h 5 min');
});

test('comprobante: toma la clave de rastreo y la cuenta de origen de la transacción de pey', () => {
  const c = buildComprobante({
    tx: { pey_transaction_id: '01HX', amount_cents: 41250, tracking_key: null, paid_at: '2026-12-03T02:00:00Z',
      raw: { metadata: { trackingKey: 'MBAN01002612030012345678', clabe: '012180001234567891' } } },
    numRef: '1234567', participantName: 'Ana', organizerName: 'Yaz',
    bill: { title: 'Renta de diciembre', kind: 'renta', period: '2026-12' }, receiverAccountLast4: '9719',
  });
  assert.equal(c.trackingKey, 'MBAN01002612030012345678');
  assert.equal(c.payerAccountLast4, '7891');
  assert.equal(c.isTest, false);
  const text = comprobanteText(c, (x) => `$${x / 100}`, () => '2 dic');
  assert.match(text, /Clave de rastreo: MBAN01002612030012345678/);
  assert.match(text, /banxico\.org\.mx\/cep/);
  const demo = buildComprobante({ tx: { pey_transaction_id: 'demo_x', amount_cents: 1, tracking_key: null, paid_at: '2026-12-03T02:00:00Z', raw: { demo: true } },
    numRef: null, participantName: 'A', organizerName: 'B', bill: { title: 'T', kind: 'cuenta' }, receiverAccountLast4: null });
  assert.equal(demo.isTest, true);
  assert.equal(demo.trackingKey, null);
});

test('renta mensual: fechas en hora de CDMX, cambio de año y cuándo toca cobrar', () => {
  // 1 de enero 03:00 UTC = 31 de diciembre 21:00 en CDMX
  const nye = new Date('2027-01-01T03:00:00Z');
  assert.deepEqual(mxDate(nye), { year: 2026, month: 12, day: 31 });
  assert.equal(periodOf(nye), '2026-12');
  assert.equal(nextPeriod('2026-12'), '2027-01');
  assert.equal(monthLabel('2027-01'), 'enero 2027');

  const jan5 = new Date('2027-01-05T18:00:00Z');
  assert.equal(isDue(1, '2026-12', jan5), true);   // ya pasó el día 1 y enero no se ha cobrado
  assert.equal(isDue(1, '2027-01', jan5), false);  // enero ya se cobró
  assert.equal(isDue(10, '2026-12', jan5), false); // todavía no llega el día 10
  assert.equal(isDue(1, null, jan5), true);

  assert.equal(nextChargeLabel(1, '2027-01', jan5), 'el 1 de febrero');
  assert.equal(nextChargeLabel(10, '2026-12', jan5), 'el 10 de enero');
});

test('anfitrión: PIN con hash, PINs fáciles rechazados y cookie de sesión', () => {
  const stored = hashPin('482915');
  assert.match(stored, /^scrypt\$/);
  assert.equal(stored.includes('482915'), false);
  assert.equal(verifyPin('482915', stored), true);
  assert.equal(verifyPin('482916', stored), false);
  assert.equal(verifyPin('482915', 'basura'), false);
  assert.notEqual(hashPin('482915'), stored); // sal distinta cada vez

  for (const bad of ['123456', '111111', '12345', 'abcdef', '0000000']) assert.equal(isValidPin(bad), false, bad);
  assert.equal(isValidPin('739204'), true);
  assert.equal(isValidPhone('8112345678'), true);
  assert.equal(isValidPhone('81123'), false);

  const token = newSessionToken();
  const cookie = sessionCookie(token, true);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.equal(readCookie(`otra=1; ${HOST_COOKIE}=${encodeURIComponent(token)}; x=2`), token);
  assert.equal(readCookie('otra=1'), null);
  assert.notEqual(hashToken(token), token);
});

// ───────────────── Restaurante ─────────────────

test('restaurante: cada comensal elige su propina y el último completa la cuenta exacta', () => {
  const items = [{ id: 'pizza', lineTotalCents: 30001 }, { id: 'agua', lineTotalCents: 4500 }];
  const claims: SplitClaim[] = [
    { participantId: 'ana', itemId: 'pizza', weight: 1 },
    { participantId: 'beto', itemId: 'pizza', weight: 1 },
    { participantId: 'beto', itemId: 'agua', weight: 1 },
  ];
  // Ana congela con 15% de propina
  const ana = computeLockShare({ items, claims, participantId: 'ana', tipPercent: 15, lockedParticipantIds: [] });
  claims[0].lockedCents = ana.portions[0].cents;
  // Beto congela sin propina
  const beto = computeLockShare({ items, claims, participantId: 'beto', tipPercent: 0, lockedParticipantIds: ['ana'] });
  for (const p of beto.portions) claims.find((c) => c.participantId === 'beto' && c.itemId === p.itemId)!.lockedCents = p.cents;
  assert.equal(ana.subtotalCents + beto.subtotalCents, 34501);
  assert.equal(isBillCovered(items, claims), true);
  assert.equal(beto.tipCents, 0);
  assert.equal(ana.tipCents, Math.round(ana.subtotalCents * 0.15));
});

test('restaurante: cierre sin organizador, propina personal y lo que faltó se reparte entre los que no pagaron', () => {
  const items = [{ id: 'tacos', lineTotalCents: 20000 }, { id: 'postre', lineTotalCents: 9001 }];
  const claims: SplitClaim[] = [
    { participantId: 'ana', itemId: 'tacos', weight: 1, lockedCents: 10000 },
    { participantId: 'beto', itemId: 'tacos', weight: 1 },
  ];
  const participants = [
    { id: 'ana', isOrganizer: false, lockedAmountCents: 11000 }, // pagó con 10%
    { id: 'beto', isOrganizer: false, lockedAmountCents: null },
    { id: 'caro', isOrganizer: false, lockedAmountCents: null },
  ];
  const r = closeShares({ items, claims, participants, tipPercent: 0, mode: 'items', unclaimedPolicy: 'split_equally', tipMode: 'personal' });
  const by = Object.fromEntries(r.shares.map((x) => [x.participantId, x]));
  assert.equal(by.ana.totalCents, 11000);
  assert.equal(by.beto.subtotalCents + by.caro.subtotalCents, 10000 + 9001);
  assert.equal(r.uncoveredCents, 0);
  assert.equal(sumTotals(r.shares), r.totalCents);
  assert.equal(r.totalCents, 29001 + 1000); // cuenta + propina de Ana

  // Si todos ya pagaron y sobra algo sin dueño, se avisa (no se le carga a nadie)
  const allPaid = closeShares({ items, claims: [{ ...claims[0] }, { participantId: 'beto', itemId: 'tacos', weight: 1, lockedCents: 10000 }],
    participants: [{ id: 'ana', isOrganizer: false, lockedAmountCents: 11000 }, { id: 'beto', isOrganizer: false, lockedAmountCents: 10000 }],
    tipPercent: 0, mode: 'items', unclaimedPolicy: 'split_equally', tipMode: 'personal' });
  assert.equal(allPaid.uncoveredCents, 9001);
});

// ───────────── Seguridad ─────────────
import { findBannedWord } from '../lib/abuse-words.ts';

test('títulos que suplantan a un banco o autoridad se rechazan (con acentos y trucos)', () => {
  assert.equal(findBannedWord('SAT multa pendiente'), 'sat');
  assert.equal(findBannedWord('Bloqueo de cuenta BBVA'), 'bbva');
  assert.equal(findBannedWord('Tesorería CDMX'), 'tesoreria');
  assert.equal(findBannedWord('S4T aviso'), 'sat');
  assert.equal(findBannedWord('B4NCO'), 'banco');
  assert.equal(findBannedWord('Pago a Hacienda'), 'hacienda');
});

test('títulos normales pasan (sin falsos positivos por palabras parecidas)', () => {
  for (const t of ['Tacos del sábado', 'Renta depa Satélite', 'Cumple de Ana', 'Pizza y chelas', 'Mesa 4', 'Banquete de bodas', 'Yazmin']) {
    assert.equal(findBannedWord(t), null, t);
  }
});

// ───────────── QuackPay ─────────────
import { tableProgress, progressLabel, tableTips, isPunctual } from '../lib/quack.ts';

test('barra de la mesa: restaurante compara contra el consumo, sin contar propinas', () => {
  const participants = [
    { id: 'a', is_organizer: false, status: 'paid', amount_cents: 11500, locked_at: 'x' },
    { id: 'b', is_organizer: false, status: 'pending', amount_cents: null },
  ];
  const claims = [{ participant_id: 'a', locked_cents: 10000 }];
  const r = tableProgress({ mode: 'restaurant', status: 'selecting', totalCents: 0, billCents: 40000, tipPercent: 0, participants, claims });
  assert.equal(r.pct, 25); assert.equal(r.pendingPeople, 1);
  assert.equal(progressLabel(r.pct, r.pendingPeople), '25% de la cuenta cubierto — falta 1 persona');
  assert.equal(progressLabel(100, 0), '¡Cuenta cubierta! Nadie se hizo pato 🦆');
});

test('propinas de la mesa: solo porcentajes, el más común', () => {
  const participants = [
    { id: 'a', is_organizer: false, status: 'paid', amount_cents: 11500, locked_at: 'x' },
    { id: 'b', is_organizer: false, status: 'paid', amount_cents: 23000, locked_at: 'x' },
    { id: 'c', is_organizer: false, status: 'pending', amount_cents: 11000, locked_at: 'x' },
  ];
  const claims = [{ participant_id: 'a', locked_cents: 10000 }, { participant_id: 'b', locked_cents: 20000 }, { participant_id: 'c', locked_cents: 10000 }];
  const t = tableTips(participants, claims);
  assert.equal(t.top, 15); assert.equal(t.counts[15], 2); assert.equal(t.people, 3);
});

test('Pato Puntual: paga en 10 minutos o menos desde el cobro', () => {
  const base = { id: 'a', is_organizer: false, status: 'paid', amount_cents: 100 };
  assert.equal(isPunctual({ ...base, paid_at: '2026-12-07T20:09:00Z' }, '2026-12-07T20:00:00Z'), true);
  assert.equal(isPunctual({ ...base, paid_at: '2026-12-07T20:30:00Z' }, '2026-12-07T20:00:00Z'), false);
  assert.equal(isPunctual({ ...base, locked_at: '2026-12-07T20:25:00Z', paid_at: '2026-12-07T20:30:00Z' }, null), true);
});

// ───────────── Tickets largos y varias fotos ─────────────
import { mergeReceipts, readingScore, similarity } from '../lib/ocr-parse.ts';

test('ticket angosto: el nombre en una línea y el precio en la siguiente', () => {
  const r = parseReceiptText(`ORDEN TACOS AL PASTOR
   2  x  95.00      190.00
AGUA DE HORCHATA
                   45.00
DESCUENTO CUMPLE  -20.00
TOTAL A PAGAR     215.00`);
  assert.deepEqual(r.items, [
    { name: 'Orden Tacos Al Pastor', quantity: 2, lineTotalCents: 19000 },
    { name: 'Agua De Horchata', quantity: 1, lineTotalCents: 4500 },
  ]);
  assert.equal(r.totalCents, 21500);
});

test('varias fotos: se quitan los platillos repetidos donde se enciman', () => {
  const a = { items: [
    { name: 'Tacos Pastor', quantity: 2, lineTotalCents: 19000 },
    { name: 'Gringa Arrachera', quantity: 1, lineTotalCents: 14500 },
    { name: 'Papas Francesa', quantity: 1, lineTotalCents: 8900 },
  ], totalCents: null };
  const b = { items: [
    { name: 'Gringa Arracera', quantity: 1, lineTotalCents: 14500 },   // misma línea con error de OCR
    { name: 'Papas Francesa', quantity: 1, lineTotalCents: 8900 },
    { name: 'Refresco', quantity: 1, lineTotalCents: 4200 },
  ], totalCents: 46600 };
  const m = mergeReceipts([a, b]);
  assert.equal(m.items.length, 4);
  assert.equal(m.duplicatesRemoved, 2);
  assert.equal(m.totalCents, 46600);
  assert.ok(similarity('Gringa Arrachera', 'Gringa Arracera') > 0.8);
  assert.ok(readingScore(m) > 100); // cuadra con el total impreso
});

test('cantidad en el nombre y en el renglón del precio no se duplica; "T0TAL" cuenta como total', () => {
  const r = parseReceiptText(`2 ORDEN TACOS PASTOR
   2 x 95.00     190.00
SUBT0TAL  190.00
T0TAL     190.00`);
  assert.deepEqual(r.items, [{ name: 'Orden Tacos Pastor', quantity: 2, lineTotalCents: 19000 }]);
  assert.equal(r.totalCents, 19000);
});

test('restaurantes: contraseña fuerte con scrypt y usuario válido', () => {
  const h = hashPassword('Cocina2026Mesa');
  assert.match(h, /^scrypt2\$32768\$/);
  assert.notEqual(hashPassword('Cocina2026Mesa'), h); // sal distinta cada vez
  assert.equal(verifyPassword('Cocina2026Mesa', h), true);
  assert.equal(verifyPassword('cocina2026mesa', h), false);
  assert.equal(verifyPassword('Cocina2026Mesa', null), false); // usuario inexistente: compara contra el hash ficticio
  assert.equal(verifyPin('123457', DISABLED_PIN), false);     // el PIN deshabilitado nunca coincide
  assert.ok(passwordProblem('corta1'));
  assert.ok(passwordProblem('soloLetrasLargas'));
  assert.ok(passwordProblem('password12345'));
  assert.ok(passwordProblem('nousars2026x', 'nousars'));
  assert.ok(passwordProblem('Tacos El Guero 99', 'x', 'Tacos El Güero'.normalize('NFD').replace(/[̀-ͯ]/g, '')));
  assert.equal(passwordProblem('Cocina2026Mesa', 'nousars.group', 'NOUSARS GROUP'), null);
  assert.equal(isValidUsername('nousars.group'), true);
  assert.equal(isValidUsername('ab'), false);
  assert.equal(isValidUsername('con espacio'), false);
  assert.equal(isValidUsername('.empieza'), false);
});
