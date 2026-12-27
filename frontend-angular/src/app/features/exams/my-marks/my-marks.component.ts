import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { ApiService } from '../../../core/services/api.service';
import { SubjectService } from '../../../core/services/subject.service';
import { AcademicYear } from '../../../core/models';

type Tone = 'good' | 'watch' | 'low' | 'none';

interface MarkRow {
  examId: string;
  examName: string;
  /** Exam short name ("FA1", "SA1"): the part of exam.name before the subject. */
  exam: string;
  subjectId: string;
  subjectName: string;
  examDate: string;
  /** null when no number was entered (absent). */
  marksObtained: number | null;
  maxMarks: number;
  percentage: number;
  grade: string;
  passed: boolean;
}

interface ExamStat { key: string; date: string; avg: number; papers: number; }

interface SubjectCard {
  subjectId: string;
  name: string;
  avg: number | null;
  tone: Tone;
  rows: MarkRow[];
  /** Change from the exam before the latest one, in % points. */
  change: number | null;
}

interface Insight { icon: string; text: string; tone: Tone | 'info'; }

interface Upcoming { date: string; exam: string; subject: string; time: string; }

/**
 * The year's final result, worked out by the school's exam scheme on the
 * server (the same numbers My Report Card shows on its Final tab). Which
 * exams count, their weights and any FA marks carried into an SA are all
 * decided by the scheme, never here.
 */
interface FinalView {
  pct: number;
  grade: string;
  passed: boolean;
  obtained: number;
  max: number;
  passMark: number;
  /** Exams that count towards the final ("SA2", or "SA1", "SA2" …). */
  counted: string[];
  /** Counted exams that are not fully marked yet. */
  pending: string[];
  /** True once every counted exam is marked: the final is ready. */
  ready: boolean;
  bySubject: Map<string, { pct: number; passed: boolean }>;
}

@Component({
  selector: 'app-my-marks',
  standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule, MatSelectModule, MatProgressSpinnerModule],
  templateUrl: './my-marks.component.html',
  styleUrl: './my-marks.component.scss',
})
export class MyMarksComponent implements OnInit {
  readonly ringLength = 2 * Math.PI * 52;

  isLoading = false;
  isYearLoaded = false;

  academicYears: AcademicYear[] = [];
  selectedAcademicYearId = '';

  /** Every mark for the year, before the exam filter. */
  allMarks: MarkRow[] = [];
  /** Exam short names in the order they were held. */
  examOptions: string[] = [];
  /** '' = all exams. */
  selectedExam = '';
  /** True when the year has any exam for this class (marks or not). */
  yearHasExams = false;

  // What the page shows (rebuilt on every change).
  rows: MarkRow[] = [];
  subjects: SubjectCard[] = [];
  exams: ExamStat[] = [];
  insights: Insight[] = [];
  upcoming: Upcoming[] = [];

  avg = 0;
  /** Scheme final for the year; null when the class has no exam scheme. */
  finalInfo: FinalView | null = null;
  /** The big number is the scheme final (all exams view, final ready). */
  showFinal = false;
  papers = 0;
  passedCount = 0;
  best: SubjectCard | null = null;
  weak: SubjectCard | null = null;

  className = '';
  sectionName = '';

  private examsMap: Record<string, any> = {};
  /** Subject names for this year's exams, by subjectId. */
  private subjectNames = new Map<string, string>();
  private scopedExams: any[] = [];
  private myClassId = '';
  private mySectionId = '';
  private studentProfileLoaded = false;
  private readonly today = isoDate(new Date());

  constructor(private api: ApiService, private subjectService: SubjectService) {}

  ngOnInit(): void {
    // The student's class and section decide which exams belong to them.
    this.api.getMyStudentProfile().subscribe({
      next: (res) => {
        const s = res?.data as any;
        this.myClassId = s?.classId || '';
        this.mySectionId = s?.sectionId || '';
        this.className = s?.className || '';
        this.sectionName = s?.sectionName || '';
        this.studentProfileLoaded = true;
        if (this.isYearLoaded) this.rescope();
      },
      error: () => { this.studentProfileLoaded = true; },
    });

    this.api.getAcademicYears().subscribe({
      next: (res) => {
        const list = (res.data as any[]) || [];
        this.academicYears = list;
        const current = list.find((y) => y.current) || list[0];
        if (current) {
          this.selectedAcademicYearId = current.academicYearId;
          this.loadForYear();
        } else {
          this.isYearLoaded = true;
        }
      },
      error: () => { this.isYearLoaded = true; },
    });
  }

  onYearChange(): void {
    this.selectedExam = '';
    this.loadForYear();
  }

  showExam(key: string): void {
    this.selectedExam = this.selectedExam === key ? '' : key;
    this.rebuild();
  }

  // ── Labels ────────────────────────────────────────────────────────────

  get subtitle(): string {
    return [this.className, this.sectionName ? `Section ${this.sectionName}` : ''].filter(Boolean).join(' · ');
  }

  get yearLabel(): string {
    return this.academicYears.find(y => y.academicYearId === this.selectedAcademicYearId)?.label || '';
  }

  /** The big number: the scheme final when it is ready, else the average. */
  get headline(): number {
    return this.showFinal ? this.finalInfo!.pct : this.avg;
  }

  get grade(): string {
    return this.showFinal ? this.finalInfo!.grade : gradeFor(this.avg);
  }

  /** Small word above the big number, so nobody mistakes an average for the final. */
  get ringCaption(): string {
    if (this.showFinal) return 'Final';
    if (this.selectedExam) return `${this.selectedExam} average`;
    return this.finalInfo ? 'Average so far' : 'Average';
  }

  get scopeLabel(): string {
    if (this.selectedExam) return `${this.selectedExam} result`;
    const year = this.yearLabel ? this.yearLabel + ' · ' : '';
    return this.showFinal ? `${year}final result` : `${year}all exams`;
  }

  get tone(): Tone {
    if (this.showFinal) return this.finalInfo!.passed ? toneFor(this.finalInfo!.pct) : 'low';
    return this.papers ? toneFor(this.avg) : 'none';
  }

  get toneLabel(): string {
    if (this.showFinal) return this.finalInfo!.passed ? 'Passed' : 'Not passed';
    return { good: 'Doing well', watch: 'Can do better', low: 'Needs attention', none: 'No marks yet' }[this.tone];
  }

  get ringOffset(): number {
    return this.ringLength * (1 - Math.min(100, Math.max(0, this.headline)) / 100);
  }

  get failedCount(): number {
    return this.papers - this.passedCount;
  }

  /** How the big number was worked out, in one plain line. */
  get basisNote(): string {
    const f = this.finalInfo;
    if (this.showFinal && f) {
      return `Counted the school's way (${joinWords(f.counted)}), same as your report card.`;
    }
    if (this.selectedExam) {
      return `Average of your ${this.papers} ${this.selectedExam} ${this.papers === 1 ? 'paper' : 'papers'}.`;
    }
    if (f && f.pending.length) {
      return `Average of all ${this.papers} papers so far. Your final result comes after ${joinWords(f.pending)}.`;
    }
    return `Average of all ${this.papers} papers this year.`;
  }

  /** One plain sentence about where things stand. */
  get message(): string {
    if (!this.papers) return 'Marks will show here once your teachers enter them.';
    const f = this.finalInfo;
    if (this.showFinal && f) {
      const score = `${round1(f.pct)}% (Grade ${f.grade})`;
      if (!f.passed) {
        return `Final result ${score} is below the pass mark of ${f.passMark}%. Extra practice in ${this.weak?.name || 'the weaker subjects'} will help most.`;
      }
      return this.best ? `Passed with ${score}. Strongest in ${this.best.name}.` : `Passed with ${score}.`;
    }
    const scope = this.selectedExam ? `in ${this.selectedExam}` : 'this year';
    if (this.failedCount) {
      return `Not passed in ${this.failedCount} ${this.failedCount === 1 ? 'paper' : 'papers'} ${scope}. Extra practice in ${this.weak?.name || 'that subject'} will help most.`;
    }
    if (this.tone === 'good') return `Great work ${scope}! Strongest in ${this.best?.name}.`;
    return this.weak && this.weak !== this.best
      ? `Passed every paper ${scope}. More practice in ${this.weak.name} can lift the average.`
      : `Passed every paper ${scope}.`;
  }

  get examTrend(): { text: string; up: boolean } | null {
    const done = this.exams.filter(e => e.papers);
    if (done.length < 2) return null;
    const [prev, last] = done.slice(-2);
    const diff = round1(last.avg - prev.avg);
    if (!diff) return { text: `Same as ${prev.key}`, up: true };
    return { text: `${diff > 0 ? '+' : ''}${diff}% from ${prev.key}`, up: diff > 0 };
  }

  toneOf(row: MarkRow): Tone {
    if (row.marksObtained == null) return 'none';
    if (!row.passed) return 'low';
    return row.percentage >= 70 ? 'good' : 'watch';
  }

  rowLabel(row: MarkRow): string {
    const date = row.examDate ? ' · ' + shortDate(row.examDate) : '';
    if (row.marksObtained == null) return `${row.exam}${date}: absent`;
    return `${row.exam}${date}: ${row.marksObtained} out of ${row.maxMarks}, ${row.percentage}%, grade ${row.grade}${row.passed ? '' : ', not passed'}`;
  }

  /** "Social Studies" → "SS", "Maths" → "MA". */
  initials(name: string): string {
    const words = (name || '').split(/[\s&/-]+/).filter(Boolean);
    if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
    return (words[0] || '?').slice(0, 2).toUpperCase();
  }

  dateParts(iso: string): { day: string; month: string; weekday: string } {
    const d = localDate(iso);
    return {
      day: String(d.getDate()),
      month: d.toLocaleDateString('en-IN', { month: 'short' }).toUpperCase(),
      weekday: d.toLocaleDateString('en-IN', { weekday: 'short' }),
    };
  }

  whenLabel(iso: string): string {
    const days = Math.round((localDate(iso).getTime() - localDate(this.today).getTime()) / 86400000);
    if (days <= 0) return 'Today';
    if (days === 1) return 'Tomorrow';
    return `In ${days} days`;
  }

  // ── Loading ───────────────────────────────────────────────────────────

  private loadForYear(): void {
    if (!this.selectedAcademicYearId) return;
    this.isLoading = true;
    forkJoin({
      exams: this.api.getExams({ academicYearId: this.selectedAcademicYearId }).pipe(catchError(() => of({ data: [] as any[] } as any))),
      marks: this.api.getMyMarks(this.selectedAcademicYearId).pipe(catchError(() => of({ data: [] as any[] } as any))),
      // Same call My Report Card makes for its Final tab. Null (or an error)
      // means the class has no exam scheme: the page falls back to averages.
      final: this.api.getMyFinalReportCard(this.selectedAcademicYearId).pipe(catchError(() => of(null))),
    }).subscribe(({ exams, marks, final }) => {
      this.finalInfo = toFinalView(final?.data);
      this.examsMap = {};
      const exList: any[] = (exams?.data as any[]) || [];
      exList.forEach((e: any) => { this.examsMap[e.examId] = e; });
      this.scopedExams = this.scopeToStudent(exList);

      const ids = unique(this.scopedExams.map((e: any) => e?.subjectId).filter(Boolean));
      const finish = () => {
        this.allMarks = this.buildMarkRows((marks?.data as any[]) || []);
        this.rescope();
        this.isLoading = false;
        this.isYearLoaded = true;
      };
      this.subjectNames.clear();
      if (ids.length) {
        this.subjectService.getSubjectsByIds(ids).subscribe({
          next: (subs) => { subs.forEach(s => this.subjectNames.set(s.subjectId, s.name)); finish(); },
          error: () => finish(),
        });
      } else {
        finish();
      }
    });
  }

  /** Exams for the student's own class and section only. */
  private scopeToStudent(exams: any[]): any[] {
    if (!this.studentProfileLoaded || !this.myClassId) return exams;
    return exams.filter((e: any) => {
      if (e?.classId && e.classId !== this.myClassId) return false;
      if (e?.sectionId && this.mySectionId && e.sectionId !== this.mySectionId) return false;
      return true;
    });
  }

  /** Re-apply class scoping (the profile can arrive after the exams) and rebuild. */
  private rescope(): void {
    this.scopedExams = this.scopeToStudent(Object.values(this.examsMap));
    this.yearHasExams = this.scopedExams.length > 0 || this.allMarks.length > 0;

    // Exams in the order they were held (earliest date first).
    const first = new Map<string, string>();
    [...this.scopedExams.map(e => ({ exam: examNamePrefix(e), examDate: dateOf(e.examDate) })), ...this.allMarks]
      .forEach(x => {
        if (!x.exam) return;
        const d = x.examDate || '9999';
        if (!first.has(x.exam) || d < first.get(x.exam)!) first.set(x.exam, d);
      });
    const withMarks = new Set(this.allMarks.map(m => m.exam));
    this.examOptions = [...first.entries()]
      .filter(([k]) => withMarks.has(k))
      .sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0], undefined, { numeric: true }))
      .map(([k]) => k);
    if (this.selectedExam && !this.examOptions.includes(this.selectedExam)) this.selectedExam = '';

    this.upcoming = this.buildUpcoming();
    this.rebuild();
  }

  private buildMarkRows(rawMarks: any[]): MarkRow[] {
    return rawMarks
      .map((m: any) => {
        const exam = this.examsMap[m.examId];
        if (!exam) return null; // exam outside the chosen year (or deleted)
        // Combined exams (Theory + Practical …) keep only the first part's
        // max in exam.maxMarks; add up the parts when they are there.
        const comps = Array.isArray(exam.components) ? exam.components : [];
        const maxMarks = comps.length > 0
          ? comps.reduce((sum: number, c: any) => sum + (Number(c?.maxMarks) || 0), 0)
          : (exam.maxMarks || 100);
        const got = m.marksObtained == null ? null : Number(m.marksObtained);
        const pct = got != null && maxMarks > 0 ? (got / maxMarks) * 100 : 0;
        return {
          examId: exam.examId,
          examName: exam.name || 'Exam',
          exam: examNamePrefix(exam),
          subjectId: exam.subjectId || '-',
          subjectName: this.subjectName(exam),
          examDate: dateOf(exam.examDate),
          marksObtained: got,
          maxMarks,
          percentage: round1(pct),
          grade: m.grade || '-',
          passed: m.passed ?? m.isPassed ?? false,
        } as MarkRow;
      })
      .filter((r): r is MarkRow => r !== null);
  }

  private subjectName(exam: any): string {
    return this.subjectNames.get(exam?.subjectId) || exam?.subjectName
      || this.subjectService.getSubjectName(exam?.subjectId) || 'Subject';
  }

  // ── Building the view ─────────────────────────────────────────────────

  private rebuild(): void {
    const order = (k: string) => { const i = this.examOptions.indexOf(k); return i < 0 ? 999 : i; };
    this.rows = (this.selectedExam ? this.allMarks.filter(m => m.exam === this.selectedExam) : this.allMarks)
      .slice().sort((a, b) => order(a.exam) - order(b.exam));

    // Headline numbers: the same average as before (mean of each paper's %).
    const scored = this.rows.filter(r => r.marksObtained != null);
    this.papers = scored.length;
    this.passedCount = scored.filter(r => r.passed).length;
    this.avg = scored.length ? round1(scored.reduce((s, r) => s + r.percentage, 0) / scored.length) : 0;
    this.showFinal = !this.selectedExam && !!this.finalInfo?.ready && scored.length > 0;

    // One card per subject. With the final ready, each subject shows its
    // own scheme final (as on the report card); otherwise its average.
    const bySubject = new Map<string, MarkRow[]>();
    this.rows.forEach(r => {
      if (!bySubject.has(r.subjectId)) bySubject.set(r.subjectId, []);
      bySubject.get(r.subjectId)!.push(r);
    });
    this.subjects = [...bySubject.entries()].map(([subjectId, rows]) => {
      const done = rows.filter(r => r.marksObtained != null);
      const change = done.length >= 2 ? round1(done[done.length - 1].percentage - done[done.length - 2].percentage) : null;
      const fin = this.showFinal ? this.finalInfo!.bySubject.get(subjectId) : undefined;
      if (fin) {
        return { subjectId, name: rows[0].subjectName, avg: fin.pct, tone: fin.passed ? toneFor(fin.pct) : 'low' as Tone, rows, change };
      }
      const avg = done.length ? round1(done.reduce((s, r) => s + r.percentage, 0) / done.length) : null;
      return { subjectId, name: rows[0].subjectName, avg, tone: avg == null ? 'none' as Tone : toneFor(avg), rows, change };
    }).sort((a, b) => a.name.localeCompare(b.name));

    const ranked = this.subjects.filter(s => s.avg != null).sort((a, b) => b.avg! - a.avg!);
    this.best = ranked[0] || null;
    this.weak = ranked.length > 1 ? ranked[ranked.length - 1] : null;

    // Exam by exam (always every exam, so the trend stays visible).
    this.exams = this.examOptions.map(key => {
      const list = this.allMarks.filter(m => m.exam === key && m.marksObtained != null);
      return {
        key,
        date: list.map(m => m.examDate).filter(Boolean).sort()[0] || '',
        avg: list.length ? round1(list.reduce((s, m) => s + m.percentage, 0) / list.length) : 0,
        papers: list.length,
      };
    });

    this.insights = this.buildInsights();
  }

  /** Plain-language notes from the year's marks. */
  private buildInsights(): Insight[] {
    const out: Insight[] = [];
    const scored = this.allMarks.filter(m => m.marksObtained != null);
    if (!scored.length) return out;

    const failed = scored.filter(m => !m.passed);
    if (failed.length === 1) {
      out.push({ icon: 'error_outline', tone: 'low', text: `Not passed in ${failed[0].subjectName} (${failed[0].exam}).` });
    } else if (failed.length > 1) {
      const list = failed.slice(0, 3).map(m => `${m.subjectName} (${m.exam})`).join(', ');
      out.push({ icon: 'error_outline', tone: 'low', text: `Not passed in ${failed.length} papers: ${list}${failed.length > 3 ? ' and more' : ''}.` });
    }

    // Change between each subject's last two exams.
    const changes: { name: string; from: MarkRow; to: MarkRow; diff: number }[] = [];
    const order = (k: string) => this.examOptions.indexOf(k);
    unique(scored.map(m => m.subjectId)).forEach(id => {
      const list = scored.filter(m => m.subjectId === id).sort((a, b) => order(a.exam) - order(b.exam));
      if (list.length < 2) return;
      const [from, to] = list.slice(-2);
      changes.push({ name: to.subjectName, from, to, diff: round1(to.percentage - from.percentage) });
    });
    const up = changes.filter(c => c.diff >= 5).sort((a, b) => b.diff - a.diff)[0];
    if (up) out.push({ icon: 'trending_up', tone: 'good', text: `${up.name} went up from ${Math.round(up.from.percentage)}% in ${up.from.exam} to ${Math.round(up.to.percentage)}% in ${up.to.exam}.` });
    const down = changes.filter(c => c.diff <= -10).sort((a, b) => a.diff - b.diff)[0];
    if (down) out.push({ icon: 'trending_down', tone: 'watch', text: `${down.name} went down from ${Math.round(down.from.percentage)}% in ${down.from.exam} to ${Math.round(down.to.percentage)}% in ${down.to.exam}.` });

    const full = scored.filter(m => m.percentage >= 100);
    if (full.length === 1) out.push({ icon: 'emoji_events', tone: 'good', text: `Full marks in ${full[0].subjectName} (${full[0].exam})!` });
    else if (full.length > 1) out.push({ icon: 'emoji_events', tone: 'good', text: `Full marks in ${full.length} papers!` });

    const absent = this.allMarks.filter(m => m.marksObtained == null);
    if (absent.length) {
      out.push({ icon: 'event_busy', tone: 'watch', text: absent.length === 1
        ? `Absent for ${absent[0].subjectName} (${absent[0].exam}).`
        : `Absent for ${absent.length} papers.` });
    }

    if (!out.length) {
      out.push(toneFor(round1(scored.reduce((s, m) => s + m.percentage, 0) / scored.length)) === 'good'
        ? { icon: 'verified', tone: 'good', text: 'Results are strong and steady. Keep it up!' }
        : { icon: 'tips_and_updates', tone: 'info', text: 'Results are steady. A little daily revision can lift every subject.' });
    }
    return out.slice(0, 4);
  }

  /** Exams for this class from today on that have no mark yet. */
  private buildUpcoming(): Upcoming[] {
    const marked = new Set(this.allMarks.map(m => m.examId));
    return this.scopedExams
      .filter(e => dateOf(e.examDate) >= this.today && !marked.has(e.examId) && e.status !== 'CANCELLED')
      .sort((a, b) => dateOf(a.examDate).localeCompare(dateOf(b.examDate)) || (a.startTime || '').localeCompare(b.startTime || ''))
      .slice(0, 4)
      .map(e => ({ date: dateOf(e.examDate), exam: examNamePrefix(e), subject: this.subjectName(e), time: clock(e.startTime) }));
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────

/** Read the Final report card (FinalReportCardDto) into what this page needs. */
function toFinalView(d: any): FinalView | null {
  const gt = d?.grandTotal;
  const counted = ((d?.slots as any[]) || []).filter(s => s && s.includedInGrandTotal !== false);
  if (!gt || !counted.length || !(Number(gt.weightMax) > 0)) return null;
  const bySubject = new Map<string, { pct: number; passed: boolean }>();
  ((d.subjectRollup as any[]) || []).forEach(r => {
    if (r?.subjectId && Number(r.totalWeightMax) > 0) {
      bySubject.set(r.subjectId, { pct: round1(Number(r.percentage) || 0), passed: !!r.passed });
    }
  });
  const pct = Number(gt.percentage) || 0;
  return {
    pct,
    grade: gt.grade && gt.grade !== '—' ? gt.grade : gradeFor(pct),
    passed: !!gt.passed,
    obtained: Number(gt.weightObtained) || 0,
    max: Number(gt.weightMax) || 0,
    passMark: Number(d.scheme?.passingPercent) || 35,
    counted: counted.map(s => s.label || s.slotKey).filter(Boolean),
    pending: counted.filter(s => s.status !== 'COMPLETED').map(s => s.label || s.slotKey).filter(Boolean),
    ready: d.overallStatus === 'COMPLETED' && Number(gt.weightObtained) > 0,
    bySubject,
  };
}

/** ["SA1", "SA2"] → "SA1 and SA2"; three or more → "FA1, FA2 and SA1". */
function joinWords(list: string[]): string {
  if (list.length <= 1) return list[0] || '';
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

/** "FA1 · Kannada" → "FA1". Falls back to examType for old exams without a name. */
function examNamePrefix(e: any): string {
  const name = (e?.name || '').toString();
  if (name) {
    let cut = -1;
    for (const sep of [' · ', ' — ', ' - ']) {
      const i = name.indexOf(sep);
      if (i > 0 && (cut < 0 || i < cut)) cut = i;
    }
    return (cut > 0 ? name.substring(0, cut) : name).trim();
  }
  return (e?.examType || '').toString();
}

function toneFor(p: number): Tone {
  if (p >= 70) return 'good';
  if (p >= 40) return 'watch';
  return 'low';
}

/** Same scale the page used before, so the overall grade does not change. */
function gradeFor(p: number): string {
  if (p >= 90) return 'A+';
  if (p >= 80) return 'A';
  if (p >= 70) return 'B+';
  if (p >= 60) return 'B';
  if (p >= 50) return 'C';
  if (p >= 40) return 'D';
  return 'F';
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function unique<T>(list: T[]): T[] {
  return [...new Set(list)];
}

function dateOf(v: any): string {
  return v ? String(v).slice(0, 10) : '';
}

function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function localDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function shortDate(iso: string): string {
  return localDate(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/** "14:30" → "2:30 PM". */
function clock(t?: string): string {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  if (isNaN(h)) return '';
  return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
