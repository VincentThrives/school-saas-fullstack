import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { firstValueFrom, forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import {
  AcademicYear, FeeOverview, FeeStructure, FeeTemplate, FeeTrendPoint, SchoolClass,
} from '../../../core/models';
import { DonutChartComponent } from '../../../shared/components/charts/donut-chart/donut-chart.component';
import { TrendChartComponent, TrendPoint } from '../../../shared/components/charts/trend-chart/trend-chart.component';
import { ConfirmDialogComponent } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { InrPipe } from '../../../shared/pipes/inr.pipe';
import { sortClassesByName } from '../../../shared/utils/class-sort';
import { downloadOrOpenBlob } from '../../../shared/utils/download';
import { inr, inrShort } from '../../../shared/utils/inr';
import { TemplateListComponent } from '../fee-templates/template-list/template-list.component';
import { receiptDate, rupees } from '../receipt/receipt-view';
import { contactLine, loadLogo, schoolForPdf } from '../shared/fee-pdf';
import { FeeLine, feeLines, hostelText } from '../shared/fee-heads';
import { shortYear } from '../shared/fee-status';
import { ClassFeeEditorComponent } from './class-fee-editor/class-fee-editor.component';

/** Fee of one class. Old data can hold several rows per class, which add up. */
interface ClassFee {
  rows: FeeStructure[];
  main: FeeStructure;
  amount: number;
  lines: FeeLine[];
  hasHeads: boolean;
}

@Component({
  selector: 'app-fee-structure',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterLink, MatIconModule, MatSelectModule, MatTooltipModule,
    MatProgressSpinnerModule, MatDialogModule, MatSnackBarModule,
    DonutChartComponent, TrendChartComponent, TemplateListComponent, InrPipe,
  ],
  templateUrl: './fee-structure.component.html',
  styleUrl: './fee-structure.component.scss',
})
export class FeeStructureComponent implements OnInit {
  academicYears: AcademicYear[] = [];
  yearId = '';
  view: 'classes' | 'templates' = 'classes';
  loading = true;
  loadError = '';

  classes: SchoolClass[] = [];
  structures: FeeStructure[] = [];
  templates: FeeTemplate[] = [];
  overview: FeeOverview | null = null;

  fees: Record<string, ClassFee> = {};
  headNames: string[] = [];
  lastUpdated: FeeStructure | null = null;
  templateUse: Record<string, string[]> = {};

  classId = '';
  trend: TrendPoint[] = [];
  downloading = false;

  readonly inr = inr;
  readonly inrShort = inrShort;

  constructor(private api: ApiService, private auth: AuthService, private dialog: MatDialog, private snack: MatSnackBar) {}

  ngOnInit(): void { this.start(); }

  /** Loads the years, then the current one. Also used to try again after a failure. */
  start(): void {
    this.loading = true;
    this.loadError = '';
    this.api.getAcademicYears().subscribe({
      next: res => {
        this.academicYears = res.data || [];
        const year = this.academicYears.find(y => y.academicYearId === this.yearId)
          ?? this.academicYears.find(y => y.current) ?? this.academicYears[0];
        this.yearId = year?.academicYearId ?? '';
        this.load();
      },
      error: err => this.fail(err),
    });
  }

  get selectedClass(): SchoolClass | undefined { return this.classes.find(c => c.classId === this.classId); }

  get fee(): ClassFee | undefined { return this.fees[this.classId]; }

  get classesWithFee(): number { return this.classes.filter(c => this.fees[c.classId]).length; }

  get annualTotal(): number { return (this.overview?.classes ?? []).reduce((sum, c) => sum + c.due, 0); }

  get billedStudents(): number { return (this.overview?.classes ?? []).reduce((sum, c) => sum + c.billedStudents, 0); }

  get classSummary() { return this.overview?.classes.find(c => c.classId === this.classId); }

  get trendYears(): number { return this.trend.filter(p => p.value !== null).length; }

  get hostel(): string { return this.fee ? hostelText(this.fee.main, inr) : ''; }

  onYearChange(): void {
    this.classId = '';
    this.load();
  }

  load(): void {
    if (!this.yearId) {
      this.loading = false;
      return;
    }
    this.loading = true;
    this.loadError = '';
    const year = this.yearId;
    forkJoin({
      classes: this.api.getClasses(year).pipe(map(r => r.data || [])),
      structures: this.api.getFeeStructures(year).pipe(map(r => r.data || [])),
      templates: this.api.getFeeTemplates().pipe(map(r => r.data || [])),
      overview: this.api.getFeeOverview(year).pipe(map(r => r.data), catchError(() => of(null))),
    }).subscribe({
      next: data => {
        if (year !== this.yearId) return;
        this.classes = sortClassesByName(data.classes);
        this.structures = data.structures;
        this.templates = data.templates;
        this.overview = data.overview;
        this.summarise();
        const keep = this.classes.some(c => c.classId === this.classId);
        this.selectClass(keep ? this.classId
          : (this.classes.find(c => this.fees[c.classId]) ?? this.classes[0])?.classId ?? '');
        this.loading = false;
      },
      error: err => this.fail(err),
    });
  }

  selectClass(classId: string): void {
    this.classId = classId;
    this.trend = [];
    if (!classId) return;
    this.api.getFeeTrend(this.yearId, classId).subscribe({
      next: res => { if (classId === this.classId) this.trend = (res.data || []).map(this.toPoint); },
      error: () => {},
    });
  }

  /** Opens the editor for one class, for a template, or blank. */
  openEditor(options: { classId?: string; template?: FeeTemplate } = {}): void {
    ClassFeeEditorComponent.open(this.dialog, {
      academicYearId: this.yearId,
      classes: this.classes,
      structures: this.structures,
      templates: this.templates,
      ...options,
    }).subscribe(saved => {
      if (!saved) {
        this.reloadTemplates(); // one may have been created from inside the editor
        return;
      }
      const count = saved.classIds.length;
      this.snack.open(`Fees saved for ${count} ${count === 1 ? 'class' : 'classes'}`, 'Close', { duration: 3000 });
      if (!saved.classIds.includes(this.classId)) this.classId = saved.classIds[0];
      this.view = 'classes';
      this.load();
    });
  }

  reloadTemplates(): void {
    this.api.getFeeTemplates().subscribe(res => this.templates = res.data || []);
  }

  removeFee(): void {
    const fee = this.fee;
    const name = this.selectedClass?.name;
    if (!fee) return;
    ConfirmDialogComponent.ask(this.dialog, {
      title: `Remove the fee for ${name}?`,
      message: `Students in ${name} will no longer owe ${inr(fee.amount)}. Payments already recorded stay in their history.`,
      confirmLabel: 'Remove fee',
      danger: true,
    }).subscribe(() => forkJoin(fee.rows.map(r => this.api.deleteFeeStructure(r.feeStructureId))).subscribe({
      next: () => {
        this.snack.open(`Fee removed for ${name}`, 'Close', { duration: 3000 });
        this.load();
      },
      error: err => {
        this.snack.open(err?.error?.message || 'Could not remove the fee', 'Close', { duration: 3500 });
        this.load();
      },
    }));
  }

  /** The selected class's fee as an A4 PDF, with the school letterhead. */
  async downloadFee(): Promise<void> {
    const fee = this.fee, cls = this.selectedClass;
    if (!fee || !cls || this.downloading) return;
    this.downloading = true;
    try {
      const profile = await firstValueFrom(this.api.getSettings()).then(res => (res as any)?.data?.profile || null, () => null);
      const school = schoolForPdf(profile, this.auth.currentSchoolInfo);
      const year = this.academicYears.find(y => y.academicYearId === this.yearId)?.label || '';
      // Loaded on first use, so the PDF library is not part of this page.
      const [{ buildFeeStructurePdf }, logo] = await Promise.all([import('./fee-structure-pdf'), loadLogo(school.logoUrl)]);
      const pdf = buildFeeStructurePdf({
        school: { ...school, contact: contactLine(school) },
        className: cls.name,
        year,
        heads: fee.lines.map(line => ({ label: line.label, amount: rupees(line.value) })),
        total: rupees(fee.amount),
        dueDate: fee.main.dueDate ? receiptDate(fee.main.dueDate) : '',
        hostel: fee.main.hostelEnabled ? `${hostelText(fee.main, rupees)} (hostel students only)` : '',
        note: (fee.main.description || '').trim(),
        generatedOn: receiptDate(new Date().toISOString().slice(0, 10)),
      }, logo);
      const name = [cls.name, year].filter(Boolean).join('-').replace(/[^\w-]+/g, '-');
      downloadOrOpenBlob(pdf.output('blob'), `fee-structure-${name}.pdf`);
    } catch (e) {
      console.error('Fee structure PDF failed', e);
      this.snack.open('Could not create the PDF. Please try again.', 'Close', { duration: 4000 });
    } finally {
      this.downloading = false;
    }
  }

  private fail(err: any): void {
    this.loading = false;
    this.loadError = err?.error?.message || 'Check your connection and try again.';
  }

  private summarise(): void {
    this.fees = {};
    for (const s of this.structures) {
      const rows = [...(this.fees[s.classId]?.rows ?? []), s];
      const amount = rows.reduce((sum, r) => sum + r.amount, 0);
      const hasHeads = rows.length === 1 && !!s.components?.length;
      this.fees[s.classId] = {
        rows, amount, hasHeads, main: rows[0],
        lines: feeLines(hasHeads ? s.components : undefined, amount),
      };
    }

    const names = new Map<string, string>();
    this.structures.forEach(s => s.components?.forEach(c => names.set(c.name.toLowerCase(), c.name)));
    this.headNames = [...names.values()];

    this.lastUpdated = this.structures.filter(s => s.updatedAt)
      .sort((a, b) => b.updatedAt!.localeCompare(a.updatedAt!))[0] ?? null;

    this.templateUse = {};
    for (const c of this.classes) {
      const templateId = this.fees[c.classId]?.main.templateId;
      if (templateId) (this.templateUse[templateId] ??= []).push(c.name);
    }
  }

  private toPoint(p: FeeTrendPoint): TrendPoint { return { label: shortYear(p.label), value: p.amount }; }
}
