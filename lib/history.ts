'use client';

// Memoria social local: con quién comiste y dónde ("Viernes con Gaby y Manuel — $340").
// Vive solo en este celular (localStorage), sin cuenta y sin mandar nada al servidor.

export interface HistoryEntry { id: string; title: string; at: string; with: string[]; myCents: number | null; kind: string; mode?: string }
const KEY = 'quackpay:history';
const MAX = 12;

export function readHistory(): HistoryEntry[] {
  try { return JSON.parse(window.localStorage.getItem(KEY) ?? '[]') as HistoryEntry[]; } catch { return []; }
}

export function saveHistory(e: HistoryEntry) {
  try {
    const list = readHistory().filter((x) => x.id !== e.id);
    list.unshift(e);
    window.localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
  } catch { /* sin almacenamiento */ }
}

const DAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
export function dayLabel(iso: string): string {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days < 1) return 'Hoy';
  if (days < 7) return DAYS[d.getDay()];
  return d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
}

export function withLabel(names: string[]): string {
  if (names.length === 0) return '';
  const shown = names.slice(0, 2);
  const rest = names.length - shown.length;
  return ` con ${shown.join(' y ')}${rest > 0 ? ` +${rest}` : ''}`;
}
