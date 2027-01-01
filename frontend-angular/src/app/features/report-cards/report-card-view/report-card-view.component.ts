import { Component, OnInit } from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom, forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { downloadOrOpenBlob } from '../../../shared/utils/download';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { loadLogo, PdfLogo, schoolForPdf } from '../../fees/shared/fee-pdf';
import {
  examPdfName, finalPdfName, staffExamPdf, staffFinalPdf, StaffPdfContext,
} from '../shared/staff-report-card-pdf';

/** Colour band for a mark, a percentage or a grade. */
type Tone = 'top' | 'good' | 'mid' | 'low' | 'absent' | 'none';

/** A subject's result in one exam of the scheme ("done": marks in, no pass mark to judge by). */
type SubjectResult = 'pass' | 'fail' | 'absent' | 'pending' | 'notsched' | 'done';

/**
 * One student's report card, for teachers and the admin: the result for one
 * exam (By Exam), or the whole year's weighted result (Final Report) when the
 * class has an exam scheme.
 */
@Component({
  selector: 'app-report-card-view',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    MatTooltipModule,
  ],
  templateUrl: './report-card-view.component.html',
  styleUrl: './report-card-view.component.scss',
})
export class ReportCardViewComponent implements OnInit {
  reportCard: any = null;

  /** Share of the maximum for one subject. 0 for Absent and Not held (max 0). */
  pct(mark: any): number {
    if (!mark || !mark.maxMarks) return 0;
    const p = (mark.marksObtained / mark.maxMarks) * 100;
    return Math.max(0, Math.min(100, Math.round(p)));
  }

  /** Subject colour: a failed subject is red whatever its percentage. */
  markTone(mark: any): Tone {
    if (!mark || mark.notScheduled) return 'none';
    if (mark.absent) return 'absent';
    if (mark.passed === false) return 'low';
    return this.pctTone(this.pct(mark));
  }

  pctTone(p: number): Tone {
    const n = Number(p) || 0;
    if (n >= 80) return 'top';
    if (n >= 60) return 'good';
    if (n >= 35) return 'mid';
    return 'low';
  }

  gradeTone(grade: string): Tone {
    if (!grade || /^[-–—\s]+$/.test(grade)) return 'none';
    const g = grade.toUpperCase();
    if (g === 'A+' || g === 'A') return 'top';
    if (g === 'B+' || g === 'B') return 'good';
    if (g === 'F' || g === 'E') return 'low';
    return g ? 'mid' : 'none';
  }

  /** Short subject label: initials for two words (SS), else three letters (MAT). */
  abbr(name: string): string {
    const words = (name || '').trim().split(/\s+/).filter(Boolean);
    if (words.length > 1) return words.map(w => w.charAt(0)).join('').slice(0, 3).toUpperCase();
    return (words[0] || '?').slice(0, 3).toUpperCase();
  }

  initialOf(name: string): string {
    return (name || 'S').trim().charAt(0).toUpperCase();
  }

  /** Bar width for a percentage, kept inside 0 to 100. */
  clamp(p: any): number {
    const n = Number(p) || 0;
    return Math.max(0, Math.min(100, n));
  }

  /** Step state for the scheme timeline. */
  slotStep(status: string): 'done' | 'now' | 'wait' {
    switch ((status || '').toUpperCase()) {
      case 'COMPLETED': return 'done';
      case 'IN_PROGRESS': return 'now';
      default: return 'wait';
    }
  }

  /** Status words for people, not codes: IN_PROGRESS becomes "In progress". */
  statusText(status: string): string {
    const s = (status || '').replace(/_/g, ' ').toLowerCase();
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
  }

  /** One subject's marks in one exam of the scheme, for the rollup table. */
  cellFor(row: any, slotKey: string): any | null {
    return (row?.perSlot || []).find((c: any) => c?.slotKey === slotKey) || null;
  }

  /**
   * Result of one subject in one exam of the scheme. "Completed" only says
   * the marks are in, so for those we work out pass or fail from the
   * percentage scored against the scheme's pass percentage (the "Pass at X%"
   * of the Final): the same rule the server uses for the subject totals and
   * the Grand Total.
   *
   * The row's own `passed` flag is not used: the server compares the marks,
   * out of the paper's real max, with the scheme's pass mark, which is set
   * against the scheme's planned max. When the two differ (paper out of 20,
   * pass mark 18 of a planned 50) a 12/20 comes back as failed.
   */
  subjectResult(s: any): SubjectResult {
    switch ((s?.status || '').toUpperCase()) {
      case 'ABSENT': return 'absent';
      case 'PENDING': return 'pending';
      case 'NOT_SCHEDULED': return 'notsched';
    }
    if (s?.rawObtained == null) return 'pending';
    const passPct = Number(this.finalCard?.scheme?.passingPercent);
    const pct = this.subjectScore(s);
    if (!passPct || pct == null) return 'done';
    return pct < passPct ? 'fail' : 'pass';
  }

  /** Percentage scored in the paper itself, or null with no max. */
  private subjectScore(s: any): number | null {
    const max = Number(s?.rawMax);
    return max > 0 ? (Number(s.rawObtained) / max) * 100 : null;
  }

  resultText(r: SubjectResult): string {
    return { pass: 'Passed', fail: 'Failed', absent: 'Absent', pending: 'Pending', notsched: 'Not scheduled', done: 'Completed' }[r];
  }

  /** The score and the pass percentage it was judged by, for the tooltip. */
  resultTip(s: any): string {
    const r = this.subjectResult(s);
    if (r !== 'pass' && r !== 'fail') return '';
    const pct = Math.round((this.subjectScore(s) || 0) * 10) / 10;
    return `${s.rawObtained}/${s.rawMax} = ${pct}%. Pass at ${this.finalCard?.scheme?.passingPercent}%`;
  }

  /** The same subject's result in a rollup cell, from that exam's subject rows. */
  cellResult(row: any, slotKey: string): SubjectResult | null {
    const slot = (this.finalCard?.slots || []).find((sl: any) => sl?.slotKey === slotKey);
    const s = (slot?.subjects || []).find((x: any) => x?.subjectName === row?.subjectName);
    return s ? this.subjectResult(s) : null;
  }

  setMode(mode: 'exam' | 'final'): void {
    if (this.viewMode === mode) return;
    this.viewMode = mode;
    this.onViewModeChange();
  }

  isLoading = false;
  selectedExamType = '';
  selectedAcademicYearId = '';
  studentIdForView = '';
  missingContext = false;

  // ── Final mode ────────────────────────────────────────────────────
  viewMode: 'exam' | 'final' = 'exam';
  rollupMode: 'weighted' | 'raw' = 'weighted';
  finalCard: any = null;
  finalProbed = false;
  isLoadingFinal = false;

  onViewModeChange(): void {
    if (this.viewMode === 'final' && !this.finalCard && this.studentIdForView) {
      this.loadFinal();
    }
  }

  private probeFinal(): void {
    if (!this.studentIdForView || !this.selectedAcademicYearId) return;
    this.api.getStudentFinalReportCard(this.studentIdForView, this.selectedAcademicYearId).subscribe({
      next: (res) => { this.finalCard = res?.data || null; this.finalProbed = true; },
      error: () => { this.finalCard = null; this.finalProbed = true; },
    });
  }

  loadFinal(): void {
    if (!this.studentIdForView || !this.selectedAcademicYearId) return;
    this.isLoadingFinal = true;
    this.api.getStudentFinalReportCard(this.studentIdForView, this.selectedAcademicYearId).subscribe({
      next: (res) => { this.finalCard = res?.data || null; this.isLoadingFinal = false; },
      error: () => { this.finalCard = null; this.isLoadingFinal = false; },
    });
  }

  /** Final report PDF, drawn here from the card on screen (same design as the student login). */
  downloadFinalPdf(): void {
    const f = this.finalCard;
    if (!f) return;
    this.makePdf(async () => {
      const [ctx, logo] = await Promise.all([this.pdfContext(), this.logo()]);
      return { pdf: staffFinalPdf(f, ctx, logo), name: finalPdfName(f) };
    });
  }

  // ── PDF ───────────────────────────────────────────────────────────

  /** True while a PDF is being drawn. */
  downloading = false;
  private pdfCtx: Promise<StaffPdfContext> | null = null;
  private pdfLogo: Promise<PdfLogo | null> | null = null;

  private async makePdf(build: () => Promise<{ pdf: { output(type: 'blob'): Blob }; name: string }>): Promise<void> {
    if (this.downloading) return;
    this.downloading = true;
    try {
      const { pdf, name } = await build();
      // On the Android app this opens the PDF; in a browser it downloads.
      downloadOrOpenBlob(pdf.output('blob'), name);
    } catch (e) {
      console.error('Report card PDF failed', e);
      this.snackBar.open('Could not create the PDF. Please try again.', 'Close', { duration: 4000 });
    } finally {
      this.downloading = false;
    }
  }

  /** Letterhead (Settings → School Profile) and the student's record, loaded once. */
  private pdfContext(): Promise<StaffPdfContext> {
    if (!this.pdfCtx) {
      this.pdfCtx = firstValueFrom(forkJoin({
        settings: this.api.getSettings().pipe(catchError(() => of({ data: null } as any))),
        student: this.api.getStudentById(this.studentIdForView).pipe(catchError(() => of({ data: null } as any))),
      })).then(({ settings, student }) => ({
        school: schoolForPdf((settings as any)?.data?.profile || null, this.authService.currentSchoolInfo),
        student: (student as any)?.data || null,
      }));
    }
    return this.pdfCtx;
  }

  /** School logo for the PDF, loaded once. Left out if it can't be read in time. */
  private logo(): Promise<PdfLogo | null> {
    if (!this.pdfLogo) this.pdfLogo = this.pdfContext().then(ctx => loadLogo(ctx.school.logoUrl));
    return this.pdfLogo;
  }

  slotStatusClass(status: string): string {
    switch ((status || '').toUpperCase()) {
      case 'COMPLETED': return 'slot-pill--completed';
      case 'IN_PROGRESS': return 'slot-pill--inprogress';
      case 'PENDING': return 'slot-pill--pending';
      default: return 'slot-pill--pending';
    }
  }

  subjectCellStatusClass(status: string): string {
    switch ((status || '').toUpperCase()) {
      case 'COMPLETED': return 'cell-pill--completed';
      case 'PENDING':   return 'cell-pill--pending';
      case 'ABSENT':    return 'cell-pill--absent';
      case 'NOT_SCHEDULED': return 'cell-pill--notsched';
      default: return 'cell-pill--pending';
    }
  }

  slotPct(row: any): number {
    if (row?.percentage != null) return Math.max(0, Math.min(100, Number(row.percentage)));
    const max = Number(row?.rawMax || 0);
    const obt = Number(row?.rawObtained || 0);
    return max > 0 ? Math.round((obt / max) * 100) : 0;
  }

  constructor(
    private api: ApiService,
    private authService: AuthService,
    private route: ActivatedRoute,
    private location: Location,
    private snackBar: MatSnackBar,
  ) {}

  /**
   * Back to the Report Cards list. Uses Location.back() so the URL —
   * including the ?ay=&classId=&sectionId=&examType= query params the
   * generator now serialises — restores intact. Falls back to a fresh
   * navigation when there's no history to walk (deep-linked tab).
   */
  goBack(): void {
    if (window.history.length > 1) {
      this.location.back();
    } else {
      this.location.replaceState('/report-cards');
      window.location.href = '/report-cards';
    }
  }

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('reportCardId') || '';
    // Read context from query params set by the generator when "View" was clicked.
    this.selectedExamType = this.route.snapshot.queryParamMap.get('examType') || '';
    this.selectedAcademicYearId = this.route.snapshot.queryParamMap.get('academicYearId') || '';
    const modeParam = (this.route.snapshot.queryParamMap.get('mode') || '').toLowerCase();
    if (modeParam === 'final') this.viewMode = 'final';

    if (!id) {
      this.missingContext = true;
      return;
    }
    this.studentIdForView = id;
    if (!this.selectedExamType && this.viewMode === 'exam') {
      // Can't show a meaningful per-exam card without an exam type —
      // but Final doesn't need one, so allow Final-only landing.
      this.missingContext = true;
      return;
    }
    if (this.selectedAcademicYearId) {
      if (this.viewMode === 'final') this.loadFinal();
      else this.loadReportCard(id);
      this.probeFinal();
    } else {
      this.resolveCurrentYearAndLoad(id);
    }
  }

  private resolveCurrentYearAndLoad(studentId: string): void {
    this.api.getAcademicYears().subscribe({
      next: (ayRes) => {
        const years = Array.isArray(ayRes.data) ? ayRes.data : (ayRes.data as any)?.content || [];
        const current = years.find((y: any) => y.current);
        this.selectedAcademicYearId = current?.academicYearId || (years.length > 0 ? years[0].academicYearId : '');
        if (!this.selectedAcademicYearId) {
          this.snackBar.open('No academic year found', 'Close', { duration: 3000 });
          return;
        }
        if (this.viewMode === 'final') this.loadFinal();
        else this.loadReportCard(studentId);
        this.probeFinal();
      },
    });
  }

  loadReportCard(studentId: string): void {
    this.isLoading = true;
    this.api.getStudentReportCard(studentId, this.selectedAcademicYearId, this.selectedExamType).subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.reportCard = res.data;
        }
        this.isLoading = false;
      },
      error: (err) => {
        this.isLoading = false;
        this.snackBar.open(err?.error?.message || 'Failed to load report card', 'Close', { duration: 3000 });
      },
    });
  }

  /** Exam report card PDF, drawn here from the card on screen (same design as the student login). */
  downloadPdf(): void {
    const rc = this.reportCard;
    if (!rc) return;
    this.makePdf(async () => {
      const [ctx, logo] = await Promise.all([this.pdfContext(), this.logo()]);
      return { pdf: staffExamPdf(rc, ctx, logo), name: examPdfName(rc, this.selectedExamType) };
    });
  }
}
