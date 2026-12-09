'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ApiError, adminKey, creds, getJson, meKey, meTokenKey, post, rememberMe, seriesAdminKey, seriesNameKey, store } from '@/lib/client';
import { formatCents } from '@/lib/money';
import { computeLockShare, splitBill } from '@/lib/split';
import { newlyPaid, playCoin, playQuack, unlockAudio, vibrate } from '@/lib/notify';
import { isPunctual, tableTips } from '@/lib/quack';
import { saveHistory } from '@/lib/history';
import PaidCelebration from './PaidCelebration';
import Icon, { Avatar, AvatarStack } from './Icon';
import Duck3D from './Duck3D';
import type { Claim, Item, Participant, Bill } from '@/lib/types';
import ProgressCard from './ProgressCard';
import TipPicker from './TipPicker';
import ItemPicker from './ItemPicker';
import PayPanel from './PayPanel';
import ShareCard from './ShareCard';
import ReceivingPanel from './ReceivingPanel';
import CompleteCard from './CompleteCard';
import ComprobanteCard from './ComprobanteCard';
import { RentAdminCard, RentRoommateInfo } from './RentCard';

interface Data { bill: Bill; items: Item[]; participants: Participant[]; claims: Claim[] }

type SettleMethod = 'efectivo' | 'tarjeta' | 'transferencia' | 'otro';
const SETTLE_LABEL: Record<SettleMethod, string> = { efectivo: '💵 Efectivo', tarjeta: '💳 Tarjeta', transferencia: '🏦 Transferencia', otro: '✏️ Otro' };
const SETTLE_TEXT: Record<string, string> = { efectivo: 'en efectivo', tarjeta: 'con tarjeta', transferencia: 'por transferencia', otro: 'por fuera' };

export default function BillView({ id }: { id: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [me, setMe] = useState<string | null>(null);
  const [admin, setAdmin] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Array<{ key: string; text: string }>>([]);
  const prevParticipants = useRef<Participant[] | null>(null);
  const prevMyStatus = useRef<string | null>(null);
  const [justPaid, setJustPaid] = useState(false);
  const [monthlyDay, setMonthlyDay] = useState<number | null>(null);
  const [coverId, setCoverId] = useState<string | null>(null);   // "Yo pago lo de…"
  const [cashAsk, setCashAsk] = useState<string | null>(null);   // "Lo cobré por fuera": elegir cómo y confirmar
  const [cashMethod, setCashMethod] = useState<SettleMethod | null>(null);
  const [cashBusy, setCashBusy] = useState(false);
  const [cashError, setCashError] = useState<string | null>(null);

  const claiming = useRef(false);

  /** "Soy yo": reclama un lugar creado por el organizador (renta) y guarda el token en este celular. */
  const claim = useCallback(async (participantId: string, silent = false): Promise<boolean> => {
    if (claiming.current) return false;
    claiming.current = true;
    try {
      const r = await post<{ participantId: string; participantToken: string }>(`/api/bills/${id}/participants/${participantId}/claim`, {}, creds(id));
      rememberMe(id, r.participantId, r.participantToken);
      setMe(r.participantId);
      return true;
    } catch (e) {
      if (!silent) window.alert((e as Error).message);
      if (e instanceof ApiError && e.status === 409 && store.get(meKey(id)) === participantId) { store.remove(meKey(id)); setMe(null); }
      return false;
    } finally { claiming.current = false; }
  }, [id]);

  const load = useCallback(async () => {
    let d: Data;
    try {
      // Todo pasa por nuestra API (ya no hay lectura pública de la base).
      d = await getJson<Data>(`/api/bills/${id}/state`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setNotFound(true);
      return;
    }
    // Renta mensual: el organizador entra a cualquier mes con su mismo token, y cada roomie
    // queda reconocido por su nombre en los meses siguientes (reclamando su lugar del mes).
    const series = d.bill.series_id;
    if (series) {
      const seriesAdmin = store.get(seriesAdminKey(series));
      if (seriesAdmin && !store.get(adminKey(id))) { store.set(adminKey(id), seriesAdmin); setAdmin(seriesAdmin); }
      const myName = store.get(seriesNameKey(series));
      if (myName && !store.get(meKey(id))) {
        const match = d.participants.find((x) => x.name === myName && !x.is_organizer);
        if (match && !match.claimed) void claim(match.id, true);
      }
    }
    // Versión anterior (sin token): si mi lugar sigue libre, lo reclamo; si no, olvido ese "yo".
    const savedMe = store.get(meKey(id));
    if (savedMe && !store.get(meTokenKey(id))) {
      const p = d.participants.find((x) => x.id === savedMe);
      if (p && !p.claimed) void claim(p.id, true);
      else if (!store.get(adminKey(id))) { store.remove(meKey(id)); setMe(null); }
    }
    setData(d);
  }, [id, claim]);

  useEffect(() => {
    setMe(store.get(meKey(id)));
    setAdmin(store.get(adminKey(id)));
    load();
    // Se actualiza solo cada 3 s mientras la pantalla está visible (alguien se une, marca o paga).
    const tick = () => { if (document.visibilityState === 'visible') load(); };
    const timer = setInterval(tick, 3_000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [id, load]);

  // Día de cobro de la renta mensual (para ofrecer "cóbrame automático" al pagar).
  const seriesId = data?.bill.series_id ?? null;
  const firstParticipant = data?.participants.find((p) => !p.is_organizer)?.id ?? null;
  useEffect(() => {
    if (!seriesId) return;
    const pid = me ?? firstParticipant;
    if (!pid) return;
    fetch(`/api/bills/${id}/rent?participantId=${encodeURIComponent(pid)}`, { headers: creds(id), cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { dayOfMonth?: number; active?: boolean } | null) => setMonthlyDay(j?.active ? j.dayOfMonth ?? null : null))
      .catch(() => setMonthlyDay(null));
  }, [id, seriesId, me, firstParticipant]);

  // Avisos en vivo para el organizador: "💸 Ana te pagó $412" (solo cambios, nunca en la primera carga).
  useEffect(() => {
    if (!data) return;
    const changes = admin ? newlyPaid(prevParticipants.current, data.participants) : [];
    prevParticipants.current = data.participants;
    if (changes.length === 0) return;
    const added = changes.map((c) => ({ key: `${c.id}-${Date.now()}`, text: `${c.name} te pagó ${formatCents(c.amountCents)}` }));
    setToasts((t) => [...t, ...added]);
    playCoin();
    vibrate(100);
    for (const a of added) setTimeout(() => setToasts((t) => t.filter((x) => x.key !== a.key)), 4000);
  }, [data, admin]);

  // Micro-recompensa: cuando MI pago acaba de confirmarse → pato animado + vibración + "quack".
  // Y memoria social: guardamos esta cuenta en el historial de este celular.
  useEffect(() => {
    if (!data) return;
    const mineNow = data.participants.find((p) => p.id === me);
    const before = prevMyStatus.current;
    prevMyStatus.current = mineNow?.status ?? null;
    if (mineNow && mineNow.status === 'paid' && before !== null && before !== 'paid') {
      setJustPaid(true); playQuack(); vibrate(150);
    }
    if (mineNow || admin) {
      saveHistory({
        id, title: data.bill.title, at: data.bill.created_at, kind: data.bill.kind, mode: data.bill.mode,
        with: data.participants.filter((p) => p.id !== me && !(admin && p.is_organizer)).map((p) => p.name).slice(0, 6),
        myCents: mineNow && !mineNow.is_organizer ? mineNow.amount_cents : null,
      });
    }
  }, [data, me, admin, id]);

  // El navegador solo deja sonar audio después de un toque del usuario.
  useEffect(() => {
    const onFirstTouch = () => unlockAudio();
    window.addEventListener('pointerdown', onFirstTouch, { once: true });
    return () => window.removeEventListener('pointerdown', onFirstTouch);
  }, []);

  const rememberSeriesName = (participantId: string) => {
    const series = data?.bill.series_id;
    const name = data?.participants.find((p) => p.id === participantId)?.name;
    if (series && name) store.set(seriesNameKey(series), name);
  };
  /** Se unió con su nombre: el servidor ya le dio su token. */
  const joined = (participantId: string, token: string) => { rememberMe(id, participantId, token); setMe(participantId); };
  /** Tocó su nombre en "¿Quién eres?": reclama ese lugar. */
  const chooseMe = async (participantId: string) => {
    if (await claim(participantId)) { rememberSeriesName(participantId); load(); }
  };

  if (notFound) {
    return <main className="center"><h1>No encontramos este cobro</h1><Link href="/" className="btn">Ir al inicio</Link></main>;
  }
  if (!data) {
    return (
      <main aria-busy="true">
        <div className="skeleton" style={{ height: 14, width: '40%', marginTop: 8 }} />
        <div className="skeleton" style={{ height: 34, width: '70%', margin: '12px 0 18px' }} />
        <div className="skeleton" style={{ height: 120, borderRadius: 18 }} />
        <div className="skeleton" style={{ height: 64, borderRadius: 14, marginTop: 12 }} />
        <div className="skeleton" style={{ height: 64, borderRadius: 14, marginTop: 10 }} />
      </main>
    );
  }

  const { bill, items, participants, claims } = data;
  const mine = participants.find((p) => p.id === me) ?? null;
  const isAdmin = Boolean(admin);
  const dueOf = (p: Participant) => (p.amount_cents ?? 0) - (p.paid_cents ?? 0);
  // Solo partes ya fijas: cuenta cerrada, o restaurante con la parte congelada.
  const canSettle = (p: Participant) => bill.status !== 'complete' && !p.is_organizer && p.status !== 'paid' && dueOf(p) > 0
    && (bill.status === 'collecting' || (bill.status === 'selecting' && Boolean(p.locked_at)));
  const coverTarget = coverId ? participants.find((p) => p.id === coverId && canSettle(p)) ?? null : null;

  async function settleCash(p: Participant) {
    setCashBusy(true); setCashError(null);
    try {
      await post(`/api/bills/${id}/participants/${p.id}/settle`, { method: cashMethod }, creds(id));
      setCashAsk(null); setCashMethod(null);
      await load();
    } catch (e) { setCashError((e as Error).message); } finally { setCashBusy(false); }
  }

  return (
    <main>
      {toasts.length > 0 && (
        <div className="toasts" role="status" aria-live="polite">
          {toasts.map((t) => <div key={t.key} className="toast">{t.text}</div>)}
        </div>
      )}
      <div className="row between" style={{ marginTop: 4 }}>
        <p className="small muted row" style={{ margin: 0, gap: 6 }}>
          <Icon name={bill.mode === 'restaurant' ? 'store' : bill.kind === 'renta' ? 'home' : 'receipt'} size={16} />
          {bill.mode === 'restaurant' ? `${bill.organizer_name} · pagas directo al restaurante` : `${bill.kind === 'renta' ? 'Renta' : 'Cuenta'} · organiza ${bill.organizer_name}`}
        </p>
        <AvatarStack names={participants.map((p) => p.name)} size={26} max={4} />
      </div>
      <h1 style={{ fontSize: '1.9rem' }}>{bill.title}</h1>
      {isAdmin && (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', margin: '-2px 0 10px' }}>
          <p className="pill ok" style={{ margin: 0 }}><Icon name="shield" size={14} /> Tú organizas esta cuenta</p>
          {bill.mode === 'restaurant' && <Link className="pill" href="/restaurante" style={{ textDecoration: 'none' }}><Icon name="back" size={14} /> Panel de mesas</Link>}
        </div>
      )}

      <ProgressCard bill={bill} items={items} participants={participants} claims={claims} isAdmin={isAdmin} />

      {bill.status === 'complete' && <CompleteCard bill={bill} participants={participants} isAdmin={isAdmin} />}

      {isAdmin && bill.status === 'selecting' && <ShareCard bill={bill} />}

      {bill.status === 'selecting' && (
        <Selecting
          bill={bill} items={items} participants={participants} claims={claims}
          mine={mine} adminToken={admin} onJoined={joined} reload={load} justPaid={justPaid}
        />
      )}

      {bill.status === 'collecting' && (
        <>
          {!mine && !isAdmin && <WhoAreYou participants={participants} onChoose={chooseMe} />}
          {mine && !mine.is_organizer && mine.status !== 'paid' && (
            <PayPanel billId={id} participant={mine} monthlyDay={bill.series_id ? monthlyDay : null} />
          )}
          {mine && !mine.is_organizer && bill.series_id && <RentRoommateInfo billId={id} participantId={mine.id} />}
          {mine && !mine.is_organizer && mine.status === 'paid' && (
            <>
              <PaidCelebration amountCents={mine.amount_cents ?? 0} fresh={justPaid} punctual={isPunctual(mine, bill.closed_at)} />
              <div className="center"><ComprobanteCard billId={id} participantId={mine.id} /></div>
            </>
          )}
        </>
      )}

      {isAdmin && bill.series_id && <RentAdminCard billId={id} adminToken={admin!} currentId={id} />}

      {isAdmin && bill.status !== 'complete' && (
        <>
          {bill.status !== 'selecting' && <ShareCard bill={bill} />}
          <ReceivingPanel billId={id} adminToken={admin!} />
        </>
      )}

      <div className="card">
        <h2>Quiénes <span className="muted small" style={{ fontWeight: 500 }}>· {participants.length}</span></h2>
        <ul className="people">
          {participants.map((p) => (
            <li key={p.id} style={{ flexWrap: 'wrap' }}>
              <span className="row" style={{ gap: 10 }}><Avatar name={p.name} size={32} /><span>{p.name}{p.id === me ? ' (tú)' : ''}{p.is_organizer ? <span className="muted small"> · organiza</span> : ''}</span></span>
              <span className="row">
                {p.amount_cents !== null && <span className="small">{formatCents(p.amount_cents)}</span>}
                {isPunctual(p, bill.closed_at) && <span className="badge punctual" title="Pagó en menos de 10 minutos">⏱️ Puntual</span>}
                {(bill.status !== 'selecting' || p.locked_at) && (
                  <span className={`badge ${p.status}`}>{p.status === 'paid' ? '✓ pagó' : p.status === 'charging' ? 'pagando…' : 'pendiente'}</span>
                )}
              </span>
              {p.status === 'paid' && (p.covered_by_name || p.settled_cash_at) && (
                <div className="small muted" style={{ width: '100%', textAlign: 'right' }}>
                  {p.settled_cash_at ? `🧾 Se cobró ${SETTLE_TEXT[p.settled_method ?? 'efectivo'] ?? 'por fuera'}` : `💛 Lo pagó ${p.covered_by_name}`}
                </div>
              )}
              {canSettle(p) && (mine && mine.id !== p.id || isAdmin) && coverId !== p.id && (
                <div className="row" style={{ width: '100%', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                  {mine && mine.id !== p.id && (
                    <button className="btn secondary small-btn" onClick={() => { setCoverId(p.id); setCashAsk(null); }}>
                      💛 Yo pago lo de {p.name} ({formatCents(dueOf(p))})
                    </button>
                  )}
                  {isAdmin && cashAsk !== p.id && (
                    <button className="btn ghost small-btn" onClick={() => { setCashAsk(p.id); setCashMethod(null); setCashError(null); }}>🧾 Lo cobré por fuera</button>
                  )}
                </div>
              )}
              {isAdmin && cashAsk === p.id && canSettle(p) && (
                <div className="notice small" style={{ width: '100%', marginTop: 6 }}>
                  <p style={{ margin: '0 0 8px' }}>¿Cómo te pagó {p.name} sus {formatCents(dueOf(p))}?</p>
                  <div className="chips" role="radiogroup" aria-label="Cómo te pagó" style={{ marginBottom: 8 }}>
                    {(Object.keys(SETTLE_LABEL) as SettleMethod[]).map((m) => (
                      <button key={m} className="chip" aria-pressed={cashMethod === m} onClick={() => setCashMethod(m)}>{SETTLE_LABEL[m]}</button>
                    ))}
                  </div>
                  <p className="muted" style={{ margin: '0 0 8px' }}>Su parte quedará pagada y ya no se le cobrará por CoDi.</p>
                  <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
                    <button className="btn ghost small-btn" disabled={cashBusy} onClick={() => setCashAsk(null)}>Cancelar</button>
                    <button className="btn small-btn" disabled={cashBusy || !cashMethod} onClick={() => settleCash(p)}>{cashBusy ? 'Guardando…' : 'Sí, ya lo cobré'}</button>
                  </div>
                  {cashError && <p className="error" style={{ margin: '8px 0 0' }}>{cashError}</p>}
                </div>
              )}
              {coverTarget && coverTarget.id === p.id && mine && (
                <div style={{ width: '100%', marginTop: 8 }}>
                  <PayPanel billId={id} participant={mine} forTarget={coverTarget} onCancel={() => setCoverId(null)} />
                </div>
              )}
              {isAdmin && bill.status === 'collecting' && !p.is_organizer && p.status !== 'paid' && (p.amount_cents ?? 0) > 0 && (
                <div style={{ width: '100%', textAlign: 'right' }}>
                  <a className="small" target="_blank" rel="noreferrer"
                    href={`https://wa.me/?text=${encodeURIComponent(`${p.name}, te toca poner ${formatCents((p.amount_cents ?? 0) - (p.paid_cents ?? 0))} de ${bill.title} 🦆 Liquida aquí en 10 seg sin hacerte pato: ${typeof window !== 'undefined' ? window.location.origin : ''}/v/${id}`)}`}>
                    <span className="row" style={{ gap: 4, justifyContent: 'flex-end' }}><Icon name="chat" size={15} /> Recordarle por WhatsApp</span>
                  </a>
                </div>
              )}
              {p.status === 'paid' && !p.is_organizer && (isAdmin || p.id === me) && (
                <div style={{ width: '100%', textAlign: 'right' }}><ComprobanteCard billId={id} participantId={p.id} label="Comprobante" /></div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}

function Selecting({ bill, items, participants, claims, mine, adminToken, onJoined, reload, justPaid }: {
  bill: Bill; items: Item[]; participants: Participant[]; claims: Claim[];
  mine: Participant | null; adminToken: string | null; onJoined: (id: string, token: string) => void; reload: () => void; justPaid: boolean;
}) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [policy, setPolicy] = useState<'split_equally' | 'organizer' | 'assign'>('split_equally');
  const [assignTo, setAssignTo] = useState('');
  const restaurant = bill.mode === 'restaurant';
  const [myTip, setMyTip] = useState(15); // restaurante: propina voluntaria; 15% preseleccionada (se puede cambiar o quitar)
  const tips = useMemo(() => tableTips(participants, claims), [participants, claims]);
  const tipSocial = tips.people === 0 ? null
    : `En tu mesa: ${Object.entries(tips.counts).sort((a, b) => b[1] - a[1]).map(([pct, n]) => `${n} ${Number(pct) === 0 ? 'sin propina' : `dejó${n > 1 ? 'ron' : ''} ${pct}%`}`).join(' · ')}`;

  const splitItems = useMemo(() => items.map((i) => ({ id: i.id, lineTotalCents: i.line_total_cents })), [items]);
  const splitClaims = useMemo(() => claims.map((c) => ({
    participantId: c.participant_id, itemId: c.item_id, weight: Number(c.weight), lockedCents: c.locked_cents ?? null,
  })), [claims]);
  const lockedIds = useMemo(() => participants.filter((p) => p.locked_at).map((p) => p.id), [participants]);

  const estimate = useMemo(() => {
    const lockedAmounts: Record<string, number> = {};
    for (const p of participants) if (p.locked_at) lockedAmounts[p.id] = p.amount_cents ?? 0;
    return splitBill({
      items: splitItems,
      claims: splitClaims,
      participantIds: participants.map((p) => p.id),
      tipPercent: Number(bill.tip_percent),
      organizerId: participants.find((p) => p.is_organizer)?.id,
      lockedAmounts,
    });
  }, [splitItems, splitClaims, participants, bill.tip_percent]);

  // Lo que pagaría si congela AHORA ("Ya terminé, pagar mi parte")
  const lockPreview = useMemo(() => {
    if (!mine || mine.is_organizer || mine.locked_at) return null;
    try {
      return computeLockShare({ items: splitItems, claims: splitClaims, participantId: mine.id, tipPercent: restaurant ? myTip : Number(bill.tip_percent), lockedParticipantIds: lockedIds });
    } catch { return null; }
  }, [mine, splitItems, splitClaims, bill.tip_percent, lockedIds, restaurant, myTip]);

  async function lockMine() {
    if (!mine || !lockPreview) return;
    if (!window.confirm(`¿Ya terminaste? Tu parte queda fija en ${formatCents(lockPreview.totalCents)} y ya no podrás cambiar tus platillos.`)) return;
    setBusy(true); setError(null);
    try {
      await post(`/api/bills/${bill.id}/participants/${mine.id}/lock`, restaurant ? { tipPercent: myTip } : {}, creds(bill.id));
      reload();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function join() {
    setBusy(true); setError(null);
    try {
      const r = await post<{ participantId: string; participantToken: string }>(`/api/bills/${bill.id}/participants`, { name });
      onJoined(r.participantId, r.participantToken);
      reload();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function close(mode: 'items' | 'equal') {
    const unclaimedPolicy = mode === 'items' && estimate.unclaimedCents > 0 ? policy : 'split_equally';
    if (unclaimedPolicy === 'assign' && !assignTo) { setError('Elige a quién asignarle los platillos sin dueño.'); return; }
    const msg = mode === 'equal' ? '¿Dividir parejo entre todos y empezar a cobrar?' : '¿Cerrar la cuenta y empezar a cobrar?';
    if (!window.confirm(msg)) return;
    setBusy(true); setError(null);
    try {
      await post(`/api/bills/${bill.id}/close`, { adminToken, mode, unclaimedPolicy, assignTo: unclaimedPolicy === 'assign' ? assignTo : undefined });
      reload();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  // Restaurante: el mesero (admin) no es comensal: ve la mesa y puede cerrarla.
  const staff = restaurant && Boolean(adminToken) && !mine;

  if (!mine && !staff) {
    return (
      <div className="card stack center rise">
        <Duck3D mood="idle" size={140} />
        <h2 style={{ margin: 0 }}>¿Cómo te llamas?</h2>
        <p className="small muted" style={{ margin: 0 }}>Para que la mesa sepa qué marcaste tú.</p>
        <input placeholder="Tu nombre" value={name} autoComplete="given-name" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && join()} />
        <button className="btn" disabled={busy || !name.trim()} onClick={join}>Entrar a la mesa <Icon name="arrow" /></button>
        {error && <p className="error">{error}</p>}
      </div>
    );
  }

  const myShare = mine ? estimate.shares.find((s) => s.participantId === mine.id) : undefined;
  const iLocked = Boolean(mine?.locked_at);
  return (
    <>
      {staff && <StaffTable items={items} participants={participants} claims={claims} tableLabel={bill.table_label} unclaimedCents={estimate.unclaimedCents} />}
      {mine && iLocked && mine.status !== 'paid' && (
        <>
          <p className="small muted center">Congelaste tu parte. Págala ahora; los demás siguen eligiendo.</p>
          <PayPanel billId={bill.id} participant={mine} />
        </>
      )}
      {mine && iLocked && mine.status === 'paid' && (
        <>
          <PaidCelebration amountCents={mine.amount_cents ?? 0} fresh={justPaid} punctual={isPunctual(mine, bill.closed_at)} />
          <div className="center"><ComprobanteCard billId={bill.id} participantId={mine.id} /></div>
        </>
      )}

      {mine && <ItemPicker billId={bill.id} items={items} participants={participants} claims={claims} me={mine} onChange={reload} readOnly={iLocked} />}


      {adminToken && (
        <div className="card stack">
          <h2>{restaurant ? '¿Cerrar la mesa?' : '¿Ya marcaron todos?'}</h2>
          {restaurant && <p className="small muted" style={{ margin: 0 }}>Si todos pagan su parte, la mesa se cierra sola. Ciérrala tú solo si alguien no ha pagado.</p>}
          {estimate.unclaimedCents > 0 && (
            <div className="stack">
              <p className="notice" style={{ margin: 0 }}>Faltan por marcar {formatCents(estimate.unclaimedCents)}: al cerrar decides qué hacer con eso.</p>
              <details>
                <summary className="small muted" style={{ cursor: 'pointer' }}>Ver platillos sin dueño ({estimate.unclaimedItems.length})</summary>
                <ul className="people small" style={{ marginTop: 0 }}>
                  {estimate.unclaimedItems.map((u) => (
                    <li key={u.itemId}><span>{items.find((i) => i.id === u.itemId)?.name ?? 'Platillo'}</span><strong>{formatCents(u.cents)}</strong></li>
                  ))}
                </ul>
              </details>
              <div className="chips" role="radiogroup" aria-label="Platillos sin dueño">
                <button className="chip" aria-pressed={policy === 'split_equally'} onClick={() => setPolicy('split_equally')}>Repartir entre los que faltan</button>
                {!restaurant && <button className="chip" aria-pressed={policy === 'organizer'} onClick={() => setPolicy('organizer')}>Me lo quedo yo</button>}
                <button className="chip" aria-pressed={policy === 'assign'} onClick={() => setPolicy('assign')}>Asignar a…</button>
              </div>
              {policy === 'assign' && (
                <select aria-label="Asignar a" value={assignTo} onChange={(e) => setAssignTo(e.target.value)}>
                  <option value="">Elige a alguien</option>
                  {participants.filter((p) => !p.locked_at).map((p) => (
                    <option key={p.id} value={p.id}>{p.name}{p.is_organizer ? ' (yo)' : ''}</option>
                  ))}
                </select>
              )}
            </div>
          )}
          <button className="btn" disabled={busy || participants.length < (restaurant ? 1 : 2)} onClick={() => close('items')}>
            {restaurant ? 'Cerrar mesa y cobrar lo que falta' : 'Cerrar y cobrar a cada quien lo suyo'}
          </button>
          <button className="btn secondary" disabled={busy || participants.length < (restaurant ? 1 : 2)} onClick={() => close('equal')}>
            {restaurant ? 'Repartir lo que falta parejo' : 'Mejor dividir parejo'}
          </button>
          {participants.length < (restaurant ? 1 : 2) && (
            <p className="small muted center">{restaurant ? 'Que los comensales escaneen el QR de la mesa.' : 'Comparte el QR para que se unan tus amigos.'}</p>
          )}
          {error && <p className="error">{error}</p>}
        </div>
      )}

      {!adminToken && error && <p className="error center">{error}</p>}

      {mine && !iLocked && (
        <div className="sticky-bottom">
          {restaurant && lockPreview && lockPreview.portions.length > 0 && (
            <div className="card" style={{ margin: '0 0 8px', padding: 10 }}>
              <div className="row between small">
                <span className="muted">Propina para el restaurante (voluntaria)</span>
              </div>
              <div style={{ marginTop: 6 }}><TipPicker value={myTip} onChange={setMyTip} label="Propina para el restaurante" suggested={15} popular={tips.top !== null && [0, 10, 15, 20].includes(tips.top) && tips.people >= 2 ? tips.top : null} social={tipSocial} /></div>
              {lockPreview.tipCents > 0 && (
                <p className="small muted" style={{ margin: '8px 0 0' }}>
                  Tu consumo {formatCents(lockPreview.subtotalCents)} + propina {formatCents(lockPreview.tipCents)} = <strong>{formatCents(lockPreview.totalCents)}</strong>
                </p>
              )}
            </div>
          )}
          {!restaurant && lockPreview && !mine.is_organizer && lockPreview.tipCents > 0 && lockPreview.portions.length > 0 && (
            <p className="small muted center" style={{ margin: '0 auto 6px' }}>
              Tu consumo {formatCents(lockPreview.subtotalCents)} + propina {Number(bill.tip_percent)}% {formatCents(lockPreview.tipCents)} = {formatCents(lockPreview.totalCents)}
            </p>
          )}
          {lockPreview && !mine.is_organizer ? (
            <button className="btn" disabled={busy || lockPreview.portions.length === 0 || lockPreview.totalCents === 0} onClick={lockMine}>
              {lockPreview.portions.length === 0 ? 'Marca lo que pediste' : `Ya terminé, pagar mi parte · ${formatCents(lockPreview.totalCents)}`}
            </button>
          ) : (
            <div className="card row between" style={{ margin: 0 }}>
              <span className="muted">
                Tu parte estimada
                {myShare && myShare.tipCents > 0 && <span className="small" style={{ display: 'block' }}>{formatCents(myShare.subtotalCents)} + propina {formatCents(myShare.tipCents)}</span>}
              </span>
              <strong style={{ fontSize: '1.4rem' }}>{formatCents(myShare?.totalCents ?? 0)}</strong>
            </div>
          )}
        </div>
      )}
    </>
  );
}

function WhoAreYou({ participants, onChoose }: { participants: Participant[]; onChoose: (id: string) => void }) {
  const pending = participants.filter((p) => !p.is_organizer && p.status !== 'paid');
  if (pending.length === 0) return null;
  return (
    <div className="card stack">
      <h2>¿Quién eres?</h2>
      {pending.map((p) => (
        <button key={p.id} className="action" disabled={p.claimed} onClick={() => onChoose(p.id)} style={p.claimed ? { opacity: 0.55 } : undefined}>
          <Avatar name={p.name} size={40} />
          <span><span className="t">{p.name}</span><span className="d">{p.claimed ? 'Ya entró desde su celular' : `Le toca ${formatCents(p.amount_cents ?? 0)}`}</span></span>
          {!p.claimed && <Icon name="chevron" className="go" />}
        </button>
      ))}
    </div>
  );
}

/** Restaurante: lo que ve el mesero en su celular, quién marcó y quién ya pagó cada platillo. */
function StaffTable({ items, participants, claims, tableLabel, unclaimedCents }: {
  items: Item[]; participants: Participant[]; claims: Claim[]; tableLabel: string | null; unclaimedCents: number;
}) {
  const nameOf = (id: string) => participants.find((p) => p.id === id)?.name ?? '¿?';
  const paid = (id: string) => participants.find((p) => p.id === id)?.status === 'paid';
  // Aviso para el mesero: cuánto de la cuenta falta por cobrar y cuánto nadie ha marcado.
  const billCents = items.reduce((a, i) => a + i.line_total_cents, 0);
  const paidCents = claims.filter((c) => paid(c.participant_id)).reduce((a, c) => a + (c.locked_cents ?? 0), 0);
  const missing = Math.max(0, billCents - paidCents);
  const someonePaid = participants.some((p) => p.status === 'paid');
  return (
    <div className="card">
      {missing > 0 && (someonePaid || unclaimedCents > 0) && (
        <p className="notice" role="status" style={{ marginTop: 0 }}>
          <strong>Mesa {tableLabel ?? ''}: faltan {formatCents(missing)} por pagar</strong>
          {unclaimedCents > 0 ? ` · ${formatCents(unclaimedCents)} sin asignar (nadie lo ha marcado)` : ''}
        </p>
      )}
      <h2>Platillos de la mesa</h2>
      <ul className="people small">
        {items.map((i) => {
          const cs = claims.filter((c) => c.item_id === i.id);
          const covered = cs.reduce((a, c) => a + (c.locked_cents ?? 0), 0);
          return (
            <li key={i.id} style={{ flexWrap: 'wrap' }}>
              <span>{i.quantity > 1 ? `${i.quantity}× ` : ''}{i.name}</span>
              <strong>{formatCents(i.line_total_cents)}</strong>
              <span className="who" style={{ width: '100%' }}>
                {cs.length === 0 ? 'Nadie lo ha marcado' : cs.map((c) => `${nameOf(c.participant_id)}${paid(c.participant_id) ? ' ✓' : ''}`).join(', ')}
                {covered > 0 && covered < i.line_total_cents ? ` · pagado ${formatCents(covered)}` : covered >= i.line_total_cents ? ' · pagado' : ''}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
