import { Component, OnInit, TemplateRef, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatNativeDateModule } from '@angular/material/core';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { NotificationBusService } from '../../../core/services/notification-bus.service';
import { UserRole } from '../../../core/models';
import { initialsOf, splitSignature } from '../../../core/utils/sender-signature';
import { HomeworkDeskComponent } from '../homework-desk/homework-desk.component';

type HwStatus = 'DONE' | 'HALF' | 'NOT_DONE' | 'PENDING';

/** One homework as the student page shows it, worked out once per load. */
export interface HwItem {
  h: any;
  id: string;
  title: string;
  /** Body without the "- Teacher name" line the server adds at the end. */
  text: string;
  teacher: string;
  initials: string;
  at: Date | null;
  time: string;
  status: HwStatus;
  statusLabel: string;
  remark: string | null;
  /** "26 Dec": the day the teacher marked it. Empty while pending. */
  checked: string;
  unread: boolean;
}

export interface HwDay { key: string; label: string; sub: string; items: HwItem[]; }

/** The diary card at the top: one plain sentence about where things stand. */
export interface HwDiary {
  mood: 'red' | 'brand' | 'amber' | 'green' | 'none';
  icon: string;
  /** Shown in a badge before the title; 0 for none. */
  count: number;
  title: string;
  sub: string;
  /** Teachers who gave homework in these days, most homework first. */
  teachers: { name: string; initials: string }[];
  teacherText: string;
}

const STATUS_LABEL: Record<HwStatus, string> = { DONE: 'Done', HALF: 'Half done', NOT_DONE: 'Not done', PENDING: 'Pending' };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];


@Component({
  selector: 'app-homework-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatIconModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatDatepickerModule,
    MatNativeDateModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
    MatDialogModule,
    PageHeaderComponent,
    HomeworkDeskComponent,
  ],
  templateUrl: './homework-page.component.html',
  styleUrl: './homework-page.component.scss',
})
export class HomeworkPageComponent implements OnInit {
  /** Student/parent date range — inclusive both ends. Defaults to the
   *  last 4 days (today−3 through today) so a student doesn't miss
   *  work assigned earlier in the week. Kept independent from
   *  {@link selectedDate} so the two modes can evolve separately. */
  fromDate: Date = (() => { const d = new Date(); d.setDate(d.getDate() - 3); return d; })();
  toDate: Date = new Date();

  /** Homework rows for {@link selectedDate}. Empty until the fetch
   *  completes; the loading spinner is driven by isLoading. */
  homework: any[] = [];
  isLoading = false;

  /** Detail popup — same shape as the Notifications inbox popup. */
  opened: any = null;

  /** Teachers and the admin side (admin, principal, coordinator) get the
   *  homework desk (HomeworkDeskComponent), which loads its own data.
   *  Students get the diary below; parents keep the cards. */
  isTeacherMode = false;

  /** Per-homeworkId status. "DONE" | "HALF" | "PENDING" | null. Null
   *  means the teacher has never touched this student's entry, which
   *  reads as "Pending" in the UI. Non-null PENDING reads as
   *  "Not done" — an explicit teacher call rather than the default. */
  myStatus: Record<string, 'DONE' | 'HALF' | 'PENDING' | null> = {};

  // ── Student view ──────────────────────────────────────────────────
  // Students get a notebook-style page; teachers, admins and parents keep
  // the cards below.
  isStudentView = false;
  /** Teacher's remark and when it was marked, per homework (student view). */
  private myEntries: Record<string, { remark: string | null; markedAt: string | null }> = {};
  /** More homework than one page holds. */
  hasMore = false;
  hwItems: HwItem[] = [];
  hwDays: HwDay[] = [];
  hwFilter: 'ALL' | HwStatus = 'ALL';
  hwCounts: Record<'ALL' | HwStatus, number> = { ALL: 0, DONE: 0, HALF: 0, NOT_DONE: 0, PENDING: 0 };
  /** Widths of the status bar segments, in %. */
  hwBar: { status: HwStatus; pct: number }[] = [];
  openedItem: HwItem | null = null;
  @ViewChild('hwSheet') private sheetTpl?: TemplateRef<unknown>;
  private sheetRef: MatDialogRef<unknown> | null = null;
  diary: HwDiary = { mood: 'none', icon: 'menu_book', count: 0, title: '', sub: '', teachers: [], teacherText: '' };
  /** Oldest first, for the tick-box row on the diary card. */
  hwTrack: HwItem[] = [];
  readonly trackMax = 40;
  readonly hwFilters: { key: 'ALL' | HwStatus; label: string }[] = [
    { key: 'ALL', label: 'All' }, { key: 'PENDING', label: 'Pending' }, { key: 'NOT_DONE', label: 'Not done' },
    { key: 'HALF', label: 'Half done' }, { key: 'DONE', label: 'Done' },
  ];

  constructor(private api: ApiService, private auth: AuthService,
              private notificationBus: NotificationBusService, private dialog: MatDialog) {}

  ngOnInit(): void {
    const role = this.auth.currentRole;
    this.isTeacherMode = role === UserRole.TEACHER
      || role === UserRole.SCHOOL_ADMIN
      || role === UserRole.PRINCIPAL
      || role === UserRole.SCHOOL_COORDINATOR;
    this.isStudentView = role === UserRole.STUDENT;
    if (!this.isTeacherMode) this.load();
  }

  /** Called when a date in the range changes. */
  onDateChange(): void {
    this.load();
  }

  load(): void {
    this.isLoading = true;
    this.myStatus = {};
    this.myEntries = {};
    // Students/parents send a date range → the last few days of
    // assignments in one shot, so they don't miss earlier work.
    // Students can pick "This month", so they get a bigger page.
    const req$ = this.api.getHomeworkNotificationsRange(
        this.formatDate(this.fromDate),
        this.formatDate(this.toDate),
        0, this.isStudentView ? 100 : 50, false);
    req$.subscribe({
      next: (res) => {
        this.homework = (res?.data as any)?.content || [];
        const total = (res?.data as any)?.totalElements;
        this.hasMore = typeof total === 'number' && total > this.homework.length;
        this.isLoading = false;
        this.buildStudentView();
        // After the list arrives, fetch the batched done/pending map
        // so each row can show its status chip.
        if (this.homework.length > 0) this.loadMyStatus();
      },
      error: () => {
        this.homework = [];
        this.hasMore = false;
        this.isLoading = false;
        this.buildStudentView();
      },
    });
  }

  private loadMyStatus(): void {
    const ids = this.homework.map((h) => h.notificationId).filter((x) => !!x);
    if (ids.length === 0) return;
    if (this.isStudentView) {
      // Status plus the teacher's remark in one call; the plain status
      // call is the fallback if the server does not have it yet.
      this.api.getMyHomeworkEntries(ids).subscribe({
        next: (res) => {
          const data = (res?.data as any) || {};
          this.myStatus = {};
          this.myEntries = {};
          for (const id of Object.keys(data)) {
            this.myStatus[id] = data[id]?.status ?? null;
            this.myEntries[id] = { remark: data[id]?.remark ?? null, markedAt: data[id]?.markedAt ?? null };
          }
          this.buildStudentView();
        },
        error: () => this.loadPlainStatus(ids),
      });
      return;
    }
    this.loadPlainStatus(ids);
  }

  private loadPlainStatus(ids: string[]): void {
    this.api.getMyHomeworkStatusBatchFull(ids).subscribe({
      next: (res) => { this.myStatus = (res?.data as any) || {}; this.buildStudentView(); },
      error: () => { this.myStatus = {}; },
    });
  }

  // ── Student view helpers ──────────────────────────────────────────

  /** Quick ranges. Each ends today. */
  setQuickRange(kind: 'days4' | 'week' | 'month'): void {
    const today = new Date();
    const from = new Date(today);
    if (kind === 'days4') from.setDate(today.getDate() - 3);
    else if (kind === 'week') from.setDate(today.getDate() - ((today.getDay() + 6) % 7)); // back to Monday
    else from.setDate(1);
    this.fromDate = from;
    this.toDate = today;
    this.load();
  }

  /** Which quick range the dates match, if any. */
  get quickRange(): 'days4' | 'week' | 'month' | null {
    const today = new Date();
    if (this.formatDate(this.toDate) !== this.formatDate(today)) return null;
    const from = this.formatDate(this.fromDate);
    const d4 = new Date(today); d4.setDate(today.getDate() - 3);
    const wk = new Date(today); wk.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    const mo = new Date(today); mo.setDate(1);
    // Early in the week or month two ranges can match; the shorter one wins.
    if (from === this.formatDate(d4)) return 'days4';
    if (from === this.formatDate(wk)) return 'week';
    if (from === this.formatDate(mo)) return 'month';
    return null;
  }

  setHwFilter(f: 'ALL' | HwStatus): void {
    this.hwFilter = f;
    this.groupDays();
  }

  trackHw(_: number, it: HwItem): string {
    return it.id;
  }

  /** Student popup: open, and mark it read like the Notifications page does. */
  openItem(it: HwItem): void {
    this.openedItem = it;
    if (this.sheetTpl && !this.sheetRef) {
      // Centred on every screen; on phones it keeps a 12px gap at each side.
      this.sheetRef = this.dialog.open(this.sheetTpl, {
        panelClass: 'nv-sheet-panel',
        backdropClass: ['cdk-overlay-dark-backdrop', 'nv-sheet-backdrop'],
        width: '560px',
        maxWidth: 'calc(100vw - 24px)',
        maxHeight: 'calc(100vh - 48px)',
        ariaLabel: it.title,
        autoFocus: 'dialog',
      });
      this.sheetRef.afterClosed().subscribe(() => { this.sheetRef = null; this.openedItem = null; });
    }
    const myId = this.auth.currentUser?.userId || '';
    if (!it.unread || !it.id) return;
    this.api.markNotificationRead(it.id).subscribe({
      next: () => {
        it.unread = false;
        it.h.readBy = [...(it.h.readBy || []), myId];
        this.notificationBus.emitRefresh();
      },
    });
  }

  closeItem(): void {
    this.sheetRef?.close();
  }

  /** "Wed 23 Dec" for the range boxes. */
  shortDate(d: Date | null): string {
    return d ? `${DOW[d.getDay()].slice(0, 3)} ${d.getDate()} ${MON[d.getMonth()]}` : '';
  }

  /** Rebuilds the student page from the loaded homework and statuses. */
  private buildStudentView(): void {
    if (!this.isStudentView) return;
    const myId = this.auth.currentUser?.userId || '';
    this.hwItems = this.homework.map((h): HwItem => {
      const { text, sender: teacher } = splitSignature(h.body || '');
      const at = h.sentAt || h.createdAt ? new Date(h.sentAt || h.createdAt) : null;
      const status = this.chipFor(h);
      const entry = this.myEntries[h.notificationId];
      const marked = entry?.markedAt ? new Date(entry.markedAt) : null;
      return {
        h, id: h.notificationId, title: (h.title || 'Homework').trim(), text, teacher,
        initials: initialsOf(teacher),
        at: at && !isNaN(at.getTime()) ? at : null,
        time: at && !isNaN(at.getTime()) ? at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '',
        status, statusLabel: STATUS_LABEL[status],
        remark: entry?.remark || null,
        checked: marked && !isNaN(marked.getTime()) && status !== 'PENDING' ? `${marked.getDate()} ${MON[marked.getMonth()]}` : '',
        unread: !!myId && !(h.readBy || []).includes(myId),
      };
    }).sort((a, b) => (b.at?.getTime() || 0) - (a.at?.getTime() || 0));

    const c: Record<'ALL' | HwStatus, number> = { ALL: this.hwItems.length, DONE: 0, HALF: 0, NOT_DONE: 0, PENDING: 0 };
    for (const it of this.hwItems) c[it.status]++;
    this.hwCounts = c;
    const order: HwStatus[] = ['DONE', 'HALF', 'NOT_DONE', 'PENDING'];
    this.hwBar = order.filter((s) => c[s] > 0).map((s) => ({ status: s, pct: (c[s] / Math.max(1, c.ALL)) * 100 }));
    if (this.hwFilter !== 'ALL' && !c[this.hwFilter]) this.hwFilter = 'ALL';
    this.hwTrack = [...this.hwItems].reverse();
    this.diary = this.buildDiary(c);
    this.groupDays();
  }

  private buildDiary(c: Record<'ALL' | HwStatus, number>): HwDiary {
    const byTeacher = new Map<string, { name: string; initials: string; n: number }>();
    for (const it of this.hwItems) {
      if (!it.teacher) continue;
      const k = it.teacher.toLowerCase();
      const t = byTeacher.get(k) || { name: it.teacher, initials: it.initials, n: 0 };
      t.n++;
      byTeacher.set(k, t);
    }
    const teachers = [...byTeacher.values()].sort((a, b) => b.n - a.n);
    const teacherText = !teachers.length ? ''
      : teachers.length === 1 ? `Given by ${teachers[0].name}`
      : teachers.length === 2 ? `Given by ${teachers[0].name} and ${teachers[1].name}`
      : `Given by ${teachers[0].name} and ${teachers.length - 1} more`;
    const base = { teachers: teachers.slice(0, 3), teacherText };
    const n = c.ALL;
    const it = (k: number) => (k === 1 ? 'it' : 'them');
    if (!n) {
      return { ...base, mood: 'none', icon: 'menu_book', count: 0,
        title: 'No homework on these days',
        sub: `Nothing was given from ${this.shortDate(this.fromDate)} to ${this.shortDate(this.toDate)}. Try a longer time.` };
    }
    const doneSoFar = c.DONE ? `${c.DONE} of ${n} done so far.` : '';
    if (c.NOT_DONE) {
      return { ...base, mood: 'red', icon: 'priority_high', count: c.NOT_DONE, title: 'homework not done',
        sub: `Your teacher marked ${it(c.NOT_DONE)} not done. Finish ${it(c.NOT_DONE)} and show your teacher.` };
    }
    if (c.PENDING) {
      return { ...base, mood: 'brand', icon: 'edit_note', count: c.PENDING, title: 'homework to do',
        sub: doneSoFar || `Your teacher has not checked ${it(c.PENDING)} yet.` };
    }
    if (c.HALF) {
      return { ...base, mood: 'amber', icon: 'timelapse', count: c.HALF, title: 'homework half done',
        sub: `Finish the rest and show your teacher. ${doneSoFar}`.trim() };
    }
    return { ...base, mood: 'green', icon: 'verified', count: 0, title: 'All homework done',
      sub: n === 1 ? 'Your teacher checked it. Well done!' : `Your teachers checked all ${n}. Well done!` };
  }

  /** Newest day first: "Today", "Yesterday", then "Wednesday · 23 Dec". */
  private groupDays(): void {
    const items = this.hwFilter === 'ALL' ? this.hwItems : this.hwItems.filter((i) => i.status === this.hwFilter);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const out: HwDay[] = [];
    for (const it of items) {
      const d = it.at ? new Date(it.at) : null;
      if (d) d.setHours(0, 0, 0, 0);
      const key = d ? this.formatDate(d) : 'none';
      let g = out[out.length - 1];
      if (!g || g.key !== key) {
        const ago = d ? Math.round((today.getTime() - d.getTime()) / 86_400_000) : -1;
        const label = !d ? 'Undated' : ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : DOW[d.getDay()];
        const sub = d ? `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}` : '';
        g = { key, label, sub, items: [] };
        out.push(g);
      }
      g.items.push(it);
    }
    this.hwDays = out;
  }

  /** The variant of chip to render for a homework row on the student
   *  side. Reminder rows never reach this list (backend filters them
   *  out), so we only handle the four statuses on the original.
   *  - null → "Pending" (default, teacher hasn't touched the entry)
   *  - PENDING → "Not done" (explicit teacher call + reminder fired)
   *  - HALF → "Half done"
   *  - DONE → "Done" */
  chipFor(h: any): 'DONE' | 'HALF' | 'NOT_DONE' | 'PENDING' {
    const s = this.myStatus[h?.notificationId];
    if (s === 'DONE') return 'DONE';
    if (s === 'HALF') return 'HALF';
    if (s === 'PENDING') return 'NOT_DONE';
    return 'PENDING';
  }

  /** Parent cards open a reading popup. */
  open(h: any): void {
    this.opened = h;
  }

  close(): void {
    this.opened = null;
  }

  formatSentAt(iso: string | undefined): string {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString(undefined, {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    });
  }

  /** yyyy-MM-dd in local time — matches what the backend
   *  {@code @DateTimeFormat(iso = ISO.DATE)} parser expects. */
  private formatDate(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
}
