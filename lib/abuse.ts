import 'server-only';
import { HttpError } from './http';
import { findBannedWord } from './abuse-words';

export function assertSafeText(text: string, field = 'El título') {
  const w = findBannedWord(text);
  if (w) throw new HttpError(400, `${field} no puede incluir "${w.toUpperCase()}": parece de un banco o una autoridad.`);
}
