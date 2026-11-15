import 'server-only';
import { env } from './env';
import { parseReceiptJson } from './receipt-parse';
import type { ReceiptItem } from './types';

const PROMPT = `Eres un lector de tickets de restaurantes mexicanos.
Extrae cada platillo o bebida del ticket de la imagen. Las abreviaturas déjalas legibles ("ORD TCS PAST" → "Orden tacos al pastor").
No incluyas subtotal, IVA, propina, descuentos ni el total como platillos.
Responde SOLO con JSON, sin texto extra, con esta forma:
{"items":[{"name":"string","quantity":1,"line_total":123.45}],"total":123.45}
"line_total" es el importe total de esa línea en pesos (cantidad x precio). "total" es el total impreso del ticket o null.`;

export const aiReceiptEnabled = () => Boolean(env.anthropicKey);

/**
 * Lectura con IA (opcional, de respaldo). La lectura principal es el OCR propio en el celular (lib/ocr.ts).
 * Solo se usa si configuras ANTHROPIC_API_KEY y el usuario toca "Leer con IA".
 */
export async function readReceipt(imageBase64: string, mediaType: string): Promise<{ items: ReceiptItem[]; totalCents: number | null; demo: boolean }> {
  if (!env.anthropicKey) throw new Error('AI_DISABLED');

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': env.anthropicKey,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: env.anthropicModel,
      max_tokens: 1500,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: imageBase64 } },
          { type: 'text', text: PROMPT },
        ],
      }],
    }),
    signal: AbortSignal.timeout(45_000),
  });

  if (!res.ok) throw new Error(`No se pudo leer el ticket (${res.status})`);
  const body = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
  const text = (body.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('\n');
  return { ...parseReceiptJson(text), demo: false };
}
