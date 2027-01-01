import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ApiService } from '../../../core/services/api.service';
import { EMPLOYMENT_CATEGORY_OPTIONS } from '../../../core/models';
import { ChangePasswordDialogComponent } from '../../../shared/components/change-password-dialog/change-password-dialog.component';

/** One detail the employee can fill in themselves. */
interface EpCheck { key: string; label: string; icon: string; done: boolean; }

/** A countdown chip on the service card (birthday, work anniversary). */
interface EpMilestone { key: string; icon: string; title: string; sub: string; today: boolean; }

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Employee (teacher / principal) My Profile: a service card with the
 * admin-managed record and time with the school, the personal details the
 * employee can edit, a profile check, and Change Password. Save sends the
 * same two calls as before.
 */
@Component({
  selector: 'app-employee-profile',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    MatDialogModule,
    MatTooltipModule,
  ],
  templateUrl: './employee-profile.component.html',
  styleUrl: './employee-profile.component.scss',
})
export class EmployeeProfileComponent implements OnInit {
  teacher: any = null;
  user: any = null;
  isLoading = true;
  isSaving = false;
  isEditing = false;

  /** The saved photo link doesn't open a picture: show initials instead. */
  photoBroken = false;
  /** Same, for the live preview while editing. */
  previewBroken = false;

  edit = {
    phone: '',
    email: '',
    qualification: '',
    specialization: '',
    address: { street: '', city: '', state: '', country: '', zip: '' },
    profilePhotoUrl: '',
  };

  constructor(
    private api: ApiService,
    private snackBar: MatSnackBar,
    private dialog: MatDialog,
    private cdr: ChangeDetectorRef,
  ) {}

  /** Opens the reusable Change Password dialog for the logged-in employee. */
  openChangePassword(): void {
    this.dialog.open(ChangePasswordDialogComponent, {
      width: '420px',
      maxWidth: '95vw',
      autoFocus: 'first-tabbable',
      restoreFocus: true,
    });
  }

  ngOnInit(): void {
    this.api.getMyTeacherProfile().subscribe({
      next: (res) => { this.teacher = res?.data || null; this.isLoading = false; },
      error: () => { this.isLoading = false; },
    });
    this.api.getMyUserProfile().subscribe({
      next: (res) => { this.user = res?.data || null; this.photoBroken = false; },
      error: () => {},
    });
  }

  get teacherInitial(): string {
    return (this.teacher?.firstName?.[0] || '?').toUpperCase();
  }

  /** "KK" for the photo frame when there is no photo. */
  get initials(): string {
    const parts = [this.teacher?.firstName, this.teacher?.lastName].filter(Boolean);
    return (parts.map((p: string) => p[0]).join('').slice(0, 2) || '?').toUpperCase();
  }

  get fullName(): string {
    return [this.teacher?.firstName, this.teacher?.lastName].filter(Boolean).join(' ') || '-';
  }

  get photoUrl(): string {
    return this.photoBroken ? '' : (this.user?.profilePhotoUrl || '');
  }

  /** "01 Jan 2000". Dates come as YYYY-MM-DD; read them as local dates. */
  formatDob(iso: string): string {
    const d = this.localDate(iso);
    if (!d) return '-';
    return `${String(d.getDate()).padStart(2, '0')} ${MON[d.getMonth()]} ${d.getFullYear()}`;
  }

  /** Title-case the role enum for display. */
  prettyRole(r: string): string {
    if (!r) return '-';
    return r.charAt(0) + r.slice(1).toLowerCase().replace(/_/g, ' ');
  }

  // ── Service card ──────────────────────────────────────────────────

  /** Role first, then any extra roles, without repeats. */
  get roles(): string[] {
    const all = [this.teacher?.employeeRole, ...(this.teacher?.additionalRoles || [])].filter(Boolean) as string[];
    return [...new Set(all)].map(r => this.prettyRole(r));
  }

  get categoryLabel(): string {
    const c = this.teacher?.employmentCategory;
    return EMPLOYMENT_CATEGORY_OPTIONS.find(o => o.value === c)?.label || '';
  }

  get isClassTeacher(): boolean {
    return !!(this.teacher?.isClassTeacher || this.teacher?.classTeacher);
  }

  /** Subjects and classes from the admin's teaching assignments. */
  get teaching(): { subjects: number; classes: number } {
    const a: any[] = this.teacher?.classSubjectAssignments || [];
    if (a.length) {
      return {
        subjects: new Set(a.map(x => x.subjectId).filter(Boolean)).size,
        classes: new Set(a.map(x => `${x.classId}|${x.sectionId || ''}`)).size,
      };
    }
    return { subjects: (this.teacher?.subjectIds || []).length, classes: (this.teacher?.classIds || []).length };
  }

  private get joinIso(): string {
    return this.teacher?.joiningDate || this.teacher?.joinDate || '';
  }

  get joinLabel(): string {
    return this.formatDob(this.joinIso);
  }

  /** Whole years and months since the joining date; null without one. */
  get tenure(): { years: number; months: number; days: number; future: boolean } | null {
    const j = this.localDate(this.joinIso);
    if (!j) return null;
    const t = this.today();
    if (j > t) return { years: 0, months: 0, days: Math.round((j.getTime() - t.getTime()) / 86400000), future: true };
    let months = (t.getFullYear() - j.getFullYear()) * 12 + (t.getMonth() - j.getMonth());
    if (t.getDate() < j.getDate()) months--;
    const days = Math.round((t.getTime() - j.getTime()) / 86400000);
    return { years: Math.floor(months / 12), months: months % 12, days, future: false };
  }

  /** The big number on the service card: years, else months, else days. */
  get tenureView(): { num: number; unit: string; sub: string } | null {
    const t = this.tenure;
    if (!t) return null;
    const w = (n: number, one: string, many: string) => (n === 1 ? one : many);
    if (t.future) return { num: t.days, unit: w(t.days, 'day', 'days'), sub: 'until your first day' };
    if (t.years > 0) {
      return { num: t.years, unit: w(t.years, 'year', 'years'),
        sub: t.months ? `and ${t.months} ${w(t.months, 'month', 'months')} with the school` : 'with the school' };
    }
    if (t.months > 0) return { num: t.months, unit: w(t.months, 'month', 'months'), sub: 'with the school' };
    return { num: t.days, unit: w(t.days, 'day', 'days'), sub: 'with the school. Welcome!' };
  }

  /** Birthday and work anniversary countdowns. */
  get milestones(): EpMilestone[] {
    const out: EpMilestone[] = [];
    const dob = this.localDate(this.teacher?.dateOfBirth);
    if (dob) {
      const { date, days } = this.nextOccurrence(dob);
      out.push(days === 0
        ? { key: 'bday', icon: 'cake', title: 'Happy birthday!', sub: 'Have a lovely day', today: true }
        : { key: 'bday', icon: 'cake', title: `Birthday in ${days} ${days === 1 ? 'day' : 'days'}`, sub: `${date.getDate()} ${MON[date.getMonth()]}`, today: false });
    }
    const join = this.localDate(this.joinIso);
    const ten = this.tenure;
    if (join && ten && !ten.future) {
      const { date, days } = this.nextOccurrence(join);
      const n = date.getFullYear() - join.getFullYear();
      if (n > 0) {
        out.push(days === 0
          ? { key: 'anniv', icon: 'workspace_premium', title: `${n} ${n === 1 ? 'year' : 'years'} today!`, sub: 'Happy work anniversary', today: true }
          : { key: 'anniv', icon: 'workspace_premium', title: `${n}-year anniversary in ${days} ${days === 1 ? 'day' : 'days'}`, sub: `${date.getDate()} ${MON[date.getMonth()]}`, today: false });
      }
    }
    return out;
  }

  // ── Personal details ──────────────────────────────────────────────

  /** Street on one line, "City, State 560001" on the next, then country. */
  get addressLines(): string[] {
    const a = this.teacher?.address;
    if (!a) return [];
    const second = [a.city, a.state].filter((x: string) => x && x.trim()).join(', ') + (a.zip ? ` ${a.zip}` : '');
    return [a.street, second, a.country].map((x: string) => (x || '').trim()).filter(Boolean);
  }

  /** The six details an employee can fill in themselves. */
  get checks(): EpCheck[] {
    const t = this.teacher || {};
    return [
      { key: 'photo', label: 'Photo', icon: 'photo_camera', done: !!this.user?.profilePhotoUrl },
      { key: 'phone', label: 'Phone', icon: 'call', done: !!t.phone },
      { key: 'email', label: 'Email', icon: 'mail', done: !!t.email },
      { key: 'qualification', label: 'Qualification', icon: 'school', done: !!t.qualification },
      { key: 'specialization', label: 'Specialization', icon: 'auto_stories', done: !!t.specialization },
      { key: 'street', label: 'Home address', icon: 'home', done: this.addressLines.length > 0 },
    ];
  }

  get doneCount(): number {
    return this.checks.filter(c => c.done).length;
  }

  get donePct(): number {
    return Math.round(this.doneCount / this.checks.length * 100);
  }

  startEdit(): void {
    if (!this.teacher) return;
    this.edit = {
      phone: this.teacher.phone || '',
      email: this.teacher.email || '',
      qualification: this.teacher.qualification || '',
      specialization: this.teacher.specialization || '',
      address: {
        street:  this.teacher.address?.street || '',
        city:    this.teacher.address?.city || '',
        state:   this.teacher.address?.state || '',
        country: this.teacher.address?.country || '',
        zip:     this.teacher.address?.zip || '',
      },
      profilePhotoUrl: this.user?.profilePhotoUrl || '',
    };
    this.previewBroken = false;
    this.isEditing = true;
  }

  /** "Add" on a missing detail: open the form and put the cursor there. */
  fillIn(key: string): void {
    if (!this.isEditing) {
      this.startEdit();
      // Draw the form now so the field exists before we focus it.
      this.cdr.detectChanges();
    }
    const el = document.getElementById('ep-' + key) as HTMLInputElement | null;
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  cancelEdit(): void {
    this.isEditing = false;
  }

  save(): void {
    if (this.isSaving) return;
    this.isSaving = true;

    const teacherPayload = {
      phone: this.edit.phone || null,
      email: this.edit.email || null,
      qualification: this.edit.qualification || null,
      specialization: this.edit.specialization || null,
      address: this.edit.address,
    };
    const userPayload = {
      profilePhotoUrl: this.edit.profilePhotoUrl || null,
    };

    let pending = 2;
    let firstError: string | null = null;
    const finish = () => {
      if (--pending > 0) return;
      this.isSaving = false;
      if (firstError) {
        this.snackBar.open(firstError, 'Close', { duration: 4000 });
      } else {
        this.snackBar.open('Profile updated', 'Close', { duration: 2500 });
        this.isEditing = false;
        this.ngOnInit();
      }
    };

    this.api.updateMyEmployeeProfile(teacherPayload).subscribe({
      next: () => finish(),
      error: (err) => {
        firstError = err?.error?.message || 'Failed to update profile';
        finish();
      },
    });
    this.api.updateMyUserProfile(userPayload as any).subscribe({
      next: () => finish(),
      error: (err) => {
        if (!firstError) firstError = err?.error?.message || 'Failed to update photo';
        finish();
      },
    });
  }

  trackCheck = (_: number, c: EpCheck) => c.key;
  trackMilestone = (_: number, m: EpMilestone) => m.key;

  // ── Helpers ───────────────────────────────────────────────────────

  private today(): Date {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate());
  }

  private localDate(iso?: string): Date | null {
    if (!iso) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(iso);
    return isNaN(d.getTime()) ? null : d;
  }

  /** The next time this day-and-month comes round (today counts). 29 Feb is 28 Feb in other years. */
  private nextOccurrence(d: Date): { date: Date; days: number } {
    const t = this.today();
    const on = (y: number) => {
      const last = new Date(y, d.getMonth() + 1, 0).getDate();
      return new Date(y, d.getMonth(), Math.min(d.getDate(), last));
    };
    let next = on(t.getFullYear());
    if (next < t) next = on(t.getFullYear() + 1);
    return { date: next, days: Math.round((next.getTime() - t.getTime()) / 86400000) };
  }
}
