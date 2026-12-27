import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { ApiService } from '../../../core/services/api.service';
import { StudentProfileSummary } from '../../../core/models';

/** Schools ask for 75% attendance; every number on the page is read against it. */
const TARGET = 75;

type DayStatus = 'PRESENT' | 'ABSENT' | 'LATE' | 'HALF_DAY' | 'PARTIAL';
type CellStatus = DayStatus | 'HOLIDAY' | 'SUNDAY' | 'UPCOMING' | 'NONE';
type Tone = 'good' | 'watch' | 'low' | 'none';

interface Mark {
  date: string;
  periodNumber: number;
  subjectName?: string;
  status: string;
  remarks?: string;
}

/** One school day for this student. For period-wise schools, present/total count the classes that day. */
interface Day {
  date: string;
  status: DayStatus;
  present: number;
  absent: number;
  total: number;
  remarks: string;
  periods: Mark[];
}

interface Cell {
  date: string;
  day: number;
  inMonth: boolean;
  today: boolean;
  status: CellStatus;
  label: string;
}

interface MonthStat {
  key: string;
  label: string;
  present: number;
  total: number;
  pct: number;
}

interface Insight {
  icon: string;
  text: string;
  tone: Tone | 'info';
}

interface Holiday { from: string; to: string; title: string; }

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

@Component({
  selector: 'app-my-attendance',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './my-attendance.component.html',
  styleUrl: './my-attendance.component.scss',
})
export class MyAttendanceComponent implements OnInit {
  readonly target = TARGET;
  readonly ringLength = 2 * Math.PI * 52;
  readonly weekHead = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  isLoading = true;
  notFound = false;

  /** "DAY_WISE" or "SUBJECT_WISE": subject cards only show for subject-wise schools. */
  attendanceMode: 'DAY_WISE' | 'SUBJECT_WISE' = 'DAY_WISE';
  summary: StudentProfileSummary | null = null;

  /** False when the day list could not be loaded; the calendar parts then stay hidden. */
  hasDays = false;
  days: Day[] = [];
  private byDate = new Map<string, Day>();
  private holidays: Holiday[] = [];
  /** Whole-day marks count days; period marks count classes. */
  unit: 'day' | 'class' = 'day';
  yearFrom = '';
  yearTo = '';

  months: MonthStat[] = [];
  monthKey = '';
  cells: Cell[] = [];
  selected: string | null = null;

  insights: Insight[] = [];
  missed: Day[] = [];
  showAllMissed = false;

  /** "If I attend the next N days" planner. */
  plan = 10;

  private readonly today = isoDate(new Date());

  constructor(private api: ApiService) {}

  ngOnInit(): void {
    forkJoin({
      mode: this.api.getAttendanceMode().pipe(catchError(() => of({ data: { mode: 'DAY_WISE' } } as any))),
      summary: this.api.getMyProfileSummary().pipe(catchError(() => of(null))),
      days: this.api.getMyAttendanceDays().pipe(catchError(() => of(null))),
      holidays: this.api.getHolidays().pipe(catchError(() => of({ data: [] } as any))),
    }).subscribe(({ mode, summary, days, holidays }) => {
      this.attendanceMode = (mode?.data as any)?.mode === 'SUBJECT_WISE' ? 'SUBJECT_WISE' : 'DAY_WISE';
      this.summary = summary?.data || null;
      this.notFound = !this.summary;
      this.holidays = readHolidays(holidays?.data);

      if (days?.data) {
        this.hasDays = true;
        this.yearFrom = days.data.from || '';
        this.yearTo = days.data.to || '';
        this.buildDays((days.data.marks || []) as Mark[]);
      }

      const need = this.neededToReach;
      this.plan = need > 0 ? Math.min(need, 10) : 10;
      this.isLoading = false;
    });
  }

  // ── Headline numbers (always from the summary, so they match the dashboard) ──

  get overall() {
    return this.summary?.attendance?.overall || { present: 0, absent: 0, late: 0, halfDay: 0, total: 0, percentage: 0 };
  }

  get pct(): number {
    return this.overall.percentage || 0;
  }

  get firstName(): string {
    return (this.summary?.student?.name || '').split(' ')[0] || 'You';
  }

  get subtitle(): string {
    const s = this.summary?.student;
    if (!s) return '';
    return [s.className, s.sectionName ? `Section ${s.sectionName}` : '', s.academicYearLabel].filter(Boolean).join(' · ');
  }

  get tone(): Tone {
    if (!this.overall.total) return 'none';
    return toneFor(this.pct);
  }

  get toneLabel(): string {
    return { good: 'On track', watch: 'Needs care', low: `Below ${TARGET}%`, none: 'Not started' }[this.tone];
  }

  get unitWord(): string {
    return this.unit === 'day' ? 'day' : 'class';
  }

  get unitWords(): string {
    return this.unit === 'day' ? 'days' : 'classes';
  }

  plural(n: number, word = this.unitWord): string {
    return `${n} ${n === 1 ? word : word === 'class' ? 'classes' : word + 's'}`;
  }

  /** Present days in a row needed to reach the target; 0 when already there. */
  get neededToReach(): number {
    const { present, total } = this.overall;
    if (!total || (present / total) * 100 >= TARGET) return 0;
    return Math.ceil((TARGET / 100 * total - present) / (1 - TARGET / 100));
  }

  get advice(): string {
    const { present, total } = this.overall;
    if (!total) return 'Attendance will show here once your class starts taking it.';
    const need = this.neededToReach;
    if (need) return `Attend the next ${this.plural(need)} in a row to reach ${TARGET}%.`;
    const spare = Math.floor(present / (TARGET / 100) - total);
    return spare >= 1
      ? `You can miss up to ${this.plural(spare)} and stay above ${TARGET}%.`
      : `You are right at ${TARGET}%. Try not to miss a ${this.unitWord}.`;
  }

  get ringOffset(): number {
    return this.ringLength * (1 - Math.min(100, Math.max(0, this.pct)) / 100);
  }

  /** Share of each kind of mark, for the bar under the headline. */
  get split(): { key: string; label: string; count: number; pct: number }[] {
    const o = this.overall;
    const total = o.total || 1;
    return [
      { key: 'present', label: 'Present', count: o.present || 0 },
      { key: 'late', label: 'Late', count: o.late || 0 },
      { key: 'half', label: 'Half day', count: o.halfDay || 0 },
      { key: 'absent', label: 'Absent', count: o.absent || 0 },
    ].map(s => ({ ...s, pct: (s.count / total) * 100 }));
  }

  // ── Planner ───────────────────────────────────────────────────────────

  /** Slider end: at least 60, and always far enough to reach the target. */
  get planMax(): number {
    return Math.min(250, Math.max(60, Math.ceil((this.neededToReach + 5) / 10) * 10));
  }

  get projected(): number {
    const { present, total } = this.overall;
    if (!total && !this.plan) return 0;
    return Math.round(((present + this.plan) / (total + this.plan)) * 1000) / 10;
  }

  get projectedTone(): Tone {
    return toneFor(this.projected);
  }

  // ── Subject-wise ──────────────────────────────────────────────────────

  get subjects() {
    return [...(this.summary?.attendance?.bySubject || [])].sort((a, b) => a.percentage - b.percentage);
  }

  toneOf(p: number): Tone {
    return toneFor(p);
  }

  // ── Calendar ──────────────────────────────────────────────────────────

  get monthIndex(): number {
    return this.months.findIndex(m => m.key === this.monthKey);
  }

  get month(): MonthStat | undefined {
    return this.months[this.monthIndex];
  }

  get monthTitle(): string {
    if (!this.monthKey) return '';
    const [y, m] = this.monthKey.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  }

  get monthCounts(): { present: number; absent: number; partial: number; late: number } {
    const list = this.days.filter(d => d.date.startsWith(this.monthKey));
    const n = (...s: DayStatus[]) => list.filter(d => s.includes(d.status)).length;
    return { present: n('PRESENT'), absent: n('ABSENT'), partial: n('PARTIAL'), late: n('LATE', 'HALF_DAY') };
  }

  moveMonth(step: number): void {
    const next = this.months[this.monthIndex + step];
    if (!next) return;
    this.monthKey = next.key;
    this.selected = null;
    this.buildCells();
  }

  showMonth(key: string): void {
    this.monthKey = key;
    this.selected = null;
    this.buildCells();
  }

  pick(cell: Cell): void {
    if (!cell.inMonth) return;
    this.selected = this.selected === cell.date ? null : cell.date;
  }

  get selectedDay(): Day | undefined {
    return this.selected ? this.byDate.get(this.selected) : undefined;
  }

  get selectedCell(): Cell | undefined {
    return this.cells.find(c => c.date === this.selected);
  }

  longDate(iso: string): string {
    return localDate(iso).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  shortDate(iso: string): { day: string; month: string; weekday: string } {
    const d = localDate(iso);
    return {
      day: String(d.getDate()),
      month: d.toLocaleDateString('en-IN', { month: 'short' }).toUpperCase(),
      weekday: d.toLocaleDateString('en-IN', { weekday: 'long' }),
    };
  }

  statusLabel(s: string): string {
    return ({
      PRESENT: 'Present', ABSENT: 'Absent', LATE: 'Late', HALF_DAY: 'Half day', PARTIAL: 'Missed some classes',
      HOLIDAY: 'Holiday', SUNDAY: 'Sunday', UPCOMING: 'Coming up', NONE: 'No attendance taken',
    } as Record<string, string>)[s] || s;
  }

  /** "Maths, Science" for the classes missed on a period-wise day. */
  missedSubjects(day: Day): string {
    return unique(day.periods.filter(p => p.status === 'ABSENT').map(p => p.subjectName || 'Class')).join(', ');
  }

  get missedList(): Day[] {
    return this.showAllMissed ? this.missed : this.missed.slice(0, 6);
  }

  // ── Building everything from the day list ─────────────────────────────

  private buildDays(marks: Mark[]): void {
    // Same rule as the summary: whole-day marks win; period marks only count when there are none.
    const dayMarks = marks.filter(m => m.periodNumber === 0);
    const use = dayMarks.length ? dayMarks : marks.filter(m => m.periodNumber > 0);
    this.unit = dayMarks.length || !use.length ? 'day' : 'class';

    const grouped = new Map<string, Mark[]>();
    use.forEach(m => {
      if (!grouped.has(m.date)) grouped.set(m.date, []);
      grouped.get(m.date)!.push(m);
    });

    this.days = [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, list]) => {
      if (this.unit === 'day') {
        const m = list[list.length - 1];
        const status = (['PRESENT', 'ABSENT', 'LATE', 'HALF_DAY'].includes(m.status) ? m.status : 'PRESENT') as DayStatus;
        return {
          date, status, present: status === 'PRESENT' ? 1 : 0, absent: status === 'ABSENT' ? 1 : 0,
          total: 1, remarks: m.remarks || '', periods: [],
        };
      }
      const present = list.filter(p => p.status === 'PRESENT').length;
      const absent = list.filter(p => p.status === 'ABSENT').length;
      const status: DayStatus = absent === list.length ? 'ABSENT'
        : absent ? 'PARTIAL'
        : present === list.length ? 'PRESENT' : 'LATE';
      const remarks = unique(list.map(p => p.remarks || '')).join(' · ');
      return { date, status, present, absent, total: list.length, remarks, periods: list };
    });
    this.byDate = new Map(this.days.map(d => [d.date, d]));

    // Months from the start of the year up to now (or the year's end).
    this.months = this.buildMonths(use);
    const current = this.today.slice(0, 7);
    this.monthKey = this.months.find(m => m.key === current)?.key || this.months[this.months.length - 1]?.key || '';
    this.buildCells();

    this.missed = this.days.filter(d => d.status === 'ABSENT' || d.status === 'PARTIAL').reverse();
    this.insights = this.buildInsights();
  }

  private buildMonths(marks: Mark[]): MonthStat[] {
    // Start at the first month with marks (school often opens after the year starts).
    const first = (marks[0]?.date || this.yearFrom || this.today).slice(0, 7);
    const yearEnd = (this.yearTo || this.today).slice(0, 7);
    const last = [this.today.slice(0, 7), yearEnd].sort()[0] < first ? first : [this.today.slice(0, 7), yearEnd].sort()[0];

    const out: MonthStat[] = [];
    let [y, m] = first.split('-').map(Number);
    for (let guard = 0; guard < 24; guard++) {
      const key = `${y}-${String(m).padStart(2, '0')}`;
      const inMonth = marks.filter(x => x.date.startsWith(key));
      const present = inMonth.filter(x => x.status === 'PRESENT').length;
      out.push({
        key,
        label: new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short' }),
        present,
        total: inMonth.length,
        pct: inMonth.length ? Math.round((present / inMonth.length) * 1000) / 10 : 0,
      });
      if (key >= last) break;
      m++;
      if (m > 12) { m = 1; y++; }
    }
    return out;
  }

  private buildCells(): void {
    if (!this.monthKey) { this.cells = []; return; }
    const [y, m] = this.monthKey.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const lead = (first.getDay() + 6) % 7; // Monday first
    const daysIn = new Date(y, m, 0).getDate();
    const cells: Cell[] = [];

    for (let i = 0; i < lead; i++) cells.push(blank());
    for (let d = 1; d <= daysIn; d++) {
      const date = `${this.monthKey}-${String(d).padStart(2, '0')}`;
      const day = this.byDate.get(date);
      const holiday = this.holidays.find(h => h.from <= date && date <= h.to);
      const sunday = new Date(y, m - 1, d).getDay() === 0;
      let status: CellStatus = 'NONE';
      let label = '';
      if (day) status = day.status;
      else if (holiday) { status = 'HOLIDAY'; label = holiday.title; }
      else if (sunday) status = 'SUNDAY';
      else if (date > this.today) status = 'UPCOMING';
      if (day && holiday) label = holiday.title;
      cells.push({ date, day: d, inMonth: true, today: date === this.today, status, label });
    }
    while (cells.length % 7) cells.push(blank());
    this.cells = cells;
  }

  /** Plain-language notes a student or parent can act on. */
  private buildInsights(): Insight[] {
    const out: Insight[] = [];
    const days = this.days;
    if (!days.length) return out;
    const attended = (d: Day) => d.status === 'PRESENT' || d.status === 'LATE';

    // Where things stand right now.
    const last = days[days.length - 1];
    let run = 0;
    for (let i = days.length - 1; i >= 0 && (attended(last) ? attended(days[i]) : days[i].status === 'ABSENT'); i--) run++;
    if (last.status === 'ABSENT' && run >= 2) {
      out.push({ icon: 'warning', tone: 'low', text: `Absent on the last ${run} school days in a row.` });
    } else if (attended(last) && run >= 2) {
      out.push({ icon: 'local_fire_department', tone: 'good', text: `Present ${run} school days in a row. Keep it going!` });
    }

    // Longest stretch away.
    let best = 0, bestEnd = -1, cur = 0;
    days.forEach((d, i) => {
      cur = d.status === 'ABSENT' ? cur + 1 : 0;
      if (cur > best) { best = cur; bestEnd = i; }
    });
    if (best >= 3 && !(last.status === 'ABSENT' && bestEnd === days.length - 1)) {
      const from = days[bestEnd - best + 1].date, to = days[bestEnd].date;
      out.push({ icon: 'event_busy', tone: 'watch', text: `Longest time away: ${best} school days in a row (${this.rangeLabel(from, to)}).` });
    }

    // A weekday that keeps coming up.
    const away = days.filter(d => d.status === 'ABSENT' || d.status === 'PARTIAL');
    if (away.length >= 3) {
      const counts = new Map<number, number>();
      away.forEach(d => { const w = localDate(d.date).getDay(); counts.set(w, (counts.get(w) || 0) + 1); });
      const [w, c] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
      if (c >= 2 && c / away.length >= 0.34) {
        out.push({ icon: 'calendar_today', tone: 'info', text: `Most absences are on ${WEEKDAYS[w]}s (${c} of ${away.length}).` });
      }
    }

    // This month against last month.
    const withData = this.months.filter(m => m.total >= 3);
    if (withData.length >= 2) {
      const [prev, now] = withData.slice(-2);
      const diff = Math.round((now.pct - prev.pct) * 10) / 10;
      if (Math.abs(diff) >= 5) {
        out.push(diff > 0
          ? { icon: 'trending_up', tone: 'good', text: `Better than before: ${prev.label} ${prev.pct}% → ${now.label} ${now.pct}%.` }
          : { icon: 'trending_down', tone: 'low', text: `Lower than before: ${prev.label} ${prev.pct}% → ${now.label} ${now.pct}%.` });
      }
    }

    // Late or half days.
    const lateish = (this.overall.late || 0) + (this.overall.halfDay || 0);
    if (this.unit === 'day' && lateish >= 2) {
      out.push({ icon: 'schedule', tone: 'watch', text: `Late or half day ${lateish} times this year.` });
    }

    if (!out.length) {
      out.push(this.tone === 'good'
        ? { icon: 'verified', tone: 'good', text: 'Attendance is steady. Nothing to worry about.' }
        : { icon: 'tips_and_updates', tone: 'info', text: 'Every day counts. Coming in daily is the quickest way up.' });
    }
    return out.slice(0, 4);
  }

  private rangeLabel(from: string, to: string): string {
    const a = localDate(from), b = localDate(to);
    const day = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    return a.getMonth() === b.getMonth() ? `${a.getDate()}–${day(b)}` : `${day(a)} – ${day(b)}`;
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────

function toneFor(p: number): Tone {
  if (p >= TARGET) return 'good';
  if (p >= 60) return 'watch';
  return 'low';
}

function blank(): Cell {
  return { date: '', day: 0, inMonth: false, today: false, status: 'NONE', label: '' };
}

function unique(list: string[]): string[] {
  return [...new Set(list.filter(Boolean))];
}

function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "2026-12-08" as a local date (not UTC), so the weekday is right. */
function localDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function readHolidays(data: any): Holiday[] {
  const list = Array.isArray(data) ? data : Array.isArray(data?.content) ? data.content : [];
  return list
    .map((h: any) => {
      const from = String(h.startDate || h.date || '').slice(0, 10);
      return { from, to: String(h.endDate || from).slice(0, 10), title: h.title || h.name || 'Holiday' };
    })
    .filter((h: Holiday) => !!h.from);
}
