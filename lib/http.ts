import 'server-only';
import { PeyError } from './pey/client';
import { isPhoneNotCodi } from './pey-errors';

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const json = (data: unknown, status = 200) => Response.json(data, { status });

/** Envuelve un handler para responder errores en JSON con mensajes entendibles. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      if (e instanceof PeyError) {
        // requestId es lo que pide soporte de pey: siempre al log, nunca la API key.
        console.error('pey error', { type: e.type, status: e.status, requestId: e.requestId, message: e.message });
        if (isPhoneNotCodi(e)) {
          return json({ error: 'Tu número no tiene CoDi activado.', type: 'PHONE_NOT_CODI' }, 400);
        }
        return json({ error: peyMessage(e.type), type: e.type }, e.status >= 500 ? 502 : 400);
      }
      console.error(e);
      return json({ error: 'Algo salió mal. Intenta de nuevo.' }, 500);
    }
  };
}

function peyMessage(type: string): string {
  switch (type) {
    case 'INVALID_CLABE': return 'La CLABE no es válida.';
    case 'INVALID_STATE': return 'La cuenta para recibir todavía no está activa con Banxico.';
    case 'INVALID_AMOUNT': return 'El monto no es válido.';
    case 'INVALID_PARAMETER':
    case 'INCOMPLETE_PARAMETERS': return 'Faltan datos o hay un dato inválido (revisa el celular a 10 dígitos).';
    case 'SERVICE_UNAVAILABLE':
    case 'FLAGS_UNAVAILABLE': return 'CoDi no está disponible en este momento. Intenta en unos minutos.';
    default: return 'No se pudo generar el cobro CoDi.';
  }
}

export async function readJson<T>(req: Request): Promise<T> {
  // Solo JSON de verdad: un formulario de otro sitio (CSRF) no puede mandar este tipo sin permiso del navegador.
  if (!(req.headers.get('content-type') ?? '').toLowerCase().includes('application/json')) {
    throw new HttpError(415, 'La petición debe ser JSON.');
  }
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, 'El cuerpo de la petición no es JSON válido.');
  }
}
