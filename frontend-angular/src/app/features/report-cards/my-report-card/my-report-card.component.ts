import { Component, ElementRef, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { firstValueFrom, forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { downloadOrOpenBlob } from '../../../shared/utils/download';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { AcademicYear } from '../../../core/models';
import { contactLine, Letterhead, loadLogo, PdfLogo, PdfSchool, schoolForPdf } from '../../fees/shared/fee-pdf';
import {
  buildExamReportPdf, buildFinalReportPdf, ExamPdfView, FinalPdfView, GradeBand, PdfFact, PdfTile,
} from './report-card-pdf';

type Tone = 'good' | 'watch' | 'low' | 'none';
type RowState = 'pass' | 'fail' | 'absent' | 'unscheduled';
type SealState = 'pass' | 'fail' | 'sofar';
interface Highlight { name: string; pct: number; }

/**
 * Student's own report card, drawn like the printed card: school header,
 * a result stamp, then the subject table. Two views share the filters:
 * one exam (FA1, SA1 …) or the Final report (the school's exam scheme,
 * shown as a step-by-step year with a subject table under it).
 */
@Component({
  selector: 'app-my-report-card',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatIconModule,
    MatSelectModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
  ],
  templateUrl: './my-report-card.component.html',
  styleUrl: './my-report-card.component.scss',
})
export class MyReportCardComponent implements OnInit {
  // Filters — class+section come from the student's record, NOT the UI.
  academicYears: AcademicYear[] = [];
  selectedAcademicYearId = '';
  /** Exam types that exist in the selected year for the student's class+section. */
  examTypeOptions: string[] = [];
  selectedExamType = '';

  /** Student's own class+section, resolved from /students/me on init. */
  private myClassId = '';
  private mySectionId = '';

  reportCard: any = null;
  isLoading = false;
  isLoadingFilters = true;
  hasSearched = false;

  // ── Final (scheme-weighted) mode ──────────────────────────────────────
  /** 'exam' = per-exam report (default). 'final' = scheme-weighted. */
  viewMode: 'exam' | 'final' = 'exam';
  /** Toggle on the rollup matrix: show raw numbers vs weighted. */
  rollupMode: 'weighted' | 'raw' = 'weighted';
  /** The Final DTO loaded from the backend. Null when the student's
   *  class+year has no active scheme — the UI hides the Final tab then. */
  finalCard: any = null;
  /** True once we've probed the Final endpoint at least once in this
   *  (year) context. Prevents a flash of "Final" tab before we know. */
  finalProbed = false;
  isLoadingFinal = false;
  /** Exam step opened under the "How your year adds up" track. */
  selectedSlotKey = '';

  /** True while a PDF is being drawn. */
  downloading = false;
  /** The student's own record (admission no., roll no., date of birth) for the PDF. */
  private me: any = null;
  /** Settings → School Profile, so the card and the PDF use the same letterhead as receipts. */
  private schoolProfile: any = null;
  private pdfLogo: Promise<PdfLogo | null> | null = null;

  /** The school's fixed grade bands (ReportCardService.calculateGrade). */
  readonly gradeScale = [
    { grade: 'A+', from: '90%+' }, { grade: 'A', from: '80%+' }, { grade: 'B+', from: '70%+' },
    { grade: 'B', from: '60%+' }, { grade: 'C', from: '50%+' }, { grade: 'D', from: '40%+' },
    { grade: 'F', from: 'below 40%' },
  ];

  constructor(
    private api: ApiService,
    private auth: AuthService,
    private snackBar: MatSnackBar,
    private host: ElementRef<HTMLElement>,
  ) {}

  // ── School header ─────────────────────────────────────────────────────

  private get school(): PdfSchool { return schoolForPdf(this.schoolProfile, this.auth.currentSchoolInfo); }
  get schoolName(): string { return this.school.name; }
  get schoolLogo(): string { return this.school.logoUrl; }
  get schoolAddress(): string { return this.school.address; }

  get selectedYear(): AcademicYear | undefined {
    return this.academicYears.find(y => y.academicYearId === this.selectedAcademicYearId);
  }

  // ── Exam view helpers ─────────────────────────────────────────────────

  /** Subject rows (older cards used "marks"). */
  get examRows(): any[] {
    return this.reportCard?.subjects || this.reportCard?.marks || [];
  }

  /** Percent of one subject row (whole number). */
  pct(row: any): number {
    const max = Number(row?.maxMarks) || 0;
    const obt = Number(row?.marksObtained) || 0;
    if (max <= 0) return 0;
    return Math.round((obt / max) * 100);
  }

  /** Treat per-subject passed=true when backend sends it; otherwise fall
   *  back to a 35% floor (matches the UI convention used in My Marks). */
  rowPassed(row: any): boolean {
    if (row?.passed === true) return true;
    if (row?.passed === false) return false;
    return this.pct(row) >= 35;
  }

  /** Absent / not scheduled first, so those rows don't read as a 0 or a fail. */
  rowState(row: any): RowState {
    if (row?.notScheduled) return 'unscheduled';
    if (row?.absent) return 'absent';
    return this.rowPassed(row) ? 'pass' : 'fail';
  }

  rowStateLabel(row: any): string {
    return { pass: 'Pass', fail: 'Fail', absent: 'Absent', unscheduled: 'Not held yet' }[this.rowState(row)];
  }

  /** "Theory 60/70 · Practical 25/30" when a subject has more than one part. */
  partsLine(row: any): string {
    const parts = (row?.components as any[]) || [];
    if (parts.length < 2) return '';
    return parts.map(c => `${c.label || c.key} ${num(c.marksObtained)}/${num(c.maxMarks)}`).join(' · ');
  }

  /** Colour for a grade letter, same bands as My Marks: 70%+ green
   *  (A+ / A / B+), 40–69% amber (B / C / D), below 40% red (F). */
  gradeTone(grade: string | null | undefined): Tone {
    const g = (grade || '').toUpperCase();
    if (g === 'A+' || g === 'A' || g === 'B+') return 'good';
    if (g === 'B' || g === 'C' || g === 'D') return 'watch';
    if (g === 'F') return 'low';
    return 'none';
  }

  /** Best subject and the one to practise (only when 10+ points behind). */
  private highlights(list: Highlight[]): { best: Highlight | null; weak: Highlight | null } {
    const sorted = [...list].sort((a, b) => b.pct - a.pct);
    if (sorted.length < 2) return { best: null, weak: null };
    const best = sorted[0], last = sorted[sorted.length - 1];
    return { best, weak: best.pct - last.pct >= 10 ? last : null };
  }

  get examHigh(): { best: Highlight | null; weak: Highlight | null } {
    return this.highlights(this.examRows
      .filter(r => ['pass', 'fail'].includes(this.rowState(r)) && Number(r.maxMarks) > 0)
      .map(r => ({ name: r.subjectName || r.subjectId, pct: this.pct(r) })));
  }

  get finalHigh(): { best: Highlight | null; weak: Highlight | null } {
    return this.highlights(((this.finalCard?.subjectRollup as any[]) || [])
      .filter(r => Number(r.totalWeightMax) > 0)
      .map(r => ({ name: r.subjectName, pct: Math.round(Number(r.percentage) || 0) })));
  }

  /** Subjects that pull the exam result down (failed, not absent / not held). */
  get failedSubjects(): string[] {
    return this.examRows.filter(r => this.rowState(r) === 'fail').map(r => r.subjectName || r.subjectId);
  }

  get absentSubjects(): string[] {
    return this.examRows.filter(r => this.rowState(r) === 'absent').map(r => r.subjectName || r.subjectId);
  }

  get examSeal(): SealState {
    return this.reportCard?.passed ? 'pass' : 'fail';
  }

  /** One plain sentence under the big percentage. */
  get examMessage(): string {
    const rc = this.reportCard;
    if (!rc) return '';
    const exam = rc.examType || this.selectedExamType;
    if (rc.passed) {
      return `You passed ${exam} with grade ${rc.grade || '—'}.`;
    }
    const parts: string[] = [];
    if (this.failedSubjects.length) parts.push(`below the pass mark in ${joinWords(this.failedSubjects)}`);
    if (this.absentSubjects.length) parts.push(`absent for ${joinWords(this.absentSubjects)}`);
    return parts.length ? `Not passed in ${exam}: ${parts.join('; ')}.` : `Not passed in ${exam}.`;
  }

  // ── Final view helpers ────────────────────────────────────────────────

  get finalSeal(): SealState {
    if (this.finalCard?.overallStatus !== 'COMPLETED') return 'sofar';
    return this.finalCard?.grandTotal?.passed ? 'pass' : 'fail';
  }

  get slotsDone(): number {
    return ((this.finalCard?.slots as any[]) || []).filter(s => (s.status || '').toUpperCase() === 'COMPLETED').length;
  }

  get finalMessage(): string {
    const f = this.finalCard;
    if (!f) return '';
    const total = (f.slots || []).length;
    if (f.overallStatus === 'COMPLETED') {
      return f.grandTotal?.passed
        ? `Final result: passed with grade ${f.grandTotal?.grade || '—'}.`
        : `Final result: not passed. Grade ${f.grandTotal?.grade || '—'}.`;
    }
    return `Result so far, from ${this.slotsDone} of ${total} exams. It can still change.`;
  }

  get selectedSlot(): any {
    const slots = (this.finalCard?.slots as any[]) || [];
    return slots.find(s => s.slotKey === this.selectedSlotKey) || slots[0] || null;
  }

  selectSlot(slot: any): void {
    this.selectedSlotKey = slot?.slotKey || '';
  }

  /** Open the latest counted exam that has marks, else the first one. */
  private pickDefaultSlot(): void {
    const slots = (this.finalCard?.slots as any[]) || [];
    const started = slots.filter(s => ['COMPLETED', 'IN_PROGRESS'].includes((s.status || '').toUpperCase()));
    const counted = started.filter(s => s.includedInGrandTotal);
    this.selectedSlotKey = (counted[counted.length - 1] || started[started.length - 1] || slots[0])?.slotKey || '';
    this.centerOpenStep();
  }

  /** On narrow screens the step track scrolls; bring the open exam into view. */
  private centerOpenStep(): void {
    setTimeout(() => {
      const track = this.host.nativeElement.querySelector<HTMLElement>('.rc-steps');
      const open = track?.querySelector<HTMLElement>('.rc-step[aria-pressed="true"]');
      if (!track || !open || track.scrollWidth <= track.clientWidth) return;
      const left = open.getBoundingClientRect().left - track.getBoundingClientRect().left + track.scrollLeft;
      track.scrollLeft = left - (track.clientWidth - open.offsetWidth) / 2;
    }, 80); // after the view has drawn the steps
  }

  slotState(status: string): 'done' | 'progress' | 'pending' {
    const s = (status || '').toUpperCase();
    return s === 'COMPLETED' ? 'done' : s === 'IN_PROGRESS' ? 'progress' : 'pending';
  }

  slotStateLabel(status: string): string {
    return { done: 'Done', progress: 'Marking', pending: 'Not yet' }[this.slotState(status)];
  }

  cellStateLabel(status: string): string {
    switch ((status || '').toUpperCase()) {
      case 'COMPLETED': return 'Done';
      case 'ABSENT': return 'Absent';
      case 'NOT_SCHEDULED': return 'Not held yet';
      default: return 'Pending';
    }
  }

  cellStateTone(status: string): Tone {
    switch ((status || '').toUpperCase()) {
      case 'COMPLETED': return 'good';
      case 'ABSENT': return 'low';
      case 'PENDING': return 'watch';
      default: return 'none';
    }
  }

  /** Width of the slot's mini progress bar (0..100). */
  slotPct(row: any): number {
    if (row?.percentage != null) return Math.max(0, Math.min(100, Number(row.percentage)));
    const max = Number(row?.rawMax || 0);
    const obt = Number(row?.rawObtained || 0);
    return max > 0 ? Math.round((obt / max) * 100) : 0;
  }

  /** Grand Total KPI formatting helper. */
  gtPercent(): number {
    return Number(this.finalCard?.grandTotal?.percentage || 0);
  }

  /** The rollup cell of one subject for one exam step. */
  rollupCell(row: any, slot: any): any {
    return ((row?.perSlot as any[]) || []).find(c => c.slotKey === slot?.slotKey) || null;
  }

  rankText(n: number | null | undefined): string {
    return n && n > 0 ? '#' + n : '—';
  }

  /** Laurel wreath drawn once for every rank badge. */
  readonly laurel = buildLaurel();

  /** 'first' | 'three' | 'ten' | null, for styling the badge. */
  rankTop(n: number | null | undefined): string | null {
    if (!n || n < 1) return null;
    return n === 1 ? 'first' : n <= 3 ? 'three' : n <= 10 ? 'ten' : null;
  }

  /** "First in section", "Top 3", "Top 10", or nothing. */
  rankTopLabel(n: number | null | undefined, scope: 'section' | 'class'): string {
    switch (this.rankTop(n)) {
      case 'first': return scope === 'class' ? 'First in class' : 'First in section';
      case 'three': return 'Top 3';
      case 'ten': return 'Top 10';
      default: return '';
    }
  }

  // ── Loading (unchanged flow) ──────────────────────────────────────────

  /** Strip the subject suffix ("· Kannada", "— Math", "- Physics") from
   *  an exam.name so sibling-subject rows collapse into the same event
   *  name ("FA1 · Kannada" and "FA1 · Math" both become "FA1"). Mirrors
   *  the backend's examNamePrefix() helper so the student picker shows
   *  the same labels the teacher sees. */
  private examNamePrefix(e: any): string {
    const name = (e?.name || '').toString();
    if (name) {
      const seps = [' · ', ' — ', ' - '];
      let bestIdx = -1;
      for (const sep of seps) {
        const idx = name.indexOf(sep);
        if (idx > 0 && (bestIdx < 0 || idx < bestIdx)) bestIdx = idx;
      }
      return (bestIdx > 0 ? name.substring(0, bestIdx) : name).trim();
    }
    return (e?.examType || '').toString();
  }

  ngOnInit(): void {
    forkJoin({
      profile: this.api.getMyStudentProfile().pipe(catchError(() => of({ data: null } as any))),
      years: this.api.getAcademicYears().pipe(catchError(() => of({ data: [] as any[] } as any))),
      settings: this.api.getSettings().pipe(catchError(() => of({ data: null } as any))),
    }).subscribe(({ profile, years, settings }) => {
      const s = profile?.data as any;
      this.me = s || null;
      this.schoolProfile = (settings as any)?.data?.profile || null;
      this.myClassId = s?.classId || '';
      this.mySectionId = s?.sectionId || '';

      this.academicYears = (years?.data as any[]) || [];
      const current = this.academicYears.find((y) => y.current) || this.academicYears[0];
      if (current) {
        this.selectedAcademicYearId = current.academicYearId;
        this.loadExamTypesForYear();
        this.probeFinal();
      } else {
        this.isLoadingFilters = false;
        this.finalProbed = true;
      }
    });
  }

  onYearChange(): void {
    this.selectedExamType = '';
    this.reportCard = null;
    this.hasSearched = false;
    this.finalCard = null;
    this.finalProbed = false;
    this.loadExamTypesForYear();
    this.probeFinal();
  }

  setViewMode(mode: 'exam' | 'final'): void {
    if (this.viewMode === mode) return;
    this.viewMode = mode;
    this.onViewModeChange();
    if (mode === 'final') this.centerOpenStep();
  }

  onViewModeChange(): void {
    if (this.viewMode === 'final' && !this.finalCard) this.loadFinal();
  }

  /** Try to load the Final card once per year so we know whether to show
   *  the tab. A 200 + null payload (or a 404) tells us there's no scheme
   *  for this student's class in this year. */
  private probeFinal(): void {
    if (!this.selectedAcademicYearId) return;
    this.finalProbed = false;
    this.api.getMyFinalReportCard(this.selectedAcademicYearId).subscribe({
      next: (res) => {
        this.finalCard = res?.data || null;
        this.finalProbed = true;
        this.pickDefaultSlot();
      },
      error: () => { this.finalCard = null; this.finalProbed = true; },
    });
  }

  loadFinal(): void {
    if (!this.selectedAcademicYearId) return;
    this.isLoadingFinal = true;
    this.api.getMyFinalReportCard(this.selectedAcademicYearId).subscribe({
      next: (res) => {
        this.finalCard = res?.data || null;
        this.isLoadingFinal = false;
        this.pickDefaultSlot();
      },
      error: () => { this.finalCard = null; this.isLoadingFinal = false; },
    });
  }

  /** Final report PDF, drawn here from the card on screen (same numbers). */
  downloadFinalPdf(): void {
    const f = this.finalCard;
    if (!f) return;
    this.makePdf(async () => {
      const logo = await this.logo();
      const pdf = buildFinalReportPdf(this.finalPdfView(f), logo, this.gradeBands);
      return { pdf, name: fileName('final-report-card', f.academicYearLabel || '', f.studentName) };
    });
  }

  onExamTypeChange(): void {
    if (this.selectedExamType) this.loadReportCard();
    else { this.reportCard = null; this.hasSearched = false; }
  }

  /** Build the exam-type options from exams in the selected year that match
   *  the student's class+section. Resets when year changes. */
  private loadExamTypesForYear(): void {
    if (!this.selectedAcademicYearId) {
      this.examTypeOptions = [];
      this.isLoadingFilters = false;
      return;
    }
    this.isLoadingFilters = true;
    this.api.getExams({ academicYearId: this.selectedAcademicYearId }).subscribe({
      next: (res) => {
        const exams = (res?.data as any[]) || [];
        const scoped = exams.filter((e: any) => {
          if (!this.myClassId) return true;
          if (e?.classId && e.classId !== this.myClassId) return false;
          if (e?.sectionId && this.mySectionId && e.sectionId !== this.mySectionId) return false;
          return true;
        });
        // Use the exam NAME PREFIX ("FA1", "FA2", "SA1" …) rather than
        // the broad examType ("FA", "SA") — matches the picker on
        // Report Cards + Class Rankings so students see the same labels
        // their teachers do, and so backend filtering (which treats the
        // examType param as a name prefix now) returns the right data.
        const types = new Set<string>();
        scoped.forEach((e: any) => {
          const n = this.examNamePrefix(e);
          if (n) types.add(n);
        });
        this.examTypeOptions = Array.from(types).sort((a, b) =>
          a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
        this.isLoadingFilters = false;
        // Auto-select the first exam so the student lands on something
        // instead of an empty picker. Preserve any already-selected exam
        // when it's still in the new list (e.g. after a year change the
        // user re-triggered the fetch).
        if (this.examTypeOptions.length > 0 && !this.examTypeOptions.includes(this.selectedExamType)) {
          this.selectedExamType = this.examTypeOptions[0];
          this.loadReportCard();
        } else if (this.selectedExamType) {
          this.loadReportCard();
        }
      },
      error: () => { this.examTypeOptions = []; this.isLoadingFilters = false; },
    });
  }

  loadReportCard(): void {
    if (!this.selectedAcademicYearId || !this.selectedExamType) return;
    this.isLoading = true;
    this.hasSearched = true;
    this.api.getMyReportCard(this.selectedAcademicYearId, this.selectedExamType).subscribe({
      next: (res) => {
        this.reportCard = res?.data || null;
        this.isLoading = false;
      },
      error: (err) => {
        this.reportCard = null;
        this.isLoading = false;
        this.snackBar.open(err?.error?.message || 'Failed to load report card', 'Close', { duration: 3000 });
      },
    });
  }

  /** Exam report card PDF, drawn here from the card on screen (same numbers). */
  downloadPdf(): void {
    const rc = this.reportCard;
    if (!rc) return;
    this.makePdf(async () => {
      const logo = await this.logo();
      const pdf = buildExamReportPdf(this.examPdfView(rc), logo, this.gradeBands);
      return { pdf, name: fileName('report-card', rc.examType || this.selectedExamType, rc.studentName) };
    });
  }

  // ── PDF ───────────────────────────────────────────────────────────────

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

  /** School logo for the PDF, loaded once. Left out if it can't be read in time. */
  private logo(): Promise<PdfLogo | null> {
    if (!this.pdfLogo) this.pdfLogo = loadLogo(this.school.logoUrl);
    return this.pdfLogo;
  }

  private get letterhead(): Letterhead {
    const s = this.school;
    return { name: s.name, tagline: s.tagline, address: s.address, contact: contactLine(s) };
  }

  private get gradeBands(): GradeBand[] {
    return this.gradeScale.map(g => ({ ...g, tone: this.gradeTone(g.grade) }));
  }

  /** Admission no., roll no., class ... for the top of the PDF. */
  private studentFacts(classText: string, year: string, extra: PdfFact[]): PdfFact[] {
    const me = this.me || {};
    return [
      { label: 'Admission no.', value: me.admissionNumber || '' },
      { label: 'Roll no.', value: me.rollNumber || '' },
      { label: 'Class', value: classText || '' },
      { label: 'Date of birth', value: shortDate(me.dateOfBirth) },
      { label: 'Academic year', value: year || '' },
      ...extra,
    ];
  }

  /** Rank and best / practise-more boxes, as on screen. */
  private pdfTiles(hl: { best: Highlight | null; weak: Highlight | null }, section: number, classWide: number, className: string): PdfTile[] {
    const tiles: PdfTile[] = [
      { label: 'Section rank', value: this.rankText(section).replace('—', '-'), sub: className ? 'in ' + className : '' },
      { label: 'Class rank', value: this.rankText(classWide).replace('—', '-'), sub: 'all sections' },
    ];
    if (hl.best) tiles.push({ label: 'Best subject', value: hl.best.pct + '%', sub: hl.best.name });
    if (hl.weak) tiles.push({ label: 'Practise more', value: hl.weak.pct + '%', sub: hl.weak.name });
    return tiles;
  }

  private examPdfView(rc: any): ExamPdfView {
    const exam = rc.examType || this.selectedExamType;
    const section = this.finalCard?.sectionName;
    return {
      title: `${exam} report card`,
      school: this.letterhead,
      student: {
        name: rc.studentName || '',
        facts: this.studentFacts(
          (rc.className || '') + (section ? ' · ' + section : ''),
          rc.academicYearLabel || rc.academicYearId,
          rc.attendancePercentage > 0 ? [{ label: 'Attendance', value: num(rc.attendancePercentage) + '%' }] : [],
        ),
      },
      summary: {
        seal: this.examSeal,
        grade: rc.grade || '-',
        label: 'Overall',
        pct: String(rc.percentage ?? 0),
        marks: rc.totalMaxMarks > 0 ? `${num(rc.totalMarks)} out of ${num(rc.totalMaxMarks)} marks` : '',
        message: this.examMessage,
        projection: '',
        tiles: this.pdfTiles(this.examHigh, rc.rank, rc.classRank, rc.className),
      },
      rows: this.examRows.map(r => {
        const state = this.rowState(r);
        const marked = state === 'pass' || state === 'fail';
        const parts = ((r.components as any[]) || []).length > 1
          ? (r.components as any[]).map(c => ({
              text: `${c.label || c.key} ${num(c.marksObtained)}/${num(c.maxMarks)}`,
              failed: marked && c.passed === false,
            }))
          : [];
        return {
          name: r.subjectName || r.subjectId,
          parts,
          obtained: marked ? num(r.marksObtained) : '',
          max: num(r.maxMarks),
          pct: this.pct(r) + '%',
          grade: r.grade || '-',
          gradeTone: this.gradeTone(r.grade),
          state,
          stateLabel: this.rowStateLabel(r),
        };
      }),
      total: this.examRows.length && rc.totalMaxMarks > 0
        ? {
            obtained: num(rc.totalMarks), max: num(rc.totalMaxMarks), pct: (rc.percentage ?? 0) + '%',
            grade: rc.grade || '-', gradeTone: this.gradeTone(rc.grade), passed: !!rc.passed,
          }
        : null,
      remarks: [
        { who: 'Class teacher', text: rc.teacherRemarks || '' },
        { who: 'Principal', text: rc.principalRemarks || '' },
      ].filter(r => r.text.trim()),
    };
  }

  private finalPdfView(f: any): FinalPdfView {
    const gt = f.grandTotal || {};
    const slots = (f.slots as any[]) || [];
    const pair = (a: unknown, b: unknown) => (a == null ? '-' : `${num(a)}/${num(b)}`);
    return {
      title: 'Final report card',
      school: this.letterhead,
      student: {
        name: f.studentName || '',
        facts: this.studentFacts(
          (f.className || '') + (f.sectionName ? ' · ' + f.sectionName : ''),
          f.academicYearLabel || f.academicYearId,
          [],
        ),
        aside: f.scheme?.name ? { label: 'Exam scheme', value: f.scheme.name } : undefined,
      },
      summary: {
        seal: this.finalSeal,
        grade: gt.grade || '-',
        label: f.overallStatus === 'COMPLETED' ? 'Grand total' : 'Grand total so far',
        pct: String(gt.percentage ?? 0),
        marks: `${num(gt.weightObtained)} out of ${num(gt.weightMax)} marks`,
        message: this.finalMessage,
        projection: gt.projectedPercentage != null && f.overallStatus !== 'COMPLETED'
          ? `At your current pace, your final would land near ${gt.projectedPercentage}%.`
          : '',
        tiles: this.pdfTiles(this.finalHigh, f.rank?.section, f.rank?.classWide, f.className),
      },
      steps: slots.map(s => ({
        label: s.label,
        term: s.term || '',
        raw: pair(s.rawObtained, s.rawMax),
        counts: s.includedInGrandTotal ? pair(s.weightObtained, s.weightMax) : 'Not counted',
        pct: s.percentage != null ? s.percentage + '%' : '-',
        state: this.slotState(s.status),
        stateLabel: this.slotStateLabel(s.status),
        counted: !!s.includedInGrandTotal,
      })),
      stepsTotal: f.grandTotal
        ? { raw: pair(gt.rawObtained, gt.rawMax), counts: pair(gt.weightObtained, gt.weightMax), pct: (gt.percentage ?? 0) + '%' }
        : null,
      rollup: (f.subjectRollup as any[])?.length
        ? {
            heads: slots.map(s => ({ label: s.label, counted: !!s.includedInGrandTotal })),
            rows: (f.subjectRollup as any[]).map(r => ({
              name: r.subjectName,
              cells: slots.map(s => {
                const c = this.rollupCell(r, s);
                return c ? pair(c.weightObtained, c.weightMax) : '-';
              }),
              total: pair(r.totalWeightObtained, r.totalWeightMax),
              grade: r.grade || '-',
              gradeTone: this.gradeTone(r.grade),
            })),
            grand: f.grandTotal ? { total: pair(gt.weightObtained, gt.weightMax), grade: gt.grade || '-', gradeTone: this.gradeTone(gt.grade) } : null,
          }
        : null,
    };
  }
}

/** "2011-03-12" → "12 Mar 2011"; empty when missing. */
function shortDate(value: unknown): string {
  if (!value) return '';
  const d = new Date(String(value));
  return isNaN(d.getTime()) ? String(value) : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "report-card-FA1-Bhavya-Iyer.pdf" */
function fileName(kind: string, what: string, student: string): string {
  const slug = (s: string) => (s || '').trim().replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return [kind, slug(what), slug(student)].filter(Boolean).join('-') + '.pdf';
}

/**
 * Two laurel branches around a 64×64 box, leaves in pairs along each
 * branch, smaller towards the tips. Left branch climbs from the bottom up
 * the left side; the right one is its mirror image.
 */
function buildLaurel(): { stems: string; leaves: { cx: number; cy: number; rx: number; ry: number; t: string; i: number }[] } {
  const cx = 32, cy = 33, r = 24, rad = (d: number) => (d * Math.PI) / 180, f = (n: number) => Math.round(n * 100) / 100;
  const from = 112, to = 248, steps = 7;
  const leaves: { cx: number; cy: number; rx: number; ry: number; t: string; i: number }[] = [];
  for (let k = 0; k < steps; k++) {
    const a = from + ((to - from) * k) / (steps - 1);
    const px = cx + r * Math.cos(rad(a)), py = cy + r * Math.sin(rad(a));
    const size = 1 - k * 0.06;
    // Outer leaf leans away from the centre, inner leaf towards it.
    for (const d of [a + 52, a + 128]) {
      const lx = px + 3.6 * size * Math.cos(rad(d)), ly = py + 3.6 * size * Math.sin(rad(d));
      for (const mirror of [false, true]) {
        const x = mirror ? 64 - lx : lx, deg = mirror ? 180 - d : d;
        leaves.push({ cx: f(x), cy: f(ly), rx: f(4.4 * size), ry: f(1.75 * size), t: `rotate(${f(deg)} ${f(x)} ${f(ly)})`, i: k });
      }
    }
  }
  const pt = (a: number, mirror = false) => {
    const x = cx + r * Math.cos(rad(a)), y = cy + r * Math.sin(rad(a));
    return `${f(mirror ? 64 - x : x)} ${f(y)}`;
  };
  const stems = `M ${pt(from - 6)} A ${r} ${r} 0 0 1 ${pt(to + 4)} M ${pt(from - 6, true)} A ${r} ${r} 0 0 0 ${pt(to + 4, true)}`;
  return { stems, leaves };
}

/** 60 → "60", 12.5 → "12.5". */
function num(n: unknown): string {
  const v = Number(n);
  return Number.isFinite(v) ? String(Math.round(v * 100) / 100) : '—';
}

/** ["Maths", "Science", "English"] → "Maths, Science and English". */
function joinWords(items: string[]): string {
  if (items.length <= 1) return items[0] || '';
  return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
}
