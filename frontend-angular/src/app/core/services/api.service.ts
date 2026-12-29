import { Injectable } from '@angular/core';
import { HttpClient, HttpParams, HttpResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  ApiResponse,
  PaginatedResponse,
  User,
  Student,
  Teacher,
  SchoolClass,
  AcademicYear,
  Notification,
  WhatsAppMessage,
  WhatsAppRecipientInfo,
  SendWhatsAppRequest,
  Tenant,
  CreateTenantRequest,
  FeatureToggleRequest,
  BulkFeatureToggleRequest,
  SchoolFeatureResponse,
  FeatureAuditLog,
  FeatureTemplate,
  IdCardRequest,
  IdCardResponse,
  ReportCard,
  GenerateReportCardRequest,
  Syllabus,
  CreateSyllabusRequest,
  UpdateTopicStatusRequest,
  TeacherSubjectAssignment,
  CreateTeacherAssignmentRequest,
  CarryForwardAssignmentsRequest,
  CarryForwardResult,
  MyClassStudentsResponse,
  StudentProfileSummary,
  StudentFeeLedger,
  FeeStructure,
  FeeTemplate,
  SaveFeeTemplateRequest,
  BulkFeeStructureRequest,
  FeeTrendPoint,
  YearlyFeeCollection,
  FeeOverview,
  FeeRosterRow,
  AdjustFeeRequest,
  AppendPaymentRequest,
  UpdateLedgerPaymentRequest,
  VoidPaymentRequest,
  LedgerStatus,
  Assignment,
  AssignmentSubmission,
  CreateAssignmentRequest,
  GradeSubmissionRequest,
  StudentPerformance,
  ClassRanking,
  GradeDistribution,
  PtmMeeting,
  PtmSlot,
  CreatePtmRequest,
  BookPtmSlotRequest,
  Timetable,
  BiometricTerminal,
  BiometricTerminalBinding,
  RegisterTerminalRequest,
  UpdateTerminalRequest,
  BindTerminalUserRequest,
  BiometricSettings,
  EmployeeAttendance,
  EmployeeAttendanceSettings,
  PublicAttendanceSettings,
  UpdateAttendanceSettingsRequest,
  MarkSelfAttendanceRequest,
  MarkSelfResponse,
  ManualMarkRequest,
  HrTerminalDto,
  HrEmployeeTerminalBinding,
  HrUnboundEmployee,
  HrBindingUpsertRequest,
  HrTerminalPunch,
  HrDailyAttendance,
  HrAttendanceReport,
  HrEmployeeOption,
  RegularizationRequest,
  SubmitRegularizationRequest,
  RegularizationReviewRequest,
  LeaveType,
  LeaveBalance,
  LeaveApplication,
  SubmitLeaveRequest,
  LeaveReviewRequest,
  UpsertLeaveTypeRequest,
  EmployeeLeaveBalanceSheet,
  OverrideBalanceRequest,
} from '../models';

/** Scope an admin picks on the Publish Result tab. {@code subjectId} is
 *  blank/undefined when the publication should cover every subject. */
export interface PublishResultScope {
  examType: string;
  classId: string;
  sectionId: string;
  subjectId?: string | null;
  academicYearId?: string | null;
}

/** Backend preview response — counts + a sample personalised body. */
export interface PublishResultPreview {
  examsCovered: number;
  studentCount: number;
  parentCount: number;
  totalRecipients: number;
  sampleStudentName: string | null;
  sampleTitle: string;
  sampleBody: string;
  alreadyPublishedAt: string | null;
  previousPublishCount: number;
}

/** Backend response after a successful publish. */
export interface PublishResultResult {
  examsCovered: number;
  studentsNotified: number;
  parentsNotified: number;
  skippedStudents: number;
  republished: boolean;
  publishedAt: string;
}

// ── SMS module DTOs ───────────────────────────────────────────────────

/** Per-tenant SMS configuration. Returned by both tenant + super admin
 *  endpoints (same shape, different mutate permissions). */
export interface TenantSmsSettingsDto {
  tenantId: string;
  enabled: boolean;
  absenceAlertEnabled: boolean;
  resultPublishEnabled: boolean;
  customNoticeEnabled: boolean;
  holidayNoticeEnabled: boolean;
  eventNoticeEnabled: boolean;
  /** Parent SMS on biometric IN scan (arrival). Only fires for tenants
   *  with a physical biometric terminal actually pushing scans. */
  biometricEntryEnabled: boolean;
  /** Parent SMS on biometric OUT scan (departure). */
  biometricExitEnabled: boolean;
  monthlyBudgetInr: number;
  costUsedThisMonth: number;
  costMonth?: string;
  /** Lifetime cost of all SENT/DELIVERED SMS in INR, pre-tax.
   *  Server-computed from the audit log; frontend renders it with
   *  an 18% GST breakdown on the SMS Notifications page. */
  costLifetime?: number;
  notifyAdminOnFailure: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

/** Body for PUT /super/sms/tenants/{tenantId} — every field optional,
 *  only present ones get applied so the UI can do per-toggle patches. */
export interface UpdateTenantSmsSettingsRequest {
  enabled?: boolean;
  absenceAlertEnabled?: boolean;
  resultPublishEnabled?: boolean;
  customNoticeEnabled?: boolean;
  holidayNoticeEnabled?: boolean;
  eventNoticeEnabled?: boolean;
  biometricEntryEnabled?: boolean;
  biometricExitEnabled?: boolean;
  monthlyBudgetInr?: number;
  notifyAdminOnFailure?: boolean;
}

/** Every trigger key — must match backend SmsTrigger enum. */
export type SmsTriggerKey =
  | 'ABSENCE_ALERT'
  | 'RESULT_COMBINED'
  | 'RESULT_SINGLE'
  | 'CUSTOM_NOTICE'
  | 'HOLIDAY_NOTICE'
  | 'EVENT_NOTICE'
  | 'BIOMETRIC_ENTRY'
  | 'BIOMETRIC_EXIT';

/** One DLT-registered template the Super Admin pasted for a tenant.
 *  {@code body} is for audit-log preview only — MSG91 sends from
 *  {@code templateId} alone. */
export interface SmsTemplate {
  templateId?: string;
  senderId?: string;
  body?: string;
  varLabels?: string[];
}

/** Map keyed by SmsTriggerKey — body of the GET/PUT template endpoints. */
export type SmsTemplateConfig = Partial<Record<SmsTriggerKey, SmsTemplate>>;

/** Audience picker shared by custom-notice and holiday-notice. */
export type SmsAudience = 'ALL' | 'ALL_STUDENTS' | 'ALL_EMPLOYEES' | 'CLASS';

/** Body for POST /api/v1/sms/holiday-notice. */
export interface SendHolidayNoticeRequest {
  audiences: SmsAudience[];
  /** Required when audiences contains 'CLASS'. */
  classId?: string;
  /** Optional narrower filter under CLASS — omit for whole class. */
  sectionId?: string;
  closureDate: string;
  reason: string;
  reopenDate: string;
}

/** Ack from POST /sms/holiday-notice. */
export interface SendHolidayNoticeResponse {
  audiences: string[];
  recipientCount: number;
  queuedAt: string;
}

/** Body for POST /api/v1/sms/event-notice — fired from the per-event
 *  "Send SMS" action on the school admin's Events page.
 *  eventName usually carries "Name · Description" so var1 can show
 *  both. eventTime is free-form ("10:00 AM"). */
export interface SendEventNoticeRequest {
  audiences: SmsAudience[];
  /** Required when audiences contains 'CLASS'. */
  classId?: string;
  /** Optional narrower filter under CLASS — omit for whole class. */
  sectionId?: string;
  eventName: string;
  eventDate: string;
  eventTime: string;
  eventId?: string;
}

export interface SendEventNoticeResponse {
  audiences: string[];
  recipientCount: number;
  queuedAt: string;
}

/** One (classId, sectionId) pair in the multi-target picker on the
 *  "Publish Result SMS" card. The send fans out per-student SMS across
 *  every section in this list. */
export interface ResultNoticeTarget {
  classId: string;
  sectionId: string;
}

/** One row inside a conducted-exam-type bucket. */
export interface ConductedClassSection {
  classId: string;
  sectionId: string;
  classLabel?: string;
  sectionLabel?: string;
}

/** Picker shape for GET /api/v1/sms/result-notice/exam-types — every
 *  distinct Exam.examType in the tenant, grouped with the (classId,
 *  sectionId) pairs it actually appears in. Catalog exam types with no
 *  Exam docs (never conducted) don't show up here. */
export interface ConductedExamType {
  examType: string;
  sections: ConductedClassSection[];
}

/** Body for POST /api/v1/sms/result-notice.
 *  Unlike Holiday / Event notices, RESULT SMS is per-student: each
 *  parent gets THEIR child's name + result summary slotted into the
 *  school's RESULT_COMBINED DLT template (var1=student name,
 *  var2="<class> <section> in <exam>", var3=per-subject + total).
 *  Phone numbers come from BOTH Student.parentPhone AND linked
 *  Parent User accounts — phone-level dedupe at the SMS layer.
 *
 *  {@code examName} is optional — when omitted, backend uses
 *  {@code examType} (already a friendly label like "Unit Test 1"). */
export interface SendResultNoticeRequest {
  examType: string;
  examName?: string;
  academicYearId?: string;
  targets: ResultNoticeTarget[];
}

/** Ack from POST /sms/result-notice. */
export interface SendResultNoticeResponse {
  recipientCount: number;
  studentsCovered: number;
  skippedNoPhone: number;
  sectionsCovered: number;
  queuedAt: string;
}

/** One value of the audience picker. Multi-select — the broadcast goes
 *  to the UNION of every picked audience, deduped by phone downstream. */
export type SmsBroadcastAudience = 'ALL' | 'ALL_STUDENTS' | 'ALL_EMPLOYEES' | 'CLASS';

/** Body for POST /api/v1/sms/custom-notice — the school-admin broadcast.
 *  At least one audience required; classId is only used when 'CLASS' is
 *  among the chosen audiences. Message is the free-text body, capped at
 *  300 chars so it fits inside the DLT-approved template body. */
export interface SendCustomNoticeRequest {
  audiences: SmsBroadcastAudience[];
  classId?: string;
  /** Optional narrower filter under CLASS — omit for whole class. */
  sectionId?: string;
  message: string;
}

/** Ack returned from /sms/custom-notice — used to show
 *  "queued to N recipients across audiences X, Y" in the success
 *  snackbar. recipientCount is post-userId-dedupe; phone-level dedupe
 *  may trim slightly further before the actual SMS goes out. */
export interface SendCustomNoticeResponse {
  audiences: string[];
  recipientCount: number;
  dispatchedAt: string;
}

/** One row in the "Send today's absent SMS" picker. The backend lists
 *  every student marked ABSENT in any of today's attendance batches,
 *  deduped by studentId. `alreadySent` is pre-set by the backend when
 *  an SMS audit row already exists for this student today (so the UI
 *  pre-unchecks them and shows a badge). */
export interface AbsentTodayDto {
  studentId: string;
  studentName: string;
  admissionNumber?: string;
  classLabel?: string;
  parentName?: string;
  parentPhoneMasked?: string;
  absentPeriods: number[];
  dayWise: boolean;
  hasValidPhone: boolean;
  alreadySent: boolean;
}

/** Ack from POST /sms/send-absent-today — three counters so the snackbar
 *  can be specific about what happened. */
export interface SendAbsentTodayResponse {
  queued: number;
  skippedAlreadySent: number;
  skippedNoPhone: number;
  dispatchedAt: string;
}

// ── Exam Config (bulk-create) DTOs ────────────────────────────────────

export interface BulkCreateExamComponentConfig {
  key: string;
  label: string;
  maxMarks: number;
  passingMarks: number;
  /** Optional sub-parts for THIS exam (Theory → Paper 1 + Paper 2). Null or
   *  empty → single mark cell for the component. */
  subComponents?: BulkCreateExamSubComponentConfig[] | null;
}

export interface BulkCreateExamSubComponentConfig {
  key: string;
  label: string;
  maxMarks: number;
  passingMarks: number;
}

export interface BulkCreateExamSubjectConfig {
  subjectId: string;
  /**
   * True → one Exam doc carrying all components (mark entry shows N columns).
   * False → N Exam docs, one per component (mark entry shows N separate rows).
   * Ignored for single-component subjects (always one doc, one row).
   */
  combined: boolean;
  components: BulkCreateExamComponentConfig[];
}

export interface BulkCreateExamPair {
  classId: string;
  sectionId: string;
}

export interface BulkCreateExamRequest {
  examType: string;
  academicYearId: string;
  examDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  description?: string | null;
  pairs: BulkCreateExamPair[];
  subjectConfigs: BulkCreateExamSubjectConfig[];
  /** Scheme + slot provenance to preserve across edits — populated by the
   *  Config edit form when the group came from a scheme rollout. */
  schemeId?: string | null;
  slotKey?: string | null;
}

export interface BulkCreateExamResponse {
  created: number;
  skippedDuplicate: number;
  skippedNotConfigured: number;
  createdExamIds: string[];
}

// ── Student bulk-import DTOs ─────────────────────────────────────────

export interface StudentImportFieldError {
  field: string;
  message: string;
}

export interface StudentImportRowError {
  rowNumber: number;
  errors: StudentImportFieldError[];
}

export interface StudentImportCapacityIssue {
  classId: string;
  className: string;
  sectionId: string;
  sectionName: string;
  capacity: number;
  existingCount: number;
  addingCount: number;
  totalAfter: number;
  shortBy: number;
}

export interface StudentImportErrorReport {
  totalRows: number;
  validRows: number;
  /** Optional one-line summary the backend sets for the most common
   *  failure shapes (e.g. "All N students already exist"). When present
   *  the dialog renders it as a prominent banner above the row table. */
  summary?: string;
  errors: StudentImportRowError[];
  capacityIssues: StudentImportCapacityIssue[];
}

export interface StudentImportResult {
  totalRows: number;
  created: number;
  studentIds: string[];
}

/** One row in the employee bulk-import error report. `row` matches
 *  the Excel row number the admin sees on-screen (header = 1, first
 *  data row = 2). */
export interface EmployeeImportRowError {
  row: number;
  column: string;
  message: string;
}

/** Backend's 400 body when any row fails validation. All-or-nothing —
 *  nothing was saved. Frontend renders each row as a fix-it list. */
export interface EmployeeImportErrorReport {
  errors: EmployeeImportRowError[];
}

/** Backend's 200 body after a clean import — {@code skipped} covers
 *  the rare freak-write-failure fallback path in the service. */
export interface EmployeeImportResult {
  created: number;
  skipped: number;
}

/** One row in the "Today's Punches" per-terminal audit dialog. Both
 *  RECORDED and DROPPED scans arrive here — the outcome tag + optional
 *  dropReason explain why any given tap didn't turn into attendance. */
export interface TodayPunch {
  scanId: string;
  scannedAt: string;           // ISO Instant
  terminalUserId: string;
  studentId: string;
  studentName?: string;
  direction?: 'IN' | 'OUT';
  outcome: 'RECORDED' | 'DROPPED_DUPLICATE' | 'DROPPED_BEFORE_EXIT_WINDOW' | 'DROPPED_ALREADY_LEFT';
  dropReason?: string;
}

/** One row in the "Unbound Students" per-terminal audit dialog —
 *  a student in this tenant who doesn't yet have a binding on the
 *  terminal. Feeds the admin's "who haven't we enrolled yet?" list. */
export interface UnboundStudent {
  studentId: string;
  name: string;
  className?: string;
  sectionName?: string;
  rollNumber?: string;
  admissionNumber?: string;
}

/** One row on the Exam Config list page. */
export interface ExamConfigSummary {
  academicYearId: string;
  examType: string;
  examCount: number;
  classSectionLabels: string[];
  subjectNames: string[];
  examsWithMarks: number;
  examDate?: string | null;
  examIds: string[];
  /** Scheme + slot that produced this group — null for direct creations.
   *  Lets two schemes' same-named slots ("FA1") stay on separate cards. */
  schemeId?: string | null;
  schemeName?: string | null;
  slotKey?: string | null;
}

/** Full pre-fill payload for the Exam Config edit form. */
export interface ExamConfigDetail {
  academicYearId: string;
  /** Group-key (exam-name prefix like "FA1"). Stays stable across edits. */
  examType: string;
  /** Scheme + slot provenance, when applicable. Round-tripped on save so the
   *  recreated Exam docs keep their scheme link. */
  schemeId?: string | null;
  slotKey?: string | null;
  /** The actual type (e.g. "FA") the exams in this group were stamped with
   *  — pre-fills the Exam Type dropdown so the admin sees that FA1 belongs
   *  to FA. */
  examTypeKey?: string;
  examDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  description?: string | null;
  pairs: BulkCreateExamPair[];
  subjectConfigs: BulkCreateExamSubjectConfig[];
  anyMarksEntered: boolean;
}

/** Row in the SMS audit log table. */
export interface SmsAuditLogDto {
  id: string;
  tenantId: string;
  trigger: SmsTriggerKey;
  recipientPhone: string;       // masked for tenant view, full for super admin
  recipientRole?: string;
  body?: string;
  status: 'PENDING' | 'SENT' | 'DELIVERED' | 'FAILED' | 'SKIPPED';
  errorMessage?: string;
  costInr: number;
  /** Sender header used for this row (e.g. STANNE, SPRING, VTPLS). */
  senderId?: string;
  /** DLT template id used. */
  templateId?: string;
  /** Entity class the SMS related to (e.g. "AttendanceRecord", "Event"). */
  relatedEntityType?: string;
  /** Resolved student name when this row was sent for a specific
   *  student (e.g. an absence alert). Null for triggers that aren't
   *  tied to a student, or for students who've since been soft-deleted. */
  relatedStudentName?: string;
  /** Student's class–section label (e.g. "10-C"). Drives the
   *  audit-log class chip filter. Null for the same reasons as
   *  {@link #relatedStudentName}. */
  relatedStudentClass?: string;
  createdAt: string;
  sentAt?: string;
  deliveredAt?: string;
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  // Resolved at build time from environment files. Local dev / Netlify use
  // `/api/v1` (relative); the Capacitor APK build uses an absolute URL.
  private readonly API = environment.apiUrl;

  constructor(private http: HttpClient) {}

  // ── Users ──────────────────────────────────────────────────────────────

  getUsers(page = 0, size = 20, params?: { role?: string; status?: string; search?: string }): Observable<ApiResponse<PaginatedResponse<User>>> {
    let httpParams = new HttpParams().set('page', page).set('size', size);
    if (params?.role) httpParams = httpParams.set('role', params.role);
    if (params?.status) httpParams = httpParams.set('status', params.status);
    if (params?.search) httpParams = httpParams.set('search', params.search);
    return this.http.get<ApiResponse<PaginatedResponse<User>>>(`${this.API}/users`, { params: httpParams });
  }

  getUserById(userId: string): Observable<ApiResponse<User>> {
    return this.http.get<ApiResponse<User>>(`${this.API}/users/${userId}`);
  }

  createUser(user: Partial<User> & { password?: string }): Observable<ApiResponse<User>> {
    return this.http.post<ApiResponse<User>>(`${this.API}/users`, user);
  }

  updateUser(userId: string, user: Partial<User>): Observable<ApiResponse<User>> {
    return this.http.put<ApiResponse<User>>(`${this.API}/users/${userId}`, user);
  }

  /** Logged-in user's User-level record (works for every role). */
  getMyUserProfile(): Observable<ApiResponse<User>> {
    return this.http.get<ApiResponse<User>>(`${this.API}/users/me`);
  }

  /** Self-service update on the User document. firstName/lastName are
   *  honored only for SCHOOL_ADMIN by the backend; phone, email,
   *  profilePhotoUrl are editable for every role. */
  updateMyUserProfile(payload: Partial<User>): Observable<ApiResponse<User>> {
    return this.http.put<ApiResponse<User>>(`${this.API}/users/me`, payload);
  }

  /** Self-service password change — caller proves they know the current
   *  password and supplies a new one. Available to every role. Backend
   *  enforces min-6 + letter + digit + must-differ-from-current. */
  changeMyPassword(currentPassword: string, newPassword: string): Observable<ApiResponse<void>> {
    return this.http.post<ApiResponse<void>>(
      `${this.API}/users/me/change-password`, { currentPassword, newPassword });
  }

  /** SCHOOL_ADMIN-only override: reset a student's or employee's password
   *  back to the default (firstName@birthYear). Backend returns the
   *  plaintext password in the response payload so the admin can copy
   *  and share it with the user — it's never logged or shown again. */
  adminResetPassword(userId: string): Observable<ApiResponse<{ userId: string; username: string; newPassword: string }>> {
    return this.http.post<ApiResponse<{ userId: string; username: string; newPassword: string }>>(
      `${this.API}/users/${userId}/admin-reset-password`, {});
  }

  /** Register an FCM device token so the backend can push notifications
   *  to this device. Called by PushService on first launch + every login. */
  registerDeviceToken(token: string, platform: 'ANDROID' | 'IOS'): Observable<ApiResponse<void>> {
    return this.http.post<ApiResponse<void>>(`${this.API}/devices/register`, { token, platform });
  }

  /** Drop a device token from the backend on logout so the previous user
   *  stops receiving pushes on this device. */
  unregisterDeviceToken(token: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/devices/me/${encodeURIComponent(token)}`);
  }

  deleteUser(userId: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/users/${userId}`);
  }

  updateUserStatus(userId: string, active: boolean): Observable<ApiResponse<void>> {
    return this.http.patch<ApiResponse<void>>(`${this.API}/users/${userId}/status`, null, {
      params: new HttpParams().set('active', active),
    });
  }

  unlockUser(userId: string): Observable<ApiResponse<void>> {
    return this.http.patch<ApiResponse<void>>(`${this.API}/users/${userId}/unlock`, null);
  }

  // ── Students ───────────────────────────────────────────────────────────

  /** Currently logged-in student's own record. Used by student-facing pages
   *  (timetable, dashboard) to scope themselves to the right class+section. */
  getMyStudentProfile(): Observable<ApiResponse<Student>> {
    return this.http.get<ApiResponse<Student>>(`${this.API}/students/me`);
  }

  getStudents(page = 0, size = 20, params?: { academicYearId?: string; classId?: string; sectionId?: string; subjectId?: string; search?: string; gender?: string }): Observable<ApiResponse<PaginatedResponse<Student>>> {
    let httpParams = new HttpParams().set('page', page).set('size', size);
    if (params?.academicYearId) httpParams = httpParams.set('academicYearId', params.academicYearId);
    // Optional elective filter — when passed AND the subject is
    // marked elective AND has enrolledStudentIds, the backend trims
    // the section roster to that subset. Non-elective subjects + the
    // omitted-param case fall through to the existing query.
    if (params?.subjectId) httpParams = httpParams.set('subjectId', params.subjectId);
    if (params?.classId) httpParams = httpParams.set('classId', params.classId);
    if (params?.sectionId) httpParams = httpParams.set('sectionId', params.sectionId);
    if (params?.search) httpParams = httpParams.set('search', params.search);
    if (params?.gender) httpParams = httpParams.set('gender', params.gender);
    return this.http.get<ApiResponse<PaginatedResponse<Student>>>(`${this.API}/students`, { params: httpParams });
  }

  getStudentById(studentId: string): Observable<ApiResponse<Student>> {
    return this.http.get<ApiResponse<Student>>(`${this.API}/students/${studentId}`);
  }

  /** Download the admin-only credentials XLSX. All three filters are
   *  optional — omitting classId exports every class in the tenant,
   *  one sheet per (class, section). Returns a Blob so the caller can
   *  save it with the shared download helper. */
  exportStudentCredentials(classId?: string, sectionId?: string, academicYearId?: string): Observable<Blob> {
    let url = `${this.API}/students/credentials/export`;
    const parts: string[] = [];
    if (classId) parts.push(`classId=${encodeURIComponent(classId)}`);
    if (sectionId) parts.push(`sectionId=${encodeURIComponent(sectionId)}`);
    if (academicYearId) parts.push(`academicYearId=${encodeURIComponent(academicYearId)}`);
    if (parts.length > 0) url += `?${parts.join('&')}`;
    return this.http.get(url, { responseType: 'blob' });
  }

  /** Teacher's "My Students" page — one call, backend does all the work. */
  getMyClassStudents(): Observable<ApiResponse<MyClassStudentsResponse>> {
    return this.http.get<ApiResponse<MyClassStudentsResponse>>(`${this.API}/students/my-class`);
  }

  /** Attendance + exam summary for one student for a given academic year. */
  getStudentProfileSummary(studentId: string, academicYearId?: string): Observable<ApiResponse<StudentProfileSummary>> {
    let params = new HttpParams();
    if (academicYearId) params = params.set('academicYearId', academicYearId);
    return this.http.get<ApiResponse<StudentProfileSummary>>(
      `${this.API}/students/${studentId}/profile-summary`, { params });
  }

  /** Logged-in student's own profile summary (read-only attendance + exams). */
  getMyProfileSummary(academicYearId?: string): Observable<ApiResponse<StudentProfileSummary>> {
    let params = new HttpParams();
    if (academicYearId) params = params.set('academicYearId', academicYearId);
    return this.http.get<ApiResponse<StudentProfileSummary>>(
      `${this.API}/students/me/profile-summary`, { params });
  }

  /** Every attendance mark for the logged-in student this academic year, oldest first. */
  getMyAttendanceDays(academicYearId?: string): Observable<ApiResponse<any>> {
    let params = new HttpParams();
    if (academicYearId) params = params.set('academicYearId', academicYearId);
    return this.http.get<ApiResponse<any>>(`${this.API}/students/me/attendance/days`, { params });
  }

  /** Date-by-date attendance for one subject for the logged-in student. */
  getMySubjectAttendance(subjectId: string): Observable<ApiResponse<any>> {
    return this.http.get<ApiResponse<any>>(
      `${this.API}/students/me/attendance/by-subject/${subjectId}`);
  }

  createStudent(student: Partial<Student>): Observable<ApiResponse<Student>> {
    return this.http.post<ApiResponse<Student>>(`${this.API}/students`, student);
  }

  updateStudent(studentId: string, student: Partial<Student>): Observable<ApiResponse<Student>> {
    return this.http.put<ApiResponse<Student>>(`${this.API}/students/${studentId}`, student);
  }

  /** Self-service profile update for the logged-in STUDENT. Whitelisted on
   *  the backend to phone, email, blood group, address, and parent contact. */
  updateMyStudentProfile(payload: any): Observable<ApiResponse<Student>> {
    return this.http.put<ApiResponse<Student>>(`${this.API}/students/me/profile`, payload);
  }

  deleteStudent(studentId: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/students/${studentId}`);
  }

  bulkPromoteStudents(payload: {
    fromClassId: string; fromSectionId: string;
    toClassId: string; toSectionId: string;
    toAcademicYearId: string; excludedStudentIds?: string[];
  }): Observable<ApiResponse<{ promoted: number; skipped: number }>> {
    return this.http.post<ApiResponse<{ promoted: number; skipped: number }>>(`${this.API}/students/bulk-promote`, payload);
  }

  // ── Student Excel bulk import ─────────────────────────────────────────

  /** Download the .xlsx template (header row + sample row + instructions
   *  tab listing configured classes/sections for the picked academic year). */
  downloadStudentImportTemplate(academicYearId?: string): Observable<Blob> {
    let params = new HttpParams();
    if (academicYearId) params = params.set('academicYearId', academicYearId);
    return this.http.get(`${this.API}/students/import/template`, {
      params,
      responseType: 'blob',
    });
  }

  /** Upload a filled .xlsx — all-or-nothing import. On 400 the body contains
   *  the {@link StudentImportErrorReport}; the caller catches HttpErrorResponse
   *  and reads err.error.data to render the row-by-row table.
   *
   *  When {@code autoGrowCapacity} is true the backend bumps each overflowing
   *  section's capacity to fit instead of failing — useful for fresh-school
   *  imports where the original capacity guess was just wrong. Off by default. */
  bulkImportStudents(file: File, academicYearId: string,
                      autoGrowCapacity = false): Observable<ApiResponse<StudentImportResult>> {
    const fd = new FormData();
    fd.append('file', file, file.name);
    fd.append('academicYearId', academicYearId);
    if (autoGrowCapacity) fd.append('autoGrowCapacity', 'true');
    return this.http.post<ApiResponse<StudentImportResult>>(
      `${this.API}/students/import`, fd);
  }

  // ── Employees (formerly Teachers) ───────────────────────────────────

  /** Download the .xlsx employee-import template. Same shape as the
   *  student equivalent — header row + sample row + instructions tab. */
  downloadEmployeeImportTemplate(): Observable<Blob> {
    return this.http.get(`${this.API}/employees/import/template`, {
      responseType: 'blob',
    });
  }

  /** Upload a filled .xlsx — all-or-nothing bulk-create. On 400 the body
   *  contains an {@link EmployeeImportErrorReport} under {@code err.error.data}
   *  which the dialog surfaces as a fix-it list. */
  bulkImportEmployees(file: File): Observable<ApiResponse<EmployeeImportResult>> {
    const fd = new FormData();
    fd.append('file', file, file.name);
    return this.http.post<ApiResponse<EmployeeImportResult>>(
      `${this.API}/employees/import`, fd);
  }

  /** Trigger the auto-absent pass for the current tenant right now,
   *  bypassing the scheduled window + configured cutoff. Response.data
   *  is the count of students newly flipped to ABSENT. */
  runAbsentNow(resetLog = true): Observable<ApiResponse<number>> {
    const params = new HttpParams().set('resetLog', String(resetLog));
    return this.http.post<ApiResponse<number>>(
      `${this.API}/biometric/settings/run-absent-now`, {}, { params });
  }

  /** Fetch today's punches for one terminal — includes RECORDED and
   *  DROPPED scans so the audit dialog can explain why an accidental
   *  tap didn't produce attendance. Newest first. */
  getTodaysPunches(serial: string): Observable<ApiResponse<TodayPunch[]>> {
    return this.http.get<ApiResponse<TodayPunch[]>>(
      `${this.API}/biometric/terminals/${encodeURIComponent(serial)}/punches/today`);
  }

  /** Students in this tenant who don't yet have a binding on ANY
   *  terminal — the "who haven't we enrolled anywhere?" list. Global
   *  because a per-terminal view false-positives when different
   *  terminals cover different classes. Sorted by class → section →
   *  roll number on the backend so the dialog can render as-is. */
  getUnboundStudentsGlobal(): Observable<ApiResponse<UnboundStudent[]>> {
    return this.http.get<ApiResponse<UnboundStudent[]>>(
      `${this.API}/biometric/terminals/unbound-students`);
  }

  getTeachers(page = 0, size = 20): Observable<ApiResponse<PaginatedResponse<Teacher>>> {
    const params = new HttpParams().set('page', page).set('size', size);
    return this.http.get<ApiResponse<PaginatedResponse<Teacher>>>(`${this.API}/employees`, { params });
  }

  getTeacherById(teacherId: string): Observable<ApiResponse<Teacher>> {
    return this.http.get<ApiResponse<Teacher>>(`${this.API}/employees/${teacherId}`);
  }

  /** Currently logged-in teacher's profile (for My Classes, My Students). */
  getMyTeacherProfile(): Observable<ApiResponse<Teacher>> {
    return this.http.get<ApiResponse<Teacher>>(`${this.API}/employees/me`);
  }

  /** Self-service profile update for a logged-in TEACHER / PRINCIPAL.
   *  Whitelisted on the backend to phone, email, qualification,
   *  specialization, and address. */
  updateMyEmployeeProfile(payload: any): Observable<ApiResponse<Teacher>> {
    return this.http.put<ApiResponse<Teacher>>(`${this.API}/employees/me/profile`, payload);
  }

  createTeacher(teacher: Partial<Teacher>): Observable<ApiResponse<Teacher>> {
    return this.http.post<ApiResponse<Teacher>>(`${this.API}/employees`, teacher);
  }

  updateTeacher(teacherId: string, teacher: Partial<Teacher>): Observable<ApiResponse<Teacher>> {
    return this.http.put<ApiResponse<Teacher>>(`${this.API}/employees/${teacherId}`, teacher);
  }

  deleteTeacher(teacherId: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/employees/${teacherId}`);
  }

  // ── Classes ────────────────────────────────────────────────────────────

  getClasses(academicYearId?: string): Observable<ApiResponse<SchoolClass[]>> {
    let params = new HttpParams();
    if (academicYearId) params = params.set('academicYearId', academicYearId);
    return this.http.get<ApiResponse<SchoolClass[]>>(`${this.API}/classes`, { params });
  }

  getClassById(classId: string): Observable<ApiResponse<SchoolClass>> {
    return this.http.get<ApiResponse<SchoolClass>>(`${this.API}/classes/${classId}`);
  }

  createClass(schoolClass: Partial<SchoolClass>): Observable<ApiResponse<SchoolClass>> {
    return this.http.post<ApiResponse<SchoolClass>>(`${this.API}/classes`, schoolClass);
  }

  updateClass(classId: string, schoolClass: Partial<SchoolClass>): Observable<ApiResponse<SchoolClass>> {
    return this.http.put<ApiResponse<SchoolClass>>(`${this.API}/classes/${classId}`, schoolClass);
  }

  deleteClass(classId: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/classes/${classId}`);
  }

  // ── Academic Years ─────────────────────────────────────────────────────

  getAcademicYears(): Observable<ApiResponse<AcademicYear[]>> {
    return this.http.get<ApiResponse<AcademicYear[]>>(`${this.API}/academic-years`);
  }

  createAcademicYear(year: Partial<AcademicYear>): Observable<ApiResponse<AcademicYear>> {
    return this.http.post<ApiResponse<AcademicYear>>(`${this.API}/academic-years`, year);
  }

  updateAcademicYear(id: string, year: Partial<AcademicYear>): Observable<ApiResponse<AcademicYear>> {
    return this.http.put<ApiResponse<AcademicYear>>(`${this.API}/academic-years/${id}`, year);
  }

  setCurrentAcademicYear(id: string): Observable<ApiResponse<AcademicYear>> {
    return this.http.patch<ApiResponse<AcademicYear>>(`${this.API}/academic-years/${id}/set-current`, null);
  }

  archiveAcademicYear(id: string): Observable<ApiResponse<AcademicYear>> {
    return this.http.patch<ApiResponse<AcademicYear>>(`${this.API}/academic-years/${id}/archive`, null);
  }

  deleteAcademicYear(id: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/academic-years/${id}`);
  }

  // ── Other Assessments (non-academic, weekly-CET style tests) ──────

  /** Admin list — assessments in the given year, optionally scoped
   *  to a class, section, and/or filtered by type (e.g. "CET"). Pass
   *  empty {@code classId} to get every assessment for the year
   *  (drives the "All Classes" filter option). When
   *  {@code archived=true}, returns only soft-deleted rows — powers
   *  the admin's Archive view + Restore action. */
  listOtherAssessments(classId: string, academicYearId: string,
                       sectionId?: string, type?: string,
                       archived = false): Observable<ApiResponse<any[]>> {
    let params = new HttpParams().set('academicYearId', academicYearId);
    if (classId) params = params.set('classId', classId);
    if (sectionId) params = params.set('sectionId', sectionId);
    if (type) params = params.set('type', type);
    if (archived) params = params.set('archived', 'true');
    return this.http.get<ApiResponse<any[]>>(`${this.API}/other-assessments`, { params });
  }

  /** Restore a previously-archived assessment. */
  restoreOtherAssessment(assessmentId: string): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(
        `${this.API}/other-assessments/${assessmentId}/restore`, {});
  }

  /** Student / parent — every LIVE assessment the caller appears in,
   *  with ONLY the caller's own marks (peers' scores are stripped
   *  server-side). */
  getMyOtherAssessments(): Observable<ApiResponse<any[]>> {
    return this.http.get<ApiResponse<any[]>>(`${this.API}/other-assessments/mine`);
  }

  /** Teacher / principal / admin — one student's assessments, the same
   *  view the student gets from /mine. Feeds the student details page. */
  getStudentOtherAssessments(studentId: string): Observable<ApiResponse<any[]>> {
    return this.http.get<ApiResponse<any[]>>(`${this.API}/other-assessments/student/${studentId}`);
  }

  createOtherAssessment(payload: any): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.API}/other-assessments`, payload);
  }

  getOtherAssessment(assessmentId: string): Observable<ApiResponse<any>> {
    return this.http.get<ApiResponse<any>>(`${this.API}/other-assessments/${assessmentId}`);
  }

  /** Bulk-save the full students[] array for an assessment. */
  saveOtherAssessmentMarks(assessmentId: string, students: any[]): Observable<ApiResponse<any>> {
    return this.http.put<ApiResponse<any>>(
        `${this.API}/other-assessments/${assessmentId}/marks`, { students });
  }

  /** Preview the notification body + recipient counts before firing. */
  previewOtherAssessmentNotify(assessmentId: string): Observable<ApiResponse<any>> {
    return this.http.get<ApiResponse<any>>(
        `${this.API}/other-assessments/${assessmentId}/notify/preview`);
  }

  /** Send in-app notifications to students + parents with a marks
   *  breakdown. Server derives content from the assessment's stored
   *  marks, so any last-minute edit is reflected. */
  sendOtherAssessmentNotify(assessmentId: string): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(
        `${this.API}/other-assessments/${assessmentId}/notify`, {});
  }

  /** Uploads a filled-in template. Server matches students by
   *  Admission No and merges marks in — untouched students keep
   *  their existing marks. Returns a summary of matched, unmatched
   *  and invalid rows. */
  uploadOtherAssessmentMarks(assessmentId: string, file: File): Observable<ApiResponse<any>> {
    const form = new FormData();
    form.append('file', file, file.name);
    return this.http.post<ApiResponse<any>>(
        `${this.API}/other-assessments/${assessmentId}/upload`, form);
  }

  /** Downloads the .xlsx marks-entry template for the assessment.
   *  Server pre-fills school name, class label, roster and subject
   *  columns; admin fills the marks, then uploads it back.
   *
   *  @param includeRoll  when false, the Roll No column is omitted
   *      — schools with unreliable roll numbers rely on Adm No as
   *      the upload match key. Defaults to true. */
  downloadOtherAssessmentTemplate(
      assessmentId: string,
      includeRoll = true): Observable<HttpResponse<Blob>> {
    const params = new HttpParams().set('includeRoll', includeRoll ? 'true' : 'false');
    return this.http.get(`${this.API}/other-assessments/${assessmentId}/template`, {
      responseType: 'blob',
      observe: 'response',
      params,
    });
  }

  /** Edit an existing assessment — change date and/or subject list.
   *  Backend enforces the "can't remove a subject with marks" rule. */
  updateOtherAssessment(assessmentId: string, payload: any): Observable<ApiResponse<any>> {
    return this.http.put<ApiResponse<any>>(
        `${this.API}/other-assessments/${assessmentId}`, payload);
  }

  /** Cheap yes/no lookup — feeds the delete-confirmation dialog's
   *  "marks already entered" warning without loading the full doc. */
  getOtherAssessmentMarksStatus(assessmentId: string):
      Observable<ApiResponse<{ hasAnyMarks: boolean }>> {
    return this.http.get<ApiResponse<any>>(
        `${this.API}/other-assessments/${assessmentId}/marks-status`);
  }

  /** Delete — soft (archive) by default; pass hard=true for a full
   *  Mongo removal. */
  deleteOtherAssessment(assessmentId: string, hard = false): Observable<ApiResponse<void>> {
    const params = new HttpParams().set('hard', hard);
    return this.http.delete<ApiResponse<void>>(
        `${this.API}/other-assessments/${assessmentId}`, { params });
  }

  // ── Sibling switcher (multi-child single-phone parent flow) ────────

  /** Every other student registered under the caller's parentPhone.
   *  Feeds the header "Switch student" widget. Returns [] when the
   *  caller isn't a student or has no siblings. */
  getSiblings(): Observable<ApiResponse<Array<{
    studentId: string;
    userId: string;
    fullName: string;
    rollNumber: string | null;
    className: string | null;
    sectionName: string | null;
  }>>> {
    return this.http.get<ApiResponse<any>>(`${this.API}/auth/siblings`);
  }

  /** Swap the current session for the target sibling's session. The
   *  response carries a fresh access + refresh token pair and the
   *  target student's user profile — feed it through
   *  {@code authService.applyAuthResponse} to activate. */
  switchToSibling(studentId: string): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(
        `${this.API}/auth/switch-to-sibling/${studentId}`, {});
  }

  // ── Attendance ─────────────────────────────────────────────────────────

  markAttendance(payload: any): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.API}/attendance/mark`, payload);
  }

  getTimetablePeriods(classId: string, sectionId: string, date: string, academicYearId?: string): Observable<ApiResponse<any[]>> {
    let params = new HttpParams().set('classId', classId).set('sectionId', sectionId).set('date', date);
    if (academicYearId) params = params.set('academicYearId', academicYearId);
    return this.http.get<ApiResponse<any[]>>(`${this.API}/attendance/timetable-periods`, { params });
  }

  /** Returns all attendance batch docs for a class+section+date (day-wise + every period). */
  getBatchAttendance(classId: string, sectionId: string, date: string): Observable<ApiResponse<any[]>> {
    const params = new HttpParams().set('sectionId', sectionId).set('date', date);
    return this.http.get<ApiResponse<any[]>>(`${this.API}/attendance/batch/class/${classId}`, { params });
  }

  /** Distinct class labels across this tenant's absence-alert audit
   *  rows. Drives the chip filter on the SMS Audit Log page so the
   *  options stay correct across paginated views. */
  getSmsAuditClassLabels(): Observable<ApiResponse<string[]>> {
    return this.http.get<ApiResponse<string[]>>(`${this.API}/sms/audit-logs/class-labels`);
  }

  /** Roll-up of day-wise attendance status for every (class, section)
   *  the school operates in the given academic year on the given date.
   *  Powers the View Attendance hub — one card per row. */
  getAttendanceDayStatus(academicYearId: string, date: string): Observable<ApiResponse<any[]>> {
    const params = new HttpParams().set('academicYearId', academicYearId).set('date', date);
    return this.http.get<ApiResponse<any[]>>(`${this.API}/attendance/day-status`, { params });
  }

  getClassAttendance(classId: string, sectionId: string, date: string): Observable<ApiResponse<any>> {
    const params = new HttpParams().set('sectionId', sectionId).set('date', date);
    return this.http.get<ApiResponse<any>>(`${this.API}/attendance/class/${classId}`, { params });
  }

  getStudentAttendanceSummary(studentId: string, from: string, to: string): Observable<ApiResponse<any>> {
    const params = new HttpParams().set('from', from).set('to', to);
    return this.http.get<ApiResponse<any>>(`${this.API}/attendance/summary/student/${studentId}`, { params });
  }

  getClassAttendanceReport(classId: string, sectionId: string, from: string, to: string): Observable<ApiResponse<any>> {
    const params = new HttpParams().set('sectionId', sectionId).set('from', from).set('to', to);
    return this.http.get<ApiResponse<any>>(`${this.API}/attendance/report/class/${classId}`, { params });
  }

  getBatchAttendanceReport(classId: string, sectionId: string, from: string, to: string): Observable<ApiResponse<any>> {
    const params = new HttpParams().set('sectionId', sectionId).set('from', from).set('to', to);
    return this.http.get<ApiResponse<any>>(`${this.API}/attendance/report/batch/class/${classId}`, { params });
  }

  getSubjectWiseAttendanceReport(classId: string, sectionId: string, from: string, to: string): Observable<ApiResponse<any>> {
    const params = new HttpParams().set('sectionId', sectionId).set('from', from).set('to', to);
    return this.http.get<ApiResponse<any>>(`${this.API}/attendance/report/subject-wise/class/${classId}`, { params });
  }

  // ── Report Cards ───────────────────────────────────────────────────────

  getReportCards(classId: string, academicYearId: string): Observable<ApiResponse<any[]>> {
    return this.http.get<ApiResponse<any[]>>(`${this.API}/report-cards/class/${classId}/generate?academicYearId=${academicYearId}`);
  }

  generateReportCards(params: { classId: string; sectionId?: string; academicYearId: string; studentIds: string[]; examType?: string }): Observable<ApiResponse<any>> {
    let url = `${this.API}/report-cards/class/${params.classId}/generate?academicYearId=${params.academicYearId}`;
    if (params.examType) url += `&examType=${encodeURIComponent(params.examType)}`;
    // Push the section filter to the backend so the bulk endpoint
    // only processes students in the picked section instead of
    // generating the whole class and discarding 3/4 in the UI.
    if (params.sectionId) url += `&sectionId=${encodeURIComponent(params.sectionId)}`;
    return this.http.post<ApiResponse<any>>(url, null);
  }

  getStudentReportCard(studentId: string, academicYearId: string, examType?: string): Observable<ApiResponse<any>> {
    let url = `${this.API}/report-cards/student/${studentId}?academicYearId=${academicYearId}`;
    if (examType) url += `&examType=${encodeURIComponent(examType)}`;
    return this.http.get<ApiResponse<any>>(url);
  }

  downloadReportCardPdf(studentId: string, academicYearId: string, tenantId: string, examType?: string): Observable<Blob> {
    let url = `${this.API}/report-cards/student/${studentId}/pdf?academicYearId=${academicYearId}&tenantId=${tenantId}`;
    if (examType) url += `&examType=${encodeURIComponent(examType)}`;
    return this.http.get(url, { responseType: 'blob' });
  }

  downloadAllReportCardPdfs(classId: string, academicYearId: string, tenantId: string, examType?: string): Observable<Blob> {
    let url = `${this.API}/report-cards/class/${classId}/pdf?academicYearId=${academicYearId}&tenantId=${tenantId}`;
    if (examType) url += `&examType=${encodeURIComponent(examType)}`;
    return this.http.get(url, { responseType: 'blob' });
  }

  /** Logged-in student's own report card for one (year, examType). */
  getMyReportCard(academicYearId: string, examType: string): Observable<ApiResponse<any>> {
    const url = `${this.API}/report-cards/student/me?academicYearId=${academicYearId}&examType=${encodeURIComponent(examType)}`;
    return this.http.get<ApiResponse<any>>(url);
  }

  /** Logged-in student's own report card PDF download. */
  downloadMyReportCardPdf(academicYearId: string, tenantId: string, examType: string): Observable<Blob> {
    const url = `${this.API}/report-cards/student/me/pdf?academicYearId=${academicYearId}&tenantId=${tenantId}&examType=${encodeURIComponent(examType)}`;
    return this.http.get(url, { responseType: 'blob' });
  }

  // ── FINAL (scheme-weighted) report cards ───────────────────────────────

  /** Logged-in student's scheme-weighted Final report card (null when no scheme). */
  getMyFinalReportCard(academicYearId: string): Observable<ApiResponse<any>> {
    const url = `${this.API}/report-cards/student/me/final?academicYearId=${academicYearId}`;
    return this.http.get<ApiResponse<any>>(url);
  }

  /** Admin — one student's Final report card. */
  getStudentFinalReportCard(studentId: string, academicYearId: string): Observable<ApiResponse<any>> {
    const url = `${this.API}/report-cards/student/${studentId}/final?academicYearId=${academicYearId}`;
    return this.http.get<ApiResponse<any>>(url);
  }

  /** Admin bulk Final generation for a class (optionally one section). */
  generateBulkFinalReportCards(classId: string, academicYearId: string, sectionId?: string): Observable<ApiResponse<any[]>> {
    let url = `${this.API}/report-cards/class/${classId}/final/generate?academicYearId=${academicYearId}`;
    if (sectionId) url += `&sectionId=${encodeURIComponent(sectionId)}`;
    return this.http.post<ApiResponse<any[]>>(url, null);
  }

  /** Student PDF download for the Final report card. */
  downloadMyFinalReportCardPdf(academicYearId: string, tenantId: string): Observable<Blob> {
    const url = `${this.API}/report-cards/student/me/final/pdf?academicYearId=${academicYearId}&tenantId=${tenantId}`;
    return this.http.get(url, { responseType: 'blob' });
  }

  /** Admin PDF download for one student's Final report card. */
  downloadFinalReportCardPdf(studentId: string, academicYearId: string, tenantId: string): Observable<Blob> {
    const url = `${this.API}/report-cards/student/${studentId}/final/pdf?academicYearId=${academicYearId}&tenantId=${tenantId}`;
    return this.http.get(url, { responseType: 'blob' });
  }

  /** Admin — Final (scheme Grand Total %) class rankings. */
  getFinalClassRankings(classId: string, academicYearId: string, sectionId?: string): Observable<ApiResponse<any[]>> {
    let url = `${this.API}/analytics/class/${classId}/final-rankings?academicYearId=${academicYearId}`;
    if (sectionId) url += `&sectionId=${encodeURIComponent(sectionId)}`;
    return this.http.get<ApiResponse<any[]>>(url);
  }

  // ── Exams ──────────────────────────────────────────────────────────────

  getExams(params?: { classId?: string; academicYearId?: string }): Observable<ApiResponse<any[]>> {
    let httpParams = new HttpParams();
    if (params?.classId) httpParams = httpParams.set('classId', params.classId);
    if (params?.academicYearId) httpParams = httpParams.set('academicYearId', params.academicYearId);
    return this.http.get<ApiResponse<any[]>>(`${this.API}/exams`, { params: httpParams });
  }

  getExamById(examId: string): Observable<ApiResponse<any>> {
    return this.http.get<ApiResponse<any>>(`${this.API}/exams/${examId}`);
  }

  createExam(exam: any): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.API}/exams`, exam);
  }

  updateExam(examId: string, exam: any): Observable<ApiResponse<any>> {
    return this.http.put<ApiResponse<any>>(`${this.API}/exams/${examId}`, exam);
  }

  getExamMarks(examId: string): Observable<ApiResponse<any[]>> {
    return this.http.get<ApiResponse<any[]>>(`${this.API}/exams/${examId}/marks`);
  }

  enterMarks(payload: { examId: string; marks: any[] }): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.API}/exams/marks`, payload);
  }

  lockMarks(examId: string): Observable<ApiResponse<any>> {
    return this.http.patch<ApiResponse<any>>(`${this.API}/exams/${examId}/lock-marks`, null);
  }

  unlockMarks(examId: string): Observable<ApiResponse<any>> {
    return this.http.patch<ApiResponse<any>>(`${this.API}/exams/${examId}/unlock-marks`, null);
  }

  /** Roster coverage for the Publish dialog — enrolled vs entered vs
   *  absent vs missing counts, plus a canPublish flag. */
  publishCheck(examId: string): Observable<ApiResponse<{
    examId: string;
    examName: string;
    published: boolean;
    enrolledCount: number;
    enteredCount: number;
    absentCount: number;
    missingCount: number;
    canPublish: boolean;
    missingStudentNames: string[];
  }>> {
    return this.http.get<ApiResponse<any>>(`${this.API}/exams/${examId}/publish-check`);
  }

  publishExam(examId: string): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.API}/exams/${examId}/publish`, null);
  }

  unpublishExam(examId: string): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.API}/exams/${examId}/unpublish`, null);
  }

  // Student marks
  getMyMarks(academicYearId?: string): Observable<ApiResponse<any[]>> {
    let params = new HttpParams();
    if (academicYearId) params = params.set('academicYearId', academicYearId);
    return this.http.get<ApiResponse<any[]>>(`${this.API}/exams/my-marks`, { params });
  }

  getStudentExamMarks(studentId: string): Observable<ApiResponse<any[]>> {
    return this.http.get<ApiResponse<any[]>>(`${this.API}/exams/student/${studentId}/marks`);
  }

  getExamCalendar(): Observable<ApiResponse<any[]>> {
    return this.http.get<ApiResponse<any[]>>(`${this.API}/exams/calendar`);
  }

  getExamResults(examId: string): Observable<ApiResponse<any>> {
    return this.http.get<ApiResponse<any>>(`${this.API}/exams/${examId}/results`);
  }

  deleteExam(examId: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/exams/${examId}`);
  }

  /**
   * Bulk-create exams from one Exam Config submission. Backend fans the
   * payload into individual Exam docs (one per pair × subject config),
   * skipping duplicates and impossible combinations.
   */
  bulkCreateExams(payload: BulkCreateExamRequest): Observable<ApiResponse<BulkCreateExamResponse>> {
    return this.http.post<ApiResponse<BulkCreateExamResponse>>(`${this.API}/exams/bulk`, payload);
  }

  /** List of existing Exam Configs (one per [year, examType]). */
  listExamConfigs(): Observable<ApiResponse<ExamConfigSummary[]>> {
    return this.http.get<ApiResponse<ExamConfigSummary[]>>(`${this.API}/exams/configs`);
  }

  /** Full pre-fill payload for the edit form. schemeId + slotKey narrow the
   *  group when two schemes share the same name prefix ("FA1"). */
  getExamConfigDetail(academicYearId: string, examType: string,
                      schemeId?: string | null, slotKey?: string | null): Observable<ApiResponse<ExamConfigDetail>> {
    let params = new HttpParams()
      .set('academicYearId', academicYearId)
      .set('examType', examType);
    if (schemeId) params = params.set('schemeId', schemeId);
    if (slotKey) params = params.set('slotKey', slotKey);
    return this.http.get<ApiResponse<ExamConfigDetail>>(`${this.API}/exams/configs/detail`, { params });
  }

  /** Light marks-status probe — drives the edit/delete warning popup. */
  getExamConfigMarksStatus(academicYearId: string, examType: string,
                           schemeId?: string | null, slotKey?: string | null): Observable<ApiResponse<{ anyMarksEntered: boolean }>> {
    let params = new HttpParams()
      .set('academicYearId', academicYearId)
      .set('examType', examType);
    if (schemeId) params = params.set('schemeId', schemeId);
    if (slotKey) params = params.set('slotKey', slotKey);
    return this.http.get<ApiResponse<{ anyMarksEntered: boolean }>>(`${this.API}/exams/configs/marks-status`, { params });
  }

  /** Wipe every exam + marks doc tied to this config. */
  deleteExamConfig(academicYearId: string, examType: string,
                   schemeId?: string | null, slotKey?: string | null): Observable<ApiResponse<{ deletedExams: number; deletedMarkDocs: number }>> {
    let params = new HttpParams()
      .set('academicYearId', academicYearId)
      .set('examType', examType);
    if (schemeId) params = params.set('schemeId', schemeId);
    if (slotKey) params = params.set('slotKey', slotKey);
    return this.http.delete<ApiResponse<{ deletedExams: number; deletedMarkDocs: number }>>(`${this.API}/exams/configs`, { params });
  }


  // ── MCQ ────────────────────────────────────────────────────────────────

  getMcqExams(): Observable<ApiResponse<any[]>> {
    return this.http.get<ApiResponse<any[]>>(`${this.API}/mcq/exams`);
  }

  createMcqExam(exam: any): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.API}/mcq/exams`, exam);
  }

  publishMcqExam(examId: string): Observable<ApiResponse<any>> {
    return this.http.patch<ApiResponse<any>>(`${this.API}/mcq/exams/${examId}/publish`, null);
  }

  getAvailableMcqExams(): Observable<ApiResponse<any[]>> {
    return this.http.get<ApiResponse<any[]>>(`${this.API}/mcq/exams/available`);
  }

  startMcqExam(examId: string): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.API}/mcq/exams/${examId}/start`, null);
  }

  submitMcqExam(examId: string, answers: number[]): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.API}/mcq/exams/${examId}/submit`, { answers });
  }

  getMcqQuestions(params?: { subjectId?: string; difficulty?: string }): Observable<ApiResponse<any[]>> {
    let httpParams = new HttpParams();
    if (params?.subjectId) httpParams = httpParams.set('subjectId', params.subjectId);
    if (params?.difficulty) httpParams = httpParams.set('difficulty', params.difficulty);
    return this.http.get<ApiResponse<any[]>>(`${this.API}/mcq/questions`, { params: httpParams });
  }

  createMcqQuestion(question: any): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.API}/mcq/questions`, question);
  }

  updateMcqQuestion(questionId: string, question: any): Observable<ApiResponse<any>> {
    return this.http.put<ApiResponse<any>>(`${this.API}/mcq/questions/${questionId}`, question);
  }

  deleteMcqQuestion(questionId: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/mcq/questions/${questionId}`);
  }

  // ── Dashboard ──────────────────────────────────────────────────────────

  getDashboard(academicYearId?: string): Observable<ApiResponse<any>> {
    let params = new HttpParams();
    if (academicYearId) params = params.set('academicYearId', academicYearId);
    return this.http.get<ApiResponse<any>>(`${this.API}/dashboard`, { params });
  }

  /** Class-wise fee breakdown for the school admin dashboard. */
  getFeesByClass(academicYearId?: string): Observable<ApiResponse<any[]>> {
    let params = new HttpParams();
    if (academicYearId) params = params.set('academicYearId', academicYearId);
    return this.http.get<ApiResponse<any[]>>(`${this.API}/dashboard/fees-by-class`, { params });
  }

  // ── Notifications ──────────────────────────────────────────────────────

  getNotifications(page = 0, size = 20): Observable<ApiResponse<PaginatedResponse<Notification>>> {
    const params = new HttpParams().set('page', page).set('size', size);
    return this.http.get<ApiResponse<PaginatedResponse<Notification>>>(`${this.API}/notifications`, { params });
  }

  // ── Homework completion tracking ─────────────────────────────────

  /** Teacher's roster popup — students who should have the homework
   *  + each one's done/pending status. */
  getHomeworkRoster(homeworkId: string): Observable<ApiResponse<{ homeworkId: string; students: any[]; doneCount: number }>> {
    return this.http.get<ApiResponse<any>>(`${this.API}/homework/${homeworkId}/roster`);
  }

  /** Toggle a student's completion. Teacher-only. */
  markHomeworkCompletion(homeworkId: string, studentId: string, status: 'DONE' | 'HALF' | 'PENDING'): Observable<ApiResponse<void>> {
    return this.http.post<ApiResponse<void>>(
        `${this.API}/homework/${homeworkId}/completion`, { studentId, status });
  }

  /** Batch save the whole roster from the Roster page — status + remark
   *  per student, in one round trip. When {@code notifyUndone} is
   *  true, the backend also fires a reminder notification to every
   *  student still marked PENDING (HALF-done are NOT reminded). */
  batchSaveHomeworkCompletions(
    homeworkId: string,
    entries: { studentId: string; status: 'DONE' | 'HALF' | 'PENDING'; remark: string }[],
    notifyUndone: boolean,
  ): Observable<ApiResponse<{ saved: number; notified: number }>> {
    return this.http.put<ApiResponse<any>>(
        `${this.API}/homework/${homeworkId}/completions`,
        { entries, notifyUndone });
  }

  /** Student's own status for a specific homework. */
  getMyHomeworkCompletion(homeworkId: string): Observable<ApiResponse<{ homeworkId: string; done: boolean }>> {
    return this.http.get<ApiResponse<any>>(`${this.API}/homework/${homeworkId}/my-completion`);
  }

  /** Batched status map — legacy boolean form for the dashboard's
   *  done/pending count. */
  getMyHomeworkStatusBatch(homeworkIds: string[]): Observable<ApiResponse<Record<string, boolean>>> {
    return this.http.post<ApiResponse<Record<string, boolean>>>(
        `${this.API}/homework/status-batch`, homeworkIds);
  }

  /** Teacher accordion feed — per homework, the roll of students who
   *  are still not fully done. Feeds the inline "Not done ({{n}})"
   *  panel on each teacher Homework list card. Batched so one page
   *  render → one request, no matter how many homeworks on it. */
  getHomeworkUndoneBatch(homeworkIds: string[]): Observable<ApiResponse<Record<string, Array<{studentId: string; fullName: string; rollNumber: string | null; status: 'HALF' | 'PENDING' | null}>>>> {
    return this.http.post<ApiResponse<any>>(
        `${this.API}/homework/undone-batch`, homeworkIds);
  }

  /** Rich batched status map — returns "DONE" | "HALF" | "PENDING" |
   *  null per homeworkId. Null means the teacher has never touched
   *  this student's entry for that homework. Used by the student
   *  Homework list chip so it can distinguish "not marked" from
   *  "explicitly marked not done". */
  getMyHomeworkStatusBatchFull(homeworkIds: string[]): Observable<ApiResponse<Record<string, 'DONE' | 'HALF' | 'PENDING' | null>>> {
    return this.http.post<ApiResponse<any>>(
        `${this.API}/homework/status-batch-full`, homeworkIds);
  }

  /** Student's own entry per homework: status, the teacher's remark and
   *  when it was marked. Homework with no entry is left out of the map. */
  getMyHomeworkEntries(homeworkIds: string[]): Observable<ApiResponse<Record<string, { status: 'DONE' | 'HALF' | 'PENDING' | null; remark: string | null; markedAt: string | null }>>> {
    return this.http.post<ApiResponse<any>>(
        `${this.API}/homework/my-entries`, homeworkIds);
  }

  /** Homework page fetch — same inbox endpoint with the two optional
   *  filters (type=HOMEWORK + date=yyyy-MM-dd) so the server returns
   *  only relevant rows. Payload stays constant regardless of how many
   *  other notifications the user has accumulated.
   *
   *  When {@code sentByMe} is true, the server switches to the sender
   *  scope — used by the teacher variant which wants "homework I sent
   *  on this date" rather than "homework in my inbox".  */
  getHomeworkNotifications(date: string, page = 0, size = 50, sentByMe = false): Observable<ApiResponse<PaginatedResponse<Notification>>> {
    let params = new HttpParams()
      .set('page', page)
      .set('size', size)
      .set('type', 'HOMEWORK')
      .set('date', date);
    if (sentByMe) params = params.set('sentByMe', true);
    return this.http.get<ApiResponse<PaginatedResponse<Notification>>>(`${this.API}/notifications`, { params });
  }

  /** Range variant of {@link getHomeworkNotifications} — inclusive
   *  {@code dateFrom} → {@code dateTo}. Used by the student Homework
   *  page which defaults to today−3 → today so a student doesn't miss
   *  work assigned earlier in the week. */
  getHomeworkNotificationsRange(dateFrom: string, dateTo: string, page = 0, size = 50, sentByMe = false): Observable<ApiResponse<PaginatedResponse<Notification>>> {
    let params = new HttpParams()
      .set('page', page)
      .set('size', size)
      .set('type', 'HOMEWORK')
      .set('dateFrom', dateFrom)
      .set('dateTo', dateTo);
    if (sentByMe) params = params.set('sentByMe', true);
    return this.http.get<ApiResponse<PaginatedResponse<Notification>>>(`${this.API}/notifications`, { params });
  }

  sendNotification(notification: Partial<Notification>): Observable<ApiResponse<Notification>> {
    return this.http.post<ApiResponse<Notification>>(`${this.API}/notifications`, notification);
  }

  markNotificationRead(id: string): Observable<ApiResponse<void>> {
    return this.http.patch<ApiResponse<void>>(`${this.API}/notifications/${id}/read`, null);
  }

  /** Marks everything in my inbox as read; data is how many changed. */
  markAllNotificationsRead(): Observable<ApiResponse<number>> {
    return this.http.patch<ApiResponse<number>>(`${this.API}/notifications/read-all`, null);
  }

  getUnreadNotificationCount(): Observable<ApiResponse<number>> {
    return this.http.get<ApiResponse<number>>(`${this.API}/notifications/unread-count`);
  }

  // ── Exam Types catalog (FA / SA / OTHER + user-defined) ───────────────

  getExamTypes(includeArchived = false): Observable<ApiResponse<any[]>> {
    const params = new HttpParams().set('includeArchived', includeArchived);
    return this.http.get<ApiResponse<any[]>>(`${this.API}/exam-types`, { params });
  }

  createExamType(e: any): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.API}/exam-types`, e);
  }

  updateExamType(id: string, e: any): Observable<ApiResponse<any>> {
    return this.http.put<ApiResponse<any>>(`${this.API}/exam-types/${id}`, e);
  }

  archiveExamType(id: string): Observable<ApiResponse<any>> {
    return this.http.patch<ApiResponse<any>>(`${this.API}/exam-types/${id}/archive`, null);
  }

  restoreExamType(id: string): Observable<ApiResponse<any>> {
    return this.http.patch<ApiResponse<any>>(`${this.API}/exam-types/${id}/restore`, null);
  }

  deleteExamType(id: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/exam-types/${id}`);
  }

  // ── Exam Schemes (slot-based scheme + rollout) ────────────────────────

  getExamSchemes(includeArchived = false, academicYearId?: string): Observable<ApiResponse<any[]>> {
    let params = new HttpParams().set('includeArchived', includeArchived);
    if (academicYearId) params = params.set('academicYearId', academicYearId);
    return this.http.get<ApiResponse<any[]>>(`${this.API}/exam-schemes`, { params });
  }

  createExamScheme(e: any): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.API}/exam-schemes`, e);
  }

  updateExamScheme(id: string, e: any): Observable<ApiResponse<any>> {
    return this.http.put<ApiResponse<any>>(`${this.API}/exam-schemes/${id}`, e);
  }

  archiveExamScheme(id: string): Observable<ApiResponse<any>> {
    return this.http.patch<ApiResponse<any>>(`${this.API}/exam-schemes/${id}/archive`, null);
  }

  restoreExamScheme(id: string): Observable<ApiResponse<any>> {
    return this.http.patch<ApiResponse<any>>(`${this.API}/exam-schemes/${id}/restore`, null);
  }

  deleteExamScheme(id: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/exam-schemes/${id}`);
  }

  getExamSchemeRolloutStatus(id: string): Observable<ApiResponse<Array<{
    slotKey: string; slotLabel: string; created: number; totalExpected: number;
  }>>> {
    return this.http.get<ApiResponse<any>>(`${this.API}/exam-schemes/${id}/rollout/status`);
  }

  getSubjectsForScheme(id: string): Observable<ApiResponse<Array<{
    subjectId: string; name: string; coreSubject: boolean; classNames: string[];
  }>>> {
    return this.http.get<ApiResponse<any>>(`${this.API}/exam-schemes/${id}/subjects`);
  }

  rolloutExamSchemeSlot(id: string, slotKey: string, examName?: string): Observable<ApiResponse<{
    created: number; skippedExisting: number; skippedNoSubjects: number;
  }>> {
    let params = new HttpParams();
    if (examName && examName.trim()) params = params.set('examName', examName.trim());
    return this.http.post<ApiResponse<any>>(
      `${this.API}/exam-schemes/${id}/slots/${slotKey}/rollout`, null, { params });
  }

  // ── Notification Templates ────────────────────────────────────────────

  getNotificationTemplates(): Observable<ApiResponse<any[]>> {
    return this.http.get<ApiResponse<any[]>>(`${this.API}/notification-templates`);
  }

  createNotificationTemplate(tpl: any): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.API}/notification-templates`, tpl);
  }

  updateNotificationTemplate(id: string, tpl: any): Observable<ApiResponse<any>> {
    return this.http.put<ApiResponse<any>>(`${this.API}/notification-templates/${id}`, tpl);
  }

  deleteNotificationTemplate(id: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/notification-templates/${id}`);
  }

  // ── Notification Rules (auto triggers) ────────────────────────────────

  getNotificationRules(): Observable<ApiResponse<any[]>> {
    return this.http.get<ApiResponse<any[]>>(`${this.API}/notification-rules`);
  }

  updateNotificationRule(id: string, rule: any): Observable<ApiResponse<any>> {
    return this.http.put<ApiResponse<any>>(`${this.API}/notification-rules/${id}`, rule);
  }

  resetNotificationRules(): Observable<ApiResponse<any[]>> {
    return this.http.post<ApiResponse<any[]>>(`${this.API}/notification-rules/reset`, null);
  }

  // ── Notification history (for the current user's Sent tab) ────────────

  getSentNotifications(page = 0, size = 20): Observable<ApiResponse<any>> {
    const params = new HttpParams()
      .set('page', page)
      .set('size', size)
      .set('sentByMe', true);
    return this.http.get<ApiResponse<any>>(`${this.API}/notifications`, { params });
  }

  // ── SMS Notifications (tenant-side, read-only) ────────────────────────
  /** Tenant's own SMS settings — read-only for school admin. */
  getMySmsSettings(): Observable<ApiResponse<TenantSmsSettingsDto>> {
    return this.http.get<ApiResponse<TenantSmsSettingsDto>>(`${this.API}/sms/settings`);
  }

  /** Paginated SMS audit log for the current tenant. Phone numbers are
   *  masked in the response — admins see enough to identify the parent
   *  without exposing full phones in screenshots.
   *
   *  <p>All filter args are optional and stack as ANDs on the backend:
   *  - `trigger`: exact SmsTrigger name
   *  - `status`: CSV of statuses ("SENT,DELIVERED" for the "Sent" bucket,
   *    "FAILED,SKIPPED" for "Not Sent")
   *  - `dateFrom` / `dateTo`: ISO date (`yyyy-MM-dd`) or full instant
   */
  getMySmsAuditLogs(
    page = 0, size = 25,
    filter?: { trigger?: string; status?: string; dateFrom?: string; dateTo?: string; classLabel?: string },
  ): Observable<ApiResponse<PaginatedResponse<SmsAuditLogDto>>> {
    let params = new HttpParams().set('page', page).set('size', size);
    if (filter?.trigger)    params = params.set('trigger', filter.trigger);
    if (filter?.status)     params = params.set('status', filter.status);
    if (filter?.dateFrom)   params = params.set('dateFrom', filter.dateFrom);
    if (filter?.dateTo)     params = params.set('dateTo', filter.dateTo);
    if (filter?.classLabel) params = params.set('classLabel', filter.classLabel);
    return this.http.get<ApiResponse<PaginatedResponse<SmsAuditLogDto>>>(
      `${this.API}/sms/audit-logs`, { params });
  }

  /** Test SMS to admin's own phone. Bypasses trigger-enabled check but
   *  still respects tenant-enabled + budget. */
  sendTestSms(phone: string): Observable<ApiResponse<SmsAuditLogDto>> {
    return this.http.post<ApiResponse<SmsAuditLogDto>>(`${this.API}/sms/test`, { phone });
  }

  /** Broadcast a custom SMS to a chosen audience. The backend fans out
   *  async — this Observable resolves once the queue accepts the batch
   *  (not when delivery completes). Watch the audit log for delivery
   *  status row by row. Returns the post-dedupe recipient count so the
   *  UI can confirm the audience size in the success message. */
  sendCustomNoticeSms(req: SendCustomNoticeRequest): Observable<ApiResponse<SendCustomNoticeResponse>> {
    return this.http.post<ApiResponse<SendCustomNoticeResponse>>(
      `${this.API}/sms/custom-notice`, req);
  }

  /** Build the picker for the "Send today's absent SMS" flow. Returns
   *  every student absent in any attendance batch today, deduped by
   *  studentId, with class label + masked parent phone + already-sent
   *  flag for idempotency display. */
  listAbsentToday(): Observable<ApiResponse<AbsentTodayDto[]>> {
    return this.http.get<ApiResponse<AbsentTodayDto[]>>(`${this.API}/sms/absent-today`);
  }

  /** Send absence-alert SMS for the picked studentIds. The backend
   *  idempotency-guards against rows already sent today, so a
   *  double-click is safe — it won't re-send. Returns the three
   *  counters (queued / alreadySent / noPhone) for snackbar feedback. */
  sendAbsentTodaySms(studentIds: string[]): Observable<ApiResponse<SendAbsentTodayResponse>> {
    return this.http.post<ApiResponse<SendAbsentTodayResponse>>(
      `${this.API}/sms/send-absent-today`, { studentIds });
  }

  /** Read-only view of THIS tenant's per-trigger DLT templates. Empty
   *  map when Super Admin hasn't pasted anything yet. Used by the
   *  school admin's SMS page for "available templates" badges. */
  getMySmsTemplates(): Observable<ApiResponse<SmsTemplateConfig>> {
    return this.http.get<ApiResponse<SmsTemplateConfig>>(`${this.API}/sms/templates`);
  }

  /** Send a holiday / closure SMS. Vars map to var1/var2/var3 in the
   *  school's HOLIDAY_NOTICE template. 4xx with a clear error message
   *  if the template hasn't been configured by Super Admin yet. */
  sendHolidayNoticeSms(req: SendHolidayNoticeRequest): Observable<ApiResponse<SendHolidayNoticeResponse>> {
    return this.http.post<ApiResponse<SendHolidayNoticeResponse>>(
      `${this.API}/sms/holiday-notice`, req);
  }

  /** Send an event SMS — fired from the per-event "Send SMS" action on
   *  the school admin's Events page. eventName / eventDate / venue map
   *  to var1/var2/var3 in the school's EVENT_NOTICE template. */
  sendEventNoticeSms(req: SendEventNoticeRequest): Observable<ApiResponse<SendEventNoticeResponse>> {
    return this.http.post<ApiResponse<SendEventNoticeResponse>>(
      `${this.API}/sms/event-notice`, req);
  }

  /** Fan a per-student RESULT_COMBINED SMS out across every (classId,
   *  sectionId) pair in the request. Each parent gets a personalised
   *  body (var1=child name, var2="<class> <section> in <exam>",
   *  var3=per-subject + total). Phone numbers come from BOTH
   *  Student.parentPhone and linked Parent User accounts, deduped by
   *  phone server-side. */
  sendResultNoticeSms(req: SendResultNoticeRequest): Observable<ApiResponse<SendResultNoticeResponse>> {
    return this.http.post<ApiResponse<SendResultNoticeResponse>>(
      `${this.API}/sms/result-notice`, req);
  }

  /** Picker for the "Publish Result SMS" card — only exam types that
   *  have at least one Exam document in the tenant (catalog types that
   *  were never used drop out), each grouped with the (classId,
   *  sectionId) pairs they appear in so the section dropdown can be
   *  narrowed by the picked exam type. */
  getConductedResultExamTypes(): Observable<ApiResponse<ConductedExamType[]>> {
    return this.http.get<ApiResponse<ConductedExamType[]>>(
      `${this.API}/sms/result-notice/exam-types`);
  }

  // ── SMS Notifications (super admin — full control) ────────────────────
  /** List every tenant with their SMS config — drives the super admin table. */
  getAllTenantSmsSettings(): Observable<ApiResponse<TenantSmsSettingsDto[]>> {
    return this.http.get<ApiResponse<TenantSmsSettingsDto[]>>(`${this.API}/super/sms/tenants`);
  }

  /** One tenant's SMS config — for the per-tenant edit drawer. */
  getTenantSmsSettings(tenantId: string): Observable<ApiResponse<TenantSmsSettingsDto>> {
    return this.http.get<ApiResponse<TenantSmsSettingsDto>>(
      `${this.API}/super/sms/tenants/${tenantId}`);
  }

  /** Patch a tenant's SMS settings. Only fields present in the payload
   *  are applied — supports per-checkbox toggles without resending all. */
  updateTenantSmsSettings(
    tenantId: string,
    patch: UpdateTenantSmsSettingsRequest,
  ): Observable<ApiResponse<TenantSmsSettingsDto>> {
    return this.http.put<ApiResponse<TenantSmsSettingsDto>>(
      `${this.API}/super/sms/tenants/${tenantId}`, patch);
  }

  /** Hard-delete a tenant's SMS settings row. Distinct from "set enabled
   *  to false" — DELETE removes the document so the tenant returns to the
   *  default "no SMS settings exist" state. Used by the Super Admin to
   *  off-board a school or clean up orphaned rows whose tenant was
   *  already deleted. Idempotent — backend returns 200 even if the row
   *  didn't exist. */
  deleteTenantSmsSettings(tenantId: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(
      `${this.API}/super/sms/tenants/${tenantId}`);
  }

  /** Super Admin: read a tenant's per-trigger templates. Drives the
   *  expanded panel on the SMS Control accordion table. */
  getTenantSmsTemplates(tenantId: string): Observable<ApiResponse<SmsTemplateConfig>> {
    return this.http.get<ApiResponse<SmsTemplateConfig>>(
      `${this.API}/super/sms/tenants/${tenantId}/templates`);
  }

  /** Super Admin: upsert a tenant's per-trigger templates. Send the
   *  COMPLETE map — entries that are all-blank get pruned by the
   *  backend. Returns the canonical persisted map. */
  upsertTenantSmsTemplates(
    tenantId: string,
    templates: SmsTemplateConfig,
  ): Observable<ApiResponse<SmsTemplateConfig>> {
    return this.http.put<ApiResponse<SmsTemplateConfig>>(
      `${this.API}/super/sms/tenants/${tenantId}/templates`, templates);
  }

  // ── Publish Result ────────────────────────────────────────────────────
  // Backend exposes /publish-result for the actual fan-out and a sibling
  // /publish-result/preview that returns recipient counts + a sample
  // body so the admin can sanity-check before sending. Both endpoints
  // accept the same payload shape (we set republish=false on preview).

  previewPublishResult(scope: PublishResultScope): Observable<ApiResponse<PublishResultPreview>> {
    return this.http.post<ApiResponse<PublishResultPreview>>(
      `${this.API}/notifications/publish-result/preview`,
      { ...scope, republish: false });
  }

  publishResult(scope: PublishResultScope, republish: boolean): Observable<ApiResponse<PublishResultResult>> {
    return this.http.post<ApiResponse<PublishResultResult>>(
      `${this.API}/notifications/publish-result`,
      { ...scope, republish });
  }

  // ── WhatsApp ───────────────────────────────────────────────────────────

  sendWhatsAppMessage(req: SendWhatsAppRequest): Observable<ApiResponse<WhatsAppMessage>> {
    return this.http.post<ApiResponse<WhatsAppMessage>>(`${this.API}/whatsapp/send`, req);
  }

  getWhatsAppMessages(page = 0, size = 20): Observable<ApiResponse<PaginatedResponse<WhatsAppMessage>>> {
    const params = new HttpParams().set('page', page).set('size', size);
    return this.http.get<ApiResponse<PaginatedResponse<WhatsAppMessage>>>(`${this.API}/whatsapp/messages`, { params });
  }

  getWhatsAppMessageById(messageId: string): Observable<ApiResponse<WhatsAppMessage>> {
    return this.http.get<ApiResponse<WhatsAppMessage>>(`${this.API}/whatsapp/messages/${messageId}`);
  }

  resolveWhatsAppRecipients(recipientType: 'CLASS' | 'INDIVIDUAL', classId?: string, parentIds?: string[]): Observable<ApiResponse<WhatsAppRecipientInfo[]>> {
    const body: any = { recipientType };
    if (classId) body.classId = classId;
    if (parentIds) body.parentIds = parentIds;
    return this.http.post<ApiResponse<WhatsAppRecipientInfo[]>>(`${this.API}/whatsapp/resolve-recipients`, body);
  }

  uploadWhatsAppMedia(file: File): Observable<ApiResponse<{ url: string; fileName: string; mimeType: string }>> {
    const formData = new FormData();
    formData.append('file', file);
    return this.http.post<ApiResponse<{ url: string; fileName: string; mimeType: string }>>(`${this.API}/whatsapp/upload-media`, formData);
  }

  // ── Super Admin: Tenants ───────────────────────────────────────────────

  getTenants(page = 0, size = 20, params?: { status?: string; search?: string }): Observable<ApiResponse<PaginatedResponse<Tenant>>> {
    let httpParams = new HttpParams().set('page', page).set('size', size);
    if (params?.status) httpParams = httpParams.set('status', params.status);
    if (params?.search) httpParams = httpParams.set('search', params.search);
    return this.http.get<ApiResponse<PaginatedResponse<Tenant>>>(`${this.API}/super/tenants`, { params: httpParams });
  }

  getTenantById(tenantId: string): Observable<ApiResponse<Tenant>> {
    return this.http.get<ApiResponse<Tenant>>(`${this.API}/super/tenants/${tenantId}`);
  }

  createTenant(req: CreateTenantRequest): Observable<ApiResponse<Tenant>> {
    return this.http.post<ApiResponse<Tenant>>(`${this.API}/super/tenants`, req);
  }

  updateTenant(tenantId: string, req: any): Observable<ApiResponse<Tenant>> {
    return this.http.put<ApiResponse<Tenant>>(`${this.API}/super/tenants/${tenantId}`, req);
  }

  changeTenantStatus(tenantId: string, status: string, reason?: string): Observable<ApiResponse<void>> {
    return this.http.patch<ApiResponse<void>>(`${this.API}/super/tenants/${tenantId}/status`, { status, reason });
  }

  deleteTenant(tenantId: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/super/tenants/${tenantId}`);
  }

  getTenantFeatures(tenantId: string): Observable<ApiResponse<Record<string, boolean>>> {
    return this.http.get<ApiResponse<Record<string, boolean>>>(`${this.API}/super/tenants/${tenantId}/features`);
  }

  updateTenantFeatures(tenantId: string, featureFlags: Record<string, boolean>): Observable<ApiResponse<Record<string, boolean>>> {
    return this.http.put<ApiResponse<Record<string, boolean>>>(`${this.API}/super/tenants/${tenantId}/features`, featureFlags);
  }

  enableTenantFeature(tenantId: string, featureKey: string): Observable<ApiResponse<void>> {
    return this.http.patch<ApiResponse<void>>(`${this.API}/super/tenants/${tenantId}/features/${featureKey}/enable`, null);
  }

  disableTenantFeature(tenantId: string, featureKey: string): Observable<ApiResponse<void>> {
    return this.http.patch<ApiResponse<void>>(`${this.API}/super/tenants/${tenantId}/features/${featureKey}/disable`, null);
  }

  getGlobalStats(): Observable<ApiResponse<any>> {
    return this.http.get<ApiResponse<any>>(`${this.API}/super/tenants/stats`);
  }

  // ── Settings ───────────────────────────────────────────────────────────

  getSettings(): Observable<ApiResponse<any>> {
    return this.http.get<ApiResponse<any>>(`${this.API}/settings`);
  }

  updateSettings(settings: any): Observable<ApiResponse<any>> {
    return this.http.put<ApiResponse<any>>(`${this.API}/settings`, settings);
  }

  // ── Events ─────────────────────────────────────────────────────────────

  getEvents(params?: { from?: string; to?: string; academicYearId?: string; year?: number; month?: number }): Observable<ApiResponse<any[]>> {
    let httpParams = new HttpParams();
    if (params?.from) httpParams = httpParams.set('from', params.from);
    if (params?.to) httpParams = httpParams.set('to', params.to);
    if (params?.academicYearId) httpParams = httpParams.set('academicYearId', params.academicYearId);
    if (params?.year != null) httpParams = httpParams.set('year', String(params.year));
    if (params?.month != null) httpParams = httpParams.set('month', String(params.month));
    return this.http.get<ApiResponse<any[]>>(`${this.API}/events`, { params: httpParams });
  }

  getHolidays(params?: { academicYearId?: string; year?: number; month?: number }): Observable<ApiResponse<any[]>> {
    let httpParams = new HttpParams();
    if (params?.academicYearId) httpParams = httpParams.set('academicYearId', params.academicYearId);
    if (params?.year != null) httpParams = httpParams.set('year', String(params.year));
    if (params?.month != null) httpParams = httpParams.set('month', String(params.month));
    return this.http.get<ApiResponse<any[]>>(`${this.API}/events/holidays`, { params: httpParams });
  }

  createEvent(event: any): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.API}/events`, event);
  }

  updateEvent(eventId: string, event: any): Observable<ApiResponse<any>> {
    return this.http.put<ApiResponse<any>>(`${this.API}/events/${eventId}`, event);
  }

  deleteEvent(eventId: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/events/${eventId}`);
  }

  // ── Fees ───────────────────────────────────────────────────────────────

  getFeeStructures(academicYearId: string, classId?: string): Observable<ApiResponse<FeeStructure[]>> {
    let params = new HttpParams().set('academicYearId', academicYearId);
    if (classId) params = params.set('classId', classId);
    return this.http.get<ApiResponse<FeeStructure[]>>(`${this.API}/fees/structures`, { params });
  }

  /** Set the same fee heads and amounts on one or more classes. */
  applyFeesToClasses(req: BulkFeeStructureRequest): Observable<ApiResponse<FeeStructure[]>> {
    return this.http.post<ApiResponse<FeeStructure[]>>(`${this.API}/fees/structures/bulk`, req);
  }

  /** A class's yearly fee over the last six academic years. */
  getFeeTrend(academicYearId: string, classId: string): Observable<ApiResponse<FeeTrendPoint[]>> {
    const params = new HttpParams().set('academicYearId', academicYearId).set('classId', classId);
    return this.http.get<ApiResponse<FeeTrendPoint[]>>(`${this.API}/fees/structures/trend`, { params });
  }

  getFeeTemplates(): Observable<ApiResponse<FeeTemplate[]>> {
    return this.http.get<ApiResponse<FeeTemplate[]>>(`${this.API}/fees/templates`);
  }

  createFeeTemplate(req: SaveFeeTemplateRequest): Observable<ApiResponse<FeeTemplate>> {
    return this.http.post<ApiResponse<FeeTemplate>>(`${this.API}/fees/templates`, req);
  }

  updateFeeTemplate(templateId: string, req: SaveFeeTemplateRequest): Observable<ApiResponse<FeeTemplate>> {
    return this.http.put<ApiResponse<FeeTemplate>>(`${this.API}/fees/templates/${templateId}`, req);
  }

  deleteFeeTemplate(templateId: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/fees/templates/${templateId}`);
  }

  deleteFeeStructure(id: string): Observable<ApiResponse<any>> {
    return this.http.delete<ApiResponse<any>>(`${this.API}/fees/structures/${id}`);
  }

  getStudentFeePayments(studentId: string): Observable<ApiResponse<any[]>> {
    return this.http.get<ApiResponse<any[]>>(`${this.API}/fees/payments/student/${studentId}`);
  }

  getStudentFeeDetails(studentId: string, academicYearId: string): Observable<ApiResponse<any>> {
    let params = new HttpParams().set('academicYearId', academicYearId);
    return this.http.get<ApiResponse<any>>(`${this.API}/fees/student/${studentId}`, { params });
  }

  createFeePayment(payment: any): Observable<ApiResponse<any>> {
    return this.http.post<ApiResponse<any>>(`${this.API}/fees/payments`, payment);
  }

  updateFeePayment(id: string, payment: any): Observable<ApiResponse<any>> {
    return this.http.put<ApiResponse<any>>(`${this.API}/fees/payments/${id}`, payment);
  }

  deleteFeePayment(id: string): Observable<ApiResponse<any>> {
    return this.http.delete<ApiResponse<any>>(`${this.API}/fees/payments/${id}`);
  }

  // ── Student Fee Ledgers (new — one document per student+year) ─────────

  /** Collection summary for one year, with a row per class. */
  getFeeOverview(academicYearId: string): Observable<ApiResponse<FeeOverview>> {
    const params = new HttpParams().set('academicYearId', academicYearId);
    return this.http.get<ApiResponse<FeeOverview>>(`${this.API}/fee-ledgers/overview`, { params });
  }

  /** Collected vs pending for the last six years, optionally for one class. */
  getYearlyFeeCollection(academicYearId: string, classId?: string): Observable<ApiResponse<YearlyFeeCollection[]>> {
    let params = new HttpParams().set('academicYearId', academicYearId);
    if (classId) params = params.set('classId', classId);
    return this.http.get<ApiResponse<YearlyFeeCollection[]>>(`${this.API}/fee-ledgers/yearly`, { params });
  }

  /** Every student of a class with their fee position, ledger or not. */
  getFeeRoster(academicYearId: string, classId: string): Observable<ApiResponse<FeeRosterRow[]>> {
    const params = new HttpParams().set('academicYearId', academicYearId).set('classId', classId);
    return this.http.get<ApiResponse<FeeRosterRow[]>>(`${this.API}/fee-ledgers/roster`, { params });
  }

  getFeeLedgers(params?: {
    academicYearId?: string;
    classId?: string;
    sectionId?: string;
    status?: LedgerStatus;
  }): Observable<ApiResponse<StudentFeeLedger[]>> {
    let p = new HttpParams();
    if (params?.academicYearId) p = p.set('academicYearId', params.academicYearId);
    if (params?.classId) p = p.set('classId', params.classId);
    if (params?.sectionId) p = p.set('sectionId', params.sectionId);
    if (params?.status) p = p.set('status', params.status);
    return this.http.get<ApiResponse<StudentFeeLedger[]>>(`${this.API}/fee-ledgers`, { params: p });
  }

  /** Get-or-create the ledger for a (student, year) pair. */
  getFeeLedgerForStudent(studentId: string, academicYearId: string): Observable<ApiResponse<StudentFeeLedger>> {
    const p = new HttpParams().set('studentId', studentId).set('academicYearId', academicYearId);
    return this.http.get<ApiResponse<StudentFeeLedger>>(`${this.API}/fee-ledgers/for-student`, { params: p });
  }

  getFeeLedgerById(ledgerId: string): Observable<ApiResponse<StudentFeeLedger>> {
    return this.http.get<ApiResponse<StudentFeeLedger>>(`${this.API}/fee-ledgers/${ledgerId}`);
  }

  appendFeePayment(ledgerId: string, req: AppendPaymentRequest): Observable<ApiResponse<StudentFeeLedger>> {
    return this.http.post<ApiResponse<StudentFeeLedger>>(`${this.API}/fee-ledgers/${ledgerId}/payments`, req);
  }

  updateFeeLedgerPayment(ledgerId: string, paymentId: string, req: UpdateLedgerPaymentRequest): Observable<ApiResponse<StudentFeeLedger>> {
    return this.http.put<ApiResponse<StudentFeeLedger>>(`${this.API}/fee-ledgers/${ledgerId}/payments/${paymentId}`, req);
  }

  voidFeeLedgerPayment(ledgerId: string, paymentId: string, req?: VoidPaymentRequest): Observable<ApiResponse<StudentFeeLedger>> {
    return this.http.post<ApiResponse<StudentFeeLedger>>(`${this.API}/fee-ledgers/${ledgerId}/payments/${paymentId}/void`, req || {});
  }

  deleteFeeLedger(ledgerId: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/fee-ledgers/${ledgerId}`);
  }

  /** Set surcharge + concession on one student's ledger (with fixed
   *  dropdown reasons). Backend recomputes totalDue + balance + status
   *  and appends an ADJUST correction so the audit trail records the
   *  edit. */
  adjustFeeLedger(ledgerId: string, req: AdjustFeeRequest): Observable<ApiResponse<StudentFeeLedger>> {
    return this.http.put<ApiResponse<StudentFeeLedger>>(
      `${this.API}/fee-ledgers/${ledgerId}/adjust`, req);
  }

  migrateLegacyFeePayments(): Observable<ApiResponse<{ legacyCount: number; migratedLedgers: number; migratedPayments: number; skipped: number }>> {
    return this.http.post<ApiResponse<{ legacyCount: number; migratedLedgers: number; migratedPayments: number; skipped: number }>>(
      `${this.API}/fee-ledgers/migrate-legacy`, {});
  }

  /** Fire an in-app fee-due reminder to the student's parents (+ student
   *  account if any). Returns the count of recipients reached. */
  notifyFeeDue(payload: { studentId: string; academicYearId: string; outstandingAmount: number }): Observable<ApiResponse<number>> {
    return this.http.post<ApiResponse<number>>(`${this.API}/fee-ledgers/notify-due`, payload);
  }

  /** Flip a student's hostel enrollment inline from the Fee Payments row.
   *  Server updates Student.hostelEnrolled + refreshes the ledger's
   *  hostel line from the class-level FeeStructure.hostelAmount.
   *  Returns the fresh ledger so the row can patch in place. */
  setStudentHostelEnrollment(payload: {
    studentId: string;
    academicYearId: string;
    hostelEnrolled: boolean;
    hostelPlan?: string;
  }): Observable<ApiResponse<StudentFeeLedger>> {
    return this.http.patch<ApiResponse<StudentFeeLedger>>(
      `${this.API}/fee-ledgers/hostel-enrollment`, payload);
  }

  // ── Feature Management ───────────────────────────────────────────────
  getFeatureCatalog(): Observable<ApiResponse<any[]>> {
    return this.http.get<ApiResponse<any[]>>(`${this.API}/super/features/catalog`);
  }

  getSchoolFeatures(tenantId: string): Observable<ApiResponse<SchoolFeatureResponse>> {
    return this.http.get<ApiResponse<SchoolFeatureResponse>>(`${this.API}/super/features/schools/${tenantId}`);
  }

  toggleFeature(tenantId: string, req: FeatureToggleRequest): Observable<ApiResponse<Record<string, boolean>>> {
    return this.http.put<ApiResponse<Record<string, boolean>>>(`${this.API}/super/features/schools/${tenantId}/toggle`, req);
  }

  bulkToggleFeatures(tenantId: string, req: BulkFeatureToggleRequest): Observable<ApiResponse<Record<string, boolean>>> {
    return this.http.put<ApiResponse<Record<string, boolean>>>(`${this.API}/super/features/schools/${tenantId}/bulk`, req);
  }

  getFeatureAuditLog(tenantId: string, page = 0, size = 20): Observable<ApiResponse<PaginatedResponse<FeatureAuditLog>>> {
    const params = new HttpParams().set('page', page).set('size', size);
    return this.http.get<ApiResponse<PaginatedResponse<FeatureAuditLog>>>(`${this.API}/super/features/schools/${tenantId}/audit`, { params });
  }

  undoFeatureToggle(tenantId: string, auditId: string): Observable<ApiResponse<void>> {
    return this.http.post<ApiResponse<void>>(`${this.API}/super/features/schools/${tenantId}/audit/${auditId}/undo`, null);
  }

  applyFeatureTemplate(tenantId: string, templateId: string): Observable<ApiResponse<Record<string, boolean>>> {
    return this.http.post<ApiResponse<Record<string, boolean>>>(`${this.API}/super/features/schools/${tenantId}/apply-template`, { templateId });
  }

  getFeatureTemplates(): Observable<ApiResponse<FeatureTemplate[]>> {
    return this.http.get<ApiResponse<FeatureTemplate[]>>(`${this.API}/super/features/templates`);
  }

  createFeatureTemplate(req: { name: string; description: string; featureFlags: Record<string, boolean> }): Observable<ApiResponse<FeatureTemplate>> {
    return this.http.post<ApiResponse<FeatureTemplate>>(`${this.API}/super/features/templates`, req);
  }

  deleteFeatureTemplate(templateId: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/super/features/templates/${templateId}`);
  }

  // ── ID Card ───────────────────────────────────────────────────────────
  generateStudentIdCard(studentId: string, tenantId: string): Observable<Blob> {
    return this.http.get(`${this.API}/idcards/student/${studentId}?tenantId=${tenantId}`, { responseType: 'blob' });
  }

  generateTeacherIdCard(teacherId: string, tenantId: string): Observable<Blob> {
    return this.http.get(`${this.API}/idcards/teacher/${teacherId}?tenantId=${tenantId}`, { responseType: 'blob' });
  }

  generateBulkIdCards(cardType: string, userIds: string[], tenantId: string): Observable<Blob> {
    return this.http.post(`${this.API}/idcards/bulk?tenantId=${tenantId}`, { cardType, userIds }, { responseType: 'blob' });
  }

  // ── Syllabus ──────────────────────────────────────────────────────────
  getSyllabusList(params?: {
    classId?: string;
    sectionId?: string;
    subjectId?: string;
    academicYearId?: string;
    teacherId?: string;
    mine?: boolean;
  }): Observable<ApiResponse<Syllabus[]>> {
    let httpParams = new HttpParams();
    if (params?.classId) httpParams = httpParams.set('classId', params.classId);
    if (params?.sectionId) httpParams = httpParams.set('sectionId', params.sectionId);
    if (params?.subjectId) httpParams = httpParams.set('subjectId', params.subjectId);
    if (params?.academicYearId) httpParams = httpParams.set('academicYearId', params.academicYearId);
    if (params?.teacherId) httpParams = httpParams.set('teacherId', params.teacherId);
    if (params?.mine) httpParams = httpParams.set('mine', 'true');
    return this.http.get<ApiResponse<Syllabus[]>>(`${this.API}/syllabus`, { params: httpParams });
  }

  getSyllabusById(syllabusId: string): Observable<ApiResponse<Syllabus>> {
    return this.http.get<ApiResponse<Syllabus>>(`${this.API}/syllabus/${syllabusId}`);
  }

  createSyllabus(req: CreateSyllabusRequest): Observable<ApiResponse<Syllabus>> {
    return this.http.post<ApiResponse<Syllabus>>(`${this.API}/syllabus`, req);
  }

  updateSyllabus(syllabusId: string, req: CreateSyllabusRequest): Observable<ApiResponse<Syllabus>> {
    return this.http.put<ApiResponse<Syllabus>>(`${this.API}/syllabus/${syllabusId}`, req);
  }

  updateTopicStatus(syllabusId: string, req: UpdateTopicStatusRequest): Observable<ApiResponse<Syllabus>> {
    return this.http.patch<ApiResponse<Syllabus>>(`${this.API}/syllabus/${syllabusId}/topics`, req);
  }

  deleteSyllabus(syllabusId: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/syllabus/${syllabusId}`);
  }

  // ── Teacher Subject Assignments ───────────────────────────────────────
  getTeacherAssignments(params?: {
    teacherId?: string;
    academicYearId?: string;
    classId?: string;
    sectionId?: string;
  }): Observable<ApiResponse<TeacherSubjectAssignment[]>> {
    let httpParams = new HttpParams();
    if (params?.teacherId) httpParams = httpParams.set('teacherId', params.teacherId);
    if (params?.academicYearId) httpParams = httpParams.set('academicYearId', params.academicYearId);
    if (params?.classId) httpParams = httpParams.set('classId', params.classId);
    if (params?.sectionId) httpParams = httpParams.set('sectionId', params.sectionId);
    return this.http.get<ApiResponse<TeacherSubjectAssignment[]>>(`${this.API}/teacher-assignments`, { params: httpParams });
  }

  getMyTeacherAssignments(academicYearId?: string): Observable<ApiResponse<TeacherSubjectAssignment[]>> {
    let httpParams = new HttpParams();
    if (academicYearId) httpParams = httpParams.set('academicYearId', academicYearId);
    return this.http.get<ApiResponse<TeacherSubjectAssignment[]>>(`${this.API}/teacher-assignments/me`, { params: httpParams });
  }

  createTeacherAssignment(req: CreateTeacherAssignmentRequest): Observable<ApiResponse<TeacherSubjectAssignment>> {
    return this.http.post<ApiResponse<TeacherSubjectAssignment>>(`${this.API}/teacher-assignments`, req);
  }

  updateTeacherAssignment(assignmentId: string, req: CreateTeacherAssignmentRequest): Observable<ApiResponse<TeacherSubjectAssignment>> {
    return this.http.put<ApiResponse<TeacherSubjectAssignment>>(`${this.API}/teacher-assignments/${assignmentId}`, req);
  }

  deleteTeacherAssignment(assignmentId: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/teacher-assignments/${assignmentId}`);
  }

  carryForwardTeacherAssignments(req: CarryForwardAssignmentsRequest): Observable<ApiResponse<CarryForwardResult>> {
    return this.http.post<ApiResponse<CarryForwardResult>>(
      `${this.API}/teacher-assignments/carry-forward`, req);
  }

  // ── Assignments ───────────────────────────────────────────────────────
  getAssignments(page = 0, size = 20, params?: { classId?: string; subjectId?: string; status?: string }): Observable<ApiResponse<PaginatedResponse<Assignment>>> {
    let httpParams = new HttpParams().set('page', page).set('size', size);
    if (params?.classId) httpParams = httpParams.set('classId', params.classId);
    if (params?.subjectId) httpParams = httpParams.set('subjectId', params.subjectId);
    if (params?.status) httpParams = httpParams.set('status', params.status);
    return this.http.get<ApiResponse<PaginatedResponse<Assignment>>>(`${this.API}/assignments`, { params: httpParams });
  }

  getAssignmentById(assignmentId: string): Observable<ApiResponse<Assignment>> {
    return this.http.get<ApiResponse<Assignment>>(`${this.API}/assignments/${assignmentId}`);
  }

  createAssignment(req: CreateAssignmentRequest): Observable<ApiResponse<Assignment>> {
    return this.http.post<ApiResponse<Assignment>>(`${this.API}/assignments`, req);
  }

  updateAssignment(assignmentId: string, req: CreateAssignmentRequest): Observable<ApiResponse<Assignment>> {
    return this.http.put<ApiResponse<Assignment>>(`${this.API}/assignments/${assignmentId}`, req);
  }

  deleteAssignment(assignmentId: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/assignments/${assignmentId}`);
  }

  uploadAssignmentFile(assignmentId: string, file: File): Observable<ApiResponse<{ url: string; fileName: string }>> {
    const formData = new FormData();
    formData.append('file', file);
    return this.http.post<ApiResponse<{ url: string; fileName: string }>>(`${this.API}/assignments/${assignmentId}/upload`, formData);
  }

  getAssignmentSubmissions(assignmentId: string): Observable<ApiResponse<AssignmentSubmission[]>> {
    return this.http.get<ApiResponse<AssignmentSubmission[]>>(`${this.API}/assignments/${assignmentId}/submissions`);
  }

  submitAssignment(assignmentId: string, formData: FormData): Observable<ApiResponse<AssignmentSubmission>> {
    return this.http.post<ApiResponse<AssignmentSubmission>>(`${this.API}/assignments/${assignmentId}/submit`, formData);
  }

  gradeSubmission(assignmentId: string, submissionId: string, req: GradeSubmissionRequest): Observable<ApiResponse<AssignmentSubmission>> {
    return this.http.patch<ApiResponse<AssignmentSubmission>>(`${this.API}/assignments/${assignmentId}/submissions/${submissionId}/grade`, req);
  }

  // ── Performance Analytics ─────────────────────────────────────────────
  getStudentPerformance(studentId: string, academicYearId?: string): Observable<ApiResponse<StudentPerformance>> {
    let params = new HttpParams();
    if (academicYearId) params = params.set('academicYearId', academicYearId);
    return this.http.get<ApiResponse<StudentPerformance>>(`${this.API}/analytics/students/${studentId}`, { params });
  }

  getClassRankings(classId: string, examId?: string): Observable<ApiResponse<ClassRanking[]>> {
    let params = new HttpParams();
    if (examId) params = params.set('examId', examId);
    return this.http.get<ApiResponse<ClassRanking[]>>(`${this.API}/analytics/class/${classId}/rankings`, { params });
  }

  getClassPerformance(classId: string, academicYearId?: string): Observable<ApiResponse<any>> {
    let params = new HttpParams();
    if (academicYearId) params = params.set('academicYearId', academicYearId);
    return this.http.get<ApiResponse<any>>(`${this.API}/analytics/classes/${classId}`, { params });
  }

  // ── PTM ───────────────────────────────────────────────────────────────
  getPtmMeetings(params?: { status?: string }): Observable<ApiResponse<PtmMeeting[]>> {
    let httpParams = new HttpParams();
    if (params?.status) httpParams = httpParams.set('status', params.status);
    return this.http.get<ApiResponse<PtmMeeting[]>>(`${this.API}/ptm`, { params: httpParams });
  }

  getPtmById(ptmId: string): Observable<ApiResponse<PtmMeeting>> {
    return this.http.get<ApiResponse<PtmMeeting>>(`${this.API}/ptm/${ptmId}`);
  }

  createPtm(req: CreatePtmRequest): Observable<ApiResponse<PtmMeeting>> {
    return this.http.post<ApiResponse<PtmMeeting>>(`${this.API}/ptm`, req);
  }

  updatePtm(ptmId: string, req: Partial<CreatePtmRequest>): Observable<ApiResponse<PtmMeeting>> {
    return this.http.put<ApiResponse<PtmMeeting>>(`${this.API}/ptm/${ptmId}`, req);
  }

  deletePtm(ptmId: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/ptm/${ptmId}`);
  }

  getPtmSlots(ptmId: string, teacherId?: string): Observable<ApiResponse<PtmSlot[]>> {
    let params = new HttpParams();
    if (teacherId) params = params.set('teacherId', teacherId);
    return this.http.get<ApiResponse<PtmSlot[]>>(`${this.API}/ptm/${ptmId}/slots`, { params });
  }

  bookPtmSlot(ptmId: string, req: BookPtmSlotRequest): Observable<ApiResponse<PtmSlot>> {
    return this.http.post<ApiResponse<PtmSlot>>(`${this.API}/ptm/${ptmId}/book`, req);
  }

  cancelPtmSlot(ptmId: string, slotId: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/ptm/${ptmId}/slots/${slotId}`);
  }

  completePtmSlot(ptmId: string, slotId: string): Observable<ApiResponse<PtmSlot>> {
    return this.http.patch<ApiResponse<PtmSlot>>(`${this.API}/ptm/${ptmId}/slots/${slotId}/complete`, null);
  }

  getTeacherPtmSchedule(ptmId: string, teacherId: string): Observable<ApiResponse<PtmSlot[]>> {
    return this.http.get<ApiResponse<PtmSlot[]>>(`${this.API}/ptm/${ptmId}/teachers/${teacherId}/schedule`);
  }

  // ── Timetable ─────────────────────────────────────────────────────────

  getTimetable(classId: string, sectionId: string, academicYearId: string): Observable<ApiResponse<Timetable>> {
    const params = new HttpParams().set('classId', classId).set('sectionId', sectionId).set('academicYearId', academicYearId);
    return this.http.get<ApiResponse<Timetable>>(`${this.API}/timetable`, { params });
  }

  getTimetableList(academicYearId: string): Observable<ApiResponse<Timetable[]>> {
    return this.http.get<ApiResponse<Timetable[]>>(`${this.API}/timetable/list`, { params: new HttpParams().set('academicYearId', academicYearId) });
  }

  saveTimetable(timetable: Partial<Timetable>): Observable<ApiResponse<Timetable>> {
    if (timetable.timetableId) {
      return this.http.put<ApiResponse<Timetable>>(`${this.API}/timetable/${timetable.timetableId}`, timetable);
    }
    return this.http.post<ApiResponse<Timetable>>(`${this.API}/timetable`, timetable);
  }

  deleteTimetable(timetableId: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(`${this.API}/timetable/${timetableId}`);
  }

  getTeacherTimetable(teacherId: string, academicYearId: string): Observable<ApiResponse<Timetable[]>> {
    return this.http.get<ApiResponse<Timetable[]>>(`${this.API}/timetable/teacher/${teacherId}`, { params: new HttpParams().set('academicYearId', academicYearId) });
  }

  /** Every section's timetable for one class, with the school's bell times. Read only. */
  getClassTimetables(classId: string, academicYearId: string): Observable<ApiResponse<Timetable[]>> {
    return this.http.get<ApiResponse<Timetable[]>>(`${this.API}/timetable/class/${classId}`, { params: new HttpParams().set('academicYearId', academicYearId) });
  }

  // ── Attendance Mode ────────────────────────────────────────────────────
  getAttendanceMode(): Observable<ApiResponse<{ mode: string }>> {
    return this.http.get<ApiResponse<{ mode: string }>>(`${this.API}/attendance/mode`);
  }

  setAttendanceMode(tenantId: string, mode: string): Observable<ApiResponse<string>> {
    return this.http.put<ApiResponse<string>>(`${this.API}/super/features/schools/${tenantId}/attendance-mode`, { mode });
  }

  // ── Coordinator Access (SCHOOL_COORDINATOR role gating) ─────────────────
  /** Fetch the tenant's enabled-modules list + the catalog of all
   *  toggleable modules. Drives the Coordinator Access admin page. */
  getCoordinatorAccess(): Observable<ApiResponse<{ enabledModules: string[]; catalog: string[] }>> {
    return this.http.get<ApiResponse<{ enabledModules: string[]; catalog: string[] }>>(
      `${this.API}/tenant/coordinator-access`);
  }

  /** Replace the tenant's enabled-modules list. Empty list = locked
   *  down; full catalog = no restrictions. */
  updateCoordinatorAccess(enabledModules: string[]): Observable<ApiResponse<string[]>> {
    return this.http.put<ApiResponse<string[]>>(
      `${this.API}/tenant/coordinator-access`, { enabledModules });
  }

  // ── Audit Logs ────────────────────────────────────────────────────────
  getAuditLogs(page = 0, size = 20, filters?: { action?: string; entityType?: string; tenantId?: string; from?: string; to?: string; search?: string }): Observable<ApiResponse<any>> {
    let params = new HttpParams().set('page', page).set('size', size);
    if (filters?.action) params = params.set('action', filters.action);
    if (filters?.entityType) params = params.set('entityType', filters.entityType);
    if (filters?.tenantId) params = params.set('tenantId', filters.tenantId);
    if (filters?.from) params = params.set('from', filters.from);
    if (filters?.to) params = params.set('to', filters.to);
    if (filters?.search) params = params.set('search', filters.search);
    return this.http.get<ApiResponse<any>>(`${this.API}/super/audit-logs`, { params });
  }

  getAuditLogActions(): Observable<ApiResponse<string[]>> {
    return this.http.get<ApiResponse<string[]>>(`${this.API}/super/audit-logs/actions`);
  }

  getAuditLogEntityTypes(): Observable<ApiResponse<string[]>> {
    return this.http.get<ApiResponse<string[]>>(`${this.API}/super/audit-logs/entity-types`);
  }

  // ── Biometric Terminals ──────────────────────────────────────────────
  // Admin CRUD backed by /api/v1/biometric/terminals (feature-gated on
  // 'biometric_terminal'). Terminals themselves POST to /api/v1/adms/...
  // which stays unauthenticated and isn't exposed here.

  listBiometricTerminals(): Observable<ApiResponse<BiometricTerminal[]>> {
    return this.http.get<ApiResponse<BiometricTerminal[]>>(`${this.API}/biometric/terminals`);
  }

  registerBiometricTerminal(req: RegisterTerminalRequest): Observable<ApiResponse<BiometricTerminal>> {
    return this.http.post<ApiResponse<BiometricTerminal>>(`${this.API}/biometric/terminals`, req);
  }

  updateBiometricTerminal(serial: string, req: UpdateTerminalRequest): Observable<ApiResponse<BiometricTerminal>> {
    return this.http.put<ApiResponse<BiometricTerminal>>(
      `${this.API}/biometric/terminals/${encodeURIComponent(serial)}`, req);
  }

  deleteBiometricTerminal(serial: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(
      `${this.API}/biometric/terminals/${encodeURIComponent(serial)}`);
  }

  listBiometricTerminalBindings(serial: string): Observable<ApiResponse<BiometricTerminalBinding[]>> {
    return this.http.get<ApiResponse<BiometricTerminalBinding[]>>(
      `${this.API}/biometric/terminals/${encodeURIComponent(serial)}/bindings`);
  }

  bindBiometricTerminalUser(serial: string, req: BindTerminalUserRequest): Observable<ApiResponse<BiometricTerminalBinding>> {
    return this.http.post<ApiResponse<BiometricTerminalBinding>>(
      `${this.API}/biometric/terminals/${encodeURIComponent(serial)}/bindings`, req);
  }

  unbindBiometricTerminalUser(serial: string, terminalUserId: string): Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(
      `${this.API}/biometric/terminals/${encodeURIComponent(serial)}/bindings/${encodeURIComponent(terminalUserId)}`);
  }

  /** Change the terminal-side enrolment slot (PIN) on an existing binding. */
  updateBiometricTerminalBinding(serial: string, currentTerminalUserId: string,
                                  newTerminalUserId: string): Observable<ApiResponse<BiometricTerminalBinding>> {
    return this.http.put<ApiResponse<BiometricTerminalBinding>>(
      `${this.API}/biometric/terminals/${encodeURIComponent(serial)}/bindings/${encodeURIComponent(currentTerminalUserId)}`,
      { terminalUserId: newTerminalUserId });
  }

  getBiometricSettings(): Observable<ApiResponse<BiometricSettings>> {
    return this.http.get<ApiResponse<BiometricSettings>>(`${this.API}/biometric/settings`);
  }

  saveBiometricSettings(req: BiometricSettings): Observable<ApiResponse<BiometricSettings>> {
    return this.http.put<ApiResponse<BiometricSettings>>(`${this.API}/biometric/settings`, req);
  }

  // ── HR — Employee Attendance ─────────────────────────────

  /** Any authenticated employee — marks self via location. */
  hrMarkSelf(req: MarkSelfAttendanceRequest): Observable<ApiResponse<MarkSelfResponse>> {
    return this.http.post<ApiResponse<MarkSelfResponse>>(
      `${this.API}/hr/attendance/mark-self`, req);
  }

  /** Any authenticated employee — my attendance for a date range.
   *  Backend resolves the current user → employeeId and returns their rows. */
  hrMyAttendance(from?: string, to?: string): Observable<ApiResponse<EmployeeAttendance[]>> {
    let params = new HttpParams();
    if (from) params = params.set('from', from);
    if (to)   params = params.set('to', to);
    return this.http.get<ApiResponse<EmployeeAttendance[]>>(
      `${this.API}/hr/attendance/my`, { params });
  }

  /** Public settings — what any employee needs to render the Mark
   *  Attendance page (radius, mode toggles, thresholds). */
  hrPublicSettings(): Observable<ApiResponse<PublicAttendanceSettings>> {
    return this.http.get<ApiResponse<PublicAttendanceSettings>>(
      `${this.API}/hr/attendance/settings/public`);
  }

  // ── HR-only endpoints (backend gates by hasRole('HR')) ────

  /** HR daily view — all employees for a given date. Each row is
   *  enriched server-side with the employee's display name +
   *  designation so this page doesn't need to hit the admin-gated
   *  /employees endpoint (which 403s for HR users). */
  hrDailyAttendance(date?: string): Observable<ApiResponse<HrDailyAttendance[]>> {
    let params = new HttpParams();
    if (date) params = params.set('date', date);
    return this.http.get<ApiResponse<HrDailyAttendance[]>>(
      `${this.API}/hr/attendance/daily`, { params });
  }

  /** HR — one employee's month for the report / drill-in view. */
  hrMonthlyAttendance(employeeId: string, from?: string, to?: string):
      Observable<ApiResponse<EmployeeAttendance[]>> {
    let params = new HttpParams();
    if (from) params = params.set('from', from);
    if (to)   params = params.set('to', to);
    return this.http.get<ApiResponse<EmployeeAttendance[]>>(
      `${this.API}/hr/attendance/monthly/${encodeURIComponent(employeeId)}`, { params });
  }

  /** Employee-facing — declared holidays overlapping a date range.
   *  Used by /hr/attendance/my to tint holiday cells on the calendar
   *  and by any HR page that needs the calendar-day set. Falls back
   *  to an empty list on 403 (feature-flag off) so the calendar
   *  still renders. */
  hrHolidays(from: string, to: string):
      Observable<ApiResponse<HrAttendanceReport>> {
    let params = new HttpParams();
    if (from) params = params.set('from', from);
    if (to)   params = params.set('to', to);
    return this.http.get<ApiResponse<HrAttendanceReport>>(
      `${this.API}/hr/attendance/holidays`, { params });
  }

  /** HR — Attendance Report: everyone's rows between two dates,
   *  enriched with employee name + designation, PLUS the set of
   *  declared holidays that fall in the range so the frontend can
   *  compute working-days = totalDays − Sundays − holidays. */
  hrAttendanceReport(from: string, to: string):
      Observable<ApiResponse<HrAttendanceReport>> {
    let params = new HttpParams();
    if (from) params = params.set('from', from);
    if (to)   params = params.set('to', to);
    return this.http.get<ApiResponse<HrAttendanceReport>>(
      `${this.API}/hr/attendance/report`, { params });
  }

  /** HR — manual entry (edit / create a row on behalf of an employee). */
  hrManualMark(req: ManualMarkRequest): Observable<ApiResponse<EmployeeAttendance>> {
    return this.http.post<ApiResponse<EmployeeAttendance>>(
      `${this.API}/hr/attendance/mark-manual`, req);
  }

  /** HR settings page — read full config. */
  hrGetAttendanceSettings(): Observable<ApiResponse<EmployeeAttendanceSettings>> {
    return this.http.get<ApiResponse<EmployeeAttendanceSettings>>(
      `${this.API}/hr/attendance/settings`);
  }

  /** HR settings page — patch config (only non-null fields written). */
  hrUpdateAttendanceSettings(req: UpdateAttendanceSettingsRequest):
      Observable<ApiResponse<EmployeeAttendanceSettings>> {
    return this.http.put<ApiResponse<EmployeeAttendanceSettings>>(
      `${this.API}/hr/attendance/settings`, req);
  }

  // ── HR terminal bindings (Employee ↔ eSSL user id map) ────

  /** Slim list of terminals for the HR bindings page — no scan-count
   *  or last-punch summary, just enough to identify the device. */
  hrListTerminals(): Observable<ApiResponse<HrTerminalDto[]>> {
    return this.http.get<ApiResponse<HrTerminalDto[]>>(
      `${this.API}/hr/attendance/bindings/terminals`);
  }

  /** All employee bindings on one terminal, enriched with names +
   *  designation so the table can render without a second round-trip. */
  hrListBindings(serial: string): Observable<ApiResponse<HrEmployeeTerminalBinding[]>> {
    return this.http.get<ApiResponse<HrEmployeeTerminalBinding[]>>(
      `${this.API}/hr/attendance/bindings/terminals/${encodeURIComponent(serial)}`);
  }

  /** Employees who aren't bound on any terminal — drives the "Add
   *  binding" employee dropdown so HR never accidentally re-enrols
   *  the same person twice. */
  hrUnboundEmployees(): Observable<ApiResponse<HrUnboundEmployee[]>> {
    return this.http.get<ApiResponse<HrUnboundEmployee[]>>(
      `${this.API}/hr/attendance/bindings/unbound-employees`);
  }

  /** Create a new employee ↔ terminal binding. */
  hrCreateBinding(serial: string, req: HrBindingUpsertRequest):
      Observable<ApiResponse<HrEmployeeTerminalBinding>> {
    return this.http.post<ApiResponse<HrEmployeeTerminalBinding>>(
      `${this.API}/hr/attendance/bindings/terminals/${encodeURIComponent(serial)}`, req);
  }

  /** Change the terminal user id on an existing binding (e.g. after
   *  a re-enrolment that produced a new slot number). */
  hrUpdateBinding(serial: string, currentTerminalUserId: string,
                  req: HrBindingUpsertRequest):
      Observable<ApiResponse<HrEmployeeTerminalBinding>> {
    return this.http.put<ApiResponse<HrEmployeeTerminalBinding>>(
      `${this.API}/hr/attendance/bindings/terminals/${encodeURIComponent(serial)}` +
      `/uid/${encodeURIComponent(currentTerminalUserId)}`, req);
  }

  /** Remove a binding. Idempotent — double-clicks in the UI don't
   *  produce a 404 for the second call. */
  hrDeleteBinding(serial: string, terminalUserId: string):
      Observable<ApiResponse<void>> {
    return this.http.delete<ApiResponse<void>>(
      `${this.API}/hr/attendance/bindings/terminals/${encodeURIComponent(serial)}` +
      `/uid/${encodeURIComponent(terminalUserId)}`);
  }

  /** Employees who punched this terminal on the given ISO date
   *  (YYYY-MM-DD). Omit date to default to today (Asia/Kolkata). */
  hrTerminalPunches(serial: string, date?: string):
      Observable<ApiResponse<HrTerminalPunch[]>> {
    let params = new HttpParams();
    if (date) params = params.set('date', date);
    return this.http.get<ApiResponse<HrTerminalPunch[]>>(
      `${this.API}/hr/attendance/bindings/terminals/${encodeURIComponent(serial)}/punches`,
      { params });
  }

  // ── HR employees list (for manual-mark dialog picker) ────

  /** All employees available for HR to manually mark attendance for.
   *  HR-only; sidesteps the admin-gated GET /employees endpoint. */
  hrListEmployees(): Observable<ApiResponse<HrEmployeeOption[]>> {
    return this.http.get<ApiResponse<HrEmployeeOption[]>>(
      `${this.API}/hr/attendance/employees`);
  }

  // ── Regularization workflow ──────────────────────────────

  /** Employee submits a regularization request for their own attendance. */
  hrSubmitRegularization(req: SubmitRegularizationRequest):
      Observable<ApiResponse<RegularizationRequest>> {
    return this.http.post<ApiResponse<RegularizationRequest>>(
      `${this.API}/hr/attendance/regularization/request`, req);
  }

  /** Employee's own regularization request history. */
  hrMyRegularizations(): Observable<ApiResponse<RegularizationRequest[]>> {
    return this.http.get<ApiResponse<RegularizationRequest[]>>(
      `${this.API}/hr/attendance/regularization/my`);
  }

  /** HR pending queue. */
  hrPendingRegularizations(): Observable<ApiResponse<RegularizationRequest[]>> {
    return this.http.get<ApiResponse<RegularizationRequest[]>>(
      `${this.API}/hr/attendance/regularization/pending`);
  }

  /** HR history — approved / auto-approved / rejected. */
  hrRegularizationHistory(): Observable<ApiResponse<RegularizationRequest[]>> {
    return this.http.get<ApiResponse<RegularizationRequest[]>>(
      `${this.API}/hr/attendance/regularization/history`);
  }

  /** HR approves a pending request — writes the attendance row. */
  hrApproveRegularization(id: string, review?: RegularizationReviewRequest):
      Observable<ApiResponse<RegularizationRequest>> {
    return this.http.post<ApiResponse<RegularizationRequest>>(
      `${this.API}/hr/attendance/regularization/${encodeURIComponent(id)}/approve`,
      review || {});
  }

  /** HR rejects a pending request with a note. */
  hrRejectRegularization(id: string, review?: RegularizationReviewRequest):
      Observable<ApiResponse<RegularizationRequest>> {
    return this.http.post<ApiResponse<RegularizationRequest>>(
      `${this.API}/hr/attendance/regularization/${encodeURIComponent(id)}/reject`,
      review || {});
  }

  // ── Leave module ─────────────────────────────────────────

  /** Employee submits a leave application (multi-day, half-day
   *  supported). Returns the enriched dto (with employeeName +
   *  leaveTypeName filled in). */
  hrApplyLeave(req: SubmitLeaveRequest): Observable<ApiResponse<LeaveApplication>> {
    return this.http.post<ApiResponse<LeaveApplication>>(
      `${this.API}/hr/leave/apply`, req);
  }

  /** Employee's own leave application history — every status. */
  hrMyLeaves(): Observable<ApiResponse<LeaveApplication[]>> {
    return this.http.get<ApiResponse<LeaveApplication[]>>(
      `${this.API}/hr/leave/my`);
  }

  /** Employee's leave balance sheet for an academic year. Server
   *  resolves the tenant's current academic year when omitted. */
  hrMyLeaveBalance(academicYearId?: string): Observable<ApiResponse<LeaveBalance[]>> {
    const params = academicYearId ? `?academicYearId=${encodeURIComponent(academicYearId)}` : '';
    return this.http.get<ApiResponse<LeaveBalance[]>>(
      `${this.API}/hr/leave/my/balance${params}`);
  }

  /** Active leave types — the dropdown source for the Apply Leave
   *  dialog. Mounted at /active-types (not /types/active) to avoid
   *  the feature-flag filter's /types/* HR-gate. */
  hrActiveLeaveTypes(): Observable<ApiResponse<LeaveType[]>> {
    return this.http.get<ApiResponse<LeaveType[]>>(
      `${this.API}/hr/leave/active-types`);
  }

  /** Employee cancels their own leave — PENDING always, APPROVED
   *  only for future dates (server enforces + refunds proportionally). */
  hrCancelLeave(id: string): Observable<ApiResponse<LeaveApplication>> {
    return this.http.post<ApiResponse<LeaveApplication>>(
      `${this.API}/hr/leave/${encodeURIComponent(id)}/cancel`, {});
  }

  /** HR: pending leave queue. */
  hrPendingLeaves(): Observable<ApiResponse<LeaveApplication[]>> {
    return this.http.get<ApiResponse<LeaveApplication[]>>(
      `${this.API}/hr/leave/pending`);
  }

  /** HR: approved / rejected / cancelled history. */
  hrLeaveHistory(): Observable<ApiResponse<LeaveApplication[]>> {
    return this.http.get<ApiResponse<LeaveApplication[]>>(
      `${this.API}/hr/leave/history`);
  }

  /** HR approves — writes ON_LEAVE attendance rows + deducts balance. */
  hrApproveLeave(id: string, review?: LeaveReviewRequest):
      Observable<ApiResponse<LeaveApplication>> {
    return this.http.post<ApiResponse<LeaveApplication>>(
      `${this.API}/hr/leave/${encodeURIComponent(id)}/approve`, review || {});
  }

  /** HR rejects with a note (required). */
  hrRejectLeave(id: string, review?: LeaveReviewRequest):
      Observable<ApiResponse<LeaveApplication>> {
    return this.http.post<ApiResponse<LeaveApplication>>(
      `${this.API}/hr/leave/${encodeURIComponent(id)}/reject`, review || {});
  }

  /** HR: any employee's balance sheet for an academic year. */
  hrEmployeeLeaveBalance(employeeId: string, academicYearId?: string):
      Observable<ApiResponse<LeaveBalance[]>> {
    const params = academicYearId ? `?academicYearId=${encodeURIComponent(academicYearId)}` : '';
    return this.http.get<ApiResponse<LeaveBalance[]>>(
      `${this.API}/hr/leave/employees/${encodeURIComponent(employeeId)}/balance${params}`);
  }

  // Leave-type CRUD (HR only) — used by the HR → Leave → Settings page.

  hrLeaveTypes(): Observable<ApiResponse<LeaveType[]>> {
    return this.http.get<ApiResponse<LeaveType[]>>(
      `${this.API}/hr/leave/types`);
  }

  hrCreateLeaveType(req: UpsertLeaveTypeRequest): Observable<ApiResponse<LeaveType>> {
    return this.http.post<ApiResponse<LeaveType>>(
      `${this.API}/hr/leave/types`, req);
  }

  hrUpdateLeaveType(id: string, req: UpsertLeaveTypeRequest):
      Observable<ApiResponse<LeaveType>> {
    return this.http.put<ApiResponse<LeaveType>>(
      `${this.API}/hr/leave/types/${encodeURIComponent(id)}`, req);
  }

  hrToggleLeaveType(id: string): Observable<ApiResponse<LeaveType>> {
    return this.http.post<ApiResponse<LeaveType>>(
      `${this.API}/hr/leave/types/${encodeURIComponent(id)}/toggle`, {});
  }

  // ── HR balance management ──────────────────────────

  /** HR: every employee's full balance sheet for an academic year. */
  hrAllLeaveBalances(academicYearId?: string):
      Observable<ApiResponse<EmployeeLeaveBalanceSheet[]>> {
    const params = academicYearId ? `?academicYearId=${encodeURIComponent(academicYearId)}` : '';
    return this.http.get<ApiResponse<EmployeeLeaveBalanceSheet[]>>(
      `${this.API}/hr/leave/balances${params}`);
  }

  /** HR override — partial patch on (employee, academicYear, type). */
  hrOverrideLeaveBalance(employeeId: string, code: string, req: OverrideBalanceRequest,
                         academicYearId?: string): Observable<ApiResponse<LeaveBalance>> {
    const params = academicYearId ? `?academicYearId=${encodeURIComponent(academicYearId)}` : '';
    return this.http.post<ApiResponse<LeaveBalance>>(
      `${this.API}/hr/leave/employees/${encodeURIComponent(employeeId)}/balance/${encodeURIComponent(code)}/override${params}`,
      req);
  }
}
