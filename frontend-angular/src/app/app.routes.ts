import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';
import { roleGuard } from './core/guards/role.guard';
import { featureGuard } from './core/guards/feature.guard';
import { smsFeatureGuard } from './core/guards/sms-feature.guard';
import { UserRole } from './core/models';

export const routes: Routes = [
  // ── Public Auth Routes ──────────────────────────────────
  {
    path: 'login',
    loadComponent: () =>
      import('./features/auth/school-id/school-id.component').then(m => m.SchoolIdComponent),
  },
  {
    path: 'login/credentials',
    loadComponent: () =>
      import('./features/auth/login/login.component').then(m => m.LoginComponent),
  },
  {
    path: 'superadmin',
    loadComponent: () =>
      import('./features/auth/super-admin-login/super-admin-login.component').then(m => m.SuperAdminLoginComponent),
  },
  {
    path: 'forgot-password',
    loadComponent: () =>
      import('./features/auth/forgot-password/forgot-password.component').then(m => m.ForgotPasswordComponent),
  },

  // ── Standalone printable Fee Receipt — auth-guarded but sits
  //    OUTSIDE the main layout so the print-view is chrome-free.
  //    Opens in a new tab from the Fee Payments row's print button. ──
  {
    path: 'fees/receipt/:ledgerId/:paymentId',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/fees/receipt/fee-receipt.component').then(m => m.FeeReceiptComponent),
  },

  // ── Protected Routes (with layout) ─────────────────────
  {
    path: '',
    loadComponent: () =>
      import('./layout/main-layout.component').then(m => m.MainLayoutComponent),
    canActivate: [authGuard],
    children: [
      // Dashboard
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/dashboard/dashboard/dashboard.component').then(m => m.DashboardComponent),
      },

      // My Profile — single route, role-aware shell delegates to the right
      // sub-component (Student / Employee / Admin). Available to every
      // authenticated user; the shell handles the empty-state for
      // SUPER_ADMIN.
      {
        path: 'profile',
        loadComponent: () =>
          import('./features/profile/profile-shell/profile-shell.component').then(m => m.ProfileShellComponent),
      },
      {
        path: 'superadmin/dashboard',
        loadComponent: () =>
          import('./features/dashboard/dashboard/dashboard.component').then(m => m.DashboardComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SUPER_ADMIN] },
      },

      // Users (SCHOOL_ADMIN only — adminOnly opts out of SCHOOL_COORDINATOR elevation)
      {
        path: 'users',
        loadComponent: () =>
          import('./features/users/users-list/users-list.component').then(m => m.UsersListComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN], adminOnly: true },
      },
      {
        path: 'users/new',
        loadComponent: () =>
          import('./features/users/user-form/user-form.component').then(m => m.UserFormComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN], adminOnly: true },
      },
      {
        path: 'users/:userId/edit',
        loadComponent: () =>
          import('./features/users/user-form/user-form.component').then(m => m.UserFormComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN], adminOnly: true },
      },

      // Students
      {
        path: 'students',
        loadComponent: () =>
          import('./features/students/students-list/students-list.component').then(m => m.StudentsListComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL, UserRole.TEACHER] },
      },
      {
        path: 'students/new',
        loadComponent: () =>
          import('./features/students/student-form/student-form.component').then(m => m.StudentFormComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL] },
      },
      {
        path: 'students/:studentId/edit',
        loadComponent: () =>
          import('./features/students/student-form/student-form.component').then(m => m.StudentFormComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL] },
      },
      {
        path: 'students/bulk-promote',
        loadComponent: () =>
          import('./features/students/bulk-promote/bulk-promote.component').then(m => m.BulkPromoteComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN], adminOnly: true },
      },

      // Employees (formerly Teachers)
      {
        path: 'employees',
        loadComponent: () =>
          import('./features/teachers/teachers-list/teachers-list.component').then(m => m.TeachersListComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL] },
      },
      {
        path: 'employees/new',
        loadComponent: () =>
          import('./features/teachers/teacher-form/teacher-form.component').then(m => m.TeacherFormComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL] },
      },
      {
        path: 'employees/:teacherId/edit',
        loadComponent: () =>
          import('./features/teachers/teacher-form/teacher-form.component').then(m => m.TeacherFormComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL] },
      },

      // Subjects (SCHOOL_ADMIN only)
      {
        path: 'subjects',
        loadComponent: () =>
          import('./features/subjects/subjects-list/subjects-list.component').then(m => m.SubjectsListComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN] },
      },

      // Classes (SCHOOL_ADMIN only)
      {
        path: 'classes',
        loadComponent: () =>
          import('./features/classes/classes-list/classes-list.component').then(m => m.ClassesListComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN] },
      },
      {
        path: 'classes/new',
        loadComponent: () =>
          import('./features/classes/class-form/class-form.component').then(m => m.ClassFormComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN] },
      },
      {
        path: 'classes/:classId/edit',
        loadComponent: () =>
          import('./features/classes/class-form/class-form.component').then(m => m.ClassFormComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN] },
      },

      // Academic Years (SCHOOL_ADMIN only)
      {
        path: 'academic-years',
        loadComponent: () =>
          import('./features/academic-years/academic-years-list/academic-years-list.component').then(m => m.AcademicYearsListComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN] },
      },

      // ── Attendance (feature-gated) ───────────────────────
      // /attendance lands on the View Attendance hub — at-a-glance grid
      // showing every (class, section) the school operates and whether
      // its day-wise roll-call is marked yet. Cards drill into
      // /attendance/mark with classId, sectionId and date prefilled
      // so admins skip the dropdown trio for daily marking.
      {
        path: 'attendance',
        loadComponent: () =>
          import('./features/attendance/view-attendance/view-attendance.component').then(m => m.ViewAttendanceComponent),
        canActivate: [featureGuard],
        data: { feature: 'attendance' },
      },
      {
        path: 'attendance/mark',
        loadComponent: () =>
          import('./features/attendance/mark-attendance/mark-attendance.component').then(m => m.MarkAttendanceComponent),
        canActivate: [featureGuard],
        data: { feature: 'attendance' },
      },
      {
        path: 'attendance/subject-wise',
        loadComponent: () =>
          import('./features/attendance/mark-subject-attendance/mark-subject-attendance.component').then(m => m.MarkSubjectAttendanceComponent),
        canActivate: [featureGuard],
        data: { feature: 'attendance' },
      },
{
        path: 'attendance/report',
        loadComponent: () =>
          import('./features/attendance/attendance-report/attendance-report.component').then(m => m.AttendanceReportComponent),
        canActivate: [featureGuard],
        data: { feature: 'attendance' },
      },
      {
        path: 'attendance/subject-report',
        loadComponent: () =>
          import('./features/attendance/subject-attendance-report/subject-attendance-report.component').then(m => m.SubjectAttendanceReportComponent),
        canActivate: [featureGuard],
        data: { feature: 'attendance' },
      },
      {
        path: 'my-attendance',
        loadComponent: () =>
          import('./features/attendance/my-attendance/my-attendance.component').then(m => m.MyAttendanceComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.STUDENT], feature: 'attendance' },
      },
      {
        path: 'my-attendance/:subjectId',
        loadComponent: () =>
          import('./features/attendance/my-subject-attendance/my-subject-attendance.component').then(m => m.MySubjectAttendanceComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.STUDENT], feature: 'attendance' },
      },
      {
        path: 'my-report-card',
        loadComponent: () =>
          import('./features/report-cards/my-report-card/my-report-card.component').then(m => m.MyReportCardComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.STUDENT], feature: 'report_cards' },
      },

      // ── Other Assessments (non-academic: CET, mock, weekly tests) ─
      // Admin-only. Stored in its own collection, unrelated to Exams /
      // ReportCards so it can't disturb the academic pipeline.
      {
        path: 'other-assessments',
        loadComponent: () =>
          import('./features/other-assessments/other-assessments-list/other-assessments-list.component')
              .then(m => m.OtherAssessmentsListComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN] },
      },
      {
        path: 'other-assessments/new',
        loadComponent: () =>
          import('./features/other-assessments/other-assessment-form/other-assessment-form.component')
              .then(m => m.OtherAssessmentFormComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN] },
      },
      {
        path: 'other-assessments/:id',
        loadComponent: () =>
          import('./features/other-assessments/other-assessment-detail/other-assessment-detail.component')
              .then(m => m.OtherAssessmentDetailComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN] },
      },
      {
        path: 'other-assessments/:id/edit',
        loadComponent: () =>
          import('./features/other-assessments/other-assessment-edit/other-assessment-edit.component')
              .then(m => m.OtherAssessmentEditComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN] },
      },
      // Student / parent view — per-student list with only the
      // caller's own marks (peers' scores stripped server-side).
      {
        path: 'my-other-assessments',
        loadComponent: () =>
          import('./features/other-assessments/my-other-assessments/my-other-assessments.component')
              .then(m => m.MyOtherAssessmentsComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.STUDENT, UserRole.PARENT] },
      },

      // ── Exams (feature-gated) ────────────────────────────
      {
        path: 'exams',
        loadComponent: () =>
          import('./features/exams/exams-list/exams-list.component').then(m => m.ExamsListComponent),
        canActivate: [featureGuard],
        data: { feature: 'exams' },
      },
      {
        // Exam Config list view — one row per [year, examType] tuple.
        path: 'exams/config',
        loadComponent: () =>
          import('./features/exams/exam-config-list/exam-config-list.component').then(m => m.ExamConfigListComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN], feature: 'exams' },
      },
      {
        // Bulk-create form — admin picks exam type + class/sections +
        // subjects and fans out into many Exam docs in one save.
        path: 'exams/config/new',
        loadComponent: () =>
          import('./features/exams/exam-config/exam-config.component').then(m => m.ExamConfigComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN], feature: 'exams' },
      },
      {
        // Edit an existing config — same form, pre-loaded with current state.
        // Saving deletes + recreates the config so changes apply cleanly.
        path: 'exams/config/:examType/edit',
        loadComponent: () =>
          import('./features/exams/exam-config/exam-config.component').then(m => m.ExamConfigComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN], feature: 'exams' },
      },
      {
        path: 'exams/new',
        loadComponent: () =>
          import('./features/exams/exam-form/exam-form.component').then(m => m.ExamFormComponent),
        canActivate: [featureGuard],
        data: { feature: 'exams' },
      },
      {
        path: 'exams/:examId/edit',
        loadComponent: () =>
          import('./features/exams/exam-form/exam-form.component').then(m => m.ExamFormComponent),
        canActivate: [featureGuard],
        data: { feature: 'exams' },
      },
      {
        path: 'exams/:examId/results',
        loadComponent: () =>
          import('./features/exams/exam-results/exam-results.component').then(m => m.ExamResultsComponent),
        canActivate: [featureGuard],
        data: { feature: 'exams' },
      },
      {
        path: 'exams/:examId/marks',
        loadComponent: () =>
          import('./features/exams/enter-marks/enter-marks.component').then(m => m.EnterMarksComponent),
        canActivate: [featureGuard],
        data: { feature: 'exams' },
      },
      {
        // Internal-assessment marks for components configured as
        // assessmentMode = INTERNAL (project, assignment, observation).
        // Lives alongside the regular exam marks route — same module,
        // different storage path on the backend.
        path: 'internal-marks',
        loadComponent: () =>
          import('./features/exams/internal-marks/internal-marks.component').then(m => m.InternalMarksComponent),
        canActivate: [featureGuard],
        data: { feature: 'exams' },
      },

      // ── Student Marks ─────────────────────────────────────
      {
        path: 'my-marks',
        loadComponent: () =>
          import('./features/exams/my-marks/my-marks.component').then(m => m.MyMarksComponent),
        canActivate: [featureGuard],
        data: { feature: 'exams' },
      },
      {
        path: 'child-marks',
        loadComponent: () =>
          import('./features/exams/child-marks/child-marks.component').then(m => m.ChildMarksComponent),
        canActivate: [featureGuard],
        data: { feature: 'exams' },
      },
      {
        path: 'exams/calendar',
        loadComponent: () =>
          import('./features/exams/exam-calendar/exam-calendar.component').then(m => m.ExamCalendarComponent),
        canActivate: [featureGuard],
        data: { feature: 'exams' },
      },
      {
        path: 'exam-types',
        loadComponent: () =>
          import('./features/exam-types/exam-types-page.component').then(m => m.ExamTypesPageComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL], feature: 'exams' },
      },
      {
        path: 'exam-types/new',
        loadComponent: () =>
          import('./features/exam-types/exam-type-editor/exam-type-editor.component')
            .then(m => m.ExamTypeEditorComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL], feature: 'exams' },
      },
      {
        path: 'exam-types/:id/edit',
        loadComponent: () =>
          import('./features/exam-types/exam-type-editor/exam-type-editor.component')
            .then(m => m.ExamTypeEditorComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL], feature: 'exams' },
      },
      {
        path: 'exam-types/:id/rollout',
        loadComponent: () =>
          import('./features/exam-types/exam-type-rollout/exam-type-rollout.component')
            .then(m => m.ExamTypeRolloutComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL], feature: 'exams' },
      },

      // ── MCQ (feature-gated) ──────────────────────────────
      {
        path: 'mcq',
        loadComponent: () =>
          import('./features/mcq/mcq-exams-list/mcq-exams-list.component').then(m => m.McqExamsListComponent),
        canActivate: [featureGuard],
        data: { feature: 'mcq' },
      },
      {
        path: 'mcq/questions',
        loadComponent: () =>
          import('./features/mcq/question-bank/question-bank.component').then(m => m.QuestionBankComponent),
        canActivate: [featureGuard],
        data: { feature: 'mcq' },
      },
      {
        path: 'mcq/available',
        loadComponent: () =>
          import('./features/mcq/available-mcq-exams/available-mcq-exams.component').then(m => m.AvailableMcqExamsComponent),
        canActivate: [featureGuard],
        data: { feature: 'mcq' },
      },
      {
        path: 'mcq/take/:examId',
        loadComponent: () =>
          import('./features/mcq/take-mcq-exam/take-mcq-exam.component').then(m => m.TakeMcqExamComponent),
        canActivate: [featureGuard],
        data: { feature: 'mcq' },
      },

      // Fees (feature-gated, SCHOOL_ADMIN)
      {
        path: 'fees',
        loadComponent: () =>
          import('./features/fees/fee-structure/fee-structure.component').then(m => m.FeeStructureComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN], feature: 'fee', title: 'Fee Structure' },
      },
      {
        path: 'fees/payments',
        loadComponent: () =>
          import('./features/fees/student-fees/student-fees.component').then(m => m.StudentFeesComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN], feature: 'fee', title: 'Student Fee Payments' },
      },

      // Events (feature-gated)
      {
        path: 'events',
        loadComponent: () =>
          import('./features/events/events-list/events-list.component').then(m => m.EventsListComponent),
        canActivate: [featureGuard],
        data: { feature: 'events', title: 'Events' },
      },
      {
        path: 'events/new',
        loadComponent: () =>
          import('./features/events/event-form/event-form.component').then(m => m.EventFormComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN], feature: 'events', title: 'Add Event' },
      },
      {
        path: 'events/:eventId/edit',
        loadComponent: () =>
          import('./features/events/event-form/event-form.component').then(m => m.EventFormComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN], feature: 'events', title: 'Edit Event' },
      },

      // Notifications (feature-gated)
      {
        path: 'notifications',
        loadComponent: () =>
          import('./features/notifications/notifications-page/notifications-page.component').then(m => m.NotificationsPageComponent),
        canActivate: [featureGuard],
        data: { feature: 'notifications', title: 'Notifications' },
      },

      // Homework — read-only view of notifications with type=HOMEWORK.
      // Students/parents see homework they RECEIVED; teachers see
      // homework they SENT (backend switches on sentByMe param). Same
      // page component drives both. Admins still send + review via
      // the Notifications page.
      {
        path: 'homework',
        loadComponent: () =>
          import('./features/homework/homework-page/homework-page.component').then(m => m.HomeworkPageComponent),
        canActivate: [roleGuard],
        data: {
          roles: [UserRole.STUDENT, UserRole.PARENT, UserRole.TEACHER,
                  UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL, UserRole.SCHOOL_COORDINATOR],
          title: 'Homework',
        },
      },

      // Homework roster — dedicated teacher page for marking done +
      // per-student remarks. Opened from the Homework list; supports
      // "Save & Notify undone" to fire reminder pushes.
      {
        path: 'homework/:id/roster',
        loadComponent: () =>
          import('./features/homework/homework-roster/homework-roster.component').then(m => m.HomeworkRosterComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.TEACHER, UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL, UserRole.SCHOOL_COORDINATOR], title: 'Homework roster' },
      },

      // ── WhatsApp (feature-gated, staff only) ─────────────
      {
        path: 'whatsapp',
        loadComponent: () =>
          import('./features/whatsapp/whatsapp-history/whatsapp-history.component').then(m => m.WhatsappHistoryComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL, UserRole.TEACHER], feature: 'whatsapp' },
      },
      {
        path: 'whatsapp/compose',
        loadComponent: () =>
          import('./features/whatsapp/whatsapp-compose/whatsapp-compose.component').then(m => m.WhatsappComposeComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL, UserRole.TEACHER], feature: 'whatsapp' },
      },
      {
        path: 'whatsapp/:messageId',
        loadComponent: () =>
          import('./features/whatsapp/whatsapp-detail/whatsapp-detail.component').then(m => m.WhatsappDetailComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL, UserRole.TEACHER], feature: 'whatsapp' },
      },

      // ── ID Card Generator ────────────────────────────────
      {
        path: 'id-cards',
        loadComponent: () =>
          import('./features/idcard/id-card-generator/id-card-generator.component').then(m => m.IdCardGeneratorComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL] },
      },

      // ── Report Cards (feature-gated) ────────────────────
      {
        path: 'report-cards',
        loadComponent: () =>
          import('./features/report-cards/report-card-generator/report-card-generator.component').then(m => m.ReportCardGeneratorComponent),
        canActivate: [featureGuard],
        data: { feature: 'report_cards' },
      },
      {
        path: 'report-cards/:reportCardId',
        loadComponent: () =>
          import('./features/report-cards/report-card-view/report-card-view.component').then(m => m.ReportCardViewComponent),
        canActivate: [featureGuard],
        data: { feature: 'report_cards' },
      },

      // ── Syllabus Tracker ────────────────────────────────
      {
        path: 'syllabus',
        loadComponent: () =>
          import('./features/syllabus/syllabus-list/syllabus-list.component').then(m => m.SyllabusListComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL, UserRole.TEACHER] },
      },
      {
        path: 'syllabus/new',
        loadComponent: () =>
          import('./features/syllabus/syllabus-form/syllabus-form.component').then(m => m.SyllabusFormComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL, UserRole.TEACHER] },
      },
      {
        path: 'syllabus/:syllabusId',
        loadComponent: () =>
          import('./features/syllabus/syllabus-detail/syllabus-detail.component').then(m => m.SyllabusDetailComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL, UserRole.TEACHER] },
      },
      {
        path: 'syllabus/:syllabusId/edit',
        loadComponent: () =>
          import('./features/syllabus/syllabus-form/syllabus-form.component').then(m => m.SyllabusFormComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL, UserRole.TEACHER] },
      },

      // ── Teacher Subject Assignments (admin/principal) ───
      {
        path: 'teacher-assignments',
        loadComponent: () =>
          import('./features/teacher-assignments/teacher-assignments.component').then(m => m.TeacherAssignmentsComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL] },
      },

      // ── Assignments ─────────────────────────────────────
      {
        path: 'assignments',
        loadComponent: () =>
          import('./features/assignments/assignments-list/assignments-list.component').then(m => m.AssignmentsListComponent),
      },
      {
        path: 'assignments/new',
        loadComponent: () =>
          import('./features/assignments/assignment-form/assignment-form.component').then(m => m.AssignmentFormComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL, UserRole.TEACHER] },
      },
      {
        path: 'assignments/:assignmentId',
        loadComponent: () =>
          import('./features/assignments/assignment-detail/assignment-detail.component').then(m => m.AssignmentDetailComponent),
      },
      {
        path: 'assignments/:assignmentId/edit',
        loadComponent: () =>
          import('./features/assignments/assignment-form/assignment-form.component').then(m => m.AssignmentFormComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL, UserRole.TEACHER] },
      },

      // ── Performance Analytics (feature-gated) ───────────
      {
        path: 'analytics',
        loadComponent: () =>
          import('./features/analytics/performance-dashboard/performance-dashboard.component').then(m => m.PerformanceDashboardComponent),
        canActivate: [featureGuard],
        data: { feature: 'analytics' },
      },
      {
        path: 'analytics/rankings',
        loadComponent: () =>
          import('./features/analytics/class-rankings/class-rankings.component').then(m => m.ClassRankingsComponent),
        canActivate: [featureGuard],
        data: { feature: 'analytics' },
      },
      {
        path: 'analytics/student/:studentId',
        loadComponent: () =>
          import('./features/analytics/student-report/student-report.component').then(m => m.StudentReportComponent),
        canActivate: [featureGuard],
        data: { feature: 'analytics' },
      },

      // ── PTM (Parent-Teacher Meetings) ───────────────────
      {
        path: 'ptm',
        loadComponent: () =>
          import('./features/ptm/ptm-list/ptm-list.component').then(m => m.PtmListComponent),
      },
      {
        path: 'ptm/new',
        loadComponent: () =>
          import('./features/ptm/ptm-create/ptm-create.component').then(m => m.PtmCreateComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL] },
      },
      {
        path: 'ptm/:ptmId/book',
        loadComponent: () =>
          import('./features/ptm/ptm-book/ptm-book.component').then(m => m.PtmBookComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.PARENT] },
      },
      {
        path: 'ptm/:ptmId/schedule',
        loadComponent: () =>
          import('./features/ptm/ptm-schedule/ptm-schedule.component').then(m => m.PtmScheduleComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL, UserRole.TEACHER] },
      },

      // Timetable (feature-gated)
      {
        path: 'timetable',
        loadComponent: () =>
          import('./features/timetable/timetable-list/timetable-list.component').then(m => m.TimetableListComponent),
        canActivate: [featureGuard],
        data: { feature: 'timetable' },
      },
      {
        path: 'timetable/builder',
        loadComponent: () =>
          import('./features/timetable/timetable-builder/timetable-builder.component').then(m => m.TimetableBuilderComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL], feature: 'timetable' },
      },
      {
        path: 'timetable/view',
        loadComponent: () =>
          import('./features/timetable/timetable-view/timetable-view.component').then(m => m.TimetableViewComponent),
        canActivate: [featureGuard],
        data: { feature: 'timetable' },
      },
      {
        path: 'my-timetable',
        loadComponent: () =>
          import('./features/timetable/teacher-timetable/teacher-timetable.component').then(m => m.TeacherTimetableComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.TEACHER], feature: 'timetable' },
      },

      // ── Biometric Terminals (feature-gated, SCHOOL_ADMIN) ─────────
      // Hardware devices at the school gate that push scans via ADMS.
      // Unrelated to the browser kiosk on the biometric-attendance-v2
      // branch — that stack was orphaned before this module landed.
      {
        path: 'biometric/terminals',
        loadComponent: () =>
          import('./features/biometric-terminal/terminals-list/terminals-list.component')
              .then(m => m.TerminalsListComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN], feature: 'biometric_terminal', title: 'Attendance Terminals' },
      },
      {
        path: 'biometric/terminals/:serial/bindings',
        loadComponent: () =>
          import('./features/biometric-terminal/terminal-bindings/terminal-bindings.component')
              .then(m => m.TerminalBindingsComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN], feature: 'biometric_terminal', title: 'Terminal Bindings' },
      },
      {
        path: 'biometric/settings',
        loadComponent: () =>
          import('./features/biometric-terminal/biometric-settings/biometric-settings.component')
              .then(m => m.BiometricSettingsComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN], feature: 'biometric_terminal', title: 'Biometric Settings' },
      },

      // ── HR module — Employee Attendance ─────────────────────
      // Employee-facing: anyone with a linked employee record.
      // No role guard — backend /my endpoint returns [] for
      // users not linked to a Teacher, so the empty state
      // handles the "who?" case.
      //
      // HR umbrella (hr_module) gates every /hr/** route below.
      // Sub-features gate the individual HR-admin pages. Mark IN
      // + My Attendance only need the umbrella because every
      // employee-linked user has to be able to punch in.
      {
        path: 'hr/dashboard',
        loadComponent: () =>
          import('./features/hr/dashboard/hr-dashboard.component')
              .then(m => m.HrDashboardComponent),
        canActivate: [featureGuard],
        data: { feature: 'hr_module', title: 'HR Dashboard' },
      },
      {
        path: 'hr/attendance/mark',
        loadComponent: () =>
          import('./features/hr/attendance/mark-page/mark-page.component')
              .then(m => m.MarkPageComponent),
        canActivate: [featureGuard],
        data: { feature: 'hr_module', title: 'Mark Attendance' },
      },
      {
        // Personal page — deliberately NOT feature-gated. Every
        // employee-linked user needs to be able to view their own
        // attendance without depending on the tenant's HR module
        // flag being on (or their JWT being freshly re-issued
        // after the flag was toggled). The component itself
        // renders a friendly "attendance not enabled yet" empty
        // state when the tenant hasn't turned on any marking
        // method — no data leakage since backend still enforces
        // hr_module on the /my endpoint (returns 403 → empty).
        path: 'hr/attendance/my',
        loadComponent: () =>
          import('./features/hr/attendance/my-attendance/my-attendance.component')
              .then(m => m.MyAttendanceComponent),
        data: { title: 'My Attendance' },
      },
      // HR-only: settings + daily view + approvals + terminal
      // bindings all ride under the single hr_attendance sub-
      // module. Backend also gates on hasRole('HR') so a route-
      // guard bypass can't leak data.
      {
        path: 'hr/attendance/settings',
        loadComponent: () =>
          import('./features/hr/attendance/settings/hr-attendance-settings.component')
              .then(m => m.HrAttendanceSettingsComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.HR], feature: 'hr_attendance', title: 'Attendance Settings' },
      },
      {
        path: 'hr/attendance/daily',
        loadComponent: () =>
          import('./features/hr/attendance/daily/hr-daily-attendance.component')
              .then(m => m.HrDailyAttendanceComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.HR], feature: 'hr_attendance', title: 'Daily Attendance' },
      },
      // Terminal Bindings — reached from inside Settings → Biometric.
      // Not a top-level sidebar item; the /hr/attendance/settings
      // page's "Open Terminal Bindings" button navigates here.
      {
        path: 'hr/attendance/terminal-bindings',
        loadComponent: () =>
          import('./features/hr/attendance/terminal-bindings/hr-terminal-bindings.component')
              .then(m => m.HrTerminalBindingsComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.HR], feature: 'hr_attendance', title: 'Terminal Bindings' },
      },
      {
        path: 'hr/attendance/approvals',
        loadComponent: () =>
          import('./features/hr/attendance/approvals/hr-approvals.component')
              .then(m => m.HrApprovalsComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.HR], feature: 'hr_attendance', title: 'Regularization Approvals' },
      },
      {
        path: 'hr/attendance/report',
        loadComponent: () =>
          import('./features/hr/attendance/attendance-report/attendance-report.component')
              .then(m => m.AttendanceReportComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.HR], feature: 'hr_attendance', title: 'Attendance Report' },
      },

      // ── Leave module ─────────────────────────────────────
      // Employee page — any authenticated Teacher-linked user; gated
      // by the umbrella hr_module only so employees can still apply
      // when HR staff have the hr_leave sub-module off (rare).
      {
        path: 'hr/leave/my',
        loadComponent: () =>
          import('./features/hr/leave/my-leave/my-leave.component')
              .then(m => m.MyLeaveComponent),
        canActivate: [featureGuard],
        data: { feature: 'hr_module', title: 'My Leave' },
      },
      {
        path: 'hr/leave/approvals',
        loadComponent: () =>
          import('./features/hr/leave/approvals/hr-leave-approvals.component')
              .then(m => m.HrLeaveApprovalsComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.HR], feature: 'hr_leave', title: 'Leave Approvals' },
      },
      {
        path: 'hr/leave/settings',
        loadComponent: () =>
          import('./features/hr/leave/settings/hr-leave-settings.component')
              .then(m => m.HrLeaveSettingsComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.HR], feature: 'hr_leave', title: 'Leave Settings' },
      },
      // Full-page Leave-type editor — same 4-tab shape the dialog
      // held, but has room to breathe and its own back button.
      {
        path: 'hr/leave/settings/type/new',
        loadComponent: () =>
          import('./features/hr/leave/settings/leave-type-form/leave-type-form.component')
              .then(m => m.LeaveTypeFormComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.HR], feature: 'hr_leave', title: 'New Leave Type' },
      },
      {
        path: 'hr/leave/settings/type/:id/edit',
        loadComponent: () =>
          import('./features/hr/leave/settings/leave-type-form/leave-type-form.component')
              .then(m => m.LeaveTypeFormComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.HR], feature: 'hr_leave', title: 'Edit Leave Type' },
      },
      {
        path: 'hr/leave/balances',
        loadComponent: () =>
          import('./features/hr/leave/balances/hr-leave-balances.component')
              .then(m => m.HrLeaveBalancesComponent),
        canActivate: [roleGuard, featureGuard],
        data: { roles: [UserRole.HR], feature: 'hr_leave', title: 'Leave Balances' },
      },

      // Settings (SCHOOL_ADMIN only)
      {
        path: 'settings',
        loadComponent: () =>
          import('./features/settings/settings-page/settings-page.component').then(m => m.SettingsPageComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN], title: 'Settings' },
      },

      // Coordinator Access — tenant-level toggle page where school
      // admin picks which sidenav modules the SCHOOL_COORDINATOR
      // role can see. Admin/Principal only; the coordinator itself
      // can never reach this page.
      {
        path: 'coordinator-access',
        loadComponent: () =>
          import('./features/coordinator-access/coordinator-access.component').then(m => m.CoordinatorAccessComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SCHOOL_ADMIN, UserRole.PRINCIPAL], adminOnly: true, title: 'Coordinator Access' },
      },

      // ── Additional Placeholder Routes ──────────────────────
      {
        path: 'messages',
        loadComponent: () =>
          import('./features/placeholder/placeholder.component').then(m => m.PlaceholderComponent),
        data: { title: 'Messages' },
      },
      {
        path: 'reports',
        loadComponent: () =>
          import('./features/placeholder/placeholder.component').then(m => m.PlaceholderComponent),
        data: { title: 'Reports' },
      },
      {
        path: 'my-classes',
        loadComponent: () =>
          import('./features/placeholder/placeholder.component').then(m => m.PlaceholderComponent),
        data: { title: 'My Classes' },
      },
      {
        path: 'my-students',
        loadComponent: () =>
          import('./features/students/my-students/my-students.component').then(m => m.MyStudentsComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.TEACHER, UserRole.PRINCIPAL], title: 'My Students' },
      },
      {
        path: 'my-students/:studentId',
        loadComponent: () =>
          import('./features/students/student-detail/student-detail.component').then(m => m.StudentDetailComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.TEACHER, UserRole.PRINCIPAL, UserRole.SCHOOL_ADMIN], title: 'Student Detail' },
      },
      {
        path: 'mentoring',
        loadComponent: () =>
          import('./features/placeholder/placeholder.component').then(m => m.PlaceholderComponent),
        data: { title: 'Mentoring' },
      },
      {
        path: 'study-materials',
        loadComponent: () =>
          import('./features/placeholder/placeholder.component').then(m => m.PlaceholderComponent),
        data: { title: 'Study Materials' },
      },
      {
        path: 'children',
        loadComponent: () =>
          import('./features/placeholder/placeholder.component').then(m => m.PlaceholderComponent),
        data: { title: 'Children' },
      },
      {
        path: 'profile',
        loadComponent: () =>
          import('./features/placeholder/placeholder.component').then(m => m.PlaceholderComponent),
        data: { title: 'Profile' },
      },

      // Super Admin routes - Tenant Management
      {
        path: 'superadmin/tenants',
        loadComponent: () =>
          import('./features/tenants/tenants-list/tenants-list.component').then(m => m.TenantsListComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SUPER_ADMIN] },
      },
      {
        path: 'superadmin/tenants/new',
        loadComponent: () =>
          import('./features/tenants/tenant-form/tenant-form.component').then(m => m.TenantFormComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SUPER_ADMIN] },
      },
      {
        path: 'superadmin/tenants/:tenantId',
        loadComponent: () =>
          import('./features/tenants/tenant-detail/tenant-detail.component').then(m => m.TenantDetailComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SUPER_ADMIN] },
      },

      // Feature Management (Super Admin)
      {
        path: 'superadmin/features',
        loadComponent: () =>
          import('./features/feature-management/school-selector/school-selector.component').then(m => m.SchoolSelectorComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SUPER_ADMIN] },
      },
      {
        path: 'superadmin/features/:tenantId',
        loadComponent: () =>
          import('./features/feature-management/school-features/school-features.component').then(m => m.SchoolFeaturesComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SUPER_ADMIN] },
      },
      {
        path: 'superadmin/features/:tenantId/audit',
        loadComponent: () =>
          import('./features/feature-management/feature-audit-log/feature-audit-log.component').then(m => m.FeatureAuditLogComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SUPER_ADMIN] },
      },
      {
        path: 'superadmin/templates',
        loadComponent: () =>
          import('./features/feature-management/feature-templates/feature-templates.component').then(m => m.FeatureTemplatesComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SUPER_ADMIN] },
      },

      {
        path: 'superadmin/audit-logs',
        loadComponent: () =>
          import('./features/audit-logs/audit-logs.component').then(m => m.AuditLogsComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SUPER_ADMIN] },
      },
      {
        path: 'superadmin/settings',
        loadComponent: () =>
          import('./features/placeholder/placeholder.component').then(m => m.PlaceholderComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SUPER_ADMIN], title: 'Super Admin Settings' },
      },
      {
        // Super Admin's SMS Control Panel — toggle SMS per tenant,
        // set budgets, view platform-wide usage. Restricted via roleGuard
        // so only SUPER_ADMIN can reach it.
        path: 'superadmin/sms',
        loadComponent: () =>
          import('./features/super-admin/sms-control/sms-control.component').then(m => m.SmsControlComponent),
        canActivate: [roleGuard],
        data: { roles: [UserRole.SUPER_ADMIN], title: 'SMS Control' },
      },
      {
        // Tenant SMS view (read-only settings status + audit log + test send).
        // smsFeatureGuard redirects to /dashboard if Super Admin has SMS
        // disabled for this tenant — making the whole feature invisible.
        path: 'settings/sms',
        loadComponent: () =>
          import('./features/sms/sms-view/sms-view.component').then(m => m.SmsViewComponent),
        canActivate: [smsFeatureGuard],
        data: { title: 'SMS Notifications' },
      },
      {
        // SMS audit log — separate page so it doesn't bloat the main
        // /settings/sms view when there are thousands of rows.
        path: 'settings/sms/audit-log',
        loadComponent: () =>
          import('./features/sms/sms-audit-log/sms-audit-log.component').then(m => m.SmsAuditLogComponent),
        canActivate: [smsFeatureGuard],
        data: { title: 'SMS Audit Log' },
      },
    ],
  },

  // Wildcard → login
  { path: '**', redirectTo: 'login' },
];
