import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Subscription, forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { SubjectService } from '../../../core/services/subject.service';
import { UserRole } from '../../../core/models';

/** Whose exams the calendar shows: a teacher's own classes, or all. */
type Scope = 'mine' | 'all';

/** One exam, ready to show. */
export interface CalExam {
  id: string;
  name: string;
  /** "FA1" from "FA1 · Kannada". */
  round: string;
  /** "FA" from "FA1 · Kannada". */
  tag: string;
  /** Colour of the tag: one per kind of exam, in the order they first come. */
  tone: number;
  classLabel: string;
  /** "1st A", for the small boxes on the calendar. */
  classShort: string;
  subject: string;
  /** False when the exam name already says the subject. */
  showSubject: boolean;
  date: Date;
  key: string;
  /** "10:00 AM – 11:00 AM", or empty. */
  time: string;
  outOf: string;
  status: string;
  statusLabel: string;
  /** In a class and subject the signed-in teacher teaches. */
  mine: boolean;
}

interface CalDay {
  date: Date;
  key: string;
  day: number;
  inMonth: boolean;
  isToday: boolean;
  isPast: boolean;
  isWeekend: boolean;
  exams: CalExam[];
}

interface MonthCell {
  y: number;
  m: number;
  label: string;
  n: number;
  /** Bar height, % of the busiest month. */
  h: number;
  isNow: boolean;
  isSel: boolean;
}

interface AgendaGroup {
  key: string;
  date: Date;
  /** "Today", "Tomorrow", "In 5 days", "3 days ago". */
  when: string;
  exams: CalExam[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_MS = 86400000;
/** How many exams the "Coming up" list shows, as before. */
const UPCOMING_LIMIT = 10;
const STATUS_LABEL: Record<string, string> = {
  SCHEDULED: 'Scheduled',
  ONGOING: 'Ongoing',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

/**
 * Exam calendar: a strip of the school year's months with how many exams
 * each has, the month itself, and a list of what is coming up (or of the
 * day picked). Teachers see their own classes first and can switch to the
 * whole school. Shared by every role that has the Exams feature.
 */
@Component({
  selector: 'app-exam-calendar',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    MatIconModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
  ],
  templateUrl: './exam-calendar.component.html',
  styleUrl: './exam-calendar.component.scss',
})
export class ExamCalendarComponent implements OnInit, OnDestroy {
  isLoading = false;
  loadFailed = false;

  readonly weekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  selectedYear: number;
  selectedMonth: number;
  /** The day picked on the calendar, or '' for the "Coming up" list. */
  selectedKey = '';

  isTeacher = false;
  /** The teacher has class and subject assignments to filter by. */
  canScope = false;
  scope: Scope = 'all';

  calendarDays: CalDay[] = [];
  months: MonthCell[] = [];
  /** "Apr 2026 – Mar 2027" for the strip. */
  stripLabel = '';
  monthExams: CalExam[] = [];
  upcoming: AgendaGroup[] = [];
  upcomingMore = 0;
  dayGroup: AgendaGroup | null = null;
  /** The next exam from today, for the countdown and the "Next exam" button. */
  next: CalExam | null = null;
  /** The next exam after the month on screen, for the empty-month note. */
  nextAfter: CalExam | null = null;
  legend: { tag: string; type: string; tone: number }[] = [];
  counts = { mine: 0, all: 0 };

  private raw: any[] = [];
  private assignments: any[] = [];
  private classNames: Record<string, { name: string; sections: Record<string, string> }> = {};
  private subjectNames: Record<string, string> = {};
  private startMonth = 5;
  private exams: CalExam[] = [];
  private subs = new Subscription();

  constructor(
    private api: ApiService,
    private auth: AuthService,
    private subjectService: SubjectService,
    private route: ActivatedRoute,
    private router: Router,
  ) {
    const now = new Date();
    this.selectedYear = now.getFullYear();
    this.selectedMonth = now.getMonth();
  }

  ngOnInit(): void {
    this.isTeacher = this.auth.currentRole === UserRole.TEACHER;
    // Coming back to the page: the month and scope stay as they were.
    const qp = this.route.snapshot.queryParamMap;
    const m = /^(\d{4})-(\d{2})$/.exec(qp.get('m') || '');
    if (m && +m[2] >= 1 && +m[2] <= 12) {
      this.selectedYear = +m[1];
      this.selectedMonth = +m[2] - 1;
    }
    this.scope = qp.get('scope') === 'all' ? 'all' : 'mine';

    this.subs.add(this.subjectService.getSubjects().subscribe((list) => {
      const names: Record<string, string> = {};
      for (const s of list || []) names[s.subjectId] = s.name;
      this.subjectNames = names;
      if (this.raw.length) this.rebuild();
    }));

    this.loadExams();
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  // ── Loading ─────────────────────────────────────────────────────────────

  loadExams(): void {
    this.isLoading = true;
    this.loadFailed = false;
    forkJoin({
      cal: this.api.getExamCalendar(),
      mine: this.isTeacher ? this.api.getMyTeacherAssignments().pipe(catchError(() => of(null))) : of(null),
      years: this.api.getAcademicYears().pipe(catchError(() => of(null))),
      classes: this.api.getClasses().pipe(catchError(() => of(null))),
    }).subscribe({
      next: ({ cal, mine, years, classes }) => {
        this.raw = (cal?.data as any[]) || [];
        this.assignments = ((mine?.data as any[]) || []).filter(a => a?.subjectId);
        this.canScope = this.isTeacher && this.assignments.length > 0;
        if (!this.canScope) this.scope = 'all';

        const yData = years?.data as any;
        const yList: any[] = Array.isArray(yData) ? yData : yData?.content || [];
        const current = yList.find(y => y?.current || y?.isCurrent) || yList[0];
        const start = this.parseDate(current?.startDate);
        this.startMonth = start ? start.getMonth() : 5;

        const cList: any[] = Array.isArray(classes?.data) ? (classes!.data as any[]) : [];
        const map: Record<string, { name: string; sections: Record<string, string> }> = {};
        for (const c of cList) {
          const sections: Record<string, string> = {};
          for (const s of c?.sections || []) sections[s.sectionId] = s.name;
          map[c.classId] = { name: c.name, sections };
        }
        this.classNames = map;

        this.isLoading = false;
        this.rebuild();
      },
      error: () => {
        this.isLoading = false;
        this.loadFailed = true;
      },
    });
  }

  // ── Actions ─────────────────────────────────────────────────────────────

  previousMonth(): void {
    this.goTo(this.selectedYear, this.selectedMonth - 1);
  }

  nextMonth(): void {
    this.goTo(this.selectedYear, this.selectedMonth + 1);
  }

  goToday(): void {
    const t = new Date();
    this.goTo(t.getFullYear(), t.getMonth());
    this.selectedKey = '';
    this.buildAgenda();
  }

  /** Opens the month of an exam and picks its day. */
  showExamDay(e: CalExam | null): void {
    if (!e) return;
    this.goTo(e.date.getFullYear(), e.date.getMonth());
    this.pickDay(e.key);
  }

  goToMonth(c: MonthCell): void {
    this.goTo(c.y, c.m);
  }

  pickDay(key: string): void {
    this.selectedKey = this.selectedKey === key ? '' : key;
    this.buildAgenda();
  }

  clearDay(): void {
    this.selectedKey = '';
    this.buildAgenda();
  }

  setScope(s: Scope): void {
    if (this.scope === s) return;
    this.scope = s;
    this.rebuild();
    this.syncUrl();
  }

  // ── View helpers ────────────────────────────────────────────────────────

  get monthLabel(): string {
    return new Date(this.selectedYear, this.selectedMonth, 1)
      .toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }

  get isThisMonth(): boolean {
    const t = new Date();
    return t.getFullYear() === this.selectedYear && t.getMonth() === this.selectedMonth;
  }

  /** Days until the next exam: 0 today, 1 tomorrow. */
  get nextIn(): number {
    return this.next ? Math.round((this.next.date.getTime() - this.today().getTime()) / DAY_MS) : 0;
  }

  dayLabel(d: Date): string {
    return d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' });
  }

  ariaDay(d: CalDay): string {
    const n = d.exams.length;
    return d.date.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' })
      + (n ? `, ${n} exam${n === 1 ? '' : 's'}` : ', no exams');
  }

  trackKey(_: number, x: { key: string }): string {
    return x.key;
  }

  trackExam(_: number, e: CalExam): string {
    return e.id;
  }

  // ── Building ────────────────────────────────────────────────────────────

  private rebuild(): void {
    const all = this.raw
      .map(e => this.toExam(e))
      .filter((e): e is CalExam => !!e)
      .sort((a, b) => a.date.getTime() - b.date.getTime() || a.name.localeCompare(b.name, undefined, { numeric: true }));

    // One colour per kind of exam (FA, SA, UT…), in the order they first come.
    const tones = new Map<string, number>();
    const types = new Map<string, string>();
    for (const e of all) {
      if (!tones.has(e.tag)) tones.set(e.tag, tones.size);
      const raw = this.raw.find(r => this.idOf(r) === e.id);
      if (!types.has(e.tag) && raw?.examType) types.set(e.tag, String(raw.examType));
    }
    for (const e of all) e.tone = (tones.get(e.tag) || 0) % 4;
    this.legend = [...tones].slice(0, 4).map(([tag, tone]) => ({ tag, type: types.get(tag) || '', tone: tone % 4 }));

    this.counts = { mine: all.filter(e => e.mine).length, all: all.length };
    this.exams = this.scope === 'mine' ? all.filter(e => e.mine) : all;

    const today = this.today().getTime();
    this.next = this.exams.find(e => e.date.getTime() >= today && e.status !== 'CANCELLED') || null;

    this.buildMonth();
    this.buildAgenda();
  }

  private goTo(y: number, m: number): void {
    const d = new Date(y, m, 1);
    this.selectedYear = d.getFullYear();
    this.selectedMonth = d.getMonth();
    // A picked day in another month no longer shows.
    if (this.selectedKey && !this.selectedKey.startsWith(this.monthKey(d))) this.selectedKey = '';
    this.buildMonth();
    this.buildAgenda();
    this.syncUrl();
  }

  private buildMonth(): void {
    const y = this.selectedYear;
    const m = this.selectedMonth;
    const first = new Date(y, m, 1);
    const last = new Date(y, m + 1, 0);
    const today = this.today();
    const byDay = new Map<string, CalExam[]>();
    for (const e of this.exams) {
      const list = byDay.get(e.key);
      if (list) list.push(e); else byDay.set(e.key, [e]);
    }

    // Monday first; only the weeks the month needs.
    const lead = (first.getDay() + 6) % 7;
    const total = Math.ceil((lead + last.getDate()) / 7) * 7;
    const days: CalDay[] = [];
    for (let i = 0; i < total; i++) {
      const d = new Date(y, m, 1 - lead + i);
      const key = this.keyOf(d);
      days.push({
        date: d,
        key,
        day: d.getDate(),
        inMonth: d.getMonth() === m,
        isToday: d.getTime() === today.getTime(),
        isPast: d.getTime() < today.getTime(),
        isWeekend: d.getDay() === 0 || d.getDay() === 6,
        exams: byDay.get(key) || [],
      });
    }
    this.calendarDays = days;

    const mk = this.monthKey(first);
    this.monthExams = this.exams.filter(e => e.key.startsWith(mk));
    this.nextAfter = this.exams.find(e => e.date.getTime() > last.getTime()) || null;

    // The strip: twelve months from the start of the school year.
    const sy = m >= this.startMonth ? y : y - 1;
    const cells: MonthCell[] = [];
    for (let i = 0; i < 12; i++) {
      const d = new Date(sy, this.startMonth + i, 1);
      const key = this.monthKey(d);
      cells.push({
        y: d.getFullYear(),
        m: d.getMonth(),
        label: MONTHS[d.getMonth()],
        n: this.exams.filter(e => e.key.startsWith(key)).length,
        h: 0,
        isNow: d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth(),
        isSel: d.getFullYear() === y && d.getMonth() === m,
      });
    }
    const top = Math.max(1, ...cells.map(c => c.n));
    for (const c of cells) c.h = c.n ? Math.max(14, Math.round((c.n / top) * 100)) : 0;
    this.months = cells;
    const a = cells[0];
    const b = cells[11];
    this.stripLabel = `${a.label} ${a.y} – ${b.label} ${b.y}`;
  }

  private buildAgenda(): void {
    const today = this.today();
    if (this.selectedKey) {
      const exams = this.exams.filter(e => e.key === this.selectedKey);
      const date = this.parseDate(this.selectedKey) || today;
      this.dayGroup = { key: this.selectedKey, date, when: this.relative(date, today), exams };
    } else {
      this.dayGroup = null;
    }

    // Coming up: the next ten exams from today, by day.
    const ahead = this.exams.filter(e => e.date.getTime() >= today.getTime());
    const shown = ahead.slice(0, UPCOMING_LIMIT);
    this.upcomingMore = ahead.length - shown.length;
    const groups: AgendaGroup[] = [];
    for (const e of shown) {
      const g = groups[groups.length - 1];
      if (g && g.key === e.key) g.exams.push(e);
      else groups.push({ key: e.key, date: e.date, when: this.relative(e.date, today), exams: [e] });
    }
    this.upcoming = groups;
  }

  private toExam(e: any): CalExam | null {
    const date = this.parseDate(e?.examDate);
    if (!date) return null;
    const name = String(e.name || 'Exam');
    const subject = e.subjectName || this.subjectNames[e.subjectId]
      || (e.subjectId ? this.subjectService.getSubjectName(e.subjectId) : '') || '';
    const cls = this.classNames[e.classId];
    const className = e.className || cls?.name || '';
    const sectionName = e.sectionName || cls?.sections[e.sectionId] || '';
    const status = String(e.status || 'SCHEDULED').toUpperCase();
    const parts = (e.components || []) as any[];
    const max = parts.length ? parts.reduce((t, c) => t + (Number(c?.maxMarks) || 0), 0) : Number(e.maxMarks) || 0;
    return {
      id: this.idOf(e),
      name,
      round: name.split(/ · | — | - /)[0].trim() || name,
      tag: this.tagOf(name),
      tone: 0,
      classLabel: [className, sectionName].filter(Boolean).join(' - '),
      classShort: [className, sectionName].filter(Boolean).join(' '),
      subject: subject === e.subjectId ? '' : subject,
      showSubject: !!subject && subject !== e.subjectId && !name.toLowerCase().includes(String(subject).toLowerCase()),
      date,
      key: this.keyOf(date),
      time: this.timeOf(e.startTime, e.endTime),
      outOf: max ? `Out of ${max}` : '',
      status,
      statusLabel: STATUS_LABEL[status] || status.charAt(0) + status.slice(1).toLowerCase(),
      mine: this.isMine(e),
    };
  }

  /**
   * An exam is the teacher's when they teach its subject in its class, and
   * in its section when the assignment names one. Same rule as the Exams page.
   */
  private isMine(e: any): boolean {
    if (!this.isTeacher || !e?.subjectId) return false;
    return this.assignments.some(a => a.subjectId === e.subjectId
      && (!a.classId || a.classId === e.classId)
      && (!a.sectionId || !e.sectionId || a.sectionId === e.sectionId));
  }

  private syncUrl(): void {
    const m = `${this.selectedYear}-${String(this.selectedMonth + 1).padStart(2, '0')}`;
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { m, scope: this.canScope && this.scope === 'all' ? 'all' : null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  // ── Small helpers ───────────────────────────────────────────────────────

  private idOf(e: any): string {
    return e?.examId || e?.id || '';
  }

  /** "FA" from "FA1 · Kannada", "UT" from "Unit Test 1". */
  private tagOf(name: string): string {
    const round = name.split(/ · | — | - /)[0].trim();
    const base = round.replace(/[\s\d]+$/, '').trim() || round;
    const words = base.split(/\s+/).filter(Boolean);
    if (words.length > 1) return words.map(w => w[0]).join('').slice(0, 3).toUpperCase();
    return base.slice(0, 3).toUpperCase();
  }

  /** Reads "2026-12-21", "2026-12-21T…" or [2026, 12, 21] as a local date. */
  private parseDate(v: any): Date | null {
    if (!v) return null;
    if (Array.isArray(v) && v.length >= 3) return new Date(+v[0], +v[1] - 1, +v[2]);
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }

  private timeOf(start?: string, end?: string): string {
    const fmt = (t?: string) => {
      const m = /^(\d{1,2}):(\d{2})/.exec(t || '');
      if (!m) return t || '';
      const h = +m[1];
      return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
    };
    const a = fmt(start);
    const b = fmt(end);
    return a && b ? `${a} – ${b}` : a || b;
  }

  private relative(d: Date, today: Date): string {
    const n = Math.round((d.getTime() - today.getTime()) / DAY_MS);
    if (n === 0) return 'Today';
    if (n === 1) return 'Tomorrow';
    if (n === -1) return 'Yesterday';
    return n > 0 ? `In ${n} days` : `${-n} days ago`;
  }

  private today(): Date {
    const t = new Date();
    return new Date(t.getFullYear(), t.getMonth(), t.getDate());
  }

  private keyOf(d: Date): string {
    return `${this.monthKey(d)}-${String(d.getDate()).padStart(2, '0')}`;
  }

  private monthKey(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
}
