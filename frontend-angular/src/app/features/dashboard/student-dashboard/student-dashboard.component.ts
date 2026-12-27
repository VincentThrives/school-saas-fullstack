import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { SubjectService } from '../../../core/services/subject.service';

/** One period of today's timetable. Times are kept as written and also as minutes since midnight. */
interface Period {
  n: number;
  start: string;
  end: string;
  startMin: number;
  endMin: number;
  subject: string;
  teacher: string;
  room: string;
  /** No subject or activity in this slot. */
  free: boolean;
}

interface MarkRow {
  exam: string;
  subject: string;
  marks: number;
  max: number;
  pct: number;
  grade: string;
  date: string;
}

interface UpcomingRow {
  title: string;
  date: string;
  kind: 'event' | 'holiday';
  day: string;
  month: string;
  when: string;
}

interface SubjectAttendance { name: string; pct: number; present: number; total: number }

interface QuickLink { icon: string; label: string; path: string; badge?: number; feature?: string }

type Tone = 'good' | 'watch' | 'low' | 'none';

/** Attendance needed to sit exams in most schools. */
const TARGET = 75;

/**
 * The student's home screen. It answers "what do I need to know right now?"
 * first: a short brief for today, the class happening now or next, and how
 * attendance stands against 75%. Timetable, homework, marks and upcoming days
 * follow, each linking to its full page.
 */
@Component({
  selector: 'app-student-dashboard',
  standalone: true,
  imports: [CommonModule, RouterLink, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './student-dashboard.component.html',
  styleUrl: './student-dashboard.component.scss',
})
export class StudentDashboardComponent implements OnInit, OnDestroy {
  isLoading = true;

  firstName = '';
  classLine = '';

  attendance = { pct: 0, present: 0, absent: 0, late: 0, total: 0 };
  homework = { total: 0, done: 0 };
  unread = 0;

  periods: Period[] = [];
  marks: MarkRow[] = [];
  upcoming: UpcomingRow[] = [];
  subjects: SubjectAttendance[] = [];
  /** Only schools that take attendance per subject get the subject card. */
  subjectWise = false;

  /** Minutes since midnight, refreshed every half minute so "now" and "next" stay right. */
  now = minutesNow();
  private timer?: ReturnType<typeof setInterval>;

  /** Ring around the attendance figure: r = 52 in a 120 box. */
  readonly ringLength = 2 * Math.PI * 52;

  constructor(private api: ApiService, private auth: AuthService, private subjectService: SubjectService) {}

  ngOnInit(): void {
    this.timer = setInterval(() => (this.now = minutesNow()), 30_000);
    this.load();
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  // ── Header ────────────────────────────────────────────────────────────

  get greeting(): string {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  }

  get dateLine(): string {
    return new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  // ── Today's classes ───────────────────────────────────────────────────

  get classes(): Period[] { return this.periods.filter(p => !p.free); }

  get current(): Period | undefined {
    return this.classes.find(p => p.startMin <= this.now && this.now < p.endMin);
  }

  get next(): Period | undefined {
    return this.classes.find(p => p.startMin > this.now);
  }

  /** Where the school day is for this student. */
  get dayState(): 'none' | 'before' | 'during' | 'between' | 'after' {
    const list = this.classes;
    if (!list.length) return 'none';
    if (this.current) return 'during';
    if (this.now < list[0].startMin) return 'before';
    return this.next ? 'between' : 'after';
  }

  /** How far through the current class we are, 0–100. */
  get currentProgress(): number {
    const p = this.current;
    if (!p || p.endMin <= p.startMin) return 0;
    return Math.round(((this.now - p.startMin) / (p.endMin - p.startMin)) * 100);
  }

  periodState(p: Period): 'past' | 'now' | 'later' {
    if (this.now >= p.endMin) return 'past';
    return this.now >= p.startMin ? 'now' : 'later';
  }

  /** "in 25 min", "in 2 h 10 min". */
  inTime(minutes: number): string {
    if (minutes < 60) return `in ${minutes} min`;
    const h = Math.floor(minutes / 60), m = minutes % 60;
    return m ? `in ${h} h ${m} min` : `in ${h} h`;
  }

  // ── Attendance ────────────────────────────────────────────────────────

  get attendanceTone(): Tone {
    if (!this.attendance.total) return 'none';
    const pct = this.attendance.pct;
    return pct >= TARGET ? 'good' : pct >= 60 ? 'watch' : 'low';
  }

  get attendanceLabel(): string {
    return { good: 'On track', watch: 'Needs care', low: 'Below 75%', none: 'Not started' }[this.attendanceTone];
  }

  /** What the student can do about it, in days. */
  get attendanceAdvice(): string {
    const { present, total } = this.attendance;
    if (!total) return 'Attendance will show here once your class starts taking it.';
    if ((present / total) * 100 < TARGET) {
      const need = Math.ceil((TARGET / 100 * total - present) / (1 - TARGET / 100));
      return `Attend the next ${need} ${need === 1 ? 'day' : 'days'} in a row to reach ${TARGET}%.`;
    }
    const spare = Math.floor(present / (TARGET / 100) - total);
    return spare >= 1
      ? `You can miss up to ${spare} ${spare === 1 ? 'day' : 'days'} and stay above ${TARGET}%.`
      : `You are right at ${TARGET}%. Try not to miss a day.`;
  }

  get ringOffset(): number {
    return this.ringLength * (1 - Math.min(100, Math.max(0, this.attendance.pct)) / 100);
  }

  // ── Homework ──────────────────────────────────────────────────────────

  get homeworkPending(): number { return Math.max(0, this.homework.total - this.homework.done); }

  get homeworkDonePct(): number {
    return this.homework.total ? Math.round((this.homework.done / this.homework.total) * 100) : 0;
  }

  // ── Marks ─────────────────────────────────────────────────────────────

  get marksAverage(): number | null {
    if (!this.marks.length) return null;
    return Math.round(this.marks.reduce((sum, m) => sum + m.pct, 0) / this.marks.length);
  }

  markTone(pct: number): Tone {
    return pct >= 75 ? 'good' : pct >= 40 ? 'watch' : 'low';
  }

  pctTone(pct: number): Tone {
    return pct >= TARGET ? 'good' : pct >= 60 ? 'watch' : 'low';
  }

  // ── Today's brief ─────────────────────────────────────────────────────

  /** Two or three plain sentences about today, built from the data on this page. */
  get brief(): { icon: string; text: string }[] {
    const lines: { icon: string; text: string }[] = [];
    const list = this.classes, n = list.length;

    switch (this.dayState) {
      case 'none':
        lines.push({ icon: 'wb_sunny', text: 'No classes today.' });
        break;
      case 'before':
        lines.push({ icon: 'schedule', text: `${n} ${n === 1 ? 'class' : 'classes'} today, starting with ${list[0].subject} at ${list[0].start}.` });
        break;
      case 'during': {
        const left = list.filter(p => p.startMin > this.now).length;
        lines.push({ icon: 'schedule', text: `You're in ${this.current!.subject} now. ${left ? `${left} more ${left === 1 ? 'class' : 'classes'} after this.` : 'This is the last class today.'}` });
        break;
      }
      case 'between':
        lines.push({ icon: 'schedule', text: `Next up: ${this.next!.subject} at ${this.next!.start}.` });
        break;
      case 'after':
        lines.push({ icon: 'task_alt', text: n === 1 ? 'Today\'s class is over.' : `All ${n} classes are over for today.` });
        break;
    }

    if (!this.homework.total) lines.push({ icon: 'menu_book', text: 'No homework given for today.' });
    else if (this.homeworkPending) lines.push({ icon: 'menu_book', text: `${this.homeworkPending} homework ${this.homeworkPending === 1 ? 'task' : 'tasks'} still to finish.` });
    else lines.push({ icon: 'menu_book', text: 'All of today\'s homework is done. Nice work!' });

    // Attendance has its own card beside this, so the brief ends with what's coming.
    const u = this.upcoming[0];
    if (u) {
      const when = /^(Today|Tomorrow|In )/.test(u.when) ? u.when.toLowerCase() : `on ${u.when}`;
      lines.push({ icon: u.kind === 'holiday' ? 'beach_access' : 'event', text: `${u.title} ${when}.` });
    }
    return lines;
  }

  // ── Shortcuts ─────────────────────────────────────────────────────────

  get quickLinks(): QuickLink[] {
    const links: QuickLink[] = [
      { icon: 'calendar_month', label: 'Timetable', path: '/timetable', feature: 'timetable' },
      { icon: 'event_available', label: 'Attendance', path: '/my-attendance', feature: 'attendance' },
      { icon: 'insights', label: 'Marks', path: '/my-marks', feature: 'exams' },
      { icon: 'description', label: 'Report card', path: '/my-report-card', feature: 'report_cards' },
      { icon: 'menu_book', label: 'Homework', path: '/homework', badge: this.homeworkPending, feature: 'notifications' },
      { icon: 'celebration', label: 'Events', path: '/events', feature: 'events' },
      { icon: 'notifications', label: 'Alerts', path: '/notifications', badge: this.unread, feature: 'notifications' },
    ];
    return links.filter(l => !l.feature || this.auth.isFeatureEnabled(l.feature));
  }

  // ── Loading ───────────────────────────────────────────────────────────

  private load(): void {
    const today = isoToday();
    forkJoin({
      me: this.api.getMyStudentProfile().pipe(catchError(() => of({ data: null } as any))),
      summary: this.api.getMyProfileSummary().pipe(catchError(() => of({ data: null } as any))),
      unread: this.api.getUnreadNotificationCount().pipe(catchError(() => of({ data: 0 } as any))),
      events: this.api.getEvents().pipe(catchError(() => of({ data: [] } as any))),
      holidays: this.api.getHolidays().pipe(catchError(() => of({ data: [] } as any))),
      homework: this.api.getHomeworkNotifications(today, 0, 1)
        .pipe(catchError(() => of({ data: { content: [], totalElements: 0 } } as any))),
      mode: this.api.getAttendanceMode().pipe(catchError(() => of({ data: { mode: 'DAY_WISE' } } as any))),
    }).subscribe(({ me, summary, unread, events, holidays, homework, mode }) => {
      this.subjectWise = mode?.data?.mode === 'SUBJECT_WISE';
      const profile = me?.data as any;
      const data = summary?.data as any;
      const info = data?.student || {};

      this.firstName = (profile?.firstName || '').trim() || (info.name || '').split(' ')[0] || '';
      this.classLine = [
        [info.className || profile?.className, info.sectionName || profile?.sectionName].filter(Boolean).join(' · '),
        info.rollNumber || profile?.rollNumber ? `Roll ${info.rollNumber || profile?.rollNumber}` : '',
      ].filter(Boolean).join('  ·  ');

      const overall = data?.attendance?.overall || {};
      this.attendance = {
        pct: overall.percentage ?? 0,
        present: overall.present ?? 0,
        absent: overall.absent ?? 0,
        late: overall.late ?? 0,
        total: overall.total ?? 0,
      };
      this.unread = Number(unread?.data) || 0;

      this.subjects = (data?.attendance?.bySubject || [])
        .map((s: any) => ({ name: s.subjectName || '-', pct: s.percentage ?? 0, present: s.present ?? 0, total: s.total ?? 0 }))
        .sort((a: SubjectAttendance, b: SubjectAttendance) => a.pct - b.pct);

      this.marks = ((data?.exams || []) as any[])
        .filter(e => e.marksObtained != null && e.maxMarks > 0)
        .sort((a, b) => (b.examDate || '').localeCompare(a.examDate || ''))
        .slice(0, 5)
        .map(e => {
          const subject = e.subjectName || this.subjectService.getSubjectName(e.subjectId) || '';
          return {
          exam: examWithoutSubject(e.examName || 'Exam', subject),
          subject,
          marks: e.marksObtained,
          max: e.maxMarks,
          pct: Math.round((e.marksObtained / e.maxMarks) * 100),
          grade: e.grade || '',
          date: e.examDate || '',
          };
        });

      this.upcoming = upcomingDays(asList(events?.data), asList(holidays?.data), today);

      this.homework.total = (homework?.data as any)?.totalElements ?? 0;
      if (this.homework.total) this.loadHomeworkDone(today);

      const classId = profile?.classId || info.classId;
      const sectionId = profile?.sectionId || info.sectionId;
      const yearId = profile?.academicYearId || info.academicYearId;
      if (!classId || !sectionId || !yearId) {
        this.isLoading = false;
        return;
      }
      this.api.getTimetable(classId, sectionId, yearId).subscribe({
        next: res => {
          this.periods = this.todaysPeriods((res?.data as any)?.schedule || []);
          this.isLoading = false;
        },
        error: () => { this.isLoading = false; },
      });
    });
  }

  /** Counts today's homework the student has marked done. */
  private loadHomeworkDone(today: string): void {
    this.api.getHomeworkNotifications(today, 0, 50, false).subscribe({
      next: res => {
        const ids = (((res?.data as any)?.content || []) as any[]).map(r => r.notificationId).filter(Boolean);
        if (!ids.length) return;
        this.api.getMyHomeworkStatusBatch(ids).subscribe({
          next: status => { this.homework.done = Object.values((status?.data as any) || {}).filter(Boolean).length; },
          error: () => {},
        });
      },
      error: () => {},
    });
  }

  private todaysPeriods(schedule: any[]): Period[] {
    const day = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'][new Date().getDay()];
    const today = schedule.find(d => (d?.dayOfWeek || '').toUpperCase() === day);
    return ((today?.periods || []) as any[])
      .map(p => {
        const subject = (p.subjectName || this.subjectService.getSubjectName(p.subjectId) || p.activityLabel || '').trim();
        const label = p.componentLabel || p.subPartLabel;
        return {
          n: p.periodNumber,
          start: p.startTime || '',
          end: p.endTime || '',
          startMin: toMinutes(p.startTime),
          endMin: toMinutes(p.endTime),
          subject: subject && subject !== '-' ? (label ? `${subject} (${label})` : subject) : 'Free period',
          teacher: p.teacherName && p.teacherName !== '-' ? p.teacherName : '',
          room: p.roomNumber || p.room || '',
          free: !subject || subject === '-',
        };
      })
      .sort((a, b) => a.n - b.n);
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────

/** "FA1 · Science" under "Science" says it twice, so keep just "FA1". */
function examWithoutSubject(exam: string, subject: string): string {
  if (!subject) return exam;
  const esc = subject.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const short = exam.replace(new RegExp(`\\s*[·•|:,–—-]?\\s*(?<![\\p{L}\\p{N}])${esc}(?![\\p{L}\\p{N}])\\s*[·•|:,–—-]?\\s*`, 'iu'), ' ').trim();
  return short || exam;
}

/** A plain list, or the rows of a paged answer. */
function asList(data: any): any[] {
  return Array.isArray(data) ? data : Array.isArray(data?.content) ? data.content : [];
}

function minutesNow(): number {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

/** "08:30", "8:30 AM", "13:05" → minutes since midnight. */
function toMinutes(value: string | null | undefined): number {
  const m = (value || '').trim().match(/^(\d{1,2}):(\d{2})\s*(am|pm)?/i);
  if (!m) return -1;
  let h = +m[1];
  const ap = (m[3] || '').toLowerCase();
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  return h * 60 + +m[2];
}

function isoToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "2026-12-30" as a local calendar date, so no time zone can move it a day. */
function localDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function whenLabel(iso: string): string {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((localDate(iso).getTime() - today.getTime()) / 86_400_000);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff <= 7) return `In ${diff} days`;
  return localDate(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

/**
 * Coming events and holidays, soonest first, up to five. The same day can come
 * back from both lists; it is shown once, as a holiday.
 */
function upcomingDays(events: any[], holidays: any[], today: string): UpcomingRow[] {
  const seen = new Set<string>();
  const rows: UpcomingRow[] = [];
  const add = (item: any, kind: 'event' | 'holiday') => {
    const date = (item.startDate || item.date || item.eventDate || '').slice(0, 10);
    if (!date || (item.endDate || date).slice(0, 10) < today) return;
    if (kind === 'event' && (item.type === 'HOLIDAY' || item.kind === 'HOLIDAY' || item.isHoliday)) return;
    const title = item.title || item.name || (kind === 'holiday' ? 'Holiday' : 'Event');
    const id = item.id || item.holidayId || item.eventId;
    const key = `${date}::${title.toLowerCase()}`;
    if ((id && seen.has(id)) || seen.has(key)) return;
    if (id) seen.add(id);
    seen.add(key);
    const d = localDate(date < today ? today : date);
    rows.push({
      title, date, kind,
      day: String(d.getDate()),
      month: d.toLocaleDateString('en-IN', { month: 'short' }).toUpperCase(),
      when: whenLabel(date < today ? today : date),
    });
  };
  holidays.forEach(h => add(h, 'holiday'));
  events.forEach(e => add(e, 'event'));
  return rows.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5);
}
