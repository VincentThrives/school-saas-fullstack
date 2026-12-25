import jsPDF from 'jspdf';
import {
  drawLetterhead, fit, INK, Letterhead, M, MUTED, PAGE_H, PAGE_W, PdfLogo, pdfKit, RIGHT, safe, split, TINT, W,
} from '../shared/fee-pdf';

/** One class's fee, ready to print. Amounts are already written out ("Rs. 20,000"). */
export interface FeeStructureSheet {
  school: Letterhead;
  className: string;
  year: string;
  heads: { label: string; amount: string }[];
  total: string;
  /** Empty when not set. */
  dueDate: string;
  /** Empty when the class has no hostel. */
  hostel: string;
  note: string;
  generatedOn: string;
}

/** The fee structure of one class as an A4 PDF, with the same letterhead as the fee receipt. */
export function buildFeeStructurePdf(s: FeeStructureSheet, logo: PdfLogo | null): jsPDF {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  pdf.setProperties({ title: `Fee structure ${s.className} ${s.year}` });
  const { t, font, cap, rule } = pdfKit(pdf);

  let y = drawLetterhead(pdf, s.school, logo, 'Fee structure');

  // Class and academic year on one line.
  y += 7;
  const classX = M + cap('Class', M, y) + 2.5;
  font(10.5, 'bold'); t(s.className, classX, y);
  font(9.5);
  const yearW = pdf.getTextWidth(safe(s.year));
  t(s.year, RIGHT, y, { align: 'right' });
  cap('Academic year', RIGHT - yearW - 2.5, y, 'right');
  y += 3.5;
  rule(y);

  // Fee heads.
  const tableHead = () => {
    y += 7;
    cap('#', M + 2, y); cap('Fee head', M + 12, y); cap('Amount per year', RIGHT - 2, y, 'right');
    y += 2.5;
    rule(y);
  };
  tableHead();
  s.heads.forEach((head, i) => {
    if (y > PAGE_H - 40) { pdf.addPage(); y = 14; tableHead(); }
    const base = y + 5.2;
    font(9, 'normal', MUTED); t(String(i + 1), M + 2, base);
    font(9.5); t(fit(pdf, head.label, W - 60), M + 12, base);
    t(head.amount, RIGHT - 2, base, { align: 'right' });
    y += 7.5;
    rule(y);
  });

  pdf.setFillColor(TINT);
  pdf.rect(M, y, W, 9, 'F');
  font(10.5, 'bold'); t('Total fee per year', M + 12, y + 6); t(s.total, RIGHT - 2, y + 6, { align: 'right' });
  y += 9;
  rule(y, INK, 0.4);

  // Due date, hostel and note, when set.
  const details = ([['Due date', s.dueDate], ['Hostel fee', s.hostel], ['Note', s.note]] as const).filter(([, value]) => value);
  if (details.length) y += 5;
  for (const [label, value] of details) {
    y += 5;
    cap(label, M, y);
    font(9.5);
    const lines = split(pdf, value, W - 35);
    lines.forEach((line, i) => t(line, M + 35, y + i * 4.5));
    y += (lines.length - 1) * 4.5;
  }

  // Signature and date along the bottom of the page.
  let footY = Math.max(y + 14, PAGE_H - 30);
  if (footY > PAGE_H - 21) { pdf.addPage(); footY = 20; }
  pdf.setDrawColor(INK); pdf.setLineWidth(0.3);
  pdf.line(RIGHT - 48, footY + 3, RIGHT, footY + 3);
  font(7, 'normal', MUTED); t('Authorised signatory', RIGHT - 24, footY + 7, { align: 'center' });

  rule(PAGE_H - 12);
  font(7, 'normal', MUTED); t(`Generated on ${s.generatedOn}`, PAGE_W / 2, PAGE_H - 7.5, { align: 'center' });
  return pdf;
}
