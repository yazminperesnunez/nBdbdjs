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

// Ticket de ejemplo para practicar el demo sin API key.
const DEMO_ITEMS: ReceiptItem[] = [
  { name: 'Orden tacos al pastor', quantity: 2, lineTotalCents: 19000 },
  { name: 'Gringa de arrachera', quantity: 1, lineTotalCents: 14500 },
  { name: 'Papas a la francesa (para la mesa)', quantity: 1, lineTotalCents: 8900 },
  { name: 'Agua de horchata', quantity: 2, lineTotalCents: 9000 },
  { name: 'Refresco', quantity: 1, lineTotalCents: 4200 },
];

export async function readReceipt(imageBase64: string, mediaType: string): Promise<{ items: ReceiptItem[]; totalCents: number | null; demo: boolean }> {
  if (!env.anthropicKey) {
    return { items: DEMO_ITEMS, totalCents: DEMO_ITEMS.reduce((a, i) => a + i.lineTotalCents, 0), demo: true };
  }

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
