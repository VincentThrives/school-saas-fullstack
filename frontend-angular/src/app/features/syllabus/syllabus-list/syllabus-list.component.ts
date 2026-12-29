import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatSelectModule } from '@angular/material/select';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { Subscription } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { SubjectService } from '../../../core/services/subject.service';
import { SchoolClass, AcademicYear, Syllabus, SyllabusTopic, UserRole, Teacher, TeacherSubjectAssignment } from '../../../core/models';

/** Which syllabi the list shows. */
export type SyllabusShow = 'all' | 'todo' | 'doing' | 'done' | 'behind';

/** One topic as a bead on the track. */
interface Bead {
  name: string;
  /** done, doing, todo, or late (planned date gone, not done). */
  k: 'done' | 'doing' | 'todo' | 'late';
  tip: string;
}

/** One syllabus, ready to show. */
export interface SyllabusCard {
  s: Syllabus;
  pct: number;
  beads: Bead[];
  /** Topics that should be done by today, from their planned dates. */
  planned: number;
  /** Planned by today but not done yet. */
  behind: number;
  /** Has planned dates at all, so the pace can be judged. */
  paced: boolean;
  state: 'todo' | 'doing' | 'done';
  /** The next topic to teach, with its planned date when there is one. */
  next: { name: string; when: string; late: boolean } | null;
  /** Where today falls on the track, % of topics planned by now. */
  todayAt: number;
  canEdit: boolean;
  /** The signed-in teacher's own syllabus: their name need not show. */
  isMine: boolean;
}

/** Filters kept while the teacher opens a syllabus and comes back. */
interface SavedFilters { year: string; classId: string; sectionId: string; subjectId: string; show: SyllabusShow }
let saved: SavedFilters | null = null;

const DAY_MS = 86400000;

@Component({
  selector: 'app-syllabus-list',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    MatSelectModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
    MatSnackBarModule,
  ],
  templateUrl: './syllabus-list.component.html',
  styleUrl: './syllabus-list.component.scss',
})
export class SyllabusListComponent implements OnInit, OnDestroy {
  classes: SchoolClass[] = [];
  academicYears: AcademicYear[] = [];
  syllabusList: Syllabus[] = [];
  isLoading = false;
  loadFailed = false;

  // Cascading filters
  selectedAcademicYearId = '';
  selectedClassId = '';
  selectedSectionId = '';
  selectedSubjectId = '';
  /** Shows only the syllabi in one state. */
  show: SyllabusShow = 'all';

  isAdmin = false;
  isTeacher = false;
  myTeacher: Teacher | null = null;
  myAssignments: TeacherSubjectAssignment[] = [];

  // Precomputed option arrays (recomputed from handlers, not from getters).
  classOptions: SchoolClass[] = [];
  sectionOptions: { sectionId: string; name: string }[] = [];
  subjectOptions: { id: string; name: string }[] = [];

  /** Every syllabus as a card, and the ones the state filter lets through. */
  cards: SyllabusCard[] = [];
  rows: SyllabusCard[] = [];
  counts = { all: 0, todo: 0, doing: 0, done: 0, behind: 0 };
  topics = { done: 0, total: 0, planned: 0, behind: 0, paced: false };

  // Delete dialog
  deleteDialogOpen = false;
  selectedForDelete: Syllabus | null = null;
  isDeleting = false;

  private subs = new Subscription();

  constructor(
    private api: ApiService,
    private authService: AuthService,
    private subjectService: SubjectService,
    private router: Router,
    private snackBar: MatSnackBar,
  ) {}

  ngOnInit(): void {
    this.isAdmin = this.authService.hasRole(UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL);
    this.isTeacher = this.authService.hasRole(UserRole.TEACHER);

    // Coming back from a syllabus: put the filters back.
    const back = saved;
    if (back) {
      this.selectedClassId = back.classId;
      this.selectedSectionId = back.sectionId;
      this.selectedSubjectId = back.subjectId;
      this.show = back.show;
    }

    this.subjectService.loadSubjects();
    // Subject names can arrive after a section is picked: refresh the list.
    this.subs.add(this.subjectService.getSubjects().subscribe(() => this.recomputeSubjectOptions()));

    this.api.getClasses().subscribe({
      next: (res) => {
        this.classes = res.data || [];
        this.recomputeAllOptions();
      },
      error: () => { this.classes = []; this.classOptions = []; },
    });

    this.api.getAcademicYears().subscribe({
      next: (res) => {
        this.academicYears = res.data || [];
        const current = this.academicYears.find((ay) => ay.current);
        if (back && (back.year === '' || this.academicYears.some(y => y.academicYearId === back.year))) {
          this.selectedAcademicYearId = back.year;
        } else if (current) {
          this.selectedAcademicYearId = current.academicYearId;
        }

        if (this.isTeacher) {
          // Teacher: fetch own profile AND assignments for subject/class narrowing.
          this.api.getMyTeacherProfile().subscribe({
            next: (t) => {
              this.myTeacher = t?.data || null;
              this.recomputeAllOptions();
              this.rebuild();
            },
          });
          this.api.getMyTeacherAssignments(this.selectedAcademicYearId).subscribe({
            next: (res) => {
              this.myAssignments = res?.data || [];
              this.recomputeAllOptions();
              this.loadSyllabus();
            },
            error: () => {
              this.myAssignments = [];
              this.recomputeAllOptions();
              this.loadSyllabus();
            },
          });
        } else {
          this.loadSyllabus();
        }
      },
      error: () => this.loadSyllabus(),
    });
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  // ── Cascading options (precomputed, NOT getters) ────────────────────

  /** What the teacher teaches: the assignments list, plus the older field on
   *  the teacher record for teachers set up before it. */
  private teaches(): { classId: string; sectionId?: string; subjectId: string }[] {
    const out: { classId: string; sectionId?: string; subjectId: string }[] = [];
    for (const a of this.myAssignments || []) {
      if (a.status === 'ARCHIVED') continue;
      if (this.selectedAcademicYearId && a.academicYearId && a.academicYearId !== this.selectedAcademicYearId) continue;
      out.push({ classId: a.classId, sectionId: a.sectionId, subjectId: a.subjectId || '' });
    }
    for (const a of (this.myTeacher?.classSubjectAssignments || []) as any[]) {
      out.push({ classId: a.classId, sectionId: a.sectionId, subjectId: a.subjectId });
    }
    return out;
  }

  private recomputeAllOptions(): void {
    this.recomputeClassOptions();
    this.recomputeSectionOptions();
    this.recomputeSubjectOptions();
  }

  /** Show classes matching the selected AY; fall back to all classes if that yields zero.
   *  For teachers, narrow to the classes they teach. */
  private recomputeClassOptions(): void {
    let list = this.classes;
    if (this.selectedAcademicYearId) {
      const narrowed = list.filter(c => (c as any).academicYearId === this.selectedAcademicYearId);
      if (narrowed.length > 0) list = narrowed;
    }
    const mine = this.teaches();
    if (this.isTeacher && mine.length) {
      const allowed = new Set(mine.map(a => a.classId));
      list = list.filter(c => allowed.has(c.classId));
    }
    this.classOptions = list;
  }

  private recomputeSectionOptions(): void {
    const cls = this.classes.find(c => c.classId === this.selectedClassId);
    if (!cls || !cls.sections) { this.sectionOptions = []; return; }
    let list: any[] = cls.sections.map(s => ({
      sectionId: (s as any).sectionId,
      name: (s as any).name,
    }));
    if (this.isTeacher) {
      const mine = this.teaches().filter(a => a.classId === this.selectedClassId);
      // An assignment with no section covers the whole class.
      if (mine.length && !mine.some(a => !a.sectionId)) {
        const secIds = new Set(mine.map(a => a.sectionId));
        list = list.filter(s => secIds.has(s.sectionId));
      }
    }
    this.sectionOptions = list;
  }

  /** Subjects load only when both Class and Section are selected, from that Section's subjectIds.
   *  For teachers, narrow further to subjects they're assigned to for that class/section. */
  private recomputeSubjectOptions(): void {
    if (!this.selectedClassId || !this.selectedSectionId) { this.subjectOptions = []; return; }
    const cls = this.classes.find(c => c.classId === this.selectedClassId);
    if (!cls) { this.subjectOptions = []; return; }
    const section = (cls.sections || []).find(sec => (sec as any).sectionId === this.selectedSectionId);
    if (!section) { this.subjectOptions = []; return; }
    const ids = new Set<string>((section as any).subjectIds || []);
    let all = Array.from(ids).map(id => ({
      id,
      name: this.subjectService.getSubjectName(id),
    }));
    const mine = this.teaches();
    if (this.isTeacher && mine.length) {
      const allowed = new Set(mine
        .filter(a => a.classId === this.selectedClassId && (!a.sectionId || a.sectionId === this.selectedSectionId))
        .map(a => a.subjectId));
      all = all.filter(s => allowed.has(s.id));
    }
    this.subjectOptions = all;
  }

  // ── Handlers ─────────────────────────────────────────────────────────

  onYearChange(): void {
    this.selectedClassId = '';
    this.selectedSectionId = '';
    this.selectedSubjectId = '';
    this.recomputeClassOptions();
    this.sectionOptions = [];
    this.subjectOptions = [];
    this.loadSyllabus();
  }

  onClassChange(): void {
    this.selectedSectionId = '';
    this.selectedSubjectId = '';
    this.recomputeSectionOptions();
    this.recomputeSubjectOptions();
    this.loadSyllabus();
  }

  onSectionChange(): void {
    this.selectedSubjectId = '';
    this.recomputeSubjectOptions();
    this.loadSyllabus();
  }

  onSubjectChange(): void {
    this.loadSyllabus();
  }

  setShow(k: SyllabusShow): void {
    this.show = this.show === k && k !== 'all' ? 'all' : k;
    this.applyShow();
    this.remember();
  }

  clearFilters(): void {
    const current = this.academicYears.find(ay => ay.current);
    this.selectedAcademicYearId = current?.academicYearId || '';
    this.selectedClassId = '';
    this.selectedSectionId = '';
    this.selectedSubjectId = '';
    this.show = 'all';
    this.recomputeAllOptions();
    this.loadSyllabus();
  }

  get hasFilters(): boolean {
    const current = this.academicYears.find(ay => ay.current)?.academicYearId || '';
    return !!(this.selectedClassId || this.selectedSectionId || this.selectedSubjectId
      || this.show !== 'all' || this.selectedAcademicYearId !== current);
  }

  loadSyllabus(): void {
    this.isLoading = true;
    this.loadFailed = false;
    this.remember();
    const params: any = {};
    if (this.selectedAcademicYearId) params.academicYearId = this.selectedAcademicYearId;
    if (this.selectedClassId) params.classId = this.selectedClassId;
    if (this.selectedSectionId) params.sectionId = this.selectedSectionId;
    if (this.selectedSubjectId) params.subjectId = this.selectedSubjectId;
    if (this.isTeacher) params.mine = true;

    this.api.getSyllabusList(params).subscribe({
      next: (res) => {
        this.syllabusList = res.data || [];
        this.isLoading = false;
        this.rebuild();
      },
      error: () => {
        this.syllabusList = [];
        this.isLoading = false;
        this.loadFailed = true;
        this.rebuild();
      },
    });
  }

  // ── Stats ────────────────────────────────────────────────────────────

  get totalCount(): number { return this.syllabusList.length; }
  get inProgressCount(): number {
    return this.syllabusList.filter(s => s.progressPercentage > 0 && s.progressPercentage < 100).length;
  }
  get completedCount(): number {
    return this.syllabusList.filter(s => s.progressPercentage >= 100).length;
  }
  get averageProgress(): number {
    if (this.syllabusList.length === 0) return 0;
    const sum = this.syllabusList.reduce((a, s) => a + (s.progressPercentage || 0), 0);
    return Math.round(sum / this.syllabusList.length);
  }

  /** Where the topics stand against their planned dates. */
  get paceText(): string {
    if (!this.topics.paced) return 'No planned dates yet';
    if (this.topics.behind > 0) return `${this.topics.behind} topic${this.topics.behind === 1 ? '' : 's'} behind plan`;
    return 'On track with the plan';
  }

  // ── UI helpers ───────────────────────────────────────────────────────

  canModify(s: Syllabus): boolean {
    if (this.isAdmin) return true;
    if (!this.isTeacher || !this.myTeacher) return false;
    // Direct ownership
    if (s.teacherId && this.myTeacher.teacherId === s.teacherId) return true;
    // New canonical source — TeacherSubjectAssignment collection
    const hit = (this.myAssignments || []).some(a =>
      a.classId === s.classId
      && (a.status !== 'ARCHIVED')
      && a.subjectId === s.subjectId
      && (!a.sectionId || !s.sectionId || a.sectionId === s.sectionId));
    if (hit) return true;
    // Legacy fallback — old inline field (pre-migration teachers)
    const assigns = this.myTeacher.classSubjectAssignments || [];
    return assigns.some((a: any) =>
      a.classId === s.classId
      && (!a.sectionId || !s.sectionId || a.sectionId === s.sectionId)
      && a.subjectId === s.subjectId,
    );
  }

  trackCard(_: number, c: SyllabusCard): string {
    return c.s.syllabusId;
  }

  // ── Building the cards ───────────────────────────────────────────────

  private rebuild(): void {
    const today = this.today();
    this.cards = this.syllabusList.map(s => this.toCard(s, today));

    const c = { all: this.cards.length, todo: 0, doing: 0, done: 0, behind: 0 };
    const t = { done: 0, total: 0, planned: 0, behind: 0, paced: false };
    for (const card of this.cards) {
      c[card.state]++;
      if (card.behind > 0) c.behind++;
      t.done += card.s.completedTopics || 0;
      t.total += card.s.totalTopics || 0;
      t.planned += card.planned;
      t.behind += card.behind;
      if (card.paced) t.paced = true;
    }
    this.counts = c;
    this.topics = t;
    if (this.show !== 'all' && !c[this.show]) this.show = 'all';
    this.applyShow();
  }

  private applyShow(): void {
    const list = this.show === 'all' ? this.cards
      : this.show === 'behind' ? this.cards.filter(c => c.behind > 0)
      : this.cards.filter(c => c.state === this.show);
    // Behind first, then the least covered, so what needs work is on top.
    this.rows = [...list].sort((a, b) =>
      (b.behind > 0 ? 1 : 0) - (a.behind > 0 ? 1 : 0)
      || a.pct - b.pct
      || (a.s.subjectName || '').localeCompare(b.s.subjectName || '')
      || (a.s.className || '').localeCompare(b.s.className || '', undefined, { numeric: true }));
  }

  private toCard(s: Syllabus, today: Date): SyllabusCard {
    const topics: SyllabusTopic[] = Array.isArray(s.topics) ? s.topics : [];
    const pct = Math.max(0, Math.min(100, Math.round(s.progressPercentage || 0)));
    let planned = 0;
    let behind = 0;
    let paced = false;
    const beads: Bead[] = topics.map(t => {
      const due = this.parseDate(t.plannedDate);
      if (due) paced = true;
      const isDue = !!due && due.getTime() <= today.getTime();
      if (isDue) planned++;
      const late = isDue && t.status !== 'COMPLETED';
      if (late) behind++;
      const k: Bead['k'] = t.status === 'COMPLETED' ? 'done' : late ? 'late' : t.status === 'IN_PROGRESS' ? 'doing' : 'todo';
      const word = k === 'done' ? 'Done' : k === 'doing' ? `In progress${t.completionPercentage ? ' · ' + t.completionPercentage + '%' : ''}`
        : k === 'late' ? 'Not done, planned date passed' : 'Not started';
      return { name: t.topicName, k, tip: `${t.topicName} · ${word}${due ? ' · planned ' + this.short(due) : ''}` };
    });

    // The next topic: the first one not done, in the syllabus order.
    const open = topics.find(t => t.status !== 'COMPLETED');
    let next: SyllabusCard['next'] = null;
    if (open) {
      const due = this.parseDate(open.plannedDate);
      const late = !!due && due.getTime() < today.getTime();
      next = { name: open.topicName, when: due ? (late ? `was due ${this.short(due)}` : this.relative(due, today)) : '', late };
    }

    const state: SyllabusCard['state'] = pct >= 100 ? 'done' : pct > 0 ? 'doing' : 'todo';
    return {
      s,
      pct,
      beads,
      planned,
      behind,
      paced,
      state,
      next,
      todayAt: topics.length && paced ? Math.round((planned / topics.length) * 100) : -1,
      canEdit: this.canModify(s),
      isMine: this.isTeacher && !!s.teacherId && s.teacherId === this.myTeacher?.teacherId,
    };
  }

  private remember(): void {
    saved = {
      year: this.selectedAcademicYearId,
      classId: this.selectedClassId,
      sectionId: this.selectedSectionId,
      subjectId: this.selectedSubjectId,
      show: this.show,
    };
  }

  private parseDate(v: any): Date | null {
    if (!v) return null;
    if (Array.isArray(v) && v.length >= 3) return new Date(+v[0], +v[1] - 1, +v[2]);
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }

  private short(d: Date): string {
    return `${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]}`;
  }

  private relative(d: Date, today: Date): string {
    const n = Math.round((d.getTime() - today.getTime()) / DAY_MS);
    if (n === 0) return 'due today';
    if (n === 1) return 'due tomorrow';
    if (n < 14) return `due in ${n} days`;
    return `due ${this.short(d)}`;
  }

  private today(): Date {
    const t = new Date();
    return new Date(t.getFullYear(), t.getMonth(), t.getDate());
  }

  // ── Navigation ───────────────────────────────────────────────────────

  viewDetail(syllabusId: string): void {
    this.router.navigate(['/syllabus', syllabusId]);
  }

  editSyllabus(event: Event, s: Syllabus): void {
    event.stopPropagation();
    this.router.navigate(['/syllabus', s.syllabusId, 'edit']);
  }

  createSyllabus(): void {
    this.router.navigate(['/syllabus/new']);
  }

  // ── Delete ────────────────────────────────────────────────────────────

  confirmDelete(event: Event, s: Syllabus): void {
    event.stopPropagation();
    this.selectedForDelete = s;
    this.deleteDialogOpen = true;
  }

  cancelDelete(): void {
    this.deleteDialogOpen = false;
    this.selectedForDelete = null;
  }

  deleteSyllabus(): void {
    if (!this.selectedForDelete) return;
    this.isDeleting = true;
    const id = this.selectedForDelete.syllabusId;
    this.api.deleteSyllabus(id).subscribe({
      next: () => {
        this.snackBar.open('Syllabus deleted', 'Close', { duration: 2500 });
        this.isDeleting = false;
        this.deleteDialogOpen = false;
        this.selectedForDelete = null;
        this.loadSyllabus();
      },
      error: (err) => {
        this.snackBar.open(err?.error?.message || 'Failed to delete syllabus', 'Close', { duration: 3000 });
        this.isDeleting = false;
      },
    });
  }
}
