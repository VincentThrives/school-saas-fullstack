import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ApiService } from '../../../core/services/api.service';
import { MyClassStudentsResponse, MyClassStudentsClass, Student } from '../../../core/models';
import {
  Gender, ageOn, birthdayText, dayText, daysToBirthday, genderOf, genderText, hueFor, parseDate, phoneHref,
} from '../student-format';

type GenderFilter = 'all' | 'm' | 'f' | 'o';

/** A student with the bits the page shows worked out once. */
interface Row {
  s: Student;
  name: string;
  initial: string;
  roll: string;
  gender: Gender;
  genderText: string;
  dob: string;
  age: number | null;
  /** Days until the next birthday (0 = today), or -1 without a date of birth. */
  bdayIn: number;
  hue: string;
  /** Lower-case text the search box looks in. */
  hay: string;
}

@Component({
  selector: 'app-my-students',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './my-students.component.html',
  styleUrl: './my-students.component.scss',
})
export class MyStudentsComponent implements OnInit {
  isLoading = true;
  response: MyClassStudentsResponse | null = null;

  /** Index into response.classes when the teacher has more than one. */
  selectedClassIndex = 0;
  searchQuery = '';
  genderFilter: GenderFilter = 'all';

  /** Rows per class, worked out once. */
  private rowsByClass = new Map<MyClassStudentsClass, Row[]>();

  constructor(
    private api: ApiService,
    private route: ActivatedRoute,
    private router: Router,
  ) {}

  ngOnInit(): void {
    this.api.getMyClassStudents().subscribe({
      next: (res) => {
        this.response = res?.data || { classTeacher: false, classes: [] };
        // Come back to the class that was open (?section=… in the address).
        const want = this.route.snapshot.queryParamMap.get('section');
        const i = want ? (this.response.classes || []).findIndex(c => classKey(c) === want) : -1;
        if (i > 0) this.selectedClassIndex = i;
        this.isLoading = false;
      },
      error: () => {
        this.response = { classTeacher: false, reason: 'NO_PROFILE', classes: [] };
        this.isLoading = false;
      },
    });
  }

  get hasClasses(): boolean {
    return !!this.response && this.response.classTeacher && (this.response.classes || []).length > 0;
  }

  get selectedClass(): MyClassStudentsClass | null {
    if (!this.hasClasses) return null;
    const list = this.response!.classes;
    const i = Math.min(Math.max(0, this.selectedClassIndex), list.length - 1);
    return list[i] || null;
  }

  selectClass(i: number): void {
    this.selectedClassIndex = i;
    this.genderFilter = 'all';
    // Keep the class in the address, so Back from a student returns to it.
    const c = this.selectedClass;
    if (c) {
      this.router.navigate([], { relativeTo: this.route, queryParams: { section: classKey(c) }, replaceUrl: true });
    }
  }

  /** Every student of the class shown. */
  get rows(): Row[] {
    const cls = this.selectedClass;
    if (!cls) return [];
    let rows = this.rowsByClass.get(cls);
    if (!rows) {
      rows = (cls.students || []).map(s => this.toRow(s));
      this.rowsByClass.set(cls, rows);
    }
    return rows;
  }

  /** The rows after the search box and the Boys / Girls filter. */
  get filteredRows(): Row[] {
    const q = (this.searchQuery || '').trim().toLowerCase();
    return this.rows.filter(r =>
      (this.genderFilter === 'all' || r.gender === this.genderFilter) && (!q || r.hay.includes(q)));
  }

  get isFiltered(): boolean {
    return !!this.searchQuery.trim() || this.genderFilter !== 'all';
  }

  count(g: Gender): number {
    return this.rows.filter(r => r.gender === g).length;
  }

  /** Share of the class, for the boys / girls bar. */
  share(g: Gender): number {
    const total = this.rows.length;
    return total ? (this.count(g) / total) * 100 : 0;
  }

  /** Birthdays today and in the next 6 days, soonest first. */
  get birthdays(): Row[] {
    return this.rows.filter(r => r.bdayIn >= 0 && r.bdayIn <= 6).sort((a, b) => a.bdayIn - b.bdayIn);
  }

  bdayText(r: Row): string {
    return birthdayText(r.bdayIn);
  }

  classLabel(c: MyClassStudentsClass): string {
    return [c.className || 'Class', c.sectionName].filter(Boolean).join('-');
  }

  phoneHref(phone: string | undefined): string {
    return phoneHref(phone);
  }

  trackRow(_i: number, r: Row): string {
    return r.s.studentId || r.s.admissionNumber;
  }

  private toRow(s: Student): Row {
    const name = `${s.firstName || ''} ${s.lastName || ''}`.trim() || s.admissionNumber || '—';
    const g = genderOf(s.gender);
    const born = parseDate(s.dateOfBirth);
    return {
      s,
      name,
      initial: (s.firstName || s.admissionNumber || '?').charAt(0).toUpperCase(),
      roll: s.rollNumber || s.admissionNumber || '-',
      gender: g,
      genderText: genderText(s.gender),
      dob: dayText(born),
      age: born ? ageOn(born) : null,
      bdayIn: born ? daysToBirthday(born) : -1,
      hue: hueFor(name),
      hay: `${name} ${s.admissionNumber || ''} ${s.rollNumber || ''}`.toLowerCase(),
    };
  }
}

/** The id a class is remembered by: its section, or the class without sections. */
function classKey(c: MyClassStudentsClass): string {
  return c.sectionId || c.classId;
}
