'use client';

// Sonido corto de "cobro recibido" generado con Web Audio (sin archivos) + vibración.
// Los navegadores bloquean el audio hasta que el usuario toca la pantalla: unlockAudio() se llama
// en el primer toque para que los avisos posteriores sí suenen.

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
    }
    return ctx;
  } catch {
    return null;
  }
}

export function unlockAudio() {
  const a = audio();
  if (a && a.state === 'suspended') a.resume().catch(() => {});
}

/** Dos notas ascendentes cortas (~0.3 s). */
export function playCoin() {
  const a = audio();
  if (!a) return;
  if (a.state === 'suspended') a.resume().catch(() => {});
  const now = a.currentTime;
  [[988, 0], [1319, 0.11]].forEach(([freq, delay]) => {
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, now + delay);
    gain.gain.exponentialRampToValueAtTime(0.25, now + delay + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.2);
    osc.connect(gain).connect(a.destination);
    osc.start(now + delay);
    osc.stop(now + delay + 0.22);
  });
}

export function vibrate(ms = 100) {
  try { if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(ms); } catch { /* no soportado */ }
}

export interface PaidChange { id: string; name: string; amountCents: number }

/**
 * Compara participantes antes/después de una recarga y devuelve quién pasó a 'paid'.
 * Con `prev` null (primera carga) no devuelve nada: los avisos son solo para cambios.
 */
export function newlyPaid(
  prev: Array<{ id: string; status: string }> | null,
  next: Array<{ id: string; name: string; status: string; amount_cents: number | null; is_organizer: boolean }>,
): PaidChange[] {
  if (!prev) return [];
  const before = new Map(prev.map((p) => [p.id, p.status]));
  return next
    .filter((p) => !p.is_organizer && p.status === 'paid' && before.get(p.id) !== 'paid' && before.has(p.id))
    .map((p) => ({ id: p.id, name: p.name, amountCents: p.amount_cents ?? 0 }));
}

/** "Quack" sutil (~0.25 s): dos graznidos cortos con onda cuadrada filtrada. Se puede apagar. */
export function playQuack() {
  const a = audio();
  if (!a) return;
  try { if (window.localStorage.getItem('quackpay:sound') === 'off') return; } catch { /* sin almacenamiento */ }
  if (a.state === 'suspended') a.resume().catch(() => {});
  const now = a.currentTime;
  [0, 0.14].forEach((delay) => {
    const osc = a.createOscillator();
    const filter = a.createBiquadFilter();
    const gain = a.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(520, now + delay);
    osc.frequency.exponentialRampToValueAtTime(330, now + delay + 0.1);
    filter.type = 'bandpass'; filter.frequency.value = 1100; filter.Q.value = 3;
    gain.gain.setValueAtTime(0.0001, now + delay);
    gain.gain.exponentialRampToValueAtTime(0.18, now + delay + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + 0.11);
    osc.connect(filter).connect(gain).connect(a.destination);
    osc.start(now + delay);
    osc.stop(now + delay + 0.12);
  });
}
