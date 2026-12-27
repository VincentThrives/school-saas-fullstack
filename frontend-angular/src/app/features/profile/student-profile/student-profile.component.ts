import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { ChangePasswordDialogComponent } from '../../../shared/components/change-password-dialog/change-password-dialog.component';

/** One line of the "profile check": a detail the student can fill in. */
export interface SpCheck {
  key: 'photo' | 'phone' | 'email' | 'bloodGroup' | 'address' | 'parentName' | 'parentPhone' | 'parentEmail';
  label: string;
  icon: string;
  done: boolean;
}

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

@Component({
  selector: 'app-student-profile',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatIconModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    MatDialogModule,
  ],
  templateUrl: './student-profile.component.html',
  styleUrl: './student-profile.component.scss',
})
export class StudentProfileComponent implements OnInit {
  student: any = null;
  user: any = null;
  classes: any[] = [];
  /** "2026-27" for the ID card, from the student's academic year. */
  yearLabel = '';
  isLoading = true;
  isSaving = false;
  isEditing = false;
  /** ID card shows its back side. */
  flipped = false;
  /** The saved photo link did not load; show initials instead. */
  photoBroken = false;
  /** The photo link being typed did not load. */
  previewBroken = false;

  /** Editable form. Pre-populated from the loaded record on every Edit
   *  click so Cancel discards changes. */
  edit = {
    phone: '',
    email: '',
    bloodGroup: '',
    parentName: '',
    parentPhone: '',
    parentEmail: '',
    address: { street: '', city: '', state: '', zip: '' },
    profilePhotoUrl: '',
  };

  constructor(
    private api: ApiService,
    private auth: AuthService,
    private snackBar: MatSnackBar,
    private dialog: MatDialog,
  ) {}

  /** Opens the reusable Change Password dialog for the logged-in student. */
  openChangePassword(): void {
    this.dialog.open(ChangePasswordDialogComponent, {
      width: '420px',
      maxWidth: '95vw',
      autoFocus: 'first-tabbable',
      restoreFocus: true,
    });
  }

  ngOnInit(): void {
    // Pull the User record (photo) and the Student record (school info +
    // editable fields) in parallel.
    this.api.getMyStudentProfile().subscribe({
      next: (res) => {
        this.student = res?.data || null;
        this.isLoading = false;
        this.pickYear();
      },
      error: () => { this.isLoading = false; },
    });
    this.api.getMyUserProfile().subscribe({
      next: (res) => { this.user = res?.data || null; this.photoBroken = false; },
      error: () => { /* non-fatal */ },
    });
    // Resolve class name client-side — backend returns classId only.
    this.api.getClasses().subscribe({
      next: (res) => { this.classes = res?.data || []; },
      error: () => { this.classes = []; },
    });
    this.api.getAcademicYears().subscribe({
      next: (res) => { this.years = res?.data || []; this.pickYear(); },
      error: () => { this.years = []; },
    });
  }

  private years: any[] = [];

  /** The student's own year label; the school's current year if not found. */
  private pickYear(): void {
    const mine = this.years.find((y) => y.academicYearId === this.student?.academicYearId);
    const current = this.years.find((y) => y.current || y.isCurrent);
    this.yearLabel = (mine || current)?.label || '';
  }

  // ── School record (read-only) ─────────────────────────────────────

  get className(): string {
    if (!this.student?.classId) return '-';
    const cls = this.classes.find(c => c.classId === this.student.classId);
    if (!cls) return this.student.className
      ? this.student.className + (this.student.sectionName ? ` - ${this.student.sectionName}` : '')
      : this.student.classId;
    const sec = (cls.sections || []).find((s: any) => s.sectionId === this.student.sectionId);
    return cls.name + (sec ? ` - ${sec.name}` : '');
  }

  /** "Class 6th - A"; no second "Class" when the school's name already has it. */
  get classLabel(): string {
    const c = this.className;
    return /\bclass\b|\bgrade\b|\bstd\b/i.test(c) ? c : `Class ${c}`;
  }

  get fullName(): string {
    return [this.student?.firstName, this.student?.lastName].filter(Boolean).join(' ');
  }

  get studentInitial(): string {
    return (this.student?.firstName?.[0] || '?').toUpperCase();
  }

  /** "BI" for the photo frame when there is no photo. */
  get initials(): string {
    const parts = [this.student?.firstName, this.student?.lastName].filter(Boolean);
    return (parts.map((p: string) => p[0]).join('').slice(0, 2) || '?').toUpperCase();
  }

  get photoUrl(): string {
    return this.photoBroken ? '' : (this.user?.profilePhotoUrl || '');
  }

  get genderText(): string {
    const g = (this.student?.gender || '').toString().toLowerCase();
    return g ? g[0].toUpperCase() + g.slice(1) : '-';
  }

  /** "01 May 2015". Dates come as YYYY-MM-DD; read them as local dates. */
  formatDob(iso: string): string {
    if (!iso) return '-';
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(iso);
    if (isNaN(d.getTime())) return '-';
    return `${String(d.getDate()).padStart(2, '0')} ${MON[d.getMonth()]} ${d.getFullYear()}`;
  }

  // ── School (for the ID card) ──────────────────────────────────────

  get school() {
    return this.auth.currentSchoolInfo;
  }

  get schoolInitial(): string {
    return (this.school?.schoolName?.trim()?.[0] || 'S').toUpperCase();
  }

  // ── Personal details ──────────────────────────────────────────────

  /** Street on one line, "City, State 560001" on the next. */
  get addressLines(): string[] {
    const a = this.student?.address;
    if (!a) return [];
    const second = [a.city, a.state].filter((x: string) => x && x.trim()).join(', ') + (a.zip ? ` ${a.zip}` : '');
    return [a.street, second].map((x: string) => (x || '').trim()).filter(Boolean);
  }

  /** The eight details a student can fill in themselves. */
  get checks(): SpCheck[] {
    const s = this.student || {};
    return [
      { key: 'photo', label: 'Photo', icon: 'photo_camera', done: !!this.user?.profilePhotoUrl },
      { key: 'phone', label: 'Your phone', icon: 'call', done: !!s.phone },
      { key: 'email', label: 'Your email', icon: 'mail', done: !!s.email },
      { key: 'bloodGroup', label: 'Blood group', icon: 'bloodtype', done: !!s.bloodGroup },
      { key: 'address', label: 'Home address', icon: 'home', done: this.addressLines.length > 0 },
      { key: 'parentName', label: 'Parent name', icon: 'person', done: !!s.parentName },
      { key: 'parentPhone', label: 'Parent phone', icon: 'phone_iphone', done: !!s.parentPhone },
      { key: 'parentEmail', label: 'Parent email', icon: 'alternate_email', done: !!s.parentEmail },
    ];
  }

  get doneCount(): number {
    return this.checks.filter((c) => c.done).length;
  }

  get missing(): SpCheck[] {
    return this.checks.filter((c) => !c.done);
  }

  /** Blood group choices; keeps an unusual saved value selectable. */
  get bloodGroups(): string[] {
    const cur = (this.edit.bloodGroup || '').trim();
    return cur && !BLOOD_GROUPS.includes(cur) ? [cur, ...BLOOD_GROUPS] : BLOOD_GROUPS;
  }

  /** Students log in with their parent's phone number. The server rebuilds
   *  the login ID when the saved number changes to one with 10+ digits
   *  (StudentService.resyncUsernameAfterParentPhoneChange). */
  get parentPhoneChanged(): boolean {
    const digits = (v: string) => (v || '').replace(/\D/g, '');
    const next = digits(this.edit.parentPhone);
    return this.isEditing && next.length >= 10 && next !== digits(this.student?.parentPhone || '');
  }

  toggleFlip(): void {
    this.flipped = !this.flipped;
  }

  startEdit(): void {
    if (!this.student) return;
    // Snapshot current values into the edit model.
    this.edit = {
      phone: this.student.phone || '',
      email: this.student.email || '',
      bloodGroup: this.student.bloodGroup || '',
      parentName: this.student.parentName || '',
      parentPhone: this.student.parentPhone || '',
      parentEmail: this.student.parentEmail || '',
      address: {
        street: this.student.address?.street || '',
        city:   this.student.address?.city || '',
        state:  this.student.address?.state || '',
        zip:    this.student.address?.zip || '',
      },
      profilePhotoUrl: this.user?.profilePhotoUrl || '',
    };
    this.previewBroken = false;
    this.isEditing = true;
  }

  /** "Add parent email" in the profile check: open the form at that box. */
  fillIn(key: SpCheck['key']): void {
    if (!this.isEditing) this.startEdit();
    setTimeout(() => {
      const el = document.getElementById('sp-' + key) as HTMLElement | null;
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.focus();
    }, 60);
  }

  cancelEdit(): void {
    this.isEditing = false;
  }

  save(): void {
    if (this.isSaving) return;
    this.isSaving = true;

    // Two parallel saves: Student-record fields → /students/me/profile,
    // profile photo (lives on User) → /users/me. Both succeed/fail
    // independently; we surface a single snackbar at the end.
    const studentPayload = {
      phone: this.edit.phone || null,
      email: this.edit.email || null,
      bloodGroup: this.edit.bloodGroup || null,
      parentName: this.edit.parentName || null,
      parentPhone: this.edit.parentPhone || null,
      parentEmail: this.edit.parentEmail || null,
      address: this.edit.address,
    };
    const userPayload = {
      profilePhotoUrl: this.edit.profilePhotoUrl || null,
    };
    const loginChanged = this.parentPhoneChanged;

    let pending = 2;
    let firstError: string | null = null;
    const finish = () => {
      if (--pending > 0) return;
      this.isSaving = false;
      if (firstError) {
        this.snackBar.open(firstError, 'Close', { duration: 4000 });
      } else {
        this.snackBar.open(
          loginChanged ? 'Profile updated. Your login ID now uses the new parent phone number.' : 'Profile updated',
          'Close', { duration: loginChanged ? 6000 : 2500 });
        this.isEditing = false;
        this.ngOnInit(); // refresh
      }
    };

    this.api.updateMyStudentProfile(studentPayload).subscribe({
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
}
