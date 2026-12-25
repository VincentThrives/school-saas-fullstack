import type jsPDF from 'jspdf';
import { TenantPublicInfo } from '../../../core/models';

/**
 * Shared parts of the fee PDFs (receipt, fee structure): the A4 page, the print
 * colours, the school letterhead and text helpers for jsPDF's built-in font.
 * Both PDFs are drawn directly with jsPDF, not captured from the page.
 */

// Printed documents keep the same colours in every theme.
export const INK = '#1F2937';
export const MUTED = '#6B7280';
export const LINE = '#E5E7EB';
export const ACCENT = '#B8860B';
export const TINT = '#FBF6EA';
export const TINT_LINE = '#EFE3C2';

// A4, in mm.
export const PAGE_W = 210;
export const PAGE_H = 297;
export const M = 18;
export const W = PAGE_W - M * 2;
export const RIGHT = PAGE_W - M;

export interface PdfLogo { data: string; width: number; height: number; }

/** School details for the letterhead. */
export interface PdfSchool {
  name: string;
  tagline: string;
  address: string;
  phone: string;
  email: string;
  logoUrl: string;
}

/** Settings → School Profile first, then the sign-in record, so admins can fix the letterhead from Settings. */
export function schoolForPdf(profile: any, tenant: TenantPublicInfo | null): PdfSchool {
  const p = profile, s = tenant;
  const address = p
    ? [p.addressLine1, p.addressLine2, p.city, [p.state, p.zip].filter(Boolean).join(' '), p.country]
        .map((x: string) => (x || '').trim()).filter(Boolean).join(', ')
    : '';
  return {
    name: (p?.displayName || '').trim() || s?.schoolName || 'School',
    tagline: (p?.tagline || '').trim(),
    address: address || (s?.address || '').trim(),
    phone: (p?.contactPhone || s?.contactPhone || '').trim(),
    email: (p?.contactEmail || s?.contactEmail || '').trim(),
    logoUrl: (p?.logoUrl || '').trim() || (s?.logoUrl || '').trim(),
  };
}

/** What the letterhead prints. */
export interface Letterhead { name: string; tagline: string; address: string; contact: string; }

/** "Ph: 99…  ·  office@school.in", or empty. */
export function contactLine(school: PdfSchool): string {
  return [school.phone && `Ph: ${school.phone}`, school.email].filter(Boolean).join('  ·  ');
}

type Align = 'left' | 'right' | 'center';
type FontStyle = 'normal' | 'bold' | 'italic' | 'bolditalic';

/** Small drawing helpers bound to one PDF. */
export function pdfKit(pdf: jsPDF) {
  const t = (text: string, x: number, y: number, opts?: { align?: Align; charSpace?: number }) =>
    pdf.text(safe(text), x, y, opts);
  const font = (size: number, style: FontStyle = 'normal', color = INK) => {
    pdf.setFont('helvetica', style);
    pdf.setFontSize(size);
    pdf.setTextColor(color);
  };
  // Letter-spaced text. jsPDF leaves the spacing out of its own width, so place it by hand.
  const spaced = (text: string, x: number, y: number, space: number, align: Align = 'left') => {
    const s = safe(text), w = pdf.getTextWidth(s) + space * (s.length - 1);
    pdf.text(s, align === 'left' ? x : align === 'right' ? x - w : x - w / 2, y, { charSpace: space });
    return w;
  };
  /** Small grey label; returns its width. */
  const cap = (text: string, x: number, y: number, align: 'left' | 'right' = 'left') => {
    font(6.5, 'bold', MUTED);
    return spaced(text.toUpperCase(), x, y, 0.3, align);
  };
  const rule = (y: number, color = LINE, width = 0.3) => {
    pdf.setDrawColor(color);
    pdf.setLineWidth(width);
    pdf.line(M, y, RIGHT, y);
  };
  return { t, font, spaced, cap, rule };
}

/**
 * Accent band, then the letterhead (logo on the left, school details centred),
 * then the document title between two lines: "——— FEE RECEIPT ———".
 * Returns the y of the title.
 */
export function drawLetterhead(pdf: jsPDF, school: Letterhead, logo: PdfLogo | null, title: string): number {
  const { t, font, spaced } = pdfKit(pdf);

  pdf.setFillColor(ACCENT);
  pdf.rect(0, 0, PAGE_W, 2.5, 'F');

  const LOGO = 22;
  const textW = logo ? W - 2 * (LOGO + 3) : W;
  type Row = { text: string; size: number; style: FontStyle; color: string; lead: number };
  const rows: Row[] = [];
  const addRows = (text: string, size: number, style: FontStyle, color: string, first: number, next: number) => {
    font(size, style);
    split(pdf, text, textW).forEach((line, i) => rows.push({ text: line, size, style, color, lead: rows.length ? (i ? next : first) : 4.8 }));
  };
  addRows(school.name, 14, 'bold', INK, 5.6, 5.6);
  if (school.tagline) addRows(school.tagline, 7.5, 'italic', ACCENT, 4, 3.4);
  for (const text of [school.address, school.contact].filter(Boolean)) addRows(text, 7.5, 'normal', MUTED, 3.8, 3.4);

  const top = 9;
  const blockH = rows.reduce((h, r) => h + r.lead, 0) + 1.2;
  const headH = Math.max(blockH, logo ? LOGO : 0);
  if (logo) {
    const k = Math.min(LOGO / logo.width, LOGO / logo.height), w = logo.width * k, h = logo.height * k;
    pdf.addImage(logo.data, 'PNG', M + (LOGO - w) / 2, top + (headH - h) / 2, w, h);
  }
  let ly = top + (headH - blockH) / 2;
  for (const r of rows) { ly += r.lead; font(r.size, r.style, r.color); t(r.text, PAGE_W / 2, ly, { align: 'center' }); }

  const y = top + headH + 5;
  font(8, 'bold', ACCENT);
  const titleW = spaced(title.toUpperCase(), PAGE_W / 2, y, 1.2, 'center');
  pdf.setDrawColor(TINT_LINE);
  pdf.setLineWidth(0.3);
  pdf.line(M, y - 1, PAGE_W / 2 - titleW / 2 - 3, y - 1);
  pdf.line(PAGE_W / 2 + titleW / 2 + 3, y - 1, RIGHT, y - 1);
  return y;
}

/** The school logo as a PNG for the PDF. Null when there is none or it can't be read in time. */
export function loadLogo(url: string, timeoutMs = 4000): Promise<PdfLogo | null> {
  if (!url) return Promise.resolve(null);
  return new Promise(resolve => {
    const img = new Image();
    const timer = setTimeout(() => resolve(null), timeoutMs);
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      clearTimeout(timer);
      try {
        const k = Math.min(1, 320 / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
        canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve({ data: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => { clearTimeout(timer); resolve(null); };
    img.src = url;
  });
}

/** The PDF's built-in font covers Western European letters only; swap the usual typographic marks for plain ones. */
export function safe(text: string): string {
  return (text || '')
    .replace(/[\u2012-\u2015\u2212]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\u20B9/g, 'Rs.')
    .replace(/[^\x00-\xFF]/g, '?');
}

export function split(pdf: jsPDF, text: string, width: number): string[] {
  return pdf.splitTextToSize(safe(text), width) as string[];
}

/** One line that fits the width, shortened with "..." when it would not. */
export function fit(pdf: jsPDF, text: string, width: number): string {
  let s = safe(text);
  if (pdf.getTextWidth(s) <= width) return s;
  while (s.length > 1 && pdf.getTextWidth(s + '...') > width) s = s.slice(0, -1);
  return s.trimEnd() + '...';
}
