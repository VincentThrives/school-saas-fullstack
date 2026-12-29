import { Component, ElementRef, Injectable, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute, RouterLink } from '@angular/router';
import { MatSelectModule } from '@angular/material/select';
import { MatIconModule } from '@angular/material/icon';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { DateAdapter, MAT_DATE_FORMATS, MAT_DATE_LOCALE, NativeDateAdapter } from '@angular/material/core';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { Subscription } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { SubjectService } from '../../../core/services/subject.service';
import { SchoolClass, AcademicYear, UserRole, Teacher, CreateSyllabusRequest, TeacherSubjectAssignment, SyllabusTopicStatus } from '../../../core/models';

interface TopicRow {
  topicId?: string;
  topicName: string;
  description: string;
  plannedDate: any;
  /** Progress so far (edit only); shown, never sent. */
  status?: SyllabusTopicStatus;
  pct?: number;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The date fields read "29 Dec 2026", the same as the tracker pages. */
@Injectable()
class ShortDateAdapter extends NativeDateAdapter {
  override format(date: Date, displayFormat: any): string {
    if (displayFormat?.short) return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
    return super.format(date, displayFormat);
  }
}

const DATE_FORMATS = {
  parse: { dateInput: null },
  display: {
    dateInput: { short: true },
    monthYearLabel: { year: 'numeric', month: 'short' },
    dateA11yLabel: { year: 'numeric', month: 'long', day: 'numeric' },
    monthYearA11yLabel: { year: 'numeric', month: 'long' },
  },
};

@Component({
  selector: 'app-syllabus-form',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    MatSelectModule,
    MatIconModule,
    MatDatepickerModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
    MatSnackBarModule,
  ],
  providers: [
    { provide: DateAdapter, useClass: ShortDateAdapter },
    { provide: MAT_DATE_FORMATS, useValue: DATE_FORMATS },
    { provide: MAT_DATE_LOCALE, useValue: 'en-GB' },
  ],
  templateUrl: './syllabus-form.component.html',
  styleUrl: './syllabus-form.component.scss',
})
export class SyllabusFormComponent implements OnInit, OnDestroy {
  isEdit = false;
  syllabusId = '';

  classes: SchoolClass[] = [];
  academicYears: AcademicYear[] = [];

  selectedAcademicYearId = '';
  selectedClassId = '';
  selectedSectionId = '';
  selectedSubjectId = '';

  topics: TopicRow[] = [{ topicName: '', description: '', plannedDate: '' }];

  isLoading = false;
  isSaving = false;
  loadFailed = false;
  /** Set after a save with something missing, to mark the empty fields. */
  tried = false;

  /** The saved class and subject, shown when a teacher edits. */
  scope: { year: string; cls: string; sec: string; subject: string } | null = null;

  /** "Add many" box: one topic per line. */
  bulkOpen = false;
  bulkText = '';

  isTeacher = false;
  myTeacher: Teacher | null = null;
  myAssignments: TeacherSubjectAssignment[] = [];

  // Precomputed option arrays
  classOptions: SchoolClass[] = [];
  sectionOptions: { sectionId: string; name: string }[] = [];
  subjectOptions: { id: string; name: string }[] = [];

  private subs = new Subscription();

  constructor(
    private api: ApiService,
    private authService: AuthService,
    private subjectService: SubjectService,
    private router: Router,
    private route: ActivatedRoute,
    private snackBar: MatSnackBar,
    private host: ElementRef<HTMLElement>,
  ) {}

  ngOnInit(): void {
    this.isTeacher = this.authService.hasRole(UserRole.TEACHER)
                  && !this.authService.hasRole(UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL);
    this.subjectService.loadSubjects();
    // Subject names can arrive after a section is picked: refresh the list.
    this.subs.add(this.subjectService.getSubjects().subscribe(() => this.recomputeSubjectOptions()));

    this.api.getClasses().subscribe({
      next: (res) => { this.classes = res.data || []; this.recomputeClassOptions(); this.recomputeSectionOptions(); this.recomputeSubjectOptions(); },
      error: () => { this.classes = []; this.classOptions = []; },
    });
    this.api.getAcademicYears().subscribe((res) => {
      this.academicYears = res.data || [];
      const current = this.academicYears.find((ay) => ay.current);
      if (current && !this.selectedAcademicYearId) this.selectedAcademicYearId = current.academicYearId;
      this.recomputeClassOptions();
    });

    if (this.isTeacher) {
      this.api.getMyTeacherProfile().subscribe({
        next: (t) => {
          this.myTeacher = t?.data || null;
          this.recomputeClassOptions();
          this.recomputeSectionOptions();
          this.recomputeSubjectOptions();
        },
      });
      this.api.getMyTeacherAssignments().subscribe({
        next: (res) => {
          this.myAssignments = res?.data || [];
          this.recomputeClassOptions();
          this.recomputeSectionOptions();
          this.recomputeSubjectOptions();
        },
      });
    }

    const id = this.route.snapshot.paramMap.get('syllabusId');
    if (id) {
      this.isEdit = true;
      this.syllabusId = id;
      this.loadSyllabus(id);
    }
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  /** A teacher cannot move a saved syllabus to another class or subject
   *  (the server keeps the old ones), so those fields are locked. */
  get lockScope(): boolean {
    return this.isEdit && this.isTeacher;
  }

  /** Union view of the new assignment collection + the legacy inline field,
   *  normalized to { classId, sectionId, subjectId } for the narrowing logic. */
  private get effectiveAssignments(): { classId: string; sectionId?: string; subjectId: string }[] {
    const out: { classId: string; sectionId?: string; subjectId: string }[] = [];
    for (const a of this.myAssignments || []) {
      if (a.status === 'ARCHIVED') continue;
      if (!a.classId || !a.subjectId) continue;
      out.push({ classId: a.classId, sectionId: a.sectionId, subjectId: a.subjectId });
    }
    const legacy = (this.myTeacher?.classSubjectAssignments || []) as any[];
    for (const a of legacy) {
      if (!a.classId || !a.subjectId) continue;
      out.push({ classId: a.classId, sectionId: a.sectionId, subjectId: a.subjectId });
    }
    return out;
  }

  // ── Cascading options (precomputed, NOT getters) ────────────────────

  private recomputeClassOptions(): void {
    let list = this.classes;
    if (this.selectedAcademicYearId) {
      const narrowed = list.filter(c => (c as any).academicYearId === this.selectedAcademicYearId);
      if (narrowed.length > 0) list = narrowed;
    }
    if (this.isTeacher) {
      const allowed = new Set(this.effectiveAssignments.map(a => a.classId));
      if (allowed.size > 0) list = list.filter(c => allowed.has(c.classId));
    }
    this.classOptions = list;
  }

  private recomputeSectionOptions(): void {
    const cls = this.classes.find(c => c.classId === this.selectedClassId);
    if (!cls || !cls.sections) { this.sectionOptions = []; return; }
    let list: any[] = cls.sections.map(s => ({ sectionId: (s as any).sectionId, name: (s as any).name }));
    if (this.isTeacher) {
      const mine = this.effectiveAssignments.filter(a => a.classId === this.selectedClassId);
      const hasWildcard = mine.some(a => !a.sectionId);
      const secIds = new Set(mine.map(a => a.sectionId).filter(Boolean) as string[]);
      if (!hasWildcard && secIds.size > 0) {
        list = list.filter(s => secIds.has(s.sectionId));
      }
    }
    this.sectionOptions = list;
  }

  /** Subjects only resolve once a specific Section has been selected. */
  private recomputeSubjectOptions(): void {
    if (!this.selectedClassId || !this.selectedSectionId) { this.subjectOptions = []; return; }
    const cls = this.classes.find(c => c.classId === this.selectedClassId);
    if (!cls) { this.subjectOptions = []; return; }
    const section = (cls.sections || []).find(sec => (sec as any).sectionId === this.selectedSectionId);
    if (!section) { this.subjectOptions = []; return; }

    const ids = new Set<string>((section as any).subjectIds || []);
    let all = Array.from(ids).map(id => ({ id, name: this.subjectService.getSubjectName(id) }));
    if (this.isTeacher) {
      const allowed = new Set(
        this.effectiveAssignments
          .filter(a => a.classId === this.selectedClassId
            && (!a.sectionId || a.sectionId === this.selectedSectionId))
          .map(a => a.subjectId));
      if (allowed.size > 0) all = all.filter(s => allowed.has(s.id));
    }
    this.subjectOptions = all;
  }

  // ── Handlers ───────────────────────────────────────────────────────

  onYearChange(): void {
    this.selectedClassId = '';
    this.selectedSectionId = '';
    this.selectedSubjectId = '';
    this.recomputeClassOptions();
    this.sectionOptions = [];
    this.subjectOptions = [];
  }

  onClassChange(): void {
    this.selectedSectionId = '';
    this.selectedSubjectId = '';
    this.recomputeSectionOptions();
    this.recomputeSubjectOptions();
  }

  onSectionChange(): void {
    this.selectedSubjectId = '';
    this.recomputeSubjectOptions();
  }

  // ── Load for edit ───────────────────────────────────────────────────

  loadSyllabus(id: string = this.syllabusId): void {
    this.isLoading = true;
    this.loadFailed = false;
    this.api.getSyllabusById(id).subscribe({
      next: (res) => {
        const s = res.data;
        this.selectedAcademicYearId = s.academicYearId;
        this.selectedClassId = s.classId;
        this.selectedSectionId = s.sectionId || '';
        this.selectedSubjectId = s.subjectId;
        this.scope = { year: s.academicYearLabel, cls: s.className, sec: s.sectionName || '', subject: s.subjectName };
        this.topics = (s.topics || []).map((t) => ({
          topicId: t.topicId,
          topicName: t.topicName,
          description: t.description || '',
          plannedDate: t.plannedDate || '',
          status: t.status,
          pct: t.status === 'COMPLETED' ? 100 : (t.completionPercentage || 0),
        }));
        if (this.topics.length === 0) this.topics.push(this.blank());
        this.recomputeClassOptions();
        this.recomputeSectionOptions();
        this.recomputeSubjectOptions();
        this.isLoading = false;
      },
      error: () => {
        this.isLoading = false;
        this.loadFailed = true;
      },
    });
  }

  // ── Topics list ─────────────────────────────────────────────────────

  private blank(): TopicRow {
    return { topicName: '', description: '', plannedDate: '' };
  }

  addTopic(): void {
    this.topics.push(this.blank());
    this.focusName(this.topics.length - 1);
  }

  removeTopic(index: number): void {
    if (this.topics.length > 1) this.topics.splice(index, 1);
  }

  /** Enter on a topic goes to the next one, adding a row at the end. */
  onEnter(event: Event, i: number): void {
    event.preventDefault();
    if (i === this.topics.length - 1) {
      if (!this.topics[i].topicName.trim()) return;
      this.topics.push(this.blank());
    }
    this.focusName(i + 1);
  }

  private focusName(i: number): void {
    setTimeout(() => this.host.nativeElement.querySelector<HTMLInputElement>(`#sf-name-${i}`)?.focus());
  }

  get bulkLines(): string[] {
    return this.bulkText.split(/\r?\n/)
      .map(l => l.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, '').trim())
      .filter(Boolean);
  }

  /** Adds every line of the box as a topic, filling empty rows first. */
  addBulk(): void {
    const lines = this.bulkLines;
    if (!lines.length) return;
    this.topics = this.topics.filter(t => t.topicName.trim() || t.description.trim() || t.plannedDate || t.topicId);
    for (const name of lines) this.topics.push({ ...this.blank(), topicName: name });
    this.bulkText = '';
    this.bulkOpen = false;
    this.snackBar.open(lines.length === 1 ? '1 topic added' : `${lines.length} topics added`, 'Close', { duration: 2500 });
  }

  /** Empty dates after a dated topic get one week after the topic above. */
  get canFillDates(): boolean {
    let seen = false;
    for (const t of this.topics) {
      if (this.toDate(t.plannedDate)) seen = true;
      else if (seen) return true;
    }
    return false;
  }

  fillDates(): void {
    let last: Date | null = null;
    let filled = 0;
    for (const t of this.topics) {
      const d = this.toDate(t.plannedDate);
      if (d) { last = d; continue; }
      if (!last) continue;
      last = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 7);
      t.plannedDate = this.formatDate(last);
      filled++;
    }
    if (filled) this.snackBar.open(`Planned dates added to ${filled} ${filled === 1 ? 'topic' : 'topics'}, a week apart`, 'Close', { duration: 3000 });
  }

  clearDate(t: TopicRow): void {
    t.plannedDate = '';
  }

  get namedCount(): number {
    return this.topics.filter(t => t.topicName && t.topicName.trim()).length;
  }

  get datedCount(): number {
    return this.topics.filter(t => t.topicName && t.topicName.trim() && this.toDate(t.plannedDate)).length;
  }

  rowKind(t: TopicRow): string {
    if (t.status === 'COMPLETED') return 'done';
    if ((t.pct || 0) > 0 || t.status === 'IN_PROGRESS') return 'doing';
    return 'todo';
  }

  rowTip(t: TopicRow): string {
    if (t.status === 'COMPLETED') return 'Already done. Removing it removes its progress.';
    if ((t.pct || 0) > 0) return `${t.pct}% taught. Removing it removes its progress.`;
    return '';
  }

  // ── Save ────────────────────────────────────────────────────────────

  private toDate(v: any): Date | null {
    if (!v) return null;
    if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }

  private formatDate(v: any): string {
    if (!v) return '';
    if (typeof v === 'string') return v;
    try {
      const d = new Date(v);
      if (isNaN(d.getTime())) return '';
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return `${yyyy}-${mm}-${dd}`;
    } catch { return ''; }
  }

  save(): void {
    const validTopics = this.topics
      .filter((t) => t.topicName && t.topicName.trim())
      .map(t => ({
        topicId: t.topicId,
        topicName: t.topicName.trim(),
        description: t.description?.trim() || undefined,
        plannedDate: this.formatDate(t.plannedDate) || undefined,
      }));

    if (!this.selectedClassId || !this.selectedSectionId || !this.selectedSubjectId
        || !this.selectedAcademicYearId || validTopics.length === 0) {
      this.tried = true;
      this.snackBar.open('Please select academic year, class, section, subject and add at least one topic.',
        'Close', { duration: 3000 });
      return;
    }

    this.isSaving = true;
    const req: CreateSyllabusRequest = {
      classId: this.selectedClassId,
      sectionId: this.selectedSectionId,
      subjectId: this.selectedSubjectId,
      subjectName: this.subjectService.getSubjectName(this.selectedSubjectId),
      academicYearId: this.selectedAcademicYearId,
      topics: validTopics,
    };

    const obs = this.isEdit
      ? this.api.updateSyllabus(this.syllabusId, req)
      : this.api.createSyllabus(req);

    obs.subscribe({
      next: () => {
        this.isSaving = false;
        this.snackBar.open(this.isEdit ? 'Syllabus updated' : 'Syllabus created', 'Close', { duration: 2500 });
        this.router.navigate(['/syllabus']);
      },
      error: (err) => {
        this.isSaving = false;
        this.snackBar.open(err?.error?.message || 'Failed to save syllabus', 'Close', { duration: 3500 });
      },
    });
  }

  cancel(): void {
    this.router.navigate(['/syllabus']);
  }
}
