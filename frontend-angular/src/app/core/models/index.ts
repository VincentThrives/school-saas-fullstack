// Enums
export enum UserRole {
  SUPER_ADMIN = 'SUPER_ADMIN',
  SCHOOL_ADMIN = 'SCHOOL_ADMIN',
  PRINCIPAL = 'PRINCIPAL',
  TEACHER = 'TEACHER',
  STUDENT = 'STUDENT',
  PARENT = 'PARENT',
  /** Delegated school coordinator. Same default UI surface as
   *  SCHOOL_ADMIN but the sidenav + endpoint access is gated
   *  per-tenant by the Coordinator Access page the school admin
   *  manages. */
  SCHOOL_COORDINATOR = 'SCHOOL_COORDINATOR',
  /** HR / Payroll operator. Distinct from SCHOOL_ADMIN so payroll
   *  data isn't accidentally visible to Principals unless explicitly
   *  granted. Small schools where the Principal also runs HR should
   *  assign BOTH roles via the multi-role checkbox on the Create /
   *  Edit User form; a top-bar switcher lets the user pick which
   *  hat they're wearing. */
  HR = 'HR',
}

/** Catalog of sidenav modules that can be toggled on / off for the
 *  SCHOOL_COORDINATOR role at the tenant level. Keys must match the
 *  CoordinatorModule enum on the backend. */
export type CoordinatorModuleKey =
  | 'ATTENDANCE'
  | 'EXAMS'
  | 'SMS'
  | 'NOTIFICATIONS'
  | 'FEES'
  | 'REPORT_CARDS'
  | 'EVENTS'
  | 'TIMETABLE'
  | 'SUBJECTS'
  | 'CLASSES'
  | 'ACADEMIC_YEARS'
  | 'STUDENTS'
  | 'TEACHERS';

export type FeatureKey =
  | 'attendance'
  | 'timetable'
  | 'exams'
  | 'mcq'
  | 'fee'
  | 'notifications'
  | 'events'
  | 'messaging'
  | 'content'
  | 'report_cards'
  | 'bulk_import'
  | 'parent_portal'
  | 'analytics'
  | 'whatsapp'
  | 'assignments'
  | 'syllabus'
  | 'ptm'
  | 'id_cards'
  | 'biometric_terminal'
  | 'hr_module'
  | 'hr_attendance'
  | 'hr_leave';

// API Response
export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
  timestamp: string;
}

export interface PaginatedResponse<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  page: number;
  size: number;
}

// Auth
export interface LoginRequest {
  tenantId: string;
  username: string;
  password: string;
}

export interface SuperAdminLoginRequest {
  username: string;
  password: string;
}

export interface ResolveTenantRequest {
  schoolId: string;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  /** The active role at login time. Kept for backward compatibility —
   *  new callers should read {@code user.activeRole} instead. */
  role: UserRole;
  featureFlags: Record<string, boolean>;
  user: User;
}

export interface TenantPublicInfo {
  tenantId: string;
  schoolName: string;
  logoUrl: string;
  status: string;
  /** Pre-formatted "street, city, state zip" for single-line rendering
   *  under the school name on receipts. Optional — tenant may not have
   *  filled its address yet. */
  address?: string;
  contactPhone?: string;
  contactEmail?: string;
}

// Per-tenant feature toggles attached to /users/me response.
// Used by TenantFeatureService to gate UI (sidebar, SMS pages, badges).
export interface TenantFeatures {
  smsEnabled: boolean;
  smsAbsenceAlertEnabled: boolean;
  smsResultPublishEnabled: boolean;
  smsCustomNoticeEnabled: boolean;
}

// User
export interface User {
  userId: string;
  email: string;
  username?: string;
  firstName: string;
  lastName: string;
  phone?: string;
  /** Legacy single-role field — always equals {@link activeRole}.
   *  Kept so old code paths (route guards, sidebar filters, DOM
   *  bindings) that read {@code user.role} keep working. */
  role: UserRole;
  /** All roles this user was granted by the admin. Single-role users
   *  get a one-item list; multi-role users (e.g. Principal + HR) see
   *  multiple. Drives the top-bar role-switcher visibility. */
  roles?: UserRole[];
  /** Which role the user is currently working AS. Drives the sidebar,
   *  route guards, and the "Viewing as: [role]" chip in the top bar. */
  activeRole?: UserRole;
  profilePhotoUrl?: string;
  isActive: boolean;
  isLocked: boolean;
  lastLoginAt?: string;
  createdAt?: string;

  /** Feature flags scoped to the current user's tenant. Populated only
   *  on /users/me (own profile), not on user-list endpoints. */
  tenantFeatures?: TenantFeatures;
}

// Student
export interface AcademicRecord {
  academicYearId: string;
  classId: string;
  sectionId: string;
  subjectIds?: string[];
  active: boolean;
}

export interface Student {
  studentId: string;
  userId: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  email?: string;
  admissionNumber: string;
  rollNumber?: string;
  classId: string;
  sectionId?: string;
  academicYearId: string;
  parentIds: string[];
  dateOfBirth: string;
  gender: string;
  bloodGroup?: string;
  parentName?: string;
  parentPhone?: string;
  parentEmail?: string;
  subjectIds?: string[];
  academicRecords?: AcademicRecord[];
  address?: { street: string; city: string; state: string; zip: string };
  /** True when the student stays in the hostel — adds the class-level
   *  hostel amount onto their fee ledger. Editable inline from the
   *  Fee Payments row or on the Student form. */
  hostelEnrolled?: boolean;
  /** Optional free-text plan label ("AC · 2-share", "Non-AC · 4-share").
   *  Descriptive only — amount always comes from FeeStructure.hostelAmount. */
  hostelPlan?: string;
  createdAt?: string;
}

// Employee / Teacher
export type EmployeeRole = 'TEACHER' | 'ACCOUNTANT' | 'CLERK' | 'PRINCIPAL' | 'HEAD_MISTRESS' | 'LAB_ASSISTANT' | 'NON_TEACHING' | 'COORDINATOR' | 'HR';

export interface ClassSubjectAssignment {
  classId: string;
  sectionId: string;
  subjectId: string;
}

export interface Teacher {
  teacherId: string;
  userId: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  email?: string;
  employeeId: string;
  qualification?: string;
  specialization?: string;
  employeeRole?: EmployeeRole;
  /** FULL_TIME | CONTRACT | PROBATION | PART_TIME — drives which
   *  per-category policy on a LeaveType applies. Legacy employees
   *  without a category are treated as FULL_TIME server-side. */
  employmentCategory?: 'FULL_TIME' | 'CONTRACT' | 'PROBATION' | 'PART_TIME';
  classSubjectAssignments?: ClassSubjectAssignment[];
  classIds: string[];
  subjectIds: string[];
  isClassTeacher?: boolean;
  classTeacher?: boolean;
  classTeacherOfClassId?: string;
  classTeacherOfSectionId?: string;
  assignedClassId?: string;
  dateOfBirth?: string;
  joiningDate?: string;
  joinDate?: string;
}

// SchoolClass
export type WeekDay =
  | 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY'
  | 'FRIDAY' | 'SATURDAY' | 'SUNDAY';

export interface SchoolClass {
  classId: string;
  name: string;
  academicYearId: string;
  sections: { sectionId: string; name: string; capacity: number; classTeacherId?: string; subjectIds?: string[] }[];
  /** Weekdays this class does not attend (e.g. LKG/UKG = ['SATURDAY']).
   *  Empty = follows tenant-global Sunday/holiday rules only. */
  weeklyOffDays?: WeekDay[];
  createdAt?: string;
}

// AcademicYear
export interface AcademicYear {
  academicYearId: string;
  label: string;
  startDate: string;
  endDate: string;
  status: string;
  current: boolean;
  createdAt?: string;
}

// Exam Type catalog — managed by School Admin, drives every exam-type dropdown
export interface ExamType {
  id: string;
  name: string;
  displayOrder: number;
  defaultMaxMarks?: number;
  description?: string;
  status: 'ACTIVE' | 'ARCHIVED';
  createdAt?: string;
  updatedAt?: string;
}

// Notification
export interface Notification {
  notificationId: string;
  title: string;
  body: string;
  type: string;
  channel: string;
  recipientType: string;
  sentAt: string;
  createdBy: string;
}

// WhatsApp
export enum WhatsAppMessageStatus {
  QUEUED = 'QUEUED',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  PARTIALLY_FAILED = 'PARTIALLY_FAILED',
  FAILED = 'FAILED',
}

export enum WhatsAppDeliveryStatus {
  PENDING = 'PENDING',
  SENT = 'SENT',
  DELIVERED = 'DELIVERED',
  FAILED = 'FAILED',
}

export interface WhatsAppRecipientDetail {
  parentId: string;
  parentName: string;
  phone: string;
  whatsappMessageId?: string;
  deliveryStatus: WhatsAppDeliveryStatus;
  errorMessage?: string;
}

export interface WhatsAppMessage {
  messageId: string;
  sentBy: string;
  sentByName: string;
  recipientType: 'CLASS' | 'INDIVIDUAL';
  classId?: string;
  className?: string;
  parentIds: string[];
  recipients: WhatsAppRecipientDetail[];
  messageBody: string;
  contentType: string;
  mediaUrl?: string;
  mediaFileName?: string;
  totalRecipients: number;
  successCount: number;
  failureCount: number;
  status: WhatsAppMessageStatus;
  createdAt: string;
  completedAt?: string;
}

export interface WhatsAppRecipientInfo {
  parentId: string;
  parentName: string;
  phone: string;
}

export interface SendWhatsAppRequest {
  recipientType: 'CLASS' | 'INDIVIDUAL';
  classId?: string;
  parentIds?: string[];
  messageBody: string;
  mediaUrl?: string;
  mediaFileName?: string;
  mediaMimeType?: string;
}

// Tenant (for super admin)
export interface Tenant {
  tenantId: string;
  schoolName: string;
  subdomain: string;
  status: string;
  contactEmail: string;
  contactPhone?: string;
  plan: string;
  featureFlags: Record<string, boolean>;
  address?: {
    street: string;
    city: string;
    state: string;
    country: string;
    zip: string;
  };
  createdAt?: string;
}

export interface CreateTenantRequest {
  schoolName: string;
  subdomain: string;
  contactEmail: string;
  contactPhone?: string;
  plan: string;
  logoUrl?: string;
  address?: {
    street: string;
    city: string;
    state: string;
    country: string;
    zip: string;
  };
  adminEmail: string;
  adminPassword: string;
  adminFirstName: string;
  adminLastName: string;
}

// Feature Management
export interface FeatureCatalogItem {
  featureKey: string;
  displayName: string;
  description: string;
  category: string;
  coreFeature: boolean;
  defaultEnabled: boolean;
  sortOrder: number;
  availableInPlans: string[];
}

export interface FeatureDetail {
  featureKey: string;
  displayName: string;
  description: string;
  category: string;
  enabled: boolean;
  coreFeature: boolean;
  availableInPlan: boolean;
}

export interface SchoolFeatureResponse {
  tenantId: string;
  schoolName: string;
  plan: string;
  totalFeatures: number;
  enabledFeatures: number;
  features: FeatureDetail[];
  categories: Record<string, FeatureDetail[]>;
}

export interface FeatureAuditLog {
  id: string;
  tenantId: string;
  featureKey: string;
  featureDisplayName: string;
  previousState: boolean;
  newState: boolean;
  changedBy: string;
  changedByName: string;
  changeReason?: string;
  timestamp: string;
  undone: boolean;
  undoneAt?: string;
}

export interface FeatureTemplate {
  id: string;
  name: string;
  description: string;
  featureFlags: Record<string, boolean>;
  createdBy: string;
  createdByName: string;
  createdAt: string;
}

export interface FeatureToggleRequest {
  featureKey: string;
  enabled: boolean;
  reason?: string;
}

export interface BulkFeatureToggleRequest {
  features: Record<string, boolean>;
  reason?: string;
}

// ── Fees ───────────────────────────────────────────────────────────────
export type FeeType = 'TUITION' | 'EXAM' | 'LABORATORY' | 'SPORTS' | 'TRANSPORT' | 'LIBRARY' | 'OTHER';
export type PaymentMode = 'CASH' | 'ONLINE' | 'CHEQUE' | 'DD' | 'OTHER';
export type PaymentStatus = 'PARTIAL' | 'FULL';

export interface FeeStructure {
  feeStructureId: string;
  academicYearId: string;
  classId: string;
  feeType?: FeeType;
  /** Yearly fee per student — the sum of `components` when those are set. */
  amount: number;
  /** Missing on fees that were saved as a single total. */
  components?: FeeComponent[];
  templateId?: string;
  templateName?: string;
  /** True when this class offers a hostel option. Gates the hostel toggle
   *  on the Fee Payments row + reveals the amount fields in the Fee
   *  Structure form. */
  hostelEnabled?: boolean;
  /** True when boys and girls in this class have different hostel fees.
   *  Uses hostelBoysAmount / hostelGirlsAmount keyed on student.gender. */
  hostelGenderSplit?: boolean;
  /** Single hostel amount — used when hostelEnabled=true AND hostelGenderSplit=false. */
  hostelAmount?: number;
  /** Boys hostel amount — used when hostelGenderSplit=true. */
  hostelBoysAmount?: number;
  /** Girls hostel amount — used when hostelGenderSplit=true. */
  hostelGirlsAmount?: number;
  dueDate?: string;
  description?: string;
  createdAt?: string;
  updatedAt?: string;
  updatedByName?: string;
}

/** One fee head and its yearly amount, e.g. Tuition Fee 12,000. */
export interface FeeComponent {
  headId?: string;
  name: string;
  amount: number;
}

export interface FeeTemplateHead {
  headId?: string;
  name: string;
  defaultAmount?: number | null;
}

/** Reusable list of fee heads. Applying it copies the heads onto a class's fee. */
export interface FeeTemplate {
  templateId: string;
  name: string;
  description?: string;
  heads: FeeTemplateHead[];
  updatedAt?: string;
}

export type SaveFeeTemplateRequest = Pick<FeeTemplate, 'name' | 'description' | 'heads'>;

/** Sets one fee on many classes, replacing what each class had. */
export interface BulkFeeStructureRequest {
  academicYearId: string;
  classIds: string[];
  templateId?: string;
  components: FeeComponent[];
  hostelEnabled: boolean;
  hostelGenderSplit: boolean;
  hostelAmount: number;
  hostelBoysAmount: number;
  hostelGirlsAmount: number;
  dueDate?: string;
  description?: string;
}

export interface FeeTrendPoint {
  academicYearId: string;
  label: string;
  amount: number | null;
}

export interface YearlyFeeCollection {
  academicYearId: string;
  label: string;
  collected: number;
  pending: number;
}

export interface FeeClassSummary {
  classId: string;
  className: string;
  students: number;
  /** Students with something to pay. Percentages are out of these. */
  billedStudents: number;
  paidStudents: number;
  partialStudents: number;
  pendingStudents: number;
  overdueStudents: number;
  due: number;
  collected: number;
  pending: number;
  /** Keyed by yyyy-MM. */
  collectedByMonth: Record<string, number>;
  lastYearCollectedToDate: number | null;
}

export interface FeeOverview {
  academicYearId: string;
  academicYearLabel: string;
  previousYearLabel: string | null;
  months: { key: string; label: string }[];
  classes: FeeClassSummary[];
}

export type FeeStatus = LedgerStatus | 'NO_FEE';

export interface FeeRosterRow {
  studentId: string;
  studentName: string;
  admissionNumber?: string;
  rollNumber?: string;
  classId: string;
  sectionId?: string;
  sectionName?: string;
  hostelEnrolled: boolean;
  /** False for a student who moved to another year or left, but still has a ledger. */
  onRoll: boolean;
  due: number;
  paid: number;
  balance: number;
  status: FeeStatus;
  dueDate?: string;
  lastPaidOn?: string;
}

export interface FeePayment {
  paymentId: string;
  receiptNumber: string;
  studentId: string;
  classId: string;
  feeStructureId?: string;
  academicYearId: string;
  amountPaid: number;
  paymentDate: string;
  paymentMode: PaymentMode;
  paymentStatus: PaymentStatus;
  remarks?: string;
  recordedBy?: string;
  createdAt?: string;
}

export interface StudentFeeDetails {
  studentId: string;
  totalFee: number;
  totalPaid: number;
  pending: number;
  status: 'PAID' | 'PARTIAL' | 'OVERDUE' | 'UNPAID' | 'NO_FEE';
  payments: FeePayment[];
  structures: FeeStructure[];
}

// ── Student Fee Ledger (new — one document per student+year) ─────────────
export type LedgerPaymentMode = 'CASH' | 'ONLINE' | 'UPI' | 'CHEQUE' | 'DD' | 'CARD' | 'OTHER';
export type LedgerStatus = 'UNPAID' | 'PARTIAL' | 'PAID' | 'OVERDUE';

export interface FeeLedgerPayment {
  paymentId: string;
  receiptNumber: string;
  amount: number;
  mode: LedgerPaymentMode;
  paidAt: string;
  collectedByUserId?: string;
  collectedByName?: string;
  notes?: string;
  voidedAt?: string;
  voidedByUserId?: string;
  voidReason?: string;
  supersededPaymentId?: string;
  createdAt?: string;
}

export interface FeeLedgerCorrection {
  correctionId: string;
  paymentId: string;
  action: 'APPEND' | 'EDIT' | 'VOID';
  reason?: string;
  byUserId?: string;
  at?: string;
}

export interface StudentFeeLedger {
  ledgerId: string;
  studentId: string;
  studentName?: string;
  admissionNumber?: string;
  rollNumber?: string;
  classId?: string;
  className?: string;
  sectionId?: string;
  sectionName?: string;
  academicYearId: string;
  academicYearLabel?: string;
  feeStructureId?: string;
  totalFee: number;
  /** Hostel add-on for students with {@code hostelEnrolled=true}.
   *  Snapshot of FeeStructure.hostelAmount at ledger materialization. */
  hostelFee?: number;
  /** Extra charge on top of the class default — mid-year admission,
   *  late-payment penalty, etc. Zero by default. */
  surcharge?: number;
  /** Frozen dropdown label from the Adjust Fee dialog. */
  surchargeReason?: string;
  concession: number;
  /** Frozen dropdown label from the Adjust Fee dialog. */
  concessionReason?: string;
  totalDue: number;
  totalPaid: number;
  balance: number;
  status: LedgerStatus;
  dueDate?: string;
  payments: FeeLedgerPayment[];
  corrections?: FeeLedgerCorrection[];
  version?: number;
  createdAt?: string;
  updatedAt?: string;
}

/** Payload for the per-student "Adjust Fee" dialog. Both fields default
 *  to 0; the corresponding reason is a frozen label from a fixed
 *  dropdown (see ADJUST_FEE_REASONS below) and is only meaningful when
 *  the numeric value is > 0. */
export interface AdjustFeeRequest {
  surcharge: number;
  surchargeReason?: string;
  concession: number;
  concessionReason?: string;
}

/** Dropdown options for the Adjust Fee dialog — surfaced as-is so admin
 *  picks from a fixed list (audit-friendly). "Other" always at the
 *  bottom for the freeform escape hatch. */
export const SURCHARGE_REASONS: readonly string[] = [
  'Late admission',
  'Mid-year joining',
  'Late payment penalty',
  'Special program',
  'Uniform / books extra',
  'Other',
];

export const CONCESSION_REASONS: readonly string[] = [
  'Scholarship',
  'Sibling discount',
  'Staff ward',
  'Financial hardship',
  'Merit',
  'Sports',
  'Other',
];

export interface AppendPaymentRequest {
  amount: number;
  mode: LedgerPaymentMode;
  paidAt?: string;
  notes?: string;
}

export interface UpdateLedgerPaymentRequest {
  amount: number;
  mode: LedgerPaymentMode;
  paidAt?: string;
  notes?: string;
  reason?: string;
}

export interface VoidPaymentRequest {
  reason?: string;
}

// ── ID Card ─────────────────────────────────────────────────────────────
export interface IdCardRequest {
  userType: 'STUDENT' | 'TEACHER';
  userIds: string[];
}

export interface IdCardResponse {
  downloadUrl: string;
  generatedCount: number;
}

// ── Report Cards ────────────────────────────────────────────────────────
export interface ReportCard {
  reportCardId: string;
  studentId: string;
  studentName: string;
  rollNumber?: string;
  classId: string;
  className: string;
  sectionName?: string;
  academicYearId: string;
  academicYearLabel: string;
  marks: ReportCardMark[];
  totalMarks: number;
  obtainedMarks: number;
  percentage: number;
  grade: string;
  rank?: number;
  attendancePercentage?: number;
  remarks?: string;
  downloadUrl?: string;
  generatedAt?: string;
}

export interface ReportCardMark {
  subjectId: string;
  subjectName: string;
  maxMarks: number;
  obtainedMarks: number;
  grade: string;
}

/**
 * One slice of a subject's report card row — only present for
 * subjects with multiple components. The report card view groups
 * these under the parent SubjectGrade with a per-component sub-table
 * and a combined total row.
 */
export interface ReportCardComponentGrade {
  key: string;
  label: string;
  marksObtained: number;
  maxMarks: number;
  passMarks: number;
  passed: boolean;
  /** Null when the component isn't attendance-tracked (Internal / Project). */
  attendancePercentage?: number | null;
  /** "EXAM" or "INTERNAL" — surfaces the source on the report. */
  assessmentMode?: 'EXAM' | 'INTERNAL';
}

export interface GenerateReportCardRequest {
  classId: string;
  academicYearId: string;
  studentIds: string[];
}

// ── My Students (teacher view) ──────────────────────────────────────────
export interface MyClassStudentsClass {
  academicYearId?: string;
  academicYearLabel?: string;
  classId: string;
  className?: string;
  sectionId: string;
  sectionName?: string;
  students: Student[];
}

export interface MyClassStudentsResponse {
  classTeacher: boolean;
  reason?: 'NO_PROFILE' | 'NO_CLASS_TEACHER_ROLE' | string;
  classes: MyClassStudentsClass[];
}

// ── Student profile summary (detail view) ───────────────────────────────
export interface StudentProfileInfo {
  studentId: string;
  name: string;
  admissionNumber?: string;
  rollNumber?: string;
  gender?: string;
  dateOfBirth?: string;
  classId?: string;
  className?: string;
  sectionId?: string;
  sectionName?: string;
  academicYearId?: string;
  academicYearLabel?: string;
  parentName?: string;
  parentPhone?: string;
}

export interface AttendanceCounts {
  present: number;
  absent: number;
  late: number;
  halfDay: number;
  total: number;
  percentage: number;
}

export interface SubjectAttendance {
  subjectId: string;
  subjectName: string;
  present: number;
  absent: number;
  late: number;
  total: number;
  percentage: number;
}

export interface AttendanceSummary {
  overall: AttendanceCounts;
  bySubject: SubjectAttendance[];
}

export interface ExamMarkRow {
  examId: string;
  examName: string;
  examType?: string;
  examDate?: string;
  subjectId?: string;
  subjectName?: string;
  marksObtained?: number;
  maxMarks: number;
  passingMarks: number;
  grade?: string;
  isPassed?: boolean;
}

export interface StudentProfileSummary {
  student: StudentProfileInfo;
  attendance: AttendanceSummary;
  exams: ExamMarkRow[];
}

// ── Teacher Subject Assignment ──────────────────────────────────────────
export type TeacherAssignmentRole = 'CLASS_TEACHER' | 'SUBJECT_TEACHER';
export type TeacherAssignmentStatus = 'ACTIVE' | 'ARCHIVED';

export interface TeacherSubjectAssignment {
  assignmentId: string;
  teacherId: string;
  academicYearId: string;
  classId: string;
  sectionId?: string;
  subjectId?: string;
  /**
   * Which component of the subject the teacher owns — e.g. "theory"
   * or "practical" on a hybrid subject. Null / undefined for
   * single-component subjects and for CLASS_TEACHER-only assignments.
   */
  componentKey?: string;
  /**
   * Which teaching sub-part of the subject this assignment is for —
   * e.g. "physics" on an integrated Science course. Null / undefined
   * for subjects that don't define sub-parts. Orthogonal to
   * {@link #componentKey} (Theory / Practical / IA).
   */
  subPartKey?: string;
  roles: TeacherAssignmentRole[];
  status: TeacherAssignmentStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateTeacherAssignmentRequest {
  teacherId: string;
  academicYearId: string;
  classId: string;
  sectionId?: string;
  subjectId?: string;
  /** Required when the subject has multiple components and the role is SUBJECT_TEACHER. */
  componentKey?: string;
  /** Optional. Set when the subject defines sub-parts (e.g. Physics /
   *  Chemistry / Biology under Science) and this assignment is scoped
   *  to one of them. */
  subPartKey?: string;
  roles: TeacherAssignmentRole[];
}

export interface CarryForwardAssignmentsRequest {
  fromAcademicYearId: string;
  toAcademicYearId: string;
  teacherIds?: string[];
  skipExisting?: boolean;
}

export interface CarryForwardResult {
  fromYearLabel: string;
  toYearLabel: string;
  scanned: number;
  copied: number;
  skippedDuplicate: number;
  skippedNoMatchingClass: number;
  skippedNoMatchingSection: number;
  skippedNoMatchingSubject: number;
  skippedMissingClass: number;
  warnings: string[];
}

// ── Syllabus Tracker ────────────────────────────────────────────────────
export type SyllabusTopicStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED';

export interface SyllabusTopic {
  topicId: string;
  topicName: string;
  description?: string;
  plannedDate?: string;
  completionDate?: string;
  status: SyllabusTopicStatus;
  completionPercentage: number;
}

export interface Syllabus {
  syllabusId: string;
  classId: string;
  className: string;
  sectionId?: string;
  sectionName?: string;
  subjectId: string;
  subjectName: string;
  academicYearId: string;
  academicYearLabel: string;
  teacherId?: string;
  teacherName?: string;
  topics: SyllabusTopic[];
  totalTopics: number;
  completedTopics: number;
  progressPercentage: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateSyllabusRequest {
  classId: string;
  sectionId?: string;
  subjectId: string;
  subjectName?: string;
  academicYearId: string;
  topics: { topicId?: string; topicName: string; description?: string; plannedDate?: string }[];
}

export interface UpdateTopicStatusRequest {
  topicId: string;
  status: SyllabusTopicStatus;
  completionPercentage: number;
  /** YYYY-MM-DD; sent when a topic is marked done. */
  completedDate?: string;
}

// ── Assignments ─────────────────────────────────────────────────────────
export type AssignmentStatus = 'DRAFT' | 'PUBLISHED' | 'CLOSED';
export type SubmissionStatus = 'PENDING' | 'SUBMITTED' | 'LATE' | 'GRADED';

export interface Assignment {
  assignmentId: string;
  title: string;
  description?: string;
  classId: string;
  className: string;
  sectionId?: string;
  sectionName?: string;
  subjectId: string;
  subjectName: string;
  teacherId: string;
  teacherName: string;
  dueDate: string;
  maxMarks: number;
  fileUrl?: string;
  fileName?: string;
  status: AssignmentStatus;
  submissionsCount: number;
  totalStudents: number;
  createdAt: string;
}

export interface AssignmentSubmission {
  submissionId: string;
  assignmentId: string;
  studentId: string;
  studentName: string;
  rollNumber?: string;
  submittedAt?: string;
  fileUrl?: string;
  fileName?: string;
  answer?: string;
  marks?: number;
  feedback?: string;
  status: SubmissionStatus;
}

export interface CreateAssignmentRequest {
  title: string;
  description?: string;
  classId: string;
  sectionId?: string;
  subjectId: string;
  dueDate: string;
  maxMarks: number;
}

export interface GradeSubmissionRequest {
  marks: number;
  feedback?: string;
}

// ── Performance Analytics ───────────────────────────────────────────────
export interface PerformanceTrend {
  examName: string;
  examDate: string;
  totalMarks: number;
  obtainedMarks: number;
  percentage: number;
}

export interface SubjectAnalysis {
  subjectId: string;
  subjectName: string;
  averageMarks: number;
  maxMarks: number;
  percentage: number;
}

export interface GradeDistribution {
  grade: string;
  count: number;
  percentage: number;
}

export interface StudentPerformance {
  studentId: string;
  studentName: string;
  rollNumber?: string;
  className: string;
  trends: PerformanceTrend[];
  subjectAnalysis: SubjectAnalysis[];
  gradeDistribution: GradeDistribution[];
  overallPercentage: number;
  rank?: number;
  strengths: string[];
  areasToImprove: string[];
}

export interface ClassRanking {
  rank: number;
  studentId: string;
  studentName: string;
  rollNumber?: string;
  obtainedMarks: number;
  totalMarks: number;
  maxMarks: number;
  percentage: number;
}

// ── PTM (Parent-Teacher Meeting) ────────────────────────────────────────
export type PtmStatus = 'SCHEDULED' | 'ONGOING' | 'COMPLETED' | 'CANCELLED';
export type PtmSlotStatus = 'AVAILABLE' | 'BOOKED' | 'COMPLETED' | 'CANCELLED';

export interface PtmMeeting {
  ptmId: string;
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  slotDuration: number;
  location?: string;
  status: PtmStatus;
  totalSlots: number;
  bookedSlots: number;
  teacherIds: string[];
  createdBy: string;
  createdAt: string;
}

export interface PtmSlot {
  slotId: string;
  ptmId: string;
  teacherId: string;
  teacherName: string;
  startTime: string;
  endTime: string;
  status: PtmSlotStatus;
  parentId?: string;
  parentName?: string;
  studentId?: string;
  studentName?: string;
}

export interface CreatePtmRequest {
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  slotDuration: number;
  location?: string;
  teacherIds: string[];
}

export interface BookPtmSlotRequest {
  slotId: string;
  studentId: string;
}

// ── Events & Holidays ─────────────────────────────────────────────────
export type EventType = 'CULTURAL' | 'SPORTS' | 'ACADEMIC' | 'HOLIDAY' | 'MEETING' | 'OTHER';
export type RecurrencePattern = 'WEEKLY' | 'MONTHLY' | 'YEARLY';

export interface SchoolEvent {
  eventId: string;
  title: string;
  description?: string;
  createdBy?: string;
  type: EventType;
  startDate: string;
  endDate: string;
  isHoliday: boolean;
  isRecurring: boolean;
  recurrencePattern?: RecurrencePattern;
  visibleTo?: string[];
  // Derived on save from startDate — lets us filter by academic year / month.
  academicYearId?: string;
  year?: number;
  month?: number;
  createdAt?: string;
}

// ── Timetable ──────────────────────────────────────────────────────────
export interface TimetablePeriod {
  periodNumber: number;
  startTime: string;
  endTime: string;
  subjectId: string;
  subjectName?: string;
  teacherId: string;
  teacherName?: string;
  roomNumber: string;
  /**
   * For hybrid subjects with multiple attendance-tracked components
   * (e.g. Math: Theory + Practical) the timetable slot itself declares
   * which slice this period is for. Empty when the subject has a single
   * component or no slice was chosen at timetable time.
   */
  componentKey?: string;
  componentLabel?: string;
  /**
   * Teaching-side slice — set when the subject defines sub-parts
   * (Physics / Chemistry / Biology under an integrated Science course)
   * and this period is for one of them. Drives the attendance routing
   * downstream so the right teacher's attendance form scopes to the
   * right sub-part. Empty for subjects without sub-parts.
   */
  subPartKey?: string;
  subPartLabel?: string;
  /**
   * Free-text label for activity slots (Reading, Writing, Library, PE,
   * Assembly...). When set, subjectId / teacherId may be empty — the
   * slot is a supervised activity, not a teaching period. Downstream
   * flows (attendance, exams, report cards) key off subjectId and
   * naturally skip activity slots.
   */
  activityLabel?: string;
}

export interface TimetableDaySchedule {
  dayOfWeek: string;
  periods: TimetablePeriod[];
}

/** Per-timetable schedule shape — controls where lunch sits, what time
 *  periods start, and how times render to admins and parents. Optional
 *  on the wire (null on legacy timetables saved before this field
 *  existed); the builder substitutes sensible defaults when missing. */
export interface ScheduleConfig {
  firstPeriodStart?: string;       // "HH:mm" 24-hour, default "08:00"
  periodDurationMinutes?: number;  // default 45
  periodsBeforeLunch?: number;     // 0 = no lunch row, default 4
  lunchStart?: string;             // "HH:mm" 24-hour, default "11:00"
  lunchEnd?: string;               // "HH:mm" 24-hour, default "11:30"
  displayTimeFormat?: 'h12' | 'h24'; // default 'h12' (renders "1:00 PM")
  /** Number of periods for this day/schedule. Optional — only meaningful
   *  inside a per-day override where a day might have fewer periods
   *  (Saturday commonly has 4 instead of 7). Falls back to
   *  periodsBeforeLunch + 4 when unset. */
  periodsCount?: number;
  /** Optional per-day override. Key is uppercase day name (MONDAY..SATURDAY);
   *  the value replaces the outer config for that day only. Saturday commonly
   *  runs shorter hours, fewer periods, earlier lunch — set an override for
   *  it without touching Mon–Fri. Legacy timetables have this undefined.
   *  Values are marked possibly-undefined so a keyed lookup at runtime
   *  narrows cleanly. */
  perDayOverrides?: { [dayOfWeek: string]: ScheduleConfig | undefined };
}

export interface Timetable {
  timetableId: string;
  classId: string;
  className?: string;
  sectionId: string;
  sectionName?: string;
  academicYearId: string;
  schedule: TimetableDaySchedule[];
  scheduleConfig?: ScheduleConfig;
  createdAt?: string;
}

// ── Biometric Terminal ─────────────────────────────────────────────────
export interface BiometricTerminal {
  serial: string;
  label: string;
  lastSeenAt?: string;
  bindingCount: number;
  createdAt?: string;

  /** Activity snapshot — populated by the list endpoint so the admin
   *  card can show "N scans today · Anu B punched IN at 08:42" without
   *  a second round-trip. Any of these may be missing when the terminal
   *  has never pushed a scan yet. */
  todaysScanCount?: number;
  lastScanStudentName?: string;
  lastScanDirection?: 'IN' | 'OUT';
  lastScanAt?: string;
  /** Outcome of the most recent tap. When !== 'RECORDED' the card
   *  renders a "DROPPED" tag so the "N min ago" heartbeat and LAST
   *  PUNCH time agree on the actual last activity. */
  lastScanOutcome?: 'RECORDED' | 'DROPPED_DUPLICATE'
    | 'DROPPED_BEFORE_EXIT_WINDOW' | 'DROPPED_ALREADY_LEFT';
}

export interface BiometricTerminalBinding {
  terminalUserId: string;
  studentId: string;
  studentName: string;
  rollNumber?: string;
  className?: string;
  sectionName?: string;
  boundAt?: string;
  boundBy?: string;
}

export interface RegisterTerminalRequest {
  serial: string;
  label: string;
}

export interface UpdateTerminalRequest {
  label: string;
}

export interface BindTerminalUserRequest {
  terminalUserId: string;
  studentId: string;
}

export interface BiometricSettings {
  lateCutoff: string;
  /** HH:mm. Scans at or after this time count as EXIT scans; earlier
   *  scans count as ENTRY. Replaces the device's IN/OUT byte. */
  earliestExitTime: string;
  /** 1 = entry only (parents get 1 SMS/day). 2 = entry + exit
   *  (parents get up to 2 SMS/day). Extra scans past this quota
   *  are silently dropped by the backend. */
  expectedScansPerDay: number;
  /** HH:mm. When {@link absentAutoMarkEnabled} is true, a scheduled
   *  job at this time auto-marks students with no arrival scan as
   *  ABSENT and fires an in-app notification to parents. */
  absentAutoMarkTime: string;
  /** Opt-in per tenant. Off by default. */
  absentAutoMarkEnabled: boolean;
  notifyOnEntry: boolean;
  notifyOnExit: boolean;
  notifyOnEarlyLeave: boolean;
}

// ─── HR module — Employee Attendance ─────────────────────────────

/** One attendance row per employee per date. Written by any of three
 *  sources (LOCATION self-mark / BIOMETRIC scan / MANUAL by HR /
 *  REGULARIZATION after approval) and read on the "My Attendance" +
 *  HR daily / monthly views. */
export interface EmployeeAttendance {
  attendanceId: string;
  employeeId: string;
  /** ISO date "YYYY-MM-DD". */
  date: string;
  /** PRESENT / ABSENT / LATE / HALF_DAY / ON_LEAVE. */
  status: string;
  /** ISO instant. Null on ABSENT / ON_LEAVE rows. */
  inTime?: string;
  outTime?: string;
  source: 'LOCATION' | 'BIOMETRIC' | 'MANUAL' | 'REGULARIZATION' | 'LEAVE' | 'AUTO';
  markLatitude?: number;
  markLongitude?: number;
  markAccuracyMeters?: number;
  distanceFromCampusMeters?: number;
  mockLocation?: boolean;
  markedByUserId?: string;
  late: boolean;
  remarks?: string;
  createdAt?: string;
  updatedAt?: string;
}

/** Full per-tenant HR attendance settings — HR-only endpoint returns
 *  this. Employees fetch the {@link PublicAttendanceSettings} subset. */
export interface EmployeeAttendanceSettings {
  id?: string;
  tenantId?: string;

  locationBasedEnabled: boolean;
  biometricBasedEnabled: boolean;

  campusLatitude?: number;
  campusLongitude?: number;
  allowedRadiusMeters: number;
  rejectMockLocations: boolean;
  maxAccuracyMeters: number;

  expectedPunchesPerDay: number;
  /** "HH:mm" thresholds — all in the school's local timezone. */
  lateThreshold: string;
  /** Legacy IN-time threshold — kept for backward-compat reads; the
   *  compute path uses the two fields below. */
  halfDayThreshold: string;
  /** When true, HALF_DAY is stamped on OUT if the total hours
   *  worked (OUT − IN) is less than {@link halfDayMaxHours}. When
   *  false, employees only get PRESENT / LATE. */
  halfDayCalculationEnabled: boolean;
  halfDayMaxHours: number;
  autoAbsentTime: string;
  autoAbsentEnabled: boolean;
  /** Auto-OUT — stamps OUT at this time on rows still missing an
   *  OUT punch. Lets the half-day rule fire without a
   *  regularization request. Off by default. */
  autoOutEnabled: boolean;
  autoOutTime: string;

  regularizationEnabled: boolean;
  regularizationMaxBackdateDays: number;
  regularizationMonthlyCapPerEmployee: number;
  regularizationAutoApproveWindowMinutes: number;

  updatedAt?: string;
  updatedByUserId?: string;
}

/** Public projection any authenticated employee can fetch — drives
 *  the My Attendance page (do we show the Mark button? do we prompt
 *  for OUT? what's the radius so we can preview distance?). */
export interface PublicAttendanceSettings {
  locationBasedEnabled: boolean;
  biometricBasedEnabled: boolean;
  campusLatitude?: number;
  campusLongitude?: number;
  allowedRadiusMeters: number;
  maxAccuracyMeters: number;
  rejectMockLocations: boolean;
  expectedPunchesPerDay: number;
  lateThreshold: string;
  halfDayThreshold: string;
  regularizationEnabled: boolean;
  regularizationMaxBackdateDays: number;
}

/** PATCH body for the HR settings page — only fields the admin
 *  actually changed. */
export interface UpdateAttendanceSettingsRequest {
  locationBasedEnabled?: boolean;
  biometricBasedEnabled?: boolean;
  campusLatitude?: number;
  campusLongitude?: number;
  allowedRadiusMeters?: number;
  rejectMockLocations?: boolean;
  maxAccuracyMeters?: number;
  expectedPunchesPerDay?: number;
  lateThreshold?: string;
  halfDayThreshold?: string;
  halfDayCalculationEnabled?: boolean;
  halfDayMaxHours?: number;
  autoAbsentTime?: string;
  autoAbsentEnabled?: boolean;
  autoOutEnabled?: boolean;
  autoOutTime?: string;
  regularizationEnabled?: boolean;
  regularizationMaxBackdateDays?: number;
  regularizationMonthlyCapPerEmployee?: number;
  regularizationAutoApproveWindowMinutes?: number;
}

/** POST body — the browser's Geolocation reading. */
export interface MarkSelfAttendanceRequest {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  mocked?: boolean;
}

/** Response from POST /mark-self — the frontend uses `punchDirection`
 *  to render the right snackbar ("Marked IN" vs "Marked OUT"). */
export interface MarkSelfResponse {
  attendanceId: string;
  status: string;
  inTime?: string;
  outTime?: string;
  late: boolean;
  distanceFromCampusMeters?: number;
  punchDirection: 'IN' | 'OUT';
}

/**
 * Enriched row returned by GET /hr/attendance/daily — the plain
 * EmployeeAttendance model plus the employee's display name +
 * designation resolved server-side. Used so the HR Daily page can
 * render "kalika k · TEACHER" without a second call to the admin-
 * gated /employees endpoint.
 */
export interface HrDailyAttendance {
  attendanceId: string;
  employeeId: string;
  employeeName: string;
  designation?: string;

  date: string;
  status: string;
  late?: boolean;

  inTime?: string;
  outTime?: string;

  source?: 'LOCATION' | 'BIOMETRIC' | 'MANUAL' | 'REGULARIZATION' | 'AUTO';
  distanceFromCampusMeters?: number;
  markAccuracyMeters?: number;
  remarks?: string;
}

/**
 * Wrapper shape for GET /hr/attendance/report — bundles the daily
 * rows with the declared holiday dates that fall inside the range.
 * The frontend uses `holidayDates` to compute working-days
 * (workingDays = totalDays − Sundays − holidays) and to render
 * holiday cells distinctly in the detailed grid.
 */
export interface HrAttendanceReport {
  rows: HrDailyAttendance[];
  /** yyyy-MM-dd dates in the range that fall on a declared holiday.
   *  Multi-day holidays are already expanded — one entry per day. */
  holidayDates: string[];
  /** Human-readable holiday title, indexed alongside holidayDates. */
  holidayNames: string[];
  /** Sundays (and other normally-off days) the school has declared
   *  as WORKING via a WORKING_DAY event. These count as working days
   *  for the attendance % and render as normal weekday cells on the
   *  calendar (not week-off). Multi-day expanded, one entry per day. */
  workingDayDates?: string[];
}

/** HR-only manual entry payload. */
export interface ManualMarkRequest {
  employeeId: string;
  date: string;
  status: string;
  inTime?: string;
  outTime?: string;
  remarks?: string;
}

// ── HR Terminal Bindings (Phase 1b) ─────────────────────────

/**
 * Slim terminal shape shown in the HR bindings page's terminal
 * dropdown. Fewer fields than the admin-side TerminalResponse — HR
 * doesn't need scan counts or last-punch summaries.
 */
export interface HrTerminalDto {
  terminalSerial: string;
  label?: string;
  /** Last time this terminal pinged our ADMS endpoint. Absent for a
   *  freshly-registered device that hasn't dialled home yet. */
  lastSeenAt?: string;
  /** How many employees are already bound to this terminal. Drives
   *  the "N bindings" chip on the dropdown option. */
  employeeBindingCount: number;
}

/**
 * One row on the HR bindings table — the terminal user id plus the
 * mapped employee's identity. bindingId is only set after the row is
 * persisted; blank rows in the UI (before Add) don't carry it.
 */
export interface HrEmployeeTerminalBinding {
  bindingId?: string;
  terminalSerial: string;
  terminalUserId: string;

  employeeId: string;
  employeeName: string;
  /** Teacher.employeeRole — e.g. "TEACHER", "PRINCIPAL", "ACCOUNTANT".
   *  Shown as a subtitle so HR can disambiguate two people with the
   *  same first name. */
  designation?: string;

  /** userId of the HR admin who created / last updated the binding. */
  boundBy?: string;
  boundAt?: string;
}

/**
 * Employee shown in the "Add binding" dropdown — an employee who
 * isn't currently bound to any terminal. Filtering client-side would
 * require loading every teacher AND every binding, so the backend
 * does the subtraction.
 */
export interface HrUnboundEmployee {
  employeeId: string;
  name: string;
  designation?: string;
}

/** Payload for create + update — employeeId is required on create;
 *  update uses the URL path for the current terminalUserId and only
 *  needs the new one in the body. */
export interface HrBindingUpsertRequest {
  terminalUserId: string;
  employeeId?: string;
}

// ── Regularization workflow (Phase 2) ──────────────────────

/**
 * One regularization request in whatever state it's in. Same shape
 * on employee's "My Requests" list and HR's Approvals queue — status
 * discriminates.
 */
export interface RegularizationRequest {
  id: string;
  employeeId: string;
  employeeName: string;
  designation?: string;

  date: string;
  claimedInTime?: string;
  claimedOutTime?: string;
  reason: string;

  status: 'PENDING' | 'AUTO_APPROVED' | 'APPROVED' | 'REJECTED';

  reviewedByUserId?: string;
  reviewedAt?: string;
  reviewNotes?: string;

  requestedAt?: string;
}

/** Employee submit payload. At least one of the two times must be set. */
export interface SubmitRegularizationRequest {
  date: string;
  claimedInTime?: string;
  claimedOutTime?: string;
  reason: string;
}

/** HR approve / reject body — notes optional on approve, encouraged on reject. */
export interface RegularizationReviewRequest {
  notes?: string;
}

/**
 * Slim employee option for the HR-only manual-mark dialog picker.
 * Served by GET /hr/attendance/employees since HR can't call the
 * admin-gated /employees endpoint.
 */
export interface HrEmployeeOption {
  employeeId: string;
  name: string;
  designation?: string;
}

/**
 * One row on the HR bindings page's "Punches on this terminal"
 * panel — an employee's daily IN + OUT collapsed into what the UI
 * needs to render. Missing OUT (single-punch tenant or IN-only day)
 * is expressed as an absent outTime — UI shows "—".
 */
export interface HrTerminalPunch {
  employeeId: string;
  employeeName: string;
  designation?: string;
  terminalUserId?: string;
  /** 'PRESENT' | 'LATE' | 'HALF_DAY' — same vocabulary as
   *  EmployeeAttendance.status. */
  status?: string;
  late?: boolean;
  inTime?: string;
  outTime?: string;
}

// ── Leave module ─────────────────────────────────────────────

/**
 * One row in the tenant's leave-type catalog — e.g., CL / SL / EL /
 * LOP / MAT / PAT. Powers the Apply Leave dropdown (active only) and
 * the HR → Leave → Settings management page (all rows).
 *
 * <p>The fields cover the full HR policy surface: quotas + accrual +
 * carry-forward + notice period + max consecutive + gender
 * restriction + compulsory quota. The frontend only renders the
 * subset that's set — a type with all defaults reads as "simple".</p>
 */
export interface LeaveType {
  id: string;
  /** Uppercase short code, immutable once created. */
  code: string;
  name: string;
  description?: string;
  /** Hex color for badges and the calendar cell. */
  color?: string;

  defaultAnnualQuota: number;
  paid: boolean;
  active: boolean;
  sortOrder: number;

  carryForward: boolean;
  /** Cap on days carried into next year. 0 = uncapped. */
  carryForwardMax: number;
  /** YEARLY | MONTHLY | QUARTERLY. */
  accrualType: 'YEARLY' | 'MONTHLY' | 'QUARTERLY';

  /** Days advance notice required. 0 = same-day allowed. */
  minAdvanceDays: number;
  /** Max consecutive working days per single application. 0 = uncapped. */
  maxConsecutiveDays: number;
  /** Threshold beyond which a supporting document is required. */
  requiresAttachmentAfterDays: number;
  /** ANY | MALE | FEMALE — restricts who sees the type. */
  applicableGender: 'ANY' | 'MALE' | 'FEMALE';
  /** Compulsory quota — how many days MUST be taken per year. */
  mandatoryPerYear: number;
  /** Per-employment-category overrides. Null / empty on legacy types
   *  → the top-level fields above apply to every employee. */
  policies?: CategoryPolicy[] | null;
}

/** Employment category code — drives which per-category policy on
 *  a LeaveType applies to this employee. Legacy employees without a
 *  category are treated as FULL_TIME server-side. */
export type EmploymentCategory = 'FULL_TIME' | 'CONTRACT' | 'PROBATION' | 'PART_TIME';

/** Human-friendly labels for the employment-category dropdown. */
export const EMPLOYMENT_CATEGORY_OPTIONS: { value: EmploymentCategory; label: string }[] = [
  { value: 'FULL_TIME', label: 'Full-time' },
  { value: 'CONTRACT',  label: 'Contract'  },
  { value: 'PROBATION', label: 'Probation' },
  { value: 'PART_TIME', label: 'Part-time' },
];

/** Per-employment-category policy override on a LeaveType. Populated
 *  when HR enables "Different rules per employee type" on the Leave
 *  Type form. Legacy types leave this null → top-level fields on
 *  LeaveType apply to everyone. */
export interface CategoryPolicy {
  categoryCode: EmploymentCategory | null;
  annualQuota: number;
  accrualType: 'YEARLY' | 'MONTHLY' | 'QUARTERLY';
  carryForward: boolean;
  carryForwardMax: number;
  minAdvanceDays: number;
  maxConsecutiveDays: number;
  mandatoryPerYear: number;
}

/** Create + update payload. Code is required on create, ignored on
 *  update. Every other field is optional on update (partial patch). */
export interface UpsertLeaveTypeRequest {
  code?: string;
  name?: string;
  description?: string;
  color?: string;
  defaultAnnualQuota?: number;
  paid?: boolean;
  active?: boolean;
  sortOrder?: number;
  carryForward?: boolean;
  carryForwardMax?: number;
  accrualType?: 'YEARLY' | 'MONTHLY' | 'QUARTERLY';
  minAdvanceDays?: number;
  maxConsecutiveDays?: number;
  requiresAttachmentAfterDays?: number;
  applicableGender?: 'ANY' | 'MALE' | 'FEMALE';
  mandatoryPerYear?: number;
  /** Send the full desired list — [] clears overrides so top-level
   *  fields apply to everyone. Omit (null) to leave existing untouched. */
  policies?: CategoryPolicy[];
}

/** Per-employee, per-year, per-type balance row. remaining is derived
 *  on the server as allocated + carryForwardIn - used. Enriched with
 *  the type's color + policy fields so the widget can render context
 *  without a second round-trip. */
export interface LeaveBalance {
  leaveTypeCode: string;
  leaveTypeName: string;
  color?: string;
  paid: boolean;
  /** Effective accrual pattern for THIS employee (comes from their
   *  category's policy for per-category types, falls back to the
   *  type's top-level accrualType otherwise). */
  accrualType: 'YEARLY' | 'MONTHLY' | 'QUARTERLY';
  /** Effective annual quota after category resolution — what the row
   *  will finally credit by year-end. Lets the UI show "5 of 12
   *  credited" for MONTHLY types. */
  annualQuota?: number;
  /** How many monthly slices (0..{@link accrualTotalUnits}) have
   *  been credited into {@code allocated} so far. Grows over the
   *  year for MONTHLY / QUARTERLY types; equals the AY month count
   *  for YEARLY. */
  accruedUnits?: number;
  /** Total accrual slices for this academic year (the AY's month
   *  count — 10 for a Jun–Mar AY, 12 for a full Apr–Mar year).
   *  Denominator for the progress hint. */
  accrualTotalUnits?: number;

  allocated: number;
  carryForwardIn: number;
  used: number;
  remaining: number;

  mandatoryPerYear: number;
  mandatoryUsed: number;

  carryForwardEnabled: boolean;
  carryForwardMax: number;

  /** False when the underlying type has been deactivated — the row
   *  still surfaces for historical continuity but the UI dims it. */
  typeActive: boolean;
}

/** HR balance-sheet payload — one row per employee, full academic
 *  year of balances attached. Drives the HR → Leave → Balances page. */
export interface EmployeeLeaveBalanceSheet {
  employeeId: string;
  employeeName: string;
  designation?: string;
  /** Employment category (FULL_TIME/CONTRACT/PROBATION/PART_TIME). Used
   *  by the HR Balances page to render a small badge next to the name
   *  so per-category policy allocations are traceable. */
  employmentCategory?: EmploymentCategory;
  balances: LeaveBalance[];
}

/** Compact projection of an AcademicYear as used across the leave
 *  module (label + start/end dates suffice for pickers and hints). */
export interface AcademicYearLite {
  academicYearId: string;
  label: string;
  startDate?: string;   // ISO yyyy-MM-dd
  endDate?: string;
  isCurrent?: boolean;
}

/** HR partial-patch payload for overriding one employee's
 *  allocation / carry-forward / used for a (year, type). */
export interface OverrideBalanceRequest {
  allocated?: number;
  carryForwardIn?: number;
  used?: number;
}

/** Employee leave application — one row spans a date range. */
export interface LeaveApplication {
  id: string;
  employeeId: string;
  employeeName: string;
  designation?: string;

  leaveTypeCode: string;
  leaveTypeName: string;

  startDate: string;    // ISO yyyy-MM-dd
  endDate: string;      // ISO yyyy-MM-dd
  /** 2nd half of the first date. */
  startHalf: boolean;
  /** 1st half of the last date. Ignored when start == end. */
  endHalf: boolean;
  /** Which half is off on a single-day request — FIRST = morning off
   *  (employee comes in after lunch), SECOND = afternoon off. Null
   *  for full-day or multi-day requests. */
  halfDayPart?: 'FIRST' | 'SECOND' | null;
  /** Full = 1.0, half = 0.5 — computed server-side at submit. */
  days: number;

  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

  reviewedByUserId?: string;
  reviewedAt?: string;
  reviewNotes?: string;

  submittedByUserId?: string;
  requestedAt?: string;
  cancelledAt?: string;
}

/** Payload for POST /hr/leave/apply. */
export interface SubmitLeaveRequest {
  leaveTypeCode: string;
  startDate: string;    // ISO yyyy-MM-dd
  endDate: string;
  startHalf?: boolean;
  endHalf?: boolean;
  /** For single-day half-day requests: which half is off. Ignored
   *  on multi-day and full-day requests server-side. */
  halfDayPart?: 'FIRST' | 'SECOND' | null;
  reason: string;
}

/** Payload for approve/reject. Notes required on reject, optional on approve. */
export interface LeaveReviewRequest {
  notes?: string;
}

