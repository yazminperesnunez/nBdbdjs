const mxn = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

export const formatCents = (cents: number) => mxn.format(cents / 100);

/** "123.45" o "123,45" → 12345. Devuelve null si no es un monto válido. */
export function parsePesosToCents(input: string): number | null {
  const clean = input.replace(/[$\s]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

export const centsToPesos = (cents: number) => Math.round(cents) / 100;

const mxnWhole = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });

/** "$8,450" si son pesos cerrados, "$8,450.50" si hay centavos. Para textos para compartir. */
export const formatCentsShort = (cents: number) => (cents % 100 === 0 ? mxnWhole.format(cents / 100) : formatCents(cents));

/** Duración legible: "6 min", "1 h 5 min". Mínimo 1 min. */
export function formatDuration(ms: number): string {
  const mins = Math.max(1, Math.round(ms / 60000));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60), m = mins % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
