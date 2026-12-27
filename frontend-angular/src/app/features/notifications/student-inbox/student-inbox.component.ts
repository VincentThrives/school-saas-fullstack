import { Component, OnInit, TemplateRef, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { forkJoin } from 'rxjs';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { NotificationBusService } from '../../../core/services/notification-bus.service';
import { initialsOf, splitSignature } from '../../../core/utils/sender-signature';

/** The seven kinds of message the server can send (Notification.NotificationType). */
export type NtKind = 'ALERT' | 'HOMEWORK' | 'EXAM' | 'ATTENDANCE' | 'FEE' | 'ANNOUNCEMENT' | 'GENERAL';

export interface NtKindInfo { type: NtKind; label: string; icon: string; about: string; }

/** Fixed order everywhere on the page: urgent first, "other" last. */
export const NT_KINDS: NtKindInfo[] = [
  { type: 'ALERT', label: 'Alert', icon: 'warning', about: 'Urgent news from school' },
  { type: 'HOMEWORK', label: 'Homework', icon: 'menu_book', about: 'New homework and reminders' },
  { type: 'EXAM', label: 'Exam', icon: 'assignment', about: 'Exam dates and results' },
  { type: 'ATTENDANCE', label: 'Attendance', icon: 'event_available', about: 'Absent days and school entry' },
  { type: 'FEE', label: 'Fee', icon: 'payments', about: 'Fee due and payments' },
  { type: 'ANNOUNCEMENT', label: 'Announcement', icon: 'campaign', about: 'School news and holidays' },
  { type: 'GENERAL', label: 'General', icon: 'info', about: 'Other messages' },
];
const KIND_BY_TYPE = new Map(NT_KINDS.map((k) => [k.type, k]));

/** One message, worked out once per load. */
export interface NtItem {
  n: any;
  id: string;
  kind: NtKindInfo;
  title: string;
  text: string;
  /** One line for the list: the text, or a short summary (fee amounts). */
  preview: string;
  sender: string;
  initials: string;
  at: Date | null;
  /** "3 h ago", "Yesterday, 4:20 pm", "21 Dec". */
  ago: string;
  /** "Sat 26 Dec 2026, 7:58 pm". */
  full: string;
  /** "Fri 25 Dec" for repeated-message lists. */
  day: string;
  unread: boolean;
  /** Small word beside the title: Important, Holiday, Result, Absent… */
  tag: string | null;
  link: { path: string; label: string } | null;
  /** Fee messages: amounts read from the server's fixed sentence. */
  fee: { paid: string; total: string; pending: string; pct: number; rest: string } | null;
  /** Exam results: one row per subject, plus the lines around them. */
  marks: { name: string; value: string; note: string; total: boolean }[] | null;
  marksIntro: string;
  marksOutro: string;
  /** Same kind + same title = the same repeated message (absent alerts, scans). */
  groupKey: string;
}

/** A list row: one message, or several with the same title folded together. */
export interface NtRow { key: string; lead: NtItem; items: NtItem[]; unread: number; dates: string; }
export interface NtDay { key: string; label: string; rows: NtRow[]; }
/** A card in the "Next to read" pile. */
export interface NtPileCard { lead: NtItem; ids: NtItem[]; }

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONEY = String.raw`(?:Rs\.?|₹|INR)\s*[\d,]+(?:\.\d+)?`;
const FEE_RE = new RegExp(String.raw`Paid\s+(${MONEY})\s+of\s+(${MONEY})\.?\s*Pending\s+(${MONEY})\.?\s*`, 'i');

/**
 * Student inbox. Rendered by the Notifications page for the STUDENT role
 * only; staff and parents keep the tabbed page. Same API calls as before
 * (list, mark read, unread count) plus "mark all as read".
 */
@Component({
  selector: 'app-student-inbox',
  standalone: true,
  imports: [CommonModule, MatIconModule, MatButtonModule, MatTooltipModule, MatProgressSpinnerModule, MatSnackBarModule, MatDialogModule],
  templateUrl: './student-inbox.component.html',
  styleUrl: './student-inbox.component.scss',
})
export class StudentInboxComponent implements OnInit {
  readonly kinds = NT_KINDS;
  readonly pageSize = 50;

  inbox: any[] = [];
  isLoading = false;
  isLoadingMore = false;
  isMarkingAll = false;
  private page = 0;
  total = 0;
  hasMore = false;
  /** Server count: the same number the bell shows. */
  unreadTotal = 0;

  items: NtItem[] = [];
  days: NtDay[] = [];
  pile: NtPileCard[] = [];
  /** Unread messages loaded but not on the top card. */
  pileRest = 0;
  last: NtItem | null = null;
  /** Per kind: how many loaded, how many unread. */
  counts: Record<string, { all: number; unread: number }> = emptyCounts();
  filter: 'ALL' | 'UNREAD' | NtKind = 'ALL';
  /** Repeated-message rows the student has opened. */
  private expanded = new Set<string>();

  opened: NtItem | null = null;
  @ViewChild('sheet') private sheetTpl?: TemplateRef<unknown>;
  private sheetRef: MatDialogRef<unknown> | null = null;

  constructor(
    private api: ApiService,
    private auth: AuthService,
    private bus: NotificationBusService,
    private snackBar: MatSnackBar,
    private dialog: MatDialog,
    private router: Router,
  ) {}

  ngOnInit(): void {
    this.load();
  }

  // ── Loading ───────────────────────────────────────────────────────

  load(): void {
    this.isLoading = true;
    this.page = 0;
    this.api.getNotifications(0, this.pageSize).subscribe({
      next: (res) => {
        this.inbox = (res?.data as any)?.content || [];
        this.total = (res?.data as any)?.totalElements ?? this.inbox.length;
        this.hasMore = this.total > this.inbox.length;
        this.isLoading = false;
        this.build(true);
      },
      error: () => {
        this.inbox = [];
        this.total = 0;
        this.hasMore = false;
        this.isLoading = false;
        this.build(true);
      },
    });
    this.loadUnreadTotal();
  }

  /** Next page of older messages, added under the ones already shown. */
  loadOlder(): void {
    if (this.isLoadingMore || !this.hasMore) return;
    this.isLoadingMore = true;
    const next = this.page + 1;
    this.api.getNotifications(next, this.pageSize).subscribe({
      next: (res) => {
        const more: any[] = (res?.data as any)?.content || [];
        const seen = new Set(this.inbox.map((n) => n.notificationId));
        this.inbox = [...this.inbox, ...more.filter((n) => !seen.has(n.notificationId))];
        this.page = next;
        this.total = (res?.data as any)?.totalElements ?? this.total;
        this.hasMore = more.length > 0 && this.total > this.inbox.length;
        this.isLoadingMore = false;
        this.build();
      },
      error: () => { this.isLoadingMore = false; },
    });
  }

  private loadUnreadTotal(): void {
    this.api.getUnreadNotificationCount().subscribe({
      next: (res) => { this.unreadTotal = Number(res?.data) || 0; },
      error: () => { this.unreadTotal = this.items.filter((i) => i.unread).length; },
    });
  }

  // ── Filters and rows ──────────────────────────────────────────────

  setFilter(f: 'ALL' | 'UNREAD' | NtKind): void {
    this.filter = f;
    this.groupDays();
  }

  get filterKind(): NtKindInfo | null {
    return KIND_BY_TYPE.get(this.filter as NtKind) || null;
  }

  isOpen(row: NtRow): boolean {
    return this.expanded.has(row.key);
  }

  /** A single message opens; a repeated one folds open to show each date. */
  onRow(row: NtRow): void {
    if (row.items.length === 1) { this.openItem(row.lead); return; }
    if (this.expanded.has(row.key)) this.expanded.delete(row.key);
    else this.expanded.add(row.key);
  }

  /** "42 min ago", "yesterday, 4:20 pm", "on 21 Dec". */
  get lastWhen(): string {
    const a = this.last?.ago || '';
    return /ago$|^just now$|^yesterday/i.test(a) ? a.toLowerCase() : a ? 'on ' + a : '';
  }

  /** "Fri 25 Dec, Thu 24 Dec, Wed 23 Dec +6 more" for a repeated message. */
  datesOf(c: NtPileCard): string {
    const ds = [...new Set(c.ids.map((i) => i.day).filter(Boolean))];
    return ds.slice(0, 3).join(', ') + (ds.length > 3 ? ` +${ds.length - 3} more` : '');
  }

  trackRow(_: number, r: NtRow): string { return r.key; }
  trackItem(_: number, it: NtItem): string { return it.id; }
  trackDay(_: number, d: NtDay): string { return d.key; }

  // ── Reading ───────────────────────────────────────────────────────

  /** Popup. Opening a message marks it read, as before. */
  openItem(it: NtItem): void {
    this.opened = it;
    if (this.sheetTpl && !this.sheetRef) {
      this.sheetRef = this.dialog.open(this.sheetTpl, {
        panelClass: 'nv-sheet-panel',
        backdropClass: ['cdk-overlay-dark-backdrop', 'nv-sheet-backdrop'],
        width: '540px',
        maxWidth: 'calc(100vw - 24px)',
        maxHeight: 'calc(100vh - 48px)',
        ariaLabel: it.title,
        autoFocus: 'dialog',
      });
      this.sheetRef.afterClosed().subscribe(() => { this.sheetRef = null; this.opened = null; });
    }
    this.markRead([it]);
  }

  close(): void {
    this.sheetRef?.close();
  }

  /** Popup action: close it and go to the page the message is about. */
  goTo(it: NtItem): void {
    if (!it.link) return;
    this.close();
    this.router.navigateByUrl(it.link.path);
  }

  /** Pile button: marks the top card read (all of it when it is a repeated message). */
  markCardRead(card: NtPileCard): void {
    this.markRead(card.ids);
  }

  /**
   * Marks messages read. The page moves on at once; if the server says no,
   * they turn unread again.
   */
  private markRead(list: NtItem[]): void {
    const todo = list.filter((i) => i.unread && i.id);
    if (!todo.length) return;
    const myId = this.auth.currentUser?.userId || '';
    todo.forEach((i) => (i.unread = false));
    this.build();
    forkJoin(todo.map((i) => this.api.markNotificationRead(i.id))).subscribe({
      next: () => {
        todo.forEach((i) => (i.n.readBy = [...(i.n.readBy || []), myId]));
        this.unreadTotal = Math.max(0, this.unreadTotal - todo.length);
        this.bus.emitRefresh();
      },
      error: () => {
        todo.forEach((i) => (i.unread = true));
        this.build();
        this.snackBar.open('Could not mark it as read. Please try again.', 'Close', { duration: 3000 });
      },
    });
  }

  markAllRead(): void {
    if (this.isMarkingAll || !this.unreadTotal) return;
    this.isMarkingAll = true;
    const myId = this.auth.currentUser?.userId || '';
    this.api.markAllNotificationsRead().subscribe({
      next: () => {
        for (const n of this.inbox) {
          if (!(n.readBy || []).includes(myId)) n.readBy = [...(n.readBy || []), myId];
        }
        this.items.forEach((i) => (i.unread = false));
        this.unreadTotal = 0;
        this.isMarkingAll = false;
        this.build();
        this.bus.emitRefresh();
        this.snackBar.open('All messages marked as read', 'Close', { duration: 2500 });
      },
      error: () => {
        this.isMarkingAll = false;
        this.snackBar.open('Could not mark them as read. Please try again.', 'Close', { duration: 3000 });
      },
    });
  }

  // ── Building the page ─────────────────────────────────────────────

  /**
   * Works out every message, the pile and the day list. `fresh` re-reads
   * read/unread from the server data; otherwise flags already flipped on
   * this page are kept.
   */
  private build(fresh = false): void {
    const myId = this.auth.currentUser?.userId || '';
    const now = new Date();
    const known = new Map(this.items.map((i) => [i.id, i.unread]));
    this.items = this.inbox.map((n) => {
      const it = toItem(n, now, this.auth);
      it.unread = !!myId && !(n.readBy || []).includes(myId);
      if (!fresh && known.has(it.id)) it.unread = it.unread && known.get(it.id)!;
      return it;
    });

    this.counts = emptyCounts();
    for (const it of this.items) {
      this.counts[it.kind.type].all++;
      if (it.unread) this.counts[it.kind.type].unread++;
    }

    // Pile: unread alerts first, then the newest. Repeats share one card.
    const unread = this.items.filter((i) => i.unread);
    const ordered = [...unread.filter((i) => i.kind.type === 'ALERT'), ...unread.filter((i) => i.kind.type !== 'ALERT')];
    const cards = new Map<string, NtPileCard>();
    for (const it of ordered) {
      const c = cards.get(it.groupKey);
      if (c) c.ids.push(it); else cards.set(it.groupKey, { lead: it, ids: [it] });
    }
    this.pile = [...cards.values()].slice(0, 3);
    this.pileRest = unread.length - (this.pile[0]?.ids.length || 0);
    this.last = this.items[0] || null;
    this.groupDays();
  }

  /** Rows for the chosen filter, repeats folded, under Today / Yesterday / dates. */
  private groupDays(): void {
    const list = this.filter === 'ALL' ? this.items
      : this.filter === 'UNREAD' ? this.items.filter((i) => i.unread)
      : this.items.filter((i) => i.kind.type === this.filter);

    const rows: NtRow[] = [];
    const byKey = new Map<string, NtRow>();
    for (const it of list) {
      const r = byKey.get(it.groupKey);
      if (r) { r.items.push(it); continue; }
      const row: NtRow = { key: it.groupKey, lead: it, items: [it], unread: 0, dates: '' };
      byKey.set(it.groupKey, row);
      rows.push(row);
    }
    for (const r of rows) {
      r.unread = r.items.filter((i) => i.unread).length;
      const ds = [...new Set(r.items.map((i) => i.day).filter(Boolean))];
      r.dates = ds.slice(0, 3).join(', ') + (ds.length > 3 ? ` +${ds.length - 3} more` : '');
    }

    const today = new Date(); today.setHours(0, 0, 0, 0);
    const out: NtDay[] = [];
    for (const r of rows) {
      const d = r.lead.at ? new Date(r.lead.at) : null;
      if (d) d.setHours(0, 0, 0, 0);
      const key = d ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` : 'none';
      let g = out[out.length - 1];
      if (!g || g.key !== key) {
        const ago = d ? Math.round((today.getTime() - d.getTime()) / 86_400_000) : -1;
        const label = !d ? 'Undated' : ago === 0 ? 'Today' : ago === 1 ? 'Yesterday'
          : ago > 1 && ago < 7 ? DOW[d.getDay()]
          : `${d.getDate()} ${MON[d.getMonth()]}${d.getFullYear() !== today.getFullYear() ? ' ' + d.getFullYear() : ''}`;
        g = { key, label, rows: [] };
        out.push(g);
      }
      g.rows.push(r);
    }
    this.days = out;
  }
}

/** Zero for every kind, so the side panel and chips always have a number. */
function emptyCounts(): Record<string, { all: number; unread: number }> {
  return Object.fromEntries(NT_KINDS.map((k) => [k.type, { all: 0, unread: 0 }]));
}

// ── Reading one message ─────────────────────────────────────────────

function toItem(n: any, now: Date, auth: AuthService): NtItem {
  const kind = KIND_BY_TYPE.get(n.type) || KIND_BY_TYPE.get('GENERAL')!;
  const { text, sender } = splitSignature(n.body || '');
  const title = (n.title || kind.label).trim();
  const raw = n.sentAt || n.createdAt;
  const at = raw ? new Date(raw) : null;
  const ok = !!at && !isNaN(at.getTime());
  const fee = kind.type === 'FEE' ? readFee(text) : null;
  const marks = kind.type === 'EXAM' ? readMarks(text) : null;
  return {
    n, id: n.notificationId, kind, title, text, sender, initials: initialsOf(sender),
    preview: fee ? `Pending ${fee.pending} of ${fee.total}`
      : marks ? marksSummary(marks.rows)
      : text.replace(/^\s*[•*]\s*/gm, '').replace(/\s*\n+\s*/g, ' · '),
    at: ok ? at : null,
    ago: ok ? agoText(at!, now) : '',
    full: ok ? fullText(at!) : '',
    day: ok ? `${DOW[at!.getDay()].slice(0, 3)} ${at!.getDate()} ${MON[at!.getMonth()]}` : '',
    unread: false,
    tag: tagFor(kind.type, title, text),
    link: linkFor(kind.type, title, text, auth),
    fee,
    marks: marks?.rows || null,
    marksIntro: marks?.intro || '',
    marksOutro: marks?.outro || '',
    groupKey: kind.type + '|' + title.toLowerCase().replace(/\s+/g, ' '),
  };
}

/** The small word beside a title, from what the server writes. */
function tagFor(type: NtKind, title: string, text: string): string | null {
  const t = title.toLowerCase();
  switch (type) {
    case 'ALERT': return 'Important';
    case 'ANNOUNCEMENT': return /holiday|school will be closed/i.test(title + ' ' + text) ? 'Holiday' : null;
    case 'EXAM': return /result/.test(t) ? 'Result' : /tomorrow|reminder/.test(t) ? 'Reminder' : null;
    case 'ATTENDANCE':
      return /below\s+\d+\s*%/.test(t) ? 'Low attendance'
        : /absent|did not come/.test(t) ? 'Absent'
        : /entered school/.test(t) ? 'Arrived'
        : /left school/.test(t) ? 'Left' : null;
    case 'FEE': return /due|pending/i.test(title + ' ' + text) ? 'Due' : null;
    case 'HOMEWORK': return /not done/.test(t) ? 'Not done' : null;
    default: return null;
  }
}

/** The popup's button to the page the message is about, if the student can open it. */
function linkFor(type: NtKind, title: string, text: string, auth: AuthService): { path: string; label: string } | null {
  const on = (f: string) => auth.isFeatureEnabled(f);
  switch (type) {
    case 'HOMEWORK': return { path: '/homework', label: 'Open homework' };
    case 'EXAM':
      if (/your results for/i.test(text) || /—\s*results$/i.test(title)) return { path: '/my-other-assessments', label: 'See test results' };
      return on('exams') ? { path: '/my-marks', label: 'See my marks' } : null;
    case 'ATTENDANCE': return on('attendance') ? { path: '/my-attendance', label: 'See my attendance' } : null;
    case 'ANNOUNCEMENT':
      return on('events') && /holiday|school will be closed/i.test(title + ' ' + text) ? { path: '/events', label: 'See holidays' } : null;
    default: return null;
  }
}

/** "Fee summary for 2026-27: Paid Rs. 12,500 of Rs. 25,000. Pending Rs. 12,500. Please pay…" */
function readFee(text: string): NtItem['fee'] {
  const m = FEE_RE.exec(text);
  if (!m) return null;
  const num = (s: string) => Number(s.replace(/[^\d.]/g, '')) || 0;
  const paid = num(m[1]), total = num(m[2]);
  const rest = (text.slice(0, m.index).replace(/[:\s]+$/, '') + (text.slice(0, m.index).trim() ? '. ' : '') + text.slice(m.index + m[0].length)).trim();
  return { paid: m[1], total: m[2], pending: m[3], pct: total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0, rest };
}

/** Result messages list one subject per line ("• Maths: 45/50 (A)") and a "Total:" line. */
function readMarks(text: string): { rows: NonNullable<NtItem['marks']>; intro: string; outro: string } | null {
  const lines = text.split(/\r?\n/);
  const rows: NonNullable<NtItem['marks']> = [];
  let first = -1, lastRow = -1;
  lines.forEach((line, i) => {
    const bullet = /^\s*[•\-*]\s*([^:]{1,40}):\s*(.+)$/.exec(line);
    const total = /^\s*Total:\s*(.+)$/i.exec(line);
    const body = bullet ? bullet[2] : total ? total[1] : null;
    if (!body || !/\d/.test(body) && !/—/.test(body)) return;
    const name = bullet ? bullet[1].trim() : 'Total';
    // "Theory 40/70, Practical 25/30, Total 65/100" → value "65/100", note "Theory 40/70, Practical 25/30"
    const comp = /^(.*?),\s*Total\s+(\S+)\s*(.*)$/.exec(body);
    const plain = /^(\S+)\s*(.*)$/.exec(body.trim());
    const value = comp ? comp[2] : plain ? plain[1] : body;
    const note = (comp ? comp[1] + (comp[3] ? ' ' + comp[3] : '') : plain ? plain[2] : '').replace(/^[(\s]+|[)\s]+$/g, '').trim();
    rows.push({ name, value, note, total: !bullet });
    if (first < 0) first = i;
    lastRow = i;
  });
  if (rows.length < 1 || !rows.some((r) => !r.total)) return null;
  return { rows, intro: lines.slice(0, first).join('\n').trim(), outro: lines.slice(lastRow + 1).join('\n').trim() };
}

/** "4 subjects · Total 208/250 (83.2%)" for the list and the pile. */
function marksSummary(rows: NonNullable<NtItem['marks']>): string {
  const subjects = rows.filter((r) => !r.total).length;
  const total = rows.find((r) => r.total);
  const head = subjects === 1 ? '1 subject' : `${subjects} subjects`;
  return total ? `${head} · Total ${total.value}${total.note ? ' (' + total.note + ')' : ''}` : head;
}

/** "Just now", "12 min ago", "3 h ago", "Yesterday, 4:20 pm", "Mon, 4:20 pm", "21 Dec". */
function agoText(at: Date, now: Date): string {
  const mins = Math.floor((now.getTime() - at.getTime()) / 60_000);
  const time = at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  const day0 = new Date(now); day0.setHours(0, 0, 0, 0);
  const d = new Date(at); d.setHours(0, 0, 0, 0);
  const days = Math.round((day0.getTime() - d.getTime()) / 86_400_000);
  if (mins < 1) return 'Just now';
  if (days === 0 && mins < 60) return `${mins} min ago`;
  if (days === 0) return `${Math.floor(mins / 60)} h ago`;
  if (days === 1) return `Yesterday, ${time}`;
  if (days > 1 && days < 7) return `${DOW[at.getDay()].slice(0, 3)}, ${time}`;
  return `${at.getDate()} ${MON[at.getMonth()]}${at.getFullYear() !== now.getFullYear() ? ' ' + at.getFullYear() : ''}`;
}

/** "Sat 26 Dec 2026, 7:58 pm". */
function fullText(at: Date): string {
  const time = at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  return `${DOW[at.getDay()].slice(0, 3)} ${at.getDate()} ${MON[at.getMonth()]} ${at.getFullYear()}, ${time}`;
}
