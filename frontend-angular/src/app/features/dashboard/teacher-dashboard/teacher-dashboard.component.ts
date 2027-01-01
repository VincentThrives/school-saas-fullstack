import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router } from '@angular/router';
import { Subscription, forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { SubjectService } from '../../../core/services/subject.service';
import { EmployeeAttendance, PublicAttendanceSettings } from '../../../core/models';
import { MyDetailsDialogComponent } from './my-details-dialog/my-details-dialog.component';
import { GiveHomeworkDialogComponent } from '../../homework/give-homework-dialog/give-homework-dialog.component';

interface ScheduleRow {
  periodNumber: number;
  startTime: string;
  endTime: string;
  /** Minutes since midnight; -1 when the time can't be read. */
  startMin: number;
  endMin: number;
  subjectId?: string;
  /** Name sent with the period, or the activity label (Library, PE…). */
  subjectName: string;
  classId: string;
  className: string;
  sectionId: string;
  sectionName: string;
  room: string;
  marked: boolean;
}

/** One box on the day line: a period, or a free gap between two periods. */
type DaySlot =
  | { kind: 'period'; row: ScheduleRow }
  | { kind: 'free'; minutes: number; from: number; to: number };

interface DayTab {
  key: string;      // MONDAY…
  short: string;    // Mon
  count: number;
  isToday: boolean;
}

interface PendingItem {
  classId: string;
  sectionId: string;
  className: string;
  sectionName: string;
  period: string;
  /** Subject-wise mode: the period and its time. */
  periodNumber?: number;
  time?: string;
  subject?: string;
  /** Subject-wise: start time in minutes, to tell "due" from "later today". */
  startMin?: number;
}

/** A class-teacher section with no attendance to take today, and why. */
interface OffItem {
  label: string;
  reason: string;
}

interface UpcomingExam {
  name: string;
  class: string;
  date: string;
  subject: string;
}

interface UpcomingEventRow {
  id: string;
  title: string;
  date: string;       // ISO yyyy-MM-dd
  kind: 'event' | 'holiday';
  description?: string;
}

/** One line in "Coming up": an exam, event or holiday. */
interface AgendaItem {
  kind: 'exam' | 'event' | 'holiday';
  title: string;
  date: string;
  meta: string;
}

/** One class the teacher teaches (all their sections of it), with its own colour. */
interface ClassChip {
  classId: string;
  name: string;
  /** "A, B" */
  sections: string;
  sectionNames: string[];
  sectionKeys: string[];
  classTeacher: boolean;
  /** Sections where this teacher is the class teacher, "A". */
  classTeacherOf: string;
  ctNames: string[];
  hue: string;
  /** subjectId → name sent with it (used until subject names load). */
  subjectIds: Map<string, string>;
  subjectLabels: string[];
  subjects: string;
  students: number | null;
}

/** Fixed class colours (not the theme colour), in order. */
const CLASS_HUES = ['indigo', 'teal', 'orange', 'pink', 'sky', 'violet'];

/** The status line at the top of the page. */
interface TodayLine {
  icon: string;
  tone: 'live' | 'calm' | 'rest' | 'done';
  hue: string;
  main: string;
  sub: string;
  progress: number | null;
}

const DAY_KEYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const WEEK_ORDER = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

@Component({
  selector: 'app-teacher-dashboard',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    MatIconModule,
    MatButtonModule,
    MatProgressSpinnerModule,
    MatDialogModule,
    MatSnackBarModule,
    MatTooltipModule,
  ],
  templateUrl: './teacher-dashboard.component.html',
  styleUrl: './teacher-dashboard.component.scss',
})
export class TeacherDashboardComponent implements OnInit, OnDestroy {
  isLoading = true;

  stats = {
    assignedClasses: 0,
    assignedStudents: 0,
    pendingAttendance: false,
    todaysPeriods: 0,
  };

  /** Homework this teacher gave today; null until loaded or when it can't be read. */
  hwToday: number | null = null;

  todaySchedule: ScheduleRow[] = [];
  classesNeedingAttendance: PendingItem[] = [];
  /** Class-teacher roll-calls already taken today. */
  rollCallsDone: PendingItem[] = [];
  /** Subject-wise mode: today's periods already marked. */
  periodsMarked = 0;
  /** Class-teacher sections with nothing to mark today (holiday, no classes). */
  offRollCalls: OffItem[] = [];
  /** Name of today's holiday, when today is one. */
  todayHoliday = '';
  /** Attendance results are still loading (to-do list waits for them). */
  attendanceLoading = true;

  upcomingExams: UpcomingExam[] = [];
  upcomingEventsOnly: UpcomingEventRow[] = [];
  upcomingHolidaysOnly: UpcomingEventRow[] = [];
  /** Exams, events and holidays together, soonest first. */
  agenda: AgendaItem[] = [];
  agendaOpen = false;
  readonly agendaShown = 5;

  /** Attendance mode controls where the Mark buttons go and how the
   *  pending list is worked out. Loaded before anything is computed. */
  attendanceMode: 'DAY_WISE' | 'SUBJECT_WISE' = 'DAY_WISE';

  /** The teacher's periods for every day of the week. */
  private week = new Map<string, ScheduleRow[]>();
  private slotsByDay = new Map<string, DaySlot[]>();
  dayTabs: DayTab[] = [];
  selectedDay = '';
  readonly todayKey = DAY_KEYS[new Date().getDay()];
  /** Sections where this teacher is the class teacher (classId::sectionId). */
  private classTeacherOf = new Set<string>();
  /** Sections whose day-wise attendance is taken today. */
  private rollCallTaken = new Set<string>();
  /** The teacher's classes, each with its own colour. */
  myClasses: ClassChip[] = [];
  private hueByClass = new Map<string, string>();
  private studentsBySection = new Map<string, number>();
  /** Minutes since midnight, refreshed every 30 seconds. */
  now = minutesNow();
  private timer: ReturnType<typeof setInterval> | null = null;
  private subjectNames = new Map<string, string>();
  private subs: Subscription[] = [];

  // ── Personal workday state ─────────────────────
  // Lets a teacher punch their own IN / OUT from the dashboard. Hidden
  // when the school hasn't turned on location-based attendance.
  attendanceSettings: PublicAttendanceSettings | null = null;
  todayPunch: EmployeeAttendance | null = null;
  private todayIso = isoToday();

  get workdayStripVisible(): boolean {
    return !!this.attendanceSettings?.locationBasedEnabled;
  }

  get workdayIsOnLeave(): boolean {
    return this.todayPunch?.status === 'ON_LEAVE';
  }

  /** Auto-absent row: the school stamped ABSENT before any punch arrived.
   *  Needs a Regularization request, so no punch button. */
  get workdayIsAutoAbsent(): boolean {
    return this.todayPunch?.status === 'ABSENT' && !this.todayPunch?.inTime;
  }

  get workdayStatusLine(): string {
    if (this.workdayIsOnLeave) return 'You\'re on approved leave today.';
    if (this.workdayIsAutoAbsent) {
      return 'Marked ABSENT by the school\'s auto-absent policy. Submit a '
           + 'Regularization request to correct this.';
    }
    if (!this.todayPunch) return 'Yet to start work today.';
    if (!this.todayPunch.outTime) {
      return `Work started at ${this.formatWorkdayTime(this.todayPunch.inTime)}`;
    }
    return `Done — IN ${this.formatWorkdayTime(this.todayPunch.inTime)} · OUT ${this.formatWorkdayTime(this.todayPunch.outTime)}`;
  }

  get workdayCanPunch(): boolean {
    if (this.workdayIsOnLeave) return false;
    if (this.workdayIsAutoAbsent) return false;
    if (!this.todayPunch) return true;
    if (!this.todayPunch.outTime) return true;
    return false;
  }

  get workdayButtonLabel(): string {
    if (!this.todayPunch) return 'Start Workday';
    if (!this.todayPunch.outTime) return 'End Workday';
    return 'Done for today';
  }

  get workdayButtonIcon(): string {
    if (!this.todayPunch) return 'login';
    if (!this.todayPunch.outTime) return 'logout';
    return 'verified';
  }

  /** Title of the workday line in the to-do list. */
  get workdayTitle(): string {
    if (this.workdayIsOnLeave) return 'On leave today';
    if (this.workdayIsAutoAbsent) return 'Marked absent';
    if (!this.todayPunch) return 'Start your workday';
    if (!this.todayPunch.outTime) return 'Workday started';
    return 'Workday done';
  }

  get workdayDone(): boolean {
    return !!this.todayPunch?.outTime || this.workdayIsOnLeave;
  }

  /** Short button text; the line beside it says the rest. */
  get workdayShortLabel(): string {
    if (!this.todayPunch) return 'Start';
    if (!this.todayPunch.outTime) return 'End';
    return 'Done';
  }

  /** After check-in: "Since 8:52 am · 2 h 9 min". Refreshes with the clock. */
  get workingFor(): string {
    const inTime = this.todayPunch?.inTime;
    if (!inTime || this.now < 0) return '';
    const mins = Math.max(0, Math.floor((Date.now() - new Date(inTime).getTime()) / 60000));
    const h = Math.floor(mins / 60), m = mins % 60;
    return `Since ${this.formatWorkdayTime(inTime)} · ${h ? h + ' h ' : ''}${m} min`;
  }

  /** Colour of the workday line in the to-do list. */
  get workdayHue(): string {
    if (this.workdayIsAutoAbsent) return 'rose';
    if (this.workdayIsOnLeave) return 'teal';
    if (this.workdayDone) return 'green';
    return 'sky';
  }

  get firstName(): string {
    return (this.auth.currentUser?.firstName || '').trim() || 'Teacher';
  }

  get greetingTail(): string {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  }

  /** "Sunday, 27 December" */
  get dateLine(): string {
    const d = new Date();
    return `${cap(DAY_KEYS[d.getDay()])}, ${d.getDate()} ${MONTHS_LONG[d.getMonth()]}`;
  }

  constructor(
    private api: ApiService,
    private auth: AuthService,
    private dialog: MatDialog,
    private router: Router,
    private subjectService: SubjectService,
    private snack: MatSnackBar,
  ) {}

  private loadWorkdayStrip(): void {
    this.api.hrPublicSettings().pipe(catchError(() => of(null as any))).subscribe({
      next: (res) => { this.attendanceSettings = (res?.data as any) || null; },
    });
    this.api.hrMyAttendance().pipe(catchError(() => of({ data: [] as any[] } as any))).subscribe({
      next: (res) => {
        const rows = (res?.data as any[]) || [];
        this.todayPunch = rows.find((r: any) => r.date === this.todayIso) || null;
      },
    });
  }

  /** Sends the user to the location-based punch page. */
  goToWorkdayMark(): void {
    this.router.navigate(['/hr/attendance/mark']);
  }

  private formatWorkdayTime(iso?: string): string {
    if (!iso) return '—';
    return new Date(iso).toLocaleTimeString('en-IN',
      { hour: '2-digit', minute: '2-digit', hour12: true });
  }

  // ── Homework shortcut ─────────────────────────────────────────────

  /** Homework sits under the notifications feature, same as the sidebar item. */
  get showHomework(): boolean {
    return this.can('notifications');
  }

  /** Today's homework given by this teacher: the same list the Homework page reads, one row only. */
  private loadHomeworkCount(): void {
    this.api.getHomeworkNotifications(this.todayIso, 0, 1, true).pipe(catchError(() => of(null as any))).subscribe({
      next: (res) => {
        const data = res?.data as any;
        const total = data?.totalElements;
        this.hwToday = typeof total === 'number' ? total : Array.isArray(data?.content) ? data.content.length : null;
      },
    });
  }

  /** Opens the same Give homework popup as the Homework page. */
  openGiveHomework(): void {
    GiveHomeworkDialogComponent.open(this.dialog, { isTeacher: true }).subscribe(sent => {
      if (!sent) return;
      this.snack.open(`Homework sent to ${sent.label}`, 'Close', { duration: 3500 });
      this.loadHomeworkCount();
    });
  }

  /** Opens the "My Details" launcher (My Attendance / Leave / Profile). */
  openMyDetails(): void {
    this.dialog.open(MyDetailsDialogComponent, {
      autoFocus: false,
      panelClass: 'my-details-dialog-panel',
      width: '100vw',
      maxWidth: '100vw',
    });
  }

  ngOnInit(): void {
    this.loadWorkdayStrip();
    if (this.showHomework) this.loadHomeworkCount();
    this.timer = setInterval(() => { this.now = minutesNow(); }, 30_000);

    // Subject names, for periods saved without one.
    this.subs.push(this.subjectService.getSubjects().subscribe(list => {
      for (const s of list || []) if (s?.subjectId && s.name) this.subjectNames.set(s.subjectId, s.name);
      this.fillSubjectNames();
    }));

    this.api.getAcademicYears().subscribe({
      next: (res) => {
        const years = (res.data as any[]) || [];
        const current = years.find(y => y.current) || years[0];
        if (!current) { this.isLoading = false; this.attendanceLoading = false; return; }
        this.load(current.academicYearId);
      },
      error: () => { this.isLoading = false; this.attendanceLoading = false; },
    });
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.subs.forEach(s => s.unsubscribe());
  }

  /** Mark buttons follow the school's attendance mode. */
  get markAttendanceLink(): string {
    return this.attendanceMode === 'SUBJECT_WISE' ? '/attendance/subject-wise' : '/attendance';
  }

  /** Where a pending item's Mark button goes. Day-wise opens that class
   *  straight away (the same link the attendance page uses). */
  markLinkFor(p: PendingItem): { path: string; query: Record<string, string> | null } {
    if (this.attendanceMode === 'SUBJECT_WISE') return { path: '/attendance/subject-wise', query: null };
    return { path: '/attendance/mark', query: { classId: p.classId, sectionId: p.sectionId, date: this.todayIso } };
  }

  can(feature: string): boolean {
    return this.auth.isFeatureEnabled(feature);
  }

  // ── Loading ───────────────────────────────────────────────────────

  private load(academicYearId: string): void {
    const userId = this.auth.currentUser?.userId || '';
    if (!userId) { this.isLoading = false; this.attendanceLoading = false; return; }
    const none = { data: [] as any[] } as any;

    forkJoin({
      mode: this.api.getAttendanceMode().pipe(catchError(() => of(null as any))),
      timetables: this.api.getTeacherTimetable(userId, academicYearId).pipe(catchError(() => of(none))),
      assignments: this.api.getMyTeacherAssignments(academicYearId).pipe(catchError(() => of(none))),
      exams: this.api.getExams({ academicYearId }).pipe(catchError(() => of(none))),
      classes: this.api.getClasses(academicYearId).pipe(catchError(() => of(none))),
      events: this.api.getEvents({ academicYearId }).pipe(catchError(() => of(none))),
      holidays: this.api.getHolidays({ academicYearId }).pipe(catchError(() => of(none))),
    }).subscribe(({ mode, timetables, assignments, exams, classes, events, holidays }) => {
      this.attendanceMode = (mode?.data?.mode as any) === 'SUBJECT_WISE' ? 'SUBJECT_WISE' : 'DAY_WISE';
      const tts = asList(timetables?.data);
      const tas = asList(assignments?.data);
      const examList = asList(exams?.data);
      const classList = asList(classes?.data);
      const eventList = asList(events?.data);
      const holidayList = asList(holidays?.data);

      const classNameById = new Map<string, string>();
      const sectionNameByPair = new Map<string, string>();
      const offDaysByClass = new Map<string, string[]>();
      for (const c of classList) {
        if (!c?.classId) continue;
        classNameById.set(c.classId, c.name || '');
        offDaysByClass.set(c.classId, (c.weeklyOffDays || []).map((d: string) => (d || '').toUpperCase()));
        for (const s of (c.sections || [])) {
          if (s?.sectionId) sectionNameByPair.set(`${c.classId}::${s.sectionId}`, s.name || '');
        }
      }

      // Class/subject scope = timetable + assignments
      const classIds = new Set<string>();
      const sectionPairs = new Set<string>();
      const subjectIds = new Set<string>();
      tts.forEach(t => {
        if (t.classId) classIds.add(t.classId);
        if (t.classId && t.sectionId) sectionPairs.add(`${t.classId}::${t.sectionId}`);
      });
      tas.forEach(a => {
        if (a.classId) classIds.add(a.classId);
        if (a.classId && a.sectionId) sectionPairs.add(`${a.classId}::${a.sectionId}`);
        if (a.subjectId) subjectIds.add(a.subjectId);
      });
      this.stats.assignedClasses = classIds.size;

      // The whole week. The teacher timetable answer has no class or
      // section names, so they come from the class list.
      this.week.clear();
      for (const tt of tts) {
        const pair = `${tt.classId}::${tt.sectionId}`;
        const className = tt.className || classNameById.get(tt.classId) || '';
        const sectionName = tt.sectionName || sectionNameByPair.get(pair) || '';
        for (const day of (tt?.schedule || [])) {
          const key = (day?.dayOfWeek || '').toUpperCase();
          if (!key) continue;
          for (const p of (day.periods || [])) {
            if (p.teacherId && p.teacherId !== userId) continue;
            const list = this.week.get(key) || [];
            list.push({
              periodNumber: p.periodNumber,
              startTime: p.startTime || '',
              endTime: p.endTime || '',
              startMin: toMinutes(p.startTime),
              endMin: toMinutes(p.endTime),
              subjectId: p.subjectId,
              subjectName: periodName(p),
              classId: tt.classId,
              className,
              sectionId: tt.sectionId,
              sectionName,
              room: p.roomNumber || p.room || tt.room || '',
              marked: false,
            });
            this.week.set(key, list);
          }
        }
      }
      this.week.forEach(list => list.sort(byTime));
      this.fillSubjectNames();
      this.buildDays();

      this.todaySchedule = this.week.get(this.todayKey) || [];
      this.stats.todaysPeriods = this.todaySchedule.length;
      this.todayHoliday = holidayOn(this.todayIso, holidayList, eventList);

      this.buildComingUp(eventList, holidayList);
      this.upcomingExams = examList
        .filter(e => !e.subjectId || subjectIds.size === 0 || subjectIds.has(e.subjectId))
        .filter(e => (e.examDate || e.date || '').slice(0, 10) >= this.todayIso)
        .sort((a, b) => (a.examDate || a.date || '').localeCompare(b.examDate || b.date || ''))
        .slice(0, 5)
        .map(e => ({
          name: e.name || e.title || 'Exam',
          class: formatClass(e),
          date: (e.examDate || e.date || '').slice(0, 10),
          subject: e.subjectName || '',
        }));
      this.buildAgenda();

      // Class-teacher sections: day-wise attendance is theirs.
      this.classTeacherOf.clear();
      const ctPairs: PendingItem[] = [];
      tas.forEach(a => {
        if (!Array.isArray(a.roles) || !a.roles.includes('CLASS_TEACHER')) return;
        if (!a.classId || !a.sectionId) return;
        const key = `${a.classId}::${a.sectionId}`;
        if (this.classTeacherOf.has(key)) return;
        this.classTeacherOf.add(key);
        ctPairs.push({
          classId: a.classId,
          sectionId: a.sectionId,
          className: classNameById.get(a.classId) || 'Class',
          sectionName: sectionNameByPair.get(key) || '',
          period: "Today's attendance",
        });
      });

      this.buildClasses(tts, tas, classNameById, sectionNameByPair);

      this.loadAttendance(ctPairs, offDaysByClass, academicYearId);
      this.loadStudentCount(sectionPairs);
      this.isLoading = false;
    });
  }

  /**
   * Today's attendance state, worked out the same way as the Mark
   * Attendance page blocks a day:
   *   - a holiday today, the class's weekly off day, or a class timetable
   *     with no periods today (Sunday) → nothing to mark;
   *   - day-wise: one attendance per class-teacher section (periodNumber 0);
   *   - subject-wise: one entry per period the teacher has today.
   */
  private loadAttendance(ctPairs: PendingItem[], offDaysByClass: Map<string, string[]>, academicYearId: string): void {
    const dayWise = this.attendanceMode === 'DAY_WISE';
    const sections = new Map<string, { classId: string; sectionId: string }>();
    if (dayWise) ctPairs.forEach(p => sections.set(`${p.classId}::${p.sectionId}`, p));
    this.todaySchedule.forEach(r => {
      if (r.classId && r.sectionId) sections.set(`${r.classId}::${r.sectionId}`, r);
    });

    const batch: Record<string, any> = {};
    const classTimetable: Record<string, any> = {};
    sections.forEach((s, key) => {
      batch[key] = this.api.getBatchAttendance(s.classId, s.sectionId, this.todayIso).pipe(catchError(() => of(null)));
    });
    if (dayWise) {
      ctPairs.forEach(p => {
        classTimetable[`${p.classId}::${p.sectionId}`] =
          this.api.getTimetable(p.classId, p.sectionId, academicYearId).pipe(catchError(() => of(null)));
      });
    }
    if (!Object.keys(batch).length && !Object.keys(classTimetable).length) {
      this.finishAttendance([], [], []);
      return;
    }

    forkJoin({
      batch: Object.keys(batch).length ? forkJoin(batch) : of({} as Record<string, any>),
      tt: Object.keys(classTimetable).length ? forkJoin(classTimetable) : of({} as Record<string, any>),
    }).subscribe(({ batch: b, tt }) => {
      const records = (key: string): any[] | null => {
        const res = (b as any)[key];
        return res ? ((res.data as any[]) || []) : null;
      };

      // Stamp today's periods.
      this.rollCallTaken.clear();
      sections.forEach((_s, key) => {
        if ((records(key) || []).some((m: any) => m.periodNumber === 0)) this.rollCallTaken.add(key);
      });
      for (const r of this.todaySchedule) {
        const key = `${r.classId}::${r.sectionId}`;
        const recs = records(key) || [];
        r.marked = dayWise
          ? this.rollCallTaken.has(key)
          : recs.some((m: any) => m.periodNumber === r.periodNumber
              && (!m.subjectId || !r.subjectId || m.subjectId === r.subjectId));
      }

      const offReason = (classId: string, key: string): string => {
        if (this.todayHoliday) return `Holiday · ${this.todayHoliday}`;
        if ((offDaysByClass.get(classId) || []).includes(this.todayKey)) return `Weekly off on ${cap(this.todayKey)}`;
        const doc = (tt as any)[key]?.data;
        if (doc && Array.isArray(doc.schedule)) {
          const day = doc.schedule.find((d: any) => (d?.dayOfWeek || '').toUpperCase() === this.todayKey);
          if (!(day?.periods || []).length) return `No classes on ${cap(this.todayKey)}`;
        }
        return '';
      };

      this.periodsMarked = 0;
      const pending: PendingItem[] = [];
      const done: PendingItem[] = [];
      const off: OffItem[] = [];
      if (dayWise) {
        for (const p of ctPairs) {
          const key = `${p.classId}::${p.sectionId}`;
          const recs = records(key);
          if (recs === null) continue;            // couldn't check: don't nag
          if (this.rollCallTaken.has(key)) { done.push(p); continue; }
          const why = offReason(p.classId, key);
          if (why) { off.push({ label: classLabel(p), reason: why }); continue; }
          pending.push(p);
        }
      } else if (!this.todayHoliday) {
        const seen = new Set<string>();
        for (const r of this.todaySchedule) {
          if ((offDaysByClass.get(r.classId) || []).includes(this.todayKey)) continue;
          const k = `${r.classId}::${r.sectionId}::${r.periodNumber}`;
          if (seen.has(k)) continue;
          seen.add(k);
          if (r.marked) { this.periodsMarked++; continue; }
          pending.push({
            classId: r.classId, sectionId: r.sectionId,
            className: r.className, sectionName: r.sectionName,
            period: ordinal(r.periodNumber) + ' Period',
            periodNumber: r.periodNumber,
            time: clock(r.startTime),
            subject: this.subjectOf(r),
            startMin: r.startMin,
          });
        }
      }
      pending.sort((a, c) => dayWise
        ? (a.className + a.sectionName).localeCompare(c.className + c.sectionName)
        : (a.periodNumber || 0) - (c.periodNumber || 0));
      this.finishAttendance(pending, done, off);
    });
  }

  private finishAttendance(pending: PendingItem[], done: PendingItem[], off: OffItem[]): void {
    this.classesNeedingAttendance = pending;
    this.rollCallsDone = done;
    this.offRollCalls = off;
    this.stats.pendingAttendance = pending.length > 0;
    this.attendanceLoading = false;
  }

  private loadStudentCount(sectionPairs: Set<string>): void {
    if (sectionPairs.size === 0) {
      this.stats.assignedStudents = 0;
      return;
    }
    let pending = sectionPairs.size;
    let total = 0;
    const done = () => {
      if (--pending > 0) return;
      this.stats.assignedStudents = total;
      for (const c of this.myClasses) {
        c.students = c.sectionKeys.length
          ? c.sectionKeys.reduce((sum, k) => sum + (this.studentsBySection.get(k) || 0), 0)
          : null;
      }
    };
    this.studentsBySection.clear();
    sectionPairs.forEach(key => {
      const [classId, sectionId] = key.split('::');
      this.api.getStudents(0, 1, { classId, sectionId }).subscribe({
        next: (res) => {
          const n = (res.data as any)?.totalElements || 0;
          this.studentsBySection.set(key, n);
          total += n;
          done();
        },
        error: () => done(),
      });
    });
  }

  /** One card per class (the same classes the "My classes" number counts),
   *  with the sections and subjects this teacher has in it. */
  private buildClasses(tts: any[], tas: any[], classNameById: Map<string, string>, sectionNameByPair: Map<string, string>): void {
    const chips = new Map<string, ClassChip>();
    const chipFor = (classId: string, className?: string): ClassChip => {
      let c = chips.get(classId);
      if (!c) {
        c = {
          classId, name: className || classNameById.get(classId) || 'Class',
          sections: '', sectionNames: [], sectionKeys: [],
          classTeacher: false, classTeacherOf: '', ctNames: [],
          hue: 'slate', subjectIds: new Map(), subjectLabels: [], subjects: '', students: null,
        };
        chips.set(classId, c);
      }
      return c;
    };
    const addSection = (c: ClassChip, sectionId?: string, sectionName?: string) => {
      if (!sectionId) return;
      const key = `${c.classId}::${sectionId}`;
      if (c.sectionKeys.includes(key)) return;
      c.sectionKeys.push(key);
      c.sectionNames.push(sectionName || sectionNameByPair.get(key) || '');
    };
    for (const tt of tts) {
      if (tt?.classId) addSection(chipFor(tt.classId, tt.className), tt.sectionId, tt.sectionName);
    }
    for (const a of tas) {
      if (!a?.classId) continue;
      const c = chipFor(a.classId);
      addSection(c, a.sectionId);
      if (a.subjectId) c.subjectIds.set(a.subjectId, a.subjectName || '');
      else if (a.subjectName) c.subjectLabels.push(a.subjectName);
      if (Array.isArray(a.roles) && a.roles.includes('CLASS_TEACHER')) {
        c.classTeacher = true;
        const n = a.sectionId ? sectionNameByPair.get(`${a.classId}::${a.sectionId}`) || '' : '';
        if (n && !c.ctNames.includes(n)) c.ctNames.push(n);
      }
    }
    // Subjects from the timetable too (a class may have no subject assignment).
    this.week.forEach(rows => rows.forEach(r => {
      const c = chips.get(r.classId);
      if (!c) return;
      if (r.subjectId) { if (!c.subjectIds.has(r.subjectId)) c.subjectIds.set(r.subjectId, r.subjectName); }
      else if (r.subjectName) c.subjectLabels.push(r.subjectName);
    }));

    const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
    this.myClasses = [...chips.values()].sort((a, b) => natural(a.name, b.name));
    this.hueByClass.clear();
    this.myClasses.forEach((c, i) => {
      c.hue = CLASS_HUES[i % CLASS_HUES.length];
      c.sections = c.sectionNames.filter(Boolean).sort(natural).join(', ');
      c.classTeacherOf = c.ctNames.sort(natural).join(', ');
      this.hueByClass.set(c.classId, c.hue);
    });
    this.refreshClassSubjects();
  }

  private refreshClassSubjects(): void {
    for (const c of this.myClasses) {
      const seen = new Set<string>();
      c.subjects = [...[...c.subjectIds].map(([id, sent]) => this.subjectNames.get(id) || sent), ...c.subjectLabels]
        .filter(n => {
          const k = (n || '').trim().toLowerCase();
          if (!k || seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .join(', ');
    }
  }

  /** The colour of a class, the same on the timeline and the class cards. */
  hueOf(r: { classId: string }): string {
    return this.hueByClass.get(r.classId) || 'slate';
  }

  /** Upcoming events and holidays (past ones dropped), 3 of each. */
  private buildComingUp(eventList: any[], holidayList: any[]): void {
    const today = this.todayIso;
    const seenIds = new Set<string>();
    const seenKey = new Set<string>();
    const combined: UpcomingEventRow[] = [];
    const pushIfNew = (row: UpcomingEventRow) => {
      if (row.id && seenIds.has(row.id)) return;
      const key = `${row.date}::${(row.title || '').toLowerCase()}`;
      if (seenKey.has(key)) return;
      if (row.id) seenIds.add(row.id);
      seenKey.add(key);
      combined.push(row);
    };
    // Holidays win over events when both lists return the same row.
    holidayList.forEach((h) => {
      const date = (h.startDate || h.date || '').slice(0, 10);
      if (!date) return;
      const endDate = (h.endDate || date).slice(0, 10);
      if (endDate < today) return;
      pushIfNew({ id: h.id || h.holidayId || h.eventId, title: h.title || h.name || 'Holiday', date, kind: 'holiday', description: h.description });
    });
    eventList.forEach((e) => {
      const date = (e.date || e.startDate || e.eventDate || '').slice(0, 10);
      if (!date) return;
      const endDate = (e.endDate || date).slice(0, 10);
      if (endDate < today) return;
      if (e.type === 'HOLIDAY' || e.kind === 'HOLIDAY' || e.isHoliday) return;
      pushIfNew({ id: e.id || e.eventId, title: e.title || e.name || 'Event', date, kind: 'event', description: e.description });
    });
    combined.sort((a, b) => a.date.localeCompare(b.date));
    this.upcomingEventsOnly = combined.filter(r => r.kind === 'event').slice(0, 3);
    this.upcomingHolidaysOnly = combined.filter(r => r.kind === 'holiday').slice(0, 3);
  }

  private buildAgenda(): void {
    const items: AgendaItem[] = [
      ...this.upcomingExams.map(e => ({
        kind: 'exam' as const, title: e.name, date: e.date,
        meta: [e.class, e.subject].filter(Boolean).join(' · '),
      })),
      ...this.upcomingEventsOnly.map(e => ({ kind: 'event' as const, title: e.title, date: e.date, meta: '' })),
      ...this.upcomingHolidaysOnly.map(e => ({ kind: 'holiday' as const, title: e.title, date: e.date, meta: '' })),
    ];
    this.agenda = items.sort((a, b) => a.date.localeCompare(b.date));
  }

  // ── The day line ──────────────────────────────────────────────────

  private buildDays(): void {
    this.dayTabs = WEEK_ORDER
      .filter(k => (this.week.get(k) || []).length > 0)
      .map(k => ({ key: k, short: cap(k).slice(0, 3), count: (this.week.get(k) || []).length, isToday: k === this.todayKey }));
    this.slotsByDay.clear();
    this.week.forEach((rows, key) => {
      const slots: DaySlot[] = [];
      rows.forEach((row, i) => {
        const prev = rows[i - 1];
        if (prev && prev.endMin >= 0 && row.startMin >= 0 && row.startMin - prev.endMin >= 10) {
          slots.push({ kind: 'free', minutes: row.startMin - prev.endMin, from: prev.endMin, to: row.startMin });
        }
        slots.push({ kind: 'period', row });
      });
      this.slotsByDay.set(key, slots);
    });
    // Today when there are classes, else the next day that has some.
    this.selectedDay = this.week.get(this.todayKey)?.length ? this.todayKey : (this.nextDayKey || this.todayKey);
  }

  get selectedSlots(): DaySlot[] {
    return this.slotsByDay.get(this.selectedDay) || [];
  }

  get selectedRows(): ScheduleRow[] {
    return this.week.get(this.selectedDay) || [];
  }

  get viewingToday(): boolean {
    return this.selectedDay === this.todayKey;
  }

  /** Next day after today that has periods. */
  get nextDayKey(): string {
    const start = DAY_KEYS.indexOf(this.todayKey);
    for (let i = 1; i <= 7; i++) {
      const k = DAY_KEYS[(start + i) % 7];
      if ((this.week.get(k) || []).length) return k;
    }
    return '';
  }

  /** "Tomorrow" or "Monday". */
  dayName(key: string): string {
    const start = DAY_KEYS.indexOf(this.todayKey);
    if (DAY_KEYS[(start + 1) % 7] === key) return 'Tomorrow';
    return cap(key);
  }

  selectDay(key: string): void {
    this.selectedDay = key;
  }

  /** What is happening right now, for the line above the day. */
  get live(): { kind: 'now' | 'free' | 'before' | 'after'; row?: ScheduleRow; next?: ScheduleRow } | null {
    const rows = this.todaySchedule.filter(r => r.startMin >= 0 && r.endMin > r.startMin);
    if (!rows.length || this.todayHoliday) return null;
    const cur = rows.find(r => this.now >= r.startMin && this.now < r.endMin);
    const next = rows.find(r => r.startMin > this.now);
    if (cur) return { kind: 'now', row: cur, next };
    if (this.now < rows[0].startMin) return { kind: 'before', next: rows[0] };
    if (next) return { kind: 'free', next };
    return { kind: 'after' };
  }

  get dayWise(): boolean {
    return this.attendanceMode === 'DAY_WISE';
  }

  /** The status line at the top: what is on now, what is next, or why
   *  there are no classes. Always about today. */
  get todayLine(): TodayLine | null {
    const count = (n: number) => `${n} ${n === 1 ? 'period' : 'periods'}`;
    const where = (r: ScheduleRow) => [clock(r.startTime, true), this.classOf(r), this.subjectOf(r), this.roomOf(r)]
      .filter(Boolean).join(' · ');
    const nextKey = this.nextDayKey;
    const nextRows = this.week.get(nextKey) || [];
    const nextBit = nextKey && nextRows.length
      ? `${this.dayName(nextKey)}: ${[count(nextRows.length), this.daySpan(nextRows)].filter(Boolean).join(' · ')}`
      : '';
    if (this.todayHoliday) {
      return { icon: 'beach_access', tone: 'rest', hue: 'teal', main: `Holiday today · ${this.todayHoliday}`, sub: nextBit || 'No classes today.', progress: null };
    }
    if (!this.todaySchedule.length) {
      if (!this.dayTabs.length) return null;
      return { icon: 'weekend', tone: 'rest', hue: 'teal', main: 'No classes today', sub: nextBit, progress: null };
    }
    const n = this.todaySchedule.length;
    const l = this.live;
    if (!l) return { icon: 'today', tone: 'calm', hue: 'sky', main: `${count(n)} today`, sub: this.daySpan(this.todaySchedule), progress: null };
    if (l.kind === 'now' && l.row) {
      const r = l.row;
      return {
        icon: '', tone: 'live', hue: 'rose',
        main: ['Now', this.classOf(r), this.subjectOf(r)].filter(Boolean).join(' · '),
        sub: [this.roomOf(r), `ends ${this.inTime(r.endMin - this.now)}`,
              l.next ? `then ${this.classOf(l.next)} at ${clock(l.next.startTime, true)}` : 'last period today'].filter(Boolean).join(' · '),
        progress: this.progress(r),
      };
    }
    if (l.kind === 'before' && l.next) {
      return { icon: 'alarm', tone: 'calm', hue: 'sky', main: `First class ${this.inTime(l.next.startMin - this.now)}`, sub: where(l.next), progress: null };
    }
    if (l.kind === 'free' && l.next) {
      return { icon: 'coffee', tone: 'calm', hue: 'sky', main: `Free now · next class ${this.inTime(l.next.startMin - this.now)}`, sub: where(l.next), progress: null };
    }
    return { icon: 'done_all', tone: 'done', hue: 'green', main: 'Classes done for today', sub: `You had ${count(n)} today.`, progress: null };
  }

  /** Under "Your day": which day is shown, how many periods, from when to when. */
  get dayCaption(): string {
    const rows = this.selectedRows;
    if (!rows.length) return '';
    const start = DAY_KEYS.indexOf(this.todayKey);
    const name = this.viewingToday ? 'Today'
      : DAY_KEYS[(start + 1) % 7] === this.selectedDay ? `Tomorrow, ${cap(this.selectedDay)}`
      : cap(this.selectedDay);
    const bits = [name, `${rows.length} ${rows.length === 1 ? 'period' : 'periods'}`, this.daySpan(rows)];
    if (this.viewingToday && this.todayHoliday) bits.push(`Holiday · ${this.todayHoliday}`);
    return bits.filter(Boolean).join(' · ');
  }

  /** A free gap that is happening right now. */
  isFreeNow(s: DaySlot): boolean {
    return s.kind === 'free' && this.viewingToday && !this.todayHoliday && this.now >= s.from && this.now < s.to;
  }

  /** past / now / later, for today's boxes. */
  timeState(r: ScheduleRow): 'past' | 'now' | 'later' | '' {
    if (!this.viewingToday || this.todayHoliday || r.startMin < 0 || r.endMin < 0) return '';
    if (this.now >= r.endMin) return 'past';
    if (this.now >= r.startMin) return 'now';
    return 'later';
  }

  /** How far through the current period, 0–100. */
  progress(r: ScheduleRow): number {
    if (r.endMin <= r.startMin) return 0;
    return Math.max(0, Math.min(100, Math.round(((this.now - r.startMin) / (r.endMin - r.startMin)) * 100)));
  }

  /** Attendance badge on a box (today only). */
  attState(r: ScheduleRow): 'done' | 'due' | 'later' | '' {
    if (!this.viewingToday || this.attendanceLoading || this.todayHoliday) return '';
    const key = `${r.classId}::${r.sectionId}`;
    if (this.attendanceMode === 'DAY_WISE') {
      if (this.rollCallTaken.has(key)) return 'done';
      return this.classTeacherOf.has(key) && this.classesNeedingAttendance.some(p => `${p.classId}::${p.sectionId}` === key) ? 'due' : '';
    }
    if (r.marked) return 'done';
    return r.startMin >= 0 && this.now < r.startMin ? 'later' : 'due';
  }

  attText(state: string): string {
    if (state === 'done') return 'Marked';
    if (state === 'due') return 'Not marked';
    if (state === 'later') return 'Later';
    return '';
  }

  /** "9:00 am – 3:10 pm" for a day. */
  daySpan(rows: ScheduleRow[]): string {
    const ok = rows.filter(r => r.startMin >= 0 && r.endMin >= 0);
    if (!ok.length) return '';
    return `${clock(ok[0].startTime, true)} – ${clock(ok[ok.length - 1].endTime, true)}`;
  }

  subjectOf(r: ScheduleRow): string {
    return r.subjectName || (r.subjectId && this.subjectNames.get(r.subjectId)) || '';
  }

  /** "Room 12", but "Lab 2" stays "Lab 2". */
  roomOf(r: ScheduleRow): string {
    return !r.room ? '' : /^\d/.test(r.room) ? `Room ${r.room}` : r.room;
  }

  classOf(r: { className: string; sectionName: string }): string {
    return classLabel(r);
  }

  clock(t: string, ampm = false): string {
    return clock(t, ampm);
  }

  /** "in 25 min", "in 1 h 10 min". */
  inTime(mins: number): string {
    if (mins <= 0) return 'now';
    if (mins < 60) return `in ${mins} min`;
    const h = Math.floor(mins / 60), m = mins % 60;
    return m ? `in ${h} h ${m} min` : `in ${h} h`;
  }

  freeText(mins: number): string {
    if (mins < 60) return `${mins} min`;
    const h = Math.floor(mins / 60), m = mins % 60;
    return m ? `${h} h ${m}m` : `${h} h`;
  }

  /** Subject-wise period that has not started yet. */
  isLater(p: PendingItem): boolean {
    return !this.dayWise && p.startMin !== undefined && p.startMin >= 0 && this.now < p.startMin;
  }

  // ── To-do counts ──────────────────────────────────────────────────

  get todoLeft(): number {
    let n = this.classesNeedingAttendance.length;
    if (this.workdayStripVisible && this.workdayCanPunch) n++;
    return n;
  }

  get todoTotal(): number {
    const dayWise = this.attendanceMode === 'DAY_WISE';
    let n = this.classesNeedingAttendance.length + (dayWise ? this.rollCallsDone.length : this.periodsMarked);
    if (this.workdayStripVisible && !this.workdayIsAutoAbsent) n++;
    return n;
  }

  get agendaVisible(): AgendaItem[] {
    return this.agendaOpen ? this.agenda : this.agenda.slice(0, this.agendaShown);
  }

  // ── Dates ─────────────────────────────────────────────────────────

  dayPart(iso: string): string {
    return iso ? String(localDate(iso).getDate()).padStart(2, '0') : '';
  }

  monthPart(iso: string): string {
    return iso ? MONTHS[localDate(iso).getMonth()].toUpperCase() : '';
  }

  /** "Today" / "Tomorrow" / "In 3 days" / "12 Jan 2027". */
  whenLabel(iso: string): string {
    if (!iso) return '';
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const target = localDate(iso);
    const diff = Math.round((target.getTime() - today.getTime()) / 86400000);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Tomorrow';
    if (diff > 1 && diff <= 7) return `In ${diff} days`;
    return `${target.getDate()} ${MONTHS[target.getMonth()]} ${target.getFullYear()}`;
  }

  trackSlot(i: number, s: DaySlot): string {
    return s.kind === 'period' ? `${s.row.classId}:${s.row.sectionId}:${s.row.periodNumber}` : `free:${i}`;
  }

  private fillSubjectNames(): void {
    this.week.forEach(rows => rows.forEach(r => {
      if (!r.subjectName && r.subjectId) r.subjectName = this.subjectNames.get(r.subjectId) || '';
    }));
    this.refreshClassSubjects();
  }
}

// ── Helpers ───────────────────────────────────────────────────────────

function asList(data: any): any[] {
  return Array.isArray(data) ? data : Array.isArray(data?.content) ? data.content : [];
}

function periodName(p: any): string {
  const name = (p.subjectName || p.activityLabel || '').trim();
  if (!name || name === '-') return '';
  const part = p.componentLabel || p.subPartLabel;
  return part ? `${name} (${part})` : name;
}

function byTime(a: ScheduleRow, b: ScheduleRow): number {
  if (a.startMin >= 0 && b.startMin >= 0 && a.startMin !== b.startMin) return a.startMin - b.startMin;
  return a.periodNumber - b.periodNumber;
}

function classLabel(r: { className: string; sectionName: string }): string {
  return [r.className, r.sectionName].filter(Boolean).join('-') || 'Class';
}

/** Name of a holiday that covers this date, or ''. Same rule as Mark Attendance. */
function holidayOn(dateStr: string, holidays: any[], events: any[]): string {
  for (const h of holidays) {
    const start = (h.startDate || h.date || '').slice(0, 10);
    const end = (h.endDate || start).slice(0, 10);
    if (start && dateStr >= start && dateStr <= end) return h.title || h.name || 'Holiday';
  }
  for (const e of events) {
    const isHoliday = e.type === 'HOLIDAY' || e.kind === 'HOLIDAY' || e.isHoliday === true;
    if (!isHoliday) continue;
    const start = (e.startDate || e.date || e.eventDate || '').slice(0, 10);
    const end = (e.endDate || start).slice(0, 10);
    if (start && dateStr >= start && dateStr <= end) return e.title || e.name || 'Holiday';
  }
  return '';
}

function formatClass(e: any): string {
  return [e.className, e.sectionName].filter(Boolean).join('-');
}

function ordinal(n: number): string {
  const mod10 = n % 10, mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return n + 'th';
  if (mod10 === 1) return n + 'st';
  if (mod10 === 2) return n + 'nd';
  if (mod10 === 3) return n + 'rd';
  return n + 'th';
}

function cap(key: string): string {
  return key ? key[0] + key.slice(1).toLowerCase() : '';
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

/** "13:05" → "1:05" (or "1:05 pm"). Unreadable times are shown as sent. */
function clock(value: string, ampm = false): string {
  const mins = toMinutes(value);
  if (mins < 0) return value || '';
  const h = Math.floor(mins / 60), m = mins % 60;
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')}${ampm ? (h < 12 ? ' am' : ' pm') : ''}`;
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
