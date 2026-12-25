import jsPDF from 'jspdf';
import {
  ACCENT, drawLetterhead, fit, INK, M, MUTED, PAGE_H, PAGE_W, PdfLogo, pdfKit, RIGHT, safe, split, TINT, TINT_LINE, W,
} from '../shared/fee-pdf';
import { ReceiptView } from './receipt-view';

/**
 * The fee receipt as an A4 PDF, drawn line by line with jsPDF.
 *
 * It used to be a picture of the on-screen receipt (jsPDF's html()), which
 * copies the whole app page first and could freeze the browser. Drawing it
 * directly takes a few milliseconds, and the text stays sharp and selectable.
 * The layout follows the on-screen receipt in fee-receipt.component.scss.
 */

const GREEN = { text: '#15803D', fill: '#E8F5EC' };
const AMBER = { text: '#B45309', fill: '#FDF0E1' };

export function buildReceiptPdf(v: ReceiptView, logo: PdfLogo | null): jsPDF {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  pdf.setProperties({ title: `Fee receipt ${v.receiptNo}`, subject: v.student.name });
  const { t, font, cap, rule } = pdfKit(pdf);
  const newPage = () => {
    pdf.addPage();
    font(7, 'normal', MUTED); t(`Fee receipt ${v.receiptNo} (continued)`, M, 10);
    y = 14;
  };

  let y = drawLetterhead(pdf, v.school, logo, 'Fee receipt');

  // Receipt number and date on one line.
  y += 7;
  const noX = M + cap('Receipt no.', M, y) + 2.5;
  font(10.5, 'bold'); t(v.receiptNo, noX, y);
  font(9.5); const dateW = pdf.getTextWidth(safe(v.date));
  t(v.date, RIGHT, y, { align: 'right' });
  cap('Date', RIGHT - dateW - 2.5, y, 'right');
  y += 3.5;
  rule(y);

  // ── Received from ──
  y += 5.5;
  cap('Received from', M, y);
  font(12, 'bold'); t(fit(pdf, v.student.name, W), M, y + 5.5);
  const facts: [string, string][] = [
    ['Admission no.', v.student.admissionNo],
    ['Class', v.student.classSection],
    ['Roll no.', v.student.rollNo],
    ['Academic year', v.student.year],
  ];
  const colW = W / facts.length;
  facts.forEach(([label, value], i) => {
    const x = M + i * colW;
    cap(label, x, y + 11);
    font(8.5); t(fit(pdf, value, colW - 3), x, y + 15);
  });
  y += 19.5;

  // ── Amount received ──
  font(8, 'italic', MUTED);
  const words = split(pdf, v.amountInWords, W - 10);
  const boxH = 16 + words.length * 3.6;
  pdf.setFillColor(TINT); pdf.setDrawColor(TINT_LINE); pdf.setLineWidth(0.3);
  pdf.roundedRect(M, y, W, boxH, 2, 2, 'FD');
  cap('Amount received', M + 5, y + 5);
  font(17, 'bold'); t(v.amount, M + 5, y + 11.5);
  font(8, 'bold');
  const modeW = pdf.getTextWidth(safe(v.mode)) + 7;
  pdf.setFillColor('#FFFFFF');
  pdf.roundedRect(RIGHT - 5 - modeW, y + 4, modeW, 6.4, 3.2, 3.2, 'FD');
  t(v.mode, RIGHT - 5 - modeW / 2, y + 8.3, { align: 'center' });
  font(8, 'italic', MUTED);
  words.forEach((line, i) => t(line, M + 5, y + 16.5 + i * 3.6));
  y += boxH + 4.5;

  if (v.notes) {
    font(8, 'bold'); t('Note:', M, y);
    const noteX = M + pdf.getTextWidth('Note: ');
    font(8); const lines = split(pdf, v.notes, RIGHT - noteX);
    lines.forEach((line, i) => t(line, noteX, y + i * 3.6));
    y += lines.length * 3.6 + 1.5;
  }
  if (v.hostelNote) { font(7.5, 'italic', ACCENT); t(v.hostelNote, M, y); y += 5; }

  // ── Fee account ──
  y += 1;
  cap('Fee account', M, y);
  const stamp = v.fullyPaid ? { label: 'FULLY PAID', ...GREEN } : { label: 'PART PAYMENT', ...AMBER };
  font(6.5, 'bold', stamp.text);
  const stampW = pdf.getTextWidth(stamp.label) + 6;
  pdf.setFillColor(stamp.fill);
  pdf.roundedRect(RIGHT - stampW, y - 3.6, stampW, 5.2, 2.6, 2.6, 'F');
  t(stamp.label, RIGHT - stampW / 2, y, { align: 'center' });
  y += 5.5;

  font(9); t('Total fee', M + 2, y);
  font(9, 'bold'); t(v.totalFee, RIGHT - 2, y, { align: 'right' });
  y += 3;
  rule(y);

  const cols = { receipt: M + 2, date: M + W * 0.42, mode: M + W * 0.65 };
  const tableHead = () => {
    y += 5;
    cap('Receipt', cols.receipt, y); cap('Date', cols.date, y); cap('Mode', cols.mode, y);
    cap('Amount', RIGHT - 2, y, 'right');
    y += 2.5;
    rule(y);
  };
  tableHead();
  for (const row of v.history) {
    if (y > PAGE_H - 22) { newPage(); tableHead(); }
    if (row.current) { pdf.setFillColor(TINT); pdf.rect(M, y + 0.4, W, 5.2, 'F'); }
    const base = y + 4;
    font(8, row.current ? 'bold' : 'normal'); t(row.receiptNo, cols.receipt, base);
    if (row.current) {
      const tagX = cols.receipt + pdf.getTextWidth(safe(row.receiptNo)) + 2;
      font(6, 'bold', ACCENT); t('THIS RECEIPT', tagX, base);
    }
    font(8, 'normal', MUTED); t(row.date, cols.date, base); t(row.mode, cols.mode, base);
    font(8, row.current ? 'bold' : 'normal'); t(row.amount, RIGHT - 2, base, { align: 'right' });
    y += 5.6;
  }
  rule(y);

  if (y > PAGE_H - 30) newPage();
  y += 4.5;
  font(9); t('Total paid', M + 2, y);
  font(9, 'bold'); t(v.totalPaid, RIGHT - 2, y, { align: 'right' });
  y += 3;
  rule(y, INK, 0.4);
  y += 5;
  font(10, 'bold'); t('Balance due', M + 2, y); t(v.balance, RIGHT - 2, y, { align: 'right' });

  // ── Signature and thanks, along the bottom of the page ──
  let footY = Math.max(y + 10, PAGE_H - 34);
  if (footY > PAGE_H - 21) { newPage(); footY = 20; }
  cap('Collected by', M, footY);
  font(9); t(v.collectedBy, M, footY + 5);
  pdf.setDrawColor(INK); pdf.setLineWidth(0.3);
  pdf.line(RIGHT - 48, footY + 3, RIGHT, footY + 3);
  font(7, 'normal', MUTED); t('Authorised signatory', RIGHT - 24, footY + 7, { align: 'center' });

  rule(PAGE_H - 12);
  font(7, 'normal', MUTED); t('Thank you for your payment.', PAGE_W / 2, PAGE_H - 7.5, { align: 'center' });

  return pdf;
}

/**
 * The school logo as a PNG data URL for the PDF, or null. A logo that is slow,
 * missing or served without CORS headers is left out rather than holding up
 * the download.
 */
