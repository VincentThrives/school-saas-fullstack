import { Component, Inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { Observable } from 'rxjs';
import { ApiService } from '../../../../core/services/api.service';
import { FeeLedgerPayment, LedgerPaymentMode, StudentFeeLedger } from '../../../../core/models';
import { InrPipe } from '../../../../shared/pipes/inr.pipe';
import { PAYMENT_MODES, today } from '../../shared/fee-status';

export interface PaymentFormData {
  ledger: StudentFeeLedger;
  /** The payment being corrected. Omit to record a new one. */
  payment?: FeeLedgerPayment;
}

/** Record a payment, or correct an existing one. Closes with the updated ledger. */
@Component({
  selector: 'app-payment-form',
  standalone: true,
  imports: [CommonModule, FormsModule, MatDialogModule, MatIconModule, InrPipe],
  templateUrl: './payment-form.component.html',
  styleUrl: './payment-form.component.scss',
})
export class PaymentFormComponent {
  amount: number | null = null;
  mode: LedgerPaymentMode = 'CASH';
  paidAt = today();
  notes = '';
  reason = '';
  saving = false;
  error = '';

  /** Most that can be entered without taking the total paid above the total due. */
  readonly limit: number;
  readonly modes = PAYMENT_MODES;

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: PaymentFormData,
    private ref: MatDialogRef<PaymentFormComponent, StudentFeeLedger>,
    private api: ApiService,
  ) {
    const { ledger, payment } = data;
    this.limit = Math.max(0, ledger.totalDue - ledger.totalPaid + (payment?.amount ?? 0));
    if (payment) {
      this.amount = payment.amount;
      this.mode = payment.mode;
      this.paidAt = payment.paidAt;
      this.notes = payment.notes ?? '';
    }
  }

  static open(dialog: MatDialog, data: PaymentFormData): Observable<StudentFeeLedger | undefined> {
    return dialog.open<PaymentFormComponent, PaymentFormData, StudentFeeLedger>(PaymentFormComponent, {
      data, width: '480px', panelClass: 'nv-dialog-panel', autoFocus: '#payment-amount',
    }).afterClosed();
  }

  get tooMuch(): boolean { return Number(this.amount) > this.limit + 0.0001; }

  get canSave(): boolean { return !this.saving && Number(this.amount) > 0 && !this.tooMuch; }

  close(): void { this.ref.close(); }

  save(): void {
    if (!this.canSave) return;
    this.saving = true;
    this.error = '';
    const { ledger, payment } = this.data;
    const body = {
      amount: Number(this.amount),
      mode: this.mode,
      paidAt: this.paidAt || undefined,
      notes: this.notes.trim() || undefined,
    };
    const request = payment
      ? this.api.updateFeeLedgerPayment(ledger.ledgerId, payment.paymentId, { ...body, reason: this.reason.trim() || undefined })
      : this.api.appendFeePayment(ledger.ledgerId, body);
    request.subscribe({
      next: res => this.ref.close(res.data),
      error: err => {
        this.saving = false;
        this.error = err?.error?.message || 'Could not save the payment. Try again.';
      },
    });
  }
}
