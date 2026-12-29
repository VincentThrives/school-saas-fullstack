import { Component, ElementRef, OnInit, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatTableModule } from '@angular/material/table';
import { MatTabsModule } from '@angular/material/tabs';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatChipsModule } from '@angular/material/chips';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatNativeDateModule, MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { ApiService, SendHolidayNoticeRequest } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { SchoolEvent, AcademicYear, UserRole, SchoolClass } from '../../../core/models';

/** One event or holiday, with everything the student view shows worked out once. */
export interface EvItem {
  e: SchoolEvent;
  kind: 'event' | 'holiday';
  /** Colour key: the event type, or HOLIDAY. */
  type: string;
  typeLabel: string;
  start: Date;
  end: Date;
  /** Number of calendar days it covers (1 for a single day). */
  days: number;
  /** past = ended before today, now = today is inside it, soon = starts later. */
  state: 'past' | 'now' | 'soon';
  /** Days from today to the start (0 or less once it has started). */
  diff: number;
  day: string;
  dow: string;
  dowLong: string;
  mon: string;
  /** "Fri, 1 Jan 2027" or "Thu 14 Jan – Fri 15 Jan 2027". */
  when: string;
  /** "Tomorrow", "In 6 days", "Today", "On now", "Over". */
  status: string;
  /** Material icon for the kind of day. */
  icon: string;
  /** Countdown digits for the poster: 12 → ['1', '2']. */
  digits: string[];
}

/** One column of the "year at a glance" strip. */
export interface EvMonth {
  m: number;
  y: number;
  label: string;
  /** Year shown under the month on the first column and on January. */
  yearTag: string;
  state: 'past' | 'now' | 'future';
  picked: boolean;
  marks: { day: string; type: string; kind: 'event' | 'holiday'; title: string }[];
  more: number;
  aria: string;
}

export interface EvGroup { key: string; label: string; count: string; items: EvItem[]; }
export interface EvList { upcoming: EvGroup[]; past: EvGroup[]; upcomingCount: number; pastCount: number; }

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DOW_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MON_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Plain words for each event type. */
const TYPE_LABEL: Record<string, string> = {
  CULTURAL: 'Cultural', SPORTS: 'Sports', ACADEMIC: 'Academic', HOLIDAY: 'Holiday',
  WORKING_DAY: 'School open', MEETING: 'Meeting', OTHER: 'Event',
};

const EMPTY_LIST: EvList = { upcoming: [], past: [], upcomingCount: 0, pastCount: 0 };

const TYPE_ICON: Record<string, string> = {
  CULTURAL: 'theater_comedy', SPORTS: 'sports_soccer', ACADEMIC: 'menu_book', HOLIDAY: 'beach_access',
  WORKING_DAY: 'school', MEETING: 'groups', OTHER: 'event',
};

@Component({
  selector: 'app-events-list',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    MatTableModule,
    MatTabsModule,
    MatButtonModule,
    MatIconModule,
    MatChipsModule,
    MatTooltipModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatProgressSpinnerModule,
    MatDatepickerModule,
    MatNativeDateModule,
    MatSnackBarModule,
    PageHeaderComponent,
  ],
  templateUrl: './events-list.component.html',
  styleUrl: './events-list.component.scss',
  providers: [
    provideNativeDateAdapter(),
    // en-GB renders the picker input as DD/MM/YYYY — matches what schools
    // here expect on the holiday reopen field (and elsewhere on the page).
    { provide: MAT_DATE_LOCALE, useValue: 'en-GB' },
  ],
})
export class EventsListComponent implements OnInit {
  allEvents: SchoolEvent[] = [];
  allHolidays: SchoolEvent[] = [];
  events: SchoolEvent[] = [];
  holidays: SchoolEvent[] = [];
  isLoading = false;
  isLoadingHolidays = false;

  displayedColumns: string[] = ['title', 'type', 'startDate', 'endDate', 'actions'];
  holidayColumns: string[] = ['title', 'startDate', 'endDate', 'actions'];

  deleteDialogOpen = false;
  selectedEvent: SchoolEvent | null = null;

  /** Per-event "Send SMS" dialog state. Lives next to delete so the
   *  card actions share the same single-event scope. */
  smsDialogOpen = false;
  smsEvent: SchoolEvent | null = null;
  smsAudience: 'ALL' | 'ALL_STUDENTS' | 'ALL_EMPLOYEES' | 'CLASS' = 'ALL_STUDENTS';
  /** Only used when smsAudience === 'CLASS'. */
  smsClassId = '';
  /** Optional narrower filter under CLASS — empty means whole class. */
  smsSectionId = '';
  smsTime = '';
  smsSending = false;

  /** Per-holiday "Send SMS" dialog state. Separate from the event one so
   *  the form fields stay isolated and the two dialogs can't get into a
   *  half-mixed state when admin opens one while the other is closing. */
  smsHolidayDialogOpen = false;
  smsHoliday: SchoolEvent | null = null;
  smsHolidayAudience: 'ALL' | 'ALL_STUDENTS' | 'ALL_EMPLOYEES' | 'CLASS' = 'ALL_STUDENTS';
  smsHolidayClassId = '';
  smsHolidaySectionId = '';
  smsHolidayReason = '';

  /** Loaded once on init — feeds both SMS dialogs' class dropdown. */
  classes: SchoolClass[] = [];
  /** Cached section lists — bound directly by the template so mat-select
   *  doesn't see a fresh array on every change-detection tick (a getter
   *  returning .map() would; that thrashes Angular Material and locks
   *  the UI). Rebuilt only when the picked class actually changes. */
  smsSections: { sectionId: string; name: string }[] = [];
  smsHolidaySections: { sectionId: string; name: string }[] = [];
  /** Reopen date is editable — auto-derived from endDate+1 but admin
   *  overrides it for weekend collisions (Saturday holiday → school
   *  doesn't reopen Sunday, so admin picks Monday). */
  smsHolidayReopenDate: Date | null = null;
  smsHolidaySending = false;

  isAdmin = false;

  // ── Calendar view ─────────────────────────────────────────────────
  // Students and teachers only read this page, so they get a calendar-style
  // page. Admins (who add, edit and send SMS) and parents keep the cards below.
  isCalendarView = false;
  /** Students see no breadcrumb, the same as their other pages. */
  isStudent = false;
  studentTab: 'events' | 'holidays' = 'events';
  evLists: Record<'events' | 'holidays', EvList> = { events: EMPTY_LIST, holidays: EMPTY_LIST };
  /** Soonest thing that is on today or still to come, from either list. */
  nextUp: EvItem | null = null;
  /** Soonest of the other kind, shown as a link under the main card. */
  nextOther: EvItem | null = null;
  /** Most recent thing that is already over, for the "all caught up" poster. */
  lastPast: EvItem | null = null;
  /** Counts after the month filter, for the Events / Holidays switch. */
  evCount = { events: 0, holidays: 0 };
  /** Year at a glance: one column per month of the chosen year. */
  yearMonths: EvMonth[] = [];
  yearTitle = '';
  /** How far through the year today is, 0-100, for the strip's track. */
  yearFill = 0;
  /** "74% of the year done", "Year over", "Starts 1 Apr", or "". */
  yearDoneText = '';
  @ViewChild('yearScroll') yearScroll?: ElementRef<HTMLElement>;

  // Filters
  academicYears: AcademicYear[] = [];
  selectedAcademicYearId = '';
  selectedMonth = '';

  months = [
    { value: '', label: 'All Months' },
    { value: '1', label: 'January' },
    { value: '2', label: 'February' },
    { value: '3', label: 'March' },
    { value: '4', label: 'April' },
    { value: '5', label: 'May' },
    { value: '6', label: 'June' },
    { value: '7', label: 'July' },
    { value: '8', label: 'August' },
    { value: '9', label: 'September' },
    { value: '10', label: 'October' },
    { value: '11', label: 'November' },
    { value: '12', label: 'December' },
  ];

  typeColors: Record<string, string> = {
    CULTURAL: '#9C27B0',
    SPORTS: '#4CAF50',
    ACADEMIC: '#2196F3',
    HOLIDAY: '#F44336',
    // Teal — visually distinct from HOLIDAY red so HR spots at a
    // glance which Sundays are "working" vs regular holidays.
    WORKING_DAY: '#009688',
    MEETING: '#FF9800',
    OTHER: '#9E9E9E',
  };

  constructor(
    private apiService: ApiService,
    private authService: AuthService,
    private router: Router,
    private snackBar: MatSnackBar,
  ) {}

  ngOnInit(): void {
    this.isAdmin = this.authService.hasRole(UserRole.SCHOOL_ADMIN);
    const role = this.authService.currentRole;
    this.isStudent = role === UserRole.STUDENT;
    this.isCalendarView = this.isStudent || (role === UserRole.TEACHER && !this.isAdmin);

    if (!this.isAdmin) {
      this.displayedColumns = ['title', 'type', 'startDate', 'endDate'];
      this.holidayColumns = ['title', 'startDate', 'endDate'];
    }

    this.loadAcademicYears();
    // The calendar view has no SMS dialogs, so it skips this call.
    if (this.isCalendarView) return;
    // Preload classes so the CLASS-audience dropdown is instant when the
    // admin opens either SMS dialog. Silent fail — the dropdown will
    // just show empty and the admin knows.
    this.apiService.getClasses().subscribe({
      next: (res) => { if (res?.success && res.data) this.classes = res.data; },
    });
  }

  onSmsClassChange(): void {
    this.smsSectionId = '';
    this.smsSections = this.sectionsFor(this.smsClassId);
  }

  onSmsHolidayClassChange(): void {
    this.smsHolidaySectionId = '';
    this.smsHolidaySections = this.sectionsFor(this.smsHolidayClassId);
  }

  private sectionsFor(classId: string): { sectionId: string; name: string }[] {
    if (!classId) return [];
    const cls = this.classes.find(c => c.classId === classId);
    return ((cls?.sections as any[]) || []).map(s => ({
      sectionId: s.sectionId, name: s.name,
    }));
  }

  loadAcademicYears(): void {
    this.apiService.getAcademicYears().subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.academicYears = res.data;
          // Auto-select current academic year, then trigger the first backend load.
          const current = this.academicYears.find(y => y.current);
          this.selectedAcademicYearId = current ? current.academicYearId : '';
          this.reload();
        } else {
          this.reload();
        }
      },
      error: () => this.reload(),
    });
  }

  /** Build the query params the backend expects. */
  private buildFilterParams(): { academicYearId?: string; month?: number } {
    const p: { academicYearId?: string; month?: number } = {};
    if (this.selectedAcademicYearId) p.academicYearId = this.selectedAcademicYearId;
    // The calendar view filters by month in the page, so the year strip always has the whole year.
    if (this.selectedMonth && !this.isCalendarView) p.month = parseInt(this.selectedMonth, 10);
    return p;
  }

  loadEvents(): void {
    this.isLoading = true;
    this.apiService.getEvents(this.buildFilterParams()).subscribe({
      next: (res) => {
        if (res.success && res.data) {
          // Events tab: only non-holiday events (backend returns both kinds on /events)
          this.allEvents = res.data.filter((e: any) => !e.isHoliday && e.type !== 'HOLIDAY');
          this.events = [...this.allEvents];
        } else {
          this.allEvents = [];
          this.events = [];
        }
        this.isLoading = false;
        this.buildStudentView();
      },
      error: () => {
        this.allEvents = [];
        this.events = [];
        this.isLoading = false;
        this.buildStudentView();
      },
    });
  }

  loadHolidays(): void {
    this.isLoadingHolidays = true;
    this.apiService.getHolidays(this.buildFilterParams()).subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.allHolidays = res.data;
          this.holidays = [...this.allHolidays];
        } else {
          this.allHolidays = [];
          this.holidays = [];
        }
        this.isLoadingHolidays = false;
        this.buildStudentView();
      },
      error: () => {
        this.allHolidays = [];
        this.holidays = [];
        this.isLoadingHolidays = false;
        this.buildStudentView();
      },
    });
  }

  onFilterChange(): void {
    this.reload();
  }

  /** Re-fetch both tabs from the backend using the current filter selection. */
  private reload(): void {
    this.loadEvents();
    this.loadHolidays();
  }

  refresh(): void {
    this.reload();
  }

  // ── Student view helpers ──────────────────────────────────────────

  get selectedYear(): AcademicYear | null {
    return this.academicYears.find(y => y.academicYearId === this.selectedAcademicYearId) || null;
  }

  get monthLabel(): string {
    return this.selectedMonth ? (this.months.find(m => m.value === this.selectedMonth)?.label ?? '') : '';
  }

  get bothLoaded(): boolean {
    return !this.isLoading && !this.isLoadingHolidays;
  }

  /** "in March", "for 2026-2027", or "" for all years. */
  get forWhen(): string {
    if (this.selectedMonth) return 'in ' + this.monthLabel;
    return this.selectedYear ? 'for ' + this.selectedYear.label : '';
  }

  /** Line under "Nothing new after today". */
  get nothingNextText(): string {
    const y = this.selectedYear;
    if (y && !y.current) return y.label + ' is over. Everything that happened is listed below.';
    return 'The school has not planned anything after today yet. We will show it here as soon as it is added.';
  }

  setStudentTab(tab: 'events' | 'holidays'): void {
    this.studentTab = tab;
  }

  /** Month box changed: the year is already loaded, so just redraw. */
  onStudentMonthChange(): void {
    this.buildStudentView(false);
  }

  /** Tap a month in the strip to show only that month; tap again for all. */
  pickMonth(mo: EvMonth): void {
    const v = String(mo.m + 1);
    this.selectedMonth = this.selectedMonth === v ? '' : v;
    this.buildStudentView(false);
  }

  trackItem(_: number, it: EvItem): string {
    return it.e.eventId || it.e.title + it.start.getTime();
  }

  /** Lower-case status for use inside a sentence: "in 6 days". */
  statusInline(it: EvItem): string {
    return it.status.charAt(0).toLowerCase() + it.status.slice(1);
  }

  /** Rebuilds the student page. Cheap; runs after each load and on month changes. */
  private buildStudentView(scrollStrip = true): void {
    if (!this.isCalendarView) return;
    const today = startOfDay(new Date());
    const ev = this.events.map(e => toItem(e, 'event', today)).filter((i): i is EvItem => !!i);
    const hol = this.holidays.map(e => toItem(e, 'holiday', today)).filter((i): i is EvItem => !!i);

    // Month filter: same rule as the server (the month the day starts in).
    const month = this.selectedMonth ? parseInt(this.selectedMonth, 10) : 0;
    const inMonth = (i: EvItem) => !month || i.start.getMonth() + 1 === month;
    const evM = ev.filter(inMonth), holM = hol.filter(inMonth);
    this.evLists = { events: splitList(evM, 'event'), holidays: splitList(holM, 'holiday') };
    this.evCount = { events: evM.length, holidays: holM.length };

    const strip = buildYear([...ev, ...hol], this.selectedYear, today, month);
    this.yearMonths = strip.months;
    this.yearFill = strip.fill;
    this.yearDoneText = strip.doneText;
    this.yearTitle = this.selectedYear ? this.selectedYear.label + ' at a glance' : 'Year at a glance';
    this.lastPast = [...ev, ...hol].filter(i => i.state === 'past').sort((a, b) => b.end.getTime() - a.end.getTime())[0] || null;
    if (scrollStrip && this.bothLoaded) setTimeout(() => this.scrollStripToNow(), 60);

    // Something already running counts as starting today.
    const key = (i: EvItem) => (i.state === 'now' ? today.getTime() : i.start.getTime());
    const soonest = (list: EvItem[]) => list.filter(i => i.state !== 'past').sort((a, b) => key(a) - key(b))[0] || null;
    const nE = soonest(ev), nH = soonest(hol);
    if (nE && nH) {
      // A holiday wins a tie: it is what students look for first.
      const holidayFirst = key(nH) <= key(nE);
      this.nextUp = holidayFirst ? nH : nE;
      this.nextOther = holidayFirst ? nE : nH;
    } else {
      this.nextUp = nE || nH;
      this.nextOther = null;
    }
  }

  /** On narrow screens the strip scrolls; start it at this month. */
  private scrollStripToNow(): void {
    const el = this.yearScroll?.nativeElement;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    const col = el.querySelector<HTMLElement>('.ev-mon.is-picked, .ev-mon[data-state="now"]');
    if (col) el.scrollLeft = Math.max(0, col.offsetLeft - el.clientWidth / 2 + col.clientWidth / 2);
  }

  getTypeColor(type: string): string {
    return this.typeColors[type] || '#9E9E9E';
  }

  formatDate(dateStr: string): string {
    if (!dateStr) return '-';
    const d = new Date(dateStr);
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  getDay(dateStr: string): string {
    if (!dateStr) return '';
    return String(new Date(dateStr).getDate()).padStart(2, '0');
  }

  getMonth(dateStr: string): string {
    if (!dateStr) return '';
    return new Date(dateStr).toLocaleDateString('en', { month: 'short' }).toUpperCase();
  }

  getYear(dateStr: string): string {
    if (!dateStr) return '';
    return String(new Date(dateStr).getFullYear());
  }

  navigateToAddEvent(): void {
    this.router.navigate(['/events/new']);
  }

  navigateToAddHoliday(): void {
    this.router.navigate(['/events/new'], { queryParams: { holiday: 'true' } });
  }

  editEvent(event: SchoolEvent): void {
    this.router.navigate(['/events', event.eventId, 'edit']);
  }

  confirmDelete(event: SchoolEvent): void {
    this.selectedEvent = event;
    this.deleteDialogOpen = true;
  }

  cancelDelete(): void {
    this.deleteDialogOpen = false;
    this.selectedEvent = null;
  }

  deleteEvent(): void {
    if (!this.selectedEvent) return;
    const eventId = this.selectedEvent.eventId;
    this.deleteDialogOpen = false;
    this.selectedEvent = null;

    this.apiService.deleteEvent(eventId).subscribe({
      next: () => {
        this.snackBar.open('Event deleted successfully', 'Close', { duration: 3000 });
        this.loadEvents();
        this.loadHolidays();
      },
      error: (err) => {
        this.snackBar.open(err?.error?.message || 'Failed to delete event', 'Close', { duration: 3000 });
      },
    });
  }

  // ── Per-event SMS broadcast ─────────────────────────────────────

  /** Open the Send SMS dialog for one event. Pre-fills time from the
   *  event's startTime when present so the admin can hit Send for the
   *  common case without typing anything. */
  openSendSms(event: SchoolEvent): void {
    this.smsEvent = event;
    this.smsAudience = 'ALL_STUDENTS';
    this.smsClassId = '';
    this.smsSectionId = '';
    this.smsSections = [];
    const start = (event as any).startTime;
    const end = (event as any).endTime;
    this.smsTime = start
        ? (end && end !== start ? `${start} – ${end}` : start)
        : '';
    this.smsDialogOpen = true;
  }

  cancelSendSms(): void {
    this.smsDialogOpen = false;
    this.smsEvent = null;
  }

  sendEventSms(): void {
    const ev = this.smsEvent;
    if (!ev) return;
    if (!this.smsTime || !this.smsTime.trim()) {
      this.snackBar.open('Enter the event time.', 'Close', { duration: 2500 });
      return;
    }
    if (this.smsAudience === 'CLASS' && !this.smsClassId) {
      this.snackBar.open('Pick a class.', 'Close', { duration: 2500 });
      return;
    }
    this.smsSending = true;
    const dateLabel = this.formatEventDateForSms(ev);
    // Concatenate name + description into var1 so the single template
    // slot communicates both. "Annual Day · Cultural performances".
    const desc = (ev as any).description?.trim();
    const nameWithDesc = desc ? `${ev.title} · ${desc}` : ev.title;
    this.apiService.sendEventNoticeSms({
      audiences: [this.smsAudience as any],
      classId: this.smsAudience === 'CLASS' ? this.smsClassId : undefined,
      sectionId: this.smsAudience === 'CLASS' && this.smsSectionId ? this.smsSectionId : undefined,
      eventName: nameWithDesc,
      eventDate: dateLabel,
      eventTime: this.smsTime.trim(),
      eventId: ev.eventId,
    }).subscribe({
      next: (res) => {
        this.smsSending = false;
        const n = res?.data?.recipientCount ?? 0;
        this.snackBar.open(`Event SMS queued to ${n} recipient${n === 1 ? '' : 's'}.`,
          'Close', { duration: 3500 });
        this.cancelSendSms();
      },
      error: (err) => {
        this.smsSending = false;
        this.snackBar.open(err?.error?.message || 'Failed to send event SMS',
          'Close', { duration: 4000 });
      },
    });
  }

  /** Format the event's date(s) into a short string for the SMS var.
   *  Same-day events read "9 Jun"; ranges read "9 Jun – 11 Jun". */
  private formatEventDateForSms(ev: SchoolEvent): string {
    const start = ev.startDate ? new Date(ev.startDate) : null;
    const end = ev.endDate ? new Date(ev.endDate) : null;
    if (!start) return '';
    const fmt = (d: Date) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    if (!end || start.toDateString() === end.toDateString()) return fmt(start);
    return `${fmt(start)} – ${fmt(end)}`;
  }

  // ── Per-holiday SMS broadcast ───────────────────────────────────

  /** Open the Send SMS dialog for one holiday. Pre-fills the reason
   *  from the holiday's title + description so the common case is a
   *  one-click send. Mirrors the event SMS dialog so admin only has
   *  one mental model. */
  openSendHolidaySms(holiday: SchoolEvent): void {
    this.smsHoliday = holiday;
    this.smsHolidayAudience = 'ALL_STUDENTS';
    this.smsHolidayClassId = '';
    this.smsHolidaySectionId = '';
    this.smsHolidaySections = [];
    const desc = (holiday as any).description?.trim();
    this.smsHolidayReason = desc
        ? `${holiday.title} · ${desc}`
        : (holiday.title || '');
    // Auto-derive reopen as endDate+1 — admin can override before sending
    // (the common case: Saturday holiday → suggested Sunday is invalid, so
    // admin picks Monday).
    this.smsHolidayReopenDate = this.deriveReopenDate(holiday);
    this.smsHolidayDialogOpen = true;
  }

  cancelSendHolidaySms(): void {
    this.smsHolidayDialogOpen = false;
    this.smsHoliday = null;
  }

  sendHolidaySms(): void {
    const hol = this.smsHoliday;
    if (!hol) return;
    const reason = this.smsHolidayReason?.trim();
    if (!reason) {
      this.snackBar.open('Enter a reason for the holiday.', 'Close', { duration: 2500 });
      return;
    }
    if (!this.smsHolidayReopenDate) {
      this.snackBar.open('Pick the reopen date.', 'Close', { duration: 2500 });
      return;
    }
    if (this.smsHolidayAudience === 'CLASS' && !this.smsHolidayClassId) {
      this.snackBar.open('Pick a class.', 'Close', { duration: 2500 });
      return;
    }

    // DLT template body wants closure and reopen as "9 Jun 2026" style
    // strings. Single-day holidays render as one date; multi-day
    // holidays render as "17 Jul 2026 - 18 Jul 2026" so parents see
    // BOTH days closed (previously we sent only the start, so parents
    // thought the school reopened on the second day). reopen = the
    // admin-picked date (auto-suggested as endDate+1, but editable
    // for weekend collisions — Saturday holiday → Sunday is invalid,
    // admin picks Monday).
    const closureDateStr = this.formatHolidayClosureRange(hol);
    const reopenDateStr  = this.formatHolidayDateForSms(this.smsHolidayReopenDate);
    if (!closureDateStr || !reopenDateStr) {
      this.snackBar.open('Holiday dates are missing.', 'Close', { duration: 2500 });
      return;
    }

    this.smsHolidaySending = true;
    const req: SendHolidayNoticeRequest = {
      audiences: [this.smsHolidayAudience as any],
      classId: this.smsHolidayAudience === 'CLASS' ? this.smsHolidayClassId : undefined,
      sectionId: this.smsHolidayAudience === 'CLASS' && this.smsHolidaySectionId ? this.smsHolidaySectionId : undefined,
      closureDate: closureDateStr,
      reopenDate: reopenDateStr,
      reason,
    };
    this.apiService.sendHolidayNoticeSms(req).subscribe({
      next: (res) => {
        this.smsHolidaySending = false;
        const n = res?.data?.recipientCount ?? 0;
        this.snackBar.open(`Holiday SMS queued to ${n} recipient${n === 1 ? '' : 's'}.`,
          'Close', { duration: 3500 });
        this.cancelSendHolidaySms();
      },
      error: (err) => {
        this.smsHolidaySending = false;
        this.snackBar.open(err?.error?.message || 'Failed to send holiday SMS',
          'Close', { duration: 4000 });
      },
    });
  }

  /** Date AFTER the last holiday day — when school actually reopens.
   *  Single-day holidays reopen the next day; ranges reopen the day
   *  after endDate. Returns null when the holiday has no dates. */
  private deriveReopenDate(hol: SchoolEvent): Date | null {
    const baseStr = hol.endDate || hol.startDate;
    if (!baseStr) return null;
    const d = new Date(baseStr);
    if (isNaN(d.getTime())) return null;
    d.setDate(d.getDate() + 1);
    return d;
  }

  /** Format "9 May 2026" style date string used in the HOLIDAY_NOTICE
   *  DLT template body. Accepts a Date or ISO date string. */
  private formatHolidayDateForSms(d: Date | string | null | undefined): string {
    if (!d) return '';
    const dt = d instanceof Date ? d : new Date(d);
    if (isNaN(dt.getTime())) return '';
    return dt.toLocaleDateString('en-IN', {
      day: 'numeric', month: 'short', year: 'numeric',
    });
  }

  /** var1 renderer for a holiday closure — compact when the range
   *  is within a single month, expanded when it crosses months.
   *
   *  <ul>
   *    <li>Single-day: "17 Jul 2026"</li>
   *    <li>Same month + year: "17-18 Jul 2026" — saves 11 chars over
   *        the long form, which was pushing the total SMS body past
   *        the 160-char single-segment boundary and doubling the
   *        SMS credit cost.</li>
   *    <li>Cross-month or cross-year: "30 Jun 2026 - 2 Jul 2026"
   *        (falls back to the long form so nothing is ambiguous).</li>
   *  </ul>
   *
   *  All variants stay under the DLT 30-char per-variable cap. */
  private formatHolidayClosureRange(hol: SchoolEvent): string {
    if (!hol?.startDate) return '';
    const startDate = new Date(hol.startDate);
    if (isNaN(startDate.getTime())) return '';
    const startFull = this.formatHolidayDateForSms(startDate);

    if (!hol.endDate || hol.endDate === hol.startDate) return startFull;
    const endDate = new Date(hol.endDate);
    if (isNaN(endDate.getTime())) return startFull;
    const endFull = this.formatHolidayDateForSms(endDate);

    // Same month AND same year → "17-18 Jul 2026"
    if (startDate.getFullYear() === endDate.getFullYear()
        && startDate.getMonth() === endDate.getMonth()) {
      const startDay = startDate.getDate();
      const endDay = endDate.getDate();
      const monthYear = endDate.toLocaleDateString('en-IN',
          { month: 'short', year: 'numeric' });
      return `${startDay}-${endDay} ${monthYear}`;
    }

    return `${startFull} - ${endFull}`;
  }
}

// ── Student view: date helpers ─────────────────────────────────────────

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** "2026-06-10" → local 10 Jun 2026 (new Date() would read it as UTC). */
function parseDay(s: string | null | undefined): Date | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : startOfDay(d);
}

function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

function shortDay(d: Date): string {
  return `${DOW[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`;
}

function toItem(e: SchoolEvent, kind: 'event' | 'holiday', today: Date): EvItem | null {
  const start = parseDay(e.startDate);
  if (!start) return null;
  let end = parseDay(e.endDate) || start;
  if (end < start) end = start;
  const days = daysBetween(start, end) + 1;
  const state: EvItem['state'] = end < today ? 'past' : start <= today ? 'now' : 'soon';
  const diff = daysBetween(today, start);
  const type = kind === 'holiday' ? 'HOLIDAY' : (e.type || 'OTHER');

  let when: string;
  if (days === 1) when = `${DOW[start.getDay()]}, ${start.getDate()} ${MON[start.getMonth()]} ${start.getFullYear()}`;
  else if (start.getFullYear() === end.getFullYear()) when = `${shortDay(start)} – ${shortDay(end)} ${end.getFullYear()}`;
  else when = `${shortDay(start)} ${start.getFullYear()} – ${shortDay(end)} ${end.getFullYear()}`;

  let status: string;
  if (state === 'past') status = 'Over';
  else if (state === 'now') status = days > 1 && start < today ? 'On now' : 'Today';
  else if (diff === 1) status = 'Tomorrow';
  else if (diff <= 45) status = `In ${diff} days`;
  else { const m = Math.round(diff / 30); status = m <= 1 ? 'In a month' : `In ${m} months`; }

  return {
    e, kind, type, typeLabel: TYPE_LABEL[type] || 'Event', start, end, days, state, diff,
    day: String(start.getDate()).padStart(2, '0'), dow: DOW[start.getDay()], dowLong: DOW_LONG[start.getDay()],
    mon: MON[start.getMonth()], when, status, icon: TYPE_ICON[type] || 'event',
    digits: diff > 0 ? String(diff).split('') : [],
  };
}

/**
 * Year at a glance: one column per month of the chosen academic year (or,
 * for all years, from the first to the last month that has something), each
 * with its holidays and events, plus how far through the year today is.
 */
function buildYear(items: EvItem[], year: AcademicYear | null, today: Date, picked: number):
    { months: EvMonth[]; fill: number; doneText: string } {
  let first: Date | null, last: Date | null;
  if (year) {
    first = parseDay(year.startDate);
    last = parseDay(year.endDate);
  } else if (items.length) {
    const t = items.map(i => i.start.getTime());
    first = new Date(Math.min(...t));
    last = new Date(Math.max(...t));
  } else {
    first = last = null;
  }
  if (!first || !last || last < first) return { months: [], fill: 0, doneText: '' };

  const cols: { m: number; y: number }[] = [];
  for (let y = first.getFullYear(), m = first.getMonth(); y < last.getFullYear() || (y === last.getFullYear() && m <= last.getMonth()); ) {
    cols.push({ m, y });
    if (++m > 11) { m = 0; y++; }
  }
  const shown = cols.slice(-24);
  const nowKey = today.getFullYear() * 12 + today.getMonth();

  const months = shown.map(({ m, y }, idx): EvMonth => {
    const here = items.filter(i => i.start.getFullYear() === y && i.start.getMonth() === m)
      .sort((a, b) => a.start.getTime() - b.start.getTime());
    const key = y * 12 + m;
    const hols = here.filter(i => i.kind === 'holiday').length, evs = here.length - hols;
    const bits = [evs && `${evs} event${evs === 1 ? '' : 's'}`, hols && `${hols} holiday${hols === 1 ? '' : 's'}`].filter(Boolean);
    return {
      m, y, label: MON[m], yearTag: idx === 0 || m === 0 ? String(y) : '',
      state: key < nowKey ? 'past' : key === nowKey ? 'now' : 'future',
      picked: picked === m + 1,
      marks: here.slice(0, 4).map(i => ({ day: String(i.start.getDate()), type: i.type, kind: i.kind, title: `${i.e.title} · ${i.when}` })),
      more: Math.max(0, here.length - 4),
      aria: `${MON_LONG[m]} ${y}: ${bits.length ? bits.join(', ') : 'nothing planned'}`,
    };
  });

  // Track under the columns, filled up to today.
  const i = months.findIndex(mo => mo.state === 'now');
  const dim = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  let fill: number;
  if (i >= 0) fill = ((i + (today.getDate() - 0.5) / dim) / months.length) * 100;
  else fill = months.length && months[0].state === 'future' ? 0 : 100;

  let doneText = '';
  if (year) {
    if (today < first) doneText = `Starts ${first.getDate()} ${MON[first.getMonth()]}`;
    else if (today > last) doneText = 'Year over';
    else doneText = `${Math.round((daysBetween(first, today) / Math.max(1, daysBetween(first, last))) * 100)}% of the year done`;
  }
  return { months, fill: Math.round(fill * 10) / 10, doneText };
}

/** Coming up (soonest first) and already over (latest first), each grouped by month. */
function splitList(items: EvItem[], kind: 'event' | 'holiday'): EvList {
  const upcoming = items.filter(i => i.state !== 'past').sort((a, b) => a.start.getTime() - b.start.getTime());
  const past = items.filter(i => i.state === 'past').sort((a, b) => b.start.getTime() - a.start.getTime());
  return { upcoming: byMonth(upcoming, kind), past: byMonth(past, kind), upcomingCount: upcoming.length, pastCount: past.length };
}

function byMonth(items: EvItem[], kind: 'event' | 'holiday'): EvGroup[] {
  const out: EvGroup[] = [];
  for (const it of items) {
    const key = it.start.getFullYear() + '-' + it.start.getMonth();
    let g = out[out.length - 1];
    if (!g || g.key !== key) {
      g = { key, label: `${MON_LONG[it.start.getMonth()]} ${it.start.getFullYear()}`, count: '', items: [] };
      out.push(g);
    }
    g.items.push(it);
  }
  for (const g of out) {
    const n = g.items.length, word = kind === 'holiday' ? 'holiday' : 'event';
    g.count = `${n} ${word}${n === 1 ? '' : 's'}`;
  }
  return out;
}

