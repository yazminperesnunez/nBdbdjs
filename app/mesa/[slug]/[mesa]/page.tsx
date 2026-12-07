import { redirect } from 'next/navigation';
import { DuckMark } from '@/components/Logo';
import Link from 'next/link';
import { db } from '@/lib/supabase-server';

export const dynamic = 'force-dynamic';

/**
 * QR fijo pegado en la mesa: siempre abre la cuenta abierta de esa mesa.
 * /mesa/tacos-el-guero-x7k2/4 → /v/<id de la cuenta abierta de la mesa 4>
 */
export default async function Mesa({ params }: { params: Promise<{ slug: string; mesa: string }> }) {
  const { slug, mesa } = await params;
  const table = decodeURIComponent(mesa).slice(0, 20);

  const { data: host } = await db().from('hosts').select('id, name').eq('slug', slug).eq('kind', 'restaurant').maybeSingle();
  if (!host) {
    return <main className="center" style={{ paddingTop: 60 }}><h1>No encontramos este restaurante</h1><Link className="btn" href="/">Ir al inicio</Link></main>;
  }

  const { data: open } = await db().from('vaquitas').select('id')
    .eq('mode', 'restaurant').eq('table_label', table).in('status', ['selecting', 'collecting'])
    .order('created_at', { ascending: false }).limit(20);
  const ids = (open ?? []).map((v) => v.id as string);
  if (ids.length) {
    const { data: mine } = await db().from('vaquita_secrets').select('vaquita_id').in('vaquita_id', ids).eq('host_id', host.id);
    const owned = new Set((mine ?? []).map((m) => m.vaquita_id as string));
    const current = ids.find((id) => owned.has(id));
    if (current) redirect(`/v/${current}`);
  }

  return (
    <main className="center" style={{ paddingTop: 60 }}>
      <DuckMark size={72} />
      <h1>Mesa {table}</h1>
      <p className="muted">{host.name}</p>
      <div className="card">
        <p style={{ margin: 0 }}>Todavía no hay una cuenta abierta en esta mesa.</p>
        <p className="small muted" style={{ margin: '8px 0 0' }}>Cuando pidas la cuenta, vuelve a escanear este QR para pagar tu parte con CoDi.</p>
      </div>
    </main>
  );
}
