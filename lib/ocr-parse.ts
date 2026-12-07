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

// Línea que solo trae cantidades/precios (el nombre quedó en la línea de arriba):
//   "      190.00"   "2 x 95.00   190.00"   "2   95.00  190.00"
const PRICE_ONLY = /^\s*(?:([0-9]{1,2})\s*[xX*]?\s+)?(?:\$?\s*[0-9OolIS|B]{1,4}[.,][0-9OolIS|B]{2}\s+)?\$?\s*([0-9OolIS|B]{1,3}(?:[,.\s][0-9OolIS|B]{3})*[.,][0-9OolIS|B]{2})\s*$/;

const letterCount = (s: string) => (s.match(/[A-Za-zÁÉÍÓÚÑáéíóúñ]/g) ?? []).length;
const isSkip = (upper: string) => SKIP.some((k) => upper.includes(k));

export function parseReceiptText(text: string): { items: ReceiptItem[]; totalCents: number | null } {
  const items: ReceiptItem[] = [];
  let totalCents: number | null = null;
  let pendingName: string | null = null; // nombre sin precio: puede completarse con la línea siguiente

  const push = (rawName: string, cents: number) => {
    let name = rawName;
    let quantity = 1;
    // Cantidad al inicio: "2 TACOS", "2x TACOS", "2 X TACOS"
    const q = name.match(/^\s*([0-9]{1,2})\s*[xX*]?\s+(.+)$/);
    if (q) { quantity = Number(q[1]) || 1; name = q[2]; }
    // Precio unitario en medio: "TACOS 2 95.00" (cantidad + unitario antes del importe) → quitamos el unitario
    const unit = name.match(/\s+([0-9]{1,2})?\s*[xX@]?\s*\$?(\d{1,4}[.,]\d{2})\s*$/);
    if (unit) {
      if (unit[1] && quantity === 1) quantity = Number(unit[1]) || 1;
      name = name.slice(0, unit.index);
    }
    name = cleanName(name);
    if (letterCount(name) < 3) return false; // basura del OCR
    items.push({ name: titleCase(name).slice(0, 80), quantity, lineTotalCents: cents });
    return true;
  };

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length < 2) continue;
    const upper = line.toUpperCase();

    // Descuentos y cancelaciones ("-20.00", "DESC -20.00"): no son platillos
    if (/-\s*\$?\s*\d+[.,]\d{2}\s*$/.test(line) && !/\d\s*-\s*\$?\d/.test(line.slice(0, 3))) { pendingName = null; continue; }

    const m = line.match(PRICE_AT_END);
    if (m && letterCount(m[1]) >= 3) {
      const cents = toCents(m[2]);
      if (cents === null) { pendingName = null; continue; }
      // "TOTAL" aunque el OCR lo lea "T0TAL" o "TOTAI"
      const u = m[1].toUpperCase().replace(/T[O0]T[A4][L1I|]/g, 'TOTAL').replace(/5UB/g, 'SUB');
      if (/^\W*TOTAL\b/.test(u) || /\bTOTAL\W*$/.test(u) || /\bTOTAL\s+A\s+PAGAR\b/.test(u)) {
        if (!/SUB/.test(u)) totalCents = cents;
        pendingName = null;
        continue;
      }
      if (isSkip(u)) { pendingName = null; continue; }
      push(m[1], cents);
      pendingName = null;
      continue;
    }

    // Precio solo, con el nombre en la línea de arriba (tickets largos y angostos)
    const po = line.match(PRICE_ONLY);
    if (po) {
      const cents = toCents(po[2]);
      // Si el nombre ya traía la cantidad ("2 ORDEN TACOS"), no la repetimos
      if (pendingName && cents !== null) push(po[1] && !/^\s*\d{1,2}\s*[xX*]?\s+/.test(pendingName) ? `${po[1]} ${pendingName}` : pendingName, cents);
      pendingName = null;
      continue;
    }

    // Línea con solo texto: posible nombre de platillo (se usa si la siguiente trae el precio)
    pendingName = letterCount(line) >= 3 && !isSkip(upper) && !/\d{5,}/.test(line) ? line : null;
  }

  return { items, totalCents };
}

/** Nombre normalizado para comparar lecturas: sin acentos, sin espacios ni signos. */
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Parecido entre dos nombres (0..1) con distancia de edición: tolera errores del OCR. */
export function similarity(a: string, b: string): number {
  const x = norm(a), y = norm(b);
  if (!x || !y) return 0;
  if (x === y || x.includes(y) || y.includes(x)) return 1;
  const dp = Array.from({ length: x.length + 1 }, (_, i) => [i, ...Array(y.length).fill(0)]);
  for (let j = 1; j <= y.length; j++) dp[0][j] = j;
  for (let i = 1; i <= x.length; i++) for (let j = 1; j <= y.length; j++) {
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
  }
  return 1 - dp[x.length][y.length] / Math.max(x.length, y.length);
}

const same = (a: ReceiptItem, b: ReceiptItem) => a.lineTotalCents === b.lineTotalCents && similarity(a.name, b.name) >= 0.6;

/**
 * Une las lecturas de varias fotos del mismo ticket (ticket largo en partes).
 * Si una foto repite el final de la anterior (se encimaron), se quitan esos platillos repetidos.
 * El total se toma de la última foto que lo traiga.
 */
export function mergeReceipts(parts: Array<{ items: ReceiptItem[]; totalCents: number | null }>): {
  items: ReceiptItem[]; totalCents: number | null; duplicatesRemoved: number;
} {
  const items: ReceiptItem[] = [];
  let totalCents: number | null = null;
  let duplicatesRemoved = 0;
  for (const part of parts) {
    let overlap = 0;
    const max = Math.min(items.length, part.items.length, 10);
    for (let k = max; k > 0; k--) {
      let ok = true;
      for (let i = 0; i < k; i++) if (!same(items[items.length - k + i], part.items[i])) { ok = false; break; }
      if (ok) { overlap = k; break; }
    }
    duplicatesRemoved += overlap;
    items.push(...part.items.slice(overlap));
    if (part.totalCents !== null) totalCents = part.totalCents;
  }
  return { items, totalCents, duplicatesRemoved };
}

/** Qué tan confiable es una lectura: cuadra con el total impreso = muy confiable. */
export function readingScore(r: { items: ReceiptItem[]; totalCents: number | null }): number {
  const sum = r.items.reduce((a, i) => a + i.lineTotalCents, 0);
  let score = r.items.length;
  if (r.totalCents !== null && sum > 0) {
    const diff = Math.abs(r.totalCents - sum) / r.totalCents;
    if (diff < 0.001) score += 100; else if (diff < 0.05) score += 20; else score -= 10 * Math.min(5, diff * 10);
  }
  return score;
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|\s)([a-záéíóúñ])/g, (_, sp: string, c: string) => sp + c.toUpperCase());
}
