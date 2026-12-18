import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { forkJoin, of } from 'rxjs';
import { map } from 'rxjs/operators';
import { ApiService } from '../../../core/services/api.service';
import {
  AcademicYear, FeeClassSummary, FeeOverview, FeeRosterRow, SchoolClass, YearlyFeeCollection,
} from '../../../core/models';
import { ColumnChartComponent, ColumnSeries } from '../../../shared/components/charts/column-chart/column-chart.component';
import { DonutChartComponent, DonutSegment } from '../../../shared/components/charts/donut-chart/donut-chart.component';
import { InrPipe } from '../../../shared/pipes/inr.pipe';
import { compareClassNames } from '../../../shared/utils/class-sort';
import { inr, inrShort } from '../../../shared/utils/inr';
import { percent, shortYear } from '../shared/fee-status';
import { ClassRosterComponent } from './class-roster/class-roster.component';
import { StudentPanelComponent } from './student-panel/student-panel.component';
import { StudentSearchComponent } from './student-search/student-search.component';

interface Totals {
  collected: number;
  due: number;
  pending: number;
  students: number;
  billed: number;
  paid: number;
  /** Paid some of the fee. */
  partial: number;
  /** Paid nothing yet. */
  notPaid: number;
  overdue: number;
}

interface ClassRow {
  summary: FeeClassSummary;
  collected: number;
  percent: number;
}

const COLLECTED = 'var(--nv-chart-1)';
// Gold against a neutral: orange would sit too close to gold here.
const PENDING = 'var(--nv-chart-muted)';

/** Fees Payment: collection summary, then a class's students, then one student in a side panel. */
@Component({
  selector: 'app-student-fees',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterLink, MatIconModule, MatSelectModule, MatTooltipModule,
    MatProgressSpinnerModule, MatDialogModule, MatSnackBarModule,
    ColumnChartComponent, DonutChartComponent, ClassRosterComponent, StudentSearchComponent, InrPipe,
  ],
  templateUrl: './student-fees.component.html',
  styleUrl: './student-fees.component.scss',
})
export class StudentFeesComponent implements OnInit {
  academicYears: AcademicYear[] = [];
  yearId = '';
  classId = '';
  /** Narrows the class's student list. The figures above it stay for the whole class. */
  sectionId = '';
  sections: { sectionId: string; name: string }[] = [];
  /** yyyy-MM, or empty for the whole year. Only changes the collected amounts. */
  month = '';
  period: 'monthly' | 'yearly' = 'monthly';
  loading = true;
  loadError = '';

  classes: SchoolClass[] = [];
  overview: FeeOverview | null = null;
  roster: FeeRosterRow[] | null = null;
  hostelOffered = false;

  totals: Totals | null = null;
  classRows: ClassRow[] = [];
  growth: number | null = null;
  chartLabels: string[] = [];
  chartSeries: ColumnSeries[] = [];
  statusSegments: DonutSegment[] = [];

  readonly inr = inr;
  readonly inrShort = inrShort;
  readonly count = (n: number) => `${n} ${n === 1 ? 'student' : 'students'}`;
  readonly percent = percent;

  constructor(
    private api: ApiService,
    private route: ActivatedRoute,
    private dialog: MatDialog,
    private snack: MatSnackBar,
  ) {}

  ngOnInit(): void {
    this.classId = this.route.snapshot.queryParamMap.get('class') ?? '';
    this.start();
  }

  /** Loads the years, then the wanted one. Also used to try again after a failure. */
  start(): void {
    const wanted = this.route.snapshot.queryParamMap.get('year');
    this.loading = true;
    this.loadError = '';
    this.api.getAcademicYears().subscribe({
      next: res => {
        this.academicYears = res.data || [];
        const year = this.academicYears.find(y => y.academicYearId === (this.yearId || wanted))
          ?? this.academicYears.find(y => y.current) ?? this.academicYears[0];
        this.yearId = year?.academicYearId ?? '';
        this.load();
      },
      error: err => this.fail(err),
    });
  }

  get monthLabel(): string { return this.overview?.months.find(m => m.key === this.month)?.label ?? ''; }

  get className(): string { return this.overview?.classes.find(c => c.classId === this.classId)?.className ?? ''; }

  get sectionName(): string { return this.sections.find(s => s.sectionId === this.sectionId)?.name ?? ''; }

  get classesWithoutFee(): number { return this.classRows.filter(r => !r.summary.billedStudents && r.summary.students).length; }

  /** First few classes that have fees, for the side chart. The table below lists all of them. */
  get topClasses(): ClassRow[] { return this.classRows.filter(r => r.summary.billedStudents).slice(0, 6); }

  onYearChange(): void {
    this.classId = '';
    this.sectionId = '';
    this.month = '';
    this.overview = null;
    this.load();
  }

  onClassChange(): void {
    this.roster = null;
    this.sectionId = '';
    this.listSections();
    this.summarise();
    if (this.classId) this.loadRoster();
    this.refreshChart();
  }

  selectClass(classId: string): void {
    this.classId = classId;
    this.onClassChange();
  }

  setPeriod(period: 'monthly' | 'yearly'): void {
    this.period = period;
    this.refreshChart();
  }

  /** Reloads every figure on the page. Also runs after a payment, so nothing goes stale. */
  load(): void {
    if (!this.yearId) {
      this.loading = false;
      return;
    }
    const year = this.yearId;
    this.loading = true;
    this.loadError = '';
    forkJoin({
      overview: this.api.getFeeOverview(year).pipe(map(r => r.data)),
      classes: this.classes[0]?.academicYearId === year
        ? of(this.classes)
        : this.api.getClasses(year).pipe(map(r => r.data || [])),
    }).subscribe({
      next: ({ overview, classes }) => {
        if (year !== this.yearId) return;
        overview.classes.sort((a, b) => compareClassNames(a.className, b.className));
        this.overview = overview;
        this.classes = classes;
        if (!overview.classes.some(c => c.classId === this.classId)) this.classId = '';
        this.listSections();
        if (!this.sections.some(s => s.sectionId === this.sectionId)) this.sectionId = '';
        this.summarise();
        this.refreshChart();
        if (this.classId) this.loadRoster();
        this.loading = false;
      },
      error: err => this.fail(err),
    });
  }

  openStudent(studentId: string): void {
    const ref = StudentPanelComponent.open(this.dialog, { studentId, academicYearId: this.yearId });
    ref.componentInstance.changed.subscribe(() => this.load());
  }

  private fail(err: any): void {
    this.loading = false;
    this.loadError = err?.error?.message || 'Check your connection and try again.';
  }

  private listSections(): void {
    const sections = this.classes.find(c => c.classId === this.classId)?.sections ?? [];
    this.sections = sections
      .map(s => ({ sectionId: s.sectionId, name: s.name }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  }

  private loadRoster(): void {
    const { yearId, classId } = this;
    forkJoin({
      rows: this.api.getFeeRoster(yearId, classId),
      structures: this.api.getFeeStructures(yearId, classId),
    }).subscribe({
      next: ({ rows, structures }) => {
        if (classId !== this.classId || yearId !== this.yearId) return;
        this.hostelOffered = (structures.data || []).some(s => s.hostelEnabled);
        this.roster = rows.data || [];
      },
      error: err => {
        if (classId !== this.classId) return;
        this.roster = [];
        this.snack.open(err?.error?.message || 'Could not load the students', 'Close', { duration: 3500 });
      },
    });
  }

  summarise(): void {
    const all = this.overview?.classes ?? [];
    const scope = this.classId ? all.filter(c => c.classId === this.classId) : all;
    const sum = (pick: (c: FeeClassSummary) => number) => scope.reduce((total, c) => total + pick(c), 0);

    this.totals = {
      collected: sum(c => this.collectedIn(c)),
      due: sum(c => c.due),
      pending: sum(c => c.pending),
      students: sum(c => c.students),
      billed: sum(c => c.billedStudents),
      paid: sum(c => c.paidStudents),
      partial: sum(c => c.partialStudents),
      notPaid: sum(c => c.pendingStudents - c.partialStudents),
      overdue: sum(c => c.overdueStudents),
    };
    this.classRows = scope.map(c => ({ summary: c, collected: this.collectedIn(c), percent: percent(c.collected, c.due) }));

    const lastYear = sum(c => c.lastYearCollectedToDate ?? 0);
    this.growth = !this.month && lastYear > 0
      ? Math.round(((this.totals.collected - lastYear) / lastYear) * 100) : null;

    this.statusSegments = [
      { label: 'Paid', value: this.totals.paid, color: 'var(--nv-green)' },
      { label: 'Partly paid', value: this.totals.partial, color: 'var(--nv-amber)' },
      { label: 'Not paid', value: this.totals.notPaid, color: 'var(--nv-unpaid)' },
    ];
  }

  private collectedIn(c: FeeClassSummary): number {
    return this.month ? c.collectedByMonth[this.month] ?? 0 : c.collected;
  }

  private refreshChart(): void {
    if (this.period === 'monthly') {
      this.showMonths();
      return;
    }
    const { yearId, classId } = this;
    this.api.getYearlyFeeCollection(yearId, classId || undefined).subscribe({
      next: res => {
        if (this.period === 'yearly' && yearId === this.yearId && classId === this.classId) this.showYears(res.data || []);
      },
      error: err => this.snack.open(err?.error?.message || 'Could not load the yearly figures', 'Close', { duration: 3500 }),
    });
  }

  /** Collections only: next to the whole pending balance, one month's amount is too small to read. */
  private showMonths(): void {
    const months = this.overview?.months ?? [];
    const scope = this.classRows.map(r => r.summary);
    this.chartLabels = months.map(m => m.label);
    this.chartSeries = [{
      name: 'Collected in the month', color: COLLECTED,
      values: months.map(m => scope.reduce((sum, c) => sum + (c.collectedByMonth[m.key] ?? 0), 0)),
    }];
  }

  private showYears(years: YearlyFeeCollection[]): void {
    this.chartLabels = years.map(y => shortYear(y.label));
    this.chartSeries = [
      { name: 'Collected', color: COLLECTED, values: years.map(y => y.collected) },
      { name: 'Pending', color: PENDING, values: years.map(y => y.pending) },
    ];
  }
}
