import { Component, EventEmitter, Inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { ApiService } from '../../../../core/services/api.service';
import { FeeLedgerPayment, FeeStatus, FeeStructure, StudentFeeLedger } from '../../../../core/models';
import { DonutChartComponent, DonutSegment } from '../../../../shared/components/charts/donut-chart/donut-chart.component';
import { ConfirmDialogComponent } from '../../../../shared/components/confirm-dialog/confirm-dialog.component';
import { InrPipe } from '../../../../shared/pipes/inr.pipe';
import { inr } from '../../../../shared/utils/inr';
import { AdjustFeeDialogComponent } from '../../adjust-fee/adjust-fee-dialog.component';
import { headIcon, sumAmounts } from '../../shared/fee-heads';
import { FEE_STATUS, initials, ledgerStatus, modeLabel, percent } from '../../shared/fee-status';
import { PaymentFormComponent } from '../payment-form/payment-form.component';

export interface StudentPanelData {
  studentId: string;
  academicYearId: string;
}

interface BreakdownLine { icon: string; label: string; note?: string; amount: number }

/** Side panel with one student's fees: what is owed, what was paid, and the actions on it. */
@Component({
  selector: 'app-student-panel',
  standalone: true,
  imports: [
    CommonModule, MatIconModule, MatTooltipModule, MatProgressSpinnerModule, MatDialogModule, MatSnackBarModule,
    DonutChartComponent, InrPipe,
  ],
  templateUrl: './student-panel.component.html',
  styleUrl: './student-panel.component.scss',
})
export class StudentPanelComponent {
  /** The student's fees changed, so figures on the page behind are out of date. */
  readonly changed = new EventEmitter<void>();

  ledger: StudentFeeLedger | null = null;
  loadError = '';
  status: FeeStatus = 'UNPAID';
  lines: BreakdownLine[] = [];
  payments: FeeLedgerPayment[] = [];
  segments: DonutSegment[] = [];
  paidPercent = 0;

  readonly statusInfo = FEE_STATUS;
  readonly initials = initials;
  readonly modeLabel = modeLabel;
  readonly inr = inr;

  private structures: FeeStructure[] = [];

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: StudentPanelData,
    private ref: MatDialogRef<StudentPanelComponent>,
    private api: ApiService,
    private dialog: MatDialog,
    private snack: MatSnackBar,
  ) {
    this.load();
  }

  static open(dialog: MatDialog, data: StudentPanelData): MatDialogRef<StudentPanelComponent> {
    return dialog.open(StudentPanelComponent, {
      data, width: '460px', maxWidth: '100vw', height: '100%', position: { top: '0', right: '0' },
      panelClass: 'nv-drawer-panel', autoFocus: false,
    });
  }

  /** Most recent payment that still counts. */
  get latestPayment(): FeeLedgerPayment | undefined { return this.payments.find(p => !p.voidedAt); }

  load(): void {
    this.loadError = '';
    this.api.getFeeLedgerForStudent(this.data.studentId, this.data.academicYearId).subscribe({
      next: res => {
        this.show(res.data);
        this.loadStructures(res.data.classId);
      },
      error: err => this.loadError = err?.error?.message || 'Could not load this student\'s fees.',
    });
  }

  close(): void { this.ref.close(); }

  recordPayment(payment?: FeeLedgerPayment): void {
    PaymentFormComponent.open(this.dialog, { ledger: this.ledger!, payment }).subscribe(ledger => {
      if (ledger) this.update(ledger, payment ? 'Payment corrected' : 'Payment recorded');
    });
  }

  adjust(): void {
    AdjustFeeDialogComponent.open(this.dialog, this.ledger!).subscribe(ledger => {
      if (ledger) this.update(ledger, 'Fee adjusted');
    });
  }

  voidPayment(payment: FeeLedgerPayment): void {
    ConfirmDialogComponent.ask(this.dialog, {
      title: `Void ${inr(payment.amount)}?`,
      message: `Receipt ${payment.receiptNumber} stays in the history marked as voided, and the amount goes back to pending.`,
      confirmLabel: 'Void payment',
      danger: true,
      reasonLabel: 'Reason (optional)',
    }).subscribe(({ reason }) => {
      this.api.voidFeeLedgerPayment(this.ledger!.ledgerId, payment.paymentId, { reason }).subscribe({
        next: res => this.update(res.data, 'Payment voided'),
        error: err => this.snack.open(err?.error?.message || 'Could not void the payment', 'Close', { duration: 3500 }),
      });
    });
  }

  openReceipt(payment: FeeLedgerPayment): void {
    import('../../receipt/fee-receipt.component').then(m => this.dialog.open(m.FeeReceiptComponent, {
      data: { ledger: this.ledger, payment },
      panelClass: 'fee-receipt-dialog-panel', width: 'auto', maxWidth: '95vw', autoFocus: false,
    }));
  }

  private update(ledger: StudentFeeLedger, message: string): void {
    this.show(ledger);
    this.snack.open(message, 'Close', { duration: 2500 });
    this.changed.emit();
  }

  private loadStructures(classId?: string): void {
    if (!classId) return;
    this.api.getFeeStructures(this.data.academicYearId, classId).subscribe({
      next: res => {
        this.structures = res.data || [];
        if (this.ledger) this.show(this.ledger);
      },
      error: () => {},
    });
  }

  private show(ledger: StudentFeeLedger): void {
    this.ledger = ledger;
    this.status = ledgerStatus(ledger);
    this.lines = this.breakdown(ledger);
    this.paidPercent = percent(ledger.totalPaid, ledger.totalDue);
    this.segments = [
      { label: 'Paid', value: ledger.totalPaid, color: 'var(--nv-green)' },
      { label: 'Pending', value: Math.max(0, ledger.balance), color: 'var(--nv-amber)' },
    ];

    // A corrected payment replaces the original in the list; voided ones stay visible.
    const replaced = new Set(ledger.payments.map(p => p.supersededPaymentId).filter(Boolean));
    this.payments = ledger.payments.filter(p => !replaced.has(p.paymentId))
      .sort((a, b) => b.paidAt.localeCompare(a.paidAt) || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  }

  private breakdown(l: StudentFeeLedger): BreakdownLine[] {
    // Heads are only listed when they explain the student's fee exactly.
    const heads = this.structures.flatMap(s => s.components ?? []);
    const school: BreakdownLine[] = heads.length && Math.abs(sumAmounts(heads) - l.totalFee) < 0.01
      ? heads.map(h => ({ icon: headIcon(h.name), label: h.name, amount: h.amount }))
      : [{ icon: 'school', label: 'School fee', amount: l.totalFee }];

    if (l.hostelFee) school.push({ icon: 'hotel', label: 'Hostel fee', amount: l.hostelFee });
    if (l.surcharge) school.push({ icon: 'add_circle_outline', label: 'Extra charge', note: l.surchargeReason, amount: l.surcharge });
    if (l.concession) school.push({ icon: 'sell', label: 'Concession', note: l.concessionReason, amount: -l.concession });
    return school;
  }
}
