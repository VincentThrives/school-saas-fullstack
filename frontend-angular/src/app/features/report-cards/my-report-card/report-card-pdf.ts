import jsPDF from 'jspdf';
import {
  ACCENT, drawLetterhead, fit, INK, Letterhead, M, MUTED, PAGE_H, PAGE_W, PdfLogo, pdfKit, RIGHT, safe, split, TINT,
  TINT_LINE, W,
} from '../../fees/shared/fee-pdf';

/**
 * The student's report card as an A4 PDF, drawn with jsPDF in the same style
 * as the fee receipt (letterhead, tinted result box, plain tables). It is
 * built from the numbers already on screen, so the paper and the page agree.
 * Two documents: one exam (FA1, SA1 ...) and the Final report (exam scheme).
 */

export type Tone = 'good' | 'watch' | 'low' | 'none';
export type Seal = 'pass' | 'fail' | 'sofar';

export interface PdfFact { label: string; value: string; }
/** Small box in the result area: "SECTION RANK  #4  in 10th". */
export interface PdfTile { label: string; value: string; sub: string; }

export interface PdfSummary {
  seal: Seal;
  grade: string;
  label: string;          // "Overall", "Grand total so far"
  pct: string;            // "78.5"
  marks: string;          // "471 out of 600 marks"
  message: string;
  projection: string;     // empty when not shown
  tiles: PdfTile[];
}

/** aside: one fact printed on the right of the name line (the exam scheme). */
export interface PdfStudent { name: string; facts: PdfFact[]; aside?: PdfFact; }

export interface ExamPdfRow {
  name: string;
  parts: { text: string; failed: boolean }[];
  obtained: string;       // empty when absent / not held
  max: string;
  pct: string;
  grade: string;
  gradeTone: Tone;
  state: 'pass' | 'fail' | 'absent' | 'unscheduled';
  stateLabel: string;
}

export interface ExamPdfView {
  title: string;          // "FA1 report card"
  school: Letterhead;
  student: PdfStudent;
  summary: PdfSummary;
  rows: ExamPdfRow[];
  total: { obtained: string; max: string; pct: string; grade: string; gradeTone: Tone; passed: boolean } | null;
  remarks: { who: string; text: string }[];
}

export interface FinalPdfStep {
  label: string;
  term: string;
  raw: string;            // "132/150" or "-"
  counts: string;         // "33/37.5", "-" or "Not counted"
  pct: string;            // "88%" or "-"
  state: 'done' | 'progress' | 'pending';
  stateLabel: string;
  counted: boolean;
}

export interface FinalPdfView {
  title: string;
  school: Letterhead;
  student: PdfStudent;
  summary: PdfSummary;
  steps: FinalPdfStep[];
  stepsTotal: { raw: string; counts: string; pct: string } | null;
  rollup: {
    heads: { label: string; counted: boolean }[];
    rows: { name: string; cells: string[]; total: string; grade: string; gradeTone: Tone }[];
    grand: { total: string; grade: string; gradeTone: Tone } | null;
  } | null;
}

export interface GradeBand { grade: string; from: string; tone: Tone; }

// Print colours stay the same in every theme, like the receipt.
const TONE: Record<Tone, { text: string; fill: string; line: string }> = {
  good: { text: '#15803D', fill: '#E8F5EC', line: '#86C79A' },
  watch: { text: '#B45309', fill: '#FDF0E1', line: '#E9B77A' },
  low: { text: '#B91C1C', fill: '#FDECEC', line: '#E9A0A0' },
  none: { text: MUTED, fill: '#F3F4F6', line: '#D1D5DB' },
};
const SEAL: Record<Seal, Tone> = { pass: 'good', fail: 'low', sofar: 'watch' };
const SEAL_TEXT: Record<Seal, string> = { pass: 'PASSED', fail: 'NOT PASSED', sofar: 'SO FAR' };
const FAIL_ROW = '#FEF5F5';

// ── Exam report card ───────────────────────────────────────────────────

export function buildExamReportPdf(v: ExamPdfView, logo: PdfLogo | null, grades: GradeBand[]): jsPDF {
  const pdf = newPdf(v.title, v.student.name);
  const d = drawer(pdf, v.title);
  const { t, font, cap, rule } = d.kit;

  d.y = drawLetterhead(pdf, v.school, logo, v.title);
  d.studentBlock(v.student);
  d.summaryBox(v.summary);

  // ── Subject-wise marks ──
  const col = { no: M + 2, name: M + 9, marks: M + W * 0.6, pct: M + W * 0.71, grade: M + W * 0.8, state: RIGHT - 13 };
  const head = () => {
    cap('#', col.no, d.y); cap('Subject', col.name, d.y);
    cap('Marks', col.marks, d.y, 'right'); cap('%', col.pct, d.y, 'right');
    capCenter(d, 'Grade', col.grade); capCenter(d, 'Result', col.state);
    d.y += 2.2; rule(d.y);
  };
  d.section('Subject-wise marks');
  head();

  v.rows.forEach((r, i) => {
    const h = r.parts.length ? 10.4 : 7;
    if (d.room(h)) head();
    const top = d.y;
    if (r.state === 'fail') { pdf.setFillColor(FAIL_ROW); pdf.rect(M, top, W, h, 'F'); }
    const base = top + 4.6;
    font(8, 'normal', MUTED); t(String(i + 1), col.no, base);
    font(9, 'bold'); t(fit(pdf, r.name, col.marks - col.name - 22), col.name, base);
    if (r.parts.length) drawParts(pdf, r.parts, col.name, base + 3.8, col.marks - col.name - 4);

    if (r.obtained) {
      marksText(pdf, r.obtained, r.max, col.marks, base);
      font(8.5, 'normal', MUTED); t(r.pct, col.pct, base, { align: 'right' });
    } else {
      font(8, 'italic', MUTED); t('No marks', col.marks, base, { align: 'right' });
    }
    gradeDot(pdf, r.state === 'unscheduled' ? '-' : r.grade || '-', r.state === 'unscheduled' ? 'none' : r.gradeTone, col.grade, base - 1.2);
    pill(pdf, r.stateLabel, stateTone(r.state), col.state, base - 1.2);
    d.y = top + h;
    rule(d.y);
  });

  if (v.total) {
    d.room(9);
    const top = d.y + 0.6;
    pdf.setFillColor(TINT); pdf.rect(M, top, W, 7.6, 'F');
    rule(top, INK, 0.4);
    const base = top + 5;
    font(9.5, 'bold'); t('Total', col.name, base);
    marksText(pdf, v.total.obtained, v.total.max, col.marks, base, 9.5);
    font(9, 'bold'); t(v.total.pct, col.pct, base, { align: 'right' });
    gradeDot(pdf, v.total.grade || '-', v.total.gradeTone, col.grade, base - 1.2);
    pill(pdf, v.total.passed ? 'PASS' : 'FAIL', v.total.passed ? 'good' : 'low', col.state, base - 1.2);
    d.y = top + 7.6;
  }
  if (!v.rows.length) { font(8.5, 'italic', MUTED); t('No subject marks found for this exam.', M + 2, d.y + 5); d.y += 7; }

  // ── Remarks ──
  for (const r of v.remarks) {
    font(8.5, 'italic');
    const lines = split(pdf, r.text, W - 10);
    const h = lines.length * 3.8 + 9;
    if (d.room(h + 4)) { /* new page */ }
    d.y += 5;
    pdf.setFillColor(TINT); pdf.rect(M, d.y, W, h, 'F');
    pdf.setFillColor(ACCENT); pdf.rect(M, d.y, 0.9, h, 'F');
    font(8.5, 'italic'); lines.forEach((l, i) => t(l, M + 5, d.y + 5 + i * 3.8));
    cap(r.who, M + 5, d.y + h - 2.6);
    d.y += h;
  }

  d.gradeKey(grades);
  d.footer();
  return pdf;
}

// ── Final report card ──────────────────────────────────────────────────

export function buildFinalReportPdf(v: FinalPdfView, logo: PdfLogo | null, grades: GradeBand[]): jsPDF {
  const pdf = newPdf(v.title, v.student.name);
  const d = drawer(pdf, v.title);
  const { t, font, cap, rule } = d.kit;

  d.y = drawLetterhead(pdf, v.school, logo, v.title);
  d.studentBlock(v.student);
  d.summaryBox(v.summary);

  // ── How the year adds up: one line per exam in the scheme ──
  if (v.steps.length) {
    const col = { exam: M + 2, raw: M + W * 0.5, counts: M + W * 0.66, pct: M + W * 0.78, state: RIGHT - 13 };
    const head = () => {
      cap('Exam', col.exam, d.y); cap('Marks', col.raw, d.y, 'right'); cap('Counts as', col.counts, d.y, 'right');
      cap('Percent', col.pct, d.y, 'right'); capCenter(d, 'Status', col.state);
      d.y += 2.2; rule(d.y);
    };
    d.section('How the year adds up');
    head();
    for (const s of v.steps) {
      if (d.room(7)) head();
      const base = d.y + 4.6;
      font(9, 'bold', s.counted ? INK : MUTED);
      const labelW = pdf.getTextWidth(safe(s.label));
      t(s.label, col.exam, base);
      if (s.term) { font(8, 'normal', MUTED); t('  ·  ' + s.term, col.exam + labelW, base); }
      font(8.5, 'normal', s.counted ? INK : MUTED); t(s.raw, col.raw, base, { align: 'right' });
      font(8.5, s.counted ? 'bold' : 'italic', s.counted ? INK : MUTED); t(s.counts, col.counts, base, { align: 'right' });
      font(8.5, 'normal', MUTED); t(s.pct, col.pct, base, { align: 'right' });
      pill(pdf, s.stateLabel, s.state === 'done' ? 'good' : s.state === 'progress' ? 'watch' : 'none', col.state, base - 1.2);
      d.y += 7;
      rule(d.y);
    }
    if (v.stepsTotal) {
      d.room(9);
      const top = d.y + 0.6;
      pdf.setFillColor(TINT); pdf.rect(M, top, W, 7.6, 'F');
      rule(top, INK, 0.4);
      const base = top + 5;
      font(9.5, 'bold'); t('Grand total', col.exam, base);
      t(v.stepsTotal.raw, col.raw, base, { align: 'right' });
      t(v.stepsTotal.counts, col.counts, base, { align: 'right' });
      t(v.stepsTotal.pct, col.pct, base, { align: 'right' });
      pill(pdf, SEAL_TEXT[v.summary.seal], SEAL[v.summary.seal], col.state, base - 1.2);
      d.y = top + 7.6;
    }
  }

  // ── Subject-wise total, in counted marks ──
  const ru = v.rollup;
  if (ru && ru.rows.length) {
    const nameW = 32, totalW = 22, gradeW = 13;
    const slotW = (W - nameW - totalW - gradeW) / Math.max(1, ru.heads.length);
    // Shrink the numbers until the widest one fits its column.
    let size = 8;
    font(size);
    const widest = () => Math.max(...ru.rows.flatMap(r => r.cells.map(c => pdf.getTextWidth(safe(c)))));
    // Leave a clear gap between neighbouring numbers.
    while (size > 6 && widest() > slotW - 3.2) { size -= 0.25; font(size); }
    const slotX = (i: number) => M + nameW + slotW * (i + 1) - 0.8;          // right edge of a slot column
    const totalX = M + nameW + slotW * ru.heads.length + totalW - 1;
    const gradeX = RIGHT - gradeW / 2;
    const hasOut = ru.heads.some(h => !h.counted);

    // Exam names wrap onto two lines rather than being cut ("UNIT / TEST*").
    font(6.5, 'bold');
    const headLines = ru.heads.map(h => {
      // Keep a clear gap to the next heading on the left.
      const lines = split(pdf, h.label.toUpperCase() + (h.counted ? '' : '*'), slotW - 5);
      return lines.length > 2 ? [lines[0], fit(pdf, lines.slice(1).join(' '), slotW - 5)] : lines;
    });
    const twoLines = headLines.some(l => l.length > 1);
    const head = () => {
      if (twoLines) d.y += 2.8;
      headLines.forEach((lines, i) => {
        font(6.5, 'bold', MUTED);
        lines.forEach((l, j) => t(l, slotX(i), d.y - (lines.length - 1 - j) * 2.8, { align: 'right' }));
      });
      cap('Subject', M + 2, d.y); cap('Total', totalX, d.y, 'right'); capCenter(d, 'Grade', gradeX);
      d.y += 2.2; rule(d.y);
    };
    d.section('Subject-wise total (counted marks)');
    head();
    for (const r of ru.rows) {
      if (d.room(7)) head();
      const base = d.y + 4.6;
      font(8.5, 'bold'); t(fit(pdf, r.name, nameW - 3), M + 2, base);
      r.cells.forEach((c, i) => { font(size, 'normal', ru.heads[i]?.counted ? INK : MUTED); t(c, slotX(i), base, { align: 'right' }); });
      font(8.5, 'bold'); t(r.total, totalX, base, { align: 'right' });
      gradeDot(pdf, r.grade || '-', r.gradeTone, gradeX, base - 1.2);
      d.y += 7;
      rule(d.y);
    }
    if (ru.grand) {
      d.room(9);
      const top = d.y + 0.6;
      pdf.setFillColor(TINT); pdf.rect(M, top, W, 7.6, 'F');
      rule(top, INK, 0.4);
      const base = top + 5;
      font(9.5, 'bold'); t('Grand total', M + 2, base);
      t(ru.grand.total, totalX, base, { align: 'right' });
      gradeDot(pdf, ru.grand.grade || '-', ru.grand.gradeTone, gradeX, base - 1.2);
      d.y = top + 7.6;
    }
    if (hasOut) { font(7, 'italic', MUTED); t('* Not counted in the grand total.', M + 2, d.y + 4); d.y += 4; }
  }

  d.gradeKey(grades);
  d.footer();
  return pdf;
}

// ── Shared drawing ─────────────────────────────────────────────────────

function newPdf(title: string, student: string): jsPDF {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  pdf.setProperties({ title: `${title} - ${student}`, subject: student });
  return pdf;
}

/** Page state plus the blocks both documents share. */
function drawer(pdf: jsPDF, title: string) {
  const kit = pdfKit(pdf);
  const { t, font, cap, rule } = kit;
  const FOOT = 34; // room kept at the bottom for signatures + footer

  const d = {
    kit,
    y: 0,

    /** New page when the next h mm would run into the bottom. Returns true if it turned the page. */
    room(h: number): boolean {
      if (d.y + h <= PAGE_H - FOOT) return false;
      pdf.addPage();
      font(7, 'normal', MUTED); t(`${title} (continued)`, M, 10);
      d.y = 16;
      return true;
    },

    section(label: string) {
      d.room(18);
      d.y += 8;
      font(9.5, 'bold', INK); t(label, M, d.y);
      d.y += 5;
    },

    /** Student name, then a row of facts (admission no., class ...). */
    studentBlock(s: PdfStudent) {
      d.y += 7;
      cap('Student', M, d.y);
      let nameW = W;
      if (s.aside?.value) {
        cap(s.aside.label, RIGHT, d.y, 'right');
        font(9, 'bold');
        const v = fit(pdf, s.aside.value, W * 0.48);
        t(v, RIGHT, d.y + 5.5, { align: 'right' });
        nameW = W - pdf.getTextWidth(v) - 8;
      }
      font(13, 'bold'); t(fit(pdf, s.name, nameW), M, d.y + 5.5);
      const facts = s.facts.filter(f => f.value);
      const colW = W / Math.max(1, facts.length);
      facts.forEach((f, i) => {
        const x = M + i * colW;
        cap(f.label, x, d.y + 11.5);
        font(8.5, 'bold'); t(fit(pdf, f.value, colW - 3), x, d.y + 15.5);
      });
      d.y += 18.5;
      rule(d.y);
    },

    /** Tinted box: grade stamp, the big percentage with a plain message, and the rank / subject tiles. */
    summaryBox(s: PdfSummary) {
      const top = d.y + 5;
      const tone = TONE[SEAL[s.seal]];
      const midX = M + 38, tileW = 37, tileH = 12.5, gap = 2.5;
      const tiles = s.tiles.slice(0, 4);
      const tileCols = tiles.length > 2 ? 2 : tiles.length;
      const tilesX = RIGHT - 4 - tileCols * tileW - (tileCols - 1) * gap;
      const textW = (tiles.length ? tilesX - 4 : RIGHT - 5) - midX;

      font(8.5, 'bold');
      const msg = split(pdf, s.message, textW);
      font(8, 'italic');
      const proj = s.projection ? split(pdf, s.projection, textW) : [];
      const textH = 24 + msg.length * 3.7 + (proj.length ? 1.5 + proj.length * 3.5 : 0);
      const tilesH = tiles.length > 2 ? tileH * 2 + gap : tileH;
      const h = Math.max(34, textH + 4, tilesH + 8);

      pdf.setFillColor(TINT); pdf.setDrawColor(TINT_LINE); pdf.setLineWidth(0.3);
      pdf.roundedRect(M, top, W, h, 2, 2, 'FD');

      // Stamp: two rings, "GRADE", the letter, and a band under it.
      const cx = M + 18, cy = top + h / 2 - 1.5, r = 12.5;
      pdf.setFillColor('#FFFFFF'); pdf.setDrawColor(tone.text); pdf.setLineWidth(0.8);
      pdf.circle(cx, cy, r, 'FD');
      pdf.setLineWidth(0.25); pdf.setLineDashPattern([0.8, 0.8], 0);
      pdf.circle(cx, cy, r - 2, 'S');
      pdf.setLineDashPattern([], 0);
      font(5.5, 'bold', tone.text); kit.spaced('GRADE', cx, cy - 5, 0.4, 'center');
      font(s.grade.length > 1 ? 18 : 21, 'bold', tone.text); t(s.grade || '-', cx, cy + 3.2, { align: 'center' });
      font(6, 'bold', '#FFFFFF');
      const bandW = pdf.getTextWidth(SEAL_TEXT[s.seal]) + 6;
      pdf.setFillColor(tone.text);
      pdf.roundedRect(cx - bandW / 2, cy + r - 3.4, bandW, 5, 1, 1, 'F');
      t(SEAL_TEXT[s.seal], cx, cy + r + 0.3, { align: 'center' });

      // Big number and message.
      let ty = top + (h - textH) / 2 + 4;
      cap(s.label, midX, ty);
      font(22, 'bold');
      t(s.pct, midX, ty + 9);
      const pctW = pdf.getTextWidth(safe(s.pct));
      font(11, 'bold', MUTED); t('%', midX + pctW + 0.6, ty + 9);
      font(8.5, 'normal', MUTED); t(s.marks, midX, ty + 14.5);
      font(8.5, 'bold', tone.text); msg.forEach((l, i) => t(l, midX, ty + 20 + i * 3.7));
      ty += 20 + msg.length * 3.7;
      if (proj.length) { font(8, 'italic', MUTED); proj.forEach((l, i) => t(l, midX, ty + 1.2 + i * 3.5)); }

      // Tiles, two by two.
      const tilesTop = top + (h - tilesH) / 2;
      tiles.forEach((tile, i) => {
        const x = tilesX + (i % 2) * (tileW + gap), y = tilesTop + Math.floor(i / 2) * (tileH + gap);
        pdf.setFillColor('#FFFFFF'); pdf.setDrawColor(TINT_LINE); pdf.setLineWidth(0.3);
        pdf.roundedRect(x, y, tileW, tileH, 1.6, 1.6, 'FD');
        font(6.5, 'bold'); cap(fit(pdf, tile.label.toUpperCase(), tileW - 7), x + 2.5, y + 4);
        font(11, 'bold'); t(tile.value, x + 2.5, y + 9.6);
        const vw = pdf.getTextWidth(safe(tile.value));
        font(7, 'normal', MUTED); t(fit(pdf, tile.sub, tileW - vw - 6.5), x + 4 + vw, y + 9.6);
      });
      d.y = top + h;
    },

    /** "How grades work: A+ 90%+  A 80%+ ..." */
    gradeKey(grades: GradeBand[]) {
      if (d.room(12)) { /* new page */ }
      d.y += 8;
      const w = cap('How grades work', M, d.y);
      let x = M + w + 4;
      for (const g of grades) {
        font(7, 'bold', TONE[g.tone].text);
        const gw = pdf.getTextWidth(g.grade);
        font(7, 'normal', MUTED);
        const fw = pdf.getTextWidth(safe(g.from));
        const cw = gw + fw + 6;
        if (x + cw > RIGHT) { x = M + w + 4; d.y += 6; }
        pdf.setFillColor(TONE[g.tone].fill);
        pdf.roundedRect(x, d.y - 3.4, cw, 4.8, 2.4, 2.4, 'F');
        font(7, 'bold', TONE[g.tone].text); t(g.grade, x + 2.4, d.y);
        font(7, 'normal', MUTED); t(g.from, x + 3.6 + gw, d.y);
        x += cw + 2;
      }
    },

    /** Signature lines along the bottom, then the printed-on line. */
    footer() {
      const pages = pdf.getNumberOfPages();
      pdf.setPage(pages);
      const footY = Math.max(d.y + 18, PAGE_H - 28);
      const sigW = 44;
      ([['Class teacher', M], ['Parent / guardian', PAGE_W / 2 - sigW / 2], ['Principal', RIGHT - sigW]] as [string, number][])
        .forEach(([label, x]) => {
          pdf.setDrawColor(INK); pdf.setLineWidth(0.3);
          pdf.line(x, footY, x + sigW, footY);
          font(7.5, 'normal', MUTED); t(label, x + sigW / 2, footY + 4, { align: 'center' });
        });
      const printed = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
      for (let p = 1; p <= pages; p++) {
        pdf.setPage(p);
        rule(PAGE_H - 12);
        font(7, 'normal', MUTED);
        t(`Computer-generated report card  ·  Printed on ${printed}`, M, PAGE_H - 7.5);
        if (pages > 1) t(`Page ${p} of ${pages}`, RIGHT, PAGE_H - 7.5, { align: 'right' });
      }
      pdf.setPage(pages);
    },
  };
  return d;
}

function capCenter(d: { kit: ReturnType<typeof pdfKit>; y: number }, text: string, x: number): void {
  d.kit.font(6.5, 'bold', MUTED);
  d.kit.spaced(text.toUpperCase(), x, d.y, 0.3, 'center');
}

/** "88/100": the mark in bold, the maximum lighter. Right-aligned at x. */
function marksText(pdf: jsPDF, obtained: string, max: string, x: number, y: number, size = 9): void {
  const { t, font } = pdfKit(pdf);
  font(size - 1, 'normal', MUTED);
  const maxS = '/' + max;
  const mw = pdf.getTextWidth(safe(maxS));
  t(maxS, x, y, { align: 'right' });
  font(size, 'bold'); t(obtained, x - mw, y, { align: 'right' });
}

/** "Theory 52/70 · Practical 8/30": a part below its pass mark in red. */
function drawParts(pdf: jsPDF, parts: { text: string; failed: boolean }[], x: number, y: number, maxW: number): void {
  const { t, font } = pdfKit(pdf);
  let cx = x;
  parts.forEach((p, i) => {
    const text = (i ? '  ·  ' : '') + p.text + (p.failed ? ' (below pass mark)' : '');
    font(7, p.failed ? 'bold' : 'normal', p.failed ? TONE.low.text : MUTED);
    const s = fit(pdf, text, Math.max(4, x + maxW - cx));
    t(s, cx, y);
    cx += pdf.getTextWidth(s);
  });
}

/** Grade letter in a small ring, centred at (x, y). */
function gradeDot(pdf: jsPDF, grade: string, tone: Tone, x: number, y: number): void {
  const c = TONE[tone];
  pdf.setFillColor(c.fill); pdf.setDrawColor(c.line); pdf.setLineWidth(0.35);
  pdf.circle(x, y, 3.1, 'FD');
  const { t, font } = pdfKit(pdf);
  font(grade.length > 1 ? 6.5 : 7.5, 'bold', c.text);
  t(grade, x, y + 1.1, { align: 'center' });
}

/** Rounded label ("PASS", "ABSENT") centred at (x, y). */
function pill(pdf: jsPDF, label: string, tone: Tone, x: number, y: number): void {
  const { t, font } = pdfKit(pdf);
  const c = TONE[tone], text = label.toUpperCase();
  font(6, 'bold', c.text);
  const w = pdf.getTextWidth(safe(text)) + 5;
  pdf.setFillColor(c.fill);
  pdf.roundedRect(x - w / 2, y - 2.4, w, 4.8, 2.4, 2.4, 'F');
  t(text, x, y + 0.9, { align: 'center' });
}

function stateTone(state: ExamPdfRow['state']): Tone {
  return state === 'pass' ? 'good' : state === 'fail' ? 'low' : state === 'absent' ? 'watch' : 'none';
}
