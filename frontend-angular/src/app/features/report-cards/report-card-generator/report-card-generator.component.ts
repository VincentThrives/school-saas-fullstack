import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { MatSelectModule } from '@angular/material/select';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { SelectionModel } from '@angular/cdk/collections';
import { downloadOrOpenBlob } from '../../../shared/utils/download';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { SchoolClass, AcademicYear, ReportCard } from '../../../core/models';
import { forkJoin } from 'rxjs';
import { loadLogo, PdfLogo, schoolForPdf } from '../../fees/shared/fee-pdf';
import { examPdfName, staffExamPdf, StaffPdfContext } from '../shared/staff-report-card-pdf';

/** Colour band for a mark, a percentage or a grade. */
type Tone = 'top' | 'good' | 'mid' | 'low' | 'absent' | 'none';

/** Grades in the order the class summary lists them. Unknown grades go last. */
const GRADE_ORDER = ['A+', 'A', 'B+', 'B', 'C+', 'C', 'D', 'E', 'F'];
/** Label for students with no grade (no marks yet). */
const NO_GRADE = 'No marks';
/** Donut rings in SVG units (viewBox 120): the grade ring, the gap between
 *  its slices, and the thin inner ring that marks who did not pass. */
const DONUT = { r: 48, gap: 2, inner: 35, innerGap: 1 };
const DONUT_LEN = 2 * Math.PI * DONUT.r;
const INNER_LEN = 2 * Math.PI * DONUT.inner;

/** One grade's slice of the donut. */
interface DonutSlice {
  grade: string;
  n: number;
  /** Share of the class, whole %. */
  share: number;
  tone: Tone;
  dash: string;
  offset: number;
  /** Students with this grade who did not pass: a card passes only when
   *  every subject is passed, so a good grade can still be a fail. */
  failed: number;
  failDash: string;
  failOffset: number;
  /** Who, and which subjects they failed or missed. */
  failTip: string;
}

/**
 * Report cards for one class section and one exam. Shared by teachers and
 * the admin: pick the class, section and exam, see how the class did, then
 * view or download each student's report card.
 */
@Component({
  selector: 'app-report-card-generator',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterModule, MatSelectModule, MatPaginatorModule, MatIconModule,
    MatProgressSpinnerModule, MatTooltipModule, MatSnackBarModule,
  ],
  templateUrl: './report-card-generator.component.html',
  styleUrl: './report-card-generator.component.scss',
})
export class ReportCardGeneratorComponent implements OnInit {
  // Data sources
  academicYears: AcademicYear[] = [];
  allExams: any[] = [];
  /** Exam NAME prefixes (FA1, FA2, SA1 …) taken from exam.name. Picking the
   *  broad type ("FA") would mix FA1, FA2 and FA3 marks into one total. */
  examNames: string[] = [];
  classes: SchoolClass[] = [];
  sections: { sectionId: string; name: string }[] = [];
  students: any[] = [];

  // Selected filters
  selectedAcademicYearId = '';
  /** Picked exam name prefix (e.g. "FA1"). Sent as the `examType` query
   *  param; the backend matches it by name prefix. */
  selectedExamName = '';
  selectedClassId = '';
  selectedSectionId = '';
  selectedStudentId = '';
  /** Live search inside the Student picker (name or admission number). */
  studentSearch = '';

  get filteredStudents(): any[] {
    const q = (this.studentSearch || '').trim().toLowerCase();
    if (!q) return this.students;
    return this.students.filter((s: any) => {
      const name = `${s.firstName || ''} ${s.lastName || ''}`.toLowerCase();
      const adm = (s.admissionNumber || '').toLowerCase();
      return name.includes(q) || adm.includes(q);
    });
  }

  // Report card data
  reportCards: any[] = [];
  /** The picked section's cards: what the class summary describes. */
  sectionCards: any[] = [];
  /** Cards after the Student picker: what the list shows. */
  filteredReportCards: any[] = [];
  studentMap: Record<string, any> = {};
  selection = new SelectionModel<any>(true, []);
  isLoading = false;
  isDownloadingAll = false;

  /** List view: which results to show, and the order. */
  show: 'all' | 'pass' | 'fail' = 'all';
  sortBy: 'roll' | 'rank' = 'roll';

  // Pages of the list. Select all and downloads work on every page.
  pageSize = 10;
  pageIndex = 0;
  readonly pageSizeOptions = [10, 25, 50, 100];

  constructor(
    private api: ApiService,
    private authService: AuthService,
    private router: Router,
    private route: ActivatedRoute,
    private snackBar: MatSnackBar,
  ) {}

  /**
   * Keep the filters in the URL so coming back from a student's report card
   * lands on the same class, section and exam. replaceUrl keeps the browser
   * history clean.
   */
  private syncFiltersToUrl(): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        ay: this.selectedAcademicYearId || null,
        classId: this.selectedClassId || null,
        sectionId: this.selectedSectionId || null,
        examType: this.selectedExamName || null,
        studentId: this.selectedStudentId || null,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /** Single place that sets the list, so the page and selection stay in step. */
  private setFilteredCards(cards: any[]): void {
    this.filteredReportCards = cards;
    this.pageIndex = 0;
  }

  // ── List view ──────────────────────────────────────────────

  get passedCount(): number { return this.filteredReportCards.filter(rc => rc.passed).length; }
  get failedCount(): number { return this.filteredReportCards.length - this.passedCount; }

  /** Rows after the Passed/Failed filter, in the chosen order. */
  get viewRows(): any[] {
    let rows = this.filteredReportCards;
    if (this.show === 'pass') rows = rows.filter(rc => rc.passed);
    if (this.show === 'fail') rows = rows.filter(rc => !rc.passed);
    const rollNo = (rc: any) => {
      const n = parseInt(this.getRollNumber(rc), 10);
      return isNaN(n) ? Number.MAX_SAFE_INTEGER : n;
    };
    return [...rows].sort((a, b) => this.sortBy === 'rank'
      ? (a.rank || 9999) - (b.rank || 9999) || (b.percentage || 0) - (a.percentage || 0)
      : rollNo(a) - rollNo(b) || (a.studentName || '').localeCompare(b.studentName || ''));
  }

  get pagedRows(): any[] {
    const start = this.pageIndex * this.pageSize;
    return this.viewRows.slice(start, start + this.pageSize);
  }

  setShow(v: 'all' | 'pass' | 'fail'): void {
    this.show = v;
    this.pageIndex = 0;
    this.selection.clear();
  }

  setSort(v: 'roll' | 'rank'): void {
    this.sortBy = v;
    this.pageIndex = 0;
  }

  onPageChange(ev: PageEvent): void {
    this.pageIndex = ev.pageIndex;
    this.pageSize = ev.pageSize;
  }

  // ── Class summary ──────────────────────────────────────────

  get boardCards(): any[] { return this.sectionCards.length ? this.sectionCards : this.filteredReportCards; }
  get boardPassed(): number { return this.boardCards.filter(rc => rc.passed).length; }
  get boardFailed(): number { return this.boardCards.length - this.boardPassed; }
  get passRate(): number {
    return this.boardCards.length ? Math.round((this.boardPassed / this.boardCards.length) * 100) : 0;
  }
  get classAverage(): number {
    if (!this.boardCards.length) return 0;
    const sum = this.boardCards.reduce((a, rc) => a + (Number(rc.percentage) || 0), 0);
    return Math.round((sum / this.boardCards.length) * 10) / 10;
  }
  get highest(): any | null {
    return this.boardCards.reduce((best: any, rc: any) =>
      !best || (Number(rc.percentage) || 0) > (Number(best.percentage) || 0) ? rc : best, null);
  }

  /** How many students got each grade, best grade first. */
  get gradeSpread(): { grade: string; n: number; tone: Tone }[] {
    const counts = new Map<string, number>();
    this.boardCards.forEach(rc => {
      const g = this.hasGrade(rc.grade) ? rc.grade : NO_GRADE;
      counts.set(g, (counts.get(g) || 0) + 1);
    });
    const rank = (g: string) => { const i = GRADE_ORDER.indexOf(g); return g === NO_GRADE ? 100 : i < 0 ? 99 : i; };
    return [...counts.entries()]
      .sort((a, b) => rank(a[0]) - rank(b[0]))
      .map(([grade, n]) => ({ grade, n, tone: grade === NO_GRADE ? 'absent' as Tone : this.gradeTone(grade) }));
  }

  /** The grade spread in words, for screen readers. */
  get gradeSummary(): string {
    return 'Grades: ' + this.gradeSpread.map(g => `${g.grade} ${g.n}`).join(', ');
  }

  /** The top three by rank, for the medal strip. */
  get toppers(): any[] {
    return [...this.boardCards]
      .filter(rc => rc.rank > 0)
      .sort((a, b) => a.rank - b.rank || (b.percentage || 0) - (a.percentage || 0))
      .slice(0, 3);
  }

  // ── Grade donut ────────────────────────────────────────────

  /** Grade under the pointer (slice or key row): the middle shows its count. */
  donutFocus = '';

  private donutCache: { src: any[]; slices: DonutSlice[] } | null = null;

  /** One slice per grade, in grade order, starting at the top. Under each
   *  slice, a red arc as long as its students who did not pass. */
  get donutSlices(): DonutSlice[] {
    const src = this.boardCards;
    if (this.donutCache?.src === src) return this.donutCache.slices;

    const total = src.length || 1;
    const spread = this.gradeSpread;
    const gap = spread.length > 1 ? DONUT.gap : 0;
    const notPassed = new Map<string, any[]>();
    src.filter(rc => !rc.passed).forEach(rc => {
      const g = this.hasGrade(rc.grade) ? rc.grade : NO_GRADE;
      if (!notPassed.has(g)) notPassed.set(g, []);
      notPassed.get(g)!.push(rc);
    });

    let start = 0;   // fraction of the ring used so far
    const slices = spread.map(g => {
      const part = g.n / total;
      const failedCards = notPassed.get(g.grade) || [];
      const failPart = failedCards.length / total;
      const slice: DonutSlice = {
        grade: g.grade,
        n: g.n,
        share: Math.round(part * 100),
        tone: g.tone,
        dash: `${Math.max(part * DONUT_LEN - gap, 0.5)} ${DONUT_LEN}`,
        offset: -(start * DONUT_LEN + gap / 2),
        failed: failedCards.length,
        // The red arc sits at the end of its grade's slice.
        failDash: `${Math.max(failPart * INNER_LEN - DONUT.innerGap, 0.5)} ${INNER_LEN}`,
        failOffset: -((start + part - failPart) * INNER_LEN + DONUT.innerGap / 2),
        failTip: this.notPassedTip(g.grade, failedCards),
      };
      start += part;
      return slice;
    });

    this.donutCache = { src, slices };
    return slices;
  }

  /** Names of the students who did not pass, and why, for a tooltip. */
  private notPassedTip(grade: string, cards: any[]): string {
    if (!cards.length) return '';
    const label = grade === NO_GRADE ? 'No marks' : `Grade ${grade}`;
    const lines = cards.slice(0, 8).map(rc => `${rc.studentName}: ${this.whyNotPassed(rc)}`);
    if (cards.length > 8) lines.push(`and ${cards.length - 8} more`);
    return `${label}, not passed\n${lines.join('\n')}`;
  }

  /** Why a card is not passed: the subjects failed or missed. */
  whyNotPassed(rc: any): string {
    const subjects = (rc.subjects || []).filter((s: any) => !s.notScheduled);
    const absent = subjects.filter((s: any) => s.absent).map((s: any) => s.subjectName);
    const failed = subjects.filter((s: any) => !s.absent && s.passed === false).map((s: any) => s.subjectName);
    const parts: string[] = [];
    if (failed.length) parts.push('failed ' + failed.join(', '));
    if (absent.length) parts.push('absent in ' + absent.join(', '));
    return parts.join('; ') || 'not passed';
  }

  /** Need help, See who: show only the students who did not pass. */
  showNotPassed(list: HTMLElement): void {
    this.setShow('fail');
    list.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  get donutFocusSlice(): DonutSlice | null {
    return this.donutFocus ? this.donutSlices.find(s => s.grade === this.donutFocus) || null : null;
  }

  trackSlice(_: number, s: DonutSlice): string { return s.grade; }

  get selectedClassName(): string {
    return this.classes.find(c => c.classId === this.selectedClassId)?.name || '';
  }
  get selectedSectionName(): string {
    return this.sections.find(s => s.sectionId === this.selectedSectionId)?.name || '';
  }
  get selectedYearLabel(): string {
    return this.academicYears.find(y => y.academicYearId === this.selectedAcademicYearId)?.label || '';
  }

  // ── Small helpers for the template ─────────────────────────

  /** False for an empty grade or a dash (no marks to grade). */
  hasGrade(grade: string): boolean {
    return !!grade && !/^[-–—\s]+$/.test(grade);
  }

  gradeTone(grade: string): Tone {
    if (!this.hasGrade(grade)) return 'none';
    const g = grade.toUpperCase();
    if (g === 'A+' || g === 'A') return 'top';
    if (g === 'B+' || g === 'B') return 'good';
    if (g === 'F' || g === 'E') return 'low';
    return g ? 'mid' : 'none';
  }

  pctTone(p: number): Tone {
    if (p >= 80) return 'top';
    if (p >= 60) return 'good';
    if (p >= 35) return 'mid';
    return 'low';
  }

  /** Subject colour: failed subjects are red whatever the percentage. */
  subjectTone(s: any): Tone {
    if (s?.notScheduled) return 'none';
    if (s?.absent) return 'absent';
    if (s?.passed === false) return 'low';
    return this.pctTone(this.subjectPct(s));
  }

  subjectPct(s: any): number {
    if (!s?.maxMarks) return 0;
    return Math.max(0, Math.min(100, Math.round((s.marksObtained / s.maxMarks) * 100)));
  }

  subjectTip(s: any): string {
    if (s?.notScheduled) return `${s.subjectName}: not held yet`;
    if (s?.absent) return `${s.subjectName}: absent`;
    return `${s.subjectName}: ${this.num(s.marksObtained)} / ${this.num(s.maxMarks)} (${this.subjectPct(s)}%)`;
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

  num(v: number): string {
    const n = Number(v) || 0;
    return Number.isInteger(n) ? String(n) : n.toFixed(1);
  }

  pct(v: number): string {
    const n = Number(v) || 0;
    return (Math.round(n * 10) / 10).toString();
  }

  trackCard(_: number, rc: any): string { return rc.studentId; }

  // ── Loading ────────────────────────────────────────────────

  ngOnInit(): void {
    // The Publish workflow setting decides whether unpublished exams get a
    // Draft tag and the "Not published" state.
    this.api.getSettings().subscribe({
      next: (res) => {
        this.schoolProfile = (res?.data as any)?.profile || null;
        this.publishWorkflowEnabled = !!(res?.data as any)?.examPublishWorkflowEnabled;
        if (this.selectedClassId) this.recomputeExamNames();
      },
    });

    // Coming back from a student's report card: restore the filters.
    const qp = this.route.snapshot.queryParamMap;
    const urlAy = qp.get('ay') || '';
    const urlClass = qp.get('classId') || '';
    const urlSection = qp.get('sectionId') || '';
    const urlExamType = qp.get('examType') || '';
    const urlStudent = qp.get('studentId') || '';

    this.api.getAcademicYears().subscribe((ayRes) => {
      this.academicYears = ayRes.data || [];
      const fromUrl = urlAy && this.academicYears.find((ay) => ay.academicYearId === urlAy);
      const initial = fromUrl || this.academicYears.find((ay) => ay.current);
      if (!initial) return;

      this.selectedAcademicYearId = initial.academicYearId;
      // Classes and exams load together; the restore runs once both are in,
      // so the remembered exam is never checked against an empty class list.
      forkJoin({
        classes: this.api.getClasses(this.selectedAcademicYearId),
        exams: this.api.getExams(),
      }).subscribe(({ classes: cRes, exams: eRes }) => {
        this.classes = cRes.data || [];
        this.allExams = (eRes?.data || []).filter((e: any) => e.academicYearId === this.selectedAcademicYearId);
        this.landOn(urlClass, urlSection, urlExamType, urlStudent);
      });
    });
  }

  /**
   * Pick the class, section and exam to show: the ones from the URL when
   * coming back, otherwise the first class, its first section and the most
   * recent exam, so the page opens with report cards already on screen.
   */
  private landOn(classId = '', sectionId = '', examName = '', studentId = ''): void {
    const chosenClass = (classId && this.classes.find(c => c.classId === classId)) || this.classes[0];
    if (!chosenClass) { this.recomputeExamNames(); return; }
    this.selectedClassId = chosenClass.classId;
    this.sections = chosenClass.sections || [];

    const chosenSection = (sectionId && this.sections.find(s => s.sectionId === sectionId)) || this.sections[0];
    if (chosenSection) {
      this.selectedSectionId = chosenSection.sectionId;
      this.loadStudentsForSection();
    }

    this.recomputeExamNames();
    this.selectedExamName = examName && this.examNames.includes(examName) ? examName : this.latestExamName();
    if (studentId) this.selectedStudentId = studentId;
    if (this.selectedClassId && this.selectedExamName) this.loadReportCards();
    this.syncFiltersToUrl();
  }

  /** Strip the subject from an exam name ("FA1 · Maths" becomes "FA1"). */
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

  /** Exam names that are still Draft (only when the Publish workflow is on). */
  draftOnlyExamNames = new Set<string>();
  publishWorkflowEnabled = false;

  isExamNameDraftOnly(name: string): boolean {
    return this.draftOnlyExamNames.has(name);
  }

  get selectedIsDraftOnly(): boolean {
    return !!this.selectedExamName && this.draftOnlyExamNames.has(this.selectedExamName);
  }

  private scopedExams(): any[] {
    let scoped = this.allExams.filter((e: any) => e.classId === this.selectedClassId);
    if (this.selectedSectionId) scoped = scoped.filter((e: any) => e.sectionId === this.selectedSectionId);
    return scoped;
  }

  /** Exam names held for the picked class and section, in number order (FA1, FA2, FA10). */
  private recomputeExamNames(): void {
    if (!this.selectedClassId) {
      this.examNames = [];
      this.draftOnlyExamNames = new Set();
      return;
    }
    const publishedNames = new Set<string>();
    const allNames = new Set<string>();
    this.scopedExams().forEach((e: any) => {
      const prefix = this.examNamePrefix(e);
      if (!prefix) return;
      allNames.add(prefix);
      if (e.published) publishedNames.add(prefix);
    });
    this.draftOnlyExamNames = this.publishWorkflowEnabled
      ? new Set(Array.from(allNames).filter(n => !publishedNames.has(n)))
      : new Set();
    this.examNames = Array.from(allNames).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  }

  /** The exam held most recently (up to today) that is not a Draft. */
  private latestExamName(): string {
    const today = new Date().toISOString().slice(0, 10);
    let best = '';
    let bestDate = '';
    this.scopedExams().forEach((e: any) => {
      const name = this.examNamePrefix(e);
      if (!name || this.draftOnlyExamNames.has(name)) return;
      const d = (e.examDate || e.date || '').toString().slice(0, 10);
      if (d && d <= today && d >= bestDate) { bestDate = d; best = name; }
    });
    if (best) return best;
    const ready = this.examNames.filter(n => !this.draftOnlyExamNames.has(n));
    return ready[0] || '';
  }

  onAcademicYearChange(): void {
    this.selectedExamName = '';
    this.selectedClassId = '';
    this.selectedSectionId = '';
    this.selectedStudentId = '';
    this.classes = [];
    this.sections = [];
    this.students = [];
    this.reportCards = [];
    this.sectionCards = [];
    this.setFilteredCards([]);
    this.allExams = [];
    this.examNames = [];
    this.selection.clear();

    if (!this.selectedAcademicYearId) {
      this.syncFiltersToUrl();
      return;
    }
    forkJoin({
      classes: this.api.getClasses(this.selectedAcademicYearId),
      exams: this.api.getExams(),
    }).subscribe(({ classes: cRes, exams: eRes }) => {
      this.classes = cRes.data || [];
      this.allExams = (eRes?.data || []).filter((e: any) => e.academicYearId === this.selectedAcademicYearId);
      this.landOn();
    });
  }

  pickExam(name: string): void {
    if (name === this.selectedExamName) return;
    this.selectedExamName = name;
    this.onExamNameChange();
  }

  onExamNameChange(): void {
    this.selectedStudentId = '';
    this.reportCards = [];
    this.sectionCards = [];
    this.setFilteredCards([]);
    this.selection.clear();
    if (this.selectedClassId && this.selectedExamName) this.loadReportCards();
    this.syncFiltersToUrl();
  }

  onClassChange(): void {
    this.selectedSectionId = '';
    this.selectedStudentId = '';
    this.selectedExamName = '';
    this.students = [];
    this.reportCards = [];
    this.sectionCards = [];
    this.setFilteredCards([]);
    this.selection.clear();

    if (!this.selectedClassId) {
      this.sections = [];
      this.examNames = [];
      this.syncFiltersToUrl();
      return;
    }

    const cls = this.classes.find(c => c.classId === this.selectedClassId);
    this.sections = cls?.sections || [];
    // Land on the first section straight away.
    if (this.sections.length > 0) {
      this.selectedSectionId = this.sections[0].sectionId;
      this.onSectionChange();
    } else {
      this.recomputeExamNames();
      this.selectedExamName = this.latestExamName();
      if (this.selectedExamName) this.loadReportCards();
      this.syncFiltersToUrl();
    }
  }

  onSectionChange(): void {
    this.selectedStudentId = '';
    const previousName = this.selectedExamName;
    this.recomputeExamNames();
    // Keep the exam if this section held it too; otherwise the latest one.
    if (!previousName || !this.examNames.includes(previousName)) {
      this.selectedExamName = this.latestExamName();
    }
    this.reportCards = [];
    this.sectionCards = [];
    this.setFilteredCards([]);
    this.selection.clear();

    if (this.selectedSectionId) this.loadStudentsForSection();
    else this.students = [];

    // The section is a server filter: ask again for the new section.
    if (this.selectedClassId && this.selectedExamName) this.loadReportCards();
    this.syncFiltersToUrl();
  }

  onStudentChange(): void {
    this.selection.clear();
    if (this.selectedStudentId) {
      this.setFilteredCards(this.sectionCards.filter(rc => rc.studentId === this.selectedStudentId));
    } else {
      this.setFilteredCards([...this.sectionCards]);
    }
    this.syncFiltersToUrl();
  }

  private loadStudentsForSection(): void {
    this.api.getStudents(0, 200, {
      classId: this.selectedClassId,
      sectionId: this.selectedSectionId,
    }).subscribe((res) => {
      this.students = res.data?.content || [];
      this.studentSearch = '';
    });
  }

  loadReportCards(): void {
    if (!this.selectedClassId || !this.selectedAcademicYearId || !this.selectedExamName) return;
    // A Draft-only exam would come back as every student scoring 0; show the
    // "Not published" state instead.
    if (this.selectedIsDraftOnly) {
      this.reportCards = [];
      this.sectionCards = [];
      this.setFilteredCards([]);
      this.isLoading = false;
      return;
    }
    this.isLoading = true;
    this.selection.clear();
    const exam = this.selectedExamName;
    const section = this.selectedSectionId;

    // Students of the class, for roll numbers.
    this.api.getStudents(0, 200, { classId: this.selectedClassId }).subscribe({
      next: (res) => {
        (res.data?.content || []).forEach((s: any) => { this.studentMap[s.studentId] = s; });
      },
    });

    this.api.generateReportCards({
      classId: this.selectedClassId,
      sectionId: section || undefined,
      academicYearId: this.selectedAcademicYearId,
      studentIds: [],
      examType: exam,
    }).subscribe({
      next: (res) => {
        // A slower answer for an exam or section no longer picked is dropped.
        if (exam !== this.selectedExamName || section !== this.selectedSectionId) return;
        this.reportCards = res.data || [];
        let cards = [...this.reportCards];
        if (section) {
          // Students not resolved yet are kept; the server already filtered
          // by section, this only guards against a wider answer.
          cards = cards.filter(rc => {
            const student = this.studentMap[rc.studentId];
            return !student || student.sectionId === section;
          });
        }
        this.sectionCards = cards;
        this.setFilteredCards(this.selectedStudentId ? cards.filter(rc => rc.studentId === this.selectedStudentId) : cards);
        if (section && this.students.length === 0) this.loadStudentsForSection();
        this.isLoading = false;
        if (this.reportCards.length === 0) {
          this.snackBar.open('No students found with exam marks', 'Close', { duration: 3000 });
        }
      },
      error: (err) => {
        if (exam !== this.selectedExamName || section !== this.selectedSectionId) return;
        this.isLoading = false;
        this.snackBar.open(err?.error?.message || 'Failed to generate report cards', 'Close', { duration: 3000 });
      },
    });
  }

  getRollNumber(rc: any): string {
    const student = this.studentMap[rc.studentId];
    return student?.rollNumber || student?.admissionNumber || '-';
  }

  // ── Selection ──────────────────────────────────────────────

  isAllSelected(): boolean {
    const rows = this.viewRows;
    return rows.length > 0 && rows.every(rc => this.selection.isSelected(rc));
  }

  toggleAllRows(): void {
    if (this.isAllSelected()) this.selection.clear();
    else this.selection.select(...this.viewRows);
  }

  /** What the download button will download: the ticked rows, or every row shown. */
  get downloadTargets(): any[] {
    return this.selection.selected.length ? this.selection.selected : this.viewRows;
  }

  get downloadLabel(): string {
    if (this.isDownloadingAll) return 'Downloading…';
    const n = this.downloadTargets.length;
    return this.selection.selected.length ? `Download ${n} selected` : `Download all${n ? ' (' + n + ')' : ''}`;
  }

  // ── Actions ────────────────────────────────────────────────

  viewReportCard(rc: any): void {
    this.router.navigate(['/report-cards', rc.studentId], {
      queryParams: {
        examType: this.selectedExamName,
        academicYearId: this.selectedAcademicYearId,
      },
    });
  }

  // ── PDFs ───────────────────────────────────────────────────
  // Drawn here from the cards on screen, in the same A4 design as the
  // student login (letterhead, grade stamp, subject table, signatures).

  /** Settings → School Profile, for the letterhead. */
  private schoolProfile: any = null;
  private pdfLogo: Promise<PdfLogo | null> | null = null;

  private pdfContext(rc: any): StaffPdfContext {
    return {
      school: schoolForPdf(this.schoolProfile, this.authService.currentSchoolInfo),
      student: this.studentMap[rc.studentId] || null,
      sectionName: this.selectedSectionName,
    };
  }

  /** School logo for the PDF, loaded once. Left out if it can't be read in time. */
  private logo(): Promise<PdfLogo | null> {
    if (!this.pdfLogo) this.pdfLogo = loadLogo(schoolForPdf(this.schoolProfile, this.authService.currentSchoolInfo).logoUrl);
    return this.pdfLogo;
  }

  /** One student's PDF as a file, ready to save. */
  private async makePdf(rc: any): Promise<{ blob: Blob; name: string }> {
    const pdf = staffExamPdf({ ...rc, examType: rc.examType || this.selectedExamName }, this.pdfContext(rc), await this.logo());
    return { blob: pdf.output('blob'), name: examPdfName(rc, this.selectedExamName) };
  }

  async downloadPdf(rc: ReportCard): Promise<void> {
    try {
      const { blob, name } = await this.makePdf(rc);
      // Works in the Android app as well as in browsers.
      downloadOrOpenBlob(blob, name);
    } catch (e) {
      console.error('Report card PDF failed', e);
      this.snackBar.open('Could not create the PDF. Please try again.', 'Close', { duration: 3000 });
    }
  }

  async downloadAllPdfs(): Promise<void> {
    if (!this.selectedClassId || !this.selectedAcademicYearId) return;
    const cards = [...this.downloadTargets];
    if (cards.length === 0) return;

    this.isDownloadingAll = true;
    let completed = 0;
    let failed = 0;
    for (const rc of cards) {
      try {
        const { blob, name } = await this.makePdf(rc);
        downloadOrOpenBlob(blob, name);
        completed++;
      } catch (e) {
        console.error('Report card PDF failed', e);
        failed++;
      }
      // A short pause between files so the browser saves each one.
      await new Promise(r => setTimeout(r, 300));
    }
    this.isDownloadingAll = false;
    const msg = failed > 0 ? `Downloaded ${completed} PDFs, ${failed} failed` : `Downloaded ${completed} PDFs`;
    this.snackBar.open(msg, 'Close', { duration: 3000 });
  }
}
