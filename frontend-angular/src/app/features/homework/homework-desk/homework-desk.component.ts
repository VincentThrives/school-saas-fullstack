import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatNativeDateModule } from '@angular/material/core';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { Subscription, forkJoin, from, of } from 'rxjs';
import { catchError, map, mergeMap, switchMap } from 'rxjs/operators';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { SubjectService } from '../../../core/services/subject.service';
import { UserRole } from '../../../core/models';
import { initialsOf, splitSignature } from '../../../core/utils/sender-signature';
import { GiveHomeworkDialogComponent } from '../give-homework-dialog/give-homework-dialog.component';

type Mark = 'DONE' | 'HALF' | 'PENDING' | null;

/** One student on a homework's roster, as the server sends it. */
export interface DeskKid {
  studentId: string;
  fullName: string;
  rollNumber: string | null;
  status: Mark;
  markedAt?: string | null;
}

/**
 * Where a homework stands:
 * loading / error: roster not here yet, or it failed;
 * empty: no students in that class;
 * unchecked: the teacher has not marked anyone yet;
 * open: marked, but some students are not done, half done or not marked;
 * clear: every student done.
 */
export type DeskState = 'loading' | 'error' | 'empty' | 'unchecked' | 'open' | 'clear';

export interface DeskItem {
  h: any;
  id: string;
  subject: string;
  title: string;
  text: string;
  teacher: string;
  scope: string;
  time: string;
  state: DeskState;
  total: number;
  done: number;
  half: number;
  notDone: number;
  unchecked: number;
  /** Not done first, then half done, in roll order. */
  chase: DeskKid[];
  lastChecked: string;
  showAll: boolean;
  /** Ring parts: done, half done, not done, not marked. */
  arcs: RingArc[];
}

export interface RingArc { key: string; dash: string; offset: number; }

interface DeskDay { date: Date; key: string; dow: string; day: number; isToday: boolean; isFuture: boolean; }

/** One bar of the How often chart: a day, or a week in the 3 months view. */
export interface PulseCol {
  key: string;
  /** Last day the bar covers (same as key for a day). */
  toKey: string;
  from: Date;
  to: Date;
  n: number;
  /** Bar height, % of the busiest bar. */
  pct: number;
  /** Text under the bar; empty for most bars so the labels never crowd. */
  tick: string;
  tip: string;
  isToday: boolean;
  /** Sunday: no school, so no homework is expected. */
  isOff: boolean;
  /** A school day (or week) with no homework. */
  isGap: boolean;
}

/** One row of the Which classes list. */
export interface MixRow { label: string; n: number; pct: number; share: number; }

export type MixBy = 'class' | 'subject' | 'teacher';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** Names shown on a card before "+N more". */
const NAMES_SHOWN = 3;
/** Separator between the subject and the title in a homework title: "Kannada · Lesson 3". */
const SEP = ' · ';
/** Ring radius in the card's 44 x 44 drawing, and its length. */
const RING_R = 18;
const RING_C = 2 * Math.PI * RING_R;
/** How often: the periods, homework fetched per page, and the most pages. */
const PERIODS = [{ days: 14, label: '2 weeks' }, { days: 30, label: '30 days' }, { days: 90, label: '3 months' }];
const STATS_PAGE = 500;
const STATS_PAGES = 4;
/** Rows of Which classes shown before "Show all". */
const MIX_SHOWN = 4;

/**
 * Homework page for teachers and the admin side (admin, principal,
 * coordinator). Teachers see the homework they gave on a day; the admin
 * side sees every teacher's. Both can open a homework to mark students,
 * and teachers, admins and principals can give homework from here.
 * Giving homework uses the same server call as the Notifications page
 * (type HOMEWORK, sent to one class and section).
 */
@Component({
  selector: 'app-homework-desk',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    MatIconModule,
    MatDatepickerModule,
    MatNativeDateModule,
    MatProgressSpinnerModule,
    MatDialogModule,
    MatTooltipModule,
    MatSnackBarModule,
  ],
  templateUrl: './homework-desk.component.html',
  styleUrl: './homework-desk.component.scss',
})
export class HomeworkDeskComponent implements OnInit, OnDestroy {
  readonly today = startOfDay(new Date());
  selectedDate: Date = new Date(this.today);
  week: DeskDay[] = [];
  monthLabel = '';

  items: DeskItem[] = [];
  isLoading = false;
  hasMore = false;
  summary = { given: 0, toCheck: 0, notDone: 0 };

  /** Teacher: only their own homework. Admin side: everyone's. */
  isTeacher = false;
  /** The server lets teachers, admins and principals send; coordinators cannot. */
  canGive = false;
  readonly ringR = RING_R;

  // How often, and which classes: homework given over a period up to today.
  readonly periods = PERIODS;
  period = 30;
  statsState: 'loading' | 'ready' | 'error' = 'loading';
  /** More homework than we fetch: the graphs count the newest ones only. */
  statsCapped = false;
  pulse: PulseCol[] = [];
  statTotal = 0;
  statPerDay = '0';
  statGaps = 0;
  /** The dashed average line, as % of the chart height, and its label. */
  avgPct = 0;
  avgText = '';
  mixBy: MixBy = 'class';
  mixRows: MixRow[] = [];
  mixOpen = false;
  /** The list of sections that got none is open. */
  noneOpen = false;
  /** Narrow screens: which graph is showing. */
  insightTab: 'pulse' | 'mix' = 'pulse';
  /** By class: sections that got no homework in the period (a teacher: their own sections). */
  mixNone: string[] = [];
  private statsList: any[] = [];
  private dayCounts = new Map<string, number>();
  private classList: { classId: string; name: string; sections: { sectionId: string; name: string }[] }[] = [];
  private statsSeq = 0;
  /** A teacher's classes from their active assignments; no section = every section. */
  private myClasses: { classId: string; sectionId: string | null }[] = [];

  private classNames = new Map<string, string>();
  private sectionNames = new Map<string, string>();
  private subjectSet = new Set<string>();
  private seq = 0;
  private subs: Subscription[] = [];
  private rosterSub?: Subscription;

  constructor(
    private api: ApiService,
    private auth: AuthService,
    private subjectsApi: SubjectService,
    private router: Router,
    private snack: MatSnackBar,
    private dialog: MatDialog,
  ) {}

  ngOnInit(): void {
    const role = this.auth.currentRole;
    this.isTeacher = role === UserRole.TEACHER;
    this.canGive = role === UserRole.TEACHER || role === UserRole.SCHOOL_ADMIN || role === UserRole.PRINCIPAL;
    this.buildWeek();

    // Subject names, to tell "Kannada · Lesson 3" apart from a plain title.
    this.subs.push(this.subjectsApi.getSubjects().subscribe(list => {
      for (const s of list || []) if (s?.subjectId && s.name) this.subjectSet.add(s.name.trim().toLowerCase());
      this.items.forEach(it => this.splitTitle(it));
      this.buildMix();
    }));
    // Class and section names for the cards.
    this.subs.push(this.api.getClasses().subscribe({
      next: (res) => {
        for (const c of (Array.isArray(res?.data) ? res.data : []) as any[]) {
          if (!c?.classId) continue;
          this.classNames.set(c.classId, c.name || '');
          for (const s of c.sections || []) if (s?.sectionId) this.sectionNames.set(s.sectionId, s.name || '');
          this.classList.push({ classId: c.classId, name: c.name || '', sections: (c.sections || []).filter((s: any) => s?.sectionId) });
        }
        this.items.forEach(it => (it.scope = this.scopeOf(it.h)));
        this.buildMix();
      },
      error: () => {},
    }));
    // A teacher's own classes, to say which of them got no homework.
    if (this.isTeacher) {
      this.subs.push(this.api.getMyTeacherAssignments().subscribe({
        next: (res) => {
          this.myClasses = (((res?.data as any[]) || []) as any[])
            .filter(a => a?.classId && (!a.status || a.status === 'ACTIVE'))
            .map(a => ({ classId: a.classId, sectionId: a.sectionId || null }));
          this.buildMix();
        },
        error: () => {},
      }));
    }
    this.load();
    this.loadStats();
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
    this.rosterSub?.unsubscribe();
  }

  // ── Days ────────────────────────────────────────────────────────

  get isOnToday(): boolean { return sameDay(this.selectedDate, this.today); }
  get selectedKey(): string { return isoDate(this.selectedDate); }
  get canGoNext(): boolean { return this.week.length > 0 && this.week[6].date < this.today; }

  /** "Saturday" / "Today" / "Yesterday". */
  get dayTitle(): string {
    const ago = Math.round((this.today.getTime() - startOfDay(this.selectedDate).getTime()) / 86_400_000);
    return ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : DOW[this.selectedDate.getDay()];
  }

  /** "Today, 30 Dec" / "Yesterday, 29 Dec" / "Monday, 28 Dec 2026". */
  get dayHeading(): string {
    const d = this.selectedDate;
    const t = this.dayTitle;
    return t === 'Today' || t === 'Yesterday' ? `${t}, ${d.getDate()} ${MON[d.getMonth()]}` : this.dayDate;
  }

  get dayDate(): string {
    const d = this.selectedDate;
    return `${DOW[d.getDay()]}, ${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`;
  }

  pickDay(d: DeskDay): void {
    if (d.isFuture || sameDay(d.date, this.selectedDate)) return;
    this.selectedDate = new Date(d.date);
    this.buildWeek();
    this.load();
  }

  shiftWeek(n: number): void {
    const d = new Date(this.selectedDate);
    d.setDate(d.getDate() + n * 7);
    this.selectedDate = d > this.today ? new Date(this.today) : d;
    this.buildWeek();
    this.load();
  }

  goToday(): void {
    this.selectedDate = new Date(this.today);
    this.buildWeek();
    this.load();
  }

  /** From the calendar. */
  onDatePicked(): void {
    if (!this.selectedDate) this.selectedDate = new Date(this.today);
    this.buildWeek();
    this.load();
  }

  trackDay(_: number, d: DeskDay): string { return d.key; }

  private buildWeek(): void {
    const start = startOfDay(this.selectedDate);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // back to Monday
    this.week = Array.from({ length: 7 }, (_, i) => {
      const date = new Date(start);
      date.setDate(start.getDate() + i);
      return {
        date, key: isoDate(date), dow: DOW[date.getDay()].slice(0, 3), day: date.getDate(),
        isToday: sameDay(date, this.today), isFuture: date > this.today,
      };
    });
    const first = this.week[0].date, last = this.week[6].date;
    this.monthLabel = first.getMonth() === last.getMonth()
      ? `${MONTH[first.getMonth()]} ${first.getFullYear()}`
      : `${MON[first.getMonth()]} – ${MON[last.getMonth()]} ${last.getFullYear()}`;
  }

  // ── Homework list ───────────────────────────────────────────────

  load(): void {
    const seq = ++this.seq;
    this.rosterSub?.unsubscribe();
    this.isLoading = true;
    const day = isoDate(this.selectedDate);
    // Same calls as before: a teacher's own homework, or everyone's on the admin side.
    const req$ = this.isTeacher
      ? this.api.getHomeworkNotifications(day, 0, 50, true)
      : this.api.getHomeworkNotificationsRange(day, day, 0, 50, false);
    req$.subscribe({
      next: (res) => {
        if (seq !== this.seq) return;
        const list: any[] = (res?.data as any)?.content || [];
        const total = (res?.data as any)?.totalElements;
        this.hasMore = typeof total === 'number' && total > list.length;
        this.items = list
          .map(h => this.toItem(h))
          .sort((a, b) => (b.h.sentAt || b.h.createdAt || '').localeCompare(a.h.sentAt || a.h.createdAt || ''));
        this.isLoading = false;
        this.updateSummary();
        this.loadRosters(seq);
      },
      error: () => {
        if (seq !== this.seq) return;
        this.items = [];
        this.hasMore = false;
        this.isLoading = false;
        this.updateSummary();
      },
    });
  }

  /** One roster per homework, four at a time, so each card shows its own count. */
  private loadRosters(seq: number): void {
    this.rosterSub = from(this.items).pipe(
      mergeMap(it => this.api.getHomeworkRoster(it.id).pipe(
        map(res => ({ it, kids: ((res?.data as any)?.students || []) as DeskKid[], ok: true })),
        catchError(() => of({ it, kids: [] as DeskKid[], ok: false })),
      ), 4),
    ).subscribe(({ it, kids, ok }) => {
      if (seq !== this.seq) return;
      this.applyRoster(it, kids, ok);
      this.updateSummary();
    });
  }

  retryRoster(it: DeskItem, ev: Event): void {
    ev.stopPropagation();
    it.state = 'loading';
    this.api.getHomeworkRoster(it.id).subscribe({
      next: (res) => { this.applyRoster(it, ((res?.data as any)?.students || []) as DeskKid[], true); this.updateSummary(); },
      error: () => { it.state = 'error'; },
    });
  }

  private toItem(h: any): DeskItem {
    const { text, sender } = splitSignature(h.body || '');
    const at = h.sentAt || h.createdAt ? new Date(h.sentAt || h.createdAt) : null;
    const it: DeskItem = {
      h, id: h.notificationId, subject: '', title: '', text, teacher: sender,
      scope: this.scopeOf(h),
      time: at && !isNaN(at.getTime()) ? at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '',
      state: 'loading', total: 0, done: 0, half: 0, notDone: 0, unchecked: 0, chase: [], lastChecked: '', showAll: false,
      arcs: [],
    };
    this.splitTitle(it);
    return it;
  }

  /** "Kannada · Lesson 3" → subject Kannada, title Lesson 3, when Kannada is a subject of the school. */
  private splitTitle(it: DeskItem): void {
    const raw = (it.h.title || '').trim();
    const i = raw.indexOf(SEP.trim());
    if (i > 0) {
      const pre = raw.slice(0, i).trim();
      if (this.subjectSet.has(pre.toLowerCase())) {
        it.subject = pre;
        it.title = raw.slice(i + 1).trim() || 'Homework';
        return;
      }
    }
    it.subject = '';
    it.title = raw || 'Homework';
  }

  private scopeOf(h: any): string {
    if (h?.recipientType === 'INDIVIDUAL') {
      const n = (h.recipientIds || []).length;
      return n === 1 ? '1 student' : `${n} students`;
    }
    const cls = this.classNames.get(h?.recipientClassId) || '';
    if (!cls) return '';
    const sec = h?.recipientSectionId ? this.sectionNames.get(h.recipientSectionId) : '';
    return sec ? `${cls}${SEP}${sec}` : `${cls}${SEP}All sections`;
  }

  private applyRoster(it: DeskItem, kids: DeskKid[], ok: boolean): void {
    if (!ok) { it.state = 'error'; return; }
    let done = 0, half = 0, notDone = 0, unchecked = 0, last = 0;
    for (const k of kids) {
      if (k.status === 'DONE') done++;
      else if (k.status === 'HALF') half++;
      else if (k.status === 'PENDING') notDone++;
      else unchecked++;
      const t = k.markedAt ? new Date(k.markedAt).getTime() : 0;
      if (t > last) last = t;
    }
    Object.assign(it, { total: kids.length, done, half, notDone, unchecked });
    const order = (k: DeskKid) => (k.status === 'PENDING' ? 0 : 1);
    it.chase = kids
      .filter(k => k.status === 'PENDING' || k.status === 'HALF')
      .sort((a, b) => order(a) - order(b) || byRoll(a, b));
    it.lastChecked = last ? this.stamp(new Date(last)) : '';
    it.state = !kids.length ? 'empty'
      : unchecked === kids.length ? 'unchecked'
      : done === kids.length ? 'clear'
      : 'open';
    it.arcs = it.state === 'open' || it.state === 'clear' ? ringArcs(it) : [];
  }

  /** "11:05 am" today, else "28 Dec, 11:05 am". */
  private stamp(d: Date): string {
    return sameDay(d, this.today)
      ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
      : shortStamp(d);
  }

  private updateSummary(): void {
    this.summary = {
      given: this.items.length,
      toCheck: this.items.filter(i => i.state === 'unchecked').length,
      notDone: this.items.reduce((n, i) => n + i.notDone, 0),
    };
  }

  /** What the ring shows, for screen readers. */
  ringLabel(it: DeskItem): string {
    switch (it.state) {
      case 'loading': return 'Loading students';
      case 'error': return 'Could not load the students';
      case 'empty': return 'No students in this class';
      case 'unchecked': return `Not checked yet, ${it.total} students to check`;
      default: {
        const bits = [`${it.done} of ${it.total} done`];
        if (it.half) bits.push(`${it.half} half done`);
        if (it.notDone) bits.push(`${it.notDone} not done`);
        if (it.unchecked) bits.push(`${it.unchecked} not marked`);
        return bits.join(', ');
      }
    }
  }

  /** Card colour: red when someone has not done it, amber while there is
   *  checking or finishing left, green when everyone is done. */
  tone(it: DeskItem): 'red' | 'amber' | 'green' | 'none' {
    if (it.state === 'clear') return 'green';
    if (it.state === 'unchecked') return 'amber';
    if (it.state === 'open') return it.notDone ? 'red' : 'amber';
    return 'none';
  }

  shownChase(it: DeskItem): DeskKid[] {
    return it.showAll ? it.chase : it.chase.slice(0, NAMES_SHOWN);
  }

  hiddenCount(it: DeskItem): number {
    return Math.max(0, it.chase.length - NAMES_SHOWN);
  }

  toggleNames(it: DeskItem, ev: Event): void {
    ev.stopPropagation();
    it.showAll = !it.showAll;
  }

  kidLabel(k: DeskKid): string {
    return k.rollNumber ? `${k.rollNumber} · ${k.fullName}` : k.fullName;
  }

  /** "Aanya S." for the folded list; the full name and roll show on hover and when opened. */
  shortKid(k: DeskKid): string {
    const parts = (k.fullName || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length < 2) return parts[0] || k.rollNumber || 'Student';
    return `${parts[0]} ${parts[parts.length - 1][0]}.`;
  }

  initials(name: string): string {
    return initialsOf(name || '') || '?';
  }

  /** Opens the marking page. The homework travels along so that page can
   *  show it even when it was given on another day. */
  openRoster(it: DeskItem): void {
    if (!it.id) return;
    this.router.navigate(['/homework', it.id, 'roster'], { state: { hw: it.h, scope: it.scope } });
  }

  trackItem(_: number, it: DeskItem): string { return it.id; }
  trackKid(_: number, k: DeskKid): string { return k.studentId; }

  // ── How often, and which classes ────────────────────────────────

  /** Refresh: the day's homework and the graphs. */
  refresh(): void {
    this.load();
    this.loadStats();
  }

  setPeriod(days: number): void {
    if (this.period === days) return;
    this.period = days;
    this.loadStats();
  }

  setMix(by: MixBy): void {
    if (this.mixBy === by) return;
    this.mixBy = by;
    this.mixOpen = false;
    this.noneOpen = false;
    this.buildMix();
  }

  get mixModes(): { key: MixBy; label: string }[] {
    const modes: { key: MixBy; label: string }[] = [{ key: 'class', label: 'Class' }, { key: 'subject', label: 'Subject' }];
    if (!this.isTeacher) modes.push({ key: 'teacher', label: 'Teacher' });
    return modes;
  }

  get mixTitle(): string {
    return this.mixBy === 'subject' ? 'Which subjects' : this.mixBy === 'teacher' ? 'Which teachers' : 'Which classes';
  }

  get shownMix(): MixRow[] {
    return this.mixOpen ? this.mixRows : this.mixRows.slice(0, MIX_SHOWN);
  }

  get mixHidden(): number { return Math.max(0, this.mixRows.length - MIX_SHOWN); }

  get periodLabel(): string {
    return this.period === 90 ? 'the last 3 months' : `the last ${this.period} days`;
  }

  /** The picked day falls on this bar. */
  isSelCol(c: PulseCol): boolean {
    const k = this.selectedKey;
    return k >= c.key && k <= c.toKey;
  }

  /** Tab stop for the chart: the picked day's bar, else the last bar. */
  colTab(c: PulseCol, i: number): number {
    const sel = this.pulse.some(x => this.isSelCol(x));
    return (sel ? this.isSelCol(c) : i === this.pulse.length - 1) ? 0 : -1;
  }

  /** Arrow keys move along the bars. */
  colKey(ev: KeyboardEvent, i: number): void {
    const step = ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    ev.preventDefault();
    const bars = (ev.target as HTMLElement).parentElement?.querySelectorAll<HTMLButtonElement>('.hd-col');
    bars?.[Math.min(Math.max(i + step, 0), (bars?.length || 1) - 1)]?.focus();
  }

  /** A day's bar opens that day; a week's bar opens its busiest day. */
  pickCol(c: PulseCol): void {
    let day = c.from;
    if (c.key !== c.toKey) {
      let best = -1;
      for (let d = new Date(c.from); d <= c.to; d.setDate(d.getDate() + 1)) {
        const n = this.dayCounts.get(isoDate(d)) || 0;
        if (n > best) { best = n; day = new Date(d); }
      }
      if (best <= 0) day = new Date(c.to);
    }
    if (sameDay(day, this.selectedDate)) return;
    this.selectedDate = new Date(day);
    this.buildWeek();
    this.load();
  }

  trackCol(_: number, c: PulseCol): string { return c.key; }
  trackMix(_: number, r: MixRow): string { return r.label; }

  /** First day of the period: 14 or 30 days back, or Monday 12 weeks ago. */
  private periodStart(): Date {
    const d = new Date(this.today);
    if (this.period === 90) d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 12 * 7);
    else d.setDate(d.getDate() - (this.period - 1));
    return d;
  }

  /** Same server call as the day list, over the whole period (a few pages at most). */
  loadStats(): void {
    const seq = ++this.statsSeq;
    this.statsState = 'loading';
    const f = isoDate(this.periodStart()), t = isoDate(this.today);
    const page = (p: number) => this.api.getHomeworkNotificationsRange(f, t, p, STATS_PAGE, this.isTeacher);
    page(0).pipe(
      switchMap(res => {
        const first: any[] = (res?.data as any)?.content || [];
        const total: number = (res?.data as any)?.totalElements ?? first.length;
        const pages = Math.min(STATS_PAGES, Math.ceil(total / STATS_PAGE));
        if (pages <= 1) return of({ list: first, total });
        return forkJoin(Array.from({ length: pages - 1 }, (_, i) => page(i + 1))).pipe(
          map(rest => ({ list: first.concat(...rest.map(r => ((r?.data as any)?.content || []) as any[])), total })),
        );
      }),
    ).subscribe({
      next: ({ list, total }) => {
        if (seq !== this.statsSeq) return;
        this.statsList = list;
        this.statsCapped = total > list.length;
        this.statsState = 'ready';
        this.buildPulse();
        this.buildMix();
      },
      error: () => {
        if (seq !== this.statsSeq) return;
        this.statsState = 'error';
      },
    });
  }

  /** Bars, the three numbers and the average line. */
  private buildPulse(): void {
    const counts = new Map<string, number>();
    for (const h of this.statsList) {
      const at = new Date(h?.sentAt || h?.createdAt || '');
      if (isNaN(at.getTime())) continue;
      const k = isoDate(at);
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    this.dayCounts = counts;

    const start = this.periodStart();
    const days: { date: Date; key: string; n: number }[] = [];
    for (let d = new Date(start); d <= this.today; d.setDate(d.getDate() + 1)) {
      const key = isoDate(d);
      days.push({ date: new Date(d), key, n: counts.get(key) || 0 });
    }
    const school = days.filter(d => d.date.getDay() !== 0);
    const total = days.reduce((n, d) => n + d.n, 0);
    this.statTotal = total;
    this.statGaps = school.filter(d => !d.n).length;
    this.statPerDay = trim1(total / Math.max(1, school.length));

    let cols: PulseCol[];
    if (this.period === 90) {
      cols = [];
      for (let i = 0; i < days.length; i += 7) {
        const wk = days.slice(i, i + 7);
        const n = wk.reduce((s, d) => s + d.n, 0);
        const from = wk[0].date, to = wk[wk.length - 1].date;
        cols.push({
          key: wk[0].key, toKey: wk[wk.length - 1].key, from, to, n, pct: 0,
          tick: (i / 7) % 2 === 0 ? `${from.getDate()} ${MON[from.getMonth()]}` : '',
          tip: `Week of ${from.getDate()} ${MON[from.getMonth()]}: ${countText(n)}`,
          isToday: wk.some(d => sameDay(d.date, this.today)), isOff: false, isGap: !n,
        });
      }
      this.avgText = `${trim1(total / Math.max(1, cols.length))} a week`;
      this.avgPct = cols.length ? total / cols.length : 0;
    } else {
      cols = days.map((d, i) => {
        const off = d.date.getDay() === 0;
        const label = `${DOW[d.date.getDay()].slice(0, 3)} ${d.date.getDate()} ${MON[d.date.getMonth()]}`;
        const today = sameDay(d.date, this.today);
        // 2 weeks: every day's date; 30 days: Mondays and the first bar.
        const tick = this.period === 14 ? String(d.date.getDate())
          : d.date.getDay() === 1 && i > 0 ? `${d.date.getDate()} ${MON[d.date.getMonth()]}` : '';
        return {
          key: d.key, toKey: d.key, from: d.date, to: d.date, n: d.n, pct: 0, tick,
          tip: `${today ? 'Today, ' : ''}${label}: ${d.n ? countText(d.n) : off ? 'none (Sunday)' : 'no homework'}`,
          isToday: today, isOff: off, isGap: !d.n && !off,
        };
      });
      this.avgText = `${this.statPerDay} a day`;
      this.avgPct = total / Math.max(1, school.length);
    }
    const max = Math.max(1, ...cols.map(c => c.n));
    cols.forEach(c => (c.pct = (c.n / max) * 100));
    this.avgPct = total ? (this.avgPct / max) * 100 : 0;
    this.pulse = cols;
  }

  /** Homework per class, subject or teacher, busiest first. */
  buildMix(): void {
    if (this.statsState !== 'ready') return;
    const counts = new Map<string, number>();
    for (const h of this.statsList) {
      const k = this.mixKey(h);
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const rows = [...counts.entries()]
      .map(([label, n]) => ({ label, n, pct: 0, share: 0 }))
      .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, undefined, { numeric: true }));
    const max = Math.max(1, ...rows.map(r => r.n));
    const all = Math.max(1, this.statsList.length);
    rows.forEach(r => { r.pct = (r.n / max) * 100; r.share = Math.round((r.n / all) * 100); });
    this.mixRows = rows;

    // Sections that got none (homework to all sections counts for each):
    // every section on the admin side, a teacher's own sections for them.
    this.mixNone = [];
    if (this.mixBy !== 'class' || !this.classList.length) return;
    const got = new Set<string>();
    for (const h of this.statsList) {
      if (h?.recipientType !== 'CLASS' || !h.recipientClassId) continue;
      got.add(h.recipientSectionId ? `${h.recipientClassId}/${h.recipientSectionId}` : `${h.recipientClassId}/*`);
    }
    const seen = new Set<string>();
    for (const c of this.classList) {
      const mine = this.isTeacher ? this.myClasses.filter(m => m.classId === c.classId) : null;
      if (mine && !mine.length) continue;
      for (const sec of c.sections) {
        if (mine && !mine.some(m => !m.sectionId || m.sectionId === sec.sectionId)) continue;
        const key = `${c.classId}/${sec.sectionId}`;
        if (seen.has(key) || got.has(key) || got.has(`${c.classId}/*`)) continue;
        seen.add(key);
        this.mixNone.push(`${c.name}${SEP}${sec.name}`);
      }
    }
  }

  private mixKey(h: any): string {
    if (this.mixBy === 'teacher') return splitSignature(h?.body || '').sender?.trim() || 'Name not known';
    if (this.mixBy === 'subject') {
      const raw = (h?.title || '').trim();
      const i = raw.indexOf(SEP.trim());
      const pre = i > 0 ? raw.slice(0, i).trim() : '';
      return pre && this.subjectSet.has(pre.toLowerCase()) ? pre : 'No subject';
    }
    if (h?.recipientType === 'INDIVIDUAL') return 'Some students';
    return this.scopeOf(h) || 'Other';
  }

  // ── Give homework ───────────────────────────────────────────────

  /** Opens the Give homework popup; after a send, shows today's list with the new homework. */
  openGive(): void {
    GiveHomeworkDialogComponent.open(this.dialog, { isTeacher: this.isTeacher }).subscribe(sent => {
      if (!sent) return;
      this.snack.open(`Homework sent to ${sent.label}`, 'Close', { duration: 3500 });
      if (this.isOnToday) this.load();
      else this.goToday();
      this.loadStats();
    });
  }
}

// ── Helpers ─────────────────────────────────────────────────────────

function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** yyyy-MM-dd in local time, as the server expects. */
function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "3 homework". */
function countText(n: number): string {
  return `${n} homework`;
}

/** One decimal, without a trailing ".0". */
function trim1(n: number): string {
  return (Math.round(n * 10) / 10).toString();
}

/** "28 Dec, 10:30 am". */
function shortStamp(d: Date): string {
  return `${d.getDate()} ${MON[d.getMonth()]}, ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
}

function byRoll(a: DeskKid, b: DeskKid): number {
  return (a.rollNumber || '').localeCompare(b.rollNumber || '', undefined, { numeric: true })
    || (a.fullName || '').localeCompare(b.fullName || '');
}

/**
 * The ring's parts in order (done, half, not done, not marked), each as a
 * dash along the circle with a small gap between parts.
 */
function ringArcs(it: DeskItem): RingArc[] {
  const parts = ([['done', it.done], ['half', it.half], ['not', it.notDone], ['unmarked', it.unchecked]] as [string, number][])
    .filter(([, n]) => n > 0);
  const total = Math.max(1, it.total);
  const gap = parts.length > 1 ? 2 : 0;
  let at = 0;
  return parts.map(([key, n]) => {
    const full = (n / total) * RING_C;
    const len = Math.max(0.8, full - gap);
    const arc = { key, dash: `${len.toFixed(2)} ${(RING_C - len).toFixed(2)}`, offset: -at };
    at += full;
    return arc;
  });
}
