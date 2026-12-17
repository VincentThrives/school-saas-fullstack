import { Component, Inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { Observable } from 'rxjs';
import { ApiService } from '../../../../core/services/api.service';
import { FeeStructure, FeeTemplate, SchoolClass } from '../../../../core/models';
import { InrPipe } from '../../../../shared/pipes/inr.pipe';
import { inr } from '../../../../shared/utils/inr';
import { TemplateEditorComponent } from '../../fee-templates/template-editor/template-editor.component';
import { headIcon, hostelText, sumAmounts } from '../../shared/fee-heads';

export interface ClassFeeEditorData {
  academicYearId: string;
  classes: SchoolClass[];
  /** The year's fees, so classes that already have one can be flagged. */
  structures: FeeStructure[];
  templates: FeeTemplate[];
  /** Class to open with. Its current fee is loaded into the form. */
  classId?: string;
  template?: FeeTemplate;
}

export interface ClassFeeEditorResult {
  classIds: string[];
}

interface HeadRow {
  headId?: string;
  name: string;
  amount: number | null;
  selected: boolean;
  /** Added here rather than coming from the template, so it can be removed. */
  extra?: boolean;
}

/** Pick a template, tick the heads that apply, enter amounts and save them to one or more classes. */
@Component({
  selector: 'app-class-fee-editor',
  standalone: true,
  imports: [CommonModule, FormsModule, MatDialogModule, MatIconModule, MatSlideToggleModule, InrPipe],
  templateUrl: './class-fee-editor.component.html',
  styleUrl: './class-fee-editor.component.scss',
})
export class ClassFeeEditorComponent {
  templates: FeeTemplate[];
  templateId: string | null = null;
  selectedClassIds = new Set<string>();
  rows: HeadRow[] = [];
  newHeadName = '';

  hostelEnabled = false;
  hostelGenderSplit = false;
  hostelAmount: number | null = null;
  hostelBoysAmount: number | null = null;
  hostelGirlsAmount: number | null = null;
  dueDate = '';
  description = '';

  saving = false;
  /** Rejected by the server, or a head that could not be added. */
  error = '';
  /** Problems in the form are only pointed out after the first attempt to save. */
  submitted = false;
  readonly headIcon = headIcon;

  private current = new Map<string, { amount: number; fee: FeeStructure }>();

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: ClassFeeEditorData,
    private ref: MatDialogRef<ClassFeeEditorComponent, ClassFeeEditorResult>,
    private api: ApiService,
    private dialog: MatDialog,
  ) {
    this.templates = [...data.templates];
    for (const s of data.structures) {
      const seen = this.current.get(s.classId);
      this.current.set(s.classId, { amount: (seen?.amount ?? 0) + s.amount, fee: seen?.fee ?? s });
    }
    if (data.classId) {
      this.selectedClassIds.add(data.classId);
      this.loadFrom(data.structures.filter(s => s.classId === data.classId));
    }
    if (data.template) this.chooseTemplate(data.template);
    else if (!this.rows.length && this.templates.length === 1) this.chooseTemplate(this.templates[0]);
  }

  static open(dialog: MatDialog, data: ClassFeeEditorData): Observable<ClassFeeEditorResult | undefined> {
    return dialog.open<ClassFeeEditorComponent, ClassFeeEditorData, ClassFeeEditorResult>(ClassFeeEditorComponent, {
      data, width: '760px', panelClass: 'nv-dialog-panel', autoFocus: false,
    }).afterClosed();
  }

  get title(): string {
    const name = this.data.classes.find(c => c.classId === this.data.classId)?.name;
    if (!name) return 'Create fee structure';
    return this.hasFee(this.data.classId!) ? `Edit fees – ${name}` : `Set fees – ${name}`;
  }

  get selectedRows(): HeadRow[] { return this.rows.filter(r => r.selected); }

  get total(): number { return sumAmounts(this.selectedRows); }

  get missingAmounts(): HeadRow[] { return this.selectedRows.filter(r => !(Number(r.amount) > 0)); }

  get classesWithoutFee(): SchoolClass[] { return this.data.classes.filter(c => !this.hasFee(c.classId)); }

  /** What saving would change on selected classes that already have a fee. */
  get changes(): { name: string; text: string }[] {
    return this.data.classes
      .filter(c => this.selectedClassIds.has(c.classId) && this.hasFee(c.classId))
      .map(c => ({ name: c.name, text: this.changesFor(c.classId) }))
      .filter(c => c.text);
  }

  hasFee(classId: string): boolean { return this.current.has(classId); }

  feeOf(classId: string): number { return this.current.get(classId)?.amount ?? 0; }

  toggleClass(classId: string): void {
    if (!this.selectedClassIds.delete(classId)) this.selectedClassIds.add(classId);
  }

  selectClassesWithoutFee(): void {
    this.classesWithoutFee.forEach(c => this.selectedClassIds.add(c.classId));
  }

  /** Amounts already typed are kept for heads with the same name. */
  chooseTemplate(template: FeeTemplate): void {
    const typed = new Map(this.rows.map(r => [r.name.toLowerCase(), r]));
    this.templateId = template.templateId;
    this.rows = template.heads.map(h => {
      const before = typed.get(h.name.toLowerCase());
      return {
        headId: h.headId,
        name: h.name,
        amount: before?.amount ?? h.defaultAmount ?? null,
        selected: before?.selected ?? true,
      };
    });
  }

  newTemplate(): void {
    TemplateEditorComponent.open(this.dialog).subscribe(saved => {
      if (!saved) return;
      this.templates.push(saved);
      this.chooseTemplate(saved);
    });
  }

  onAmount(row: HeadRow): void {
    if (Number(row.amount) > 0) row.selected = true;
  }

  addHead(): void {
    const name = this.newHeadName.trim();
    if (!name) return;
    if (this.rows.some(r => r.name.toLowerCase() === name.toLowerCase())) {
      this.error = `"${name}" is already in the list.`;
      return;
    }
    this.error = '';
    this.rows.push({ name, amount: null, selected: true, extra: true });
    this.newHeadName = '';
  }

  removeHead(row: HeadRow): void { this.rows = this.rows.filter(r => r !== row); }

  close(): void { this.ref.close(); }

  save(): void {
    this.submitted = true;
    this.error = '';
    if (this.problem || this.saving) return;

    const classIds = [...this.selectedClassIds];
    this.saving = true;
    this.api.applyFeesToClasses({
      academicYearId: this.data.academicYearId,
      classIds,
      templateId: this.templateId ?? undefined,
      components: this.selectedRows.map(r => ({ headId: r.headId, name: r.name, amount: Number(r.amount) })),
      ...this.hostelFields(),
      dueDate: this.dueDate || undefined,
      description: this.description.trim() || undefined,
    }).subscribe({
      next: () => this.ref.close({ classIds }),
      error: err => {
        this.saving = false;
        this.error = err?.error?.message || 'Could not save the fees. Try again.';
      },
    });
  }

  get problem(): string {
    if (!this.selectedClassIds.size) return 'Select at least one class.';
    if (!this.selectedRows.length) return 'Tick at least one fee head.';
    if (this.missingAmounts.length) {
      return `Enter an amount for ${this.missingAmounts.map(r => r.name).join(', ')}, or untick it.`;
    }
    return '';
  }

  private changesFor(classId: string): string {
    const { amount, fee } = this.current.get(classId)!;
    const parts: string[] = [];
    if (amount !== this.total) parts.push(`${inr(amount)} → ${inr(this.total)}`);

    const hostelBefore = hostelText(fee, inr);
    const hostelAfter = hostelText({ ...fee, ...this.hostelFields() }, inr);
    if (fee.hostelEnabled && !this.hostelEnabled) parts.push(`hostel fee (${hostelBefore}) removed`);
    else if (hostelBefore !== hostelAfter) parts.push(`hostel fee now ${hostelAfter}`);

    if (fee.dueDate && fee.dueDate !== this.dueDate) {
      parts.push(this.dueDate ? 'due date changed' : 'due date removed');
    }
    return parts.join(', ');
  }

  private hostelFields() {
    const split = this.hostelEnabled && this.hostelGenderSplit;
    return {
      hostelEnabled: this.hostelEnabled,
      hostelGenderSplit: split,
      hostelAmount: this.hostelEnabled && !split ? Number(this.hostelAmount) || 0 : 0,
      hostelBoysAmount: split ? Number(this.hostelBoysAmount) || 0 : 0,
      hostelGirlsAmount: split ? Number(this.hostelGirlsAmount) || 0 : 0,
    };
  }

  private loadFrom(structures: FeeStructure[]): void {
    const fee = structures[0];
    if (!fee) return;
    const components = structures.flatMap(s => s.components?.length
      ? s.components
      : [{ headId: undefined, name: structures.length > 1 && s.description ? s.description : 'School fee', amount: s.amount }]);
    this.rows = components.map(c => ({ headId: c.headId, name: c.name, amount: c.amount, selected: true }));

    // Offer the template's other heads too, unticked.
    const template = this.templates.find(t => t.templateId === fee.templateId);
    if (template) {
      this.templateId = template.templateId;
      const present = new Set(this.rows.map(r => r.name.toLowerCase()));
      for (const h of template.heads) {
        if (!present.has(h.name.toLowerCase())) {
          this.rows.push({ headId: h.headId, name: h.name, amount: h.defaultAmount ?? null, selected: false });
        }
      }
    }

    this.hostelEnabled = !!fee.hostelEnabled;
    this.hostelGenderSplit = !!fee.hostelGenderSplit;
    this.hostelAmount = fee.hostelAmount || null;
    this.hostelBoysAmount = fee.hostelBoysAmount || null;
    this.hostelGirlsAmount = fee.hostelGirlsAmount || null;
    this.dueDate = fee.dueDate ?? '';
    this.description = fee.description ?? '';
  }
}
