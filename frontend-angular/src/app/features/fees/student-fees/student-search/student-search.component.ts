import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { of, Subject } from 'rxjs';
import { catchError, debounceTime, map, switchMap } from 'rxjs/operators';
import { ApiService } from '../../../../core/services/api.service';
import { SchoolClass, Student } from '../../../../core/models';

/** Finds a student anywhere in the academic year by name, parent, admission or roll number. */
@Component({
  selector: 'app-student-search',
  standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule, MatAutocompleteModule],
  templateUrl: './student-search.component.html',
  styleUrl: './student-search.component.scss',
})
export class StudentSearchComponent {
  @Input({ required: true }) academicYearId = '';
  @Input() classes: SchoolClass[] = [];
  @Output() picked = new EventEmitter<Student>();

  query = '';
  /** Null until a search for the current text has finished. */
  results: Student[] | null = null;
  readonly blank = () => '';

  private queries = new Subject<string>();

  constructor(private api: ApiService) {
    this.queries.pipe(
      debounceTime(250),
      switchMap(query => query.length < 2 ? of(null) : this.api
        .getStudents(0, 15, { academicYearId: this.academicYearId, search: query })
        .pipe(map(res => res.data?.content ?? []), catchError(() => of([])))),
      takeUntilDestroyed(),
    ).subscribe(results => this.results = results);
  }

  onQuery(value: string | Student): void {
    if (typeof value !== 'string') return; // the picked option passes through here too
    this.query = value;
    this.results = null;
    this.queries.next(value.trim());
  }

  pick(student: Student): void {
    this.query = '';
    this.results = null;
    this.picked.emit(student);
  }

  nameOf(s: Student): string { return `${s.firstName || ''} ${s.lastName || ''}`.trim() || s.admissionNumber; }

  placeOf(s: Student): string {
    const cls = this.classes.find(c => c.classId === s.classId);
    const section = cls?.sections?.find(x => x.sectionId === s.sectionId)?.name;
    return [cls?.name, section].filter(Boolean).join(' – ');
  }
}
