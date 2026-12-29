import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatSelectModule } from '@angular/material/select';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { DragScrollDirective } from '../../../shared/directives/drag-scroll.directive';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { AcademicYear, ScheduleConfig, Timetable, TimetablePeriod } from '../../../core/models';

// My Timetable for teachers: the whole week as one board. Each class section
// has its own colour, free periods show as gaps, and tapping a class lights
// up only that class.

/** The teacher dashboard's class colours. */
const CLASS_HUES = ['indigo', 'teal', 'orange', 'pink', 'sky', 'violet'];

const DAY_LIST = [
  { key: 'MONDAY', short: 'Mon', long: 'Monday' },
  { key: 'TUESDAY', short: 'Tue', long: 'Tuesday' },
  { key: 'WEDNESDAY', short: 'Wed', long: 'Wednesday' },
  { key: 'THURSDAY', short: 'Thu', long: 'Thursday' },
  { key: 'FRIDAY', short: 'Fri', long: 'Friday' },
  { key: 'SATURDAY', short: 'Sat', long: 'Saturday' },
];
const WEEK_KEYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** One of the teacher's periods. */
export interface Lesson {
  n: number;
  start: string;
  end: string;
  startMin: number;
  endMin: number;
  subject: string;
  classId: string;
  /** "classId:sectionId" — one class section. */
  classKey: string;
  /** "11th · A" */
  classLabel: string;
  /** "11A", for the small board on phones. */
  code: string;
  room: string;
  hue: string;
}

/** One period of one day on the board. */
export interface Cell {
  n: number;
  lesson: Lesson | null;
  /** Other lessons at the same period (a clash in the timetable). */
  extra: number;
  /** Bell time for a free period, when the school's timetable has it. */
  start: string;
  end: string;
  /** Show the time inside the cell (when this period's time differs from the header). */
  showTime: boolean;
}

export interface DayRow {
  key: string;
  short: string;
  long: string;
  date: Date;
  isToday: boolean;
  holiday: string;
  cells: Cell[];
  /** Periods taught that day. */
  count: number;
  /** Periods in that day's timetable. */
  slots: number;
}

export interface ClassChip {
  key: string;
  label: string;
  hue: string;
  subjects: string;
  count: number;
}

export interface Col {
  n: number;
  /** "9:00 AM", or "" when days differ. */
  time: string;
}

export interface Status {
  tone: 'live' | 'next' | 'rest' | 'off';
  icon: string;
  main: string;
  sub: string;
  progress: number | null;
}

interface Holiday {
  startDate: string;
  endDate: string;
  title: string;
}

@Component({
  selector: 'app-teacher-timetable',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    MatSelectModule,
    MatIconModule,
    MatTooltipModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    DragScrollDirective,
  ],
  templateUrl: './teacher-timetable.component.html',
  styleUrl: './teacher-timetable.component.scss',
})
export class TeacherTimetableComponent implements OnInit, OnDestroy {
  academicYears: AcademicYear[] = [];
  selectedAcademicYearId = '';

  timetables: Timetable[] = [];
  rows: DayRow[] = [];
  cols: Col[] = [];
  chips: ClassChip[] = [];
  /** Lunch sits after this period on every day; 0 = no lunch column. */
  lunchAfter = 0;
  lunchTime = '';
  gridCols = '';

  totalPeriodsPerWeek = 0;
  freePerWeek: number | null = null;
  uniqueSubjects = 0;
  uniqueClasses = 0;
  weekCaption = '';
  todayHolidayTitle = '';

  /** The class picked in the legend; the board dims every other class. */
  focus = '';
  /** The period tapped on the board, shown in full under it. */
  picked: { row: DayRow; cell: Cell } | null = null;
  status: Status | null = null;
  /** Minutes since midnight, refreshed every half minute. */
  nowMin = 0;

  isLoading = false;
  teacherId = '';
  teacherName = '';

  private classNameMap: Record<string, string> = {};
  private sectionNameMap: Record<string, string> = {};
  private holidays: Holiday[] = [];
  /** One class's full timetable: bell times, free periods and lunch. */
  private ref: Timetable | null = null;
  private lessonsByDay = new Map<string, Lesson[]>();
  private request = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private api: ApiService,
    private authService: AuthService,
    private snackBar: MatSnackBar,
  ) {}

  ngOnInit(): void {
    const user = this.authService.currentUser;
    this.teacherId = user?.userId || '';
    this.teacherName = user ? `${user.firstName || ''} ${user.lastName || ''}`.trim() : '';

    if (!this.teacherId) {
      this.snackBar.open('Please sign in again to view your timetable', 'Close', { duration: 3000 });
      return;
    }

    this.loadClassNames();
    this.loadHolidays();
    this.loadAcademicYears();
    this.timer = setInterval(() => this.tick(), 30_000);
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  // ── Loading ───────────────────────────────────────────────────────────

  private loadHolidays(): void {
    this.api.getHolidays().subscribe({
      next: (res) => {
        this.holidays = (res?.data || []).map((h: any) => ({
          startDate: h.startDate,
          endDate: h.endDate || h.startDate,
          title: h.title || 'Holiday',
        }));
        if (this.timetables.length) this.build();
      },
      error: () => { this.holidays = []; },
    });
  }

  private loadClassNames(): void {
    this.api.getClasses().subscribe({
      next: (res) => {
        const classes = Array.isArray(res.data) ? res.data : [];
        classes.forEach((c: any) => {
          if (c?.classId) this.classNameMap[c.classId] = c.name || c.classId;
          (c?.sections || []).forEach((s: any) => {
            if (s?.sectionId) this.sectionNameMap[s.sectionId] = s.name || s.sectionId;
          });
        });
        if (this.timetables.length) this.build();
      },
    });
  }

  loadAcademicYears(): void {
    this.api.getAcademicYears().subscribe({
      next: (res) => {
        this.academicYears = res.data || [];
        const current = this.academicYears.find((y) => y.current) || this.academicYears[0];
        if (current) {
          this.selectedAcademicYearId = current.academicYearId;
          this.loadSchedule();
        }
      },
    });
  }

  onAcademicYearChange(): void {
    if (this.selectedAcademicYearId) {
      this.loadSchedule();
    } else {
      this.timetables = [];
      this.build();
    }
  }

  loadSchedule(): void {
    if (!this.teacherId || !this.selectedAcademicYearId) return;
    const request = ++this.request;
    const yearId = this.selectedAcademicYearId;
    this.isLoading = true;
    this.picked = null;
    this.focus = '';

    this.api.getTeacherTimetable(this.teacherId, yearId).subscribe({
      next: (res) => {
        if (request !== this.request) return;
        this.timetables = res.data || [];
        this.ref = null;
        this.build();
        this.isLoading = false;
        this.loadBellTimes(request, yearId);
      },
      error: () => {
        if (request !== this.request) return;
        this.timetables = [];
        this.ref = null;
        this.build();
        this.isLoading = false;
        this.snackBar.open('Failed to load your timetable', 'Close', { duration: 3000 });
      },
    });
  }

  /**
   * The teacher's own timetable only has their periods. One class's full
   * timetable adds the bell times of free periods and where lunch falls.
   * Read only; the board works without it.
   */
  private loadBellTimes(request: number, yearId: string): void {
    const counts = new Map<string, number>();
    for (const tt of this.timetables) {
      const n = (tt.schedule || []).reduce((s, d) => s + (d.periods?.length || 0), 0);
      counts.set(`${tt.classId}:${tt.sectionId}`, (counts.get(`${tt.classId}:${tt.sectionId}`) || 0) + n);
    }
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!best) return;
    const [classId, sectionId] = best.split(':');
    this.api.getClassTimetables(classId, yearId).subscribe({
      next: (res) => {
        if (request !== this.request) return;
        const list = Array.isArray(res?.data) ? res.data : [];
        this.ref = list.find(t => t.sectionId === sectionId) || null;
        if (this.ref) this.build();
      },
      error: () => {},
    });
  }

  // ── Building the board ────────────────────────────────────────────────

  private build(): void {
    const today = startOfDay(new Date());
    const todayKey = WEEK_KEYS[today.getDay()];
    const hueOf = this.classHues();
    const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

    // Every lesson, by day.
    this.lessonsByDay.clear();
    for (const tt of this.timetables) {
      const className = tt.className || this.classNameMap[tt.classId] || tt.classId || 'Class';
      const sectionName = tt.sectionName || this.sectionNameMap[tt.sectionId] || '';
      for (const day of tt.schedule || []) {
        const key = (day.dayOfWeek || '').toUpperCase();
        for (const p of day.periods || []) {
          if (p.teacherId && p.teacherId !== this.teacherId) continue;
          const list = this.lessonsByDay.get(key) || [];
          list.push(this.lessonOf(p, tt, className, sectionName, hueOf));
          this.lessonsByDay.set(key, list);
        }
      }
    }
    this.lessonsByDay.forEach(list => list.sort((a, b) => a.n - b.n || natural(a.classLabel, b.classLabel)));

    // How many periods each day has, and the board's width.
    const slotsOf = (key: string) => Math.max(
      0,
      ...(this.lessonsByDay.get(key) || []).map(l => l.n),
      ...this.refPeriods(key).map(p => p.periodNumber),
    );
    const width = Math.max(0, ...DAY_LIST.map(d => slotsOf(d.key)));

    // A period's time goes in the header when every day rings it at the same time.
    this.cols = [];
    const headTimes = new Map<number, string>();
    for (let n = 1; n <= width; n++) {
      const seen = new Set<string>();
      for (const d of DAY_LIST) {
        const t = this.timeOf(d.key, n);
        if (t) seen.add(t.start + '-' + t.end);
      }
      const one = seen.size === 1 ? [...seen][0].split('-') : null;
      const time = one ? this.fmt(one[0]) : '';
      headTimes.set(n, seen.size === 1 ? [...seen][0] : '');
      this.cols.push({ n, time });
    }

    // Rows, one per school day.
    let total = 0, free = 0;
    const subjects = new Set<string>(), classes = new Set<string>();
    const chipMap = new Map<string, ClassChip & { subjectSet: Set<string> }>();
    this.todayHolidayTitle = '';

    this.rows = DAY_LIST.map(d => {
      const date = this.weekDateFor(d.key, today);
      const holiday = this.holidayOn(date)?.title || '';
      const lessons = this.lessonsByDay.get(d.key) || [];
      const slots = slotsOf(d.key);
      const cells: Cell[] = [];
      for (let n = 1; n <= width; n++) {
        const here = lessons.filter(l => l.n === n);
        const t = this.timeOf(d.key, n);
        const head = headTimes.get(n) || '';
        cells.push({
          n, lesson: here[0] || null, extra: Math.max(0, here.length - 1),
          start: t?.start || '', end: t?.end || '',
          showTime: !!t && !head,
        });
      }
      const isToday = d.key === todayKey;
      if (holiday && isToday) this.todayHolidayTitle = holiday;
      if (!holiday) {
        total += lessons.length;
        free += Math.max(0, slots - new Set(lessons.map(l => l.n)).size);
        lessons.forEach(l => { subjects.add(l.subject); classes.add(l.classKey); });
      }
      // The legend counts a normal week, holidays or not.
      for (const l of lessons) {
        let c = chipMap.get(l.classKey);
        if (!c) {
          c = { key: l.classKey, label: l.classLabel, hue: l.hue, subjects: '', count: 0, subjectSet: new Set() };
          chipMap.set(l.classKey, c);
        }
        c.count++;
        c.subjectSet.add(l.subject);
      }
      return { key: d.key, short: d.short, long: d.long, date, isToday, holiday, cells, count: lessons.length, slots };
    });

    this.chips = [...chipMap.values()]
      .map(({ subjectSet, ...c }) => ({ ...c, subjects: [...subjectSet].sort(natural).join(', ') }))
      .sort((a, b) => natural(a.label, b.label));
    if (this.focus && !this.chips.some(c => c.key === this.focus)) this.focus = '';

    this.totalPeriodsPerWeek = total;
    this.freePerWeek = this.ref ? free : null;
    this.uniqueSubjects = subjects.size;
    this.uniqueClasses = classes.size;

    // Lunch: one column when every day breaks after the same period.
    const afters = DAY_LIST.map(d => this.lunchFor(d.key)).filter((x): x is number => x !== null);
    this.lunchAfter = afters.length && afters.every(a => a === afters[0]) && afters[0] > 0 && afters[0] < width ? afters[0] : 0;
    const cfg = this.ref?.scheduleConfig;
    this.lunchTime = this.lunchAfter && cfg?.lunchStart && cfg?.lunchEnd ? this.range(cfg.lunchStart, cfg.lunchEnd) : '';
    this.gridCols = this.columnsFor(width);

    const first = this.rows[0]?.date, last = this.rows[this.rows.length - 1]?.date;
    this.weekCaption = first && last
      ? `Week of ${first.getDate()} ${MON[first.getMonth()]} – ${last.getDate()} ${MON[last.getMonth()]} ${last.getFullYear()}`
      : '';

    if (this.picked) {
      const row = this.rows.find(r => r.key === this.picked!.row.key);
      const cell = row?.cells.find(c => c.n === this.picked!.cell.n);
      this.picked = row && cell ? { row, cell } : null;
    }
    this.tick();
  }

  private lessonOf(p: TimetablePeriod, tt: Timetable, className: string, sectionName: string,
                   hueOf: (classKey: string) => string): Lesson {
    const start = hhmm(p.startTime), end = hhmm(p.endTime);
    const name = (p.subjectName || p.activityLabel || '').trim();
    const part = (p.componentLabel || p.subPartLabel || '').trim();
    const subject = name && name !== '-' ? (part ? `${name} (${part})` : name) : 'Class period';
    return {
      n: p.periodNumber,
      start, end, startMin: toMin(start), endMin: toMin(end),
      subject,
      classId: tt.classId,
      classKey: `${tt.classId}:${tt.sectionId}`,
      classLabel: sectionName ? `${className} · ${sectionName}` : className,
      code: shortCode(className, sectionName),
      room: (p.roomNumber || '').trim(),
      hue: hueOf(`${tt.classId}:${tt.sectionId}`),
    };
  }

  /** One colour per class section, in class order (9th C, 10th A, 10th B …). */
  private classHues(): (classKey: string) => string {
    const label = (t: Timetable) => `${t.className || this.classNameMap[t.classId] || ''} ${t.sectionName || this.sectionNameMap[t.sectionId] || ''}`;
    const keys = new Map<string, string>();
    for (const t of this.timetables) keys.set(`${t.classId}:${t.sectionId}`, label(t));
    const order = [...keys.entries()].sort((a, b) => a[1].localeCompare(b[1], undefined, { numeric: true })).map(([k]) => k);
    const map = new Map(order.map((k, i) => [k, CLASS_HUES[i % CLASS_HUES.length]]));
    return (key: string) => map.get(key) || 'slate';
  }

  /** "92px repeat(4, …) 22px repeat(3, …) 64px": day, periods, lunch, load. */
  private columnsFor(width: number): string {
    const p = 'minmax(var(--tt-cell), 1fr)';
    const run = (k: number) => (k > 0 ? `repeat(${k}, ${p})` : '');
    const mid = this.lunchAfter ? `${run(this.lunchAfter)} var(--tt-lunch) ${run(width - this.lunchAfter)}` : run(width);
    return `var(--tt-day) ${mid} var(--tt-load)`;
  }

  // ── Bell times from the full class timetable ──────────────────────────

  private refPeriods(dayKey: string): TimetablePeriod[] {
    const day = (this.ref?.schedule || []).find(d => (d.dayOfWeek || '').toUpperCase() === dayKey);
    return day?.periods || [];
  }

  private timeOf(dayKey: string, n: number): { start: string; end: string } | null {
    const own = (this.lessonsByDay.get(dayKey) || []).find(l => l.n === n && l.start && l.end);
    if (own) return { start: own.start, end: own.end };
    const p = this.refPeriods(dayKey).find(x => x.periodNumber === n && x.startTime && x.endTime);
    return p ? { start: hhmm(p.startTime), end: hhmm(p.endTime) } : null;
  }

  /** Lunch comes after this period on that day; null when unknown or none. */
  private lunchFor(dayKey: string): number | null {
    const cfg = this.ref?.scheduleConfig;
    if (!cfg) return null;
    const own: ScheduleConfig | undefined = cfg.perDayOverrides?.[dayKey];
    return own?.periodsBeforeLunch ?? cfg.periodsBeforeLunch ?? 4;
  }

  // ── Now and next ──────────────────────────────────────────────────────

  /** Refreshes what is on now. Runs after each build and every half minute. */
  tick(): void {
    const now = new Date();
    this.nowMin = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
    this.status = this.computeStatus(now);
  }

  private computeStatus(now: Date): Status | null {
    if (!this.totalPeriodsPerWeek && !this.lessonsByDay.size) return null;
    const today = startOfDay(now);
    const key = WEEK_KEYS[today.getDay()];
    const holiday = this.holidayOn(today)?.title;
    const todays = (holiday ? [] : this.lessonsByDay.get(key) || []).filter(l => l.startMin >= 0);
    const where = (l: Lesson) => [l.classLabel, this.roomOf(l)].filter(Boolean).join(' · ');

    const live = todays.find(l => l.endMin > l.startMin && this.nowMin >= l.startMin && this.nowMin < l.endMin);
    if (live) {
      const left = Math.max(1, Math.ceil(live.endMin - this.nowMin));
      return {
        tone: 'live', icon: '', main: `Teaching now · P${live.n} ${live.subject}`,
        sub: `${where(live)} · ends in ${left} min`,
        progress: Math.round(((this.nowMin - live.startMin) / (live.endMin - live.startMin)) * 100),
      };
    }
    const next = todays.find(l => l.startMin > this.nowMin);
    if (next) {
      const mins = Math.ceil(next.startMin - this.nowMin);
      const when = mins < 60 ? `in ${mins} min` : `at ${this.fmt(next.start)}`;
      return { tone: 'next', icon: 'alarm', main: `Next class ${when} · P${next.n} ${next.subject}`, sub: where(next), progress: null };
    }

    // Nothing more today: the first class of the next school day.
    const lead = holiday ? `Holiday today · ${holiday}` : todays.length ? 'Done for today' : 'No classes today';
    for (let k = 1; k <= 14; k++) {
      const d = new Date(today);
      d.setDate(today.getDate() + k);
      const dk = WEEK_KEYS[d.getDay()];
      if (dk === 'SUNDAY' || this.holidayOn(d)) continue;
      const first = (this.lessonsByDay.get(dk) || [])[0];
      if (!first) continue;
      const day = k === 1 ? 'Tomorrow' : `${DAY_LIST.find(x => x.key === dk)?.long || ''}, ${d.getDate()} ${MON[d.getMonth()]}`;
      const at = first.start ? ` at ${this.fmt(first.start)}` : '';
      return { tone: holiday ? 'off' : 'rest', icon: holiday ? 'beach_access' : 'event_available', main: lead,
               sub: `Next: ${day} · P${first.n} ${first.subject} · ${first.classLabel}${at}`, progress: null };
    }
    return { tone: holiday ? 'off' : 'rest', icon: holiday ? 'beach_access' : 'event_available', main: lead, sub: '', progress: null };
  }

  /** past / now / soon for today's cells; '' on other days. */
  cellState(row: DayRow, cell: Cell): '' | 'past' | 'now' {
    if (!row.isToday || row.holiday || !cell.lesson) return '';
    const l = cell.lesson;
    if (l.endMin <= l.startMin) return '';
    if (this.nowMin >= l.endMin) return 'past';
    if (this.nowMin >= l.startMin) return 'now';
    return '';
  }

  // ── Board interaction ─────────────────────────────────────────────────

  setFocus(key: string): void {
    this.focus = this.focus === key ? '' : key;
  }

  pick(row: DayRow, cell: Cell): void {
    this.picked = this.picked && this.picked.row.key === row.key && this.picked.cell.n === cell.n ? null : { row, cell };
  }

  isPicked(row: DayRow, cell: Cell): boolean {
    return !!this.picked && this.picked.row.key === row.key && this.picked.cell.n === cell.n;
  }

  isDim(cell: Cell): boolean {
    return !!this.focus && (!cell.lesson || cell.lesson.classKey !== this.focus);
  }

  /** Lessons a class has on one day, for the legend's light-up mode. */
  focusCount(row: DayRow): number {
    return row.cells.filter(c => c.lesson && c.lesson.classKey === this.focus).length;
  }

  cellLabel(row: DayRow, cell: Cell): string {
    const head = `${row.long}, period ${cell.n}`;
    if (!cell.lesson) return `${head}: free`;
    const l = cell.lesson;
    return `${head}: ${l.subject}, ${l.classLabel}${l.room ? ', ' + this.roomOf(l) : ''}${l.start ? ', ' + this.range(l.start, l.end) : ''}`;
  }

  /** "Room 12", but "Lab 2" stays "Lab 2". */
  roomOf(l: Lesson): string {
    return !l.room ? '' : /^\d/.test(l.room) ? 'Room ' + l.room : l.room;
  }

  cellTime(cell: Cell): string {
    const l = cell.lesson;
    return l?.start ? this.range(l.start, l.end) : cell.start ? this.range(cell.start, cell.end) : '';
  }

  loadShare(row: DayRow): number {
    return row.slots ? Math.round((row.count / row.slots) * 100) : 0;
  }

  dayDate(row: DayRow): string {
    return `${row.date.getDate()} ${MON[row.date.getMonth()]}`;
  }

  hasAnyPeriods(): boolean {
    return this.rows.some(r => r.count > 0);
  }

  trackRow(_: number, r: DayRow): string { return r.key; }
  trackCell(_: number, c: Cell): number { return c.n; }

  // ── Dates and times ───────────────────────────────────────────────────

  /** The date this week (Sunday to Saturday) that falls on the given day. */
  private weekDateFor(dayKey: string, today: Date): Date {
    const d = new Date(today);
    d.setDate(today.getDate() + WEEK_KEYS.indexOf(dayKey) - today.getDay());
    return d;
  }

  private holidayOn(date: Date): Holiday | null {
    const s = iso(date);
    return this.holidays.find(h => h.startDate && s >= h.startDate.slice(0, 10) && s <= (h.endDate || h.startDate).slice(0, 10)) || null;
  }

  private get h24(): boolean {
    return this.ref?.scheduleConfig?.displayTimeFormat === 'h24';
  }

  /** "13:00" → "1:00 PM", unless the school shows 24-hour times. */
  fmt(value: string): string {
    const v = hhmm(value);
    if (!v || this.h24) return v;
    const [h, m] = v.split(':').map(Number);
    return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
  }

  /** "8:00 – 8:45 AM", keeping AM/PM once when both ends share it. */
  range(a: string, b: string): string {
    const x = this.fmt(a), y = this.fmt(b);
    if (!x || !y) return x || y;
    if (!this.h24 && x.slice(-2) === y.slice(-2)) return `${x.slice(0, -3)} – ${y}`;
    return `${x} – ${y}`;
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "8:00", "08:00:00" → "08:00"; anything else → "". */
function hhmm(v: string | undefined | null): string {
  const m = /^(\d{1,2}):(\d{2})/.exec((v || '').trim());
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '';
}

function toMin(v: string): number {
  if (!v) return -1;
  const [h, m] = v.split(':').map(Number);
  return h * 60 + m;
}

/** "11th" + "A" → "11A"; "LKG" + "A" → "LKG A". */
function shortCode(className: string, sectionName: string): string {
  const base = className.replace(/^(\d+)\s*(st|nd|rd|th)\b/i, '$1').replace(/^class\s+/i, '').trim();
  if (!sectionName) return base;
  return /\d$/.test(base) ? base + sectionName : `${base} ${sectionName}`;
}
