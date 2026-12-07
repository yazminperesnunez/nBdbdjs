'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { dayLabel, readHistory, withLabel, type HistoryEntry } from '@/lib/history';
import { formatCents } from '@/lib/money';

/** "Tus últimas cuentas": vuelve a abrirlas con un toque (solo en este celular). */
export default function RecentTables() {
  const [list, setList] = useState<HistoryEntry[]>([]);
  useEffect(() => { setList(readHistory().slice(0, 5)); }, []);
  if (list.length === 0) return null;
  return (
    <div className="card">
      <h2>Tus últimas cuentas</h2>
      <ul className="people">
        {list.map((h) => (
          <li key={h.id}>
            <Link href={`/v/${h.id}`} style={{ textDecoration: 'none', color: 'var(--ink)', minWidth: 0 }}>
              <span style={{ display: 'block', fontWeight: 600 }}>{h.kind === 'renta' ? '🏠' : h.mode === 'restaurant' ? '🍽️' : '🧾'} {h.title}</span>
              <span className="small muted">{dayLabel(h.at)}{withLabel(h.with)}</span>
            </Link>
            {h.myCents !== null && h.myCents > 0 && <strong className="small">{formatCents(h.myCents)}</strong>}
          </li>
        ))}
      </ul>
    </div>
  );
}
