import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatSelectModule } from '@angular/material/select';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatNativeDateModule, provideNativeDateAdapter } from '@angular/material/core';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { SchoolClass, AcademicYear, UserRole } from '../../../core/models';
import { hueFor } from '../../students/student-format';

interface StudentReport {
  studentId: string;
  studentName: string;
  rollNumber: string;
  present: number;
  absent: number;
  late: number;
  total: number;
  percentage: number;
}

interface SubjectReport {
  subjectId: string;
  subjectName: string;
  present: number;
  absent: number;
  late: number;
  totalDays: number;
  presentPercent: number;
}

interface StudentSubjectReport extends StudentReport {
  subjectId: string;
  subjectName: string;
}

/** Attendance bands, the same cut-offs the old report coloured by. */
export type Band = 'great' | 'ok' | 'low' | 'poor';
type SortKey = 'roll' | 'name' | 'low' | 'high';
type RangeKey = 'month' | 'last-month' | 'week' | 'year';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

@Component({
  selector: 'app-attendance-report',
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
  ],
  providers: [provideNativeDateAdapter()],
  templateUrl: './attendance-report.component.html',
  styleUrl: './attendance-report.component.scss',
})
export class AttendanceReportComponent implements OnInit {
  academicYears: AcademicYear[] = [];
  selectedAcademicYearId = '';
  classes: SchoolClass[] = [];
  sections: { name: string; capacity: number; sectionId: string }[] = [];
  selectedClassId = '';
  selectedSectionId = '';
  /** yyyy-MM-dd, as the report endpoint wants them. */
  startDate = '';
  endDate = '';
  isLoading = false;
  reportLoaded = false;
  attendanceMode = 'DAY_WISE'; // from super admin config

  // Day-wise
  dayWiseReports: StudentReport[] = [];

  // Period/Subject-wise
  subjectSummaries: SubjectReport[] = [];
  periodDetails: StudentSubjectReport[] = [];
  filteredPeriodDetails: StudentSubjectReport[] = [];
  selectedSubjectFilter = '';

  totalStudents = 0;
  totalDayRecords = 0;
  totalPeriodRecords = 0;
  hasDayWise = false;
  hasPeriodWise = false;

  /** What the report on screen was made for (the pickers can move on). */
  shownTitle = '';
  shownRange = '';

  // Finding and ordering students
  search = '';
  sortBy: SortKey = 'roll';
  bandFilter: Band | '' = '';

  readonly today = this.startOfDay(new Date());
  readonly bands: { key: Band; label: string }[] = [
    { key: 'great', label: '90% and above' },
    { key: 'ok', label: '75–89%' },
    { key: 'low', label: '60–74%' },
    { key: 'poor', label: 'Below 60%' },
  ];
  readonly ranges: { key: RangeKey; label: string }[] = [
    { key: 'month', label: 'This month' },
    { key: 'last-month', label: 'Last month' },
    { key: 'week', label: 'Last 7 days' },
    { key: 'year', label: 'Since year start' },
  ];

  /** Class and section from the address, applied once the classes load. */
  private wanted: { classId: string; sectionId: string } | null = null;
  /** A teacher's own sections ("classId|sectionId"), class-teacher ones first. */
  private mine: string[] = [];
  /** Only the newest report request may fill the page. */
  private request = 0;

  constructor(
    private api: ApiService,
    private auth: AuthService,
    private snackBar: MatSnackBar,
    private route: ActivatedRoute,
    private router: Router,
  ) {
    const now = new Date();
    this.startDate = this.iso(new Date(now.getFullYear(), now.getMonth(), 1));
    this.endDate = this.iso(now);
  }

  ngOnInit(): void {
    // A report link or a refresh keeps the class, section and dates.
    const q = this.route.snapshot.queryParamMap;
    const from = q.get('from'), to = q.get('to');
    if (from && to && this.parse(from) && this.parse(to) && from <= to) {
      this.startDate = from;
      this.endDate = to;
    }
    if (q.get('classId') && q.get('sectionId')) {
      this.wanted = { classId: q.get('classId')!, sectionId: q.get('sectionId')! };
    }

    // A teacher opens on their own class; everyone else on the first class.
    const isTeacher = this.auth.currentRole === UserRole.TEACHER;
    forkJoin({
      years: this.api.getAcademicYears().pipe(catchError(() => of(null))),
      mine: isTeacher ? this.api.getMyTeacherAssignments().pipe(catchError(() => of(null))) : of(null),
    }).subscribe(({ years, mine }) => {
      const rows = ((mine as any)?.data || []) as any[];
      const key = (r: any) => `${r.classId}|${r.sectionId}`;
      const isClassTeacher = (r: any) => Array.isArray(r?.roles) && r.roles.includes('CLASS_TEACHER');
      this.mine = [...rows.filter(isClassTeacher).map(key), ...rows.filter(r => !isClassTeacher(r)).map(key)];

      this.academicYears = (years as any)?.data || [];
      const current = this.academicYears.find((y) => y.current);
      if (current) {
        this.selectedAcademicYearId = current.academicYearId;
        this.loadClasses();
      }
    });
    this.api.getAttendanceMode().subscribe({
      next: (res) => {
        this.attendanceMode = res.data?.mode || 'DAY_WISE';
      },
    });
  }

  get isDayWiseMode(): boolean { return this.attendanceMode === 'DAY_WISE'; }
  get isSubjectWiseMode(): boolean { return this.attendanceMode === 'SUBJECT_WISE'; }

  onAcademicYearChange(): void {
    this.selectedClassId = '';
    this.selectedSectionId = '';
    this.sections = [];
    this.classes = [];
    this.reportLoaded = false;
    if (this.selectedAcademicYearId) {
      this.loadClasses();
    }
  }

  /** Loads the year's classes, picks one and shows its report. */
  loadClasses(): void {
    this.api.getClasses(this.selectedAcademicYearId).subscribe({
      next: (res) => {
        this.classes = Array.isArray(res.data) ? res.data : [];
        const w = this.wanted;
        this.wanted = null;
        const keys = this.classes.flatMap(c => (c.sections || []).map(sec => `${c.classId}|${sec.sectionId}`));
        const pick = (w && keys.find(k => k === `${w.classId}|${w.sectionId}`))
          || this.mine.find(k => keys.includes(k))
          || keys[0];
        if (pick) this.setClassKey(pick);
      },
    });
  }

  /** Picks a class and section by "classId|sectionId" and shows the report. */
  setClassKey(key: string): void {
    const [classId, sectionId] = (key || '').split('|');
    const cls = this.classes.find(c => c.classId === classId);
    if (!cls || !sectionId) return;
    this.selectedClassId = classId;
    this.sections = cls.sections || [];
    this.selectedSectionId = sectionId;
    this.loadReport();
  }

  /** A new class starts on its first section, so a report shows straight away. */
  onClassChange(): void {
    const cls = this.classes.find(c => c.classId === this.selectedClassId);
    this.sections = cls?.sections || [];
    this.selectedSectionId = this.sections[0]?.sectionId || '';
    if (this.selectedSectionId) this.loadReport();
    else this.reportLoaded = false;
  }

  onSectionChange(): void {
    if (this.selectedSectionId) this.loadReport();
  }

  /** Classes that have sections, for the picker. */
  get pickableClasses(): SchoolClass[] {
    return this.classes.filter(c => (c.sections || []).length > 0);
  }

  loadReport(): void {
    if (!this.selectedAcademicYearId) {
      this.snackBar.open('Please select an academic year', 'Close', { duration: 3000 });
      return;
    }
    if (!this.selectedClassId || !this.selectedSectionId) {
      this.snackBar.open('Please select class and section', 'Close', { duration: 3000 });
      return;
    }
    if (!this.startDate || !this.endDate) {
      this.snackBar.open('Please select date range', 'Close', { duration: 3000 });
      return;
    }
    if (this.startDate > this.endDate) {
      this.snackBar.open('The From date is after the To date', 'Close', { duration: 3000 });
      return;
    }

    // The last report stays on screen, dimmed, until the new one arrives.
    this.isLoading = true;
    this.syncUrl();
    const classId = this.selectedClassId, sectionId = this.selectedSectionId;
    const from = this.startDate, to = this.endDate;
    const request = ++this.request;

    // The report and the names come together, so the list never shows ids first.
    forkJoin({
      report: this.api.getBatchAttendanceReport(classId, sectionId, from, to),
      students: this.api.getStudents(0, 200, { classId, sectionId }).pipe(catchError(() => of(null))),
    }).subscribe({
      next: ({ report, students }) => {
        if (request !== this.request) return;
        if (report.success && report.data) {
          this.processReport(report.data, (students as any)?.data?.content || []);
          this.shownTitle = this.scopeTitle;
          this.shownRange = this.rangeText(from, to);
          this.reportLoaded = true;
        } else {
          this.reportLoaded = false;
          this.snackBar.open('No attendance data found', 'Close', { duration: 3000 });
        }
        this.isLoading = false;
      },
      error: (err) => {
        if (request !== this.request) return;
        this.isLoading = false;
        this.reportLoaded = false;
        this.snackBar.open(err?.error?.message || 'Failed to load report', 'Close', { duration: 3000 });
      },
    });
  }

  private processReport(data: any, students: any[]): void {
    this.totalStudents = data.totalStudents || 0;
    this.totalDayRecords = data.totalDayRecords || 0;
    this.totalPeriodRecords = data.totalPeriodRecords || 0;
    this.hasDayWise = this.totalDayRecords > 0;
    this.hasPeriodWise = this.totalPeriodRecords > 0;

    const byId: Record<string, any> = {};
    students.forEach((st: any) => { byId[st.studentId] = st; });
    const who = (id: string) => {
      const st = byId[id];
      if (!st) return { studentName: id, rollNumber: '-' };
      return {
        studentName: st.firstName ? `${st.firstName} ${st.lastName || ''}`.trim() : `Student ${st.admissionNumber || ''}`,
        rollNumber: st.rollNumber || st.admissionNumber || '-',
      };
    };

    // Day-wise
    this.dayWiseReports = (data.dayWiseStudents || []).map((s: any) => ({
      studentId: s.studentId,
      ...who(s.studentId),
      present: s.present || 0,
      absent: s.absent || 0,
      late: s.late || 0,
      total: s.totalDays || 0,
      percentage: s.percentage || 0,
    }));

    // Subject summaries
    this.subjectSummaries = (data.subjectSummaries || []).map((s: any) => ({
      subjectId: s.subjectId,
      subjectName: s.subjectName || s.subjectId,
      present: s.present || 0,
      absent: s.absent || 0,
      late: s.late || 0,
      totalDays: s.totalDays || 0,
      presentPercent: s.presentPercent || 0,
    }));

    // Period details
    this.periodDetails = (data.periodWiseDetails || []).map((d: any) => ({
      studentId: d.studentId,
      ...who(d.studentId),
      subjectId: d.subjectId,
      subjectName: d.subjectName || d.subjectId,
      present: d.present || 0,
      absent: d.absent || 0,
      late: d.late || 0,
      total: d.totalDays || 0,
      percentage: d.percentage || 0,
    }));
    this.selectedSubjectFilter = '';
    this.bandFilter = '';
    this.search = '';
    this.applySubjectFilter();
  }

  onSubjectFilterChange(): void {
    this.bandFilter = '';
    this.applySubjectFilter();
  }

  setSubject(subjectId: string): void {
    this.selectedSubjectFilter = subjectId;
    this.onSubjectFilterChange();
  }

  private applySubjectFilter(): void {
    if (this.selectedSubjectFilter) {
      this.filteredPeriodDetails = this.periodDetails.filter(r => r.subjectId === this.selectedSubjectFilter);
    } else {
      this.filteredPeriodDetails = [...this.periodDetails];
    }
  }

  // ── What the report shows ──────────────────────────────────────────────

  /** Day-wise or subject-wise data exists for the school's mode. */
  get hasData(): boolean {
    return (this.isDayWiseMode && this.hasDayWise) || (this.isSubjectWiseMode && this.hasPeriodWise);
  }

  /** The rows the summary describes: every student (or student–subject pair). */
  get baseRows(): StudentReport[] {
    return this.isSubjectWiseMode ? this.filteredPeriodDetails : this.dayWiseReports;
  }

  /** The rows in the list after search, band and sort. */
  get visibleRows(): StudentReport[] {
    const q = this.search.trim().toLowerCase();
    const rows = this.baseRows.filter(r =>
      (!this.bandFilter || this.bandOf(r.percentage) === this.bandFilter) &&
      (!q || r.studentName.toLowerCase().includes(q) || String(r.rollNumber).toLowerCase().includes(q)));
    const byRoll = (a: StudentReport, b: StudentReport) =>
      String(a.rollNumber).localeCompare(String(b.rollNumber), undefined, { numeric: true });
    switch (this.sortBy) {
      case 'name': return rows.sort((a, b) => a.studentName.localeCompare(b.studentName) || byRoll(a, b));
      case 'low': return rows.sort((a, b) => a.percentage - b.percentage || byRoll(a, b));
      case 'high': return rows.sort((a, b) => b.percentage - a.percentage || byRoll(a, b));
      default: return rows.sort(byRoll);
    }
  }

  /** Present days out of all marked days, for everyone in the summary. */
  get classAverage(): number {
    if (this.isSubjectWiseMode) {
      const subs = this.selectedSubjectFilter
        ? this.subjectSummaries.filter(s => s.subjectId === this.selectedSubjectFilter)
        : this.subjectSummaries;
      if (subs.length === 1) return subs[0].presentPercent;
      const total = subs.reduce((n, s) => n + s.totalDays, 0);
      return total ? Math.round(subs.reduce((n, s) => n + s.present, 0) * 1000 / total) / 10 : 0;
    }
    const total = this.dayWiseReports.reduce((n, r) => n + r.total, 0);
    return total ? Math.round(this.dayWiseReports.reduce((n, r) => n + r.present, 0) * 1000 / total) / 10 : 0;
  }

  get sums(): { absent: number; late: number } {
    return this.baseRows.reduce((t, r) => ({ absent: t.absent + r.absent, late: t.late + r.late }), { absent: 0, late: 0 });
  }

  bandOf(pct: number): Band {
    if (pct >= 90) return 'great';
    if (pct >= 75) return 'ok';
    if (pct >= 60) return 'low';
    return 'poor';
  }

  bandCount(band: Band): number {
    return this.baseRows.filter(r => this.bandOf(r.percentage) === band).length;
  }

  /** Width of a band in the class bar, as a share of all rows. */
  bandShare(band: Band): number {
    const n = this.baseRows.length;
    return n ? (this.bandCount(band) / n) * 100 : 0;
  }

  setBand(band: Band): void {
    this.bandFilter = this.bandFilter === band ? '' : band;
  }

  bandLabel(band: Band | ''): string {
    return this.bands.find(b => b.key === band)?.label || '';
  }

  /** What the summary counts: students, or student–subject pairs. */
  get rowNoun(): string {
    return this.isSubjectWiseMode && !this.selectedSubjectFilter ? 'entries' : 'students';
  }

  /** Width of one part of a student's bar. */
  share(n: number, r: StudentReport): number {
    return r.total ? (n / r.total) * 100 : 0;
  }

  /** Marked days that are neither present, absent nor late (half-day and the like). */
  otherOf(r: StudentReport): number {
    return Math.max(0, r.total - r.present - r.absent - r.late);
  }

  trackRow = (_: number, r: StudentReport) => r.studentId + '|' + ((r as StudentSubjectReport).subjectId || '');

  hueOf(r: StudentReport): string {
    return hueFor(r.studentName || r.studentId);
  }

  initialOf(r: StudentReport): string {
    return r.studentName && r.studentName !== r.studentId ? r.studentName.charAt(0).toUpperCase() : '?';
  }

  subjectNameOf(id: string): string {
    return this.subjectSummaries.find(s => s.subjectId === id)?.subjectName || '';
  }

  /** The class bar in words, for screen readers. */
  get distLabel(): string {
    return this.bands.map(b => `${this.bandCount(b.key)} ${this.rowNoun} at ${b.label}`).join(', ');
  }

  // ── Dates ─────────────────────────────────────────────────────────────

  // The date boxes need the same Date object until the day changes: a new
  // one on every check makes the date input update itself in a loop.
  private dates = new Map<string, Date | null>();
  get fromDate(): Date | null { return this.dateOf(this.startDate); }
  get toDate(): Date | null { return this.dateOf(this.endDate); }

  private dateOf(s: string): Date | null {
    if (!this.dates.has(s)) this.dates.set(s, this.parse(s));
    return this.dates.get(s) ?? null;
  }

  setFrom(d: Date | null): void {
    if (!d) return;
    this.startDate = this.iso(d);
    if (this.endDate && this.startDate > this.endDate) this.endDate = this.startDate;
    this.autoLoad();
  }

  setTo(d: Date | null): void {
    if (!d) return;
    this.endDate = this.iso(d);
    if (this.startDate && this.startDate > this.endDate) this.startDate = this.endDate;
    this.autoLoad();
  }

  /** A quick range: sets both dates and shows the report if a class is picked. */
  setRange(key: RangeKey): void {
    const r = this.rangeFor(key);
    if (!r) return;
    this.startDate = r.from;
    this.endDate = r.to;
    this.autoLoad();
  }

  isRange(key: RangeKey): boolean {
    const r = this.rangeFor(key);
    return !!r && r.from === this.startDate && r.to === this.endDate;
  }

  /** "Since year start" needs the year's start date. */
  canRange(key: RangeKey): boolean {
    return !!this.rangeFor(key);
  }

  private rangeFor(key: RangeKey): { from: string; to: string } | null {
    const t = this.today;
    switch (key) {
      case 'month': return { from: this.iso(new Date(t.getFullYear(), t.getMonth(), 1)), to: this.iso(t) };
      case 'last-month': return {
        from: this.iso(new Date(t.getFullYear(), t.getMonth() - 1, 1)),
        to: this.iso(new Date(t.getFullYear(), t.getMonth(), 0)),
      };
      case 'week': return { from: this.iso(new Date(t.getFullYear(), t.getMonth(), t.getDate() - 6)), to: this.iso(t) };
      case 'year': {
        const y = this.academicYears.find(a => a.academicYearId === this.selectedAcademicYearId) as any;
        const start = this.parse(y?.startDate);
        if (!start) return null;
        const endOfYear = this.parse(y?.endDate);
        const end = endOfYear && endOfYear < t ? endOfYear : t;
        return start <= end ? { from: this.iso(start), to: this.iso(end) } : null;
      }
    }
  }

  private autoLoad(): void {
    if (this.selectedAcademicYearId && this.selectedClassId && this.selectedSectionId) this.loadReport();
    else this.reportLoaded = false;
  }

  /** "1 Dec – 27 Dec 2026", or one date. */
  rangeText(from = this.startDate, to = this.endDate): string {
    const a = this.parse(from), b = this.parse(to);
    if (!a || !b) return '';
    const day = (d: Date, year: boolean) => `${d.getDate()} ${MONTHS[d.getMonth()]}${year ? ' ' + d.getFullYear() : ''}`;
    if (from === to) return day(b, true);
    return `${day(a, a.getFullYear() !== b.getFullYear())} – ${day(b, true)}`;
  }

  dayText(d: Date | null): string {
    return d ? `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}` : 'Pick';
  }

  get scopeTitle(): string {
    const cls = this.classes.find(c => c.classId === this.selectedClassId);
    const sec = this.sections.find(s => s.sectionId === this.selectedSectionId);
    return cls && sec ? `${cls.name} — ${sec.name}` : '';
  }

  private syncUrl(): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { classId: this.selectedClassId, sectionId: this.selectedSectionId, from: this.startDate, to: this.endDate },
      replaceUrl: true,
    });
  }

  private startOfDay(d: Date): Date {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  /** Local calendar date as yyyy-MM-dd (no time-zone shift). */
  private iso(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  private parse(s: string | undefined | null): Date | null {
    const m = (s || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3]);
    return isNaN(d.getTime()) ? null : d;
  }
}
