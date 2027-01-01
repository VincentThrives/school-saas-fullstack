import jsPDF from 'jspdf';
import { contactLine, Letterhead, PdfLogo, PdfSchool } from '../../fees/shared/fee-pdf';
import {
  buildExamReportPdf, buildFinalReportPdf, ExamPdfView, FinalPdfView, GradeBand, PdfFact, PdfTile, Seal, Tone,
} from '../my-report-card/report-card-pdf';

/**
 * Report card PDFs for teachers and the admin, in the same A4 design as the
 * student login (letterhead, grade stamp, subject table, signatures). The
 * drawing is shared (my-report-card/report-card-pdf.ts); this file only
 * turns a report card or a Final card into what it draws. Wording is about
 * the student ("Passed FA1 …"), since the paper goes home to the parents.
 */

export interface StaffPdfContext {
  school: PdfSchool;
  /** The student's record, for admission no., roll no. and date of birth. Optional. */
  student?: any;
  /** Section name when the card itself doesn't carry one. */
  sectionName?: string;
}

type RowState = 'pass' | 'fail' | 'absent' | 'unscheduled';
interface Highlight { name: string; pct: number; }

/** The school's fixed grade bands (ReportCardService.calculateGrade). */
const GRADE_SCALE = [
  { grade: 'A+', from: '90%+' }, { grade: 'A', from: '80%+' }, { grade: 'B+', from: '70%+' },
  { grade: 'B', from: '60%+' }, { grade: 'C', from: '50%+' }, { grade: 'D', from: '40%+' },
  { grade: 'F', from: 'below 40%' },
];

// ── Exam report card ───────────────────────────────────────────────────

export function staffExamPdf(rc: any, ctx: StaffPdfContext, logo: PdfLogo | null): jsPDF {
  return buildExamReportPdf(examView(rc, ctx), logo, gradeBands());
}

export function examPdfName(rc: any, exam: string): string {
  return fileName('report-card', rc?.examType || exam, rc?.studentName);
}

function examView(rc: any, ctx: StaffPdfContext): ExamPdfView {
  const exam = rc.examType || '';
  const rows: any[] = rc.subjects || rc.marks || [];
  const section = ctx.sectionName || rc.sectionName || ctx.student?.sectionName || '';
  return {
    title: `${exam} report card`.trim(),
    school: letterhead(ctx.school),
    student: {
      name: rc.studentName || '',
      facts: studentFacts(
        ctx.student,
        (rc.className || '') + (section ? ' · ' + section : ''),
        rc.academicYearLabel || '',
        rc.attendancePercentage > 0 ? [{ label: 'Attendance', value: num(rc.attendancePercentage) + '%' }] : [],
      ),
    },
    summary: {
      seal: rc.passed ? 'pass' : 'fail',
      grade: rc.grade || '-',
      label: 'Overall',
      pct: String(rc.percentage ?? 0),
      marks: rc.totalMaxMarks > 0 ? `${num(rc.totalMarks)} out of ${num(rc.totalMaxMarks)} marks` : '',
      message: examMessage(rc, rows, exam),
      projection: '',
      tiles: tiles(highlights(rows
        .filter(r => ['pass', 'fail'].includes(rowState(r)) && Number(r.maxMarks) > 0)
        .map(r => ({ name: r.subjectName || r.subjectId, pct: rowPct(r) }))), rc.rank, rc.classRank, rc.className),
    },
    rows: rows.map(r => {
      const state = rowState(r);
      const marked = state === 'pass' || state === 'fail';
      const parts = ((r.components as any[]) || []).length > 1
        ? (r.components as any[]).map(c => ({
            text: `${c.label || c.key} ${num(c.marksObtained)}/${num(c.maxMarks)}`,
            failed: marked && c.passed === false,
          }))
        : [];
      return {
        name: r.subjectName || r.subjectId,
        parts,
        obtained: marked ? num(r.marksObtained) : '',
        max: num(r.maxMarks),
        pct: rowPct(r) + '%',
        grade: r.grade || '-',
        gradeTone: gradeTone(r.grade),
        state,
        stateLabel: { pass: 'Pass', fail: 'Fail', absent: 'Absent', unscheduled: 'Not held yet' }[state],
      };
    }),
    total: rows.length && rc.totalMaxMarks > 0
      ? {
          obtained: num(rc.totalMarks), max: num(rc.totalMaxMarks), pct: (rc.percentage ?? 0) + '%',
          grade: rc.grade || '-', gradeTone: gradeTone(rc.grade), passed: !!rc.passed,
        }
      : null,
    remarks: [
      { who: 'Class teacher', text: rc.teacherRemarks || '' },
      { who: 'Principal', text: rc.principalRemarks || '' },
    ].filter(r => r.text.trim()),
  };
}

/** One plain sentence under the big percentage. */
function examMessage(rc: any, rows: any[], exam: string): string {
  if (rc.passed) return `Passed ${exam} with grade ${rc.grade || '-'}.`;
  const failed = rows.filter(r => rowState(r) === 'fail').map(r => r.subjectName || r.subjectId);
  const absent = rows.filter(r => rowState(r) === 'absent').map(r => r.subjectName || r.subjectId);
  const parts: string[] = [];
  if (failed.length) parts.push(`below the pass mark in ${joinWords(failed)}`);
  if (absent.length) parts.push(`absent for ${joinWords(absent)}`);
  return parts.length ? `Not passed in ${exam}: ${parts.join('; ')}.` : `Not passed in ${exam}.`;
}

function rowPct(r: any): number {
  const max = Number(r?.maxMarks) || 0;
  return max > 0 ? Math.round(((Number(r?.marksObtained) || 0) / max) * 100) : 0;
}

/** Absent / not held first, so those rows don't read as a 0 or a fail. */
function rowState(r: any): RowState {
  if (r?.notScheduled) return 'unscheduled';
  if (r?.absent) return 'absent';
  if (r?.passed === true) return 'pass';
  if (r?.passed === false) return 'fail';
  return rowPct(r) >= 35 ? 'pass' : 'fail';
}

// ── Final report card ──────────────────────────────────────────────────

export function staffFinalPdf(f: any, ctx: StaffPdfContext, logo: PdfLogo | null): jsPDF {
  return buildFinalReportPdf(finalView(f, ctx), logo, gradeBands());
}

export function finalPdfName(f: any): string {
  return fileName('final-report-card', f?.academicYearLabel || '', f?.studentName);
}

function finalView(f: any, ctx: StaffPdfContext): FinalPdfView {
  const gt = f.grandTotal || {};
  const slots: any[] = f.slots || [];
  const done = f.overallStatus === 'COMPLETED';
  const pair = (a: unknown, b: unknown) => (a == null ? '-' : `${num(a)}/${num(b)}`);
  const cell = (row: any, slot: any) => ((row?.perSlot as any[]) || []).find(c => c.slotKey === slot?.slotKey) || null;
  const slotState = (s: string): 'done' | 'progress' | 'pending' => {
    const v = (s || '').toUpperCase();
    return v === 'COMPLETED' ? 'done' : v === 'IN_PROGRESS' ? 'progress' : 'pending';
  };
  const slotsDone = slots.filter(s => slotState(s.status) === 'done').length;
  const seal: Seal = !done ? 'sofar' : gt.passed ? 'pass' : 'fail';
  const section = f.sectionName || ctx.sectionName || ctx.student?.sectionName || '';

  return {
    title: 'Final report card',
    school: letterhead(ctx.school),
    student: {
      name: f.studentName || '',
      facts: studentFacts(ctx.student, (f.className || '') + (section ? ' · ' + section : ''), f.academicYearLabel || '', []),
      aside: f.scheme?.name ? { label: 'Exam scheme', value: f.scheme.name } : undefined,
    },
    summary: {
      seal,
      grade: gt.grade || '-',
      label: done ? 'Grand total' : 'Grand total so far',
      pct: String(gt.percentage ?? 0),
      marks: `${num(gt.weightObtained)} out of ${num(gt.weightMax)} marks`,
      message: done
        ? (gt.passed ? `Final result: passed with grade ${gt.grade || '-'}.` : `Final result: not passed. Grade ${gt.grade || '-'}.`)
        : `Result so far, from ${slotsDone} of ${slots.length} exams. It can still change.`,
      projection: gt.projectedPercentage != null && !done
        ? `At the current pace, the final result would land near ${gt.projectedPercentage}%.`
        : '',
      tiles: tiles(highlights(((f.subjectRollup as any[]) || [])
        .filter(r => Number(r.totalWeightMax) > 0)
        .map(r => ({ name: r.subjectName, pct: Math.round(Number(r.percentage) || 0) }))), f.rank?.section, f.rank?.classWide, f.className),
    },
    steps: slots.map(s => ({
      label: s.label,
      term: s.term || '',
      raw: pair(s.rawObtained, s.rawMax),
      counts: s.includedInGrandTotal ? pair(s.weightObtained, s.weightMax) : 'Not counted',
      pct: s.percentage != null ? s.percentage + '%' : '-',
      state: slotState(s.status),
      stateLabel: { done: 'Done', progress: 'Marking', pending: 'Not yet' }[slotState(s.status)],
      counted: !!s.includedInGrandTotal,
    })),
    stepsTotal: f.grandTotal
      ? { raw: pair(gt.rawObtained, gt.rawMax), counts: pair(gt.weightObtained, gt.weightMax), pct: (gt.percentage ?? 0) + '%' }
      : null,
    rollup: (f.subjectRollup as any[])?.length
      ? {
          heads: slots.map(s => ({ label: s.label, counted: !!s.includedInGrandTotal })),
          rows: (f.subjectRollup as any[]).map(r => ({
            name: r.subjectName,
            cells: slots.map(s => { const c = cell(r, s); return c ? pair(c.weightObtained, c.weightMax) : '-'; }),
            total: pair(r.totalWeightObtained, r.totalWeightMax),
            grade: r.grade || '-',
            gradeTone: gradeTone(r.grade),
          })),
          grand: f.grandTotal ? { total: pair(gt.weightObtained, gt.weightMax), grade: gt.grade || '-', gradeTone: gradeTone(gt.grade) } : null,
        }
      : null,
  };
}

// ── Shared pieces ──────────────────────────────────────────────────────

function letterhead(s: PdfSchool): Letterhead {
  return { name: s.name, tagline: s.tagline, address: s.address, contact: contactLine(s) };
}

/** Same colours as the student PDF: 70%+ green, 40 to 69% amber, F red. */
function gradeTone(grade: string | null | undefined): Tone {
  const g = (grade || '').toUpperCase();
  if (g === 'A+' || g === 'A' || g === 'B+') return 'good';
  if (g === 'B' || g === 'C' || g === 'D') return 'watch';
  if (g === 'F') return 'low';
  return 'none';
}

function gradeBands(): GradeBand[] {
  return GRADE_SCALE.map(g => ({ ...g, tone: gradeTone(g.grade) }));
}

/** Admission no., roll no., class … for the top of the PDF. Empty ones are left out. */
function studentFacts(me: any, classText: string, year: string, extra: PdfFact[]): PdfFact[] {
  const s = me || {};
  return [
    { label: 'Admission no.', value: s.admissionNumber || '' },
    { label: 'Roll no.', value: s.rollNumber || '' },
    { label: 'Class', value: classText || '' },
    { label: 'Date of birth', value: shortDate(s.dateOfBirth) },
    { label: 'Academic year', value: year || '' },
    ...extra,
  ];
}

/** Best subject and the one to practise (only when 10+ points behind). */
function highlights(list: Highlight[]): { best: Highlight | null; weak: Highlight | null } {
  const sorted = [...list].sort((a, b) => b.pct - a.pct);
  if (sorted.length < 2) return { best: null, weak: null };
  const best = sorted[0], last = sorted[sorted.length - 1];
  return { best, weak: best.pct - last.pct >= 10 ? last : null };
}

/** Rank and best / practise-more boxes. */
function tiles(hl: { best: Highlight | null; weak: Highlight | null }, section: number, classWide: number, className: string): PdfTile[] {
  const rank = (n: number) => (n && n > 0 ? '#' + n : '-');
  const out: PdfTile[] = [
    { label: 'Section rank', value: rank(section), sub: className ? 'in ' + className : '' },
    { label: 'Class rank', value: rank(classWide), sub: 'all sections' },
  ];
  if (hl.best) out.push({ label: 'Best subject', value: hl.best.pct + '%', sub: hl.best.name });
  if (hl.weak) out.push({ label: 'Practise more', value: hl.weak.pct + '%', sub: hl.weak.name });
  return out;
}

function num(n: unknown): string {
  const v = Number(n);
  return Number.isFinite(v) ? String(Math.round(v * 100) / 100) : '-';
}

/** ["Maths", "Science", "English"] → "Maths, Science and English". */
function joinWords(items: string[]): string {
  if (items.length <= 1) return items[0] || '';
  return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
}

/** "2011-03-12" → "12 Mar 2011"; empty when missing. */
function shortDate(value: unknown): string {
  if (!value) return '';
  const d = new Date(String(value));
  return isNaN(d.getTime()) ? String(value) : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "report-card-FA1-Bhavya-Iyer.pdf" */
function fileName(kind: string, what: string, student: string): string {
  const slug = (s: string) => (s || '').trim().replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return [kind, slug(what), slug(student)].filter(Boolean).join('-') + '.pdf';
}
