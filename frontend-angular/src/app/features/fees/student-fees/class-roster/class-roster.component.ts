import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleChange, MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { ApiService } from '../../../../core/services/api.service';
import { FeeRosterRow, FeeStatus } from '../../../../core/models';
import { ConfirmDialogComponent } from '../../../../shared/components/confirm-dialog/confirm-dialog.component';
import { InrPipe } from '../../../../shared/pipes/inr.pipe';
import { inr } from '../../../../shared/utils/inr';
import { AdjustFeeDialogComponent } from '../../adjust-fee/adjust-fee-dialog.component';
import { FEE_STATUS, initials } from '../../shared/fee-status';

/** Students of one class with their fee position and the per-student actions. */
@Component({
  selector: 'app-class-roster',
  standalone: true,
  imports: [
    CommonModule, FormsModule, MatIconModule, MatSelectModule, MatSlideToggleModule, MatTooltipModule,
    MatDialogModule, MatSnackBarModule, InrPipe,
  ],
  templateUrl: './class-roster.component.html',
  styleUrl: './class-roster.component.scss',
})
export class ClassRosterComponent implements OnChanges {
  @Input({ required: true }) academicYearId = '';
  @Input() classId = '';
  @Input() className = '';
  /** Section picked on the page; empty shows the whole class. */
  @Input() sectionId = '';
  @Input() sectionName = '';
  @Input({ required: true }) rows: FeeRosterRow[] = [];
  /** Whether this class offers a hostel. The hostel column is hidden otherwise. */
  @Input() hostelOffered = false;

  @Output() back = new EventEmitter<void>();
  @Output() view = new EventEmitter<string>();
  @Output() changed = new EventEmitter<void>();

  /** The section column, only useful for a whole class that has more than one section. */
  showSection = false;
  status: FeeStatus | '' = '';
  search = '';
  shown: FeeRosterRow[] = [];
  /** Students with a reminder or hostel change still being saved. */
  busy = new Set<string>();

  readonly statusInfo = FEE_STATUS;
  readonly statuses: FeeStatus[] = ['UNPAID', 'PARTIAL', 'OVERDUE', 'PAID', 'NO_FEE'];
  readonly initials = initials;

  constructor(private api: ApiService, private dialog: MatDialog, private snack: MatSnackBar) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['classId']) {
      this.status = '';
      this.search = '';
    }
    this.showSection = !this.sectionId && new Set(this.rows.map(r => r.sectionId).filter(Boolean)).size > 1;
    this.filter();
  }

  filter(): void {
    const q = this.search.trim().toLowerCase();
    this.shown = this.rows.filter(r =>
      (!this.sectionId || r.sectionId === this.sectionId)
      && (!this.status || r.status === this.status)
      && (!q || [r.studentName, r.admissionNumber, r.rollNumber].some(v => v?.toLowerCase().includes(q))));
  }

  get emptyMessage(): string {
    if (!this.rows.length) return 'There are no students in this class yet.';
    if (this.sectionId && !this.search.trim() && !this.status) return 'There are no students in this section.';
    return 'No students match these filters.';
  }

  trackById(_: number, row: FeeRosterRow): string { return row.studentId; }

  remind(row: FeeRosterRow): void {
    this.busy.add(row.studentId);
    this.api.notifyFeeDue({
      studentId: row.studentId, academicYearId: this.academicYearId, outstandingAmount: row.balance,
    }).subscribe({
      next: res => {
        this.busy.delete(row.studentId);
        const count = res.data ?? 0;
        this.notify(count
          ? `Reminder sent to ${count} ${count === 1 ? 'person' : 'people'}`
          : 'This student has no login accounts yet. Create them in Manage Users.', count ? 3000 : 5000);
      },
      error: err => {
        this.busy.delete(row.studentId);
        this.notify(err?.error?.message || 'Could not send the reminder');
      },
    });
  }

  adjust(row: FeeRosterRow): void {
    this.api.getFeeLedgerForStudent(row.studentId, this.academicYearId).subscribe({
      next: res => AdjustFeeDialogComponent.open(this.dialog, res.data).subscribe(ledger => {
        if (!ledger) return;
        this.notify('Fee adjusted');
        this.changed.emit();
      }),
      error: err => this.notify(err?.error?.message || 'Could not load this student\'s fee'),
    });
  }

  toggleHostel(row: FeeRosterRow, event: MatSlideToggleChange): void {
    // The switch follows the saved value, so put it back until the change is stored.
    const enrolled = event.checked;
    event.source.checked = row.hostelEnrolled;
    if (enrolled || row.paid <= 0) {
      this.saveHostel(row, enrolled);
      return;
    }
    ConfirmDialogComponent.ask(this.dialog, {
      title: `Remove hostel for ${row.studentName}?`,
      message: `${row.studentName} has already paid ${inr(row.paid)}. The total goes down, and anything paid above it shows as credit.`,
      confirmLabel: 'Remove hostel',
      danger: true,
    }).subscribe(() => this.saveHostel(row, false));
  }

  private saveHostel(row: FeeRosterRow, hostelEnrolled: boolean): void {
    this.busy.add(row.studentId);
    this.api.setStudentHostelEnrollment({
      studentId: row.studentId, academicYearId: this.academicYearId, hostelEnrolled,
    }).subscribe({
      next: res => {
        this.busy.delete(row.studentId);
        row.hostelEnrolled = hostelEnrolled;
        this.notify(hostelEnrolled
          ? `Hostel added for ${row.studentName} (${inr(res.data.hostelFee)})`
          : `Hostel removed for ${row.studentName}`);
        this.changed.emit();
      },
      error: err => {
        this.busy.delete(row.studentId);
        this.notify(err?.error?.message || 'Could not update the hostel status');
      },
    });
  }

  private notify(message: string, duration = 3500): void { this.snack.open(message, 'Close', { duration }); }
}
