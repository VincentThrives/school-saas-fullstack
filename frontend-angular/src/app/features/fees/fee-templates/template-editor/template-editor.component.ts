import { Component, Inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { Observable } from 'rxjs';
import { ApiService } from '../../../../core/services/api.service';
import { FeeTemplate, FeeTemplateHead } from '../../../../core/models';
import { headIcon, STANDARD_HEADS, SUGGESTED_HEADS } from '../../shared/fee-heads';

export interface TemplateEditorData {
  /** Omit to create a new template. */
  template?: FeeTemplate;
}

/** Create or edit a fee template. Closes with the saved template. */
@Component({
  selector: 'app-template-editor',
  standalone: true,
  imports: [CommonModule, FormsModule, MatDialogModule, MatIconModule],
  templateUrl: './template-editor.component.html',
  styleUrl: './template-editor.component.scss',
})
export class TemplateEditorComponent {
  name = '';
  description = '';
  heads: FeeTemplateHead[] = [];
  newHeadName = '';
  saving = false;
  error = '';
  readonly headIcon = headIcon;

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: TemplateEditorData,
    private ref: MatDialogRef<TemplateEditorComponent, FeeTemplate>,
    private api: ApiService,
  ) {
    const template = data.template;
    this.name = template?.name ?? '';
    this.description = template?.description ?? '';
    this.heads = template
      ? template.heads.map(h => ({ ...h }))
      : STANDARD_HEADS.map(name => ({ name, defaultAmount: null }));
  }

  static open(dialog: MatDialog, data: TemplateEditorData = {}): Observable<FeeTemplate | undefined> {
    return dialog.open<TemplateEditorComponent, TemplateEditorData, FeeTemplate>(TemplateEditorComponent, {
      data, width: '640px', panelClass: 'nv-dialog-panel', autoFocus: 'first-tabbable',
    }).afterClosed();
  }

  get suggestions(): string[] {
    return SUGGESTED_HEADS.filter(name => !this.has(name));
  }

  get canSave(): boolean {
    return !this.saving && !!this.name.trim() && this.heads.length > 0 && this.heads.every(h => h.name.trim());
  }

  addHead(name: string): void {
    const clean = name.trim();
    if (!clean) return;
    if (this.has(clean)) {
      this.error = `"${clean}" is already in the list.`;
      return;
    }
    this.error = '';
    this.heads.push({ name: clean, defaultAmount: null });
    this.newHeadName = '';
  }

  removeHead(index: number): void { this.heads.splice(index, 1); }

  close(): void { this.ref.close(); }

  save(): void {
    if (!this.canSave) return;
    this.saving = true;
    this.error = '';
    const body = { name: this.name.trim(), description: this.description.trim(), heads: this.heads };
    const request = this.data.template
      ? this.api.updateFeeTemplate(this.data.template.templateId, body)
      : this.api.createFeeTemplate(body);
    request.subscribe({
      next: res => this.ref.close(res.data),
      error: err => {
        this.saving = false;
        this.error = err?.error?.message || 'Could not save the template. Try again.';
      },
    });
  }

  private has(name: string): boolean {
    return this.heads.some(h => h.name.trim().toLowerCase() === name.toLowerCase());
  }
}
