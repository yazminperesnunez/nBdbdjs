'use client';

import { useEffect, useState } from 'react';

/** Sesión de anfitrión compartida por toda la app (encabezado, banners, pantalla de cuenta). */
export interface HostSummary {
  id: string; name: string; phoneLast4: string; kind: 'person' | 'restaurant';
  clabeLast4: string | null; codiStatus: string | null; canReceive: boolean; phoneVerified?: boolean;
}

type State = HostSummary | null | undefined; // undefined = todavía no sabemos
let cache: State = undefined;
let lastFetch = 0;
let inflight: Promise<void> | null = null;
const subs = new Set<(h: State) => void>();

function emit(h: State) { cache = h; subs.forEach((f) => f(h)); }

export function refreshHost(force = false): Promise<void> {
  if (!force && inflight) return inflight;
  if (!force && Date.now() - lastFetch < 15_000 && cache !== undefined) return Promise.resolve();
  lastFetch = Date.now();
  inflight = fetch('/api/host/me', { cache: 'no-store' }).then((r) => r.json())
    .then((j) => emit(j.host ?? null)).catch(() => { if (cache === undefined) emit(null); })
    .finally(() => { inflight = null; });
  return inflight;
}

/** Avisar a toda la app que cambió la sesión (entrar, salir, guardar CLABE, verificar…). */
export function announceHost(h: HostSummary | null) { lastFetch = Date.now(); emit(h); }

export function useHost(): State {
  const [h, setH] = useState<State>(cache);
  useEffect(() => {
    subs.add(setH);
    refreshHost();
    const onFocus = () => refreshHost();
    window.addEventListener('focus', onFocus);
    return () => { subs.delete(setH); window.removeEventListener('focus', onFocus); };
  }, []);
  return h;
}
