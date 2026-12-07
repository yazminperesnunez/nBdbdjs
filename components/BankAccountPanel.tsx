'use client';

import { useEffect, useState } from 'react';
import { post } from '@/lib/client';
import { isValidClabe } from '@/lib/clabe';

interface Status { registered: boolean; status?: string; last4?: string | null; error?: string | null }

const LABEL: Record<string, string> = {
  PENDING: 'En validación con Banxico (hasta 5 días hábiles)',
  PROCESSING: 'En validación con Banxico (hasta 5 días hábiles)',
  ACTIVE: 'Activa: los pagos llegan directo a tu cuenta',
  ERROR: 'Banxico la rechazó',
};

/** El organizador registra su CLABE para que los cobros CoDi lleguen directo a su cuenta. */
export default function BankAccountPanel({ vaquitaId, adminToken }: { vaquitaId: string; adminToken: string }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [clabe, setClabe] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/vaquitas/${vaquitaId}/bank-account`, { headers: { 'x-admin-token': adminToken }, cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { registered: false }))
      .then(setStatus)
      .catch(() => setStatus({ registered: false }));
  }, [vaquitaId, adminToken]);

  async function save() {
    setBusy(true); setError(null);
    try {
      setStatus(await post<Status>(`/api/vaquitas/${vaquitaId}/bank-account`, { adminToken, clabe, name }));
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  if (status?.registered) {
    return (
      <p className="small muted center">
        Cuenta para recibir ····{status.last4}: {LABEL[status.status ?? ''] ?? status.status}
        {status.error ? ` (${status.error})` : ''}
      </p>
    );
  }

  return (
    <details className="card">
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>¿A qué cuenta te llega el dinero?</summary>
      <div className="stack" style={{ marginTop: 12 }}>
        <p className="small muted">Registra tu CLABE una sola vez. Banxico la valida en hasta 5 días hábiles; mientras tanto se usa la cuenta configurada en la app.</p>
        <input inputMode="numeric" placeholder="CLABE (18 dígitos)" value={clabe} onChange={(e) => setClabe(e.target.value.replace(/\D/g, '').slice(0, 18))} />
        {clabe.length === 18 && !isValidClabe(clabe) && <p className="error">Esa CLABE no es válida.</p>}
        <input placeholder="Nombre del titular" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn secondary" disabled={busy || !isValidClabe(clabe) || !name.trim()} onClick={save}>Guardar cuenta</button>
        {error && <p className="error">{error}</p>}
      </div>
    </details>
  );
}
