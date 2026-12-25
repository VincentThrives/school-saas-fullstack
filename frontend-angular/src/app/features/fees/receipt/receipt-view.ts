import { FeeLedgerPayment, StudentFeeLedger } from '../../../core/models';
import { contactLine, PdfSchool } from '../shared/fee-pdf';
import { modeLabel } from '../shared/fee-status';

/**
 * Everything a fee receipt shows, worked out once. The on-screen receipt and
 * the PDF both read from this, so the two always carry the same numbers.
 */
export interface ReceiptView {
  school: {
    name: string;
    tagline: string;
    address: string;
    /** "Ph: 99… · office@school.in", or empty. */
    contact: string;
    logoUrl: string;
  };
  receiptNo: string;
  /** "18 Dec 2026". */
  date: string;
  student: {
    name: string;
    admissionNo: string;
    /** "6th · A". */
    classSection: string;
    rollNo: string;
    year: string;
  };
  amount: string;
  amountInWords: string;
  mode: string;
  notes: string;
  hostelNote: string;
  collectedBy: string;
  totalFee: string;
  /** Payments up to and including this one, oldest first. */
  history: { receiptNo: string; date: string; mode: string; amount: string; current: boolean }[];
  totalPaid: string;
  balance: string;
  fullyPaid: boolean;
}

export function buildReceiptView(ledger: StudentFeeLedger, payment: FeeLedgerPayment, school: PdfSchool): ReceiptView {
  const history = paymentsUpTo(ledger, payment);
  const paid = history.reduce((sum, p) => sum + (p.amount || 0), 0);
  const balance = Math.max(0, (ledger.totalDue || 0) - paid);
  const contact = contactLine(school);

  return {
    school: { name: school.name, tagline: school.tagline, address: school.address, contact, logoUrl: school.logoUrl },
    receiptNo: payment.receiptNumber || '-',
    date: receiptDate(payment.paidAt || payment.createdAt),
    student: {
      name: ledger.studentName || '-',
      admissionNo: ledger.admissionNumber || '-',
      classSection: [ledger.className, ledger.sectionName].filter(Boolean).join(' · ') || '-',
      rollNo: ledger.rollNumber || '-',
      year: ledger.academicYearLabel || '-',
    },
    amount: rupees(payment.amount),
    amountInWords: amountInWords(payment.amount),
    mode: modeLabel(payment.mode),
    notes: (payment.notes || '').trim(),
    hostelNote: ledger.hostelFee ? `Total fee includes ${rupees(ledger.hostelFee)} hostel fee.` : '',
    collectedBy: payment.collectedByName || '-',
    totalFee: rupees(ledger.totalDue),
    history: history.map(p => ({
      receiptNo: p.receiptNumber || '-',
      date: receiptDate(p.paidAt || p.createdAt),
      mode: modeLabel(p.mode),
      amount: rupees(p.amount),
      current: p.paymentId === payment.paymentId,
    })),
    totalPaid: rupees(paid),
    balance: rupees(balance),
    fullyPaid: balance <= 0,
  };
}

/**
 * Payments that are not voided, up to and including this one, oldest first.
 * A receipt printed later still shows the account as it stood that day.
 */
function paymentsUpTo(ledger: StudentFeeLedger, payment: FeeLedgerPayment): FeeLedgerPayment[] {
  const at = (p: FeeLedgerPayment) => p.createdAt || p.paidAt || '';
  const cutoff = at(payment);
  return (ledger.payments || [])
    .filter(p => !p.voidedAt && at(p) <= cutoff)
    .sort((a, b) => (at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0));
}

/** "Rs. 20,000". The PDF's built-in fonts have no rupee sign, so both versions use "Rs.". */
export function rupees(n: number | null | undefined): string {
  const value = Number(n) || 0;
  return 'Rs. ' + value.toLocaleString('en-IN', { maximumFractionDigits: 0 });
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-18" (or a full timestamp) → "18 Dec 2026". Read as a calendar date, so no time zone can move it a day. */
export function receiptDate(value: string | null | undefined): string {
  const m = (value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  const d = m ? { y: +m[1], mo: +m[2], day: +m[3] } : (() => { const t = new Date(); return { y: t.getFullYear(), mo: t.getMonth() + 1, day: t.getDate() }; })();
  return `${d.day} ${MONTHS[d.mo - 1] || ''} ${d.y}`;
}

/** "Rupees Twelve Thousand Three Hundred Forty Five Only", Indian grouping, up to 99,99,99,999. */
export function amountInWords(amount: number | null | undefined): string {
  if (!amount || amount <= 0) return 'Rupees Zero Only';
  const n = Math.floor(amount);
  const paise = Math.round((amount - n) * 100);
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
    'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = (x: number) => (x < 20 ? ones[x] : tens[Math.floor(x / 10)] + (x % 10 ? ' ' + ones[x % 10] : ''));
  const three = (x: number) => {
    const h = Math.floor(x / 100), rest = x % 100;
    return (h ? ones[h] + ' Hundred' + (rest ? ' ' : '') : '') + (rest ? two(rest) : '');
  };

  let rest = n;
  const crore = Math.floor(rest / 10000000); rest %= 10000000;
  const lakh = Math.floor(rest / 100000); rest %= 100000;
  const thousand = Math.floor(rest / 1000); rest %= 1000;
  const parts: string[] = [];
  if (crore) parts.push(two(crore) + ' Crore');
  if (lakh) parts.push(two(lakh) + ' Lakh');
  if (thousand) parts.push(two(thousand) + ' Thousand');
  if (rest) parts.push(three(rest));

  let words = 'Rupees ' + (parts.join(' ') || 'Zero');
  if (paise > 0) words += ' and ' + two(paise) + ' Paise';
  return words + ' Only';
}
