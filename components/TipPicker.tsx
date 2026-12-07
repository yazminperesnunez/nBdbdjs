'use client';

import { useState } from 'react';

/** Propina: 0 / 10 / 15 / 20 % u "Otra" (porcentaje libre, 0–30). */
export const TIP_PRESETS = [0, 10, 15, 20];
export const MAX_TIP = 30;

export default function TipPicker({ value, onChange, label = 'Propina' }: { value: number; onChange: (v: number) => void; label?: string }) {
  const [custom, setCustom] = useState(!TIP_PRESETS.includes(value));
  const [text, setText] = useState(TIP_PRESETS.includes(value) ? '' : String(value));
  return (
    <div>
      <div className="chips" role="radiogroup" aria-label={label}>
        {TIP_PRESETS.map((t) => (
          <button key={t} className="chip" aria-pressed={!custom && value === t} onClick={() => { setCustom(false); onChange(t); }}>
            {t === 0 ? 'Sin propina' : `${t}%`}
          </button>
        ))}
        <button className="chip" aria-pressed={custom} onClick={() => { setCustom(true); onChange(Number(text) || 0); }}>Otra</button>
      </div>
      {custom && (
        <div className="row" style={{ marginTop: 8 }}>
          <input aria-label="Porcentaje de propina" inputMode="numeric" placeholder="12" value={text} style={{ width: 90 }}
            onChange={(e) => {
              const clean = e.target.value.replace(/\D/g, '').slice(0, 2);
              const n = Math.min(MAX_TIP, Number(clean) || 0);
              setText(clean === '' ? '' : String(n)); onChange(n);
            }} />
          <span className="muted">% (máximo {MAX_TIP}%)</span>
        </div>
      )}
    </div>
  );
}
