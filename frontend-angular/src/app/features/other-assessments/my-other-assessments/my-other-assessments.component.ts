import { Component, OnInit, TemplateRef, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ApiService } from '../../../core/services/api.service';

interface MyAssessmentRow {
  assessmentId: string;
  name: string;
  type: string | null;
  testDate: string;
  subjects: Array<{ subjectId: string; subjectName: string; maxMarks: number }>;
  myMarks: Array<{ subjectId: string; marksObtained: number | null; remark: string | null }>;
  remark: string | null;
  /** Student's standard rank on this assessment. Null before any
   *  marks have been entered by the admin (rank isn't meaningful
   *  yet — displayed as "—" in the UI). */
  myRank: number | null;
  /** Number of students ranked on this assessment — for the
   *  "Rank 3 of 40" label. */
  rankedCount: number;
}

type Tone = 'good' | 'watch' | 'low' | 'none';

interface SubjectStat { subjectId: string; name: string; pct: number; tests: number; tone: Tone; }

interface Insight { icon: string; text: string; tone: Tone | 'info'; }

/** One test on the rank journey chart; x / y are 0–100 inside the plot. */
interface JourneyPoint { row: MyAssessmentRow; rank: number; x: number; y: number; }

type Medal = 'gold' | 'silver' | 'bronze' | 'plain';

/**
 * Student / parent view of Other Assessments (weekly CETs, mocks …). Rank
 * first: a medal for the latest test and a "rank journey" line, then every
 * test on a month-by-month timeline, and a popup with the subject marks. The backend strips other students' data, so only
 * the caller's own marks and rank ever reach the client.
 */
@Component({
  selector: 'app-my-other-assessments',
  standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule, MatSelectModule, MatDialogModule, MatProgressSpinnerModule],
  templateUrl: './my-other-assessments.component.html',
  styleUrl: './my-other-assessments.component.scss',
})
export class MyOtherAssessmentsComponent implements OnInit {
  rows: MyAssessmentRow[] = [];
  isLoading = false;

  /** Free-text search across name + type. */
  searchQuery = '';
  /** Type filter — 'all' or one of the types the student's rows use. */
  typeFilter = 'all';

  /** Number of assessments shown per page. */
  readonly PAGE_SIZE = 5;
  /** 1-indexed current page. Resets to 1 on filter change so a
   *  narrower search doesn't strand the student on an empty tail. */
  currentPage = 1;

  /** Row clicked open in the details popup. Null when the popup is
   *  closed. Details render from the same MyAssessmentRow shape the
   *  list uses — no extra fetch. */
  opened: MyAssessmentRow | null = null;

  // Built once after loading (the rows don't change on this page).
  /** Tests with at least one mark, newest first. */
  marked: MyAssessmentRow[] = [];
  /** Rank journey: up to 10 ranked tests, oldest first. */
  journey: JourneyPoint[] = [];
  journeyLine = '';
  journeyArea = '';
  /** Lowest rank on the chart (bottom of the axis). */
  journeyMax = 1;
  /** Tests where the student came first. */
  firstPlaces = 0;
  avgPct = 0;
  bestRank: number | null = null;
  subjectStats: SubjectStat[] = [];
  insights: Insight[] = [];

  @ViewChild('detailTpl') private detailTpl!: TemplateRef<unknown>;
  private dialogRef: MatDialogRef<unknown> | null = null;

  constructor(private api: ApiService, private dialog: MatDialog) {}

  ngOnInit(): void {
    this.load();
  }

  private load(): void {
    this.isLoading = true;
    this.api.getMyOtherAssessments().subscribe({
      next: (res) => {
        this.rows = (res?.data as MyAssessmentRow[]) || [];
        this.build();
        this.isLoading = false;
      },
      error: () => {
        this.rows = [];
        this.build();
        this.isLoading = false;
      },
    });
  }

  // ── List, filters and pages (same behaviour as before) ───────────────

  /** Distinct types across the student's rows — feeds the Type
   *  filter dropdown so the student sees only labels their school
   *  actually uses ("CET", "Mock", ...). */
  get availableTypes(): string[] {
    const set = new Set<string>();
    for (const r of this.rows) {
      if (r.type) set.add(r.type);
    }
    return Array.from(set).sort();
  }

  /** Rows after search + type filter, newest first (server order). */
  get filteredRows(): MyAssessmentRow[] {
    const q = this.searchQuery.trim().toLowerCase();
    return this.rows.filter((r) => {
      if (this.typeFilter !== 'all' && (r.type || '') !== this.typeFilter) return false;
      if (q) {
        const hay = (r.name + ' ' + (r.type || '')).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  /** Slice actually rendered on the page — driven by {@link currentPage}
   *  and PAGE_SIZE. */
  get visibleRows(): MyAssessmentRow[] {
    const start = (this.currentPage - 1) * this.PAGE_SIZE;
    return this.filteredRows.slice(start, start + this.PAGE_SIZE);
  }

  get totalPages(): number {
    return Math.max(1, Math.ceil(this.filteredRows.length / this.PAGE_SIZE));
  }

  /** 1-indexed first row on the current page — feeds the "1–5 of 12"
   *  label next to the pagination controls. */
  get pageStart(): number {
    if (this.filteredRows.length === 0) return 0;
    return (this.currentPage - 1) * this.PAGE_SIZE + 1;
  }

  get pageEnd(): number {
    return Math.min(this.filteredRows.length, this.currentPage * this.PAGE_SIZE);
  }

  get isFiltered(): boolean {
    return !!this.searchQuery.trim() || this.typeFilter !== 'all';
  }

  nextPage(): void {
    if (this.currentPage < this.totalPages) this.currentPage++;
  }

  prevPage(): void {
    if (this.currentPage > 1) this.currentPage--;
  }

  /** Reset pagination on filter change so a narrower search doesn't
   *  strand the student on an empty tail page. */
  onFilterChange(): void {
    this.currentPage = 1;
  }

  clearFilters(): void {
    this.searchQuery = '';
    this.typeFilter = 'all';
    this.onFilterChange();
  }

  openDetails(row: MyAssessmentRow): void {
    this.opened = row;
    if (this.dialogRef) return;
    this.dialogRef = this.dialog.open(this.detailTpl, {
      width: '560px', maxWidth: '94vw', panelClass: 'nv-dialog-panel', autoFocus: false,
    });
    this.dialogRef.afterClosed().subscribe(() => {
      this.dialogRef = null;
      this.opened = null;
    });
  }

  closeDetails(): void {
    if (this.dialogRef) this.dialogRef.close();
    else this.opened = null;
  }

  /** Move the popup to the next newer (-1) or older (+1) test. */
  step(dir: -1 | 1): void {
    if (!this.opened) return;
    const i = this.rows.indexOf(this.opened);
    const next = this.rows[i + dir];
    if (next) this.opened = next;
  }

  get canGoNewer(): boolean { return !!this.opened && this.rows.indexOf(this.opened) > 0; }
  get canGoOlder(): boolean { return !!this.opened && this.rows.indexOf(this.opened) < this.rows.length - 1; }

  // ── Numbers for one test ──────────────────────────────────────────────

  /** Look up the mark row for a given subject on an assessment. */
  markFor(row: MyAssessmentRow, subjectId: string): number | null {
    const m = row.myMarks?.find((x) => x.subjectId === subjectId);
    return m?.marksObtained ?? null;
  }

  remarkFor(row: MyAssessmentRow, subjectId: string): string {
    return row.myMarks?.find((x) => x.subjectId === subjectId)?.remark?.trim() || '';
  }

  totalObtained(row: MyAssessmentRow): number {
    let sum = 0;
    for (const m of (row.myMarks || [])) {
      if (typeof m.marksObtained === 'number') sum += m.marksObtained;
    }
    return sum;
  }

  totalMax(row: MyAssessmentRow): number {
    return (row.subjects || []).reduce((s, x) => s + (x.maxMarks || 0), 0);
  }

  /** Same % as before: marks so far out of the full test total. */
  percentage(row: MyAssessmentRow): number {
    const max = this.totalMax(row);
    if (max <= 0) return 0;
    return Math.round((this.totalObtained(row) / max) * 1000) / 10;
  }

  hasMarks(row: MyAssessmentRow): boolean {
    return (row.myMarks || []).some(m => typeof m.marksObtained === 'number');
  }

  /** Subjects on the test that have no mark yet. */
  pendingCount(row: MyAssessmentRow): number {
    return (row.subjects || []).filter(s => this.markFor(row, s.subjectId) === null).length;
  }

  subjectPct(row: MyAssessmentRow, s: { subjectId: string; maxMarks: number }): number {
    const got = this.markFor(row, s.subjectId);
    return got === null || !s.maxMarks ? 0 : Math.round((got / s.maxMarks) * 1000) / 10;
  }

  toneOf(row: MyAssessmentRow): Tone {
    return this.hasMarks(row) ? toneFor(this.percentage(row)) : 'none';
  }

  toneFor(p: number): Tone {
    return toneFor(p);
  }

  toneLabel(tone: Tone): string {
    return { good: 'Doing well', watch: 'Can do better', low: 'Needs attention', none: 'Not marked yet' }[tone];
  }

  /** Gold / silver / bronze for the top three, plain after that. */
  medalOf(rank: number | null): Medal {
    return rank === 1 ? 'gold' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : 'plain';
  }

  /** Same test list, split by month for the timeline. */
  get visibleGroups(): { label: string; rows: MyAssessmentRow[] }[] {
    const out: { label: string; rows: MyAssessmentRow[] }[] = [];
    for (const r of this.visibleRows) {
      const d = localDate(r.testDate);
      const label = d ? d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) : 'No date';
      const last = out[out.length - 1];
      if (last && last.label === label) last.rows.push(r);
      else out.push({ label, rows: [r] });
    }
    return out;
  }

  trackGroup = (_: number, g: { label: string }) => g.label;
  trackRow = (_: number, r: MyAssessmentRow) => r.assessmentId;

  /** "79 out of 100 · Rank 1 of 2 students" for screen readers and tips. */
  rowLabel(row: MyAssessmentRow): string {
    if (!this.hasMarks(row)) return `${row.name}: not marked yet`;
    const rank = row.myRank !== null ? `, rank ${row.myRank}${row.rankedCount ? ' of ' + row.rankedCount : ''}` : '';
    return `${row.name}: ${this.totalObtained(row)} out of ${this.totalMax(row)}, ${this.percentage(row)}%${rank}`;
  }

  /** The marked test before this one (older), for "up / down" chips. */
  previousOf(row: MyAssessmentRow): MyAssessmentRow | null {
    const i = this.marked.indexOf(row);
    return i >= 0 ? this.marked[i + 1] || null : null;
  }

  changeFrom(row: MyAssessmentRow): number | null {
    const prev = this.previousOf(row);
    if (!prev || !this.hasMarks(row)) return null;
    return round1(this.percentage(row) - this.percentage(prev));
  }

  dateParts(iso: string): { day: string; month: string } {
    const d = localDate(iso);
    if (!d) return { day: '–', month: '' };
    return { day: String(d.getDate()), month: d.toLocaleDateString('en-IN', { month: 'short' }).toUpperCase() };
  }

  formatDate(d: string): string {
    const date = localDate(d);
    if (!date) return '';
    return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  /** The latest test that has marks: drives the banner. */
  get hero(): MyAssessmentRow | null {
    return this.marked[0] || null;
  }

  /** Places moved since the ranked test before the latest (+ = up). */
  get rankChange(): number | null {
    const h = this.hero;
    if (!h || h.myRank === null) return null;
    const prev = this.marked.slice(this.marked.indexOf(h) + 1).find(r => r.myRank !== null);
    return prev ? prev.myRank! - h.myRank : null;
  }

  /** One plain line under the medal. */
  get heroLine(): string {
    const h = this.hero;
    if (!h) return '';
    if (h.myRank === null) return `You scored ${this.totalObtained(h)} out of ${this.totalMax(h)}.`;
    const of = h.rankedCount > 1 ? ` of ${h.rankedCount} students` : '';
    const main = h.myRank === 1 ? `You came first${of}!` : `You are rank ${h.myRank}${of}.`;
    const c = this.rankChange;
    if (!c) return main;
    return `${main} ${c > 0 ? 'Up' : 'Down'} ${Math.abs(c)} ${Math.abs(c) === 1 ? 'place' : 'places'} from your last test.`;
  }

  // ── Build the summary once ────────────────────────────────────────────

  private build(): void {
    // The summary (banner, average, chart, notes) uses fully marked tests,
    // so a test still being marked can't look like a sudden drop. If no
    // test is complete yet, use whatever has marks.
    const withMarks = this.rows.filter(r => this.hasMarks(r));
    const complete = withMarks.filter(r => this.pendingCount(r) === 0);
    this.marked = complete.length ? complete : withMarks;
    // Rank journey: rank 1 at the top. y stays between 20 and 76 so the
    // rank labels above the points and the dates below have room.
    const ranked = this.marked.filter(r => r.myRank !== null && r.myRank > 0).slice(0, 10).reverse();
    const n = ranked.length;
    this.journeyMax = Math.max(2, ...ranked.map(r => r.myRank!));
    this.journey = ranked.map((row, i) => ({
      row,
      rank: row.myRank!,
      x: n === 1 ? 50 : 6 + (i / (n - 1)) * 88,
      y: 20 + ((row.myRank! - 1) / (this.journeyMax - 1)) * 56,
    }));
    this.journeyLine = this.journey.map(p => `${round1(p.x)},${round1(p.y)}`).join(' ');
    this.journeyArea = n > 1
      ? `M${round1(this.journey[0].x)},100 L${this.journeyLine.split(' ').join(' L')} L${round1(this.journey[n - 1].x)},100 Z`
      : '';
    this.firstPlaces = this.marked.filter(r => r.myRank === 1).length;
    this.avgPct = this.marked.length
      ? round1(this.marked.reduce((s, r) => s + this.percentage(r), 0) / this.marked.length)
      : 0;
    const ranks = this.marked.map(r => r.myRank).filter((r): r is number => r !== null && r > 0);
    this.bestRank = ranks.length ? Math.min(...ranks) : null;

    // Subject averages: marks / max over every test the subject was marked in.
    const agg = new Map<string, { name: string; got: number; max: number; tests: number }>();
    for (const r of this.marked) {
      for (const s of r.subjects || []) {
        const got = this.markFor(r, s.subjectId);
        if (got === null || !s.maxMarks) continue;
        const a = agg.get(s.subjectId) || { name: s.subjectName || 'Subject', got: 0, max: 0, tests: 0 };
        a.got += got; a.max += s.maxMarks; a.tests++;
        agg.set(s.subjectId, a);
      }
    }
    this.subjectStats = [...agg.entries()]
      .map(([subjectId, a]) => {
        const pct = round1((a.got / a.max) * 100);
        return { subjectId, name: a.name, pct, tests: a.tests, tone: toneFor(pct) };
      })
      .sort((a, b) => b.pct - a.pct);

    this.insights = this.buildInsights();
  }

  get bestSubject(): SubjectStat | null {
    return this.subjectStats.length > 1 ? this.subjectStats[0] : null;
  }

  get weakSubject(): SubjectStat | null {
    const n = this.subjectStats.length;
    // Only when it is clearly behind the best subject (same 10-point rule
    // as the "What we noticed" note), so 85% vs 88% isn't flagged.
    return n > 1 && this.subjectStats[0].pct - this.subjectStats[n - 1].pct >= 10 ? this.subjectStats[n - 1] : null;
  }

  get heroTrend(): { text: string; up: boolean } | null {
    const h = this.hero;
    const diff = h ? this.changeFrom(h) : null;
    if (diff === null) return null;
    if (!diff) return { text: 'Same as last test', up: true };
    return { text: `${diff > 0 ? '+' : ''}${diff}% from last test`, up: diff > 0 };
  }

  /** Plain-language notes, all from this student's own results. */
  private buildInsights(): Insight[] {
    const out: Insight[] = [];
    const [last, prev] = this.marked;
    if (last && prev) {
      const diff = round1(this.percentage(last) - this.percentage(prev));
      if (diff >= 5) {
        out.push({ icon: 'trending_up', tone: 'good', text: `Up from ${Math.round(this.percentage(prev))}% in ${prev.name} to ${Math.round(this.percentage(last))}% in ${last.name}.` });
      } else if (diff <= -5) {
        out.push({ icon: 'trending_down', tone: 'watch', text: `Down from ${Math.round(this.percentage(prev))}% in ${prev.name} to ${Math.round(this.percentage(last))}% in ${last.name}.` });
      }
      if (last.myRank !== null && prev.myRank !== null && last.myRank !== prev.myRank) {
        out.push(last.myRank < prev.myRank
          ? { icon: 'military_tech', tone: 'good', text: `Rank moved up from ${prev.myRank} to ${last.myRank}.` }
          : { icon: 'south', tone: 'watch', text: `Rank moved down from ${prev.myRank} to ${last.myRank}.` });
      }
    }

    const firsts = this.marked.filter(r => r.myRank === 1);
    if (firsts.length === 1) out.push({ icon: 'emoji_events', tone: 'good', text: `Came first in ${firsts[0].name}!` });
    else if (firsts.length > 1) out.push({ icon: 'emoji_events', tone: 'good', text: `Came first in ${firsts.length} tests!` });

    const weak = this.weakSubject;
    if (weak && this.subjectStats[0].pct - weak.pct >= 10) {
      out.push({ icon: 'menu_book', tone: 'watch', text: `Practise more ${weak.name}: ${Math.round(weak.pct)}% on average across ${weak.tests} ${weak.tests === 1 ? 'test' : 'tests'}.` });
    }

    const waiting = this.rows.filter(r => !this.marked.includes(r));
    if (waiting.length === 1) {
      const w = waiting[0];
      out.push({ icon: 'hourglass_top', tone: 'info', text: this.hasMarks(w)
        ? `${w.name} is still being marked (${this.pendingCount(w)} ${this.pendingCount(w) === 1 ? 'subject' : 'subjects'} left).`
        : `Marks for ${w.name} are not entered yet.` });
    } else if (waiting.length > 1) {
      out.push({ icon: 'hourglass_top', tone: 'info', text: `${waiting.length} tests are still being marked.` });
    }

    if (!out.length && this.marked.length) {
      out.push(this.avgPct >= 70
        ? { icon: 'verified', tone: 'good', text: 'Strong and steady results. Keep it up!' }
        : { icon: 'tips_and_updates', tone: 'info', text: 'Each practice test is a chance to improve. Review the mistakes after every test.' });
    }
    return out.slice(0, 5);
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────

function toneFor(p: number): Tone {
  if (p >= 70) return 'good';
  if (p >= 40) return 'watch';
  return 'low';
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** "2026-12-26" (or an ISO time) as a local date, so the day never shifts. */
function localDate(v: string): Date | null {
  if (!v) return null;
  const [y, m, d] = String(v).slice(0, 10).split('-').map(Number);
  if (!y) return null;
  return new Date(y, (m || 1) - 1, d || 1);
}
