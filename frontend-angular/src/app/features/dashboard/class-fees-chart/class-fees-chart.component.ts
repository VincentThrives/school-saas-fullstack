import { Component, ElementRef, Input, OnChanges, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Params, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Subscription } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { UserRole } from '../../../core/models';
import { axisTicks } from '../../../shared/components/charts/chart-utils';
import { InrPipe } from '../../../shared/pipes/inr.pipe';
import { sortClassesByName } from '../../../shared/utils/class-sort';
import { inr, inrShort } from '../../../shared/utils/inr';
import { percent } from '../../fees/shared/fee-status';

/** One class, as returned by `/dashboard/fees-by-class`. */
interface ClassFees {
  classId: string;
  className: string;
  studentCount: number;
  /** Everyone who still owes something, including the partly paid. */
  pendingStudents: number;
  partialStudents?: number;
  totalDue: number;
  totalPaid: number;
  totalPending: number;
}

interface Column {
  id: string;
  name: string;
  students: number;
  /** False when the class has students but no fees set, so there is nothing to collect yet. */
  hasFees: boolean;
  notPaid: number;
  partial: number;
  due: number;
  paid: number;
  pending: number;
  percent: number;
  /** Share of the axis the whole column takes, and of the column that is collected. 0 to 1. */
  height: number;
  filled: number;
  /** Where a click goes. Null when the user can't open the fees pages. */
  link: { path: string; query: Params } | null;
  /** The same details as the tooltip, for screen readers. */
  summary: string;
}

/** The backend's bucket for old fee records that have no class. */
const UNASSIGNED = '__unassigned__';
/** Keep in step with `.tip` in the stylesheet. */
const TIP_WIDTH = 212;
const TIP_GAP = 6;

/**
 * Fees collected and pending, one column per class. A click opens that class on
 * the Fees Payment page. Shared by the admin and principal dashboards.
 */
@Component({
  selector: 'app-class-fees-chart',
  standalone: true,
  imports: [CommonModule, RouterLink, MatIconModule, MatProgressSpinnerModule, InrPipe],
  templateUrl: './class-fees-chart.component.html',
  styleUrl: './class-fees-chart.component.scss',
})
export class ClassFeesChartComponent implements OnChanges {
  /** Null while the dashboard is still finding the current year. Empty means "let the backend pick". */
  @Input() yearId: string | null = null;
  @Input() yearLabel = '';

  @ViewChild('area') private area?: ElementRef<HTMLElement>;

  state: 'loading' | 'ready' | 'failed' = 'loading';
  columns: Column[] = [];
  ticks: { at: number; label: string }[] = [];
  total = { due: 0, paid: 0, pending: 0, percent: 0 };
  tip: { column: Column; left: number } | null = null;

  /** The fees pages open for the school admin only. */
  readonly canOpenFees: boolean;

  private request?: Subscription;

  constructor(private api: ApiService, auth: AuthService) {
    this.canOpenFees = auth.currentRole === UserRole.SCHOOL_ADMIN && auth.isFeatureEnabled('fee');
  }

  ngOnChanges(): void {
    if (this.yearId !== null) this.load();
  }

  load(): void {
    this.state = 'loading';
    this.tip = null;
    this.request?.unsubscribe();
    this.request = this.api.getFeesByClass(this.yearId || undefined).subscribe({
      next: res => {
        this.show((res?.data ?? []) as ClassFees[]);
        this.state = 'ready';
      },
      error: () => (this.state = 'failed'),
    });
  }

  trackById(_: number, column: Column): string {
    return column.id;
  }

  /** Beside the column, on whichever side has room, so it never covers the column itself. */
  showTip(column: Column, event: Event): void {
    const area = this.area!.nativeElement.getBoundingClientRect();
    const target = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const right = target.right - area.left + TIP_GAP;
    const left = target.left - area.left - TIP_GAP - TIP_WIDTH;
    this.tip = { column, left: right + TIP_WIDTH <= area.width ? right : Math.max(0, left) };
  }

  private show(rows: ClassFees[]): void {
    const classes = sortClassesByName([...rows], r => r.className);
    const ticks = axisTicks(Math.max(0, ...classes.map(heightOf)), 3);
    const top = ticks[ticks.length - 1];
    this.ticks = ticks.map(t => ({ at: t / top, label: inrShort(t) }));
    this.columns = classes.map(c => this.toColumn(c, top));

    const sum = (pick: (c: ClassFees) => number) => classes.reduce((total, c) => total + pick(c), 0);
    const due = sum(c => c.totalDue);
    const paid = sum(c => c.totalPaid);
    this.total = { due, paid, pending: sum(c => c.totalPending), percent: percent(paid, due) };
  }

  private toColumn(c: ClassFees, top: number): Column {
    const partial = c.partialStudents ?? 0;
    const notPaid = c.pendingStudents - partial;
    const whole = heightOf(c);
    const hasFees = whole > 0;
    const share = percent(c.totalPaid, c.totalDue);
    return {
      id: c.classId,
      name: c.className,
      students: c.studentCount,
      hasFees,
      notPaid,
      partial,
      due: c.totalDue,
      paid: c.totalPaid,
      pending: c.totalPending,
      percent: share,
      height: whole / top,
      filled: hasFees ? Math.min(1, c.totalPaid / whole) : 0,
      link: this.linkFor(c, hasFees),
      summary: hasFees
        ? `${c.className}: ${share}% collected, ${inr(c.totalPaid)} collected, ${inr(c.totalPending)} pending, `
          + `${notPaid} not paid, ${partial} partly paid`
        : `${c.className}: no fees set`,
    };
  }

  private linkFor(c: ClassFees, hasFees: boolean): Column['link'] {
    if (!this.canOpenFees) return null;
    if (!hasFees) return { path: '/fees', query: {} };
    const query: Params = {};
    if (c.classId !== UNASSIGNED) query['class'] = c.classId;
    if (this.yearId) query['year'] = this.yearId;
    return { path: '/fees/payments', query };
  }
}

/** The whole fee. An overpaid class still needs room for everything it collected. */
function heightOf(c: ClassFees): number {
  return Math.max(c.totalDue, c.totalPaid);
}
