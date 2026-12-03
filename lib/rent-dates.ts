// Fechas de la renta mensual, siempre en hora de la Ciudad de México.

const TZ = 'America/Mexico_City';
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Fecha de hoy en CDMX como números. */
export function mxDate(now: Date = new Date()): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

/** Periodo 'YYYY-MM' de una fecha (en CDMX). */
export function periodOf(now: Date = new Date()): string {
  const { year, month } = mxDate(now);
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function nextPeriod(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/** 'diciembre 2026' */
export function monthLabel(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

/**
 * ¿Toca cobrar hoy? Sí si ya llegó (o pasó) el día de cobro de este mes y este mes no se ha cobrado.
 * Si el cron falló algún día, al día siguiente se pone al corriente.
 */
export function isDue(dayOfMonth: number, lastPeriod: string | null, now: Date = new Date()): boolean {
  const { day } = mxDate(now);
  const current = periodOf(now);
  return day >= dayOfMonth && (!lastPeriod || lastPeriod < current);
}

/** Fecha del próximo cobro, legible: 'el 1 de enero'. */
export function nextChargeLabel(dayOfMonth: number, lastPeriod: string | null, now: Date = new Date()): string {
  const current = periodOf(now);
  const { day } = mxDate(now);
  let period = current;
  if ((lastPeriod && lastPeriod >= current) || day > dayOfMonth) period = nextPeriod(current);
  const [, m] = period.split('-').map(Number);
  return `el ${dayOfMonth} de ${MONTHS[m - 1]}`;
}
