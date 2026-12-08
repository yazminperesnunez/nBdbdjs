// Palabras que no se permiten en títulos, nombres y mesas: el título viaja como concepto del cobro CoDi
// a la app del banco de otra persona, y no queremos que QuackPay se use para suplantar al SAT, a un banco
// o a una autoridad ("SAT multa", "Bloqueo de cuenta BBVA"…).

const BANNED = [
  'sat', 'hacienda', 'shcp', 'banco', 'bancaria', 'bancario', 'banxico', 'condusef', 'cnbv', 'multa', 'multas',
  'infraccion', 'embargo', 'adeudo', 'tesoreria', 'gobierno', 'imss', 'issste', 'infonavit', 'cfe', 'telmex',
  'policia', 'fiscalia', 'juzgado', 'demanda', 'bbva', 'bancomer', 'santander', 'banorte', 'banamex', 'citibanamex',
  'hsbc', 'scotiabank', 'inbursa', 'spei', 'pey', 'urgente', 'bloqueo', 'bloqueada', 'bloqueado', 'suspension',
  'suspendida', 'cargo no reconocido', 'verificacion de cuenta', 'verifica tu cuenta', 'reembolso', 'premio', 'sorteo',
];

const normalize = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[0@]/g, 'o').replace(/[1!|]/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5\$/g, 's')
  .replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();

/** Devuelve la palabra prohibida encontrada (o null). Compara palabras completas, sin acentos y con trucos comunes (S4T, B4NCO). */
export function findBannedWord(text: string): string | null {
  const t = ` ${normalize(text)} `;
  for (const w of BANNED) if (t.includes(` ${w} `)) return w;
  return null;
}
