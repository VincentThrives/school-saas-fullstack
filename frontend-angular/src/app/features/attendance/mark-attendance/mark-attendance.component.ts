import { Component, OnInit } from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatSelectModule } from '@angular/material/select';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatNativeDateModule } from '@angular/material/core';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { TenantFeatureService } from '../../../core/services/tenant-feature.service';
import { SchoolClass, AcademicYear, UserRole, WeekDay } from '../../../core/models';
import {
  OverrideReasonDialogComponent,
  OverrideReasonResult,
} from '../override-reason/override-reason-dialog.component';
import { hueFor } from '../../students/student-format';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';

interface StudentAttendance {
  studentId: string;
  rollNumber: string;
  firstName: string;
  lastName: string;
  status: 'PRESENT' | 'ABSENT' | 'LATE' | 'HALF_DAY';
  remarks: string;
  /** True while the student has NO saved attendance entry AND the
   *  teacher hasn't touched a radio for them yet. Flips to false as
   *  soon as biometric marks them or the teacher picks a status. The
   *  summary counters skip unmarked students so a partial biometric
   *  save (say 1 of 59) doesn't misleadingly count the remaining 58
   *  as "Present" just because that's their default radio value. */
  unmarked?: boolean;
  /** ISO timestamp of the biometric IN scan. Populated only on rows
   *  rolled up from a hardware terminal; teacher-marked rows leave it
   *  undefined. Drives the "Late · HH:MM" badge alongside the radios. */
  punchTime?: string;
  /** Backend flag — true when the arrival was past the tenant's cutoff.
   *  Frozen at scan time so a cutoff change doesn't flip today's punches.
   *  Backward compat: {@code status === 'LATE'} on older rows is also
   *  treated as late by {@link isLate}. */
  late?: boolean;
}

@Component({
  selector: 'app-mark-attendance',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    MatSelectModule,
    MatDatepickerModule,
    MatNativeDateModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    MatDialogModule,
  ],
  templateUrl: './mark-attendance.component.html',
  styleUrl: './mark-attendance.component.scss',
})
export class MarkAttendanceComponent implements OnInit {
  academicYears: AcademicYear[] = [];
  selectedAcademicYearId = '';
  classes: SchoolClass[] = [];
  sections: { name: string; capacity: number; sectionId?: string }[] = [];
  selectedClassId = '';
  selectedSectionId = '';
  selectedDate: Date = new Date();
  today: Date = new Date();
  students: StudentAttendance[] = [];
  isLoading = false;
  /** Find a student in the list by name or roll number. Only narrows what is
   *  shown; Mark all present and Save still cover the whole class. */
  search = '';
  /** Students whose note box is open on a phone (it is always open on wider screens). */
  private openNotes = new Set<string>();
  isSaving = false;
  studentsLoaded = false;
  isHoliday = false;
  holidayTitle = '';
  // Cached so `dateChange` and `onClassChange` can run a holiday check
  // synchronously without re-hitting the network on every keystroke.
  private cachedHolidays: any[] = [];
  private cachedEvents: any[] = [];

  /**
   * Attendance gate driven by the loaded timetable.
   *
   * <p>Two block states, each with its own banner copy:</p>
   * <ul>
   *   <li>{@code noTimetableConfigured} — no timetable doc exists for
   *       this (class, section, year). Admin is told to set one up
   *       from the Timetables page before marking attendance.</li>
   *   <li>{@code noPeriodsToday} — the timetable exists but the picked
   *       day-of-week has zero periods (or isn't on the schedule at
   *       all). Typical case: Sunday on a Mon-Sat schedule.</li>
   * </ul>
   *
   * <p>Either state hides the Load Students button + shows the
   * dedicated banner. Attendance is blocked in both cases.</p>
   */
  noPeriodsToday = false;
  noPeriodsDayLabel = '';
  noTimetableConfigured = false;

  /** True when the selected class has today's day-of-week in its
   *  {@code weeklyOffDays} list — LKG on Saturday, UKG on Wednesday, etc.
   *  Blocks the roster + save button identically to the holiday /
   *  no-periods banners, and gets the same "Mark attendance anyway"
   *  override (special classes DO happen — parent orientation on a
   *  normally-off Saturday, exam-day makeup). */
  isClassOffToday = false;
  /** Human label for the banner ("Saturday", "Wednesday"). */
  classOffDayLabel = '';

  /**
   * Escape hatch for the holiday / no-periods banners. Schools DO open on
   * Sundays for makeup classes, exams, or events, and testers also need to
   * mark attendance on a non-working day. When the admin clicks the
   * "Mark attendance anyway" button in a banner, this flag flips true for
   * the currently-selected (scope, date) — the roster loads and the save
   * flow behaves normally.
   *
   * <p>Reset on any scope or date change so the escape is scoped to what
   * the admin is actively looking at; navigating away always re-enters
   * the guarded state.</p>
   *
   * <p>Auto-set true by {@link autoLiftBlockIfAlreadyMarked} when a prior
   * save is detected on a blocked date — so re-visiting a marked Sunday
   * shows the post-save summary instead of the banner.</p>
   */
  overrideDayBlock = false;

  /** Reason label picked in the {@link OverrideReasonDialogComponent}
   *  when the admin chose "Mark attendance anyway" — sent with the save
   *  and stored on the attendance record for the audit trail. Also read
   *  BACK from a previously-saved batch via the auto-lift probe so the
   *  post-save summary card can render "Marked on Sunday — Makeup class".
   *  Null until the dialog resolves. */
  overrideReason: string | null = null;

  /** Which block was overridden — {@code HOLIDAY} for a matched holiday
   *  entry, {@code NO_PERIODS} for a day-of-week with no timetable
   *  periods. Sent with the save AND populated from the read-back so
   *  the summary card's icon/copy match the original decision. */
  overrideDayType: 'HOLIDAY' | 'NO_PERIODS' | null = null;

  /** Compound guard used by the template and by {@link maybeAutoLoadStudents}
   *  so the "banner is shown AND admin hasn't overridden" check reads the
   *  same way everywhere. {@code noTimetableConfigured} is intentionally
   *  NOT overridable — a missing timetable is a config problem, not a
   *  "we're open on Sunday" case; admin must go configure it. */
  get isDayBlockedAndNotOverridden(): boolean {
    return !this.overrideDayBlock
        && (this.isHoliday || this.noPeriodsToday || this.isClassOffToday);
  }

  /**
   * Post-save flow. After a successful {@link saveAttendance}, the
   * roster is hidden and a compact Summary Card replaces it — date,
   * class-section, Present/Absent counters, and an Edit button. The
   * teacher can read off "20 present, 2 absent" without scrolling
   * through 54 rows to confirm what they just saved.
   *
   * <p>Clicking Edit drops back into the editable roster with the same
   * data in place; the Save button label flips to "Update Attendance"
   * so the teacher knows the record already exists.</p>
   *
   * <p>Auto-resets whenever the scope (class / section / date) changes
   * so a stale summary from the previous section never lingers.</p>
   */
  attendanceSaved = false;
  /** True after the teacher clicked Edit on the Summary Card. Drives
   *  the Save button copy ("Update Attendance" vs "Save Attendance"). */
  editMode = false;
  /** Frozen snapshot of present/absent counts at save time. Reading the
   *  live {@link summary} after save would still work for a single
   *  request, but freezing keeps the card stable if the teacher fiddles
   *  with the roster before clicking Edit. */
  savedSummary = { present: 0, absent: 0, unmarked: 0, total: 0 };
  /** Human-readable scope shown on the Summary Card — e.g.
   *  "Class 1 — Section A · 15 Jun 2026". Cached at save time so a
   *  later date change doesn't rewrite the card. */
  savedScopeLabel = '';
  /** Cached "dayOfWeek (lowercased)" -> period count. Populated lazily
   *  once a (class, section, year) tuple is selected, then re-checked
   *  synchronously on every date change. */
  private timetablePeriodsByDay = new Map<string, number>();
  /** True when the API returned a timetable doc for this scope, even if
   *  its schedule array was empty. Drives strict vs permissive gating:
   *  - doc exists → block any day whose period count is 0 (treats a
   *    bulk-created skeleton timetable as "Sunday closed" the same way
   *    a fully-populated one does).
   *  - no doc → don't block (school doesn't use timetables to gate
   *    attendance — typical of brand-new tenants). */
  private timetableDocExists = false;
  /** Cache key so we only refetch the timetable when one of
   *  (class, section, year) actually changes. */
  private timetableCacheKey = '';

  /** Teacher-mode scoping. When true, only sections this teacher is the
   *  CLASS_TEACHER of (per Teacher Assignment) are shown in the dropdowns.
   *  Admin / principal users bypass. */
  private isTeacherMode = false;
  /** (classId::sectionId) keys this teacher is the CLASS_TEACHER of. Empty
   *  set when not in teacher mode OR teacher has no class-teacher
   *  assignments yet (in which case they see no sections). */
  private myClassTeacherSections = new Set<string>();

  /** Radio-visible statuses. LATE deliberately excluded — it isn't a
   *  teacher-pickable state anymore. When the biometric terminal
   *  detects a late arrival it stores status=PRESENT + late=true; the
   *  UI renders that as a Present-checked radio + a "Late · HH:MM"
   *  badge. Half-day is commented for the same "no live source" reason. */
  readonly statusOptions = [
    { value: 'PRESENT', label: 'Present', icon: 'check_circle', color: '#4caf50' },
    { value: 'ABSENT', label: 'Absent', icon: 'cancel', color: '#f44336' },
    // { value: 'HALF_DAY', label: 'Half Day', icon: 'hourglass_bottom', color: '#2196f3' },
  ];

  /**
   * Prefill values lifted from the route query string when the admin
   * arrives from the View Attendance hub. Consumed step-by-step as the
   * async loaders (academic years → classes → sections) resolve so the
   * dropdowns end up matching the picked card without manual clicks.
   * Null when the page was opened directly via the side-nav-deprecated
   * /attendance/mark URL with no prefill (legacy entry).
   */
  private prefill: { classId: string; sectionId: string; date: string } | null = null;

  constructor(
    private api: ApiService,
    private auth: AuthService,
    private snackBar: MatSnackBar,
    public features: TenantFeatureService,
    private location: Location,
    private route: ActivatedRoute,
    private router: Router,
    private dialog: MatDialog,
  ) {}

  /**
   * Back button — uses {@link Location#back} so the user lands on
   * whichever page they came from (Dashboard for a class-teacher
   * tapping "Mark Attendance", Attendance Report for a principal
   * drilling in to fix a day, etc.). A hardcoded {@code router.navigate}
   * to the dashboard would be wrong for half the entry paths.
   *
   * <p>If history is empty (deep-linked tab), falls through to the
   * dashboard so the button is never a no-op.</p>
   */
  goBack(): void {
    if (window.history.length > 1) {
      this.location.back();
    } else {
      this.location.replaceState('/dashboard');
      window.location.href = '/dashboard';
    }
  }

  ngOnInit(): void {
    // Stash any prefill from the View Attendance hub. Empty / missing
    // params → no prefill, and the page renders its legacy dropdown
    // flow exactly as before.
    const qp = this.route.snapshot.queryParamMap;
    const qClass = qp.get('classId') || '';
    const qSection = qp.get('sectionId') || '';
    const qDate = qp.get('date') || '';
    if (qClass && qSection) {
      this.prefill = { classId: qClass, sectionId: qSection, date: qDate };
      if (qDate) {
        // Parse YYYY-MM-DD into a local Date so the picker matches the
        // hub's selected date without timezone drift.
        const parts = qDate.split('-').map(n => parseInt(n, 10));
        if (parts.length === 3 && parts.every(n => !isNaN(n))) {
          this.selectedDate = new Date(parts[0], parts[1] - 1, parts[2]);
        }
      }
    }
    this.isTeacherMode = this.auth.currentRole === UserRole.TEACHER;
    if (this.isTeacherMode) {
      // Two calls in parallel:
      //   1. This teacher's assignments (drives dropdown scope).
      //   2. SchoolSettings.attendanceAccess.anySubjectTeacherCanMark —
      //      when true, widens the scope from CLASS_TEACHER-only to
      //      "any assigned role" so subject teachers can pick their
      //      taught sections. Off (default) preserves today's behavior.
      this.api.getMyTeacherAssignments().subscribe({
        next: (res) => {
          const rows = (res?.data || []) as any[];
          this.api.getSettings().subscribe({
            next: (sres) => {
              const anyTeacher = !!(sres as any)?.data?.attendanceAccess?.anySubjectTeacherCanMark;
              this.myClassTeacherSections = new Set(
                rows
                  .filter(r => Array.isArray(r?.roles)
                          && (anyTeacher || r.roles.includes('CLASS_TEACHER')))
                  .map(r => `${r.classId}::${r.sectionId}`)
              );
              this.loadAcademicYears();
            },
            error: () => {
              // Settings fetch failed — safest default is class-teacher-
              // only, matching the pre-toggle behavior.
              this.myClassTeacherSections = new Set(
                rows
                  .filter(r => Array.isArray(r?.roles) && r.roles.includes('CLASS_TEACHER'))
                  .map(r => `${r.classId}::${r.sectionId}`)
              );
              this.loadAcademicYears();
            },
          });
        },
        error: () => {
          // Profile fetch failed — fall back to no-class state rather than
          // showing every class to a teacher who shouldn't see them.
          this.myClassTeacherSections = new Set<string>();
          this.loadAcademicYears();
        },
      });
    } else {
      this.loadAcademicYears();
    }
  }

  loadAcademicYears(): void {
    this.api.getAcademicYears().subscribe({
      next: (res) => {
        this.academicYears = res.data || [];
        const current = this.academicYears.find((y) => y.current);
        if (current) {
          this.selectedAcademicYearId = current.academicYearId;
          this.loadClasses();
          this.loadHolidayCache();
        }
      },
    });
  }

  onAcademicYearChange(): void {
    this.selectedClassId = '';
    this.selectedSectionId = '';
    this.sections = [];
    this.students = [];
    this.studentsLoaded = false;
    this.classes = [];
    if (this.selectedAcademicYearId) {
      this.loadClasses();
      this.loadHolidayCache();
    }
  }

  /** Pull holidays + events for the year once. Subsequent date changes
   *  match against the cache without another network round-trip. */
  private loadHolidayCache(): void {
    forkJoin({
      holidays: this.api.getHolidays({ academicYearId: this.selectedAcademicYearId }).pipe(
        catchError(() => of({ data: [] as any[] } as any))),
      events: this.api.getEvents({ academicYearId: this.selectedAcademicYearId }).pipe(
        catchError(() => of({ data: [] as any[] } as any))),
    }).subscribe(({ holidays, events }) => {
      this.cachedHolidays = (holidays?.data as any[]) || [];
      this.cachedEvents = (events?.data as any[]) || [];
      // Re-evaluate the banner the moment the cache lands — handles the case
      // where the user arrived on the page already pointing at a holiday date.
      this.refreshHolidayBanner();
      // If they landed on a Sunday that already has saved attendance,
      // lift the block automatically so the summary card shows instead.
      this.autoLiftBlockIfAlreadyMarked();
    });
  }

  /** Synchronous banner refresh against the cache. Called on date change,
   *  cache load, and any state change that could land on a holiday. */
  private refreshHolidayBanner(): void {
    const dateStr = this.formatDate(this.selectedDate);
    const match = this.findHolidayMatch(dateStr, this.cachedHolidays, this.cachedEvents);
    if (match) {
      this.isHoliday = true;
      this.holidayTitle = match.title;
      // Hide any previously-loaded student list — banner is the only message now.
      this.students = [];
      this.studentsLoaded = false;
    } else {
      this.isHoliday = false;
      this.holidayTitle = '';
    }
  }

  /** Date picker (matDatepicker) change handler. */
  onDateChange(): void {
    this.resetSavedSummary();
    // "Mark anyway" is scoped to one date — moving to a different date
    // must re-engage the guarded state (and forget the previous reason).
    this.overrideDayBlock = false;
    this.overrideReason = null;
    this.overrideDayType = null;
    this.refreshHolidayBanner();
    this.refreshNoPeriodsBanner();
    this.refreshClassOffBanner();
    this.autoLiftBlockIfAlreadyMarked();
    this.maybeAutoLoadStudents();
  }

  /** Java DayOfWeek names — matches the backend enum stored on
   *  SchoolClass.weeklyOffDays. JS Date.getDay() is 0=Sun..6=Sat. */
  private readonly WEEKDAY_NAMES: WeekDay[] = [
    'SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY',
    'THURSDAY', 'FRIDAY', 'SATURDAY',
  ];
  private readonly WEEKDAY_LABELS: Record<WeekDay, string> = {
    SUNDAY: 'Sunday', MONDAY: 'Monday', TUESDAY: 'Tuesday',
    WEDNESDAY: 'Wednesday', THURSDAY: 'Thursday',
    FRIDAY: 'Friday', SATURDAY: 'Saturday',
  };

  /** Recompute {@link isClassOffToday} from the currently-selected class
   *  and date. Runs on every scope change (class pick, date pick). */
  private refreshClassOffBanner(): void {
    this.isClassOffToday = false;
    this.classOffDayLabel = '';
    if (!this.selectedClassId || !this.selectedDate) return;
    const cls = this.classes.find(c => c.classId === this.selectedClassId);
    const off = (cls?.weeklyOffDays || []) as WeekDay[];
    if (off.length === 0) return;
    const dow = this.WEEKDAY_NAMES[this.selectedDate.getDay()];
    if (off.includes(dow)) {
      this.isClassOffToday = true;
      this.classOffDayLabel = this.WEEKDAY_LABELS[dow];
    }
  }

  /** Apply the hub's prefill once the dropdowns have data to bind against.
   *  Called from loadClasses' next handler so the chain is: classes load →
   *  selectedClassId set → onClassChange populates sections → selectedSectionId
   *  set → onSectionChange triggers the auto-load. Idempotent — only consumes
   *  the prefill once. */
  private applyPrefillIfReady(): void {
    if (!this.prefill) return;
    const wantClass = this.prefill.classId;
    const wantSection = this.prefill.sectionId;
    // Don't run if the picked class doesn't exist for this AY (admin
    // landed via stale link). The hub will show fresh state next time.
    if (!this.classes.some(c => c.classId === wantClass)) {
      this.prefill = null;
      return;
    }
    this.selectedClassId = wantClass;
    this.onClassChange();
    // onClassChange wipes selectedSectionId — re-apply on the next tick
    // so the dropdown registers the change handler before we set the value.
    setTimeout(() => {
      if (this.sections.some(s => s.sectionId === wantSection)) {
        this.selectedSectionId = wantSection;
        this.onSectionChange();
      }
      this.prefill = null;
    }, 0);
  }

  loadClasses(): void {
    this.api.getClasses(this.selectedAcademicYearId).subscribe({
      next: (res) => {
        let raw = (res.data || []) as SchoolClass[];
        if (this.isTeacherMode) {
          // Filter to sections this teacher is class teacher of. Backend
          // re-enforces on /attendance/mark — this is UX so the dropdown
          // doesn't bait the teacher into picking something they can't save.
          raw = raw
            .map(c => ({
              ...c,
              sections: (c.sections || []).filter(s => this.isMyAssignedSection(c.classId, s.sectionId)),
            }))
            .filter(c => (c.sections || []).length > 0);
        }
        this.classes = raw;
        // Consume any pending hub prefill now that classes have shape.
        this.applyPrefillIfReady();
      },
    });
  }

  /** True when the teacher has a CLASS_TEACHER assignment for this section. */
  private isMyAssignedSection(classId: string, sectionId: string): boolean {
    return this.myClassTeacherSections.has(`${classId}::${sectionId}`);
  }

  /** True when a TEACHER is logged in but has no CLASS_TEACHER assignment
   *  at all — drives the "you're not a class teacher of anything" empty
   *  state on the page so the dropdowns don't sit there looking interactive. */
  get isTeacherWithNoAssignments(): boolean {
    return this.isTeacherMode
        && !!this.selectedAcademicYearId
        && this.myClassTeacherSections.size === 0;
  }

  onClassChange(): void {
    // Any scope change re-engages the guarded state — the previous
    // "Mark anyway" click doesn't leak into a different class.
    this.overrideDayBlock = false;
    this.overrideReason = null;
    this.overrideDayType = null;
    const selectedClass = this.classes.find((c) => c.classId === this.selectedClassId);
    let sections = (selectedClass?.sections || []) as any[];
    // Already pre-filtered in loadClasses() for teachers; keep this guard
    // so any future code path that mutates `this.classes` can't slip an
    // unassigned section in.
    if (this.isTeacherMode) {
      sections = sections.filter(s => this.isMyAssignedSection(this.selectedClassId, s.sectionId));
    }
    this.sections = sections;
    this.selectedSectionId = '';
    this.students = [];
    this.studentsLoaded = false;
    // Drop the post-save card the moment the scope changes — otherwise
    // the 1st-A summary lingers on screen while the user is picking 2nd-A.
    this.resetSavedSummary();
    // Class changed → forget the previous timetable cache; the new
    // section pick will trigger a fresh fetch.
    this.timetablePeriodsByDay.clear();
    this.timetableCacheKey = '';
    this.refreshNoPeriodsBanner();
    this.refreshClassOffBanner();
  }

  /** Section dropdown handler — triggers the timetable cache load so
   *  the "no periods today" banner can be evaluated before students load. */
  onSectionChange(): void {
    // Section change is a scope change — reset the override so a
    // previous "Mark anyway" on a different section doesn't carry over.
    this.overrideDayBlock = false;
    this.overrideReason = null;
    this.overrideDayType = null;
    this.students = [];
    this.studentsLoaded = false;
    this.resetSavedSummary();
    this.maybeLoadTimetableCache();
    // Auto-load runs inside maybeLoadTimetableCache's response handler
    // because the gate result (no-timetable / no-periods) is only known
    // AFTER the timetable API resolves. See refreshNoPeriodsBanner +
    // maybeAutoLoadStudents for the trigger.
  }

  /** Clear the post-save card state. Called from every scope-change
   *  handler so the previous scope's "Today's attendance marked" card
   *  doesn't bleed onto the new scope's screen. */
  private resetSavedSummary(): void {
    this.attendanceSaved = false;
    this.editMode = false;
    this.savedSummary = { present: 0, absent: 0, unmarked: 0, total: 0 };
    this.savedScopeLabel = '';
    // Collapse the absentee accordion on scope change so 1st-A's
    // open state doesn't carry over to 2nd-A's summary card.
    this.savedAbsenteesExpanded = false;
  }

  /**
   * Fire {@link loadStudents} the moment every gate clears. Replaces the
   * old "click Load Students" button — a teacher picks AY + class +
   * section + date and the roster appears on its own.
   *
   * <p>Guards:</p>
   * <ul>
   *   <li>All four picks present (AY, class, section, date).</li>
   *   <li>No holiday on the date.</li>
   *   <li>Timetable exists and the picked day-of-week has real periods.</li>
   *   <li>Not already in flight ({@code !isLoading}) — prevents stacking
   *       requests when the date picker spams change events.</li>
   * </ul>
   *
   * <p>Idempotent: re-firing for the same (class, section, date) when
   * students are already loaded for that scope is a no-op; the fetch
   * itself isn't smart about staleness so we early-exit here.</p>
   */
  private lastAutoLoadKey = '';
  private maybeAutoLoadStudents(): void {
    if (!this.selectedClassId || !this.selectedSectionId || !this.selectedAcademicYearId) return;
    // Hard gate — no timetable at all is a config problem, not something
    // the "Mark anyway" escape hatch can paper over.
    if (this.noTimetableConfigured) return;
    // Soft gates (holiday / no-periods) yield when the admin has clicked
    // "Mark attendance anyway" for this scope+date.
    if (!this.overrideDayBlock
        && (this.isHoliday || this.noPeriodsToday || this.isClassOffToday)) return;
    if (this.isLoading) return;
    const dateStr = this.formatDate(this.selectedDate);
    const key = `${this.selectedClassId}::${this.selectedSectionId}::${this.selectedAcademicYearId}::${dateStr}`;
    if (key === this.lastAutoLoadKey && this.studentsLoaded) return;
    this.lastAutoLoadKey = key;
    this.loadStudents();
  }

  /**
   * Handler for the "Mark attendance anyway" button that lives on the
   * holiday and no-periods banners. Lifts the block for the currently
   * selected date and kicks the auto-load pipeline so the roster
   * appears immediately.
   *
   * <p>The lift is scoped to the current (scope, date) — any date /
   * class / section / year change resets {@link overrideDayBlock} to
   * false so the guarded state re-engages when the admin moves on.</p>
   */
  /**
   * "Mark attendance anyway" button handler — opens the reason dialog
   * so the admin has to declare WHY they're marking on a non-working
   * day (Makeup class / Exam / Cultural event / …). Only on Save in
   * the dialog do we lift the block and load the roster. Cancelling
   * the dialog leaves the banner in place; nothing happens.
   *
   * <p>The dialog is also what populates {@link overrideReason} and
   * {@link overrideDayType} so the eventual save request carries them
   * and the post-save summary card can render them back.</p>
   */
  markAnyway(): void {
    // Pick a friendly label + type based on which banner surfaced. If
    // both are somehow true, HOLIDAY wins — it's the more specific
    // signal ("Diwali" beats a generic "Sunday").
    const dayType: 'HOLIDAY' | 'NO_PERIODS' = this.isHoliday ? 'HOLIDAY' : 'NO_PERIODS';
    const dayLabel = this.isHoliday
      ? (this.holidayTitle || 'Holiday')
      : (this.noPeriodsDayLabel || 'this day');

    const ref = this.dialog.open(OverrideReasonDialogComponent, {
      data: { dayType, dayLabel },
      width: '480px',
      autoFocus: true,
      restoreFocus: true,
      disableClose: false,
    });
    ref.afterClosed().subscribe((result: OverrideReasonResult | null) => {
      if (!result) return;   // Cancel / backdrop click — banner stays put.
      this.overrideReason = result.reason;
      this.overrideDayType = result.dayType;
      this.overrideDayBlock = true;
      this.maybeAutoLoadStudents();
    });
  }

  /**
   * Handler for the "× Back" button in the override strip. Reverses the
   * "Mark anyway" click — banner re-engages and the roster / save section
   * hide via {@link isDayBlockedAndNotOverridden}. Also wipes the roster
   * state so re-clicking Mark Anyway triggers a fresh load instead of the
   * auto-load pipeline skipping on cache-hit.
   */
  cancelOverride(): void {
    this.overrideDayBlock = false;
    this.overrideReason = null;
    this.overrideDayType = null;
    this.students = [];
    this.studentsLoaded = false;
    this.lastAutoLoadKey = '';
  }

  /**
   * When the date lands on a blocked day (holiday or no-periods) BUT the
   * admin has already saved attendance for it earlier (e.g. a Sunday
   * makeup class marked last week), quietly lift the block so the saved
   * data surfaces via the post-save summary card instead of the banner.
   *
   * <p>No-op when: the block is already lifted, no scope is picked, the
   * date isn't blocked in the first place, or the probe returns no
   * entries. Silent on network errors — a probe failure just leaves the
   * banner + "Mark anyway" button in place, which is safe.</p>
   *
   * <p>Only checks the day-wise batch (periodNumber 0/null); period-wise
   * saves belong to the subject-attendance flow, not this page.</p>
   */
  private autoLiftBlockIfAlreadyMarked(): void {
    if (this.overrideDayBlock) return;
    if (this.noTimetableConfigured) return;
    if (!this.isHoliday && !this.noPeriodsToday) return;
    if (!this.selectedClassId || !this.selectedSectionId) return;
    const dateStr = this.formatDate(this.selectedDate);
    this.api.getBatchAttendance(this.selectedClassId, this.selectedSectionId, dateStr).subscribe({
      next: (res) => {
        const batches: any[] = res?.data || [];
        const dayBatch = batches.find(b => !b?.periodNumber || b.periodNumber === 0);
        const entries: any[] = dayBatch?.entries || [];
        if (entries.length === 0) return;
        // Prefill the reason from the saved doc BEFORE we lift the
        // block — the eventual fetchStudents → checkExistingAttendance
        // chain also reads these, but seeding them here keeps the
        // override strip / summary card copy consistent even if the
        // roster fetch is slower than the render pass.
        if (dayBatch?.overrideReason) {
          this.overrideReason = dayBatch.overrideReason;
          const t = dayBatch.overrideDayType;
          this.overrideDayType = (t === 'HOLIDAY' || t === 'NO_PERIODS') ? t : null;
        }
        this.overrideDayBlock = true;
        this.maybeAutoLoadStudents();
      },
      error: () => { /* silent — banner + Mark Anyway remain */ },
    });
  }

  /**
   * Pull the timetable for the active (class, section, year) once and
   * remember how many periods sit on each day-of-week. The map is the
   * authority for {@link refreshNoPeriodsBanner} — a Sunday entry of 0
   * (or missing) flips the banner on and blocks the Load Students
   * button.
   *
   * <p>No-op when one of the three picks is missing. The cache is keyed
   * on the (class, section, year) tuple so re-picking the same triple
   * (e.g. closing and reopening the section dropdown) doesn't refetch.</p>
   *
   * <p>404 / network error is treated as "no timetable configured" —
   * not a fault state. We don't want a Mongo blip on the timetable
   * endpoint to lock teachers out of marking attendance.</p>
   */
  private maybeLoadTimetableCache(): void {
    if (!this.selectedClassId || !this.selectedSectionId || !this.selectedAcademicYearId) {
      this.timetablePeriodsByDay.clear();
      this.timetableDocExists = false;
      this.timetableCacheKey = '';
      this.refreshNoPeriodsBanner();
      return;
    }
    const key = `${this.selectedClassId}::${this.selectedSectionId}::${this.selectedAcademicYearId}`;
    if (key === this.timetableCacheKey) {
      this.refreshNoPeriodsBanner();
      return;
    }
    this.timetableCacheKey = key;
    this.timetablePeriodsByDay.clear();
    this.timetableDocExists = false;
    this.api.getTimetable(this.selectedClassId, this.selectedSectionId, this.selectedAcademicYearId).subscribe({
      next: (res) => {
        const doc: any = res?.data;
        this.timetableDocExists = !!(doc && doc.timetableId);
        const schedule = doc?.schedule || [];
        for (const day of schedule) {
          if (!day?.dayOfWeek) continue;
          // Count REAL periods (with a subject assigned), not structural
          // placeholder rows. The default Mon-Sat skeleton created by
          // the bulk-create flow seeds every weekday with empty period
          // rows; without this filter, attendance would load on Friday
          // and Saturday for a section whose schedule was never actually
          // filled in — the very case the school admin wanted blocked.
          //
          // We accept either field shape: subjectId or the cached
          // subjectName, so a legacy doc that only stamped the name
          // still counts as "real".
          const periods: any[] = Array.isArray(day.periods) ? day.periods : [];
          // Count subject periods AND activity slots (CET, PE, Library,
          // Assembly, ...). Activity-only days are still working days —
          // the class teacher marks day-wise attendance on them just
          // like a regular day, they just don't have a teaching subject
          // to key off. Without this, 1st/2nd PU Fri/Sat with only CET
          // periods showed "No class scheduled" and blocked attendance.
          const realCount = periods.reduce((n, p) => {
            const hasSubject = !!(p && (p.subjectId || p.subjectName));
            const hasActivity = !!(p && p.activityLabel);
            return n + ((hasSubject || hasActivity) ? 1 : 0);
          }, 0);
          this.timetablePeriodsByDay.set(
            String(day.dayOfWeek).toLowerCase(),
            realCount
          );
        }
        this.refreshNoPeriodsBanner();
        // Sunday / no-periods day that was previously marked? Auto-lift
        // the block so the saved data shows without the admin re-clicking
        // "Mark anyway". Runs before maybeAutoLoadStudents so the same
        // pipeline picks up the roster in either branch.
        this.autoLiftBlockIfAlreadyMarked();
        this.maybeAutoLoadStudents();
      },
      error: () => {
        this.timetableDocExists = false;
        this.timetablePeriodsByDay.clear();
        this.refreshNoPeriodsBanner();
        // No retry of auto-load — the "Timetable not configured" banner
        // is the right end state when this branch fires.
      },
    });
  }

  /** Synchronous evaluator — called from every state change that could
   *  flip the banner: section pick, date change, fresh timetable load.
   *
   *  <p>Strict gate: attendance requires a configured timetable that
   *  has periods for the picked day-of-week. Anything less blocks.</p>
   *
   *  <p>Gating rule (in order):</p>
   *  <ol>
   *    <li>(Class, section, year) not fully picked → no banner, no block.
   *        The Load Students button is already disabled until the admin
   *        finishes picking.</li>
   *    <li>No timetable doc on the server → {@code noTimetableConfigured}.
   *        Banner: "Timetable not configured" with a pointer to the
   *        Timetables page.</li>
   *    <li>Timetable doc exists but the selected day has 0 periods
   *        (either missing entirely from the schedule, or present with
   *        an empty periods array) → {@code noPeriodsToday}.
   *        Banner: "No class scheduled on {Day}".</li>
   *    <li>Timetable doc exists AND the day has periods → all clear.</li>
   *  </ol> */
  private refreshNoPeriodsBanner(): void {
    // (1) Skip the gate until the admin has picked the full scope —
    // showing the banner before a section is chosen would be noise.
    if (!this.selectedClassId || !this.selectedSectionId || !this.selectedAcademicYearId) {
      this.noTimetableConfigured = false;
      this.noPeriodsToday = false;
      this.noPeriodsDayLabel = '';
      return;
    }
    // (2) Timetable missing entirely → block with the "set one up" banner.
    if (!this.timetableDocExists) {
      this.noTimetableConfigured = true;
      this.noPeriodsToday = false;
      this.noPeriodsDayLabel = '';
      this.students = [];
      this.studentsLoaded = false;
      return;
    }
    // (3) Timetable exists — check the picked day.
    this.noTimetableConfigured = false;
    const dayLabel = this.getDayOfWeekLabel(this.selectedDate);
    const periodCount = this.timetablePeriodsByDay.get(dayLabel.toLowerCase()) ?? 0;
    if (periodCount === 0) {
      this.noPeriodsToday = true;
      this.noPeriodsDayLabel = dayLabel;
      this.students = [];
      this.studentsLoaded = false;
    } else {
      this.noPeriodsToday = false;
      this.noPeriodsDayLabel = '';
    }
  }

  private getDayOfWeekLabel(d: Date): string {
    return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()];
  }

  loadStudents(): void {
    if (!this.selectedClassId || !this.selectedSectionId) return;

    // Check for a holiday first — match against BOTH the dedicated holidays
    // list AND any event flagged as type=HOLIDAY. Schools sometimes add
    // single-day closures via the Events page, and we want those to block
    // attendance the same way as a Holiday-list entry.
    const dateStr = this.formatDate(this.selectedDate);
    forkJoin({
      holidays: this.api.getHolidays().pipe(catchError(() => of({ data: [] as any[] } as any))),
      events: this.api.getEvents().pipe(catchError(() => of({ data: [] as any[] } as any))),
    }).subscribe(({ holidays, events }) => {
      const match = this.findHolidayMatch(dateStr,
        (holidays?.data as any[]) || [], (events?.data as any[]) || []);
      if (match) {
        this.isHoliday = true;
        this.holidayTitle = match.title;
        // "Mark attendance anyway" was chosen for this day (or it was already
        // marked): load the class. The save carries the reason, which is what
        // lets the backend accept a holiday.
        if (this.overrideDayBlock) {
          this.fetchStudents();
          return;
        }
        this.students = [];
        this.studentsLoaded = false;
        this.isLoading = false;
        return;
      }
      this.isHoliday = false;
      this.holidayTitle = '';
      this.fetchStudents();
    });
  }

  /** Returns the matching holiday/event record (with normalized title) for
   *  the given ISO date, or null if the day is a working day.
   *
   *  Holiday-list entries always count. Event-list entries count only when
   *  the event is explicitly tagged as a holiday (type/kind === 'HOLIDAY' or
   *  isHoliday === true) — generic events like "Sports Day" must not block
   *  attendance. */
  private findHolidayMatch(dateStr: string, holidays: any[], events: any[]): { title: string } | null {
    for (const h of holidays) {
      const start = h.startDate || h.date;
      const end = h.endDate || start;
      if (start && dateStr >= start && dateStr <= end) {
        return { title: h.title || h.name || 'Holiday' };
      }
    }
    for (const e of events) {
      const isHoliday = e.type === 'HOLIDAY' || e.kind === 'HOLIDAY' || e.isHoliday === true;
      if (!isHoliday) continue;
      const start = e.startDate || e.date || e.eventDate;
      const end = e.endDate || start;
      if (start && dateStr >= start && dateStr <= end) {
        return { title: e.title || e.name || 'Holiday' };
      }
    }
    return null;
  }

  private fetchStudents(): void {
    // Any fresh fetch invalidates the post-save summary; the teacher
    // might be reloading because they switched section or date.
    this.resetSavedSummary();
    this.isLoading = true;
    this.api
      .getStudents(0, 100, { classId: this.selectedClassId, sectionId: this.selectedSectionId })
      .subscribe({
        next: (res) => {
          const studentList = res.data?.content || [];
          // Sort alphabetically by full name so the roll-call reads
          // top-to-bottom the way a teacher expects ("Aadhya, Bindu,
          // Charita, …"). The backend doesn't guarantee any order — it
          // returns whatever Mongo's last write/index hands back, which
          // is usually creation order, not name order.
          this.students = studentList
            .map((s) => ({
              studentId: s.studentId,
              rollNumber: s.rollNumber || '',
              firstName: s.firstName || `Student ${s.admissionNumber || ''}`,
              lastName: s.lastName || '',
              // Default radio is PRESENT for a friendly starting state
              // BUT unmarked=true so the summary doesn't count them
              // toward Present until biometric marks them or the
              // teacher touches the radio.
              status: 'PRESENT' as const,
              unmarked: true,
              remarks: '',
            }))
            .sort((a, b) => {
              const an = `${a.firstName} ${a.lastName}`.trim().toLowerCase();
              const bn = `${b.firstName} ${b.lastName}`.trim().toLowerCase();
              return an.localeCompare(bn);
            });
          this.studentsLoaded = true;
          this.isLoading = false;
          // If today's attendance was already saved for this scope,
          // restore the summary card so the teacher sees "already
          // marked" instead of an editable roster they could clobber.
          this.checkExistingAttendance();
        },
        error: () => {
          this.isLoading = false;
          this.snackBar.open('Failed to load students', 'Close', { duration: 3000 });
        },
      });
  }

  /**
   * After the roster lands, check whether attendance has already been
   * marked for THIS (class, section, date). If yes, apply the saved
   * statuses to {@link students} and flip into the post-save card view
   * — so coming back to a previously-marked scope reads "Today's
   * attendance marked" instead of the editable roster.
   *
   * <p>Day-wise mode only matches batches with periodNumber === 0;
   * period-wise batches (a teacher marked one period) don't trigger
   * the "already marked" state on this page since the day's day-wise
   * roll-call is a separate save.</p>
   */
  private checkExistingAttendance(): void {
    if (!this.selectedClassId || !this.selectedSectionId || !this.selectedDate) return;
    const dateStr = this.formatDate(this.selectedDate);
    this.api.getBatchAttendance(this.selectedClassId, this.selectedSectionId, dateStr).subscribe({
      next: (res) => {
        const batches: any[] = res?.data || [];
        // Day-wise mode = the batch with no period (periodNumber 0 or null).
        const dayBatch = batches.find(
          b => !b?.periodNumber || b.periodNumber === 0,
        );
        const entries: any[] = dayBatch?.entries || [];
        if (entries.length === 0) return; // no save → keep editable view

        const byStudentId: Record<string, any> = {};
        for (const e of entries) {
          if (e?.studentId) byStudentId[e.studentId] = e;
        }
        // Apply saved status + remarks to the roster so Edit shows the
        // teacher's previous picks instead of resetting to all PRESENT.
        this.students = this.students.map(s => {
          const hit = byStudentId[s.studentId];
          if (!hit) return s;   // keep unmarked=true
          return {
            ...s,
            status: (hit.status || 'PRESENT') as StudentAttendance['status'],
            remarks: hit.remarks || '',
            punchTime: hit.punchTime || undefined,
            late: hit.late === true,
            unmarked: false,     // this student HAS a saved entry
          };
        });

        const live = this.summary;
        this.savedSummary = {
          present: live.present,
          absent: live.absent,
          unmarked: live.unmarked,
          total: this.students.length,
        };
        this.savedScopeLabel = this.computeSavedScopeLabel();
        // Read back the override metadata so the summary card can
        // render "Marked on Sunday — Makeup class" instead of a bare
        // "attendance marked" message. Only set from the saved doc —
        // a fresh weekday save leaves these null on the record.
        if (dayBatch?.overrideReason) {
          this.overrideReason = dayBatch.overrideReason;
          const t = dayBatch.overrideDayType;
          this.overrideDayType = (t === 'HOLIDAY' || t === 'NO_PERIODS') ? t : null;
        }
        this.attendanceSaved = true;
        this.editMode = false;
      },
      // Silently swallow — empty/error just leaves the editable view
      // in place, which is the same as "no prior save" behaviour.
      error: () => { /* noop */ },
    });
  }

  markAllPresent(): void {
    // The teacher chose Present for everyone, so nobody is "not marked" any more.
    this.students = this.students.map((s) => ({ ...s, status: 'PRESENT' as const, unmarked: false }));
  }

  /** Above this absentee count the post-save card folds the list behind
   *  a "Show all" toggle so 15+ absentees don't push the rest of the
   *  page out of view. Below this, the chips render inline. */
  readonly savedAbsenteesAccordionThreshold = 4;

  /** Tracks whether the post-save card's absentee list is currently
   *  expanded. Single boolean is enough — only one summary card is on
   *  screen at a time. */
  savedAbsenteesExpanded = false;

  toggleSavedAbsentees(): void {
    this.savedAbsenteesExpanded = !this.savedAbsenteesExpanded;
  }

  /** True when the saved absentee count clears the accordion threshold. */
  get shouldCollapseSavedAbsentees(): boolean {
    return this.savedAbsentees.length > this.savedAbsenteesAccordionThreshold;
  }

  /** Display-friendly list of the students currently marked ABSENT.
   *  Surfaces on the post-save summary card so the admin sees WHO is
   *  missing without scrolling the full roster. Sorted by roll number
   *  (numeric-aware) so reloads of the same scope show the same order. */
  get savedAbsentees(): Array<{ rollNumber: string; fullName: string }> {
    return this.students
      .filter(s => s.status === 'ABSENT')
      .map(s => ({
        rollNumber: s.rollNumber || '',
        fullName: ((s.firstName || '') + ' ' + (s.lastName || '')).trim() || s.studentId,
      }))
      .sort((a, b) => (a.rollNumber || '').localeCompare(b.rollNumber || '', undefined, { numeric: true }));
  }

  /** The "of which N late" chip only surfaces for schools with a
   *  biometric terminal — non-biometric tenants never see LATE arrive
   *  from anywhere, so hiding the annotation keeps their view uncluttered. */
  get biometricTerminalOn(): boolean {
    return this.auth.isFeatureEnabled('biometric_terminal');
  }

  /** LATE is now "present but arrived after cutoff" — it feeds the
   *  Present total AND a separate `late` sub-count so admins can see
   *  both "kids who came" and "of those, how many were tardy". Handles
   *  both new-shape rows (status=PRESENT + late=true) and legacy rows
   *  still holding status='LATE' from before the split. */
  get summary(): { present: number; absent: number; late: number; halfDay: number; unmarked: number } {
    return this.students.reduce(
      (acc, s) => {
        // Students with unmarked=true haven't been touched by biometric
        // or the teacher — they belong in their own bucket and MUST NOT
        // inflate the Present count (their status is a friendly-default
        // radio value, not a real decision).
        if (s.unmarked) {
          acc.unmarked++;
          return acc;
        }
        if (s.status === 'PRESENT') {
          acc.present++;
          if (s.late === true) acc.late++;
        } else if (s.status === 'LATE') {
          // Legacy shape — still counts as attended for the Present
          // total and contributes to the late sub-count.
          acc.present++;
          acc.late++;
        } else if (s.status === 'ABSENT') {
          acc.absent++;
        } else if (s.status === 'HALF_DAY') {
          acc.halfDay++;
        }
        return acc;
      },
      { present: 0, absent: 0, late: 0, halfDay: 0, unmarked: 0 },
    );
  }

  /** Maps stored status to the radio group's selected value. Late rows
   *  render as PRESENT (checked) — the late flag itself is preserved
   *  on the student model until the teacher explicitly picks Absent. */
  statusRadioValue(status: string | undefined): string {
    return status === 'LATE' ? 'PRESENT' : (status || 'PRESENT');
  }

  /** Fires when the teacher clicks a radio. mat-radio-group only emits
   *  change when the selection actually shifts, so a click on Present
   *  for an already-late student is a no-op (radio was already showing
   *  Present-checked). Picking Absent explicitly wipes the late fields
   *  since the teacher is overriding the biometric verdict. */
  onStatusRadioChange(student: StudentAttendance, newValue: string): void {
    student.status = newValue as StudentAttendance['status'];
    // Teacher touched the radio — this student is no longer "unmarked".
    // Their pick now counts toward the Present / Absent totals.
    student.unmarked = false;
    if (newValue === 'ABSENT') {
      student.late = false;
      student.punchTime = undefined;
    }
  }

  /** True when this row should render the Late badge — covers both the
   *  new (late=true) and legacy (status='LATE') shapes. */
  isLate(student: StudentAttendance): boolean {
    return student.late === true || student.status === 'LATE';
  }

  /** Label for the Late badge. Uses the biometric punch time when we
   *  have it — "Late · 09:23" — else the plain word for older rows
   *  where the terminal didn't record a precise time. */
  punchTimeLabel(student: StudentAttendance): string {
    if (student.punchTime) {
      const t = new Date(student.punchTime);
      const time = t.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
      return `Late · ${time}`;
    }
    return 'Late';
  }

  saveAttendance(): void {
    if (this.students.length === 0) return;

    this.isSaving = true;
    const dateStr = this.formatDate(this.selectedDate);

    this.api
      .markAttendance({
        classId: this.selectedClassId,
        sectionId: this.selectedSectionId,
        academicYearId: this.selectedAcademicYearId,
        date: dateStr,
        // Reason + type only travel when the admin overrode a blocked
        // day. Backend uses their presence to skip the holiday hard-
        // block AND stamps them on the record for the audit trail.
        // Absent on normal weekday saves so those rows stay clean.
        overrideReason: this.overrideReason || undefined,
        overrideDayType: this.overrideDayType || undefined,
        entries: this.students.map((s) => ({
          studentId: s.studentId,
          status: s.status,
          remarks: s.remarks || '',
        })),
      })
      .subscribe({
        next: () => {
          this.isSaving = false;
          // SMS line dropped — backend stopped auto-dispatching absence
          // SMS on save (see AttendanceService.fireAbsenceAlerts).
          // Mentioning it here would mislead the teacher into thinking
          // parents were already notified when they actually weren't.
          this.snackBar.open('Attendance saved successfully', 'Close', { duration: 3000 });
          // Teacher hit Save — they've reviewed every row. Every
          // student is now considered marked; the friendly-default
          // PRESENT value they didn't override becomes the persisted
          // decision. Flip unmarked=false BEFORE recomputing summary
          // so the saved card shows 0 unmarked.
          this.students = this.students.map(s => ({ ...s, unmarked: false }));
          const live = this.summary;
          this.savedSummary = {
            present: live.present,
            absent: live.absent,
            unmarked: 0,
            total: this.students.length,
          };
          this.savedScopeLabel = this.computeSavedScopeLabel();
          this.attendanceSaved = true;
          this.editMode = false;
        },
        error: (err) => {
          this.isSaving = false;
          this.snackBar.open(err?.error?.message || 'Failed to save attendance', 'Close', { duration: 3000 });
        },
      });
  }

  /** Click handler on the Summary Card's Edit button — drops back into
   *  the editable roster with the previously-marked data intact. The
   *  save button now reads "Update Attendance" because the row already
   *  exists in the DB (backend's markAttendance is upsert-style). */
  editAttendance(): void {
    this.attendanceSaved = false;
    this.editMode = true;
  }

  /** Build "Class 1 — Section A · 15 Jun 2026" for the Summary Card.
   *  Falls back to ids if the lookup tables haven't filled in yet. */
  private computeSavedScopeLabel(): string {
    const cls = this.classes.find(c => c.classId === this.selectedClassId);
    const sec = (cls?.sections || []).find((s: any) => s.sectionId === this.selectedSectionId);
    const dateLabel = this.selectedDate.toLocaleDateString(undefined, {
      day: '2-digit', month: 'short', year: 'numeric',
    });
    const clsLabel = cls?.name || this.selectedClassId;
    const secLabel = (sec as any)?.name || this.selectedSectionId;
    return `${clsLabel} — Section ${secLabel} · ${dateLabel}`;
  }

  // ── Register helpers ──

  /** The list as shown: everyone, or the students matching the search. */
  get visibleStudents(): StudentAttendance[] {
    const q = this.search.trim().toLowerCase();
    if (!q) return this.students;
    return this.students.filter(s =>
      `${s.firstName} ${s.lastName}`.toLowerCase().includes(q) || (s.rollNumber || '').toLowerCase().includes(q));
  }

  trackStudent(_i: number, s: StudentAttendance): string {
    return s.studentId;
  }

  fullName(s: StudentAttendance): string {
    return `${s.firstName || ''} ${s.lastName || ''}`.trim();
  }

  /** Same avatar colour as on My Students and the student details page. */
  hueOf(s: StudentAttendance): string {
    return hueFor(this.fullName(s));
  }

  /** Present / Absent buttons: true when this one is picked. A student with
   *  no mark yet shows Present outlined, because that is what Save stores. */
  isPicked(s: StudentAttendance, value: string): boolean {
    return this.statusRadioValue(s.status) === value;
  }

  setStatus(s: StudentAttendance, value: string): void {
    this.onStatusRadioChange(s, value);
  }

  noteOpen(s: StudentAttendance): boolean {
    return this.openNotes.has(s.studentId) || !!(s.remarks || '').trim();
  }

  toggleNote(s: StudentAttendance): void {
    if (this.openNotes.has(s.studentId)) this.openNotes.delete(s.studentId);
    else this.openNotes.add(s.studentId);
  }

  /** Width of one part of the tally bar, as a % of the class. */
  share(n: number): number {
    return this.students.length ? (n / this.students.length) * 100 : 0;
  }

  /** Width of one part of the saved card's bar. */
  savedShare(n: number): number {
    return this.savedSummary.total ? (n / this.savedSummary.total) * 100 : 0;
  }

  /** "10th — C" for the register's title. */
  get scopeTitle(): string {
    const cls = this.classes.find(c => c.classId === this.selectedClassId);
    const sec = (cls?.sections || []).find((x: any) => x.sectionId === this.selectedSectionId);
    return `${cls?.name || ''} — ${(sec as any)?.name || ''}`;
  }

  get isToday(): boolean {
    return this.formatDate(this.selectedDate) === this.formatDate(this.today);
  }

  /** "Sat, 27 Dec 2026". */
  get dateText(): string {
    return this.selectedDate.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  }

  /** The arrows beside the date: one day back or forward (never past today). */
  shiftDay(days: number): void {
    const d = new Date(this.selectedDate.getFullYear(), this.selectedDate.getMonth(), this.selectedDate.getDate() + days);
    if (this.formatDate(d) > this.formatDate(this.today)) return;
    this.selectedDate = d;
    this.onDateChange();
  }

  private formatDate(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
}
