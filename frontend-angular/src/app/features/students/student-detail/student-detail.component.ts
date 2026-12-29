import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { catchError, forkJoin, of } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { AttendanceCounts, ExamMarkRow, StudentProfileSummary } from '../../../core/models';
import {
  MONTHS, ageOn, birthdayText, dayText, daysToBirthday, genderOf, genderText, hueFor, parseDate, phoneHref,
} from '../student-format';

type Tab = 'attendance' | 'exams' | 'tests';
type Level = 'good' | 'warn' | 'bad';
type MarkStatus = 'PENDING' | 'PASSED' | 'FAILED';

/** One exam (e.g. "FA1"): a column of the marks grid. */
interface ExamGroup {
  title: string;
  dates: string;
  /** Dates for the column head: "8 Dec", "8–13 Dec". */
  short: string;
  /** Earliest date in the group, for ordering ('' when none is set). */
  first: string;
  rows: ExamMarkRow[];
  passed: number;
  failed: number;
  pending: number;
}

/** One subject: a row of the marks grid, a cell per exam. */
interface MarkRow {
  title: string;
  cells: (ExamMarkRow | null)[];
  /** Trend line points across the exams with marks (SVG, 64 × 24). */
  spark: string;
  last: { x: number; y: number } | null;
}

/** One Other Assessments test, worked out the same way as the student's own page. */
interface TestRow {
  id: string;
  name: string;
  type: string;
  day: string;
  month: string;
  date: string;
  marks: { name: string; got: number | null; max: number }[];
  total: number;
  max: number;
  /** Marks so far out of the full test total, one decimal. */
  pct: number;
  marked: boolean;
  pending: number;
  level: Level | '';
  rank: number | null;
  /** Students ranked on the test. */
  of: number;
  remark: string;
}

/** The attendance mark schools treat as the minimum. */
const TARGET = 75;

@Component({
  selector: 'app-student-detail',
  standalone: true,
  imports: [CommonModule, RouterLink, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './student-detail.component.html',
  styleUrl: './student-detail.component.scss',
})
export class StudentDetailComponent implements OnInit {
  isLoading = true;
  notFound = false;
  summary: StudentProfileSummary | null = null;
  tab: Tab = 'attendance';
  /** The school's setting: whole-day attendance, or a mark per subject class. */
  attendanceMode: 'DAY_WISE' | 'SUBJECT_WISE' = 'DAY_WISE';

  // Worked out once the student loads.
  hue = 'indigo';
  gender: '' | 'm' | 'f' | 'o' = '';
  genderLabel = '—';
  dob = '—';
  age: number | null = null;
  /** Days until the next birthday (0 = today), or -1 without a date of birth. */
  bdayIn = -1;
  groups: ExamGroup[] = [];
  marks: MarkRow[] = [];
  examCount = { passed: 0, failed: 0, pending: 0 };
  /** Other Assessments: false when they could not be loaded (the tab is hidden then). */
  testsOk = false;
  tests: TestRow[] = [];
  testAvg: number | null = null;
  bestRank: number | null = null;

  /** The mark tapped in the grid, shown in full under it. */
  picked: { e: ExamMarkRow; exam: string } | null = null;

  readonly target = TARGET;

  constructor(
    private api: ApiService,
    private route: ActivatedRoute,
    private router: Router,
  ) {}

  ngOnInit(): void {
    const studentId = this.route.snapshot.paramMap.get('studentId');
    if (!studentId) {
      this.isLoading = false;
      this.notFound = true;
      return;
    }
    forkJoin({
      res: this.api.getStudentProfileSummary(studentId),
      mode: this.api.getAttendanceMode().pipe(catchError(() => of(null))),
      tests: this.api.getStudentOtherAssessments(studentId).pipe(catchError(() => of(null))),
    }).subscribe({
      next: ({ res, mode, tests }) => {
        if (tests && Array.isArray(tests.data)) {
          this.testsOk = true;
          this.prepareTests(tests.data);
        }
        this.attendanceMode = mode?.data?.mode === 'SUBJECT_WISE' ? 'SUBJECT_WISE' : 'DAY_WISE';
        this.summary = res?.data || null;
        if (this.summary) this.prepare(this.summary);
        else this.notFound = true;
        this.isLoading = false;
      },
      error: () => {
        this.isLoading = false;
        this.notFound = true;
      },
    });
  }

  back(): void {
    this.router.navigate(['/my-students'], { queryParams: this.listParams });
  }

  /** Opens My Students on this student's class, for Back and the breadcrumb. */
  get listParams(): { section: string } | null {
    const s = this.summary?.student;
    const key = s?.sectionId || s?.classId;
    return key ? { section: key } : null;
  }

  // ── Header ──

  /** "11th — A · 2026-2027" */
  subtitleText(): string {
    const s = this.summary?.student;
    if (!s) return '';
    const cls = s.className || '';
    const sec = s.sectionName ? ' — ' + s.sectionName : '';
    const yr = s.academicYearLabel ? ' · ' + s.academicYearLabel : '';
    return `${cls}${sec}${yr}`;
  }

  initial(): string {
    const name = this.summary?.student?.name || '?';
    return name.charAt(0).toUpperCase();
  }

  get bdayText(): string {
    return birthdayText(this.bdayIn);
  }

  phoneHref(phone: string | undefined): string {
    return phoneHref(phone);
  }

  // ── Attendance ──

  /**
   * The overall counts to show. The server adds up the subject classes when
   * there are no whole-day records; in a day-wise school those are stray
   * subject marks, not days, so nothing is shown then.
   */
  get overall(): AttendanceCounts | null {
    const o = this.summary?.attendance?.overall;
    if (!o || !o.total) return null;
    if (this.attendanceMode === 'DAY_WISE' && this.overallFromSubjects) return null;
    return o;
  }

  /** Subject-wise attendance only for schools that mark it per subject, like the other pages. */
  get showSubjects(): boolean {
    return this.attendanceMode === 'SUBJECT_WISE' && (this.summary?.attendance?.bySubject || []).length > 0;
  }

  /** "day" / "days", or "class" / "classes" when the overall counts subject classes. */
  unit(n: number): string {
    const classes = this.attendanceMode === 'SUBJECT_WISE' && this.overallFromSubjects;
    return classes ? (n === 1 ? 'class' : 'classes') : (n === 1 ? 'day' : 'days');
  }

  /** True when the server built the overall counts from the subject classes. */
  private get overallFromSubjects(): boolean {
    const a = this.summary?.attendance;
    if (!a || !a.bySubject?.length) return false;
    const total = a.bySubject.reduce((n, s) => n + s.total, 0);
    const present = a.bySubject.reduce((n, s) => n + s.present, 0);
    return a.overall.total === total && a.overall.present === present;
  }

  level(p: number): Level {
    if (p >= TARGET) return 'good';
    if (p >= 60) return 'warn';
    return 'bad';
  }

  levelText(p: number): string {
    const l = this.level(p);
    return l === 'good' ? 'Good' : l === 'warn' ? 'Fair' : 'Low';
  }

  /** Width of one part of the days bar. */
  share(n: number, total: number): number {
    return total > 0 ? (n / total) * 100 : 0;
  }

  /** One plain line on where attendance stands against the 75% mark. */
  get attNote(): string {
    const o = this.overall;
    if (!o || !o.total) return '';
    const p = o.present, t = o.total;
    if (p * 100 >= t * TARGET) {
      // Days that can still be missed: largest m with p / (t + m) >= 75%.
      const m = Math.floor((p * 100 - t * TARGET) / TARGET);
      return m > 0
        ? `Can miss ${m} more ${this.unit(m)} and still stay at ${TARGET}% or above`
        : `Right at ${TARGET}%. One more absence takes it below.`;
    }
    // Days present in a row needed: smallest k with (p + k) / (t + k) >= 75%.
    const k = Math.ceil((t * TARGET - p * 100) / (100 - TARGET));
    return `Needs ${k} more ${this.unit(k)} present in a row to reach ${TARGET}%`;
  }

  // ── Exams ──

  markPct(row: { marksObtained?: number; maxMarks: number }): number {
    if (!row.maxMarks || row.marksObtained == null) return 0;
    return Math.round((row.marksObtained / row.maxMarks) * 100);
  }

  markStatus(row: { marksObtained?: number; isPassed?: boolean }): MarkStatus {
    if (row.marksObtained == null) return 'PENDING';
    return row.isPassed ? 'PASSED' : 'FAILED';
  }

  statusText(row: ExamMarkRow): string {
    const s = this.markStatus(row);
    return s === 'PASSED' ? 'Passed' : s === 'FAILED' ? 'Failed' : 'Pending';
  }

  /** Bar colour for a mark: red when failed, green from 75%, amber between. */
  markLevel(row: ExamMarkRow): Level | '' {
    const s = this.markStatus(row);
    if (s === 'PENDING') return '';
    if (s === 'FAILED') return 'bad';
    return this.markPct(row) >= TARGET ? 'good' : 'warn';
  }

  formatDate(d?: string): string {
    return dayText(parseDate(d));
  }

  /** "Kannada", or "Kannada · Theory" for one part of a subject. */
  rowTitle(e: ExamMarkRow): string {
    const part = (e.examName || '').match(/\(([^()]+)\)\s*$/);
    const subject = e.subjectName || examTitle(e);
    return part ? `${subject} · ${part[1].trim()}` : subject;
  }

  pick(e: ExamMarkRow, exam: string): void {
    this.picked = this.picked?.e === e ? null : { e, exam };
  }

  /** What a screen reader says for one cell. */
  cellLabel(e: ExamMarkRow, subject: string, exam: string): string {
    const st = this.statusText(e);
    if (e.marksObtained == null) return `${subject}, ${exam}: out of ${e.maxMarks}, ${st}`;
    return `${subject}, ${exam}: ${e.marksObtained} out of ${e.maxMarks}, ${this.markPct(e)}%`
      + (e.grade ? `, grade ${e.grade}` : '') + `, ${st}`;
  }

  trackGroup(_i: number, g: ExamGroup): string {
    return g.title;
  }

  trackRow(_i: number, r: MarkRow): string {
    return r.title;
  }

  trackTest(_i: number, t: TestRow): string {
    return t.id;
  }

  // ── Setup ──

  /** Totals, % and colours exactly as the student's own Other Assessments page works them out. */
  private prepareTests(list: any[]): void {
    this.tests = list.map(a => {
      const subjects: any[] = a.subjects || [];
      const mine: any[] = a.myMarks || [];
      const markOf = (id: string): number | null => {
        const m = mine.find(x => x.subjectId === id);
        return typeof m?.marksObtained === 'number' ? m.marksObtained : null;
      };
      const total = mine.reduce((n, m) => n + (typeof m.marksObtained === 'number' ? m.marksObtained : 0), 0);
      const max = subjects.reduce((n, s) => n + (s.maxMarks || 0), 0);
      const pct = max > 0 ? Math.round((total / max) * 1000) / 10 : 0;
      const marked = mine.some(m => typeof m.marksObtained === 'number');
      const d = parseDate(a.testDate);
      return {
        id: a.assessmentId,
        name: a.name || 'Test',
        type: a.type || '',
        day: d ? String(d.getDate()) : '—',
        month: d ? MONTHS[d.getMonth()] : '',
        date: dayText(d),
        marks: subjects.map(s => ({ name: s.subjectName || 'Subject', got: markOf(s.subjectId), max: s.maxMarks || 0 })),
        total,
        max,
        pct,
        marked,
        pending: subjects.filter(s => markOf(s.subjectId) === null).length,
        level: marked ? (pct >= 70 ? 'good' : pct >= 40 ? 'warn' : 'bad') : '',
        rank: typeof a.myRank === 'number' && a.myRank > 0 ? a.myRank : null,
        of: a.rankedCount || 0,
        remark: (a.remark || '').trim(),
      } as TestRow;
    });
    const marked = this.tests.filter(t => t.marked);
    this.testAvg = marked.length ? Math.round((marked.reduce((n, t) => n + t.pct, 0) / marked.length) * 10) / 10 : null;
    const ranks = this.tests.map(t => t.rank).filter((r): r is number => r !== null);
    this.bestRank = ranks.length ? Math.min(...ranks) : null;
  }

  private prepare(sum: StudentProfileSummary): void {
    const s = sum.student;
    const born = parseDate(s.dateOfBirth);
    this.hue = hueFor(s.name || '');
    this.gender = genderOf(s.gender);
    this.genderLabel = genderText(s.gender);
    this.dob = dayText(born);
    this.age = born ? ageOn(born) : null;
    this.bdayIn = born ? daysToBirthday(born) : -1;

    // One row per exam and subject ("FA1 · Science"). Group them by the
    // exam ("FA1"), in the order they were held, subjects in date order.
    const groups = new Map<string, ExamGroup>();
    const count = { passed: 0, failed: 0, pending: 0 };
    for (const e of sum.exams || []) {
      const title = examTitle(e);
      let g = groups.get(title);
      if (!g) {
        g = { title, dates: '', short: '', first: '', rows: [], passed: 0, failed: 0, pending: 0 };
        groups.set(title, g);
      }
      g.rows.push(e);
      const st = this.markStatus(e);
      const key = st === 'PASSED' ? 'passed' : st === 'FAILED' ? 'failed' : 'pending';
      g[key]++;
      count[key]++;
    }
    for (const g of groups.values()) {
      g.rows.sort((a, b) => (a.examDate || '').localeCompare(b.examDate || ''));
      const dates = g.rows.map(r => parseDate(r.examDate)).filter((d): d is Date => !!d);
      g.dates = dateSpan(dates);
      g.short = shortSpan(dates);
      g.first = g.rows.find(r => r.examDate)?.examDate || '';
    }
    // By date when both exams have one, else by name (FA1, FA2 … SA2).
    this.groups = [...groups.values()].sort((a, b) =>
      a.first && b.first && a.first !== b.first
        ? a.first.localeCompare(b.first)
        : a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }));
    this.examCount = count;

    // The grid: a row per subject (in the order they first appear), a cell per exam.
    const titles: string[] = [];
    const cells = new Map<string, ExamMarkRow>();
    this.groups.forEach((g, gi) => g.rows.forEach(e => {
      const t = this.rowTitle(e);
      if (!titles.includes(t)) titles.push(t);
      if (!cells.has(t + '|' + gi)) cells.set(t + '|' + gi, e);
    }));
    this.marks = titles.map(title => {
      const row = this.groups.map((_g, gi) => cells.get(title + '|' + gi) || null);
      const pts = row
        .map((e, i) => (e && e.marksObtained != null && e.maxMarks ? { i, p: Math.min(100, this.markPct(e)) } : null))
        .filter((v): v is { i: number; p: number } => !!v);
      const n = Math.max(1, row.length - 1);
      const xy = pts.map(v => ({ x: 3 + (v.i / n) * 58, y: 21 - (v.p / 100) * 18 }));
      return {
        title,
        cells: row,
        spark: xy.length > 1 ? xy.map(v => `${v.x.toFixed(1)},${v.y.toFixed(1)}`).join(' ') : '',
        last: xy.length ? xy[xy.length - 1] : null,
      };
    });
  }
}

/**
 * The exam a row belongs to: the name before its first " · ", " — " or " - "
 * ("FA1 · Science" → "FA1"), the same rule Exam Config uses; else the type.
 */
function examTitle(e: ExamMarkRow): string {
  const name = (e.examName || '').trim();
  let cut = -1;
  for (const sep of [' · ', ' — ', ' - ']) {
    const i = name.indexOf(sep);
    if (i > 0 && (cut < 0 || i < cut)) cut = i;
  }
  return (cut > 0 ? name.slice(0, cut) : name).trim() || (e.examType || '').trim() || 'Exam';
}

/** Short dates for a column head: "8 Dec", "8–13 Dec" or "28 Feb–5 Mar". */
function shortSpan(dates: Date[]): string {
  if (!dates.length) return '';
  const a = dates[0], b = dates[dates.length - 1];
  const day = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  if (a.getTime() === b.getTime()) return day(a);
  if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) return `${a.getDate()}–${day(b)}`;
  return `${day(a)}–${day(b)}`;
}

/** "12 Mar 2026", "12 – 20 Mar 2026" or "28 Feb – 5 Mar 2026". */
function dateSpan(dates: Date[]): string {
  if (!dates.length) return '';
  const a = dates[0], b = dates[dates.length - 1];
  const day = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  if (a.getTime() === b.getTime()) return `${day(a)} ${a.getFullYear()}`;
  if (a.getFullYear() !== b.getFullYear()) return `${day(a)} ${a.getFullYear()} – ${day(b)} ${b.getFullYear()}`;
  if (a.getMonth() === b.getMonth()) return `${a.getDate()} – ${day(b)} ${b.getFullYear()}`;
  return `${day(a)} – ${day(b)} ${b.getFullYear()}`;
}
