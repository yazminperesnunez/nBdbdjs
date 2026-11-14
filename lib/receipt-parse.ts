import type { ReceiptItem } from './types';

/**
 * Convierte la respuesta del modelo (JSON, a veces envuelto en ```json) en platillos limpios.
 * Acepta precios en pesos (number o string "$1,250.00") y descarta líneas inválidas.
 */
export function parseReceiptJson(text: string): { items: ReceiptItem[]; totalCents: number | null } {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('La respuesta no trae JSON');
  const data = JSON.parse(match[0]) as {
    items?: Array<{ name?: unknown; quantity?: unknown; line_total?: unknown }>;
    total?: unknown;
  };

  const toCents = (v: unknown): number | null => {
    const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[$,\s]/g, '')) : NaN;
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
  };

  const items: ReceiptItem[] = [];
  for (const raw of data.items ?? []) {
    const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 80) : '';
    const cents = toCents(raw.line_total);
    const qty = Number(raw.quantity);
    if (!name || cents === null || cents === 0) continue;
    items.push({ name, quantity: Number.isInteger(qty) && qty > 0 ? qty : 1, lineTotalCents: cents });
  }
  return { items, totalCents: toCents(data.total) };
}
