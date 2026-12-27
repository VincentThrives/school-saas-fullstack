import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { MatCardModule } from '@angular/material/card';
import { MatSelectModule } from '@angular/material/select';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatChipsModule } from '@angular/material/chips';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { DragScrollDirective } from '../../../shared/directives/drag-scroll.directive';
import { StudentTimetableComponent } from '../student-timetable/student-timetable.component';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { SubjectService } from '../../../core/services/subject.service';
import {
  SchoolClass,
  AcademicYear,
  Timetable,
  TimetableDaySchedule,
  TimetablePeriod,
  UserRole,
} from '../../../core/models';

@Component({
  selector: 'app-timetable-view',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatSelectModule,
    MatFormFieldModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatChipsModule,
    PageHeaderComponent,
    DragScrollDirective,
    StudentTimetableComponent,
  ],
  templateUrl: './timetable-view.component.html',
  styleUrl: './timetable-view.component.scss',
})
export class TimetableViewComponent implements OnInit {
  classes: SchoolClass[] = [];
  academicYears: AcademicYear[] = [];
  sections: { sectionId: string; name: string }[] = [];

  selectedClassId = '';
  selectedSectionId = '';
  selectedAcademicYearId = '';

  timetable: Timetable | null = null;
  isLoading = false;
  isTeacherView = false;
  isStudentView = false;
  teacherTimetables: Timetable[] = [];
  /** Goes up when subject or teacher names arrive, so the student view redraws with them. */
  namesVersion = 0;
  /** False until the first timetable request has been made, so students see a spinner, not "not ready". */
  timetableAsked = false;

  days: string[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  constructor(
    private api: ApiService,
    private auth: AuthService,
    private subjectService: SubjectService,
    private route: ActivatedRoute,
  ) {}

  ngOnInit(): void {
    const role = this.auth.currentUser?.role;
    this.isTeacherView = role === UserRole.TEACHER;
    this.isStudentView = role === UserRole.STUDENT;

    this.api.getClasses().subscribe((res) => {
      this.classes = res.data || [];

      // Check for query params after classes are loaded
      this.route.queryParams.subscribe((params) => {
        if (params['classId'] && params['sectionId'] && params['academicYearId']) {
          this.selectedClassId = params['classId'];
          this.selectedSectionId = params['sectionId'];
          this.selectedAcademicYearId = params['academicYearId'];
          this.onClassChange();
          this.loadTimetable();
        } else {
          this.timetableAsked = true;
        }
      });
    });
    this.api.getAcademicYears().subscribe((res) => {
      this.academicYears = res.data || [];
      const current = this.academicYears.find((ay) => ay.current);
      if (current) {
        this.selectedAcademicYearId = current.academicYearId;
      }
    });
  }

  get selectedClassName(): string {
    return this.classes.find(c => c.classId === this.selectedClassId)?.name || '';
  }

  get selectedSectionName(): string {
    return this.sections.find(s => s.sectionId === this.selectedSectionId)?.name || '';
  }

  get selectedYearLabel(): string {
    return this.academicYears.find(y => y.academicYearId === this.selectedAcademicYearId)?.label || '';
  }

  onClassChange(resetSection = false): void {
    const cls = this.classes.find((c) => c.classId === this.selectedClassId);
    this.sections = cls?.sections || [];
    if (resetSection) {
      this.selectedSectionId = '';
      this.timetable = null;
    }
    if (!this.selectedSectionId && this.sections.length === 1) {
      this.selectedSectionId = this.sections[0].sectionId;
    }
    if (this.selectedSectionId && this.selectedAcademicYearId) {
      this.onSelectionChange();
    }
  }

  onSelectionChange(): void {
    if (this.selectedClassId && this.selectedSectionId && this.selectedAcademicYearId) {
      this.loadTimetable();
    }
  }

  loadTimetable(): void {
    if (!this.selectedClassId || !this.selectedSectionId || !this.selectedAcademicYearId) return;
    this.timetableAsked = true;
    this.isLoading = true;
    this.api.getTimetable(this.selectedClassId, this.selectedSectionId, this.selectedAcademicYearId).subscribe({
      next: (res) => {
        this.timetable = res.data || null;
        // Resolve names if not stored
        if (this.timetable) {
          const cls = this.classes.find(c => c.classId === this.selectedClassId);
          const sec = cls?.sections?.find(s => s.sectionId === this.selectedSectionId);
          if (!this.timetable.className) this.timetable.className = cls?.name || '';
          if (!this.timetable.sectionName) this.timetable.sectionName = sec?.name || '';

          // Resolve subject/teacher names in periods
          this.resolveNamesInSchedule();
        }
        this.isLoading = false;
      },
      error: () => {
        this.timetable = null;
        this.isLoading = false;
      },
    });
  }

  private resolveNamesInSchedule(): void {
    if (!this.timetable?.schedule) return;

    // Collect unique subjectIds that need name resolution
    const subjectIds = new Set<string>();
    this.timetable.schedule.forEach(day => {
      day.periods?.forEach(p => {
        if (p.subjectId && !p.subjectName) subjectIds.add(p.subjectId);
      });
    });

    // Fetch subject names
    if (subjectIds.size > 0) {
      this.subjectService.getSubjectsByIds(Array.from(subjectIds)).subscribe({
        next: (subjects) => {
          const nameMap: Record<string, string> = {};
          subjects.forEach(s => { nameMap[s.subjectId] = s.name; });
          this.timetable!.schedule.forEach(day => {
            day.periods?.forEach(p => {
              if (p.subjectId && !p.subjectName && nameMap[p.subjectId]) {
                p.subjectName = nameMap[p.subjectId];
              }
            });
          });
          this.namesVersion++;
        },
      });
    }

    // Fetch teacher names for periods missing teacherName
    const teacherIds = new Set<string>();
    this.timetable.schedule.forEach(day => {
      day.periods?.forEach(p => {
        if (p.teacherId && !p.teacherName) teacherIds.add(p.teacherId);
      });
    });

    if (teacherIds.size > 0) {
      this.api.getTeachers(0, 200).subscribe({
        next: (res) => {
          const teachers = res.data?.content || [];
          const tMap: Record<string, string> = {};
          teachers.forEach((t: any) => {
            tMap[t.teacherId] = t.firstName ? `${t.firstName} ${t.lastName || ''}`.trim() : t.employeeId || t.teacherId;
          });
          this.timetable!.schedule.forEach(day => {
            day.periods?.forEach(p => {
              if (p.teacherId && !p.teacherName && tMap[p.teacherId]) {
                p.teacherName = tMap[p.teacherId];
              }
            });
          });
          this.namesVersion++;
        },
      });
    }
  }

  getMaxPeriods(): number {
    if (!this.timetable?.schedule || this.timetable.schedule.length === 0) return 0;
    // Use the highest periodNumber seen across all days, not the
    // periods[] array length. Parallel electives store duplicate
    // periodNumber rows under one slot, so array length over-counts.
    let max = 0;
    for (const d of this.timetable.schedule) {
      for (const p of (d.periods || [])) {
        if (p && p.periodNumber > max) max = p.periodNumber;
      }
    }
    return max;
  }

  getDaySchedule(day: string): TimetableDaySchedule | undefined {
    return this.timetable?.schedule?.find((d) => d.dayOfWeek === day);
  }

  getPeriod(day: string, periodIndex: number): TimetablePeriod | undefined {
    const daySchedule = this.getDaySchedule(day);
    return daySchedule?.periods?.find((p) => p.periodNumber === periodIndex + 1);
  }

  /** Every period entry for this slot — primary + any parallel
   *  electives. The view stacks them in one cell so the admin sees
   *  "Sanskrit / Hindi" side by side for the Monday 1st-period
   *  elective. Single-subject slots return one entry. */
  getPeriods(day: string, periodIndex: number): TimetablePeriod[] {
    const daySchedule = this.getDaySchedule(day);
    if (!daySchedule?.periods) return [];
    return daySchedule.periods.filter((p) => p && p.periodNumber === periodIndex + 1);
  }

  /**
   * Where does the lunch row sit? Reads {@code periodsBeforeLunch} off
   * the saved {@link ScheduleConfig} so a timetable built with "lunch
   * after period 3" renders the break in the right slot — instead of
   * the legacy hardcoded position after period 4 that ignored what the
   * schedule actually configured.
   *
   * <p>Backwards-compatible: a timetable without scheduleConfig (older
   * docs) falls through to the legacy "after period 4" behaviour so
   * nothing rendered before this change shifts under the school's feet.
   * {@code periodsBeforeLunch === 0} means no lunch row at all
   * (KG / half-day schools), in which case we never report a lunch row.</p>
   */
  isLunchBreak(periodIndex: number): boolean {
    // Merged lunch row renders only when every displayed day shares
    // the same lunch position AND times. If any day overrides its
    // lunch to a different position/time, each day's own lunch is
    // shown as an inline chip via dayLunchChip instead.
    if (!this.uniformLunch) return false;
    const n = this.timetable?.scheduleConfig?.periodsBeforeLunch;
    if (n === 0) return false;
    if (typeof n === 'number' && n > 0) return periodIndex === n;
    return periodIndex === 4;
  }

  /** Effective lunch config for a given day — reads
   *  scheduleConfig.perDayOverrides first, falls back to the outer
   *  scheduleConfig. Returns null when the day has no lunch break
   *  (periodsBeforeLunch === 0). */
  private lunchForDay(day: string): { after: number; start: string; end: string } | null {
    const cfg = this.timetable?.scheduleConfig;
    if (!cfg) return { after: 4, start: '11:00', end: '11:30' };
    const key = (day || '').toUpperCase();
    const ov = cfg.perDayOverrides?.[key];
    const after = ov?.periodsBeforeLunch ?? cfg.periodsBeforeLunch ?? 4;
    if (after === 0) return null;
    return {
      after,
      start: this.normTime(ov?.lunchStart) || this.normTime(cfg.lunchStart) || '11:00',
      end: this.normTime(ov?.lunchEnd) || this.normTime(cfg.lunchEnd) || '11:30',
    };
  }

  /** True when every day in the timetable shares the exact same lunch
   *  position + start + end. When true, the view renders one merged
   *  lunch row across all columns. Otherwise, per-day inline lunch
   *  chips are used instead.
   *
   *  Implementation: uniform iff no per-day overrides are declared OR
   *  every declared override resolves to the same (after, start, end)
   *  as the main config. Straightforward equality — avoids the earlier
   *  hidden-mismatch case where all lookups returned equivalent objects
   *  but a null-safety branch skewed the compare. */
  get uniformLunch(): boolean {
    const cfg = this.timetable?.scheduleConfig;
    if (!cfg?.perDayOverrides) return true;
    const keys = Object.keys(cfg.perDayOverrides);
    if (keys.length === 0) return true;
    const mainAfter = Number(cfg.periodsBeforeLunch ?? 4);
    const mainStart = this.normTime(cfg.lunchStart) || '11:00';
    const mainEnd = this.normTime(cfg.lunchEnd) || '11:30';
    for (const key of keys) {
      const ov = cfg.perDayOverrides[key];
      if (!ov) continue;
      const after = Number(ov.periodsBeforeLunch ?? mainAfter);
      // "No lunch" on some days doesn't break uniformity for the days
      // that DO have lunch. Saturday running lunch-free while Mon–Fri
      // all share 11:00–11:30 after period 4 → still merge the row for
      // the days that share it. The Saturday cell in the merged row is
      // fine to skip since Sat's shorter schedule already leaves blanks
      // beyond its period count.
      if (after === 0) continue;
      const start = this.normTime(ov.lunchStart) || mainStart;
      const end = this.normTime(ov.lunchEnd) || mainEnd;
      if (after !== mainAfter || start !== mainStart || end !== mainEnd) {
        return false;
      }
    }
    return true;
  }

  /** Normalize a "HH:mm" or "HH:mm:ss" string to "HH:mm" so we compare
   *  apples-to-apples. Mongo can round-trip a stored "11:00" back as
   *  "11:00:00" via jackson-based deserialization in some configs, which
   *  would flip the uniform-lunch check even when values look identical. */
  private normTime(t: string | undefined | null): string {
    if (!t) return '';
    return t.length >= 5 ? t.substring(0, 5) : t;
  }

  /** True when this day has a per-day override recorded on the timetable.
   *  Used by the template to render each override day's OWN start/end
   *  time inline on its period cards — otherwise a Saturday running
   *  10:00–11:00 would appear to run on Monday's clock (the shared
   *  Time column only reflects the first day's period). */
  hasDayOverride(day: string): boolean {
    const cfg = this.timetable?.scheduleConfig;
    if (!cfg?.perDayOverrides) return false;
    return !!cfg.perDayOverrides[(day || '').toUpperCase()];
  }

  /** For a given day + row index, if that row is this day's "first
   *  post-lunch period", return the lunch window string ("10:30–10:45")
   *  so the template can render an inline chip. Returns '' when the
   *  lunch is uniform (merged row handles it) or the row isn't a
   *  post-lunch boundary for this day. */
  dayLunchChip(day: string, periodIndex: number): string {
    // Only fires when the lunch is non-uniform across days — otherwise
    // the merged row handles it. Returns the day's lunch window at
    // that day's own lunch position.
    if (this.uniformLunch) return '';
    const l = this.lunchForDay(day);
    if (!l) return '';
    if (periodIndex !== l.after) return '';
    return `${this.formatTime(l.start)} – ${this.formatTime(l.end)}`;
  }

  /**
   * Format a "HH:mm" string honouring the timetable's
   * {@code displayTimeFormat}. 12-hour ("1:00 PM") by default to match
   * what Indian school parents expect; 24-hour ("13:00") if explicitly
   * configured. Used by the period header, lunch row, and PDF export so
   * every time on the page reads consistently.
   */
  formatTime(value: string | undefined | null): string {
    if (!value) return '';
    if (this.timetable?.scheduleConfig?.displayTimeFormat === 'h24') return value;
    const [h, m] = value.split(':').map(Number);
    if (isNaN(h) || isNaN(m)) return value;
    const period = h >= 12 ? 'PM' : 'AM';
    const hour12 = h % 12 === 0 ? 12 : h % 12;
    return `${hour12}:${String(m).padStart(2, '0')} ${period}`;
  }

  /** Lunch window string for the lunch row label, e.g. "11:00 AM – 11:30 AM".
   *  Returns '' when no lunch is configured. */
  get lunchWindowLabel(): string {
    const cfg = this.timetable?.scheduleConfig;
    if (!cfg?.lunchStart || !cfg?.lunchEnd) return '';
    return `${this.formatTime(cfg.lunchStart)} – ${this.formatTime(cfg.lunchEnd)}`;
  }

  isCurrentPeriod(day: string, periodIndex: number): boolean {
    const now = new Date();
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const currentDay = dayNames[now.getDay()];
    if (currentDay !== day) return false;

    const period = this.getPeriod(day, periodIndex);
    if (!period) return false;

    const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    return currentTime >= period.startTime && currentTime <= period.endTime;
  }

  getSubjectName(subjectId: string): string {
    return this.subjectService.getSubjectName(subjectId);
  }

  getSubjectColor(subjectId: string): string {
    const colors: Record<string, string> = {
      math: '#E3F2FD', science: '#E8F5E9', english: '#FFF3E0',
      hindi: '#FCE4EC', kannada: '#FFF9C4', tamil: '#E0F7FA',
      telugu: '#F1F8E9', marathi: '#FCE4EC', sanskrit: '#EDE7F6',
      social: '#F3E5F5', history: '#EFEBE9', geography: '#E0F2F1',
      physics: '#E8EAF6', chemistry: '#FFF8E1', biology: '#E0F2F1',
      computer: '#E0F7FA', evs: '#F1F8E9', art: '#F9FBE7',
      music: '#EDE7F6', pe: '#FBE9E7', moral: '#FFF3E0',
    };
    return colors[subjectId] || '#F5F5F5';
  }

  getSubjectBorderColor(subjectId: string): string {
    const colors: Record<string, string> = {
      math: '#1565C0', science: '#2E7D32', english: '#E65100',
      hindi: '#C62828', kannada: '#F9A825', tamil: '#00838F',
      telugu: '#33691E', marathi: '#AD1457', sanskrit: '#4527A0',
      social: '#6A1B9A', history: '#4E342E', geography: '#00695C',
      physics: '#283593', chemistry: '#F9A825', biology: '#00695C',
      computer: '#00838F', evs: '#558B2F', art: '#827717',
      music: '#4527A0', pe: '#BF360C', moral: '#E65100',
    };
    return colors[subjectId] || '#9E9E9E';
  }

  printTimetable(): void {
    window.print();
  }

  downloadTimetable(): void {
    // Create a printable version and trigger download as PDF via browser print
    const printContent = document.querySelector('.timetable-grid');
    if (!printContent) {
      window.print();
      return;
    }

    const win = window.open('', '_blank');
    if (!win) return;

    const className = this.classes.find(c => c.classId === this.selectedClassId)?.name || '';
    const sectionName = this.sections.find(s => s.sectionId === this.selectedSectionId)?.name || '';

    win.document.write(`
      <html>
      <head>
        <title>Timetable - ${className} ${sectionName}</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 20px; }
          h1 { text-align: center; color: #D4A843; margin-bottom: 5px; }
          h3 { text-align: center; color: #666; margin-top: 0; }
          table { width: 100%; border-collapse: collapse; margin-top: 20px; }
          th { background: #D4A843; color: white; padding: 10px; text-align: center; }
          td { border: 1px solid #ddd; padding: 8px; text-align: center; vertical-align: top; font-size: 12px; }
          .subject { font-weight: bold; }
          .teacher { color: #666; font-size: 11px; }
          .room { color: #999; font-size: 10px; }
          .time { font-size: 10px; color: #888; }
        </style>
      </head>
      <body>
        <h1>Timetable</h1>
        <h3>${className} - ${sectionName}</h3>
        <table>
          <thead>
            <tr>
              <th>Period</th>
              <th>Time</th>
    `);

    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    days.forEach(d => win.document.write(`<th>${d}</th>`));
    win.document.write('</tr></thead><tbody>');

    if (this.timetable?.schedule) {
      const maxPeriods = Math.max(...this.timetable.schedule.map(d => d.periods?.length || 0));
      for (let p = 0; p < maxPeriods; p++) {
        // Lunch break row — honours the configured periodsBeforeLunch.
        // Without this the printed PDF would always insert lunch after
        // period 4 regardless of what the school actually scheduled.
        if (this.isLunchBreak(p)) {
          const lunchLabel = this.lunchWindowLabel
              ? `Lunch Break · ${this.lunchWindowLabel}`
              : 'Lunch Break';
          win.document.write(
            `<tr><td colspan="${days.length + 2}" style="background:#FFF8E1;font-weight:600;text-align:center;padding:8px;">${lunchLabel}</td></tr>`
          );
        }
        win.document.write('<tr>');
        win.document.write(`<td><strong>${p + 1}</strong></td>`);

        const firstDay = this.timetable.schedule[0]?.periods?.[p];
        const startStr = this.formatTime(firstDay?.startTime);
        const endStr = this.formatTime(firstDay?.endTime);
        win.document.write(`<td class="time">${startStr} - ${endStr}</td>`);

        days.forEach(day => {
          const daySchedule = this.timetable?.schedule?.find(d => d.dayOfWeek === day);
          const period = daySchedule?.periods?.[p];
          if (period?.subjectId) {
            const subName = this.getSubjectName(period.subjectId);
            win.document.write(`<td><div class="subject">${subName}</div><div class="teacher">${period.teacherName || period.teacherId || ''}</div><div class="room">${period.roomNumber || ''}</div></td>`);
          } else if (period?.activityLabel) {
            // Activity slot — label only, no teacher, no subject.
            win.document.write(`<td><div class="subject">${period.activityLabel}</div><div class="teacher">Activity</div></td>`);
          } else {
            win.document.write('<td>-</td>');
          }
        });
        win.document.write('</tr>');
      }
    }

    win.document.write('</tbody></table></body></html>');
    win.document.close();
    win.print();
  }
}
