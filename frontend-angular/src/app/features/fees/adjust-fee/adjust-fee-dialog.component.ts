import { Component, Inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { Observable } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { CONCESSION_REASONS, StudentFeeLedger, SURCHARGE_REASONS } from '../../../core/models';
import { InrPipe } from '../../../shared/pipes/inr.pipe';

/**
 * Sets an extra charge and/or a concession on one student's fee. Each needs a
 * reason from a fixed list so the audit trail stays readable. Closes with the
 * updated ledger.
 */
@Component({
  selector: 'app-adjust-fee-dialog',
  standalone: true,
  imports: [CommonModule, FormsModule, MatDialogModule, MatIconModule, MatSelectModule, InrPipe],
  templateUrl: './adjust-fee-dialog.component.html',
  styleUrl: './adjust-fee-dialog.component.scss',
})
export class AdjustFeeDialogComponent {
  readonly surchargeReasons = SURCHARGE_REASONS;
  readonly concessionReasons = CONCESSION_REASONS;

  surcharge: number | null;
  surchargeReason: string;
  concession: number | null;
  concessionReason: string;
  saving = false;
  error = '';

  /** Class fee plus hostel, before any adjustment. */
  readonly baseFee: number;

  constructor(
    @Inject(MAT_DIALOG_DATA) public ledger: StudentFeeLedger,
    private ref: MatDialogRef<AdjustFeeDialogComponent, StudentFeeLedger>,
    private api: ApiService,
  ) {
    this.baseFee = ledger.totalFee + (ledger.hostelFee || 0);
    this.surcharge = ledger.surcharge || null;
    this.surchargeReason = ledger.surchargeReason || '';
    this.concession = ledger.concession || null;
    this.concessionReason = ledger.concessionReason || '';
  }

  static open(dialog: MatDialog, ledger: StudentFeeLedger): Observable<StudentFeeLedger | undefined> {
    return dialog.open<AdjustFeeDialogComponent, StudentFeeLedger, StudentFeeLedger>(AdjustFeeDialogComponent, {
      data: ledger, width: '500px', panelClass: 'nv-dialog-panel', autoFocus: false,
    }).afterClosed();
  }

  get newTotal(): number { return this.baseFee + (Number(this.surcharge) || 0) - (Number(this.concession) || 0); }

  get canSave(): boolean {
    const extra = Number(this.surcharge) || 0;
    const off = Number(this.concession) || 0;
    return !this.saving && extra >= 0 && off >= 0
      && (!extra || !!this.surchargeReason) && (!off || !!this.concessionReason);
  }

  close(): void { this.ref.close(); }

  save(): void {
    if (!this.canSave) return;
    const surcharge = Number(this.surcharge) || 0;
    const concession = Number(this.concession) || 0;
    this.saving = true;
    this.error = '';
    this.api.adjustFeeLedger(this.ledger.ledgerId, {
      surcharge,
      surchargeReason: surcharge ? this.surchargeReason : undefined,
      concession,
      concessionReason: concession ? this.concessionReason : undefined,
    }).subscribe({
      next: res => this.ref.close(res.data),
      error: err => {
        this.saving = false;
        this.error = err?.error?.message || 'Could not adjust the fee. Try again.';
      },
    });
  }
}
