// Comprobante de un pago CoDi: lo que la persona necesita para comprobar que pagó
// (y, si hace falta, verificarlo en el CEP de Banxico con la clave de rastreo SPEI).

export interface Comprobante {
  vaquitaTitle: string;
  kind: 'cuenta' | 'renta';
  period: string | null;          // 'YYYY-MM' en rentas mensuales
  payerName: string;              // quién pagó
  receiverName: string;           // a quién le llegó (organizador)
  amountCents: number;            // lo que se cobró
  paidAt: string;                 // ISO
  trackingKey: string | null;     // clave de rastreo SPEI (para el CEP)
  numRef: string | null;          // referencia numérica del cobro
  transactionId: string;          // id de la transacción en pey
  payerAccountLast4: string | null;
  receiverAccountLast4: string | null;
  concept: string;
  isTest: boolean;                // pago simulado (modo demo): no tiene clave de rastreo real
}

export const CEP_URL = 'https://www.banxico.org.mx/cep/';

const last4 = (v: unknown) => (typeof v === 'string' && /\d{4}$/.test(v) ? v.slice(-4) : null);

/** Arma el comprobante desde las filas guardadas (pey_transactions.raw es la transacción tal cual la dio pey). */
export function buildComprobante(input: {
  tx: { pey_transaction_id: string; amount_cents: number; tracking_key: string | null; paid_at: string; raw: unknown };
  numRef: string | null;
  participantName: string;
  organizerName: string;
  vaquita: { title: string; kind: 'cuenta' | 'renta'; period?: string | null };
  receiverAccountLast4: string | null;
}): Comprobante {
  const raw = (input.tx.raw ?? {}) as { demo?: boolean; description?: string; metadata?: { clabe?: string; trackingKey?: string; description?: string } };
  const isTest = Boolean(raw.demo) || input.tx.pey_transaction_id.startsWith('demo_');
  return {
    vaquitaTitle: input.vaquita.title,
    kind: input.vaquita.kind,
    period: input.vaquita.period ?? null,
    payerName: input.participantName,
    receiverName: input.organizerName,
    amountCents: input.tx.amount_cents,
    paidAt: input.tx.paid_at,
    trackingKey: input.tx.tracking_key ?? raw.metadata?.trackingKey ?? null,
    numRef: input.numRef,
    transactionId: input.tx.pey_transaction_id,
    payerAccountLast4: last4(raw.metadata?.clabe),
    receiverAccountLast4: input.receiverAccountLast4,
    concept: `QuackPay ${input.vaquita.title}`.slice(0, 40),
    isTest,
  };
}

/** Texto para compartir por WhatsApp o guardar. */
export function comprobanteText(c: Comprobante, formatMoney: (cents: number) => string, formatDate: (iso: string) => string): string {
  const lines = [
    `🧾 Comprobante de pago CoDi · ${c.vaquitaTitle}`,
    `${c.payerName} pagó ${formatMoney(c.amountCents)} a ${c.receiverName}`,
    `Fecha: ${formatDate(c.paidAt)}`,
  ];
  if (c.trackingKey) lines.push(`Clave de rastreo: ${c.trackingKey}`);
  if (c.numRef) lines.push(`Referencia: ${c.numRef}`);
  lines.push(c.isTest ? 'Pago de prueba (sin movimiento real)' : `Verifícalo en Banxico: ${CEP_URL}`);
  return lines.join('\n');
}
