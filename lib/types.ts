// Tipos compartidos entre cliente y servidor (filas de Supabase).

export type BillKind = 'cuenta' | 'renta';
export type BillStatus = 'selecting' | 'collecting' | 'complete';

export interface Bill {
  id: string;
  kind: BillKind;
  title: string;
  organizer_name: string;
  status: BillStatus;
  tip_percent: number;
  total_cents: number;
  organizer_pays: 'before' | 'after'; // ¿el organizador paga la cuenta antes (y cobra después) o espera a juntar todo?
  created_at: string;
  closed_at: string | null;
  completed_at: string | null;
  mode: 'friends' | 'restaurant'; // restaurante: cada comensal paga directo al restaurante
  table_label: string | null;     // mesa (modo restaurante)
  series_id: string | null;  // renta que se cobra sola: agrupa los meses
  period: string | null;     // 'YYYY-MM' del mes de esa renta
}

export interface Item {
  id: string;
  bill_id: string;
  name: string;
  quantity: number;
  line_total_cents: number;
  position: number;
}

export interface Participant {
  id: string;
  bill_id: string;
  name: string;
  is_organizer: boolean;
  amount_cents: number | null;
  status: 'pending' | 'charging' | 'paid';
  paid_at: string | null;
  locked_at: string | null; // congeló su parte ("Ya terminé, pagar mi parte")
  created_at: string;
  paid_cents?: number;   // lo que ya llegó si un pago vino incompleto
  claimed?: boolean;     // ya alguien entró como esta persona desde su celular
  covered_by_name?: string | null; // otra persona de la mesa pagó su parte
  settled_cash_at?: string | null; // quien organiza la cobró por fuera de CoDi
  settled_method?: 'efectivo' | 'tarjeta' | 'transferencia' | 'otro' | null;
}

export interface Claim {
  participant_id: string;
  item_id: string;
  bill_id: string;
  weight: number;
  locked_cents: number | null; // porción congelada de ese platillo
}

export interface ReceiptItem {
  name: string;
  quantity: number;
  lineTotalCents: number;
}
