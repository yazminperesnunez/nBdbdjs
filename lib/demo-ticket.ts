import type { ReceiptItem } from './types';

// Ticket de ejemplo para ensayar el demo sin foto.
export const DEMO_ITEMS: ReceiptItem[] = [
  { name: 'Orden tacos al pastor', quantity: 2, lineTotalCents: 19000 },
  { name: 'Gringa de arrachera', quantity: 1, lineTotalCents: 14500 },
  { name: 'Papas a la francesa (para la mesa)', quantity: 1, lineTotalCents: 8900 },
  { name: 'Agua de horchata', quantity: 2, lineTotalCents: 9000 },
  { name: 'Refresco', quantity: 1, lineTotalCents: 4200 },
];
