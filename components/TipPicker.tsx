'use client';

import { useState } from 'react';

/** Propina: 0 / 10 / 15 / 20 % u "Otra" (porcentaje libre, 0–30). */
export const TIP_PRESETS = [0, 10, 15, 20];
export const MAX_TIP = 30;

/**
 * suggested: opción marcada como "Sugerida" (ancla). popular: la que más eligió la mesa (dato real),
 * marcada como "La más elegida". social: frase con lo que dejaron los demás (solo porcentajes).
 */
export default function TipPicker({ value, onChange, label = 'Propina', suggested, popular = null, social }: {
  value: number; onChange: (v: number) => void; label?: string; suggested?: number; popular?: number | null; social?: string | null;
}) {
  const [custom, setCustom] = useState(!TIP_PRESETS.includes(value));
  const [text, setText] = useState(TIP_PRESETS.includes(value) ? '' : String(value));
  return (
    <div>
      <div className="chips" role="radiogroup" aria-label={label}>
        {TIP_PRESETS.map((t) => (
          <button key={t} className="chip" aria-pressed={!custom && value === t} onClick={() => { setCustom(false); onChange(t); }}>
            {t === 0 ? 'Sin propina' : `${t}%`}
            {popular === t ? <span className="tag-best">La más elegida</span> : popular === null && suggested === t ? <span className="tag-best">Sugerida</span> : null}
          </button>
        ))}
        <button className="chip" aria-pressed={custom} onClick={() => { setCustom(true); onChange(Number(text) || 0); }}>Otra</button>
      </div>
      {social && <p className="tip-social">{social}</p>}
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
