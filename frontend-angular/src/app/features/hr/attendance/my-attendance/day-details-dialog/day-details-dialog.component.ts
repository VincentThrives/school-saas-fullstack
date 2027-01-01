import { Component, Inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import {
  MAT_DIALOG_DATA, MatDialogModule, MatDialogRef,
} from '@angular/material/dialog';
import {
  EmployeeAttendance, RegularizationRequest,
} from '../../../../../core/models';

/**
 * Read-only day-details popup for a calendar cell tap. Shows
 * whatever data we have for the picked date — the attendance row
 * (IN / OUT / duration / status / source) if it exists, plus any
 * regularization request the employee submitted for that day.
 *
 * <p>Purpose: give employees a one-tap-away view of "what does the
 * system actually think happened on this day?" without navigating
 * away from the calendar. Especially useful for regularized days
 * where they want to see who approved it and what note HR left.</p>
 */
@Component({
  selector: 'app-day-details-dialog',
  standalone: true,
  imports: [
    CommonModule,
    MatIconModule, MatDialogModule,
  ],
  templateUrl: './day-details-dialog.component.html',
  styleUrl: './day-details-dialog.component.scss',
})
export class DayDetailsDialogComponent {

  constructor(
    private ref: MatDialogRef<DayDetailsDialogComponent, string | undefined>,
    @Inject(MAT_DIALOG_DATA) public data: {
      dateIso: string;
      row?: EmployeeAttendance;
      request?: RegularizationRequest;
      isWeekOff?: boolean;
      isHoliday?: boolean;
      holidayName?: string;
      isFuture?: boolean;
    },
  ) {}

  close(): void { this.ref.close(); }

  /** Ask the caller (My Attendance) to open the Apply Leave dialog
   *  for this date. We close first with a signal — my-attendance
   *  reacts in afterClosed() to hand off to the leave dialog. */
  applyForLeave(): void { this.ref.close('APPLY_LEAVE'); }

  /** Can the employee apply for leave on this day?
   *  Hidden for week-offs, declared holidays, and days already on
   *  leave. Everything else is fair game — including past dates
   *  (retro leave application is a valid use case for HR to allow). */
  get canApplyLeave(): boolean {
    if (this.data.isWeekOff) return false;
    if (this.data.isHoliday) return false;
    if (this.data.row?.status === 'ON_LEAVE') return false;
    return true;
  }

  get dateLabel(): string {
    const [y, m, d] = this.data.dateIso.split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString('en-IN',
      { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
  }

  /** Big date number and month for the popup's date block. Read as a
   *  local date so it never slips to the day before. */
  get dateParts(): { day: string; month: string; weekday: string } {
    const [y, m, d] = this.data.dateIso.split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    return {
      day: String(dt.getDate()),
      month: dt.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }),
      weekday: dt.toLocaleDateString('en-IN', { weekday: 'long' }),
    };
  }

  /** Colour of the popup's top band — the same day colours as the calendar. */
  get tone(): string {
    const r = this.data.row;
    if (r?.status === 'ON_LEAVE') return 'leave';
    if (r?.status === 'ABSENT') return 'absent';
    if (r?.status === 'HALF_DAY') return 'halfday';
    if (r?.status && r.late) return 'late';
    if (r?.status) return 'present';
    if (this.data.isHoliday) return 'holiday';
    if (this.data.isWeekOff) return 'off';
    return 'none';
  }

  /** Friendly status word ("Half-day" rather than "HALF_DAY"). */
  get statusLabel(): string {
    switch (this.data.row?.status) {
      case 'PRESENT':  return 'Present';
      case 'LATE':     return 'Late';
      case 'HALF_DAY': return 'Half-day';
      case 'ABSENT':   return 'Absent';
      case 'ON_LEAVE': return 'On leave';
      default:         return this.data.row?.status || '';
    }
  }

  /** Duration between IN and OUT — formatted as "Hh Mm". Handles
   *  the "OUT is before IN" case (usually an AM/PM typo on the
   *  regularization request) by flagging it explicitly instead of
   *  quietly returning "—". */
  get duration(): string {
    const inT = this.data.row?.inTime;
    const outT = this.data.row?.outTime;
    if (!inT || !outT) return '—';
    const ms = new Date(outT).getTime() - new Date(inT).getTime();
    if (ms < 0) return 'Invalid — OUT before IN';
    if (ms === 0) return '0m';
    const h = Math.floor(ms / 3_600_000);
    const m = Math.floor((ms % 3_600_000) / 60_000);
    if (h === 0) return `${m}m`;
    return `${h}h ${m}m`;
  }

  /** True when OUT is before IN — drives a warning tint on the
   *  duration tile so employees notice the bad data. */
  get isDurationInvalid(): boolean {
    const inT = this.data.row?.inTime;
    const outT = this.data.row?.outTime;
    if (!inT || !outT) return false;
    return new Date(outT).getTime() < new Date(inT).getTime();
  }

  /** Where the row came from — human-friendly copy. */
  /** Was this row created by the auto-absent scheduled job, even
   *  though its source may say MANUAL (legacy pre-fix rows)? Detect
   *  via the "Auto-marked" prefix on remarks so old rows still show
   *  the right copy. */
  private get isAutoStamped(): boolean {
    if (this.data.row?.source === 'AUTO') return true;
    const r = this.data.row?.remarks || '';
    return r.startsWith('Auto-marked') || r.startsWith('Auto-stamped');
  }

  get sourceLabel(): string {
    if (this.isAutoStamped) return 'Auto-marked by system';
    switch (this.data.row?.source) {
      case 'LOCATION':       return 'Location — phone GPS';
      case 'BIOMETRIC':      return 'Biometric terminal';
      case 'MANUAL':         return 'HR marked manually';
      case 'REGULARIZATION': return 'Regularization approved';
      default:               return '—';
    }
  }

  get sourceIcon(): string {
    if (this.isAutoStamped) return 'smart_toy';
    switch (this.data.row?.source) {
      case 'LOCATION':       return 'location_on';
      case 'BIOMETRIC':      return 'fingerprint';
      case 'MANUAL':         return 'edit';
      case 'REGULARIZATION': return 'assignment_turned_in';
      default:               return 'help_outline';
    }
  }

  requestStatusLabel(status?: string): string {
    switch (status) {
      case 'PENDING':        return 'Pending HR review';
      case 'AUTO_APPROVED':  return 'Auto-approved';
      case 'APPROVED':       return 'Approved';
      case 'REJECTED':       return 'Rejected';
      default:               return status || '—';
    }
  }

  requestStatusClass(status?: string): string {
    switch (status) {
      case 'PENDING':        return 'req-status--pending';
      case 'AUTO_APPROVED':
      case 'APPROVED':       return 'req-status--approved';
      case 'REJECTED':       return 'req-status--rejected';
      default:               return '';
    }
  }

  formatTime(iso?: string): string {
    if (!iso) return '—';
    return new Date(iso).toLocaleTimeString('en-IN',
      { hour: '2-digit', minute: '2-digit', hour12: true });
  }

  formatDateTime(iso?: string): string {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit', month: 'short',
      hour: '2-digit', minute: '2-digit', hour12: true,
    });
  }

  /** Which "empty state" copy to show when we have literally nothing
   *  for the day — future days, week-offs, or plain no-data days
   *  each get a distinct message. */
  get emptyStateCopy(): { icon: string; title: string; body: string } | null {
    if (this.data.row || this.data.request) return null;
    if (this.data.isFuture) return {
      icon: 'schedule',
      title: 'Future date',
      body: 'This day hasn\'t happened yet.',
    };
    if (this.data.isWeekOff) return {
      icon: 'weekend',
      title: 'Week off',
      body: 'No attendance expected on this day.',
    };
    if (this.data.isHoliday) return {
      icon: 'celebration',
      title: this.data.holidayName || 'Holiday',
      body: 'A school holiday — no attendance expected on this day.',
    };
    return {
      icon: 'event_busy',
      title: 'No attendance data',
      body: 'You didn\'t punch on this day. Submit a regularization from the '
          + 'Regularization tab if this should be corrected.',
    };
  }
}
