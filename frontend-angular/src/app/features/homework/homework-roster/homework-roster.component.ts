import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { SubjectService } from '../../../core/services/subject.service';
import { UserRole } from '../../../core/models';
import { initialsOf, splitSignature } from '../../../core/utils/sender-signature';

type HomeworkStatus = 'DONE' | 'HALF' | 'PENDING';
/** Null = not marked yet. */
type Mark = HomeworkStatus | null;

interface RosterRow {
  studentId: string;
  fullName: string;
  rollNumber?: string;
  status: Mark;
  remark: string;
  /** What was saved, to tell which rows changed. Null = never marked. */
  savedStatus: Mark;
  savedRemark: string;
}

interface DonutArc { key: string; dash: string; offset: number; title: string; }

/**
 * The filters, in the donut's order. Tab numbers stay as before
 * (0 All, 1 Not done, 2 Half done, 3 Done), with 4 for Not marked.
 */
const FILTERS: { tab: number; key: 'ALL' | 'NONE' | HomeworkStatus; label: string }[] = [
  { tab: 0, key: 'ALL', label: 'All students' },
  { tab: 3, key: 'DONE', label: 'Done' },
  { tab: 2, key: 'HALF', label: 'Half done' },
  { tab: 1, key: 'PENDING', label: 'Not done' },
  { tab: 4, key: 'NONE', label: 'Not marked' },
];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Donut radius in its 120 x 120 drawing, and its length. */
const DONUT_R = 46;
const DONUT_C = 2 * Math.PI * DONUT_R;

@Component({
  selector: 'app-homework-roster',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
    MatSnackBarModule,
  ],
  templateUrl: './homework-roster.component.html',
  styleUrl: './homework-roster.component.scss',
})
export class HomeworkRosterComponent implements OnInit {
  homeworkId = '';
  homework: any = null;
  rows: RosterRow[] = [];
  isLoading = true;
  isSaving = false;

  /** 0 = All, 1 = Not done, 2 = Half done, 3 = Done, 4 = Not marked.
   *  Only changes what is shown; Save sends every marked student,
   *  whatever the filter. */
  activeTab = 0;
  readonly filters = FILTERS;
  readonly donutR = DONUT_R;
  private arcCache = { key: '', arcs: [] as DonutArc[] };

  /** Free-text filter — matches student name (case-insensitive) OR
   *  the roll number. Applied on top of the active filter. */
  searchQuery = '';

  /** The homework, split for the brief at the top. */
  subject = '';
  title = '';
  text = '';
  teacher = '';
  scope = '';
  givenAt = '';
  /** "28 Dec, 10:30 am": when someone last saved marks. */
  lastChecked = '';

  private subjectSet = new Set<string>();

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private api: ApiService,
    private auth: AuthService,
    private subjectsApi: SubjectService,
    private snackBar: MatSnackBar,
  ) {}

  ngOnInit(): void {
    this.homeworkId = this.route.snapshot.paramMap.get('id') || '';
    if (!this.homeworkId) {
      this.router.navigate(['/homework']);
      return;
    }
    // The Homework page sends the homework along, so it shows even when it
    // was given on another day. Opened from a link, it is looked up below.
    const state = (history.state || {}) as { hw?: any; scope?: string };
    if (state.hw?.notificationId === this.homeworkId) this.setHomework(state.hw, state.scope || '');
    this.subjectsApi.getSubjects().subscribe(list => {
      this.subjectSet = new Set((list || []).filter(s => s?.name).map(s => s.name.trim().toLowerCase()));
      if (this.homework) this.splitTitle();
    });
    this.load();
  }

  load(): void {
    this.isLoading = true;
    // Roster gives us students + status + remark. Students never marked
    // come back with status null and stay unmarked here, so nobody is
    // counted as done until the teacher says so ("Mark all as Done"
    // is there for the quick way).
    this.api.getHomeworkRoster(this.homeworkId).subscribe({
      next: (res) => {
        const data = res?.data as any;
        let last = 0;
        this.rows = (data?.students || []).map((s: any) => {
          const t = s.markedAt ? new Date(s.markedAt).getTime() : 0;
          if (t > last) last = t;
          return {
            studentId: s.studentId,
            fullName: s.fullName,
            rollNumber: s.rollNumber,
            status: (s.status as HomeworkStatus) || null,
            remark: s.remark || '',
            savedStatus: (s.status as HomeworkStatus) || null,
            savedRemark: s.remark || '',
          };
        });
        this.lastChecked = last ? stamp(new Date(last)) : '';
        // Sort alphabetically by name — the API returns them in
        // roll-number string order (10 / 100 / 2 …) which reads badly
        // for a teacher scanning 100+ names to find one to update.
        this.rows.sort((a, b) => (a.fullName || '').localeCompare(b.fullName || '',
            undefined, { sensitivity: 'base' }));
        this.isLoading = false;
      },
      error: () => {
        this.rows = [];
        this.isLoading = false;
        this.snackBar.open('Could not load the students', 'Close', { duration: 3000 });
      },
    });
    if (!this.homework) this.loadHeader();
  }

  /** Opened from a link: find the homework among the last 30 days. */
  private loadHeader(): void {
    const to = new Date();
    const from = new Date();
    from.setDate(to.getDate() - 30);
    const mine = this.auth.currentRole === UserRole.TEACHER;
    this.api.getHomeworkNotificationsRange(iso(from), iso(to), 0, 200, mine).subscribe({
      next: (res) => {
        const items = (res?.data as any)?.content || [];
        const hw = items.find((h: any) => h.notificationId === this.homeworkId);
        if (hw) this.setHomework(hw, '');
      },
    });
  }

  private setHomework(hw: any, scope: string): void {
    this.homework = hw;
    const { text, sender } = splitSignature(hw.body || '');
    this.text = text;
    this.teacher = sender;
    this.scope = scope;
    const at = hw.sentAt || hw.createdAt ? new Date(hw.sentAt || hw.createdAt) : null;
    this.givenAt = at && !isNaN(at.getTime()) ? stamp(at) : '';
    this.splitTitle();
    if (!scope) this.loadScope(hw);
  }

  /** "Kannada · Lesson 3" → subject Kannada, title Lesson 3. */
  private splitTitle(): void {
    const raw = (this.homework?.title || '').trim();
    const i = raw.indexOf('·');
    const pre = i > 0 ? raw.slice(0, i).trim() : '';
    if (pre && this.subjectSet.has(pre.toLowerCase())) {
      this.subject = pre;
      this.title = raw.slice(i + 1).trim() || 'Homework';
    } else {
      this.subject = '';
      this.title = raw || 'Homework';
    }
  }

  private loadScope(hw: any): void {
    if (!hw?.recipientClassId) return;
    this.api.getClasses().subscribe({
      next: (res) => {
        const cls = ((res?.data as any[]) || []).find(c => c.classId === hw.recipientClassId);
        if (!cls) return;
        const sec = (cls.sections || []).find((s: any) => s.sectionId === hw.recipientSectionId);
        this.scope = sec ? `${cls.name} · ${sec.name}` : `${cls.name} · All sections`;
      },
    });
  }

  /** The filter, then the search, on top of each other — so a teacher can
   *  jump to "Not done → Aditya" in a class of 60. */
  get visibleRows(): RosterRow[] {
    let out = this.rows;
    if (this.activeTab === 1) out = out.filter((r) => r.status === 'PENDING');
    else if (this.activeTab === 2) out = out.filter((r) => r.status === 'HALF');
    else if (this.activeTab === 3) out = out.filter((r) => r.status === 'DONE');
    else if (this.activeTab === 4) out = out.filter((r) => r.status === null);
    const q = (this.searchQuery || '').trim().toLowerCase();
    if (!q) return out;
    return out.filter((r) =>
      (r.fullName || '').toLowerCase().includes(q)
      || (r.rollNumber || '').toLowerCase().includes(q));
  }

  get doneCount(): number { return this.rows.filter((r) => r.status === 'DONE').length; }
  get halfCount(): number { return this.rows.filter((r) => r.status === 'HALF').length; }
  get pendingCount(): number { return this.rows.filter((r) => r.status === 'PENDING').length; }
  get unmarkedCount(): number { return this.rows.filter((r) => r.status === null).length; }
  get markedCount(): number { return this.rows.length - this.unmarkedCount; }

  countOf(tab: number): number {
    switch (tab) {
      case 1: return this.pendingCount;
      case 2: return this.halfCount;
      case 3: return this.doneCount;
      case 4: return this.unmarkedCount;
      default: return this.rows.length;
    }
  }

  /** Nothing has been saved for this homework yet. */
  get isFresh(): boolean {
    return this.rows.length > 0 && this.rows.every((r) => r.savedStatus === null);
  }

  /** Changed since the last save. */
  isChanged(r: RosterRow): boolean {
    return r.status !== r.savedStatus || (r.remark || '').trim() !== (r.savedRemark || '').trim();
  }

  get changedCount(): number {
    return this.rows.filter((r) => this.isChanged(r)).length;
  }

  /** The server needs at least one marked student. */
  get canSave(): boolean {
    return !this.isSaving && this.markedCount > 0;
  }

  /**
   * The donut's parts in order (done, half, not done, not marked), each a
   * dash along the circle with a small gap between parts. Worked out
   * again only when a count changes.
   */
  get arcs(): DonutArc[] {
    const counts: [string, number, string][] = [
      ['DONE', this.doneCount, 'done'],
      ['HALF', this.halfCount, 'half done'],
      ['PENDING', this.pendingCount, 'not done'],
      ['NONE', this.unmarkedCount, 'not marked'],
    ];
    const key = counts.map(c => c[1]).join('-');
    if (key === this.arcCache.key) return this.arcCache.arcs;
    const parts = counts.filter(c => c[1] > 0);
    const total = Math.max(1, this.rows.length);
    const gap = parts.length > 1 ? 2.5 : 0;
    let at = 0;
    const arcs = parts.map(([k, n, word]) => {
      const full = (n / total) * DONUT_C;
      const len = Math.max(1, full - gap);
      const arc = { key: k, dash: `${len.toFixed(2)} ${(DONUT_C - len).toFixed(2)}`, offset: -at, title: `${n} ${word}` };
      at += full;
      return arc;
    });
    this.arcCache = { key, arcs };
    return arcs;
  }

  /** The donut, for screen readers. */
  get donutLabel(): string {
    return `${this.doneCount} done, ${this.halfCount} half done, ${this.pendingCount} not done, `
      + `${this.unmarkedCount} not marked, of ${this.rows.length} students`;
  }

  trackArc(_: number, a: DonutArc): string { return a.key; }

  /** Pressing the picked button again clears it, for students not saved before. */
  setStatus(r: RosterRow, s: HomeworkStatus): void {
    r.status = r.status === s && r.savedStatus === null ? null : s;
  }

  /** "Mark these as": sets every student in the current view. */
  markShown(s: HomeworkStatus): void {
    const rows = this.visibleRows;
    rows.forEach((r) => (r.status = s));
    const label = s === 'DONE' ? 'done' : s === 'HALF' ? 'half done' : 'not done';
    this.snackBar.open(`Marked ${rows.length} as ${label}. Save to keep it.`, 'Close', { duration: 3000 });
  }

  save(notifyUndone: boolean): void {
    if (!this.canSave) return;
    this.isSaving = true;
    // Only marked students go to the server; it leaves everyone else as they are.
    const marked = this.rows.filter((r) => r.status !== null);
    const payload = marked.map((r) => ({
      studentId: r.studentId,
      status: r.status as HomeworkStatus,
      remark: (r.remark || '').trim(),
    }));
    this.api.batchSaveHomeworkCompletions(this.homeworkId, payload, notifyUndone).subscribe({
      next: (res) => {
        this.isSaving = false;
        marked.forEach((r) => { r.savedStatus = r.status; r.savedRemark = (r.remark || '').trim(); });
        this.lastChecked = stamp(new Date());
        const notified = (res?.data as any)?.notified ?? 0;
        let msg = notifyUndone
          ? notified > 0
            ? `Saved. Reminder sent to ${notified} student${notified === 1 ? '' : 's'}.`
            : 'Saved. No students are marked not done, so no reminder was sent.'
          : 'Saved.';
        const left = this.unmarkedCount;
        if (left) msg += ` ${left} ${left === 1 ? 'student is' : 'students are'} not marked yet.`;
        this.snackBar.open(msg, 'Close', { duration: 4000 });
      },
      error: () => {
        this.isSaving = false;
        this.snackBar.open('Save failed. Try again.', 'Close', { duration: 3500 });
      },
    });
  }

  initials(name: string): string {
    return initialsOf(name || '') || '?';
  }

  trackByStudentId(_index: number, row: RosterRow): string {
    return row.studentId;
  }
}

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "28 Dec, 10:30 am". */
function stamp(d: Date): string {
  return `${d.getDate()} ${MON[d.getMonth()]}, ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
}
