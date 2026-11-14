const mxn = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

export const formatCents = (cents: number) => mxn.format(cents / 100);

/** "123.45" o "123,45" → 12345. Devuelve null si no es un monto válido. */
export function parsePesosToCents(input: string): number | null {
  const clean = input.replace(/[$\s]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

export const centsToPesos = (cents: number) => Math.round(cents) / 100;
