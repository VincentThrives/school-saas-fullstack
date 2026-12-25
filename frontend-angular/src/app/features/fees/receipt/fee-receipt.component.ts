import { Component, ElementRef, Inject, Optional, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { FeeLedgerPayment, StudentFeeLedger, TenantPublicInfo } from '../../../core/models';
import { downloadOrOpenBlob } from '../../../shared/utils/download';
import { loadLogo, schoolForPdf } from '../shared/fee-pdf';
import { buildReceiptView, ReceiptView } from './receipt-view';
import { buildReceiptPdf } from './receipt-pdf';

/** Data passed to the receipt when it's opened as a dialog. */
export interface FeeReceiptDialogData {
  ledger: StudentFeeLedger;
  payment: FeeLedgerPayment;
}

/**
 * Fee receipt with Print and Download PDF.
 *
 * Opens two ways:
 * - As a dialog from the student fee panel ({@link FeeReceiptComponent.open}).
 *   The ledger and payment come in the dialog data, so nothing is fetched.
 * - On its own page at /fees/receipt/:ledgerId/:paymentId, which loads the ledger.
 *
 * The receipt on screen and the PDF read the same {@link ReceiptView}. The PDF
 * is drawn directly (receipt-pdf.ts), not captured from the page.
 */
@Component({
  selector: 'app-fee-receipt',
  standalone: true,
  imports: [CommonModule, MatIconModule, MatProgressSpinnerModule, MatSnackBarModule, MatDialogModule],
  templateUrl: './fee-receipt.component.html',
  styleUrl: './fee-receipt.component.scss',
})
export class FeeReceiptComponent {
  @ViewChild('paper') private paper?: ElementRef<HTMLElement>;

  isLoading = true;
  errorMessage = '';
  isDialog = false;
  downloading = false;
  view: ReceiptView | null = null;

  private ledger: StudentFeeLedger | null = null;
  private payment: FeeLedgerPayment | null = null;
  /** School name and logo from the sign-in, used when Settings → School Profile is empty. */
  private school: TenantPublicInfo | null;
  /** Settings → School Profile, which school admins can edit themselves. */
  private profile: any = null;

  static open(dialog: MatDialog, data: FeeReceiptDialogData): MatDialogRef<FeeReceiptComponent> {
    return dialog.open(FeeReceiptComponent, {
      data, width: '640px', maxWidth: '96vw', panelClass: 'nv-dialog-panel', autoFocus: false,
    });
  }

  constructor(
    @Optional() private route: ActivatedRoute,
    private api: ApiService,
    auth: AuthService,
    private snackBar: MatSnackBar,
    @Optional() private dialogRef: MatDialogRef<FeeReceiptComponent>,
    @Optional() @Inject(MAT_DIALOG_DATA) data: FeeReceiptDialogData | null,
  ) {
    this.school = auth.currentSchoolInfo;
    this.api.getSettings().subscribe({
      next: res => { this.profile = (res as any)?.data?.profile || null; this.refresh(); },
      error: () => { /* keep the sign-in fallback */ },
    });

    if (data) {
      this.isDialog = true;
      this.show(data.ledger, data.payment);
      return;
    }

    const ledgerId = this.route?.snapshot.paramMap.get('ledgerId');
    const paymentId = this.route?.snapshot.paramMap.get('paymentId');
    if (!ledgerId || !paymentId) {
      this.fail('Missing receipt reference.');
      return;
    }
    this.api.getFeeLedgerById(ledgerId).subscribe({
      next: res => {
        const ledger = res.data || null;
        this.show(ledger, ledger?.payments?.find(p => p.paymentId === paymentId) || null);
      },
      error: () => this.fail('Could not load this receipt.'),
    });
  }

  close(): void {
    this.dialogRef?.close();
  }

  async downloadPdf(): Promise<void> {
    if (!this.view || this.downloading) return;
    this.downloading = true;
    try {
      const logo = await loadLogo(this.view.school.logoUrl);
      const pdf = buildReceiptPdf(this.view, logo);
      downloadOrOpenBlob(pdf.output('blob'), `receipt-${this.view.receiptNo}.pdf`);
    } catch (e) {
      console.error('Receipt PDF failed', e);
      this.snackBar.open('Could not create the PDF. Please try again.', 'Close', { duration: 4000 });
    } finally {
      this.downloading = false;
    }
  }

  /**
   * Print only the receipt: copy it, with the page's styles, into a hidden
   * frame and print that, so the sidebar and header never reach the paper.
   */
  printReceipt(): void {
    const source = this.paper?.nativeElement;
    if (!source) return;
    const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).map(el => el.outerHTML).join('\n');
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
    document.body.appendChild(frame);
    const doc = frame.contentWindow?.document;
    if (!doc) { frame.remove(); return; }

    doc.open();
    doc.write(`<!doctype html><html><head><title>Receipt ${this.view?.receiptNo || ''}</title>${styles}
      <style>
        @page { size: A4; margin: 0; }
        html, body { margin: 0; padding: 0; background: #fff; }
        .paper { width: 210mm !important; max-width: none !important; min-height: 292mm !important; margin: 0 !important;
                 padding: 16mm 18mm 12mm !important;
                 border: 0 !important; border-radius: 0 !important; box-shadow: none !important; }
        .paper::before { border-radius: 0 !important; }
        * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      </style></head><body>${source.outerHTML}</body></html>`);
    doc.close();

    // Give the copied styles and the logo a moment, then print and clean up.
    setTimeout(() => {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      setTimeout(() => frame.remove(), 1000);
    }, 400);
  }

  private show(ledger: StudentFeeLedger | null, payment: FeeLedgerPayment | null): void {
    this.ledger = ledger;
    this.payment = payment;
    this.isLoading = false;
    if (!ledger || !payment) {
      this.fail('This payment was not found.');
      return;
    }
    this.refresh();
  }

  private fail(message: string): void {
    this.isLoading = false;
    this.errorMessage = message;
  }

  private refresh(): void {
    if (this.ledger && this.payment) this.view = buildReceiptView(this.ledger, this.payment, schoolForPdf(this.profile, this.school));
  }
}
