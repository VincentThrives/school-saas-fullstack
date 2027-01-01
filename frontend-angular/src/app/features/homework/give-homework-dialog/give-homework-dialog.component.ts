import { Component, Inject, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { Observable, Subscription, forkJoin, of } from 'rxjs';
import { catchError, filter, map, switchMap } from 'rxjs/operators';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { SubjectService } from '../../../core/services/subject.service';

export interface GiveHomeworkData {
  /** Teachers pick from the classes and subjects they teach; admin and principal from every class. */
  isTeacher: boolean;
}

/** What the popup closes with after a send. */
export interface GiveHomeworkResult {
  label: string;
}

/** A class and section the user can give homework to. */
export interface GiveTarget {
  key: string;
  classId: string;
  sectionId: string;
  label: string;
  /** Null until loaded (admin targets load their subjects when picked). */
  subjects: { id: string; name: string }[] | null;
}

/** Above this many classes, the class picker is a dropdown instead of chips. */
const CHIP_LIMIT = 8;
/** Separator between the subject and the title in a homework title: "Kannada · Lesson 3". */
const SEP = ' · ';

/**
 * Give homework popup, opened from the Homework page. It sends the same
 * message the Notifications page sends for homework (type HOMEWORK, to one
 * class and section), with the subject at the front of the title.
 * Beside the form, a phone shows what students will see.
 */
@Component({
  selector: 'app-give-homework-dialog',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    MatDialogModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSelectModule,
  ],
  templateUrl: './give-homework-dialog.component.html',
  styleUrl: './give-homework-dialog.component.scss',
})
export class GiveHomeworkDialogComponent implements OnInit, OnDestroy {
  readonly now = new Date();
  isLoading = true;
  targets: GiveTarget[] = [];
  targetKey = '';
  subjectId = '';
  title = '';
  text = '';
  isSending = false;
  /** Shown in the footer after a failed send. */
  error = '';
  /** Shown when someone clicks outside or presses Esc with homework typed in. */
  keepHint = false;

  private yearId = '';
  private subjectNames = new Map<string, string>();
  private subs: Subscription[] = [];
  private hintTimer?: ReturnType<typeof setTimeout>;

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: GiveHomeworkData,
    private ref: MatDialogRef<GiveHomeworkDialogComponent, GiveHomeworkResult>,
    private api: ApiService,
    private auth: AuthService,
    private subjectsApi: SubjectService,
  ) {}

  static open(dialog: MatDialog, data: GiveHomeworkData): Observable<GiveHomeworkResult | undefined> {
    return dialog.open<GiveHomeworkDialogComponent, GiveHomeworkData, GiveHomeworkResult>(GiveHomeworkDialogComponent, {
      data,
      width: '900px',
      maxWidth: '96vw',
      panelClass: ['nv-dialog-panel', 'gh-panel'],
      ariaLabelledBy: 'gh-title',
      autoFocus: 'dialog',
      // Clicking outside or Esc closes only when nothing is typed (see tryClose).
      disableClose: true,
    }).afterClosed();
  }

  ngOnInit(): void {
    this.subs.push(
      this.ref.backdropClick().subscribe(() => this.tryClose()),
      this.ref.keydownEvents().pipe(filter(e => e.key === 'Escape')).subscribe(() => this.tryClose()),
      this.subjectsApi.getSubjects().subscribe(list => {
        for (const s of list || []) if (s?.subjectId && s.name) this.subjectNames.set(s.subjectId, s.name);
      }),
    );
    this.loadTargets();
  }

  ngOnDestroy(): void {
    this.subs.forEach(s => s.unsubscribe());
    clearTimeout(this.hintTimer);
  }

  // ── Closing ─────────────────────────────────────────────────────

  get isDirty(): boolean {
    return !!(this.title.trim() || this.text.trim());
  }

  /** Outside click or Esc: keep what was typed instead of losing it. */
  tryClose(): void {
    if (this.isSending) return;
    if (!this.isDirty) { this.ref.close(); return; }
    this.keepHint = true;
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => (this.keepHint = false), 4000);
  }

  /** Cancel and the close button always close. */
  close(): void {
    if (!this.isSending) this.ref.close();
  }

  // ── Form ────────────────────────────────────────────────────────

  get target(): GiveTarget | undefined {
    return this.targets.find(t => t.key === this.targetKey);
  }

  get useChips(): boolean { return this.targets.length <= CHIP_LIMIT; }

  get subjectName(): string {
    const s = this.subjectId ? this.target?.subjects?.find(x => x.id === this.subjectId) : undefined;
    return s ? this.subjectLabel(s) : '';
  }

  /** The title as it will be sent: "Kannada · Lesson 3". */
  get finalTitle(): string {
    const t = this.title.trim() || 'Homework';
    return this.subjectName ? `${this.subjectName}${SEP}${t}` : t;
  }

  /** The server signs each message with the sender's name; the preview does the same. */
  get myName(): string {
    const u: any = this.auth.currentUser || {};
    return [u.firstName, u.lastName].map((x: string) => (x || '').trim()).filter(Boolean).join(' ');
  }

  get canSend(): boolean {
    return !!this.target && !!this.text.trim() && !this.isSending;
  }

  pickTarget(key: string): void {
    this.targetKey = key;
    const t = this.target;
    if (!t) return;
    if (t.subjects === null) this.loadTargetSubjects(t);
    else this.subjectId = this.defaultSubject(t.subjects);
  }

  pickSubject(id: string): void {
    this.subjectId = id;
  }

  /** Subject names can arrive after the picker was built. */
  subjectLabel(s: { id: string; name: string }): string {
    return this.subjectNames.get(s.id) || s.name;
  }

  trackTarget(_: number, t: GiveTarget): string { return t.key; }

  send(): void {
    const t = this.target;
    if (!t || !this.canSend) return;
    this.isSending = true;
    this.error = '';
    this.keepHint = false;
    // Same message the Notifications page sends for "Home Work" to one class and section.
    this.api.sendNotification({
      title: this.finalTitle,
      body: this.text.trim(),
      type: 'HOMEWORK',
      channel: 'IN_APP',
      recipientType: 'CLASS',
      recipientClassId: t.classId,
      recipientSectionId: t.sectionId,
    } as any).subscribe({
      next: () => {
        this.isSending = false;
        this.ref.close({ label: t.label });
      },
      error: (err) => {
        this.isSending = false;
        this.error = err?.error?.message || 'Could not send. Check your connection and try again.';
      },
    });
  }

  // ── Classes and subjects ────────────────────────────────────────

  /**
   * Keep the last pick when this class has it. Otherwise pick the subject
   * only when there is just one, so homework is never filed under a
   * subject the sender did not choose. Else it goes as General.
   */
  private defaultSubject(list: { id: string }[]): string {
    if (this.subjectId && list.some(s => s.id === this.subjectId)) return this.subjectId;
    return list.length === 1 ? list[0].id : '';
  }

  /** Teachers: the classes, sections and subjects they teach this year.
   *  Admin and principal: every section of every class this year. */
  private loadTargets(): void {
    this.isLoading = true;
    this.subs.push(this.api.getAcademicYears().pipe(
      map(res => {
        const years = (res?.data as any[]) || [];
        return (years.find(y => y.current) || years[0])?.academicYearId || '';
      }),
      catchError(() => of('')),
      switchMap((yearId: string) => {
        this.yearId = yearId;
        const classes$ = this.api.getClasses(yearId || undefined).pipe(
          map(res => (Array.isArray(res?.data) ? res.data : []) as any[]),
          catchError(() => of([] as any[])),
        );
        if (!this.data.isTeacher) return classes$.pipe(map(classes => this.adminTargets(classes)));
        const mine$ = this.api.getMyTeacherAssignments(yearId || undefined).pipe(
          map(res => ((res?.data as any[]) || [])),
          catchError(() => of([] as any[])),
        );
        return forkJoin([classes$, mine$]).pipe(map(([classes, mine]) => this.teacherTargets(mine, classes)));
      }),
    ).subscribe(list => {
      this.targets = list;
      this.isLoading = false;
      if (list.length) this.pickTarget(list[0].key);
    }));
  }

  private teacherTargets(assignments: any[], classes: any[]): GiveTarget[] {
    const out = new Map<string, GiveTarget>();
    const classById = new Map(classes.map(c => [c.classId, c]));
    for (const a of assignments) {
      if (!a?.classId) continue;
      if (a.status && a.status !== 'ACTIVE') continue;
      const cls = classById.get(a.classId);
      // No section on the assignment means every section of that class.
      const sections: string[] = a.sectionId ? [a.sectionId] : (cls?.sections || []).map((s: any) => s.sectionId).filter(Boolean);
      for (const sid of sections) {
        const key = `${a.classId}::${sid}`;
        let t = out.get(key);
        if (!t) {
          t = { key, classId: a.classId, sectionId: sid, label: labelOf(cls, sid), subjects: [] };
          out.set(key, t);
        }
        if (a.subjectId && !t.subjects!.some(s => s.id === a.subjectId)) {
          t.subjects!.push({ id: a.subjectId, name: this.subjectNames.get(a.subjectId) || 'Subject' });
        }
      }
    }
    return [...out.values()].sort(byLabel);
  }

  private adminTargets(classes: any[]): GiveTarget[] {
    const out: GiveTarget[] = [];
    for (const c of classes) {
      for (const s of c?.sections || []) {
        if (!c.classId || !s?.sectionId) continue;
        const ids: string[] = (s.subjectIds || []).filter((id: string) => this.subjectNames.has(id));
        out.push({
          key: `${c.classId}::${s.sectionId}`, classId: c.classId, sectionId: s.sectionId,
          label: labelOf(c, s.sectionId),
          // The section lists its subjects; when it does not, they load from the class.
          subjects: ids.length ? ids.map(id => ({ id, name: this.subjectNames.get(id)! })) : null,
        });
      }
    }
    return out;
  }

  private loadTargetSubjects(t: GiveTarget): void {
    this.subs.push(this.subjectsApi.getSubjectsByClassAndYear(t.classId, this.yearId).subscribe({
      next: (list) => {
        t.subjects = (list || []).filter(s => s?.subjectId && s.name).map(s => ({ id: s.subjectId, name: s.name }));
        if (this.targetKey === t.key) this.subjectId = this.defaultSubject(t.subjects);
      },
      error: () => {
        t.subjects = [];
        if (this.targetKey === t.key) this.subjectId = '';
      },
    }));
  }
}

/** "1st · A". */
function labelOf(cls: any, sectionId: string): string {
  const name = cls?.name || 'Class';
  const sec = (cls?.sections || []).find((s: any) => s?.sectionId === sectionId)?.name || '';
  return sec ? `${name}${SEP}${sec}` : name;
}

function byLabel(a: GiveTarget, b: GiveTarget): number {
  return a.label.localeCompare(b.label, undefined, { numeric: true });
}
