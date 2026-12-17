import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { ApiService } from '../../../../core/services/api.service';
import { FeeTemplate } from '../../../../core/models';
import { ConfirmDialogComponent } from '../../../../shared/components/confirm-dialog/confirm-dialog.component';
import { InrPipe } from '../../../../shared/pipes/inr.pipe';
import { headIcon } from '../../shared/fee-heads';
import { TemplateEditorComponent } from '../template-editor/template-editor.component';

@Component({
  selector: 'app-template-list',
  standalone: true,
  imports: [CommonModule, MatIconModule, MatTooltipModule, MatDialogModule, MatSnackBarModule, InrPipe],
  templateUrl: './template-list.component.html',
  styleUrl: './template-list.component.scss',
})
export class TemplateListComponent {
  @Input({ required: true }) templates: FeeTemplate[] = [];
  /** Names of the classes using each template this year, by template id. */
  @Input() usedBy: Record<string, string[]> = {};

  @Output() changed = new EventEmitter<void>();
  @Output() use = new EventEmitter<FeeTemplate>();

  readonly headIcon = headIcon;

  constructor(private api: ApiService, private dialog: MatDialog, private snack: MatSnackBar) {}

  useText(template: FeeTemplate): string {
    const count = (this.usedBy[template.templateId] ?? []).length;
    return count ? `Used by ${count} ${count === 1 ? 'class' : 'classes'}` : 'Not used this year';
  }

  edit(template?: FeeTemplate): void {
    TemplateEditorComponent.open(this.dialog, { template }).subscribe(saved => {
      if (!saved) return;
      this.snack.open('Template saved', 'Close', { duration: 2500 });
      this.changed.emit();
    });
  }

  remove(template: FeeTemplate): void {
    const classes = this.usedBy[template.templateId]?.length || 0;
    ConfirmDialogComponent.ask(this.dialog, {
      title: `Delete "${template.name}"?`,
      message: classes
        ? `Fees already set for ${classes} ${classes === 1 ? 'class' : 'classes'} will stay as they are. Only the template is removed.`
        : 'This removes the template. No class is using it this year.',
      confirmLabel: 'Delete template',
      danger: true,
    }).subscribe(() => this.api.deleteFeeTemplate(template.templateId).subscribe({
      next: () => {
        this.snack.open('Template deleted', 'Close', { duration: 2500 });
        this.changed.emit();
      },
      error: err => this.snack.open(err?.error?.message || 'Could not delete the template', 'Close', { duration: 3500 }),
    }));
  }
}
