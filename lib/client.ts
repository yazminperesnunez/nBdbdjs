'use client';

/** Error de nuestra API: mensaje en español + `type` opcional para decidir qué mostrar (p. ej. PHONE_NOT_CODI). */
export class ApiError extends Error {
  readonly type: string | null;
  readonly status: number;
  constructor(message: string, type: string | null, status: number) {
    super(message);
    this.type = type;
    this.status = status;
  }
}

/** POST JSON a nuestra API. Lanza ApiError con el mensaje en español que devuelve el servidor. */
export async function post<T = unknown>(url: string, body: unknown, headers: Record<string, string> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError('No hay conexión a internet. Revisa tu señal o tu WiFi e intenta de nuevo.', 'OFFLINE', 0);
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; type?: string };
  if (!res.ok) throw new ApiError(data.error ?? 'Algo salió mal.', data.type ?? null, res.status);
  return data as T;
}

// localStorage puede fallar (modo privado, webviews): siempre con try/catch.
export const store = {
  get(key: string): string | null {
    try { return window.localStorage.getItem(key); } catch { return null; }
  },
  set(key: string, value: string) {
    try { window.localStorage.setItem(key, value); } catch { /* sin almacenamiento: seguimos */ }
  },
  remove(key: string) {
    try { window.localStorage.removeItem(key); } catch { /* nada */ }
  },
};

/** GET JSON con credenciales en headers (nunca en la URL). */
export async function getJson<T = unknown>(url: string, headers: Record<string, string> = {}): Promise<T> {
  let res: Response;
  try { res = await fetch(url, { headers, cache: 'no-store' }); }
  catch { throw new ApiError('No hay conexión a internet. Revisa tu señal o tu WiFi.', 'OFFLINE', 0); }
  const data = (await res.json().catch(() => ({}))) as { error?: string; type?: string };
  if (!res.ok) throw new ApiError(data.error ?? 'Algo salió mal.', data.type ?? null, res.status);
  return data as T;
}

export const adminKey = (id: string) => `quackpay:${id}:admin`;
export const meKey = (id: string) => `quackpay:${id}:me`;
export const meTokenKey = (id: string) => `quackpay:${id}:me-token`;

/** Headers que prueban quién eres en este cobro: tu token de participante y/o el de organizador. */
export function creds(id: string): Record<string, string> {
  const h: Record<string, string> = {};
  const t = store.get(meTokenKey(id));
  const a = store.get(adminKey(id));
  if (t) h['x-participant-token'] = t;
  if (a) h['x-admin-token'] = a;
  return h;
}

/** Guarda "yo soy este participante" en este celular. */
export function rememberMe(id: string, participantId: string, token: string | null | undefined) {
  store.set(meKey(id), participantId);
  if (token) store.set(meTokenKey(id), token);
}
// Renta mensual: el organizador y cada roomie se reconocen en todos los meses de la misma serie.
export const seriesAdminKey = (seriesId: string) => `quackpay:serie:${seriesId}:admin`;
export const seriesNameKey = (seriesId: string) => `quackpay:serie:${seriesId}:nombre`;

/** Reduce la foto en el teléfono antes de subirla (más rápido y barato de leer). */
export async function downscaleImage(file: File, maxSide = 1600): Promise<{ base64: string; mediaType: string }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  return { base64: dataUrl.split(',')[1], mediaType: 'image/jpeg' };
}
