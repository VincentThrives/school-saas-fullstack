import { FeeStatus, LedgerPaymentMode, StudentFeeLedger } from '../../../core/models';

export const FEE_STATUS: Record<FeeStatus, { label: string; pill: string }> = {
  PAID: { label: 'Paid', pill: 'nv-pill--green' },
  PARTIAL: { label: 'Partly paid', pill: 'nv-pill--amber' },
  UNPAID: { label: 'Not paid', pill: '' },
  OVERDUE: { label: 'Overdue', pill: 'nv-pill--red' },
  NO_FEE: { label: 'No fee set', pill: '' },
};

export const PAYMENT_MODES: { value: LedgerPaymentMode; label: string }[] = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'ONLINE', label: 'Online' },
  { value: 'CARD', label: 'Card' },
  { value: 'CHEQUE', label: 'Cheque' },
  { value: 'DD', label: 'Demand draft' },
  { value: 'OTHER', label: 'Other' },
];

export function modeLabel(mode: LedgerPaymentMode): string {
  return PAYMENT_MODES.find(m => m.value === mode)?.label ?? mode;
}

/** Local calendar date as yyyy-MM-dd. `toISOString` would give yesterday before 5:30 am in India. */
export function today(): string {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
}

/** Same rule as the class roster: the stored status is only refreshed when the ledger is next written. */
export function ledgerStatus(l: StudentFeeLedger): FeeStatus {
  if (l.totalFee + (l.hostelFee || 0) + (l.surcharge || 0) <= 0) return 'NO_FEE';
  if (l.balance <= 0.0001) return 'PAID';
  if (l.dueDate && today() > l.dueDate) return 'OVERDUE';
  return l.totalPaid > 0 ? 'PARTIAL' : 'UNPAID';
}

/** "2026-2027" → "2026-27", to fit under a chart. Other labels are left alone. */
export function shortYear(label: string): string {
  return label.replace(/^(\d{4})-\d{2}(\d{2})$/, '$1-$2');
}

export function percent(part: number, whole: number): number {
  return whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0;
}

export function initials(name: string | undefined): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? '?') + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase();
}
