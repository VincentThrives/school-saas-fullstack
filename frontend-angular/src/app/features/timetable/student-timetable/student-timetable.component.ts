import { AfterViewChecked, Component, ElementRef, EventEmitter, Input, OnChanges, OnDestroy, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { SubjectService } from '../../../core/services/subject.service';
import { Timetable, TimetablePeriod } from '../../../core/models';

/** One row of a day: a class, a run of free periods, or the lunch break. */
export interface Slot {
  kind: 'class' | 'free' | 'lunch';
  /** First and last period number. Free periods next to each other share one row. */
  from: number;
  to: number;
  start: string;
  end: string;
  startMin: number;
  endMin: number;
  title: string;
  teacher: string;
  room: string;
}

interface DayPlan {
  key: string;
  label: string;
  short: string;
  slots: Slot[];
  classes: number;
  /** When the school day starts and ends, e.g. "8:00 AM – 2:30 PM". */
  span: string;
}

interface WeekCell {
  dayKey: string;
  /** This day has no period with this number (a shorter Saturday, say). */
  none: boolean;
  free: boolean;
  title: string;
  teacher: string;
  /** Shown only when this day runs on different times from the row. */
  time: string;
  /** Lunch just before this period, when days take lunch at different times. */
  lunch: string;
  startMin: number;
  endMin: number;
}

interface WeekRow {
  kind: 'period' | 'lunch';
  n: number;
  time: string;
  label: string;
  cells: WeekCell[];
}

interface Lunch { after: number; start: string; end: string; }

const DAYS = [
  { key: 'MONDAY', label: 'Monday', short: 'Mon' },
  { key: 'TUESDAY', label: 'Tuesday', short: 'Tue' },
  { key: 'WEDNESDAY', label: 'Wednesday', short: 'Wed' },
  { key: 'THURSDAY', label: 'Thursday', short: 'Thu' },
  { key: 'FRIDAY', label: 'Friday', short: 'Fri' },
  { key: 'SATURDAY', label: 'Saturday', short: 'Sat' },
];
const WEEK = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];

/**
 * The student's own class timetable: one day at a time with today picked,
 * or the whole week as a compact grid. Admins and teachers keep the
 * original timetable view; this only renders for students.
 */
@Component({
  selector: 'app-student-timetable',
  standalone: true,
  imports: [CommonModule, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './student-timetable.component.html',
  styleUrl: './student-timetable.component.scss',
})
export class StudentTimetableComponent implements OnInit, OnChanges, OnDestroy, AfterViewChecked {
  @Input() timetable: Timetable | null = null;
  @Input() loading = false;
  /** Goes up when subject or teacher names arrive later, so the rows are rebuilt. */
  @Input() version = 0;
  @Input() className = '';
  @Input() sectionName = '';
  @Input() yearLabel = '';
  @Output() print = new EventEmitter<void>();
  @Output() download = new EventEmitter<void>();

  days: DayPlan[] = [];
  weekRows: WeekRow[] = [];
  selected = '';
  view: 'day' | 'week' = 'day';

  todayKey = WEEK[new Date().getDay()];
  now = minutesNow();
  private timer?: ReturnType<typeof setInterval>;
  /** Bring the picked day's tab into view once the tabs are drawn (phones scroll them). */
  private revealTab = true;

  constructor(private subjectService: SubjectService, private host: ElementRef<HTMLElement>) {}

  ngOnInit(): void {
    this.timer = setInterval(() => {
      this.now = minutesNow();
      this.todayKey = WEEK[new Date().getDay()];
    }, 30_000);
  }

  ngOnChanges(): void {
    this.build();
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  ngAfterViewChecked(): void {
    if (!this.revealTab) return;
    const tabs = this.host.nativeElement.querySelector<HTMLElement>('.st-tabs');
    const tab = tabs?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!tabs || !tab) return;
    this.revealTab = false;
    tabs.scrollLeft = tab.offsetLeft - tabs.offsetLeft - (tabs.clientWidth - tab.offsetWidth) / 2;
  }

  showView(view: 'day' | 'week'): void {
    this.view = view;
    if (view === 'day') this.revealTab = true;
  }

  get subtitle(): string {
    const parts = [this.className, this.sectionName ? `Section ${this.sectionName}` : '', this.yearLabel];
    return parts.filter(Boolean).join(' · ');
  }

  get hasToday(): boolean {
    return this.days.some(d => d.key === this.todayKey);
  }

  get plan(): DayPlan | undefined {
    return this.days.find(d => d.key === this.selected);
  }

  /** Past, now or later — only for today, so other days stay plain. */
  state(day: DayPlan, s: Slot): '' | 'past' | 'now' | 'later' {
    if (day.key !== this.todayKey || !s.endMin) return '';
    if (s.endMin <= this.now) return 'past';
    if (s.startMin <= this.now) return 'now';
    return 'later';
  }

  progress(s: Slot): number {
    const len = s.endMin - s.startMin;
    return len > 0 ? Math.min(100, Math.max(0, ((this.now - s.startMin) / len) * 100)) : 0;
  }

  isNow(c: WeekCell): boolean {
    return c.dayKey === this.todayKey && !c.none && !c.free && c.startMin <= this.now && this.now < c.endMin;
  }

  periodLabel(s: Slot): string {
    return s.from === s.to ? `Period ${s.from}` : `Periods ${s.from}–${s.to}`;
  }

  // ── Building the day lists and the week grid ──────────────────────────

  private build(): void {
    const schedule = this.timetable?.schedule || [];
    const byDay = new Map<string, TimetablePeriod[]>();
    for (const d of schedule) {
      const key = (d?.dayOfWeek || '').toUpperCase();
      if (d?.periods?.length) byDay.set(key, d.periods.filter(Boolean));
    }

    this.days = DAYS.filter(d => byDay.has(d.key)).map(d => this.buildDay(d, byDay.get(d.key)!));
    this.weekRows = this.buildWeek(byDay);

    if (!this.days.some(d => d.key === this.selected)) {
      // Today if it has classes, else the next school day (Sunday shows Monday).
      const from = WEEK.indexOf(this.todayKey);
      const order = [...WEEK.slice(from), ...WEEK.slice(0, from)];
      this.selected = order.find(k => this.days.some(d => d.key === k)) || this.days[0]?.key || '';
    }
  }

  private buildDay(day: { key: string; label: string; short: string }, periods: TimetablePeriod[]): DayPlan {
    const groups = groupByNumber(periods);
    const lunch = this.lunchFor(day.key);
    const slots: Slot[] = [];
    let lunchDone = !lunch;

    for (const [n, group] of groups) {
      const slot = this.toSlot(n, group);
      if (!lunchDone && n > lunch!.after && slots.length) {
        slots.push(this.lunchSlot(lunch!, groups, n));
        lunchDone = true;
      }
      const last = slots[slots.length - 1];
      if (slot.kind === 'free' && last?.kind === 'free' && last.to === n - 1) {
        last.to = n;
        last.end = slot.end;
        last.endMin = slot.endMin;
      } else {
        slots.push(slot);
      }
    }

    const first = slots[0], end = slots[slots.length - 1];
    return {
      ...day,
      slots,
      classes: slots.filter(s => s.kind === 'class').length,
      span: first && end && first.start && end.end ? `${first.start} – ${end.end}` : '',
    };
  }

  private toSlot(n: number, group: TimetablePeriod[]): Slot {
    const first = group[0];
    const parts = group.map(p => this.describe(p)).filter(p => !p.free);
    const base = {
      from: n,
      to: n,
      start: this.fmt(first.startTime),
      end: this.fmt(first.endTime),
      startMin: toMinutes(first.startTime),
      endMin: toMinutes(first.endTime),
    };
    if (!parts.length) return { ...base, kind: 'free', title: 'Free period', teacher: '', room: '' };
    // Parallel electives share one slot: "Sanskrit / Hindi".
    return {
      ...base,
      kind: 'class',
      title: unique(parts.map(p => p.name)).join(' / '),
      teacher: unique(parts.map(p => p.teacher)).join(' / '),
      room: unique(parts.map(p => p.room)).join(', '),
    };
  }

  private lunchSlot(lunch: Lunch, groups: Map<number, TimetablePeriod[]>, nextN: number): Slot {
    // Use the school's lunch times; else the gap between the two periods.
    let start = lunch.start, end = lunch.end;
    if (!start || !end) {
      const before = [...groups.entries()].filter(([k]) => k <= lunch.after).pop()?.[1][0];
      const after = groups.get(nextN)?.[0];
      if (before && after && toMinutes(after.startTime) > toMinutes(before.endTime)) {
        start = before.endTime;
        end = after.startTime;
      }
    }
    return {
      kind: 'lunch', from: 0, to: 0,
      start: this.fmt(start), end: this.fmt(end),
      startMin: toMinutes(start), endMin: toMinutes(end),
      title: 'Lunch break', teacher: '', room: '',
    };
  }

  private buildWeek(byDay: Map<string, TimetablePeriod[]>): WeekRow[] {
    const days = DAYS.filter(d => byDay.has(d.key));
    const grouped = new Map(days.map(d => [d.key, groupByNumber(byDay.get(d.key)!)]));
    const numbers = unique(days.flatMap(d => [...grouped.get(d.key)!.keys()].map(String))).map(Number).sort((a, b) => a - b);

    // One lunch row across the grid when every day breaks at the same point and time.
    const lunches = days.map(d => ({ key: d.key, lunch: this.lunchFor(d.key) }));
    const set = lunches.filter(l => l.lunch).map(l => l.lunch!);
    const shared = set.length && set.every(l => l.after === set[0].after && l.start === set[0].start && l.end === set[0].end) ? set[0] : null;

    const rows: WeekRow[] = [];
    let lunchDone = !shared;
    for (const n of numbers) {
      if (!lunchDone && n > shared!.after && rows.length) {
        const time = shared!.start && shared!.end ? ` · ${this.range(shared!.start, shared!.end)}` : '';
        rows.push({ kind: 'lunch', n: 0, time: '', label: `Lunch break${time}`, cells: [] });
        lunchDone = true;
      }

      const cells: WeekCell[] = days.map(d => {
        const group = grouped.get(d.key)!.get(n);
        const own = lunches.find(l => l.key === d.key)!.lunch;
        const lunch = !shared && own && n === own.after + 1 && own.start && own.end ? this.range(own.start, own.end) : '';
        if (!group) return { dayKey: d.key, none: true, free: true, title: '', teacher: '', time: '', lunch, startMin: 0, endMin: 0 };
        const slot = this.toSlot(n, group);
        return {
          dayKey: d.key,
          none: false,
          free: slot.kind === 'free',
          title: slot.kind === 'free' ? '' : slot.title,
          teacher: slot.teacher,
          time: this.range(group[0].startTime, group[0].endTime),
          lunch,
          startMin: slot.startMin,
          endMin: slot.endMin,
        };
      });

      // The row shows the time most days use; a day on other times shows its own.
      const time = mostCommon(cells.filter(c => !c.none).map(c => c.time));
      cells.forEach(c => { if (c.time === time) c.time = ''; });
      rows.push({ kind: 'period', n, time, label: '', cells });
    }
    return rows;
  }

  private describe(p: TimetablePeriod): { name: string; teacher: string; room: string; free: boolean } {
    const subject = (p.subjectId ? (p.subjectName || this.subjectService.getSubjectName(p.subjectId) || '') : '').trim();
    const hasSubject = !!subject && subject !== '-';
    const name = hasSubject ? subject : (p.activityLabel || '').trim();
    if (!name || name === '-') return { name: '', teacher: '', room: '', free: true };
    const part = hasSubject ? (p.componentLabel || p.subPartLabel || '') : '';
    const teacher = (p.teacherName || '').trim();
    return {
      name: part ? `${name} (${part})` : name,
      teacher: teacher && teacher !== '-' ? teacher : '',
      room: p.roomNumber || '',
      free: false,
    };
  }

  /** The lunch break for a day, honouring that day's own settings. Null when the day has none. */
  private lunchFor(dayKey: string): Lunch | null {
    const cfg = this.timetable?.scheduleConfig;
    if (!cfg) return { after: 4, start: '', end: '' };
    const own = cfg.perDayOverrides?.[dayKey];
    const after = own?.periodsBeforeLunch ?? cfg.periodsBeforeLunch ?? 4;
    if (after === 0) return null;
    return {
      after,
      start: hhmm(own?.lunchStart) || hhmm(cfg.lunchStart),
      end: hhmm(own?.lunchEnd) || hhmm(cfg.lunchEnd),
    };
  }

  // ── Times ─────────────────────────────────────────────────────────────

  private get h24(): boolean {
    return this.timetable?.scheduleConfig?.displayTimeFormat === 'h24';
  }

  /** "13:00" → "1:00 PM", unless the school shows 24-hour times. */
  private fmt(value: string | undefined | null): string {
    const v = hhmm(value);
    if (!v || this.h24) return v;
    const [h, m] = v.split(':').map(Number);
    if (isNaN(h) || isNaN(m)) return v;
    return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
  }

  /** "8:00 – 8:45 AM", keeping AM/PM once when both ends share it. */
  private range(a: string | undefined, b: string | undefined): string {
    const x = this.fmt(a), y = this.fmt(b);
    if (!x || !y) return x || y;
    if (!this.h24 && x.slice(-2) === y.slice(-2)) return `${x.slice(0, -3)} – ${y}`;
    return `${x} – ${y}`;
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────

function groupByNumber(periods: TimetablePeriod[]): Map<number, TimetablePeriod[]> {
  const map = new Map<number, TimetablePeriod[]>();
  [...periods].sort((a, b) => a.periodNumber - b.periodNumber).forEach(p => {
    if (!p?.periodNumber) return;
    if (!map.has(p.periodNumber)) map.set(p.periodNumber, []);
    map.get(p.periodNumber)!.push(p);
  });
  return map;
}

function unique(list: string[]): string[] {
  return [...new Set(list.filter(Boolean))];
}

function mostCommon(list: string[]): string {
  const counts = new Map<string, number>();
  list.filter(Boolean).forEach(v => counts.set(v, (counts.get(v) || 0) + 1));
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

/** "11:00:00" → "11:00". */
function hhmm(t: string | undefined | null): string {
  if (!t) return '';
  return t.length >= 5 && t[2] === ':' ? t.slice(0, 5) : t;
}

function minutesNow(): number {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

/** "08:45", "8:45 AM" or "1:30 PM" → minutes since midnight. */
function toMinutes(t: string | undefined | null): number {
  const m = (t || '').trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (!m) return 0;
  let h = Number(m[1]);
  const ap = (m[3] || '').toUpperCase();
  if (ap === 'PM' && h < 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  return h * 60 + Number(m[2]);
}
