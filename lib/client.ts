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
export async function post<T = unknown>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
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
};

export const adminKey = (id: string) => `vaquita:${id}:admin`;
export const meKey = (id: string) => `vaquita:${id}:me`;
// Renta mensual: el organizador y cada roomie se reconocen en todos los meses de la misma serie.
export const seriesAdminKey = (seriesId: string) => `vaquita:serie:${seriesId}:admin`;
export const seriesNameKey = (seriesId: string) => `vaquita:serie:${seriesId}:nombre`;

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
