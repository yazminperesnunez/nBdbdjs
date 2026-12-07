'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { dayLabel, readHistory, withLabel, type HistoryEntry } from '@/lib/history';
import { formatCents } from '@/lib/money';
import Icon, { AvatarStack } from './Icon';

/** "Tus últimas cuentas": vuelve a abrirlas con un toque (solo en este celular). */
export default function RecentTables() {
  const [list, setList] = useState<HistoryEntry[]>([]);
  useEffect(() => { setList(readHistory().slice(0, 5)); }, []);
  if (list.length === 0) return null;
  return (
    <>
      <p className="section-title">Tus últimas cuentas</p>
      <div className="card" style={{ padding: '6px 14px', marginTop: 0 }}>
        <ul className="people" style={{ margin: 0 }}>
          {list.map((h) => (
            <li key={h.id}>
              <Link href={`/v/${h.id}`} className="row" style={{ textDecoration: 'none', color: 'var(--ink)', minWidth: 0, gap: 12, flex: 1 }}>
                <span className="ico-chip"><Icon name={h.kind === 'renta' ? 'home' : h.mode === 'restaurant' ? 'store' : 'receipt'} size={18} /></span>
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.title}</span>
                  <span className="small muted">{dayLabel(h.at)}{withLabel(h.with)}</span>
                </span>
              </Link>
              <span className="row" style={{ gap: 8 }}>
                {h.with.length > 0 && <AvatarStack names={h.with} size={24} max={3} />}
                {h.myCents !== null && h.myCents > 0 && <strong className="small">{formatCents(h.myCents)}</strong>}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
