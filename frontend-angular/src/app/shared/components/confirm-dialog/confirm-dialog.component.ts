import { Component, Inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { Observable } from 'rxjs';
import { filter } from 'rxjs/operators';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  /** Shows an optional text box with this label; its text is returned. */
  reasonLabel?: string;
}

export interface ConfirmResult { reason?: string }

@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  imports: [CommonModule, FormsModule, MatDialogModule, MatIconModule],
  templateUrl: './confirm-dialog.component.html',
  styleUrl: './confirm-dialog.component.scss',
})
export class ConfirmDialogComponent {
  reason = '';

  constructor(
    @Inject(MAT_DIALOG_DATA) public options: ConfirmOptions,
    private ref: MatDialogRef<ConfirmDialogComponent, ConfirmResult>,
  ) {}

  /** Emits once, only when the person confirms. */
  static ask(dialog: MatDialog, options: ConfirmOptions): Observable<ConfirmResult> {
    return dialog.open<ConfirmDialogComponent, ConfirmOptions, ConfirmResult>(ConfirmDialogComponent, {
      data: options, width: '440px', panelClass: 'nv-dialog-panel', autoFocus: false,
    }).afterClosed().pipe(filter((result): result is ConfirmResult => !!result));
  }

  cancel(): void { this.ref.close(); }

  confirm(): void { this.ref.close({ reason: this.reason.trim() || undefined }); }
}
