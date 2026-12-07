'use client';

// Lector de tickets PROPIO: OCR con Tesseract.js corriendo en el celular del usuario.
// Gratis, sin API key y sin mandar la foto a ningún servidor.
// Se carga desde CDN solo cuando alguien toma una foto (no pesa en la carga inicial).

import { mergeReceipts, parseReceiptText, readingScore } from './ocr-parse';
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
 * Prepara la foto para OCR:
 *  1. Recorta al papel (el ticket es más claro que la mesa): más resolución útil para el texto.
 *  2. Escala a ~1800 px de ancho (tickets largos: hasta 12 000 px de alto).
 *  3. Escala de grises con contraste estirado (los tickets térmicos salen grisáceos).
 * Devuelve dos versiones: contraste normal y binarizada adaptativa (mejor con sombras o tinta pálida).
 */
async function preprocess(file: File): Promise<{ soft: HTMLCanvasElement; binary: () => HTMLCanvasElement }> {
  const bitmap = await createImageBitmap(file);
  // Recorte al papel con una miniatura
  const crop = findPaper(bitmap);
  const targetW = Math.min(2000, Math.max(1500, crop.w));
  let scale = targetW / crop.w;
  if (crop.h * scale > 12000) scale = 12000 / crop.h;
  // Los celulares (sobre todo iPhone) no dejan canvas de más de ~16 millones de pixeles
  if (crop.w * scale * crop.h * scale > 15_000_000) scale = Math.sqrt(15_000_000 / (crop.w * crop.h));
  const W = Math.round(crop.w * scale), H = Math.round(crop.h * scale);

  const soft = document.createElement('canvas'); soft.width = W; soft.height = H;
  const ctx = soft.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, crop.x, crop.y, crop.w, crop.h, 0, 0, W, H);

  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  const gray = new Uint8ClampedArray(W * H);
  const hist = new Uint32Array(256);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const y = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
    gray[p] = y; hist[y | 0]++;
  }
  const total = W * H;
  let lo = 0, hi = 255, acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > total * 0.02) { lo = v; break; } }
  acc = 0;
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > total * 0.02) { hi = v; break; } }
  const range = Math.max(1, hi - lo);
  for (let p = 0; p < gray.length; p++) gray[p] = Math.max(0, Math.min(255, ((gray[p] - lo) * 255) / range));
  for (let i = 0, p = 0; i < d.length; i += 4, p++) d[i] = d[i + 1] = d[i + 2] = gray[p];
  ctx.putImageData(img, 0, 0);

  // Binarizada adaptativa (umbral local): aguanta sombras y luz dispareja. Se calcula solo si hace falta,
  // con la media local sacada a 1/4 de resolución para no gastar memoria en tickets largos.
  const binary = () => {
    const q = 4, w = Math.ceil(W / q), h = Math.ceil(H / q);
    const small = new Float32Array(w * h);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) small[((y / q) | 0) * w + ((x / q) | 0)] += gray[y * W + x];
    for (let i = 0; i < small.length; i++) small[i] /= q * q;
    const integ = new Float64Array((w + 1) * (h + 1));
    for (let y = 1; y <= h; y++) { let row = 0; for (let x = 1; x <= w; x++) { row += small[(y - 1) * w + (x - 1)]; integ[y * (w + 1) + x] = integ[(y - 1) * (w + 1) + x] + row; } }
    const r = Math.max(3, Math.round(w / 40));
    const mean = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        mean[y * w + x] = (integ[y1 * (w + 1) + x1] - integ[y0 * (w + 1) + x1] - integ[y1 * (w + 1) + x0] + integ[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
      }
    }
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const bctx = c.getContext('2d')!;
    const out = bctx.createImageData(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = gray[y * W + x] < mean[((y / q) | 0) * w + ((x / q) | 0)] * 0.86 ? 0 : 255;
      const o = (y * W + x) * 4; out.data[o] = out.data[o + 1] = out.data[o + 2] = v; out.data[o + 3] = 255;
    }
    bctx.putImageData(out, 0, 0);
    return c;
  };
  return { soft, binary };
}

/** Busca el rectángulo del ticket (zona clara) en una miniatura. Si no está claro, usa la foto completa. */
function findPaper(bitmap: ImageBitmap): { x: number; y: number; w: number; h: number } {
  const full = { x: 0, y: 0, w: bitmap.width, h: bitmap.height };
  const s = Math.min(1, 320 / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * s)), h = Math.max(1, Math.round(bitmap.height * s));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bitmap, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const lum = (x: number, y: number) => { const i = (y * w + x) * 4; return (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000; };
  let all = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) all += lum(x, y);
  const thr = Math.max(120, (all / (w * h)) * 1.05);
  const colOk = (x: number) => { let n = 0; for (let y = 0; y < h; y++) if (lum(x, y) > thr) n++; return n / h > 0.45; };
  const rowOk = (y: number) => { let n = 0; for (let x = 0; x < w; x++) if (lum(x, y) > thr) n++; return n / w > 0.35; };
  let x0 = 0, x1 = w - 1, y0 = 0, y1 = h - 1;
  while (x0 < x1 && !colOk(x0)) x0++;
  while (x1 > x0 && !colOk(x1)) x1--;
  while (y0 < y1 && !rowOk(y0)) y0++;
  while (y1 > y0 && !rowOk(y1)) y1--;
  const cw = (x1 - x0 + 1) / w, ch = (y1 - y0 + 1) / h;
  if (cw < 0.25 || ch < 0.25 || (cw > 0.95 && ch > 0.95)) return full; // no se encontró bien o ya es todo papel
  const pad = 2;
  const X = Math.max(0, (x0 - pad) / s), Y = Math.max(0, (y0 - pad) / s);
  return { x: X, y: Y, w: Math.min(bitmap.width - X, (x1 - x0 + 1 + pad * 2) / s), h: Math.min(bitmap.height - Y, (y1 - y0 + 1 + pad * 2) / s) };
}

export interface PhotoReading { items: ReceiptItem[]; totalCents: number | null; text: string }

/**
 * Lee una o varias fotos del mismo ticket (ticket largo en partes) con un solo lector.
 * Cada foto se lee con contraste normal y, si no cuadra con el total, también binarizada; gana la mejor lectura.
 */
export async function readReceiptPhotos(
  files: File[],
  onProgress?: (pct: number, label: string) => void,
): Promise<{ items: ReceiptItem[]; totalCents: number | null; duplicatesRemoved: number; perPhoto: number[] }> {
  onProgress?.(2, 'Preparando el lector…');
  const Tesseract = await loadTesseract();
  let current = 0;
  const n = files.length;
  const label = () => (n > 1 ? `Leyendo foto ${current + 1} de ${n}…` : 'Leyendo el ticket…');
  const worker = await Tesseract.createWorker('spa', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text') onProgress?.(Math.round(15 + ((current + m.progress) / n) * 85), label());
      else if (m.status.includes('loading')) onProgress?.(Math.round(3 + m.progress * 10), 'Descargando el lector (solo la primera vez)…');
    },
  });
  try {
    // Una columna de texto, conserva espacios entre nombre y precio
    await worker.setParameters({ tessedit_pageseg_mode: '4', preserve_interword_spaces: '1' });
    const parts: PhotoReading[] = [];
    for (current = 0; current < n; current++) {
      const { soft, binary } = await preprocess(files[current]);
      const a = await worker.recognize(soft);
      let best: PhotoReading = { ...parseReceiptText(a.data.text), text: a.data.text };
      // Si no cuadra con su total (o casi no salió nada), segunda lectura binarizada
      if (readingScore(best) < 100) {
        const b = await worker.recognize(binary());
        const alt: PhotoReading = { ...parseReceiptText(b.data.text), text: b.data.text };
        if (readingScore(alt) > readingScore(best)) best = alt;
      }
      // Se ve la palabra TOTAL pero sin número (el OCR partió la columna de precios): leer como bloque uniforme
      if (best.totalCents === null && /T[O0]T[A4][L1I]/i.test(best.text)) {
        await worker.setParameters({ tessedit_pageseg_mode: '6' });
        const c = await worker.recognize(soft);
        await worker.setParameters({ tessedit_pageseg_mode: '4' });
        const alt: PhotoReading = { ...parseReceiptText(c.data.text), text: c.data.text };
        // Gana si cuadra mejor; si no, al menos rescatamos el total impreso
        if (readingScore(alt) > readingScore(best)) best = alt;
        else if (alt.totalCents !== null) best = { ...best, totalCents: alt.totalCents };
      }
      parts.push(best);
    }
    // Para revisar qué leyó el OCR desde la consola del navegador (no sale del celular)
    (window as unknown as { __quackOcr?: string[] }).__quackOcr = parts.map((p) => p.text);
    const merged = mergeReceipts(parts);
    return { ...merged, perPhoto: parts.map((p) => p.items.length) };
  } finally {
    await worker.terminate();
  }
}

/** Compatibilidad: una sola foto. */
export async function readReceiptOnDevice(file: File, onProgress?: (pct: number, label: string) => void) {
  const r = await readReceiptPhotos([file], onProgress);
  return { items: r.items, totalCents: r.totalCents, text: '' };
}
