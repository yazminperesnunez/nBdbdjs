'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { adminKey, downscaleImage, meKey, post, store } from '@/lib/client';
import { formatCents, parsePesosToCents } from '@/lib/money';
import type { ReceiptItem } from '@/lib/types';

interface Row { name: string; quantity: number; price: string }

const TIPS = [0, 10, 15];

export default function NuevaCuenta() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [title, setTitle] = useState('');
  const [name, setName] = useState('');
  const [tip, setTip] = useState(10);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoNote, setDemoNote] = useState(false);

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    setError(null);
    setReading(true);
    try {
      const { base64, mediaType } = await downscaleImage(file);
      const r = await post<{ items: ReceiptItem[]; demo: boolean }>('/api/receipt', { imageBase64: base64, mediaType });
      setRows(r.items.map((i) => ({ name: i.name, quantity: i.quantity, price: (i.lineTotalCents / 100).toFixed(2) })));
      setDemoNote(r.demo);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setReading(false);
    }
  }

  const items = rows
    .map((r) => ({ name: r.name.trim(), quantity: r.quantity, lineTotalCents: parsePesosToCents(r.price) ?? 0 }))
    .filter((i) => i.name && i.lineTotalCents > 0);
  const subtotal = items.reduce((a, i) => a + i.lineTotalCents, 0);
  const total = subtotal + Math.round((subtotal * tip) / 100);

  async function create() {
    setError(null);
    setSaving(true);
    try {
      const r = await post<{ id: string; adminToken: string; participantId: string }>('/api/vaquitas', {
        kind: 'cuenta', title, organizerName: name, tipPercent: tip, items,
      });
      store.set(adminKey(r.id), r.adminToken);
      store.set(meKey(r.id), r.participantId);
      router.push(`/v/${r.id}`);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  const update = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  return (
    <main>
      <h1>Dividir una cuenta</h1>
      <p className="muted">Paga como siempre y luego toma foto del ticket.</p>

      <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden
        onChange={(e) => onPhoto(e.target.files?.[0])} />

      {rows.length === 0 && (
        <div className="card center stack">
          <div className="logo" aria-hidden>🧾</div>
          <button className="btn" disabled={reading} onClick={() => fileRef.current?.click()}>
            {reading ? 'Leyendo el ticket…' : '📸 Tomar foto del ticket'}
          </button>
          <button className="btn ghost" onClick={() => setRows([{ name: '', quantity: 1, price: '' }])}>
            o captúralo a mano
          </button>
        </div>
      )}

      {rows.length > 0 && (
        <>
          <div className="card">
            <div className="row between">
              <h2>Platillos</h2>
              <button className="btn ghost" onClick={() => fileRef.current?.click()} disabled={reading}>
                {reading ? 'Leyendo…' : 'Otra foto'}
              </button>
            </div>
            {demoNote && <p className="notice small">Modo demo: sin ANTHROPIC_API_KEY se carga un ticket de ejemplo.</p>}
            <p className="small muted">Revisa que esté bien. Puedes corregir nombres y precios.</p>
            {rows.map((r, i) => (
              <div className="edit-row" key={i}>
                <input aria-label="Platillo" placeholder="Platillo" value={r.name} onChange={(e) => update(i, { name: e.target.value })} />
                <input aria-label="Precio" inputMode="decimal" placeholder="$0.00" value={r.price} onChange={(e) => update(i, { price: e.target.value })} />
                <button className="icon-btn" aria-label="Quitar" onClick={() => setRows((rs) => rs.filter((_, k) => k !== i))}>×</button>
              </div>
            ))}
            <button className="btn ghost" onClick={() => setRows((rs) => [...rs, { name: '', quantity: 1, price: '' }])}>+ Agregar platillo</button>
          </div>

          <div className="card stack">
            <div>
              <label>Propina (voluntaria)</label>
              <div className="chips">
                {TIPS.map((t) => (
                  <button key={t} className="chip" aria-pressed={tip === t} onClick={() => setTip(t)}>{t === 0 ? 'Sin propina' : `${t}%`}</button>
                ))}
              </div>
              <p className="small muted" style={{ marginTop: 6 }}>Se reparte según lo que consumió cada quien.</p>
            </div>
            <div>
              <label htmlFor="title">¿Dónde fue?</label>
              <input id="title" placeholder="Tacos El Güero" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div>
              <label htmlFor="name">Tu nombre</label>
              <input id="name" placeholder="Yazmin" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
          </div>

          <div className="row between card">
            <span className="muted">Total con propina</span>
            <strong className="big-number" style={{ fontSize: '1.6rem' }}>{formatCents(total)}</strong>
          </div>
        </>
      )}

      {error && <p className="error">{error}</p>}

      {rows.length > 0 && (
        <div className="sticky-bottom">
          <button className="btn" disabled={saving || items.length === 0 || !name.trim()} onClick={create}>
            {saving ? 'Creando…' : 'Crear vaquita y compartir'}
          </button>
        </div>
      )}
    </main>
  );
}
