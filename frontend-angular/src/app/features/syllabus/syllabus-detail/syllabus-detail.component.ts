import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import {
  Syllabus,
  SyllabusTopic,
  SyllabusTopicStatus,
  UserRole,
  Teacher,
  TeacherSubjectAssignment,
  UpdateTopicStatusRequest,
} from '../../../core/models';

/** done, in progress, late (planned date gone, not done), not started. */
type Kind = 'done' | 'doing' | 'late' | 'todo';
type Show = 'all' | 'open' | 'late' | 'done';

interface TopicView {
  t: SyllabusTopic;
  no: number;
  kind: Kind;
  /** 0–100; a done topic always counts as 100. */
  pct: number;
  date: Date | null;
  dateText: string;
  whenText: string;
  doneOn: string;
  /** Month name, set on the first row of each month in the list shown. */
  month: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

@Component({
  selector: 'app-syllabus-detail',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    MatIconModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
    MatSnackBarModule,
  ],
  templateUrl: './syllabus-detail.component.html',
  styleUrl: './syllabus-detail.component.scss',
})
export class SyllabusDetailComponent implements OnInit {
  syllabus: Syllabus | null = null;
  isLoading = false;
  isUpdating = false;
  loadFailed = false;
  /** The topic being saved right now. */
  busyId: string | null = null;

  isAdmin = false;
  isTeacher = false;
  myTeacher: Teacher | null = null;
  myAssignments: TeacherSubjectAssignment[] = [];

  readonly steps = [0, 25, 50, 75, 100];
  show: Show = 'all';

  views: TopicView[] = [];
  rows: TopicView[] = [];
  /** Index in rows where the "Today" line goes; -1 when there is none. */
  todayAt = -1;
  counts = { all: 0, open: 0, late: 0, done: 0, doing: 0 };
  next: TopicView | null = null;
  /** Topics the plan says should be done by today. */
  plannedByToday = 0;
  hasDates = false;
  todayText = '';

  private syllabusId = '';

  constructor(
    private api: ApiService,
    private authService: AuthService,
    private route: ActivatedRoute,
    private router: Router,
    private snackBar: MatSnackBar,
  ) {}

  ngOnInit(): void {
    this.isAdmin = this.authService.hasRole(UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL);
    this.isTeacher = this.authService.hasRole(UserRole.TEACHER);

    if (this.isTeacher) {
      this.api.getMyTeacherProfile().subscribe({
        next: (t) => { this.myTeacher = t?.data || null; },
      });
      // Fetch this teacher's assignments across all years so canModify works
      // regardless of which year the syllabus belongs to.
      this.api.getMyTeacherAssignments().subscribe({
        next: (res) => { this.myAssignments = res?.data || []; },
        error: () => { this.myAssignments = []; },
      });
    }

    const id = this.route.snapshot.paramMap.get('syllabusId');
    if (id) {
      this.syllabusId = id;
      this.loadSyllabus(id);
    }
  }

  loadSyllabus(id: string = this.syllabusId): void {
    this.isLoading = true;
    this.loadFailed = false;
    this.api.getSyllabusById(id).subscribe({
      next: (res) => {
        this.syllabus = res.data;
        this.isLoading = false;
        this.rebuild();
      },
      error: () => {
        this.isLoading = false;
        this.loadFailed = true;
        this.snackBar.open('Failed to load syllabus', 'Close', { duration: 3000 });
      },
    });
  }

  // ── Permission ────────────────────────────────────────────────────

  get canModify(): boolean {
    if (!this.syllabus) return false;
    if (this.isAdmin) return true;
    if (!this.isTeacher || !this.myTeacher) return false;
    if (this.syllabus.teacherId && this.myTeacher.teacherId === this.syllabus.teacherId) return true;
    // New canonical source first
    const s = this.syllabus;
    const hit = (this.myAssignments || []).some(a =>
      a.classId === s.classId
      && (a.status !== 'ARCHIVED')
      && a.subjectId === s.subjectId
      && (!a.sectionId || !s.sectionId || a.sectionId === s.sectionId));
    if (hit) return true;
    // Legacy fallback
    const assigns = this.myTeacher.classSubjectAssignments || [];
    return assigns.some((a: any) =>
      a.classId === s.classId
      && (!a.sectionId || !s.sectionId || a.sectionId === s.sectionId)
      && a.subjectId === s.subjectId,
    );
  }

  // ── What the page shows ───────────────────────────────────────────

  get classLabel(): string {
    const s = this.syllabus;
    if (!s) return '';
    return s.className + (s.sectionName ? ' - ' + s.sectionName : '');
  }

  get progress(): number {
    return Math.round(this.syllabus?.progressPercentage || 0);
  }

  get paceText(): string {
    if (!this.hasDates) return 'No planned dates yet';
    if (this.counts.late > 0) return this.counts.late === 1 ? '1 topic late' : `${this.counts.late} topics late`;
    return 'On track with the plan';
  }

  private rebuild(): void {
    const topics = this.syllabus?.topics || [];
    const today = this.today();
    this.todayText = `${today.getDate()} ${MONTHS[today.getMonth()]}`;
    this.views = topics.map((t, i) => this.toView(t, i, today));
    const v = this.views;
    this.counts = {
      all: v.length,
      open: v.filter(x => x.kind !== 'done').length,
      late: v.filter(x => x.kind === 'late').length,
      done: v.filter(x => x.kind === 'done').length,
      doing: v.filter(x => x.kind === 'doing' || (x.kind === 'late' && x.pct > 0)).length,
    };
    this.hasDates = v.some(x => x.date);
    this.plannedByToday = v.filter(x => x.date && x.date.getTime() <= today.getTime()).length;
    this.next = v.find(x => x.kind !== 'done') || null;
    if (this.show !== 'all' && this.counts[this.show] === 0) this.show = 'all';
    this.applyShow();
  }

  private toView(t: SyllabusTopic, i: number, today: Date): TopicView {
    const date = this.parseDate(t.plannedDate);
    const done = t.status === 'COMPLETED';
    const late = !done && !!date && date.getTime() < today.getTime();
    const kind: Kind = done ? 'done' : late ? 'late' : t.status === 'IN_PROGRESS' ? 'doing' : 'todo';
    const doneDate = done ? this.parseDate(t.completionDate) : null;
    return {
      t,
      no: i + 1,
      kind,
      pct: done ? 100 : Math.max(0, Math.min(100, t.completionPercentage || 0)),
      date,
      dateText: date ? this.short(date) : '',
      whenText: done || !date ? '' : this.relative(date, today),
      doneOn: doneDate ? 'Done on ' + this.short(doneDate) : '',
      month: '',
    };
  }

  setShow(s: Show): void {
    this.show = this.show === s ? 'all' : s;
    this.applyShow();
  }

  private applyShow(): void {
    const s = this.show;
    const list = this.views
      .filter(v => s === 'all' || (s === 'open' ? v.kind !== 'done' : v.kind === s))
      .map(v => ({ ...v, month: '' }));

    // A month name on the first row of each month, kept in syllabus order.
    let last = '';
    for (const v of list) {
      const key = v.date ? v.date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : 'No planned date';
      if (key !== last && (v.date || last)) v.month = key;
      last = key;
    }

    // The "Today" line goes above the first topic planned after today.
    const now = this.today().getTime();
    const dated = list.some(v => v.date);
    let at = dated ? list.findIndex(v => !!v.date && v.date.getTime() > now) : -1;
    if (dated && at === -1) at = list.length;
    this.todayAt = at;
    this.rows = list;
  }

  stepLabel(s: number): string {
    return s === 0 ? '0%' : s === 100 ? 'Done' : s + '%';
  }

  stepTip(s: number): string {
    return s === 0 ? 'Not started' : s === 100 ? 'Mark done' : `${s}% taught`;
  }

  kindText(v: TopicView): string {
    if (v.kind === 'done') return 'Done';
    if (v.pct > 0) return `${v.pct}% taught`;
    return v.kind === 'late' ? 'Late' : 'Not started';
  }

  byId = (_: number, v: TopicView) => v.t.topicId || v.no;

  // ── Actions ────────────────────────────────────────────────────────

  /** One tap on a step saves it: 0 resets, 100 marks it done. */
  setStep(v: TopicView, pct: number): void {
    if (!this.canModify || this.isUpdating) return;
    if (pct === v.pct && (pct !== 0 || v.t.status === 'PENDING')) return;
    if (pct === 100) this.markComplete(v.t);
    else if (pct === 0) this.resetTopic(v.t);
    else this.markInProgress(v.t, pct);
  }

  updateTopic(topic: SyllabusTopic, status: SyllabusTopicStatus, pct: number, undo = false, doneOn?: string): void {
    if (!this.syllabus || !topic.topicId) return;
    const before = { status: topic.status, pct: topic.completionPercentage || 0, doneOn: topic.completionDate };
    const req: UpdateTopicStatusRequest = { topicId: topic.topicId, status, completionPercentage: pct };
    if (status === 'COMPLETED') req.completedDate = doneOn || this.ymd(new Date());

    this.isUpdating = true;
    this.busyId = topic.topicId;
    this.api.updateTopicStatus(this.syllabus.syllabusId, req).subscribe({
      next: (res) => {
        this.syllabus = res.data;
        this.isUpdating = false;
        this.busyId = null;
        this.rebuild();
        if (undo) return;
        const ref = this.snackBar.open(this.savedText(topic.topicName, status, pct), 'Undo', { duration: 4000 });
        ref.onAction().subscribe(() => {
          const now = this.syllabus?.topics.find(x => x.topicId === topic.topicId);
          if (now) this.updateTopic(now, before.status, before.pct, true, before.doneOn);
        });
      },
      error: (err) => {
        this.isUpdating = false;
        this.busyId = null;
        this.snackBar.open(err?.error?.message || 'Failed to update topic', 'Close', { duration: 3000 });
      },
    });
  }

  markInProgress(topic: SyllabusTopic, pct: number): void {
    this.updateTopic(topic, 'IN_PROGRESS', pct);
  }

  markComplete(topic: SyllabusTopic): void {
    this.updateTopic(topic, 'COMPLETED', 100);
  }

  resetTopic(topic: SyllabusTopic): void {
    this.updateTopic(topic, 'PENDING', 0);
  }

  editSyllabus(): void {
    if (this.syllabus) {
      this.router.navigate(['/syllabus', this.syllabus.syllabusId, 'edit']);
    }
  }

  back(): void {
    this.router.navigate(['/syllabus']);
  }

  // ── Helpers ───────────────────────────────────────────────────────

  private savedText(name: string, status: SyllabusTopicStatus, pct: number): string {
    const n = name.length > 40 ? name.slice(0, 38) + '…' : name;
    if (status === 'COMPLETED') return `"${n}" marked done`;
    if (pct === 0) return `"${n}" set to not started`;
    return `"${n}" set to ${pct}%`;
  }

  private parseDate(v: any): Date | null {
    if (!v) return null;
    if (Array.isArray(v) && v.length >= 3) return new Date(+v[0], +v[1] - 1, +v[2]);
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }

  private short(d: Date): string {
    const s = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
    return d.getFullYear() === new Date().getFullYear() ? s : `${s} ${d.getFullYear()}`;
  }

  private relative(d: Date, today: Date): string {
    const n = Math.round((d.getTime() - today.getTime()) / DAY_MS);
    if (n < 0) return n === -1 ? 'was due yesterday' : `${-n} days late`;
    if (n === 0) return 'due today';
    if (n === 1) return 'due tomorrow';
    if (n < 14) return `in ${n} days`;
    return '';
  }

  private ymd(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  private today(): Date {
    const t = new Date();
    return new Date(t.getFullYear(), t.getMonth(), t.getDate());
  }
}
