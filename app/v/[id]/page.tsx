import VaquitaView from '@/components/VaquitaView';

export default async function VaquitaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <VaquitaView id={id} />;
}
