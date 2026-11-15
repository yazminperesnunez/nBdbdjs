import type { ReceiptItem } from './types';

// Convierte el texto crudo del OCR de un ticket mexicano en platillos.
// Corre en el navegador (sin API): heurísticas para líneas tipo
//   "2 ORD TACOS PASTOR      190.00"   "AGUA HORCHATA $45.50"   "1 x REFRESCO 42,00"

const SKIP = [
  'SUBTOTAL', 'SUB TOTAL', 'TOTAL', 'IVA', 'I.V.A', 'IMPUESTO', 'PROPINA', 'SERVICIO', 'CAMBIO', 'EFECTIVO',
  'TARJETA', 'VISA', 'MASTERCARD', 'AMEX', 'PAGO', 'PAGADO', 'SALDO', 'DESCUENTO', 'DESC.', 'RFC', 'FOLIO',
  'MESA', 'MESERO', 'FECHA', 'HORA', 'TICKET', 'CUENTA', 'PERSONAS', 'COMENSALES', 'GRACIAS', 'TEL', 'CP ',
  'C.P.', 'FACTURA', 'NO. ', 'ORDEN #', 'CAJA', 'TRANSACCION', 'AUTORIZACION', 'REFERENCIA',
];

// Errores típicos del OCR dentro de números
const fixDigits = (s: string) => s.replace(/[Oo]/g, '0').replace(/[lI|]/g, '1').replace(/S/g, '5').replace(/B/g, '8');

const PRICE_AT_END = /^(.*?)[\s.:$-]*\$?\s*([0-9OolIS|B]{1,3}(?:[,.\s][0-9OolIS|B]{3})*[.,][0-9OolIS|B]{2})\s*$/;

function toCents(raw: string): number | null {
  let s = fixDigits(raw).replace(/\s/g, '');
  // "1,250.50" / "1.250,50" / "190.00" / "42,00"
  const dec = s.slice(-3, -2);
  const intPart = s.slice(0, -3).replace(/[.,]/g, '');
  const frac = s.slice(-2);
  if (dec !== '.' && dec !== ',') return null;
  s = `${intPart}.${frac}`;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 && n < 100000 ? Math.round(n * 100) : null;
}

function cleanName(raw: string): string {
  return raw
    .replace(/[_=*~·•]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s.\-:]+|[\s.\-:$]+$/g, '')
    .trim();
}

export function parseReceiptText(text: string): { items: ReceiptItem[]; totalCents: number | null } {
  const items: ReceiptItem[] = [];
  let totalCents: number | null = null;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length < 4) continue;
    const m = line.match(PRICE_AT_END);
    if (!m) continue;
    const cents = toCents(m[2]);
    if (cents === null) continue;

    const upper = m[1].toUpperCase();
    if (/^\s*TOTAL\b/.test(upper) || /\bTOTAL\s*$/.test(upper)) {
      if (!/SUB/.test(upper)) totalCents = cents;
      continue;
    }
    if (SKIP.some((k) => upper.includes(k))) continue;

    let name = m[1];
    let quantity = 1;
    // Cantidad al inicio: "2 TACOS", "2x TACOS", "2 X TACOS"
    const q = name.match(/^\s*([0-9]{1,2})\s*[xX*]?\s+(.+)$/);
    if (q) { quantity = Number(q[1]) || 1; name = q[2]; }
    // Precio unitario en medio: "TACOS 2 95.00" (cantidad + unitario antes del importe) → quitamos el unitario
    name = name.replace(/\s+\$?\d{1,4}[.,]\d{2}\s*$/, '');

    name = cleanName(name);
    const letters = (name.match(/[A-Za-zÁÉÍÓÚÑáéíóúñ]/g) ?? []).length;
    if (letters < 3) continue; // basura del OCR

    items.push({ name: titleCase(name).slice(0, 80), quantity, lineTotalCents: cents });
  }

  return { items, totalCents };
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|\s)([a-záéíóúñ])/g, (_, sp: string, c: string) => sp + c.toUpperCase());
}
