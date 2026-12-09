'use client';

import TipPicker from '@/components/TipPicker';
import Duck3D from '@/components/Duck3D';
import Icon from '@/components/Icon';
import HelpTip from '@/components/HelpTip';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import HostBanner from '@/components/HostBanner';
import HostGate from '@/components/HostGate';
import { adminKey, post, rememberMe, store } from '@/lib/client';
import { formatCents, parsePesosToCents } from '@/lib/money';
import { readReceiptPhotos } from '@/lib/ocr';
import { mergeReceipts } from '@/lib/ocr-parse';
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
  const [dragOver, setDragOver] = useState(false);
  useEffect(() => {
    // Desde el panel del restaurante: /nueva?mesa=4 ya trae la mesa escrita
    const m = new URLSearchParams(window.location.search).get('mesa');
    if (m) setTable(m.slice(0, 20));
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
  const [printedTotal, setPrintedTotal] = useState<number | null>(null);

  const toRows = (items: ReceiptItem[]) =>
    items.map((i) => ({ name: i.name, quantity: i.quantity, price: (i.lineTotalCents / 100).toFixed(2) }));

  const [photos, setPhotos] = useState<Array<{ url: string; items: number }>>([]);
  const galleryRef = useRef<HTMLInputElement>(null);
  const appendMode = useRef<'replace' | 'append'>('replace');

  /**
   * Lector propio: OCR en el celular, gratis y sin mandar la foto a ningún lado.
   * Acepta varias fotos (ticket largo en partes). Al agregar partes se respetan las correcciones que ya hiciste
   * y se quitan los platillos repetidos donde las fotos se enciman.
   */
  async function onPhotos(list: FileList | null, mode: 'replace' | 'append') {
    const files = Array.from(list ?? []).filter((f) => f.type.startsWith('image/')).slice(0, 8);
    if (files.length === 0) return;
    setError(null); setNote(null); setReading(true);
    try {
      const r = await readReceiptPhotos(files, (pct, label) => setProgress({ pct, label }));
      const thumbs = files.map((f, i) => ({ url: URL.createObjectURL(f), items: r.perPhoto[i] ?? 0 }));
      const base = mode === 'append' ? { items, totalCents: printedTotal } : { items: [], totalCents: null };
      const merged = mergeReceipts([base, { items: r.items, totalCents: r.totalCents }]);
      setPhotos((p) => (mode === 'append' ? [...p, ...thumbs] : thumbs));
      setPrintedTotal(merged.totalCents);
      const dups = r.duplicatesRemoved + merged.duplicatesRemoved;
      if (merged.items.length === 0) {
        setRows([{ name: '', quantity: 1, price: '' }]);
        setError('No alcancé a leer platillos. Intenta otra foto con más luz y el ticket derecho, o captúralos a mano.');
      } else {
        setRows(toRows(merged.items));
        const sum = merged.items.reduce((acc, i) => acc + i.lineTotalCents, 0);
        const ok = merged.totalCents !== null && merged.totalCents === sum;
        setNote(`${ok ? 'Cuadra con el total del ticket.' : 'Leído en tu celular. Revisa los precios.'}${dups > 0 ? ` Quité ${dups} ${dups === 1 ? 'platillo repetido' : 'platillos repetidos'} entre fotos.` : ''}`);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setReading(false); setProgress(null);
      if (fileRef.current) fileRef.current.value = '';
      if (galleryRef.current) galleryRef.current.value = '';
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
    : (!name.trim() ? 'Escribe tu nombre para crear la cuenta.' : null);

  async function create() {
    setError(null);
    if (missing) {
      setNudge(true);
      document.getElementById(restaurant ? 'mesa' : 'name')?.focus();
      return;
    }
    setSaving(true);
    try {
      const r = await post<{ id: string; adminToken: string; participantId: string | null; participantToken?: string }>('/api/bills', {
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
  /** Cambiar cuántos fueron: el precio de cada uno se queda igual y el total del renglón se ajusta. */
  const setQty = (i: number, q: number) => setRows((rs) => rs.map((r, k) => {
    if (k !== i) return r;
    const quantity = Math.min(99, Math.max(1, q));
    const line = parsePesosToCents(r.price);
    if (line === null || line <= 0) return { ...r, quantity };
    const unit = line / r.quantity;
    return { ...r, quantity, price: ((Math.round(unit * quantity)) / 100).toFixed(2) };
  }));

  const step = rows.length === 0 ? 1 : 2;

  return (
    <main>
      <p className="steps-label">Paso {step} de 3 · {step === 1 ? 'El ticket' : 'Revisa y ajusta'}</p>
      <div className="steps" aria-hidden><div className="on" /><div className={step >= 2 ? 'on' : ''} /><div /></div>
      <h1>{restaurant ? 'Abrir cuenta de una mesa' : step === 1 ? 'Tómale foto al ticket' : 'Revisa el ticket'}</h1>
      <HostBanner />
      <HostGate back="/nueva">

      <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden
        onChange={(e) => onPhotos(e.target.files, appendMode.current)} />
      <input ref={galleryRef} type="file" accept="image/*" multiple hidden
        onChange={(e) => onPhotos(e.target.files, appendMode.current)} />

      {step === 1 && (
        <section className={`center rise ${restaurant ? 'drop-zone' : ''} ${dragOver ? 'over' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); appendMode.current = 'replace'; onPhotos(e.dataTransfer.files, 'replace'); }}>
          {restaurant && table && <p className="pill ok" style={{ margin: '0 auto 8px', display: 'inline-flex' }}><Icon name="table" size={14} /> Mesa {table}</p>}
          <Duck3D mood={reading ? 'waiting' : 'idle'} size={170} />
          <div className="speech" style={{ marginTop: -4 }}>{reading ? (progress?.label ?? 'Leyendo tu ticket…') : 'Yo leo el ticket por ti. Ponlo derechito y con luz.'}</div>
          <div className="stack" style={{ marginTop: 18 }}>
            <button className="btn" disabled={reading} onClick={() => { appendMode.current = 'replace'; fileRef.current?.click(); }}>
              <Icon name="camera" size={22} /> {reading ? 'Leyendo…' : 'Tomar foto del ticket'}
            </button>
            <button className="btn secondary" disabled={reading} onClick={() => { appendMode.current = 'replace'; galleryRef.current?.click(); }}>
              <Icon name="share" /> {restaurant ? 'Subir foto o imagen del ticket' : 'Subir fotos de la galería'}
            </button>
            {restaurant && <p className="small muted" style={{ margin: 0 }}>¿Estás en la computadora? Arrastra aquí la foto o la imagen escaneada del ticket (también puedes subir varias partes).</p>}
            {progress && (
              <div className="progress" aria-label={progress.label}><div style={{ width: `${progress.pct}%` }} /></div>
            )}
            <div className="row" style={{ justifyContent: 'center', gap: 4 }}>
              <button className="btn ghost small" disabled={reading} onClick={() => setRows([{ name: '', quantity: 1, price: '' }])}><Icon name="edit" size={16} /> Capturar a mano</button>
              <button className="btn ghost small" disabled={reading} onClick={useDemoTicket}>Usar ticket de ejemplo</button>
            </div>
          </div>
          <p className="small muted" style={{ marginTop: 14 }}><b>¿Ticket largo?</b> Tómalo en partes, de arriba hacia abajo, encimando un poquito cada foto. Yo junto todo y quito lo repetido.</p>
          <div className="trust-row"><Icon name="lock" size={14} /> Las fotos se leen en tu celular; no se suben a ningún lado.</div>
        </section>
      )}

      {step === 2 && (
        <>
          {note && <p className="success small rise" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Icon name="check" size={18} /> {note}</p>}
          {printedTotal !== null && printedTotal !== subtotal && (
            <p className="notice small">
              El ticket dice {formatCents(printedTotal)} y la suma de platillos da {formatCents(subtotal)}. Revisa si falta o sobra algo.
            </p>
          )}

          <div className="receipt rise">
            <div className="row between" style={{ marginBottom: 6 }}>
              <strong style={{ fontFamily: 'var(--font-title)' }}>{restaurant ? restaurant.name : (title || 'Tu ticket')}</strong>
              <span className="small muted">{items.length} platillos</span>
            </div>
            <div className="photo-strip" aria-label="Fotos del ticket">
              {photos.map((ph, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <span key={ph.url} className="thumb"><img src={ph.url} alt={`Parte ${i + 1} del ticket`} /><b>{i + 1}</b></span>
              ))}
              <button className="thumb add" disabled={reading} onClick={() => { appendMode.current = 'append'; fileRef.current?.click(); }} aria-label="Agregar otra parte del ticket">
                <Icon name={reading ? 'clock' : 'plus'} size={20} /><span>{reading ? 'Leyendo' : photos.length ? 'Otra parte' : 'Foto'}</span>
              </button>
              {photos.length > 0 && (
                <button className="thumb add" disabled={reading} onClick={() => { appendMode.current = 'append'; galleryRef.current?.click(); }} aria-label="Agregar fotos desde la galería">
                  <Icon name="share" size={18} /><span>Galería</span>
                </button>
              )}
            </div>
            {progress && <div className="progress" style={{ margin: '0 0 10px' }} aria-label={progress.label}><div style={{ width: `${progress.pct}%` }} /></div>}
            {rows.length > 0 && <p className="small muted" style={{ margin: '4px 0 0' }}>Usa − y + si pidieron más de uno: así cada quien puede marcar solo los que se comió.</p>}
            {rows.map((r, i) => {
              const line = parsePesosToCents(r.price) ?? 0;
              return (
                <div className="edit-item" key={i}>
                  <div className="edit-row" style={{ margin: 0 }}>
                    <input aria-label="Platillo" placeholder="Platillo" value={r.name} onChange={(e) => update(i, { name: e.target.value })} />
                    <input aria-label={`Precio total de ${r.name || 'este platillo'}`} inputMode="decimal" placeholder="$0.00" value={r.price} onChange={(e) => update(i, { price: e.target.value })} style={{ textAlign: 'right' }} />
                    <button className="icon-btn" aria-label="Quitar platillo" onClick={() => setRows((rs) => rs.filter((_, k) => k !== i))}><Icon name="x" size={16} /></button>
                  </div>
                  <div className="qty-line">
                    <span className="qty" role="group" aria-label={`Cantidad de ${r.name || 'este platillo'}`}>
                      <button className="icon-btn" aria-label="Uno menos" disabled={r.quantity <= 1} onClick={() => setQty(i, r.quantity - 1)}><Icon name="minus" size={16} /></button>
                      <b aria-live="polite">{r.quantity}</b>
                      <button className="icon-btn" aria-label="Uno más" disabled={r.quantity >= 99} onClick={() => setQty(i, r.quantity + 1)}><Icon name="plus" size={16} /></button>
                    </span>
                    <span className="small muted">{r.quantity > 1 ? `${r.quantity} × ${formatCents(Math.round(line / r.quantity))} c/u` : 'pieza'}</span>
                  </div>
                </div>
              );
            })}
            <button className="btn ghost small" onClick={() => setRows((rs) => [...rs, { name: '', quantity: 1, price: '' }])}><Icon name="plus" size={16} /> Agregar platillo</button>
            <div className="dash" />
            {!restaurant && tipCents > 0 && (
              <>
                <div className="line small"><span className="muted">Subtotal</span><span>{formatCents(subtotal)}</span></div>
                <div className="line small"><span className="muted">Propina {tip}%</span><span>+ {formatCents(tipCents)}</span></div>
              </>
            )}
            <div className="line" style={{ alignItems: 'baseline' }}>
              <span style={{ fontWeight: 700 }}>{restaurant ? 'Consumo' : 'Total'}</span>
              <span style={{ fontFamily: 'var(--font-title)', fontWeight: 800, fontSize: '1.6rem' }}>{formatCents(restaurant ? subtotal : total)}</span>
            </div>
            {restaurant && <p className="small muted" style={{ margin: 0 }}>Cada comensal elige su propina al pagar.</p>}
          </div>

          {restaurant ? (
            <div className="card stack rise">
              <div>
                <label htmlFor="mesa">Mesa</label>
                <input id="mesa" placeholder="4" value={table} onChange={(e) => setTable(e.target.value.slice(0, 20))} />
              </div>
              <p className="small muted" style={{ margin: 0 }}>
                Cada comensal escanea el QR de su mesa, marca lo suyo, elige su propina y paga con CoDi directo a {restaurant.name}.
              </p>
            </div>
          ) : (
            <div className="card stack rise">
              <div>
                <label htmlFor="name">Tu nombre</label>
                <input id="name" placeholder="Yazmin" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div>
                <label htmlFor="title">¿Dónde fue? <span className="muted" style={{ fontWeight: 500 }}>(opcional)</span></label>
                <input id="title" placeholder="Tacos El Güero" value={title} onChange={(e) => setTitle(e.target.value)} />
              </div>
              <div>
                <label>Propina</label>
                <TipPicker value={tip} onChange={setTip} suggested={15} />
                <p className="small muted" style={{ marginTop: 6 }}>Se reparte según lo que consumió cada quien.</p>
                <HelpTip q="¿Cuánta propina se acostumbra?">
                  En México lo común es entre 10% y 15%, y en restaurantes de ciudad hasta 20% si el servicio fue muy bueno.
                  Es voluntaria: puedes elegir «Ninguna» u «Otra» y escribir el porcentaje que quieras.
                </HelpTip>
              </div>
              <div>
                <label>¿Cuándo pagas tú la cuenta?</label>
                <div className="seg" role="radiogroup" aria-label="Cuándo pagas la cuenta">
                  <button aria-pressed={organizerPays === 'before'} onClick={() => setOrganizerPays('before')}>
                    <Icon name="card" size={18} /><span><b>Ya pagué</b><small>y les cobro después</small></span>
                  </button>
                  <button aria-pressed={organizerPays === 'after'} onClick={() => setOrganizerPays('after')}>
                    <Icon name="clock" size={18} /><span><b>Al final</b><small>junto todo y pago</small></span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {error && <p className="error">{error}</p>}

      </HostGate>

      {rows.length > 0 && (
        <div className="sticky-bottom">
          <button className="btn" disabled={saving} onClick={create}>
            {saving ? 'Creando…' : restaurant ? `Abrir la mesa ${table}` : 'Crear y compartir con la mesa'} {!saving && <Icon name="arrow" />}
          </button>
          {missing && <p className={`small center ${nudge ? 'error' : 'muted'}`} role={nudge ? 'alert' : undefined} style={{ margin: '6px auto 0' }}>{missing}</p>}
        </div>
      )}
    </main>
  );
}
