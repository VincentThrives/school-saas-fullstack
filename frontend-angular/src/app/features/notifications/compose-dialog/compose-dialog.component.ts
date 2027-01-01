import { Component, Inject, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { Observable, Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { SchoolClass, Student, Teacher, UserRole } from '../../../core/models';
import { COMPOSE_KINDS, classText, kindOf } from '../notifications-page/nf-rows';

export type RecipientType = 'ALL' | 'ROLE' | 'CLASS' | 'INDIVIDUAL';

/** Someone picked by name. */
export interface PickedPerson { userId: string; label: string; kind: 'EMPLOYEE' | 'STUDENT'; }

/**
 * What is typed in the popup. The Notifications page keeps it, so closing
 * the popup keeps the message for next time.
 */
export interface ComposeDraft {
  title: string;
  body: string;
  type: string;
  /** Shown in the preview and the check step only; the server has no priority. */
  priority: string;
  recipientType: RecipientType;
  recipientRole: string;
  recipientClassId: string;
  recipientSectionId: string;
  picked: PickedPerson[];
  channelInApp: boolean;
  channelEmail: boolean;
  templateName: string;
}

export function emptyDraft(): ComposeDraft {
  return {
    title: '', body: '', type: 'ANNOUNCEMENT', priority: 'NORMAL',
    recipientType: 'ALL', recipientRole: UserRole.TEACHER, recipientClassId: '', recipientSectionId: '',
    picked: [], channelInApp: true, channelEmail: false, templateName: '',
  };
}

export function draftHasText(d: ComposeDraft): boolean {
  return !!(d.title.trim() || d.body.trim());
}

/** Changing who it goes to clears the class and the picked people, as before. */
export function setAudience(d: ComposeDraft, type: RecipientType): void {
  if (d.recipientType === type) return;
  d.recipientType = type;
  d.recipientClassId = '';
  d.recipientSectionId = '';
  d.picked = [];
}

/** A template's message, type and channel. Who it goes to stays as it is. */
export function applyTemplateTo(d: ComposeDraft, t: any): void {
  d.title = t?.title || '';
  d.body = t?.body || '';
  d.type = t?.type || 'ANNOUNCEMENT';
  // Email is switched off for now, so a template always goes in-app.
  // To bring email back, use the template's own channel again:
  // const ch = t?.defaultChannel || 'IN_APP';
  // d.channelInApp = ch === 'IN_APP' || ch === 'BOTH';
  // d.channelEmail = ch === 'EMAIL' || ch === 'BOTH';
  d.channelInApp = true;
  d.channelEmail = false;
}

export interface ComposeData {
  draft: ComposeDraft;
  classes: SchoolClass[];
  templates: any[];
  /** A line at the top, like "Forwarding: School closed tomorrow". */
  note?: string;
  /** Called after "Save as template" so the Templates tab shows it. */
  templatesChanged?: () => void;
}

/** What the popup closes with after a send. */
export interface ComposeResult { sent: true; to: string; }

const AUDIENCES: { value: RecipientType; label: string; icon: string; note: string }[] = [
  { value: 'ALL', label: 'Everyone', icon: 'public', note: 'The whole school' },
  { value: 'ROLE', label: 'A group', icon: 'supervisor_account', note: 'Teachers, parents…' },
  { value: 'CLASS', label: 'A class', icon: 'groups', note: 'One class or section' },
  { value: 'INDIVIDUAL', label: 'Pick people', icon: 'person_search', note: 'Choose by name' },
];

const ROLES = [
  { value: UserRole.TEACHER, label: 'Teachers' },
  { value: UserRole.STUDENT, label: 'Students' },
  { value: UserRole.PARENT, label: 'Parents' },
  { value: UserRole.PRINCIPAL, label: 'Principals' },
];

const PRIORITIES = [
  { value: 'NORMAL', label: 'Normal' },
  { value: 'HIGH', label: 'High' },
  { value: 'URGENT', label: 'Urgent' },
];

/**
 * New message popup for the Notifications page (admin, principal, teacher).
 * The same fields and the same request as the old Compose tab: who gets it,
 * the message, type, priority, channels, save as template, and a check step
 * before it goes out. Beside the form, a phone's lock screen shows the message
 * as it arrives.
 */
@Component({
  selector: 'app-compose-dialog',
  standalone: true,
  imports: [CommonModule, FormsModule, MatDialogModule, MatIconModule, MatSelectModule, MatTooltipModule, MatProgressSpinnerModule],
  templateUrl: './compose-dialog.component.html',
  styleUrl: './compose-dialog.component.scss',
})
export class ComposeDialogComponent implements OnInit, OnDestroy {
  readonly audiences = AUDIENCES;
  readonly roles = ROLES;
  readonly priorities = PRIORITIES;
  readonly kinds = COMPOSE_KINDS;
  readonly now = new Date();

  d: ComposeDraft;
  step: 'write' | 'check' = 'write';
  note: string;
  isSending = false;
  error = '';

  classes: SchoolClass[] = [];
  sections: { sectionId: string; name: string }[] = [];

  // Pick people: employees from one list, students by class and section.
  pickMode: '' | 'EMPLOYEE' | 'STUDENT' = '';
  employees: Teacher[] = [];
  pickClassId = '';
  pickSectionId = '';
  pickSections: { sectionId: string; name: string }[] = [];
  students: Student[] = [];
  isLoadingPicker = false;

  /** "Save as template" row, opened from its link. */
  saveOpen = false;
  isSavingTemplate = false;

  private subs: Subscription[] = [];

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: ComposeData,
    private ref: MatDialogRef<ComposeDialogComponent, ComposeResult>,
    private api: ApiService,
    private auth: AuthService,
  ) {
    this.d = data.draft;
    this.note = data.note || '';
  }

  static open(dialog: MatDialog, data: ComposeData): Observable<ComposeResult | undefined> {
    return dialog.open<ComposeDialogComponent, ComposeData, ComposeResult>(ComposeDialogComponent, {
      data,
      width: '1040px',
      maxWidth: '96vw',
      panelClass: ['nv-dialog-panel', 'cm-panel'],
      ariaLabelledBy: 'cm-title',
      autoFocus: 'dialog',
      // Esc and clicking outside close it unless a send is on its way; what is typed is kept.
      disableClose: true,
    }).afterClosed();
  }

  ngOnInit(): void {
    this.subs.push(
      this.ref.backdropClick().subscribe(() => this.close()),
      this.ref.keydownEvents().pipe(filter((e) => e.key === 'Escape')).subscribe(() => this.close()),
    );
    if (this.data.classes?.length) this.useClasses(this.data.classes);
    else this.subs.push(this.api.getClasses().subscribe({
      next: (res) => this.useClasses(Array.isArray(res?.data) ? res.data : []),
      error: () => this.useClasses([]),
    }));
  }

  ngOnDestroy(): void {
    this.subs.forEach((s) => s.unsubscribe());
  }

  close(): void {
    if (!this.isSending) this.ref.close();
  }

  // ── Who gets it ─────────────────────────────────────────────────

  pickAudience(type: RecipientType): void {
    setAudience(this.d, type);
    this.sections = [];
    this.resetPicker();
  }

  pickRole(role: string): void {
    this.d.recipientRole = role;
  }

  onClassChange(): void {
    this.sections = this.sectionsOf(this.d.recipientClassId);
    this.d.recipientSectionId = '';
  }

  /** Employees or students. People already picked stay, so one message can go to both. */
  setPickMode(mode: 'EMPLOYEE' | 'STUDENT'): void {
    if (this.pickMode === mode) return;
    this.pickMode = mode;
    this.pickClassId = '';
    this.pickSectionId = '';
    this.pickSections = [];
    this.students = [];
    if (mode === 'EMPLOYEE') this.loadEmployees();
  }

  onPickClass(): void {
    this.pickSections = this.sectionsOf(this.pickClassId);
    this.pickSectionId = '';
    this.loadStudents();
  }

  onPickSection(): void {
    this.loadStudents();
  }

  addPerson(userId: string, kind: 'EMPLOYEE' | 'STUDENT'): void {
    if (!userId || this.isPicked(userId)) return;
    const label = kind === 'EMPLOYEE'
      ? this.employeeLabel(this.employees.find((e) => e.userId === userId))
      : this.studentLabel(this.students.find((s) => s.userId === userId));
    if (!label) return;
    this.d.picked = [...this.d.picked, { userId, label, kind }];
  }

  removePerson(userId: string): void {
    this.d.picked = this.d.picked.filter((p) => p.userId !== userId);
  }

  isPicked(userId: string | undefined): boolean {
    return !!userId && this.d.picked.some((p) => p.userId === userId);
  }

  employeeLabel(t?: Teacher): string {
    if (!t) return '';
    const name = [t.firstName, t.lastName].filter(Boolean).join(' ').trim() || t.employeeId || 'Employee';
    const role = t.employeeRole ? ` · ${t.employeeRole.replace(/_/g, ' ').toLowerCase()}` : '';
    return `${name}${role}`;
  }

  studentLabel(s?: Student): string {
    if (!s) return '';
    const name = [s.firstName, s.lastName].filter(Boolean).join(' ').trim() || s.admissionNumber || 'Student';
    return `${name}${s.rollNumber ? ` · #${s.rollNumber}` : ''}`;
  }

  // ── Message ─────────────────────────────────────────────────────

  pickKind(type: string): void {
    this.d.type = type;
  }

  useTemplate(id: string): void {
    const t = this.data.templates.find((x) => x.templateId === id);
    if (!t) return;
    applyTemplateTo(this.d, t);
    this.note = `Started from the template "${t.name}".`;
  }

  toggleChannel(which: 'app' | 'email'): void {
    // One way must stay on, so the last one can't be switched off.
    if (which === 'app') {
      if (this.d.channelInApp && !this.d.channelEmail) return;
      this.d.channelInApp = !this.d.channelInApp;
    } else {
      if (this.d.channelEmail && !this.d.channelInApp) return;
      this.d.channelEmail = !this.d.channelEmail;
    }
  }

  /** Empties the form, as the old Clear button did. */
  clear(): void {
    const fresh = emptyDraft();
    Object.assign(this.d, fresh);
    this.sections = [];
    this.resetPicker();
    this.saveOpen = false;
    this.note = '';
    this.error = '';
  }

  saveAsTemplate(): void {
    const name = (this.d.templateName || this.d.title || '').trim();
    if (!name || !this.d.title.trim() || !this.d.body.trim() || this.isSavingTemplate) return;
    this.isSavingTemplate = true;
    this.error = '';
    this.api.createNotificationTemplate({
      name,
      title: this.d.title.trim(),
      body: this.d.body.trim(),
      type: this.d.type,
      defaultChannel: this.channelCode,
    }).subscribe({
      next: () => {
        this.isSavingTemplate = false;
        this.d.templateName = '';
        this.saveOpen = false;
        this.note = `Saved as the template "${name}".`;
        this.data.templatesChanged?.();
      },
      error: (err) => {
        this.isSavingTemplate = false;
        this.error = err?.error?.message || 'Could not save the template. Try again.';
      },
    });
  }

  // ── Check and send ──────────────────────────────────────────────

  get canSend(): boolean {
    return !this.missing;
  }

  /** What is still needed, in a few words. Empty when it can go. */
  get missing(): string {
    const d = this.d;
    const t = !d.title.trim(), b = !d.body.trim();
    if (t && b) return 'Add a title and a message';
    if (t) return 'Add a title';
    if (b) return 'Add a message';
    if (d.recipientType === 'CLASS' && !d.recipientClassId) return 'Pick a class';
    if (d.recipientType === 'INDIVIDUAL' && !d.picked.length) return 'Pick at least one person';
    if (!d.channelInApp && !d.channelEmail) return 'Pick In-app or Email';
    return '';
  }

  review(): void {
    if (!this.canSend) return;
    this.error = '';
    this.step = 'check';
  }

  back(): void {
    if (!this.isSending) this.step = 'write';
  }

  /** Same request as before. */
  send(): void {
    if (!this.canSend || this.isSending) return;
    const d = this.d;
    const payload: any = {
      title: d.title.trim(),
      body: d.body.trim(),
      type: d.type,
      channel: this.channelCode,
      recipientType: d.recipientType,
    };
    if (d.recipientType === 'ROLE') payload.recipientRole = d.recipientRole;
    if (d.recipientType === 'CLASS') {
      payload.recipientClassId = d.recipientClassId;
      if (d.recipientSectionId) payload.recipientSectionId = d.recipientSectionId;
    }
    if (d.recipientType === 'INDIVIDUAL') payload.recipientIds = d.picked.map((p) => p.userId);

    this.isSending = true;
    this.error = '';
    const to = this.audienceLabel;
    this.api.sendNotification(payload).subscribe({
      next: () => {
        this.isSending = false;
        this.ref.close({ sent: true, to });
      },
      error: (err) => {
        this.isSending = false;
        this.error = err?.error?.message || 'Could not send. Check your connection and try again.';
      },
    });
  }

  // ── Words for the preview and the check step ────────────────────

  get audienceLabel(): string {
    const d = this.d;
    switch (d.recipientType) {
      case 'ALL': return 'Everyone in the school';
      case 'ROLE': {
        const r = this.roles.find((o) => o.value === d.recipientRole);
        return r ? `All ${r.label.toLowerCase()}` : 'A group';
      }
      case 'CLASS': return classText(this.classes, d.recipientClassId, d.recipientSectionId) || 'A class (pick one)';
      case 'INDIVIDUAL':
        return d.picked.length === 0 ? 'People you pick'
          : d.picked.length === 1 ? d.picked[0].label.split(' · ')[0]
          : `${d.picked.length} people`;
    }
  }

  get channelLabel(): string {
    const ch: string[] = [];
    if (this.d.channelInApp) ch.push('In-app');
    if (this.d.channelEmail) ch.push('Email');
    return ch.length ? ch.join(' + ') : 'No channel picked';
  }

  get channelCode(): string {
    if (this.d.channelInApp && this.d.channelEmail) return 'BOTH';
    if (this.d.channelEmail) return 'EMAIL';
    return 'IN_APP';
  }

  get kind() { return kindOf(this.d.type); }

  get priorityLabel(): string {
    return this.priorities.find((p) => p.value === this.d.priority)?.label || this.d.priority;
  }

  /** The server signs each message with the sender's name; the preview does the same. */
  get myName(): string {
    const u: any = this.auth.currentUser || {};
    return [u.firstName, u.lastName].map((x: string) => (x || '').trim()).filter(Boolean).join(' ');
  }

  get audienceIcon(): string {
    return this.audiences.find((a) => a.value === this.d.recipientType)?.icon || 'groups';
  }

  /** "Aanya Rao, Farhan Khan and 3 more" for the check step. */
  get pickedNames(): string {
    const names = this.d.picked.map((p) => p.label.split(' · ')[0]);
    return names.length <= 4 ? names.join(', ') : `${names.slice(0, 4).join(', ')} and ${names.length - 4} more`;
  }

  sectionName(list: { sectionId: string; name: string }[], id: string): string {
    return list.find((s) => s.sectionId === id)?.name || '';
  }

  trackPerson(_: number, p: PickedPerson): string { return p.userId; }

  // ── Loading ─────────────────────────────────────────────────────

  private useClasses(list: SchoolClass[]): void {
    this.classes = list;
    // A message sent again, or a draft, may already have a class picked.
    this.sections = this.sectionsOf(this.d.recipientClassId);
  }

  private sectionsOf(classId: string): { sectionId: string; name: string }[] {
    const cls = this.classes.find((c) => c.classId === classId);
    return (cls?.sections || []).map((s: any) => ({ sectionId: s.sectionId || '', name: s.name }));
  }

  private resetPicker(): void {
    this.pickMode = '';
    this.pickClassId = '';
    this.pickSectionId = '';
    this.pickSections = [];
    this.students = [];
  }

  private loadEmployees(): void {
    if (this.employees.length) return;
    this.isLoadingPicker = true;
    // One large page: schools rarely have more than a few hundred employees.
    this.subs.push(this.api.getTeachers(0, 500).subscribe({
      next: (res) => {
        this.employees = (((res?.data as any)?.content || []) as Teacher[])
          .filter((e) => !!e.userId)
          .sort((a, b) => this.employeeLabel(a).localeCompare(this.employeeLabel(b), undefined, { sensitivity: 'base' }));
        this.isLoadingPicker = false;
      },
      error: () => { this.employees = []; this.isLoadingPicker = false; },
    }));
  }

  private loadStudents(): void {
    if (!this.pickClassId) { this.students = []; return; }
    this.isLoadingPicker = true;
    this.subs.push(this.api.getStudents(0, 1000, {
      classId: this.pickClassId,
      sectionId: this.pickSectionId || undefined,
    }).subscribe({
      next: (res) => {
        this.students = (((res?.data as any)?.content || []) as Student[])
          .filter((s) => !!s.userId)
          .sort((a, b) => this.studentLabel(a).localeCompare(this.studentLabel(b), undefined, { sensitivity: 'base' }));
        this.isLoadingPicker = false;
      },
      error: () => { this.students = []; this.isLoadingPicker = false; },
    }));
  }
}
