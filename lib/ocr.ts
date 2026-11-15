'use client';

// Lector de tickets PROPIO: OCR con Tesseract.js corriendo en el celular del usuario.
// Gratis, sin API key y sin mandar la foto a ningún servidor.
// Se carga desde CDN solo cuando alguien toma una foto (no pesa en la carga inicial).

import { parseReceiptText } from './ocr-parse';
import type { ReceiptItem } from './types';

const TESSERACT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';

interface TesseractWorker {
  recognize(image: HTMLCanvasElement): Promise<{ data: { text: string } }>;
  setParameters(p: Record<string, string>): Promise<unknown>;
  terminate(): Promise<unknown>;
}
interface TesseractGlobal {
  createWorker(lang: string, oem?: number, opts?: { logger?: (m: { status: string; progress: number }) => void }): Promise<TesseractWorker>;
}

let loading: Promise<TesseractGlobal> | null = null;

function loadTesseract(): Promise<TesseractGlobal> {
  const w = window as unknown as { Tesseract?: TesseractGlobal };
  if (w.Tesseract) return Promise.resolve(w.Tesseract);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = TESSERACT_CDN;
      s.async = true;
      s.onload = () => (w.Tesseract ? resolve(w.Tesseract) : reject(new Error('No cargó el lector')));
      s.onerror = () => { loading = null; reject(new Error('No se pudo descargar el lector de tickets. Revisa tu internet.')); };
      document.head.appendChild(s);
    });
  }
  return loading;
}

/**
 * Prepara la foto para OCR: escala a ~1800 px de ancho, escala de grises y estira el contraste.
 * Los tickets térmicos salen grisáceos; esto sube mucho la precisión.
 */
async function preprocess(file: File): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file);
  const targetW = Math.min(2000, Math.max(1400, bitmap.width));
  const scale = targetW / bitmap.width;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  // Luminancia + histograma para estirar contraste (percentiles 2% y 98%)
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) {
    const y = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
    d[i] = y;
    hist[y | 0]++;
  }
  const total = d.length / 4;
  let lo = 0, hi = 255, acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > total * 0.02) { lo = v; break; } }
  acc = 0;
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > total * 0.02) { hi = v; break; } }
  const range = Math.max(1, hi - lo);
  for (let i = 0; i < d.length; i += 4) {
    const v = Math.max(0, Math.min(255, ((d[i] - lo) * 255) / range));
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export async function readReceiptOnDevice(
  file: File,
  onProgress?: (pct: number, label: string) => void,
): Promise<{ items: ReceiptItem[]; totalCents: number | null; text: string }> {
  onProgress?.(2, 'Preparando el lector…');
  const [Tesseract, canvas] = await Promise.all([loadTesseract(), preprocess(file)]);
  const worker = await Tesseract.createWorker('spa', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text') onProgress?.(Math.round(20 + m.progress * 80), 'Leyendo el ticket…');
      else if (m.status.includes('loading')) onProgress?.(Math.round(5 + m.progress * 15), 'Descargando el lector (solo la primera vez)…');
    },
  });
  try {
    // Una columna de texto, conserva espacios entre nombre y precio
    await worker.setParameters({ tessedit_pageseg_mode: '4', preserve_interword_spaces: '1' });
    const { data } = await worker.recognize(canvas);
    return { ...parseReceiptText(data.text), text: data.text };
  } finally {
    await worker.terminate();
  }
}
