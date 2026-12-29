import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatSelectModule } from '@angular/material/select';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { Subscription, forkJoin, of } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';
import { ApiService } from '../../../core/services/api.service';
import { SubjectService } from '../../../core/services/subject.service';
import { AcademicYear, SchoolClass, TeacherSubjectAssignment } from '../../../core/models';

/** Where an exam stands for the teacher. */
export type ExamState = 'todo' | 'soon' | 'done' | 'locked';
export type ShowFilter = 'all' | ExamState;

export interface ExamCard {
  id: string;
  exam: any;
  name: string;
  /** "FA1" from "FA1 · Kannada". */
  round: string;
  /** "FA" from "FA1", "UT" from "Unit Test 1". */
  tag: string;
  classLabel: string;
  subject: string;
  /** False when the exam name already says the subject. */
  showSubject: boolean;
  date: Date | null;
  state: ExamState;
  /** "3 days ago", "In 5 days", "40 students". */
  note: string;
  marks: number;
  /** "Out of 20 · pass 7", or each part of a combined exam. */
  scoreText: string;
  published: boolean;
}

/** One exam round, to keep FA1 before FA2 when exams have no date. */
interface Round {
  name: string;
  first: number;
}

export interface Opt {
  id: string;
  name: string;
}

const STATE_ORDER: Record<ExamState, number> = { todo: 0, soon: 1, done: 2, locked: 3 };
const SHOWS: ShowFilter[] = ['all', 'todo', 'soon', 'done', 'locked'];
const PAGE_SIZES = [10, 25, 50];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_MS = 86400000;

const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/**
 * Exams page for a teacher: one slim row per exam, waiting for marks first.
 * Only the teacher's own class sections and subjects show, in the list and
 * in the dropdowns. Teachers enter marks and see results here; making,
 * editing and deleting exams stays with the admin (ExamsListComponent).
 */
@Component({
  selector: 'app-teacher-exams',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    MatSelectModule,
    MatIconModule,
    MatTooltipModule,
    MatProgressSpinnerModule,
    MatPaginatorModule,
  ],
  templateUrl: './teacher-exams.component.html',
  styleUrl: './teacher-exams.component.scss',
})
export class TeacherExamsComponent implements OnInit, OnDestroy {
  academicYears: AcademicYear[] = [];
  yearId = '';
  classId = '';
  sectionId = '';
  subjectId = '';
  examName = '';
  /** Shows only the exams in one state. */
  show: ShowFilter = 'all';

  classOptions: Opt[] = [];
  sectionOptions: Opt[] = [];
  subjectOptions: Opt[] = [];
  nameOptions: string[] = [];

  /** This page of the list. */
  rows: ExamCard[] = [];
  /** Exams in the list after every filter, across all pages. */
  listTotal = 0;
  pageIndex = 0;
  pageSize = 10;
  readonly pageSizes = PAGE_SIZES;
  counts = { all: 0, todo: 0, soon: 0, done: 0, locked: 0, marked: 0 };
  /** The marks meter: a block per state, as wide as its count. */
  meter: { k: ExamState; n: number }[] = [];
  /** The oldest exam still waiting for marks. */
  next: ExamCard | null = null;
  /** Exams in the year before the filters: none means an empty page. */
  yearTotal = 0;
  hasSubjects = true;

  isLoading = true;
  loadFailed = false;
  publishWorkflowEnabled = false;

  private assignments: TeacherSubjectAssignment[] = [];
  private mine: any[] = [];
  private marks: Record<string, number> = {};
  private classes: SchoolClass[] = [];
  private subjectNames: Record<string, string> = {};
  /** Column order of each round, for exams with no date. */
  private roundOrder = new Map<string, number>();
  private request = 0;
  private subs = new Subscription();

  constructor(
    private api: ApiService,
    private subjectService: SubjectService,
    private router: Router,
    private route: ActivatedRoute,
  ) {}

  ngOnInit(): void {
    // Coming back from Enter Marks or Results: put the filters back.
    const qp = this.route.snapshot.queryParamMap;
    const urlYear = qp.get('ay') || '';
    this.classId = qp.get('classId') || '';
    this.sectionId = qp.get('sectionId') || '';
    this.subjectId = qp.get('subjectId') || '';
    this.examName = qp.get('examName') || '';
    const show = qp.get('show') as ShowFilter;
    this.show = SHOWS.includes(show) ? show : 'all';
    this.pageIndex = Math.max(0, (parseInt(qp.get('page') || '', 10) || 1) - 1);
    const size = parseInt(qp.get('size') || '', 10);
    this.pageSize = PAGE_SIZES.includes(size) ? size : 10;

    this.api.getSettings().subscribe({
      next: (res) => { this.publishWorkflowEnabled = !!(res?.data as any)?.examPublishWorkflowEnabled; },
      error: () => {},
    });

    this.subs.add(this.subjectService.getSubjects().subscribe((list) => {
      const names: Record<string, string> = {};
      for (const s of list || []) names[s.subjectId] = s.name;
      this.subjectNames = names;
      this.rebuild();
    }));

    this.api.getAcademicYears().subscribe({
      next: (res) => {
        const data = res.data as any;
        this.academicYears = Array.isArray(data) ? data : data?.content || [];
        const picked = this.academicYears.find(y => y.academicYearId === urlYear) || this.academicYears.find(y => y.current);
        this.yearId = picked?.academicYearId || '';
        this.loadClasses();
        this.rebuild();
      },
      error: () => this.rebuild(),
    });

    this.loadExams();
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  // ── Loading ─────────────────────────────────────────────────────────────

  /** Exams, then the marks count of the teacher's own exams only. */
  loadExams(): void {
    const req = ++this.request;
    this.isLoading = true;
    this.loadFailed = false;
    forkJoin({
      exams: this.api.getExams(),
      mine: this.api.getMyTeacherAssignments().pipe(catchError(() => of(null))),
    }).pipe(
      switchMap(({ exams, mine }) => {
        this.assignments = ((mine?.data as any[]) || []).filter(Boolean);
        const list = ((exams?.data as any[]) || []).filter(e => this.isMine(e));
        if (!list.length) return of({ list, counts: [] as number[] });
        const calls = list.map(e => this.api.getExamMarks(this.idOf(e)).pipe(
          map(r => ((r?.data as any[]) || []).length),
          catchError(() => of(0)),
        ));
        return forkJoin(calls).pipe(map(counts => ({ list, counts })));
      }),
    ).subscribe({
      next: ({ list, counts }) => {
        if (req !== this.request) return;
        const marks: Record<string, number> = {};
        list.forEach((e, i) => { marks[this.idOf(e)] = counts[i] || 0; });
        this.mine = list;
        this.marks = marks;
        this.isLoading = false;
        this.rebuild();
      },
      error: () => {
        if (req !== this.request) return;
        this.isLoading = false;
        this.loadFailed = true;
        this.rebuild();
      },
    });
  }

  private loadClasses(): void {
    if (!this.yearId) { this.classes = []; this.rebuild(); return; }
    const year = this.yearId;
    this.api.getClasses(year).subscribe({
      next: (res) => {
        if (year !== this.yearId) return;
        this.classes = Array.isArray(res.data) ? res.data : [];
        this.rebuild();
      },
      error: () => { this.classes = []; this.rebuild(); },
    });
  }

  /**
   * An exam is the teacher's when they teach its subject in its class, and
   * in its section when the assignment names one. Before, any exam of a
   * subject they teach anywhere showed, in every class.
   */
  private isMine(e: any): boolean {
    if (!e?.subjectId) return false;
    return this.assignments.some(a => a.subjectId === e.subjectId
      && (!a.classId || a.classId === e.classId)
      && (!a.sectionId || !e.sectionId || a.sectionId === e.sectionId));
  }

  // ── Filters ─────────────────────────────────────────────────────────────

  onYearChange(): void {
    this.classId = '';
    this.sectionId = '';
    this.subjectId = '';
    this.examName = '';
    this.show = 'all';
    this.classes = [];
    this.loadClasses();
    this.changed();
  }

  onClassChange(): void {
    this.sectionId = '';
    this.changed();
  }

  setShow(show: ShowFilter): void {
    this.show = this.show === show ? 'all' : show;
    this.changed();
  }

  onPage(e: PageEvent): void {
    this.pageIndex = e.pageIndex;
    this.pageSize = e.pageSize;
    this.changed(false);
  }

  clearFilters(): void {
    this.classId = '';
    this.sectionId = '';
    this.subjectId = '';
    this.examName = '';
    this.show = 'all';
    this.changed();
  }

  /** A filter moved: back to page 1, rebuild, and keep it all in the URL. */
  changed(newFilter = true): void {
    if (newFilter) this.pageIndex = 0;
    this.rebuild();
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        ay: this.yearId || null,
        classId: this.classId || null,
        sectionId: this.sectionId || null,
        subjectId: this.subjectId || null,
        examName: this.examName || null,
        show: this.show === 'all' ? null : this.show,
        page: this.pageIndex ? this.pageIndex + 1 : null,
        size: this.pageSize !== 10 ? this.pageSize : null,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  // ── Building the page ───────────────────────────────────────────────────

  private rebuild(): void {
    const inYear = this.mine.filter(e => !this.yearId || e.academicYearId === this.yearId);
    const yearAssign = this.assignments.filter(a => a.subjectId && (!this.yearId || a.academicYearId === this.yearId));
    this.hasSubjects = yearAssign.length > 0 || inYear.length > 0;
    this.yearTotal = inYear.length;

    this.buildOptions(inYear, yearAssign);

    // Drop a pick that is not one of the teacher's (an old link, say).
    if (!this.isLoading) {
      if (this.classId && this.classes.length && !this.classOptions.some(o => o.id === this.classId)) { this.classId = ''; this.sectionId = ''; }
      if (this.sectionId && this.classes.length && !this.sectionOptions.some(o => o.id === this.sectionId)) this.sectionId = '';
      if (this.subjectId && !this.subjectOptions.some(o => o.id === this.subjectId)) this.subjectId = '';
      if (this.examName && !this.nameOptions.includes(this.examName)) this.examName = '';
    }

    const scoped = inYear
      .filter(e => (!this.classId || e.classId === this.classId)
        && (!this.sectionId || e.sectionId === this.sectionId)
        && (!this.subjectId || e.subjectId === this.subjectId))
      .map(e => this.toCard(e));

    this.roundOrder = new Map(this.buildRounds(scoped).map((r, i) => [r.name, i]));
    const named = this.examName ? scoped.filter(c => c.round === this.examName) : scoped;

    const count = (s: ExamState) => named.filter(c => c.state === s).length;
    this.counts = {
      all: named.length,
      todo: count('todo'),
      soon: count('soon'),
      done: count('done'),
      locked: count('locked'),
      marked: named.filter(c => c.marks > 0).length,
    };
    this.meter = (['done', 'locked', 'soon', 'todo'] as ExamState[])
      .map(k => ({ k, n: this.counts[k] }))
      .filter(p => p.n > 0 || this.show === p.k);
    this.next = [...named].filter(c => c.state === 'todo').sort((a, b) => this.compare(a, b))[0] || null;

    // The list: one state when a chip is pressed, waiting for marks first.
    const list = named.filter(c => this.show === 'all' || c.state === this.show).sort((a, b) => this.compare(a, b));
    this.listTotal = list.length;
    const lastPage = Math.max(0, Math.ceil(list.length / this.pageSize) - 1);
    if (!this.isLoading && this.pageIndex > lastPage) this.pageIndex = lastPage;
    const from = this.pageIndex * this.pageSize;
    this.rows = list.slice(from, from + this.pageSize);
  }

  /** Dropdowns hold only the teacher's own classes, sections and subjects. */
  private buildOptions(inYear: any[], yearAssign: TeacherSubjectAssignment[]): void {
    const cls = (id: string) => this.classes.find(c => c.classId === id);

    const classes = new Map<string, string>();
    for (const a of yearAssign) if (a.classId && cls(a.classId)) classes.set(a.classId, cls(a.classId)!.name);
    for (const e of inYear) if (e.classId && !classes.has(e.classId)) {
      const name = cls(e.classId)?.name || e.className;
      if (name) classes.set(e.classId, name);
    }
    this.classOptions = this.sortOpts(classes);

    const sections = new Map<string, string>();
    if (this.classId) {
      const c = cls(this.classId);
      const secName = (id: string) => c?.sections?.find(s => s.sectionId === id)?.name || '';
      for (const a of yearAssign.filter(x => x.classId === this.classId)) {
        if (!a.sectionId) (c?.sections || []).forEach(s => sections.set(s.sectionId, s.name));
        else if (secName(a.sectionId)) sections.set(a.sectionId, secName(a.sectionId));
      }
      for (const e of inYear) if (e.classId === this.classId && e.sectionId && !sections.has(e.sectionId)) {
        const name = secName(e.sectionId) || e.sectionName;
        if (name) sections.set(e.sectionId, name);
      }
    }
    this.sectionOptions = this.sortOpts(sections);

    const inClass = (classId: string, sectionId?: string) => (!this.classId || classId === this.classId)
      && (!this.sectionId || !sectionId || sectionId === this.sectionId);
    const subjects = new Map<string, string>();
    for (const a of yearAssign) if (a.subjectId && inClass(a.classId, a.sectionId)) {
      subjects.set(a.subjectId, this.subjectNames[a.subjectId] || subjects.get(a.subjectId) || '');
    }
    for (const e of inYear) if (e.subjectId && inClass(e.classId, e.sectionId)) {
      if (!subjects.get(e.subjectId)) subjects.set(e.subjectId, this.subjectNames[e.subjectId] || e.subjectName || '');
    }
    for (const [id, name] of subjects) if (!name) subjects.set(id, this.subjectService.getSubjectName(id));
    this.subjectOptions = this.sortOpts(subjects);

    const names = new Set<string>();
    for (const e of inYear) { const p = this.prefixOf(e); if (p) names.add(p); }
    this.nameOptions = [...names].sort(natural);
  }

  private sortOpts(m: Map<string, string>): Opt[] {
    return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => natural(a.name, b.name));
  }

  private toCard(e: any): ExamCard {
    const id = this.idOf(e);
    const marks = this.marks[id] || 0;
    const date = this.parseDate(e.examDate);
    const today = this.today();
    const state: ExamState = e.marksLocked ? 'locked'
      : marks > 0 ? 'done'
      : date && date.getTime() > today.getTime() ? 'soon' : 'todo';

    let note = '';
    if (state === 'done' || state === 'locked') note = marks ? `${marks} student${marks === 1 ? '' : 's'}` : 'No marks';
    else if (!date) note = 'No exam date';
    else note = this.relative(date, today);

    const c = this.classes.find(x => x.classId === e.classId);
    const name = e.name || 'Exam';
    const round = this.prefixOf(e) || name;
    const subject = e.subjectName || this.subjectNames[e.subjectId] || this.subjectService.getSubjectName(e.subjectId);
    const className = e.className || c?.name || '';
    const sectionName = e.sectionName || c?.sections?.find(s => s.sectionId === e.sectionId)?.name || '';

    return {
      id,
      exam: e,
      name,
      round,
      tag: this.tagOf(round),
      classLabel: [className, sectionName].filter(Boolean).join(' · '),
      subject,
      showSubject: !!subject && !name.toLowerCase().includes(subject.toLowerCase()),
      date,
      state,
      note,
      marks,
      scoreText: this.scoreOf(e),
      published: !!e.published,
    };
  }

  /** Oldest first; with no dates, in round order (FA1 before FA2). */
  private compare(a: ExamCard, b: ExamCard): number {
    if (a.state !== b.state) return STATE_ORDER[a.state] - STATE_ORDER[b.state];
    const at = a.date?.getTime(), bt = b.date?.getTime();
    if (at === bt) {
      const ra = this.roundOrder.get(a.round) ?? 99, rb = this.roundOrder.get(b.round) ?? 99;
      return ra - rb || natural(a.classLabel, b.classLabel);
    }
    if (at === undefined) return 1;
    if (bt === undefined) return -1;
    return at - bt;
  }

  private buildRounds(cards: ExamCard[]): Round[] {
    const m = new Map<string, Round>();
    for (const c of cards) {
      const r = m.get(c.round) || { name: c.round, first: Infinity };
      if (c.date) r.first = Math.min(r.first, c.date.getTime());
      m.set(c.round, r);
    }
    // By the first exam date of each round; rounds with no dates by name.
    return [...m.values()].sort((a, b) => {
      if (a.first !== b.first) return a.first - b.first;
      return natural(a.name, b.name);
    });
  }

  // ── Small helpers ───────────────────────────────────────────────────────

  private idOf(e: any): string {
    return e?.examId || e?.id;
  }

  /** "FA1" from "FA1 · Kannada": the same split the admin page uses. */
  private prefixOf(e: any): string {
    const name = (e?.name || '').trim();
    if (!name) return '';
    let best = -1;
    for (const sep of [' · ', ' — ', ' - ']) {
      const i = name.indexOf(sep);
      if (i > 0 && (best < 0 || i < best)) best = i;
    }
    return (best > 0 ? name.substring(0, best) : name).trim();
  }

  /** A short badge for the round: "FA1" → "FA", "Unit Test 1" → "UT". */
  private tagOf(round: string): string {
    const base = round.replace(/[\s\d]+$/, '').trim() || round;
    const words = base.split(/\s+/).filter(Boolean);
    if (words.length > 1) return words.map(w => w[0]).join('').slice(0, 3).toUpperCase();
    return base.slice(0, 3).toUpperCase();
  }

  private scoreOf(e: any): string {
    const parts = (e.components || []) as any[];
    if (parts.length > 1) return parts.map(c => `${c.label} ${c.maxMarks} (pass ${c.passingMarks})`).join(' · ');
    if (e.maxMarks == null) return '';
    return `Out of ${e.maxMarks}` + (e.passingMarks != null ? ` · pass ${e.passingMarks}` : '');
  }

  private parseDate(v: any): Date | null {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ''));
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }

  private today(): Date {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  private relative(date: Date, today: Date): string {
    const n = Math.round((date.getTime() - today.getTime()) / DAY_MS);
    if (n === 0) return 'Exam is today';
    if (n === 1) return 'Tomorrow';
    if (n === -1) return 'Exam was yesterday';
    if (n > 1) return n <= 60 ? `In ${n} days` : `On ${date.getDate()} ${MONTHS[date.getMonth()]}`;
    return -n <= 60 ? `Exam was ${-n} days ago` : `Exam was on ${date.getDate()} ${MONTHS[date.getMonth()]}`;
  }

  stateLabel(s: ExamState): string {
    return s === 'todo' ? 'Waiting for marks' : s === 'soon' ? 'Coming up' : s === 'done' ? 'Marks entered' : 'Locked';
  }

  /** For the meter on phones. */
  shortLabel(s: ExamState): string {
    return s === 'todo' ? 'Waiting' : s === 'soon' ? 'Coming up' : s === 'done' ? 'Entered' : 'Locked';
  }

  /** Share of exams with marks entered. */
  get pct(): number {
    return this.counts.all ? Math.round((this.counts.marked / this.counts.all) * 100) : 0;
  }

  iconOf(s: ExamState): string {
    return s === 'todo' ? 'edit' : s === 'soon' ? 'schedule' : s === 'done' ? 'check' : 'lock';
  }

  monthOf(d: Date): string {
    return MONTHS[d.getMonth()];
  }

  dayOf(d: Date): string {
    return DAYS[d.getDay()];
  }

  dateText(c: ExamCard): string {
    return c.date ? `${DAYS[c.date.getDay()]} ${c.date.getDate()} ${MONTHS[c.date.getMonth()]} ${c.date.getFullYear()}` : 'No exam date';
  }

  get hasFilters(): boolean {
    return !!(this.classId || this.sectionId || this.subjectId || this.examName || this.show !== 'all');
  }

  trackCard(_: number, c: ExamCard): string {
    return c.id;
  }

  // ── Actions ─────────────────────────────────────────────────────────────

  enterMarks(c: ExamCard): void {
    this.router.navigate(['/exams', c.id, 'marks']);
  }

  viewResults(c: ExamCard): void {
    this.router.navigate(['/exams', c.id, 'results']);
  }
}
