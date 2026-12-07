'use client';

import TipPicker from '@/components/TipPicker';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import HostBanner from '@/components/HostBanner';
import { adminKey, downscaleImage, post, rememberMe, store } from '@/lib/client';
import { formatCents, parsePesosToCents } from '@/lib/money';
import { readReceiptOnDevice } from '@/lib/ocr';
import { DEMO_ITEMS } from '@/lib/demo-ticket';
import type { ReceiptItem } from '@/lib/types';

interface Row { name: string; quantity: number; price: string }


export default function NuevaCuenta() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [title, setTitle] = useState('');
  const [name, setName] = useState('');
  // Restaurante con sesión: se abre la cuenta de una mesa (el restaurante no paga ni participa).
  const [restaurant, setRestaurant] = useState<{ name: string } | null>(null);
  const [table, setTable] = useState('');
  useEffect(() => {
    fetch('/api/host/me').then((r) => r.json())
      .then((j) => { if (j.host?.kind === 'restaurant') setRestaurant({ name: j.host.name }); else if (j.host?.name) setName((n) => n || j.host.name); })
      .catch(() => {});
  }, []);
  const [tip, setTip] = useState(15);
  const [organizerPays, setOrganizerPays] = useState<'before' | 'after'>('before');
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [nudge, setNudge] = useState(false); // tocó el botón sin llenar algo: el aviso se pone en rojo
  const [progress, setProgress] = useState<{ pct: number; label: string } | null>(null);
  const [lastFile, setLastFile] = useState<File | null>(null);
  const [printedTotal, setPrintedTotal] = useState<number | null>(null);

  const toRows = (items: ReceiptItem[]) =>
    items.map((i) => ({ name: i.name, quantity: i.quantity, price: (i.lineTotalCents / 100).toFixed(2) }));

  /** Lector propio: OCR en el celular, gratis y sin mandar la foto a ningún lado. */
  async function onPhoto(file: File | undefined) {
    if (!file) return;
    setError(null); setNote(null); setReading(true); setLastFile(file);
    try {
      const r = await readReceiptOnDevice(file, (pct, label) => setProgress({ pct, label }));
      setPrintedTotal(r.totalCents);
      if (r.items.length === 0) {
        setRows([{ name: '', quantity: 1, price: '' }]);
        setError('No alcancé a leer platillos. Intenta otra foto con más luz y el ticket derecho, o captúralos a mano.');
      } else {
        setRows(toRows(r.items));
        setNote('Leído en tu celular. Revisa que los precios estén bien.');
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setReading(false); setProgress(null);
    }
  }

  /** Respaldo opcional con IA (solo si el servidor tiene ANTHROPIC_API_KEY). */
  async function readWithAi() {
    if (!lastFile) return;
    setError(null); setReading(true); setProgress({ pct: 50, label: 'Leyendo con IA…' });
    try {
      const { base64, mediaType } = await downscaleImage(lastFile);
      const r = await post<{ items: ReceiptItem[]; totalCents: number | null }>('/api/receipt', { imageBase64: base64, mediaType });
      setRows(toRows(r.items)); setPrintedTotal(r.totalCents);
      setNote('Leído con IA. Revisa que los precios estén bien.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setReading(false); setProgress(null);
    }
  }

  function useDemoTicket() {
    setRows(toRows(DEMO_ITEMS)); setPrintedTotal(null); setError(null);
    setNote('Ticket de ejemplo para ensayar el demo.');
  }

  const items = rows
    .map((r) => ({ name: r.name.trim(), quantity: r.quantity, lineTotalCents: parsePesosToCents(r.price) ?? 0 }))
    .filter((i) => i.name && i.lineTotalCents > 0);
  const subtotal = items.reduce((a, i) => a + i.lineTotalCents, 0);
  const tipCents = Math.round((subtotal * tip) / 100);
  const total = subtotal + tipCents;
  // Qué falta para poder crear (en vez de un botón gris sin explicación).
  const missing = items.length === 0 ? 'Agrega al menos un platillo con precio.'
    : restaurant ? (!table.trim() ? 'Escribe el número de mesa.' : null)
    : (!name.trim() ? 'Escribe tu nombre para crear la vaquita.' : null);

  async function create() {
    setError(null);
    if (missing) {
      setNudge(true);
      document.getElementById(restaurant ? 'mesa' : 'name')?.focus();
      return;
    }
    setSaving(true);
    try {
      const r = await post<{ id: string; adminToken: string; participantId: string | null; participantToken?: string }>('/api/vaquitas', {
        kind: 'cuenta', title, organizerName: name, tipPercent: tip, organizerPays, items, tableLabel: table,
      });
      store.set(adminKey(r.id), r.adminToken);
      if (r.participantId) rememberMe(r.id, r.participantId, r.participantToken);
      router.push(`/v/${r.id}`);
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  const update = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  return (
    <main>
      <h1>{restaurant ? 'Abrir cuenta de una mesa' : 'Dividir una cuenta'}</h1>
      <p className="muted">Paga como siempre y luego toma foto del ticket.</p>
      <HostBanner />

      <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden
        onChange={(e) => onPhoto(e.target.files?.[0])} />

      {rows.length === 0 && (
        <div className="card center stack">
          <div className="logo" aria-hidden>🧾</div>
          <button className="btn" disabled={reading} onClick={() => fileRef.current?.click()}>
            {reading ? 'Leyendo el ticket…' : '📸 Tomar foto del ticket'}
          </button>
          {progress && (
            <div>
              <div className="progress"><div style={{ width: `${progress.pct}%` }} /></div>
              <p className="small muted" style={{ marginTop: 6 }}>{progress.label}</p>
            </div>
          )}
          <p className="small muted">Tip: ticket derecho, con buena luz y que se vea completo.</p>
          <button className="btn ghost" disabled={reading} onClick={() => setRows([{ name: '', quantity: 1, price: '' }])}>
            o captúralo a mano
          </button>
          <button className="btn ghost small" disabled={reading} onClick={useDemoTicket}>Usar ticket de ejemplo</button>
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
            {progress && <p className="small muted">{progress.label} {progress.pct}%</p>}
            {note && <p className="success small">{note}</p>}
            {printedTotal !== null && printedTotal !== subtotal && (
              <p className="notice small">
                El ticket dice {formatCents(printedTotal)} y la suma de platillos da {formatCents(subtotal)}. Revisa si falta o sobra algo.
              </p>
            )}
            <p className="small muted">Puedes corregir nombres y precios.</p>
            {lastFile && (
              <button className="btn ghost small" disabled={reading} onClick={readWithAi}>¿No salió bien? Leer con IA</button>
            )}
            {rows.map((r, i) => (
              <div className="edit-row" key={i}>
                <input aria-label="Platillo" placeholder="Platillo" value={r.name} onChange={(e) => update(i, { name: e.target.value })} />
                <input aria-label="Precio" inputMode="decimal" placeholder="$0.00" value={r.price} onChange={(e) => update(i, { price: e.target.value })} />
                <button className="icon-btn" aria-label="Quitar" onClick={() => setRows((rs) => rs.filter((_, k) => k !== i))}>×</button>
              </div>
            ))}
            <button className="btn ghost" onClick={() => setRows((rs) => [...rs, { name: '', quantity: 1, price: '' }])}>+ Agregar platillo</button>
          </div>

          {restaurant ? (
            <div className="card stack">
              <div>
                <label htmlFor="mesa">Mesa</label>
                <input id="mesa" placeholder="4" value={table} onChange={(e) => setTable(e.target.value.slice(0, 20))} />
              </div>
              <p className="small muted" style={{ margin: 0 }}>
                Cada comensal escanea el QR de su mesa, marca lo suyo, elige su propina y paga con CoDi directo a {restaurant.name}.
              </p>
            </div>
          ) : (
          <div className="card stack">
            <div>
              <label>¿Cuándo pagas la cuenta?</label>
              <div className="stack" role="radiogroup" aria-label="Cuándo pagas la cuenta">
                <button className="chip" style={{ textAlign: 'left' }} aria-pressed={organizerPays === 'before'} onClick={() => setOrganizerPays('before')}>
                  💳 Ya pagué / voy a pagar con mi tarjeta y cobro después
                </button>
                <button className="chip" style={{ textAlign: 'left' }} aria-pressed={organizerPays === 'after'} onClick={() => setOrganizerPays('after')}>
                  ⏳ Espero a que todos paguen y luego pago
                </button>
              </div>
            </div>
            <div>
              <label>Propina (voluntaria)</label>
              <TipPicker value={tip} onChange={setTip} suggested={15} />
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
          )}

          <div className="card">
            {!restaurant && tipCents > 0 && (
              <>
                <div className="row between small"><span className="muted">Subtotal</span><span>{formatCents(subtotal)}</span></div>
                <div className="row between small"><span className="muted">Propina {tip}%</span><span>+ {formatCents(tipCents)}</span></div>
                <hr style={{ border: 0, borderTop: '1px solid var(--line)', margin: '8px 0' }} />
              </>
            )}
            <div className="row between">
              <span className="muted">{restaurant ? 'Total de la mesa (sin propina)' : tipCents > 0 ? 'Total' : 'Total (sin propina)'}</span>
              <strong className="big-number" style={{ fontSize: '1.6rem' }}>{formatCents(restaurant ? subtotal : total)}</strong>
            </div>
            {restaurant && <p className="small muted" style={{ margin: '6px 0 0' }}>Cada comensal elige su propina al pagar.</p>}
          </div>
        </>
      )}

      {error && <p className="error">{error}</p>}

      {rows.length > 0 && (
        <div className="sticky-bottom">
          <button className="btn" disabled={saving} onClick={create}>
            {saving ? 'Creando…' : restaurant ? `Abrir cuenta de la mesa ${table}` : 'Crear vaquita y compartir'}
          </button>
          {missing && <p className={`small center ${nudge ? 'error' : 'muted'}`} role={nudge ? 'alert' : undefined} style={{ margin: '6px auto 0' }}>{missing}</p>}
        </div>
      )}
    </main>
  );
}
