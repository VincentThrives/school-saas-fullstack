import { Component, OnInit, TemplateRef, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { NotificationBusService } from '../../../core/services/notification-bus.service';
import { SchoolClass, UserRole } from '../../../core/models';
import { initialsOf } from '../../../core/utils/sender-signature';
import { PublishResultComponent } from '../publish-result/publish-result.component';
import { StudentInboxComponent } from '../student-inbox/student-inbox.component';
import {
  ComposeDialogComponent, ComposeDraft, RecipientType,
  applyTemplateTo, draftHasText, emptyDraft, setAudience,
} from '../compose-dialog/compose-dialog.component';
import { CHANNELS, COMPOSE_KINDS, NfDay, NfRow, agoOf, channelText, groupByDay, kindOf, toRow } from './nf-rows';

type TabKey = 'inbox' | 'sent' | 'templates' | 'rules' | 'publish';

interface Tab { key: TabKey; label: string; icon: string; }

interface TemplateForm { name: string; title: string; body: string; type: string; defaultChannel: string; }

/** A filter chip above a list: All, Unread, or one kind of message. */
interface FeedChip { key: string; label: string; icon: string; type: string | null; count: number; }

/** The Inbox and the Sent list work the same way. */
interface Feed {
  kind: 'inbox' | 'sent';
  list: any[];
  rows: NfRow[];
  days: NfDay[];
  chips: FeedChip[];
  filter: string;
  query: string;
  total: number;
  page: number;
  loading: boolean;
  loadingMore: boolean;
  failed: boolean;
  /** The message opened in place. */
  openId: string | null;
}

function newFeed(kind: 'inbox' | 'sent'): Feed {
  return {
    kind, list: [], rows: [], days: [], chips: [], filter: 'ALL', query: '',
    total: 0, page: 0, loading: false, loadingMore: false, failed: false, openId: null,
  };
}

const PAGE = 50;

/** Shortcuts beside "Write a message": each opens the popup with who it goes to picked. */
const QUICK: { key: string; label: string; icon: string }[] = [
  { key: 'ALL', label: 'Everyone', icon: 'public' },
  { key: UserRole.TEACHER, label: 'Teachers', icon: 'badge' },
  { key: UserRole.PARENT, label: 'Parents', icon: 'family_restroom' },
  { key: UserRole.STUDENT, label: 'Students', icon: 'school' },
  { key: 'CLASS', label: 'A class', icon: 'groups' },
  { key: 'INDIVIDUAL', label: 'Pick people', icon: 'person_search' },
];

/** Icon and colour for each automatic message. */
const RULE_LOOK: Record<string, { icon: string; type: string }> = {
  ABSENCE_ALERT: { icon: 'person_off', type: 'ATTENDANCE' },
  FEE_DUE: { icon: 'payments', type: 'FEE' },
  EXAM_REMINDER: { icon: 'assignment', type: 'EXAM' },
  PTM_REMINDER: { icon: 'groups', type: 'ANNOUNCEMENT' },
  LOW_ATTENDANCE: { icon: 'trending_down', type: 'ATTENDANCE' },
  REPORT_CARD_READY: { icon: 'description', type: 'EXAM' },
  TIMETABLE_CHANGE: { icon: 'schedule', type: 'GENERAL' },
  HOLIDAY_DECLARED: { icon: 'beach_access', type: 'ANNOUNCEMENT' },
};

/**
 * Notifications page for admin, principal and teacher (students get their own
 * inbox, StudentInboxComponent). Inbox and Sent are lists you open in place;
 * New message is a popup; Templates, Auto Rules and Publish Result keep their
 * tabs. The same API calls as before, plus "mark all as read" and paging.
 */
@Component({
  selector: 'app-notifications-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    MatIconModule,
    MatSelectModule,
    MatSlideToggleModule,
    MatTooltipModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    MatDialogModule,
    PublishResultComponent,
    StudentInboxComponent,
  ],
  templateUrl: './notifications-page.component.html',
  styleUrl: './notifications-page.component.scss',
})
export class NotificationsPageComponent implements OnInit {
  // Tabs are filtered by role in ngOnInit.
  tabs: Tab[] = [];
  activeTab: TabKey = 'inbox';
  /** Can send messages: New message, Sent, Templates. */
  isAdminOrPrincipalOrTeacher = false;
  /** Auto Rules and Publish Result are for the school admin and principal (the server checks too). */
  isAdminOrPrincipal = false;
  /** Students get their own inbox page (StudentInboxComponent). */
  isStudentView = false;

  readonly quick = QUICK;
  readonly composeKinds = COMPOSE_KINDS;
  readonly channelOptions = CHANNELS;

  classes: SchoolClass[] = [];
  inbox = newFeed('inbox');
  sent = newFeed('sent');
  /** The same number the bell shows. */
  unreadTotal = 0;
  isMarkingAll = false;

  /** What is typed in New message, kept while the popup is closed. */
  draft: ComposeDraft = emptyDraft();

  constructor(
    private api: ApiService,
    private authService: AuthService,
    private notificationBus: NotificationBusService,
    private snackBar: MatSnackBar,
    private dialog: MatDialog,
  ) {}

  ngOnInit(): void {
    const role = this.authService.currentRole;
    this.isAdminOrPrincipalOrTeacher =
      role === UserRole.SCHOOL_ADMIN || role === UserRole.PRINCIPAL || role === UserRole.TEACHER;
    this.isAdminOrPrincipal = role === UserRole.SCHOOL_ADMIN || role === UserRole.PRINCIPAL;
    this.isStudentView = role === UserRole.STUDENT;
    if (this.isStudentView) return; // the student inbox loads its own data

    // Order: read → look back at what you sent → reuse → automate → publish results.
    this.tabs = [
      { key: 'inbox', label: 'Inbox', icon: 'inbox' },
      ...(this.isAdminOrPrincipalOrTeacher ? [
        { key: 'sent' as TabKey, label: 'Sent', icon: 'outbox' },
        { key: 'templates' as TabKey, label: 'Templates', icon: 'bookmarks' },
        { key: 'rules' as TabKey, label: 'Auto Rules', icon: 'bolt' },
      ] : []),
      ...(this.isAdminOrPrincipal ? [
        { key: 'publish' as TabKey, label: 'Publish Result', icon: 'campaign' },
      ] : []),
    ];
    this.activeTab = 'inbox';

    this.loadInbox();
    if (this.isAdminOrPrincipalOrTeacher) {
      this.loadClasses();
      this.loadTemplates();
      this.loadSent();
      // Only the admin and principal may read the rules; for a teacher the server says no.
      if (this.isAdminOrPrincipal) this.loadRules();
    }
  }

  // ── Top of the page ───────────────────────────────────────────────

  get canCompose(): boolean {
    return this.isAdminOrPrincipalOrTeacher;
  }

  /** "3 new for you · last message 2 h ago". */
  get topLine(): string {
    if (this.inbox.loading && !this.inbox.list.length) return 'Loading your messages…';
    const last = this.inbox.rows.find((r) => !!r.at)?.at;
    const when = last ? `last message ${agoOf(last)}` : '';
    if (this.unreadTotal) return `${this.unreadTotal} new for you` + (when ? ` · ${when}` : '');
    if (this.inbox.rows.length) return 'All caught up' + (when ? ` · ${when}` : '');
    return this.canCompose ? 'Send messages to your school and read what comes in.' : 'Messages from school show up here.';
  }

  get myInitials(): string {
    const u: any = this.authService.currentUser || {};
    return initialsOf([u.firstName, u.lastName].filter(Boolean).join(' ')) || 'Me';
  }

  get hasDraft(): boolean {
    return draftHasText(this.draft);
  }

  /** The small number on a tab, or nothing. */
  tabCount(key: TabKey): string {
    switch (key) {
      case 'inbox': return this.unreadTotal ? String(this.unreadTotal) : '';
      case 'sent': return this.sent.total ? String(this.sent.total) : '';
      case 'templates': return this.templates.length ? String(this.templates.length) : '';
      case 'rules': return this.isAdminOrPrincipal && this.rules.length ? `${this.rulesOn} on` : '';
      default: return '';
    }
  }

  selectTab(key: TabKey): void {
    this.activeTab = key;
  }

  /** Arrow keys move between tabs. */
  tabKey(e: KeyboardEvent, i: number): void {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = this.tabs[(i + step + this.tabs.length) % this.tabs.length];
    this.selectTab(next.key);
    setTimeout(() => document.getElementById('nf-tab-' + next.key)?.focus());
  }

  // ── New message ───────────────────────────────────────────────────

  /**
   * Opens the New message popup. `fill` sets up the message first (a template,
   * Forward, Send again or a shortcut); `note` says so at the top of the popup.
   */
  openCompose(fill?: (d: ComposeDraft) => void, note = ''): void {
    if (!this.canCompose) return;
    if (fill) fill(this.draft);
    ComposeDialogComponent.open(this.dialog, {
      draft: this.draft,
      classes: this.classes,
      templates: this.templates,
      note,
      templatesChanged: () => this.loadTemplates(),
    }).subscribe((res) => {
      if (res?.sent) {
        this.draft = emptyDraft();
        this.snackBar.open(`Sent to ${res.to}`, 'Close', { duration: 3000 });
        this.loadSent();
        this.loadInbox();
        return;
      }
      if (this.hasDraft) {
        this.snackBar.open('Your message is kept. Finish it any time.', 'Open', { duration: 4000 })
          .onAction().subscribe(() => this.openCompose());
      }
    });
  }

  /** Throws the draft away; Undo on the note brings it back. */
  discardDraft(): void {
    const kept = this.draft;
    this.draft = emptyDraft();
    this.snackBar.open('Draft discarded', 'Undo', { duration: 5000 })
      .onAction().subscribe(() => { this.draft = kept; });
  }

  quickTo(key: string): void {
    this.openCompose((d) => {
      if (key === 'ALL' || key === 'CLASS' || key === 'INDIVIDUAL') {
        setAudience(d, key as RecipientType);
      } else {
        setAudience(d, 'ROLE');
        d.recipientRole = key;
      }
    });
  }

  /** Inbox: send the same message on to others. */
  forward(r: NfRow): void {
    this.openCompose((d) => {
      d.title = r.title;
      d.body = r.text;
      d.type = r.n?.type || 'GENERAL';
    }, `Forwarding "${r.title}". Pick who gets it.`);
  }

  /** Sent: the same message to the same people again. */
  sendAgain(r: NfRow): void {
    const n = r.n || {};
    this.openCompose((d) => {
      d.title = r.title;
      d.body = r.text;
      d.type = n.type || 'GENERAL';
      // Email is switched off for now, so it goes in-app only. To bring it back:
      // d.channelInApp = n.channel !== 'EMAIL';
      // d.channelEmail = n.channel === 'EMAIL' || n.channel === 'BOTH';
      d.channelInApp = true;
      d.channelEmail = false;
      const type: RecipientType = ['ALL', 'ROLE', 'CLASS', 'INDIVIDUAL'].includes(n.recipientType) ? n.recipientType : 'ALL';
      setAudience(d, type);
      if (type === 'ROLE' && n.recipientRole) d.recipientRole = n.recipientRole;
      if (type === 'CLASS') {
        d.recipientClassId = n.recipientClassId || '';
        d.recipientSectionId = n.recipientSectionId || '';
      }
    }, n.recipientType === 'INDIVIDUAL'
      ? `Sending "${r.title}" again. Pick the people again.`
      : `Sending "${r.title}" again to ${r.to}.`);
  }

  // ── Inbox and Sent ────────────────────────────────────────────────

  private get myId(): string {
    return this.authService.currentUser?.userId || '';
  }

  loadInbox(): void {
    this.loadFeed(this.inbox);
    this.loadUnread();
  }

  loadSent(): void {
    this.loadFeed(this.sent);
  }

  reload(f: Feed): void {
    if (f.kind === 'inbox') this.loadInbox(); else this.loadSent();
  }

  private request(f: Feed, page: number) {
    return f.kind === 'inbox' ? this.api.getNotifications(page, PAGE) : this.api.getSentNotifications(page, PAGE);
  }

  private loadFeed(f: Feed): void {
    f.loading = true;
    f.failed = false;
    this.request(f, 0).subscribe({
      next: (res) => {
        const d: any = res?.data;
        f.list = d?.content || [];
        f.total = d?.totalElements ?? f.list.length;
        f.page = 0;
        f.loading = false;
        this.build(f, true);
      },
      error: () => {
        f.loading = false;
        f.failed = true;
        this.build(f, true);
      },
    });
  }

  hasMore(f: Feed): boolean {
    return f.total > f.list.length;
  }

  /** Next page of older messages, added under the ones already shown. */
  loadOlder(f: Feed): void {
    if (f.loadingMore || !this.hasMore(f)) return;
    f.loadingMore = true;
    const next = f.page + 1;
    this.request(f, next).subscribe({
      next: (res) => {
        const d: any = res?.data;
        const more: any[] = d?.content || [];
        const seen = new Set(f.list.map((n) => n.notificationId));
        f.list = [...f.list, ...more.filter((n) => !seen.has(n.notificationId))];
        f.page = next;
        f.total = more.length ? (d?.totalElements ?? f.total) : f.list.length;
        f.loadingMore = false;
        this.build(f);
      },
      error: () => {
        f.loadingMore = false;
        this.snackBar.open('Could not load older messages. Try again.', 'Close', { duration: 3000 });
      },
    });
  }

  private loadUnread(): void {
    this.api.getUnreadNotificationCount().subscribe({
      next: (res) => { this.unreadTotal = Number(res?.data) || 0; },
      error: () => { this.unreadTotal = this.inbox.rows.filter((r) => r.unread).length; },
    });
  }

  /** Works out every row. `fresh` reads read/unread from the server again. */
  private build(f: Feed, fresh = false): void {
    const known = new Map(f.rows.map((r) => [r.id, r.unread]));
    f.rows = f.list.map((n) => {
      const r = toRow(n, this.classes, this.myId, f.kind === 'inbox');
      if (!fresh && known.has(r.id)) r.unread = r.unread && known.get(r.id)!;
      return r;
    });
    if (f.openId && !f.rows.some((r) => r.id === f.openId)) f.openId = null;
    this.recount(f);
    this.regroup(f);
  }

  /** Chips: All, Unread (inbox), then each kind there is, urgent first. */
  private recount(f: Feed): void {
    const by = new Map<string, number>();
    for (const r of f.rows) by.set(r.kind.type, (by.get(r.kind.type) || 0) + 1);
    const chips: FeedChip[] = [{ key: 'ALL', label: 'All', icon: '', type: null, count: f.rows.length }];
    if (f.kind === 'inbox') chips.push({ key: 'UNREAD', label: 'Unread', icon: 'mark_email_unread', type: null, count: f.rows.filter((r) => r.unread).length });
    for (const [type, count] of by) chips.push({ key: type, label: kindOf(type).label, icon: kindOf(type).icon, type, count });
    // Kinds in the same fixed order as everywhere else; All and Unread stay first.
    const order = ['ALERT', 'HOMEWORK', 'EXAM', 'ATTENDANCE', 'FEE', 'ANNOUNCEMENT', 'GENERAL'];
    chips.sort((a, b) => (a.type ? order.indexOf(a.type) + 2 : a.key === 'ALL' ? 0 : 1) - (b.type ? order.indexOf(b.type) + 2 : b.key === 'ALL' ? 0 : 1));
    f.chips = chips;
    // A kind that is no longer in the list falls back to All.
    if (!chips.some((c) => c.key === f.filter)) f.filter = 'ALL';
  }

  regroup(f: Feed): void {
    const q = f.query.trim().toLowerCase();
    const rows = f.rows.filter((r) =>
      (f.filter === 'ALL' || (f.filter === 'UNREAD' ? r.unread : r.kind.type === f.filter))
      && (!q || q.split(/\s+/).every((w) => r.hay.includes(w))));
    f.days = groupByDay(rows);
  }

  setFilter(f: Feed, key: string): void {
    f.filter = key;
    this.regroup(f);
  }

  clearFilters(f: Feed): void {
    f.filter = 'ALL';
    f.query = '';
    this.regroup(f);
  }

  /** Opens a message in place; opening one in the inbox marks it read, as before. */
  toggleRow(f: Feed, r: NfRow): void {
    f.openId = f.openId === r.id ? null : r.id;
    if (f.kind === 'inbox' && f.openId === r.id) this.markRead(r);
  }

  private markRead(r: NfRow): void {
    if (!r.unread || !r.id) return;
    const myId = this.myId;
    r.unread = false;
    // Only the counts change; under Unread the row stays until the filter changes.
    this.recount(this.inbox);
    this.api.markNotificationRead(r.id).subscribe({
      next: () => {
        r.n.readBy = [...(r.n.readBy || []), myId];
        this.unreadTotal = Math.max(0, this.unreadTotal - 1);
        // Tell the header bell to fetch its count again.
        this.notificationBus.emitRefresh();
      },
      error: () => {
        r.unread = true;
        this.recount(this.inbox);
      },
    });
  }

  markAllRead(): void {
    if (this.isMarkingAll || !this.unreadTotal) return;
    this.isMarkingAll = true;
    const myId = this.myId;
    this.api.markAllNotificationsRead().subscribe({
      next: () => {
        for (const n of this.inbox.list) {
          if (!(n.readBy || []).includes(myId)) n.readBy = [...(n.readBy || []), myId];
        }
        this.inbox.rows.forEach((r) => (r.unread = false));
        this.unreadTotal = 0;
        this.isMarkingAll = false;
        this.recount(this.inbox);
        this.regroup(this.inbox);
        this.notificationBus.emitRefresh();
        this.snackBar.open('All messages marked as read', 'Close', { duration: 2500 });
      },
      error: () => {
        this.isMarkingAll = false;
        this.snackBar.open('Could not mark them as read. Try again.', 'Close', { duration: 3000 });
      },
    });
  }

  trackDay(_: number, d: NfDay): string { return d.key; }
  trackRow(_: number, r: NfRow): string { return r.id; }
  trackChip(_: number, c: FeedChip): string { return c.key; }

  // ── Classes (for "1st · A" and the popup) ─────────────────────────

  loadClasses(): void {
    this.api.getClasses().subscribe({
      next: (res) => {
        this.classes = Array.isArray(res.data) ? res.data : [];
        // Rows that went to a class can now say which one.
        this.build(this.inbox);
        this.build(this.sent);
      },
      error: () => {},
    });
  }

  // ── Templates ─────────────────────────────────────────────────────

  templates: any[] = [];
  shownTemplates: any[] = [];
  templateQuery = '';
  isLoadingTemplates = false;
  editingTemplate: any = null;
  templateForm: TemplateForm = { name: '', title: '', body: '', type: 'ANNOUNCEMENT', defaultChannel: 'IN_APP' };
  isSavingTemplate = false;
  @ViewChild('templateEditor') private templateEditorTpl?: TemplateRef<unknown>;
  private templateEditorRef: MatDialogRef<unknown> | null = null;

  loadTemplates(): void {
    this.isLoadingTemplates = true;
    this.api.getNotificationTemplates().subscribe({
      next: (res) => {
        this.templates = res?.data || [];
        this.isLoadingTemplates = false;
        this.filterTemplates();
      },
      error: () => { this.isLoadingTemplates = false; },
    });
  }

  filterTemplates(): void {
    const q = this.templateQuery.trim().toLowerCase();
    this.shownTemplates = !q ? this.templates
      : this.templates.filter((t) => [t.name, t.title, t.body].join(' ').toLowerCase().includes(q));
  }

  kindOf(type: string) { return kindOf(type); }
  channelText(code: string) { return channelText(code); }

  /** Fills New message with the template and opens it. */
  useTemplate(t: any): void {
    this.openCompose((d) => applyTemplateTo(d, t), `Started from the template "${t.name}".`);
  }

  openNewTemplate(prefill?: Partial<TemplateForm>): void {
    this.editingTemplate = null;
    this.templateForm = { name: '', title: '', body: '', type: 'ANNOUNCEMENT', defaultChannel: 'IN_APP', ...prefill };
    this.openTemplateEditor();
  }

  openEditTemplate(t: any): void {
    this.editingTemplate = t;
    this.templateForm = {
      name: t.name || '',
      title: t.title || '',
      body: t.body || '',
      type: t.type || 'ANNOUNCEMENT',
      defaultChannel: t.defaultChannel || 'IN_APP',
    };
    this.openTemplateEditor();
  }

  /** Sent: keep a message as a template. */
  saveSentAsTemplate(r: NfRow): void {
    this.openNewTemplate({ name: r.title.slice(0, 80), title: r.title.slice(0, 100), body: r.text.slice(0, 1000), type: r.n?.type || 'ANNOUNCEMENT', defaultChannel: r.n?.channel || 'IN_APP' });
  }

  private openTemplateEditor(): void {
    if (!this.templateEditorTpl || this.templateEditorRef) return;
    this.templateEditorRef = this.dialog.open(this.templateEditorTpl, {
      width: '560px',
      maxWidth: '96vw',
      panelClass: ['nv-dialog-panel'],
      ariaLabelledBy: 'nf-te-title',
      autoFocus: 'first-tabbable',
    });
    this.templateEditorRef.afterClosed().subscribe(() => {
      this.templateEditorRef = null;
      this.editingTemplate = null;
    });
  }

  closeTemplateEditor(): void {
    if (!this.isSavingTemplate) this.templateEditorRef?.close();
  }

  get templateReady(): boolean {
    const f = this.templateForm;
    return !!(f.name.trim() && f.title.trim() && f.body.trim());
  }

  saveTemplate(): void {
    if (!this.templateReady || this.isSavingTemplate) return;
    this.isSavingTemplate = true;
    const payload = { ...this.templateForm };
    const editing = this.editingTemplate;
    const request$ = editing
      ? this.api.updateNotificationTemplate(editing.templateId, payload)
      : this.api.createNotificationTemplate(payload);

    request$.subscribe({
      next: () => {
        this.isSavingTemplate = false;
        this.snackBar.open(editing ? 'Template updated' : 'Template created', 'Close', { duration: 3000 });
        this.templateEditorRef?.close();
        this.loadTemplates();
      },
      error: (err) => {
        this.isSavingTemplate = false;
        this.snackBar.open(err?.error?.message || 'Failed to save template', 'Close', { duration: 3000 });
      },
    });
  }

  // Template delete confirmation (uses the shared global .delete-overlay styles).
  deleteDialogOpen = false;
  templateToDelete: any = null;
  isDeletingTemplate = false;

  deleteTemplate(t: any): void {
    if (!t?.templateId) return;
    this.templateToDelete = t;
    this.deleteDialogOpen = true;
  }

  cancelTemplateDelete(): void {
    if (this.isDeletingTemplate) return;
    this.deleteDialogOpen = false;
    this.templateToDelete = null;
  }

  confirmTemplateDelete(): void {
    const t = this.templateToDelete;
    if (!t?.templateId) return;
    this.isDeletingTemplate = true;
    this.api.deleteNotificationTemplate(t.templateId).subscribe({
      next: () => {
        this.isDeletingTemplate = false;
        this.deleteDialogOpen = false;
        this.templateToDelete = null;
        this.snackBar.open(`Template "${t.name}" deleted`, 'Close', { duration: 2500 });
        this.loadTemplates();
      },
      error: (err) => {
        this.isDeletingTemplate = false;
        this.snackBar.open(err?.error?.message || 'Failed to delete template', 'Close', { duration: 3000 });
      },
    });
  }

  trackTemplate(_: number, t: any): string { return t.templateId; }

  // ── Auto Rules (admin and principal) ──────────────────────────────

  rules: any[] = [];
  isLoadingRules = false;
  rulesFailed = false;
  isResettingRules = false;
  resetRulesDialogOpen = false;

  loadRules(): void {
    this.isLoadingRules = true;
    this.rulesFailed = false;
    this.api.getNotificationRules().subscribe({
      next: (res) => {
        this.rules = res?.data || [];
        this.isLoadingRules = false;
      },
      error: () => { this.rules = []; this.isLoadingRules = false; this.rulesFailed = true; },
    });
  }

  get rulesOn(): number {
    return this.rules.filter((r) => r.enabled).length;
  }

  ruleLook(r: any): { icon: string; type: string } {
    return RULE_LOOK[r?.ruleKey] || { icon: 'bolt', type: 'GENERAL' };
  }

  /**
   * Turns a rule on or off, or changes its channel or message. The page
   * changes at once; if the server says no, the rule goes back as it was.
   */
  changeRule(rule: any, patch: { enabled?: boolean; channel?: string; templateId?: string | null }): void {
    const before = { enabled: rule.enabled, channel: rule.channel, templateId: rule.templateId };
    Object.assign(rule, patch);
    this.api.updateNotificationRule(rule.id, {
      enabled: !!rule.enabled,
      channel: rule.channel,
      templateId: rule.templateId || null,
    }).subscribe({
      next: () => {
        const msg = 'enabled' in patch ? `${rule.name} ${rule.enabled ? 'enabled' : 'disabled'}` : `${rule.name} saved`;
        this.snackBar.open(msg, 'Close', { duration: 2000 });
      },
      error: (err) => {
        Object.assign(rule, before);
        this.snackBar.open(err?.error?.message || 'Failed to update rule', 'Close', { duration: 3000 });
      },
    });
  }

  /** "Last sent yesterday". */
  ruleLast(r: any): string {
    const at = r?.lastFiredAt ? new Date(r.lastFiredAt) : null;
    return at && !isNaN(at.getTime()) ? `Last sent ${agoOf(at)}` : '';
  }

  getTemplateNameById(id: string | undefined | null): string {
    if (!id) return '';
    return this.templates.find((x) => x.templateId === id)?.name || '';
  }

  /** Opens the reset confirmation (the reset runs after Yes). */
  resetRules(): void {
    this.resetRulesDialogOpen = true;
  }

  cancelResetRules(): void {
    if (this.isResettingRules) return;
    this.resetRulesDialogOpen = false;
  }

  confirmResetRules(): void {
    this.resetRulesDialogOpen = false;
    this.isResettingRules = true;
    this.api.resetNotificationRules().subscribe({
      next: (res) => {
        this.rules = res?.data || [];
        this.isResettingRules = false;
        this.snackBar.open('Rules restored to defaults', 'Close', { duration: 2500 });
      },
      error: () => {
        this.isResettingRules = false;
        this.snackBar.open('Failed to reset rules', 'Close', { duration: 3000 });
      },
    });
  }

  trackRule(_: number, r: any): string { return r.id || r.ruleKey; }

}
