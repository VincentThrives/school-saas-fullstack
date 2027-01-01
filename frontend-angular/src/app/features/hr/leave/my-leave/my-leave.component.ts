import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ApiService } from '../../../../core/services/api.service';
import { LeaveApplication, LeaveBalance } from '../../../../core/models';
import { ApplyLeaveDialogComponent } from './apply-leave-dialog/apply-leave-dialog.component';
import { ConfirmCancelDialogComponent } from './confirm-cancel-dialog/confirm-cancel-dialog.component';

type LeaveStatus = LeaveApplication['status'];
type LeaveFilter = 'ALL' | LeaveStatus;

/** One leave type in the balance wallet: the balance row plus what the ring needs. */
interface WalletItem {
  b: LeaveBalance;
  color: string;
  /** Text colour that reads on `color`. */
  ink: string;
  /** False for types with no yearly limit (nothing allocated). */
  capped: boolean;
  total: number;
  left: number;
  /** Days on requests still waiting for HR (not taken off the balance yet). */
  pending: number;
  /** Ring arcs, as percentages of the ring. */
  freePct: number;
  pendPct: number;
  aria: string;
}

interface MonthSeg { code: string; color: string; days: number; pending: boolean; pct: number; }
interface MonthBar { key: string; label: string; full: string; total: number; segs: MonthSeg[]; tip: string; }
interface LeaveGroup { key: string; title: string; icon: string; rows: LeaveApplication[]; }

/**
 * Employee's Leave hub: a balance wallet across the top (one ring per leave
 * type), the employee's own leaves grouped by what needs attention, and a
 * month-by-month chart of leave taken this academic year. Apply and Cancel
 * open popups; the server calls are the same as before.
 */
@Component({
  selector: 'app-my-leave',
  standalone: true,
  imports: [
    CommonModule,
    MatIconModule, MatProgressSpinnerModule, MatSnackBarModule, MatDialogModule, MatTooltipModule,
  ],
  templateUrl: './my-leave.component.html',
  styleUrl: './my-leave.component.scss',
})
export class MyLeaveComponent implements OnInit {

  balances: LeaveBalance[] = [];
  leaves: LeaveApplication[] = [];
  isLoading = false;
  cancellingId: string | null = null;

  /** Label of the school's current academic year (e.g. "2026-27") —
   *  shown in the page header and the balance card. Empty until the
   *  academic-year fetch resolves. */
  currentYearLabel = '';
  /** Current academic year's dates (yyyy-MM-dd), for the month chart. */
  private yearStart = '';
  private yearEnd = '';

  // ── Display state, rebuilt whenever data or filters change ──
  wallet: WalletItem[] = [];
  totals = { left: 0, total: 0, used: 0, pending: 0 };
  months: MonthBar[] = [];
  monthMax = 2;
  monthTypes: { code: string; color: string }[] = [];
  monthHasPending = false;
  counts: Record<LeaveFilter, number> = { ALL: 0, PENDING: 0, APPROVED: 0, REJECTED: 0, CANCELLED: 0 };
  groups: LeaveGroup[] = [];

  filter: LeaveFilter = 'ALL';
  /** yyyy-MM of the month picked on the chart, or '' for every month. */
  monthKey = '';

  readonly filters: { key: LeaveFilter; label: string }[] = [
    { key: 'ALL', label: 'All' },
    { key: 'PENDING', label: 'Pending' },
    { key: 'APPROVED', label: 'Approved' },
    { key: 'REJECTED', label: 'Rejected' },
    { key: 'CANCELLED', label: 'Cancelled' },
  ];

  /** Used when HR left a leave type without a colour. */
  private static readonly FALLBACK = [
    'var(--nv-chart-1)', 'var(--nv-chart-2)', 'var(--nv-chart-4)', 'var(--nv-chart-5)',
    'var(--nv-chart-3)', 'var(--nv-chart-6)', 'var(--nv-chart-7)', 'var(--nv-chart-8)',
  ];

  constructor(
    private api: ApiService,
    private snack: MatSnackBar,
    private dialog: MatDialog,
  ) {}

  ngOnInit(): void {
    // Resolve the tenant's current academic year for the header label and
    // the chart's months. Failing this is silent (label stays empty) so the
    // balances still render.
    this.api.getAcademicYears().subscribe({
      next: (res) => {
        const list = res.data || [];
        const current = list.find(y => y.current) || list[0];
        this.currentYearLabel = current?.label || '';
        this.yearStart = current?.startDate || '';
        this.yearEnd = current?.endDate || '';
        this.rebuild();
      },
      error: () => { /* silent — label just stays empty */ },
    });
    this.load();
  }

  load(): void {
    this.isLoading = true;
    // Server resolves current academic year when we pass no id.
    this.api.hrMyLeaveBalance().subscribe({
      next: (res) => { this.balances = res.data || []; this.rebuild(); },
      error: () => { /* silent — balance widget can be empty on first-ever load */ },
    });
    this.api.hrMyLeaves().subscribe({
      next: (res) => {
        this.leaves = res.data || [];
        this.isLoading = false;
        this.rebuild();
      },
      error: () => {
        this.isLoading = false;
        this.snack.open('Failed to load your leaves.', 'Close', { duration: 4000 });
      },
    });
  }

  openApply(): void {
    const ref = this.dialog.open(ApplyLeaveDialogComponent, {
      width: '600px',
      panelClass: ['nv-dialog-panel', 'al-panel'],
      autoFocus: 'dialog',
    });
    ref.afterClosed().subscribe((submitted) => { if (submitted) this.load(); });
  }

  /** Employees can cancel their own PENDING leaves and their APPROVED
   *  leaves whose start date hasn't arrived yet. Server enforces + we
   *  hide the button in the UI so users don't get a rejection toast
   *  they can't act on. */
  canCancel(row: LeaveApplication): boolean {
    if (row.status === 'PENDING') return true;
    if (row.status !== 'APPROVED') return false;
    return row.startDate >= this.todayIso;
  }

  cancel(row: LeaveApplication): void {
    if (this.cancellingId) return;
    const ref = this.dialog.open(ConfirmCancelDialogComponent, {
      width: '440px',
      panelClass: ['nv-dialog-panel', 'cc-panel'],
      autoFocus: 'dialog',
      data: { leave: row },
    });
    ref.afterClosed().subscribe((confirmed) => {
      if (!confirmed) return;
      this.cancellingId = row.id;
      this.api.hrCancelLeave(row.id).subscribe({
        next: () => {
          this.cancellingId = null;
          this.snack.open('Leave cancelled.', 'Close', { duration: 3000 });
          this.load();
        },
        error: (err) => {
          this.cancellingId = null;
          this.snack.open(err?.error?.message || 'Failed to cancel leave.', 'Close', { duration: 4500 });
        },
      });
    });
  }

  setFilter(f: LeaveFilter): void {
    this.filter = this.filter === f && f !== 'ALL' ? 'ALL' : f;
    this.buildGroups();
  }

  /** Tap a month on the chart to list only that month's leaves; tap again to clear. */
  pickMonth(m: MonthBar): void {
    this.monthKey = this.monthKey === m.key ? '' : m.key;
    this.buildGroups();
  }

  clearMonth(): void { this.monthKey = ''; this.buildGroups(); }

  get monthKeyLabel(): string {
    return this.months.find(m => m.key === this.monthKey)?.full || '';
  }

  get shownCount(): number {
    return this.groups.reduce((n, g) => n + g.rows.length, 0);
  }

  // ── UI helpers ─────────────────────────────────────────────

  get todayIso(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  formatDate(iso?: string): string {
    if (!iso) return '';
    const d = new Date(iso + 'T00:00:00');
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  formatRange(row: LeaveApplication): string {
    if (row.startDate === row.endDate) {
      const suffix = row.startHalf ? ' (half-day)' : '';
      return this.formatDate(row.startDate) + suffix;
    }
    return `${this.formatDate(row.startDate)} → ${this.formatDate(row.endDate)}`;
  }

  statusClass(s: LeaveApplication['status']): string {
    switch (s) {
      case 'PENDING':   return 'chip-pending';
      case 'APPROVED':  return 'chip-approved';
      case 'REJECTED':  return 'chip-rejected';
      case 'CANCELLED': return 'chip-cancelled';
      default: return '';
    }
  }

  statusLabel(s: LeaveStatus): string {
    switch (s) {
      case 'PENDING':   return 'Waiting for HR';
      case 'APPROVED':  return 'Approved';
      case 'REJECTED':  return 'Rejected';
      case 'CANCELLED': return 'Cancelled';
      default: return s;
    }
  }

  statusIcon(s: LeaveStatus): string {
    switch (s) {
      case 'PENDING':   return 'schedule';
      case 'APPROVED':  return 'check_circle';
      case 'REJECTED':  return 'cancel';
      default:          return 'block';
    }
  }

  /** Used %, capped at 100 for the progress bar. Zero total gives 0
   *  so uncapped LOP-style rows render a flat empty bar rather than
   *  divide-by-zero NaN. */
  usedPct(b: LeaveBalance): number {
    const total = b.allocated + b.carryForwardIn;
    if (total <= 0) return 0;
    return Math.min(100, Math.round((b.used / total) * 100));
  }

  /** Compulsory days still owed for the year. 0 or negative means
   *  the quota is already met. */
  mandatoryRemaining(b: LeaveBalance): number {
    if (!b.mandatoryPerYear) return 0;
    return Math.max(0, b.mandatoryPerYear - b.mandatoryUsed);
  }

  accrualTip(b: LeaveBalance): string {
    if (b.accrualType === 'MONTHLY') {
      return 'Monthly · ' + b.accruedUnits + '/' + b.accrualTotalUnits + ' months credited ('
        + ((b.annualQuota || 0) / (b.accrualTotalUnits || 12)).toFixed(2) + ' days/month)';
    }
    return 'Quarterly · ' + b.accruedUnits + '/' + b.accrualTotalUnits + ' months credited';
  }

  showAccrual(b: LeaveBalance): boolean {
    return (b.accrualType === 'MONTHLY' || b.accrualType === 'QUARTERLY')
      && (b.accruedUnits ?? 0) < (b.accrualTotalUnits ?? 12);
  }

  /** Pending first, then most-recently-submitted downstream. */
  get sortedLeaves(): LeaveApplication[] {
    return [...this.leaves].sort((a, b) => {
      if (a.status === 'PENDING' && b.status !== 'PENDING') return -1;
      if (b.status === 'PENDING' && a.status !== 'PENDING') return 1;
      return (b.requestedAt || '').localeCompare(a.requestedAt || '');
    });
  }

  /** 11.25 stays 11.25, 2.50 shows as 2.5, 3 as 3. */
  num(n: number): number { return Math.round((n || 0) * 100) / 100; }

  daysWord(n: number): string { return n === 1 ? 'day' : 'days'; }

  typeColor(code: string): string {
    return this.wallet.find(w => w.b.leaveTypeCode === code)?.color || 'var(--nv-chart-rest)';
  }

  typeInk(code: string): string {
    return this.wallet.find(w => w.b.leaveTypeCode === code)?.ink || '#FFFFFF';
  }

  /** What the ticket stub shows: big number(s), month, weekday. */
  stub(row: LeaveApplication): { big: string; mon: string; sub: string } {
    const s = this.local(row.startDate), e = this.local(row.endDate);
    const mon = (d: Date) => d.toLocaleDateString('en-IN', { month: 'short' });
    const wk = (d: Date) => d.toLocaleDateString('en-IN', { weekday: 'short' });
    if (row.startDate === row.endDate) return { big: String(s.getDate()), mon: mon(s), sub: wk(s) };
    if (s.getMonth() === e.getMonth() && s.getFullYear() === e.getFullYear()) {
      return { big: `${s.getDate()}–${e.getDate()}`, mon: mon(s), sub: `${wk(s)}–${wk(e)}` };
    }
    return { big: `${s.getDate()}–${e.getDate()}`, mon: `${mon(s)}–${mon(e)}`, sub: '' };
  }

  /** "Half day · morning off", "1 day", "2.5 days". */
  lengthLabel(row: LeaveApplication): string {
    if (row.startDate === row.endDate && row.startHalf) {
      if (row.halfDayPart === 'FIRST') return 'Half day · morning off';
      if (row.halfDayPart === 'SECOND') return 'Half day · afternoon off';
      return 'Half day';
    }
    return `${this.num(row.days)} ${this.daysWord(row.days)}`;
  }

  /** "Thu, 10 Sept 2026" or "Fri, 8 Jan → Sat, 9 Jan 2027", with half-day notes. */
  longRange(row: LeaveApplication): string {
    const f = (iso: string, year: boolean) => this.local(iso).toLocaleDateString('en-IN',
      { weekday: 'short', day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });
    if (row.startDate === row.endDate) return f(row.startDate, true);
    const sameYear = row.startDate.slice(0, 4) === row.endDate.slice(0, 4);
    const a = f(row.startDate, !sameYear) + (row.startHalf ? ' (half)' : '');
    const b = f(row.endDate, true) + (row.endHalf ? ' (half)' : '');
    return `${a} → ${b}`;
  }

  shortDate(iso?: string): string {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  }

  trackWallet = (_: number, w: WalletItem) => w.b.leaveTypeCode;
  trackMonth = (_: number, m: MonthBar) => m.key;
  trackSeg = (i: number, s: MonthSeg) => s.code + (s.pending ? '-p' : '') + i;
  trackGroup = (_: number, g: LeaveGroup) => g.key;
  trackRow = (_: number, r: LeaveApplication) => r.id;

  // ── Builders ──────────────────────────────────────────────

  private rebuild(): void {
    this.buildWallet();
    this.buildMonths();
    this.buildGroups();
  }

  private inYear(row: LeaveApplication): boolean {
    if (!this.yearStart || !this.yearEnd) return true;
    return row.endDate >= this.yearStart && row.startDate <= this.yearEnd;
  }

  private buildWallet(): void {
    const pendingBy = new Map<string, number>();
    for (const l of this.leaves) {
      if (l.status !== 'PENDING' || !this.inYear(l)) continue;
      pendingBy.set(l.leaveTypeCode, (pendingBy.get(l.leaveTypeCode) || 0) + (l.days || 0));
    }
    const totals = { left: 0, total: 0, used: 0, pending: 0 };
    this.wallet = this.balances.map((b, i) => {
      const color = b.color || MyLeaveComponent.FALLBACK[i % MyLeaveComponent.FALLBACK.length];
      const total = this.num(b.allocated + b.carryForwardIn);
      const capped = total > 0;
      const left = this.num(b.remaining);
      const pending = this.num(pendingBy.get(b.leaveTypeCode) || 0);
      const held = Math.min(pending, Math.max(0, left));
      const freePct = capped ? this.clampPct((Math.max(0, left) - held) / total * 100) : 0;
      const pendPct = capped ? this.clampPct(held / total * 100) : 0;
      totals.used += b.used || 0;
      totals.pending += pending;
      if (capped) { totals.left += Math.max(0, left); totals.total += total; }
      const aria = `${b.leaveTypeCode} ${b.leaveTypeName}: `
        + (capped ? `${left} of ${total} days left` : 'no fixed limit')
        + `, ${this.num(b.used)} used` + (pending ? `, ${pending} waiting for HR` : '')
        + (b.typeActive ? '' : ', no longer in use');
      return { b, color, ink: this.readableOn(color), capped, total, left, pending, freePct, pendPct, aria };
    });
    this.totals = {
      left: this.num(totals.left), total: this.num(totals.total),
      used: this.num(totals.used), pending: this.num(totals.pending),
    };
  }

  /** Days of approved and pending leave per month of the academic year. */
  private buildMonths(): void {
    const keys = this.yearMonths();
    const by = new Map<string, Map<string, { ok: number; wait: number }>>();
    const seen = new Set<string>();
    let anyPending = false;
    for (const l of this.leaves) {
      if (l.status !== 'APPROVED' && l.status !== 'PENDING') continue;
      const days = this.spanDays(l.startDate, l.endDate);
      if (!days.length) continue;
      const share = (l.days || 0) / days.length;
      for (const d of days) {
        const k = d.slice(0, 7);
        if (!keys.includes(k)) continue;
        const m = by.get(k) || new Map();
        const cur = m.get(l.leaveTypeCode) || { ok: 0, wait: 0 };
        if (l.status === 'PENDING') { cur.wait += share; anyPending = true; } else cur.ok += share;
        m.set(l.leaveTypeCode, cur);
        by.set(k, m);
        seen.add(l.leaveTypeCode);
      }
    }
    // Stack order follows the wallet, then any type not in the wallet.
    const order = [...this.wallet.map(w => w.b.leaveTypeCode), ...[...seen].filter(c => !this.wallet.some(w => w.b.leaveTypeCode === c))];
    let max = 0;
    const raw = keys.map(k => {
      const m = by.get(k) || new Map();
      const segs: MonthSeg[] = [];
      for (const code of order) {
        const v = m.get(code);
        if (v && v.ok > 0.001) segs.push({ code, color: this.typeColor(code), days: this.num(v.ok), pending: false, pct: 0 });
      }
      for (const code of order) {
        const v = m.get(code);
        if (v && v.wait > 0.001) segs.push({ code, color: this.typeColor(code), days: this.num(v.wait), pending: true, pct: 0 });
      }
      const total = this.num(segs.reduce((n, s) => n + s.days, 0));
      max = Math.max(max, total);
      return { k, segs, total };
    });
    this.monthMax = Math.max(2, Math.ceil(max / 2) * 2);
    this.months = raw.map(({ k, segs, total }) => {
      const d = new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, 1);
      const label = d.toLocaleDateString('en-IN', { month: 'short' }).slice(0, 3);
      const full = d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
      segs.forEach(s => s.pct = s.days / this.monthMax * 100);
      const parts = segs.map(s => `${s.code} ${s.days} ${this.daysWord(s.days)}${s.pending ? ' (waiting)' : ''}`);
      const tip = `${full}: ` + (parts.length ? parts.join(', ') : 'no leave');
      return { key: k, label, full, total, segs, tip };
    });
    this.monthTypes = order.filter(c => seen.has(c)).map(code => ({ code, color: this.typeColor(code) }));
    this.monthHasPending = anyPending;
  }

  private buildGroups(): void {
    const c: Record<LeaveFilter, number> = { ALL: 0, PENDING: 0, APPROVED: 0, REJECTED: 0, CANCELLED: 0 };
    const inMonth = (l: LeaveApplication) => !this.monthKey
      || (l.startDate.slice(0, 7) <= this.monthKey && l.endDate.slice(0, 7) >= this.monthKey);
    const base = this.leaves.filter(inMonth);
    for (const l of base) { c.ALL++; c[l.status] = (c[l.status] || 0) + 1; }
    this.counts = c;
    if (this.filter !== 'ALL' && !c[this.filter]) this.filter = 'ALL';
    const list = base.filter(l => this.filter === 'ALL' || l.status === this.filter);
    const today = this.todayIso;
    const waiting = list.filter(l => l.status === 'PENDING').sort((a, b) => a.startDate.localeCompare(b.startDate));
    const coming = list.filter(l => l.status === 'APPROVED' && l.endDate >= today).sort((a, b) => a.startDate.localeCompare(b.startDate));
    const past = list.filter(l => !waiting.includes(l) && !coming.includes(l))
      .sort((a, b) => b.startDate.localeCompare(a.startDate) || (b.requestedAt || '').localeCompare(a.requestedAt || ''));
    this.groups = [
      { key: 'wait', title: 'Waiting for HR', icon: 'schedule', rows: waiting },
      { key: 'next', title: 'Coming up', icon: 'event_upcoming', rows: coming },
      { key: 'past', title: 'Past and closed', icon: 'history', rows: past },
    ].filter(g => g.rows.length);
  }

  /** yyyy-MM keys for each month of the current academic year. Without
   *  year dates: the 12 months around today (9 back, 2 ahead). */
  private yearMonths(): string[] {
    let s: Date, e: Date;
    if (this.yearStart && this.yearEnd) {
      s = this.local(this.yearStart); e = this.local(this.yearEnd);
    } else {
      const t = new Date();
      s = new Date(t.getFullYear(), t.getMonth() - 9, 1);
      e = new Date(t.getFullYear(), t.getMonth() + 2, 1);
    }
    const out: string[] = [];
    const d = new Date(s.getFullYear(), s.getMonth(), 1);
    while (d <= e && out.length < 24) {
      out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
      d.setMonth(d.getMonth() + 1);
    }
    return out;
  }

  private spanDays(startIso: string, endIso: string): string[] {
    if (!startIso || !endIso || endIso < startIso) return [];
    const out: string[] = [];
    const d = this.local(startIso), end = this.local(endIso);
    while (d <= end && out.length < 400) {
      out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
      d.setDate(d.getDate() + 1);
    }
    return out;
  }

  private local(iso: string): Date {
    const [y, m, d] = (iso || '').slice(0, 10).split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  }

  private clampPct(n: number): number { return Math.max(0, Math.min(100, n)); }

  /** White or near-black, whichever reads better on a hex colour. */
  private readableOn(color: string): string {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((color || '').trim());
    if (!m) return '#FFFFFF';
    let h = m[1];
    if (h.length === 3) h = h.split('').map(x => x + x).join('');
    const lin = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const L = 0.2126 * lin(parseInt(h.slice(0, 2), 16)) + 0.7152 * lin(parseInt(h.slice(2, 4), 16)) + 0.0722 * lin(parseInt(h.slice(4, 6), 16));
    return (1.05 / (L + 0.05)) >= ((L + 0.05) / 0.05) ? '#FFFFFF' : '#1A1A1A';
  }
}
