import { handle, HttpError, json, readJson } from '@/lib/http';
import { aiReceiptEnabled, readReceipt } from '@/lib/receipt';

export const runtime = 'nodejs';
export const maxDuration = 60;

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

/** Respaldo con IA. La lectura normal ocurre en el celular con OCR propio (gratis). */
export const POST = handle(async (req: Request) => {
  if (!aiReceiptEnabled()) throw new HttpError(503, 'La lectura con IA no está activada. Corrige los platillos a mano.');
  const { imageBase64, mediaType } = await readJson<{ imageBase64?: string; mediaType?: string }>(req);
  if (!imageBase64 || !mediaType || !ALLOWED.includes(mediaType)) throw new HttpError(400, 'Sube una foto del ticket (JPG, PNG o WebP).');
  // Vercel limita el cuerpo a ~4.5 MB; el cliente ya reduce la foto a 1600 px (~0.5 MB)
  if (imageBase64.length > 4_000_000) throw new HttpError(413, 'La foto es muy pesada. Intenta con otra.');

  const result = await readReceipt(imageBase64, mediaType);
  if (result.items.length === 0) throw new HttpError(422, 'No pude leer platillos en esa foto. Intenta con mejor luz o captúralos a mano.');
  return json(result);
});
