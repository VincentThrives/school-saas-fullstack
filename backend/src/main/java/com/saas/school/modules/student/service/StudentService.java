package com.saas.school.modules.student.service;

import com.saas.school.common.audit.AuditService;
import com.saas.school.common.exception.BusinessException;
import com.saas.school.common.exception.ResourceNotFoundException;
import com.saas.school.common.response.PageResponse;
import com.saas.school.config.mongodb.TenantContext;
import com.saas.school.modules.academicyear.model.AcademicYear;
import com.saas.school.modules.academicyear.repository.AcademicYearRepository;
import com.saas.school.modules.student.dto.*;
import com.saas.school.modules.student.model.Student;
import com.saas.school.modules.student.repository.StudentRepository;
import com.saas.school.modules.attendance.model.StudentsAttendance;
import com.saas.school.modules.attendance.repository.StudentsAttendanceRepository;
import com.saas.school.modules.classes.model.SchoolClass;
import com.saas.school.modules.classes.model.Subject;
import com.saas.school.modules.classes.repository.SchoolClassRepository;
import com.saas.school.modules.classes.repository.SubjectRepository;
import com.saas.school.modules.exam.model.Exam;
import com.saas.school.modules.exam.model.ExamMark;
import com.saas.school.modules.exam.model.StudentAssessments;
import com.saas.school.modules.exam.repository.ExamRepository;
import com.saas.school.modules.exam.repository.ExamMarkRepository;
import com.saas.school.modules.exam.repository.StudentAssessmentsRepository;
import com.saas.school.modules.teacher.model.Teacher;
import com.saas.school.modules.teacher.model.TeacherSubjectAssignment;
import com.saas.school.modules.teacher.repository.TeacherRepository;
import com.saas.school.modules.teacher.repository.TeacherSubjectAssignmentRepository;
import com.saas.school.modules.user.model.User;
import com.saas.school.modules.user.model.UserRole;
import com.saas.school.modules.user.repository.UserRepository;
import com.saas.school.modules.user.service.UserService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

@Service
public class StudentService {

    private static final Logger log = LoggerFactory.getLogger(StudentService.class);

    @Autowired private StudentRepository studentRepository;
    @Autowired private UserRepository userRepository;
    @Autowired private UserService userService;
    @Autowired private AcademicYearRepository academicYearRepository;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private AuditService auditService;
    @Autowired private MongoTemplate mongoTemplate;
    @Autowired private TeacherRepository teacherRepository;
    @Autowired private TeacherSubjectAssignmentRepository assignmentRepository;
    @Autowired private SchoolClassRepository schoolClassRepository;
    @Autowired private SubjectRepository subjectRepository;
    @Autowired private StudentsAttendanceRepository studentsAttendanceRepository;
    @Autowired private ExamRepository examRepository;
    @Autowired private ExamMarkRepository examMarkRepository;
    @Autowired private StudentAssessmentsRepository studentAssessmentsRepository;

    public PageResponse<StudentDto> listStudents(int page, int size,
                                                  String classId, String sectionId, String search) {
        return listStudents(page, size, null, classId, sectionId, null, search);
    }

    public PageResponse<StudentDto> listStudents(int page, int size,
                                                  String academicYearId,
                                                  String classId, String sectionId, String search) {
        return listStudents(page, size, academicYearId, classId, sectionId, null, search);
    }

    /**
     * Paginated list with composable filters — every filter is optional and
     * stacks as an AND. Replaces a chain of "if classId else if search else …"
     * that couldn't mix filters (e.g. "search inside this academic year") and
     * forced the frontend to fetch 500 rows then re-filter in JavaScript.
     *
     * <p>Search matches against firstName, lastName, parentName, admissionNumber
     * and rollNumber. Case-insensitive substring.
     *
     * <p>{@code subjectId} is the elective filter: when supplied AND the
     * subject is marked elective AND {@code enrolledStudentIds} is non-empty,
     * the result is trimmed to the enrolled subset. Non-electives (and the
     * absent / unrecognised {@code subjectId} case) fall through to the
     * existing class+section query so every other caller behaves unchanged.
     */
    public PageResponse<StudentDto> listStudents(int page, int size,
                                                  String academicYearId,
                                                  String classId, String sectionId,
                                                  String subjectId, String search) {
        Criteria criteria = Criteria.where("deletedAt").is(null);
        if (academicYearId != null && !academicYearId.isBlank()) {
            criteria.and("academicYearId").is(academicYearId);
        }
        if (classId != null && !classId.isBlank()) {
            criteria.and("classId").is(classId);
        }
        if (sectionId != null && !sectionId.isBlank()) {
            criteria.and("sectionId").is(sectionId);
        }
        if (search != null && !search.isBlank()) {
            // Tokenize on whitespace so multi-word queries like "Priya H" or
            // "Hegde Priya" match a student whose firstName + lastName
            // together satisfy every token — even though no SINGLE field
            // contains the whole phrase. The earlier implementation did one
            // OR across fields with the raw query, so anything past the
            // first space silently returned nothing because "Priya H" was
            // never a substring of firstName ("Priya") or lastName
            // ("Hegde") taken alone.
            //
            // Semantics now:
            //   - Each whitespace-delimited token must match SOME searchable
            //     field (firstName / lastName / parentName / admissionNumber
            //     / rollNumber) — case-insensitive substring.
            //   - AND across tokens, OR across fields per token.
            //   - Word order does not matter ("Hegde Priya" works too).
            //   - A trailing space (still typing) is ignored.
            String[] tokens = search.trim().split("\\s+");
            java.util.List<Criteria> tokenCriterias = new java.util.ArrayList<>(tokens.length);
            for (String token : tokens) {
                if (token.isEmpty()) continue;
                String regex = java.util.regex.Pattern.quote(token);
                tokenCriterias.add(new Criteria().orOperator(
                        Criteria.where("firstName").regex(regex, "i"),
                        Criteria.where("lastName").regex(regex, "i"),
                        Criteria.where("parentName").regex(regex, "i"),
                        Criteria.where("admissionNumber").regex(regex, "i"),
                        Criteria.where("rollNumber").regex(regex, "i")
                ));
            }
            if (!tokenCriterias.isEmpty()) {
                criteria.andOperator(tokenCriterias.toArray(new Criteria[0]));
            }
        }

        // Elective filter — only applied when subjectId is supplied AND
        // the subject is marked elective AND its enrolledStudentIds list
        // is non-empty. Any other state (no subjectId, unknown id, non-
        // elective subject, or elective with empty roster) falls through
        // → the existing class+section criteria run unchanged. Every
        // existing flow (Students list, Day-wise Mark Attendance, etc.)
        // is unaffected because they don't pass subjectId.
        if (subjectId != null && !subjectId.isBlank()) {
            Subject subj = subjectRepository.findById(subjectId).orElse(null);
            if (subj != null && subj.isElective()
                    && subj.getEnrolledStudentIds() != null
                    && !subj.getEnrolledStudentIds().isEmpty()) {
                criteria.and("studentId").in(subj.getEnrolledStudentIds());
            }
        }

        Query query = new Query(criteria).with(Sort.by("createdAt").descending());
        long total = mongoTemplate.count(query, Student.class);
        query.skip((long) page * size).limit(size);
        List<Student> students = mongoTemplate.find(query, Student.class);

        return PageResponse.of(students.stream().map(this::toDto).toList(),
                total, page, size);
    }

    /** Resolve the currently logged-in student's record by their user id. */
    public StudentDto getStudentByUserId(String userId) {
        Student s = studentRepository.findByUserIdAndDeletedAtIsNull(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Student", userId));
        return toDto(s);
    }

    /**
     * Date-by-date attendance for one subject for the student identified by
     * {@code userId}. Reads the StudentsAttendance batch collection for the
     * student's class+section, keeps only batches with the matching subject,
     * pulls this student's entry from each, and tallies totals.
     */
    public SubjectAttendanceDetail getMySubjectAttendanceDetail(String userId, String subjectId) {
        Student me = studentRepository.findByUserIdAndDeletedAtIsNull(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Student", userId));
        SubjectAttendanceDetail out = new SubjectAttendanceDetail();
        out.setSubjectId(subjectId);
        out.setSubjectName(subjectRepository.findById(subjectId)
                .map(s -> s.getName()).orElse(subjectId));

        List<com.saas.school.modules.attendance.model.StudentsAttendance> batches =
                studentsAttendanceRepository.findByClassIdAndSectionIdAndDateGreaterThanEqualAndDateLessThanEqual(
                        me.getClassId(), me.getSectionId(),
                        java.time.LocalDate.of(1970, 1, 1),
                        java.time.LocalDate.of(2999, 12, 31));

        for (var doc : batches) {
            if (doc.getEntries() == null) continue;
            if (subjectId == null || subjectId.isBlank()) continue;
            if (!subjectId.equals(doc.getSubjectId())) continue;

            var myEntry = doc.getEntries().stream()
                    .filter(e -> me.getStudentId().equals(e.getStudentId()))
                    .findFirst().orElse(null);
            if (myEntry == null) continue;

            String status = myEntry.getStatus() == null ? "" : myEntry.getStatus().toUpperCase();
            String dateStr = doc.getDate() == null ? "" : doc.getDate().toString();
            out.getEntries().add(new SubjectAttendanceDetail.DayEntry(
                    dateStr, doc.getPeriodNumber(), status, myEntry.getRemarks()));

            out.setTotal(out.getTotal() + 1);
            switch (status) {
                case "PRESENT":  out.setPresent(out.getPresent() + 1); break;
                case "ABSENT":   out.setAbsent(out.getAbsent() + 1);   break;
                case "LATE":     out.setLate(out.getLate() + 1);       break;
                case "HALF_DAY": out.setLate(out.getLate() + 1);       break;
                default: /* unknown — counted in total but not in any bucket */ break;
            }
        }

        // Newest first.
        out.getEntries().sort((a, b) -> {
            int byDate = b.getDate().compareTo(a.getDate());
            if (byDate != 0) return byDate;
            return Integer.compare(a.getPeriodNumber(), b.getPeriodNumber());
        });

        out.setPercentage(out.getTotal() == 0 ? 0
                : Math.round(((double) out.getPresent() / out.getTotal()) * 10000.0) / 100.0);
        return out;
    }

    /**
     * Every attendance mark for the logged-in student in one academic year,
     * oldest first. Same year window and same records as
     * {@link #getStudentProfileSummary}, so the calendar on My Attendance
     * agrees with the totals. Read-only; a student only ever sees their own.
     */
    public MyAttendanceDays getMyAttendanceDays(String userId, String academicYearId) {
        Student me = studentRepository.findByUserIdAndDeletedAtIsNull(userId)
                .orElseThrow(() -> new ResourceNotFoundException("Student", userId));
        MyAttendanceDays out = new MyAttendanceDays();

        String yearId = (academicYearId == null || academicYearId.isBlank())
                ? me.getAcademicYearId() : academicYearId;
        AcademicYear ay = yearId == null ? null : academicYearRepository.findById(yearId).orElse(null);
        if (ay == null) ay = academicYearRepository.findByIsCurrent(true).orElse(null);
        if (ay == null || ay.getStartDate() == null || ay.getEndDate() == null
                || me.getClassId() == null || me.getSectionId() == null) {
            return out;
        }
        out.setAcademicYearId(ay.getAcademicYearId());
        out.setAcademicYearLabel(ay.getLabel());
        out.setFrom(ay.getStartDate().toString());
        out.setTo(ay.getEndDate().toString());

        List<StudentsAttendance> batches = studentsAttendanceRepository
                .findByClassIdAndSectionIdAndDateGreaterThanEqualAndDateLessThanEqual(
                        me.getClassId(), me.getSectionId(), ay.getStartDate(), ay.getEndDate());

        java.util.Set<String> subjectIds = new java.util.HashSet<>();
        for (StudentsAttendance doc : batches) {
            if (doc.getEntries() == null || doc.getDate() == null) continue;
            StudentsAttendance.StudentEntry mine = doc.getEntries().stream()
                    .filter(e -> me.getStudentId().equals(e.getStudentId()))
                    .findFirst().orElse(null);
            if (mine == null) continue;

            boolean dayWise = doc.getPeriodNumber() == 0;
            // The summary skips period marks without a subject; do the same.
            if (!dayWise && doc.getSubjectId() == null) continue;

            MyAttendanceDays.Mark m = new MyAttendanceDays.Mark();
            m.setDate(doc.getDate().toString());
            m.setPeriodNumber(doc.getPeriodNumber());
            m.setStatus(mine.getStatus() == null ? "" : mine.getStatus().toUpperCase());
            m.setRemarks(mine.getRemarks());
            if (!dayWise) {
                m.setSubjectId(doc.getSubjectId());
                subjectIds.add(doc.getSubjectId());
            }
            out.getMarks().add(m);
        }

        if (!subjectIds.isEmpty()) {
            java.util.Map<String, String> nameById = new java.util.HashMap<>();
            for (Subject s : subjectRepository.findBySubjectIdIn(new java.util.ArrayList<>(subjectIds))) {
                nameById.put(s.getSubjectId(), s.getName());
            }
            for (MyAttendanceDays.Mark m : out.getMarks()) {
                if (m.getSubjectId() != null) m.setSubjectName(nameById.getOrDefault(m.getSubjectId(), m.getSubjectId()));
            }
        }

        out.getMarks().sort((a, b) -> {
            int byDate = a.getDate().compareTo(b.getDate());
            return byDate != 0 ? byDate : Integer.compare(a.getPeriodNumber(), b.getPeriodNumber());
        });
        return out;
    }

    public StudentDto getStudent(String studentId) {
        return toDto(findStudent(studentId));
    }

    public StudentDto createStudent(CreateStudentRequest req) {
        if (studentRepository.findByAdmissionNumberAndDeletedAtIsNull(req.getAdmissionNumber()).isPresent()) {
            throw new BusinessException("Admission number already exists: " + req.getAdmissionNumber());
        }

        Student student = new Student();
        student.setStudentId(UUID.randomUUID().toString());
        student.setUserId(req.getUserId());
        // Title-case names; lowercase email; digits-only phone; UPPERCASE
        // blood group. Same normalisation the bulk import uses so manual
        // entries and imports land in the DB with one consistent shape.
        student.setFirstName(StudentFieldNormalizer.titleCase(req.getFirstName()));
        student.setLastName(StudentFieldNormalizer.titleCase(req.getLastName()));
        student.setPhone(StudentFieldNormalizer.phoneDigits(req.getPhone()));
        student.setEmail(StudentFieldNormalizer.lower(req.getEmail()));
        student.setAdmissionNumber(StudentFieldNormalizer.trimToNull(req.getAdmissionNumber()));
        student.setRollNumber(StudentFieldNormalizer.trimToNull(req.getRollNumber()));
        student.setClassId(req.getClassId());
        student.setSectionId(req.getSectionId());
        student.setAcademicYearId(req.getAcademicYearId());
        student.setParentIds(req.getParentIds());
        student.setDateOfBirth(req.getDateOfBirth());
        student.setGender(req.getGender());
        student.setBloodGroup(StudentFieldNormalizer.upper(req.getBloodGroup()));
        student.setAddress(normaliseAddress(mapAddress(req.getAddress())));
        student.setParentName(StudentFieldNormalizer.titleCase(req.getParentName()));
        student.setParentPhone(StudentFieldNormalizer.phoneDigits(req.getParentPhone()));
        student.setParentEmail(StudentFieldNormalizer.lower(req.getParentEmail()));
        student.setSubjectIds(req.getSubjectIds());

        // Create first academic record
        Student.AcademicRecord record = new Student.AcademicRecord(
                req.getAcademicYearId(), req.getClassId(), req.getSectionId(),
                req.getSubjectIds(), true);
        List<Student.AcademicRecord> records = new ArrayList<>();
        records.add(record);
        student.setAcademicRecords(records);

        // Auto-create User account for login
        String generatedUserId = autoCreateUserForStudent(student, req);
        if (generatedUserId != null) {
            student.setUserId(generatedUserId);
        }

        studentRepository.save(student);
        auditService.log("CREATE_STUDENT", "Student", student.getStudentId(),
                "Student created: " + student.getAdmissionNumber());
        return toDto(student);
    }

    public StudentDto updateStudent(String studentId, UpdateStudentRequest req) {
        Student s = findStudent(studentId);
        // Snapshot the OLD values that gate the password + username resync
        // rules. We need these BEFORE applying any changes so we can detect a
        // real diff against the saved state.
        String oldFirstName = s.getFirstName();
        java.time.LocalDate oldDob = s.getDateOfBirth();
        String oldParentPhone = s.getParentPhone();

        // Same normalisation as createStudent — Title-case names, digits-only
        // phone, lowercase email, UPPERCASE blood group.
        if (req.getFirstName()     != null) s.setFirstName(StudentFieldNormalizer.titleCase(req.getFirstName()));
        if (req.getLastName()      != null) s.setLastName(StudentFieldNormalizer.titleCase(req.getLastName()));
        if (req.getPhone()         != null) s.setPhone(StudentFieldNormalizer.phoneDigits(req.getPhone()));
        if (req.getEmail()         != null) s.setEmail(StudentFieldNormalizer.lower(req.getEmail()));
        if (req.getRollNumber()    != null) s.setRollNumber(StudentFieldNormalizer.trimToNull(req.getRollNumber()));
        if (req.getClassId()       != null) s.setClassId(req.getClassId());
        if (req.getSectionId()     != null) s.setSectionId(req.getSectionId());
        if (req.getGender()        != null) s.setGender(req.getGender());
        if (req.getDateOfBirth()   != null) s.setDateOfBirth(req.getDateOfBirth());
        if (req.getBloodGroup()    != null) s.setBloodGroup(StudentFieldNormalizer.upper(req.getBloodGroup()));
        if (req.getAddress()       != null) s.setAddress(normaliseAddress(mapAddress(req.getAddress())));
        if (req.getParentName()    != null) s.setParentName(StudentFieldNormalizer.titleCase(req.getParentName()));
        if (req.getParentPhone()   != null) s.setParentPhone(StudentFieldNormalizer.phoneDigits(req.getParentPhone()));
        if (req.getParentEmail()   != null) s.setParentEmail(StudentFieldNormalizer.lower(req.getParentEmail()));
        if (req.getSubjectIds()    != null) s.setSubjectIds(req.getSubjectIds());

        // Sync active academic record with updated top-level fields
        Student.AcademicRecord active = s.getActiveRecord();
        if (active != null) {
            active.setClassId(s.getClassId());
            active.setSectionId(s.getSectionId());
            active.setSubjectIds(s.getSubjectIds());
        }

        studentRepository.save(s);

        // If firstName or DOB actually changed, regenerate the linked User's
        // default password (DOB as DDMMYYYY) so the credentials stay in
        // lockstep with the profile values the admin sees. A firstName-only
        // edit no longer alters the password but still triggers the resync
        // so the User row's firstName/lastName display stays in sync.
        boolean firstNameChanged = !java.util.Objects.equals(oldFirstName, s.getFirstName());
        boolean dobChanged = !java.util.Objects.equals(oldDob, s.getDateOfBirth());
        if (s.getUserId() != null && (firstNameChanged || dobChanged)) {
            userService.resyncDefaultPassword(s.getUserId(), s.getFirstName(),
                    s.getLastName(), s.getDateOfBirth());
        }

        // If parentPhone changed, the username (which is derived from it)
        // would otherwise drift — login would silently require the OLD phone.
        // Rebuild the username from the new digits using the same scheme
        // autoCreateUserForStudent uses, preserving sibling-suffix form.
        boolean parentPhoneChanged = !java.util.Objects.equals(oldParentPhone, s.getParentPhone());
        if (parentPhoneChanged) {
            resyncUsernameAfterParentPhoneChange(s, s.getParentPhone());
        }

        auditService.log("UPDATE_STUDENT", "Student", studentId, "Student updated");
        return toDto(s);
    }

    public void deleteStudent(String studentId) {
        Student s = findStudent(studentId);
        s.setDeletedAt(Instant.now());
        studentRepository.save(s);
        auditService.log("DELETE_STUDENT", "Student", studentId, "Student soft deleted");
    }

    /**
     * Self-service update for the logged-in student. Only fields on
     * {@link StudentSelfUpdateRequest} are honored — firstName, DOB, class
     * etc. cannot be changed via this path even if the client sends them
     * (the DTO simply doesn't expose those fields).
     *
     * No password resync hook is needed here: by construction this endpoint
     * cannot change the firstName/DOB inputs that drive the auto-password.
     */
    public StudentDto updateMyProfile(String userId, StudentSelfUpdateRequest req) {
        StudentDto me = getStudentByUserId(userId);
        Student s = findStudent(me.getStudentId());
        // Snapshot the OLD parent phone so we know whether to resync the
        // username after save. Password resync isn't a concern here — the
        // self-service DTO doesn't expose DOB, so the value the password
        // derives from cannot change via this path.
        String oldParentPhone = s.getParentPhone();
        if (req.getPhone()       != null) s.setPhone(req.getPhone());
        if (req.getEmail()       != null) s.setEmail(req.getEmail());
        if (req.getBloodGroup()  != null) s.setBloodGroup(req.getBloodGroup());
        if (req.getAddress()     != null) s.setAddress(mapAddress(req.getAddress()));
        if (req.getParentName()  != null) s.setParentName(req.getParentName());
        if (req.getParentPhone() != null) s.setParentPhone(StudentFieldNormalizer.phoneDigits(req.getParentPhone()));
        if (req.getParentEmail() != null) s.setParentEmail(req.getParentEmail());
        studentRepository.save(s);

        // Username = parent phone digits (with sibling suffix). If the
        // student edited their parentPhone, rebuild the username so the next
        // login uses the new phone. Without this the student would still
        // have to type the OLD phone to log in even though Student.parentPhone
        // shows the new one.
        boolean parentPhoneChanged = !java.util.Objects.equals(oldParentPhone, s.getParentPhone());
        if (parentPhoneChanged) {
            resyncUsernameAfterParentPhoneChange(s, s.getParentPhone());
        }

        auditService.log("PROFILE_SELF_UPDATE", "Student", s.getStudentId(),
                "Student updated own profile");
        return toDto(s);
    }

    /** Year-end bulk promotion: move all students in classId/sectionId to nextClassId/nextSectionId */
    public BulkPromoteResult bulkPromote(BulkPromoteRequest req) {
        // Validate: FROM academic year must have ended
        var students = studentRepository.findByClassIdAndSectionIdAndDeletedAtIsNull(
                req.getFromClassId(), req.getFromSectionId());
        if (!students.isEmpty()) {
            String fromAcademicYearId = students.get(0).getAcademicYearId();
            if (fromAcademicYearId != null) {
                academicYearRepository.findById(fromAcademicYearId).ifPresent(ay -> {
                    if (ay.getEndDate() != null && ay.getEndDate().isAfter(java.time.LocalDate.now())) {
                        throw new BusinessException("Academic year \"" + ay.getLabel()
                                + "\" has not completed yet (ends on " + ay.getEndDate()
                                + "). Promotion is allowed only after the academic year ends.");
                    }
                });
            }
        }
        int promoted = 0, skipped = 0;

        for (Student s : students) {
            if (req.getExcludedStudentIds() != null
                    && req.getExcludedStudentIds().contains(s.getStudentId())) {
                skipped++;
                continue;
            }

            // Deactivate current active record (preserve history)
            if (s.getAcademicRecords() != null) {
                s.getAcademicRecords().forEach(r -> r.setActive(false));
            } else {
                // Migrate legacy student: create a record from current flat fields
                List<Student.AcademicRecord> records = new ArrayList<>();
                records.add(new Student.AcademicRecord(
                        s.getAcademicYearId(), s.getClassId(), s.getSectionId(),
                        s.getSubjectIds(), false));
                s.setAcademicRecords(records);
            }

            // Add new active record for the promoted class
            Student.AcademicRecord newRecord = new Student.AcademicRecord(
                    req.getToAcademicYearId(), req.getToClassId(), req.getToSectionId(),
                    null, true);
            s.getAcademicRecords().add(newRecord);

            // Sync top-level fields from new active record
            s.setClassId(req.getToClassId());
            s.setSectionId(req.getToSectionId());
            s.setAcademicYearId(req.getToAcademicYearId());
            s.setSubjectIds(null); // subjects for new class to be assigned later

            studentRepository.save(s);
            promoted++;
        }

        auditService.log("BULK_PROMOTE", "Student", "bulk",
                "Promoted " + promoted + " students to class " + req.getToClassId());
        return new BulkPromoteResult(promoted, skipped);
    }

    // ── Bulk import (Excel) ─────────────────────────────────────────

    /**
     * Insert many students at once, fast. Used by the Excel import path
     * where the regular per-row createStudent() would be unacceptable —
     * each call does ~6 DB round-trips plus a 100ms BCrypt hash, so 1800
     * rows would take 3-5 minutes and time the dialog out.
     *
     * <p>What this does differently:
     * <ol>
     *   <li><b>One uniqueness scan</b> — batch-load existing admission
     *       numbers in a single query; the importer pre-checked for dupes
     *       in the file, so we only need to confirm none collide with the
     *       DB right now.</li>
     *   <li><b>Parallel BCrypt</b> — each row needs a hashed password for
     *       the auto-created User account; parallelStream spreads that
     *       CPU work across cores.</li>
     *   <li><b>Two bulk writes</b> — one saveAll for Users, one saveAll
     *       for Students. Replaces ~10,800 single inserts (for 1800 rows)
     *       with two batched operations.</li>
     *   <li><b>One audit log entry</b> — covers the whole import. Per-row
     *       audit would otherwise dominate the response time.</li>
     * </ol>
     *
     * <p>Returns the list of created student ids in input order.
     */
    public List<String> bulkInsertFromImport(List<CreateStudentRequest> reqs) {
        if (reqs == null || reqs.isEmpty()) return List.of();

        // Final-mile uniqueness guard. The importer already de-duped
        // within-file; this catches the case where another admin created
        // a student with one of these admission numbers between the
        // validation pass and now.
        List<String> admissionNumbers = reqs.stream()
                .map(CreateStudentRequest::getAdmissionNumber)
                .filter(Objects::nonNull)
                .toList();
        List<Student> conflicting = studentRepository
                .findByAdmissionNumberInAndDeletedAtIsNull(admissionNumbers);
        if (!conflicting.isEmpty()) {
            String first = conflicting.get(0).getAdmissionNumber();
            throw new BusinessException(
                    "Admission number already exists: " + first
                    + " (and " + (conflicting.size() - 1) + " more). "
                    + "Re-download the template to refresh, then re-upload.");
        }

        String tenantId = TenantContext.getTenantId();
        Instant now = Instant.now();

        // ── Pre-generate unique student usernames ────────────────────
        // Scheme: username = parent's mobile number (digits only).
        //   First child of a family → "9876543210"
        //   2nd, 3rd siblings (same phone) → "9876543210varun", "9876543210pari"
        //
        // Sibling case appends the lowercased first name so the parent can
        // always derive the username from "my phone + my child's first name"
        // without looking it up. No separator — keeps usernames short and
        // easy to type on a mobile. If even that collides (twin with same
        // name AND same parent phone — vanishingly rare), append a numeric
        // tail to keep things saving rather than throw mid-batch.
        //
        // Must be SEQUENTIAL so siblings inside this batch see each other.
        // BCrypt still parallelises below; only this cheap math is serial.
        // We prime the "taken" set with every existing username in the
        // tenant so a teacher whose username happens to be "9876543210"
        // doesn't collide with an incoming student.
        Set<String> taken = new HashSet<>();
        for (User u : userRepository.findAllByDeletedAtIsNull()) {
            if (u != null && u.getUsername() != null) {
                taken.add(u.getUsername().toLowerCase(Locale.ROOT));
            }
        }
        List<String> assignedUsernames = new ArrayList<>(reqs.size());
        for (CreateStudentRequest req : reqs) {
            String phoneDigits = StudentFieldNormalizer.phoneDigits(req.getParentPhone());
            if (phoneDigits == null || phoneDigits.length() < 10) {
                // Required-field validator already runs upstream — this branch
                // only fires on malformed-but-present rows that somehow slip
                // through. Fall back to a unique placeholder so the import
                // still succeeds; admin can correct the phone later.
                phoneDigits = "no-phone-" + java.util.UUID.randomUUID().toString().substring(0, 6);
            }
            String pick = phoneDigits;
            if (taken.contains(pick)) {
                // Sibling path — append the lowercased first name. No
                // separator: "9876543210pari" reads as cleanly as the bare
                // phone and stays short enough to type on a mobile.
                String firstSlug = StudentFieldNormalizer.usernameSlug(req.getFirstName());
                if (firstSlug == null) firstSlug = "child";
                pick = phoneDigits + firstSlug;
                // Twin-with-same-name fallback — append numeric tail.
                int n = 2;
                while (taken.contains(pick)) {
                    pick = phoneDigits + firstSlug + n;
                    n++;
                }
            }
            taken.add(pick);
            assignedUsernames.add(pick);
        }

        // Build User + Student docs in parallel — BCrypt is the most
        // expensive single step per row, so parallelStream spreads that
        // across CPU cores. Each tuple stays in (req-order) by zipping
        // results back to a list at the end.
        List<UserStudentPair> pairs = java.util.stream.IntStream.range(0, reqs.size())
                .parallel()
                .mapToObj(i -> buildPair(reqs.get(i), tenantId, now, assignedUsernames.get(i)))
                .toList();

        List<User> users = new ArrayList<>(pairs.size());
        List<Student> students = new ArrayList<>(pairs.size());
        for (UserStudentPair p : pairs) {
            users.add(p.user);
            students.add(p.student);
        }

        // Two bulk writes — Mongo treats saveAll as an ordered batch
        // operation, which is dramatically faster than N single saves.
        userRepository.saveAll(users);
        studentRepository.saveAll(students);

        auditService.log("BULK_IMPORT_STUDENTS", "Student", String.valueOf(students.size()),
                "Imported " + students.size() + " students via Excel upload");

        return students.stream().map(Student::getStudentId).toList();
    }

    /** Pair carrier so the parallel stream returns both halves at once. */
    private static final class UserStudentPair {
        final User user;
        final Student student;
        UserStudentPair(User user, Student student) { this.user = user; this.student = student; }
    }

    /** Build one (User, Student) pair from a request. No DB I/O.
     *
     *  @param assignedUsername the pre-generated unique slug to use as
     *                          the student's login id. Caller computes
     *                          these sequentially so in-batch suffixing
     *                          ("varun2", "varun3") stays deterministic
     *                          even though this method runs in parallel. */
    private UserStudentPair buildPair(CreateStudentRequest req, String tenantId, Instant now,
                                      String assignedUsername) {
        String studentId = UUID.randomUUID().toString();
        String firstName = StudentFieldNormalizer.titleCase(req.getFirstName());
        String lastName  = StudentFieldNormalizer.titleCase(req.getLastName());

        // Student login scheme — username = lowercase first-name slug
        // (passed in pre-deduped), password = DOB as DDMMYYYY. Falls back
        // to a safe placeholder if DOB is somehow missing so a row with
        // a half-broken date still ends up with a working account the
        // admin can later patch.
        String loginUsername = assignedUsername;
        String defaultPassword = StudentFieldNormalizer.dobAsPassword(req.getDateOfBirth());
        if (defaultPassword == null) defaultPassword = "00000000";

        String emailRaw = req.getEmail() != null && !req.getEmail().isEmpty()
                ? req.getEmail() : loginUsername + "@student.school";
        String userEmail = StudentFieldNormalizer.lower(emailRaw);

        User user = new User();
        user.setUserId(UUID.randomUUID().toString());
        user.setTenantId(tenantId);
        user.setEmail(userEmail);
        user.setUsername(loginUsername);
        user.setPasswordHash(passwordEncoder.encode(defaultPassword));   // <-- the slow bit, parallelised
        user.setRole(UserRole.STUDENT);
        user.setFirstName(firstName);
        user.setLastName(lastName);
        user.setPhone(StudentFieldNormalizer.phoneDigits(req.getPhone()));
        user.setActive(true);
        user.setLocked(false);
        user.setFailedLoginAttempts(0);
        user.setCreatedAt(now);

        Student student = new Student();
        student.setStudentId(studentId);
        student.setUserId(user.getUserId());
        student.setFirstName(firstName);
        student.setLastName(lastName);
        student.setPhone(StudentFieldNormalizer.phoneDigits(req.getPhone()));
        student.setEmail(StudentFieldNormalizer.lower(req.getEmail()));
        student.setAdmissionNumber(StudentFieldNormalizer.trimToNull(req.getAdmissionNumber()));
        student.setRollNumber(StudentFieldNormalizer.trimToNull(req.getRollNumber()));
        student.setClassId(req.getClassId());
        student.setSectionId(req.getSectionId());
        student.setAcademicYearId(req.getAcademicYearId());
        student.setParentIds(req.getParentIds());
        student.setDateOfBirth(req.getDateOfBirth());
        student.setGender(req.getGender());
        student.setBloodGroup(StudentFieldNormalizer.upper(req.getBloodGroup()));
        student.setAddress(normaliseAddress(mapAddress(req.getAddress())));
        student.setParentName(StudentFieldNormalizer.titleCase(req.getParentName()));
        student.setParentPhone(StudentFieldNormalizer.phoneDigits(req.getParentPhone()));
        student.setParentEmail(StudentFieldNormalizer.lower(req.getParentEmail()));
        student.setSubjectIds(req.getSubjectIds());

        Student.AcademicRecord record = new Student.AcademicRecord(
                req.getAcademicYearId(), req.getClassId(), req.getSectionId(),
                req.getSubjectIds(), true);
        List<Student.AcademicRecord> records = new ArrayList<>(1);
        records.add(record);
        student.setAcademicRecords(records);

        return new UserStudentPair(user, student);
    }

    /**
     * Re-derive a student's {@link User#getUsername()} after their
     * {@code parentPhone} has changed. Keeps the login id in lockstep
     * with the new phone using the same scheme as
     * {@link #autoCreateUserForStudent}: bare digits for the first
     * child, digits + first-name slug for siblings, plus a numeric
     * suffix if the new candidate collides with another user.
     *
     * <p>Detects "sibling" vs "first child" from the OLD username — if
     * it ends with the student's first-name slug (with optional
     * trailing collision digits), the new username keeps the slug so
     * the family-grouping convention persists even when one sibling's
     * phone changes alone.</p>
     *
     * <p>Silent no-op when: the student has no linked user, the new
     * phone isn't a usable 10+ digit string, or the rebuilt candidate
     * equals the current username (idempotent retries don't churn the
     * audit log). Looping past 1000 suffix attempts is logged and
     * skipped — never seen in practice but keeps the loop bounded.</p>
     */
    private void resyncUsernameAfterParentPhoneChange(Student student, String newParentPhone) {
        if (student == null || student.getUserId() == null) return;
        String newDigits = StudentFieldNormalizer.phoneDigits(newParentPhone);
        if (newDigits == null || newDigits.length() < 10) return;

        User user = userRepository.findById(student.getUserId()).orElse(null);
        if (user == null) return;
        String oldUsername = user.getUsername();
        if (oldUsername == null) return;

        // ── Preference order ───────────────────────────────────────
        // 1) Plain phone digits — the cleanest form. Even if the
        //    student's OLD username had the sibling-form suffix
        //    ("9945255052stus"), when the new phone digits are free
        //    we promote back to the clean form.
        // 2) Digits + firstname-slug — the sibling form, used only
        //    when the plain digits are already taken by another
        //    student (siblings on the same phone).
        // 3) Digits + slug + N — numeric suffix for further
        //    collisions (rare, e.g. two siblings on new phone).
        String slug = StudentFieldNormalizer.usernameSlug(student.getFirstName());
        if (slug == null || slug.isEmpty()) slug = "child";

        String finalCandidate = newDigits;
        if (isUsernameTakenByOther(finalCandidate, user.getUserId())) {
            finalCandidate = newDigits + slug;
            int n = 2;
            while (isUsernameTakenByOther(finalCandidate, user.getUserId())) {
                finalCandidate = newDigits + slug + n;
                n++;
                if (n > 1000) {
                    log.warn("resyncUsernameAfterParentPhoneChange ran out of suffixes for {}", newDigits);
                    return;
                }
            }
        }

        if (finalCandidate.equals(oldUsername)) return;

        user.setUsername(finalCandidate);
        userRepository.save(user);
        log.info("Username resynced after parentPhone change: userId={} {} -> {}",
                user.getUserId(), oldUsername, finalCandidate);
        auditService.log("RESYNC_USERNAME", "User", user.getUserId(),
                "Username regenerated after parentPhone update: " + oldUsername + " -> " + finalCandidate);
    }

    /** True when {@code candidate} is already claimed by a user other
     *  than {@code ownerUserId}. Self-owned matches don't count as a
     *  conflict (a re-run of the resync must be a no-op). */
    private boolean isUsernameTakenByOther(String candidate, String ownerUserId) {
        return userRepository.findByUsernameAndDeletedAtIsNull(candidate)
                .map(u -> !u.getUserId().equals(ownerUserId))
                .orElse(false);
    }

    // ── Auto User Creation ─────────────────────────────────────────

    private String autoCreateUserForStudent(Student student, CreateStudentRequest req) {
        try {
            // ── Username scheme — parent's phone digits.
            //   First child of a family → "9876543210"
            //   Sibling (phone already taken) → "9876543210varun"
            //   Twin same name (rare) → "9876543210varun2", "varun3" …
            // No separator between phone and name — keeps the username short
            // enough to comfortably type on a mobile keypad. The phone column
            // is @NotBlank on the DTO, so a null here is a legit programmer
            // error — we fall back to a UUID-tail slug so the account still
            // saves and the admin can fix the phone later.
            String phoneDigits = StudentFieldNormalizer.phoneDigits(req.getParentPhone());
            if (phoneDigits == null || phoneDigits.length() < 10) {
                phoneDigits = "no-phone-" + java.util.UUID.randomUUID().toString().substring(0, 6);
            }
            String loginUsername = phoneDigits;
            if (userRepository.existsByUsernameAndDeletedAtIsNull(loginUsername)) {
                String firstSlug = StudentFieldNormalizer.usernameSlug(req.getFirstName());
                if (firstSlug == null) firstSlug = "child";
                loginUsername = phoneDigits + firstSlug;
                int n = 2;
                while (userRepository.existsByUsernameAndDeletedAtIsNull(loginUsername)) {
                    loginUsername = phoneDigits + firstSlug + n;
                    n++;
                }
            }

            // ── Password = DOB as DDMMYYYY. Falls back to a safe placeholder
            // if DOB wasn't provided so the account stays usable for an admin
            // to log in and fix the record.
            String password = StudentFieldNormalizer.dobAsPassword(req.getDateOfBirth());
            if (password == null) password = "00000000";

            // Email defaults to <username>@student.school so we always have a
            // unique recovery channel even when the admin didn't enter one.
            // The username-existence loop above guarantees this is unique too.
            String email = req.getEmail() != null && !req.getEmail().isEmpty()
                    ? StudentFieldNormalizer.lower(req.getEmail())
                    : loginUsername + "@student.school";
            if (userRepository.existsByEmailAndDeletedAtIsNull(email)) {
                log.warn("User with email {} already exists, linking student to it", email);
                return userRepository.findByEmailAndDeletedAtIsNull(email)
                        .map(User::getUserId).orElse(null);
            }

            User user = new User();
            user.setUserId(UUID.randomUUID().toString());
            user.setTenantId(TenantContext.getTenantId());
            user.setEmail(email);
            user.setUsername(loginUsername);
            user.setPasswordHash(passwordEncoder.encode(password));
            user.setRole(UserRole.STUDENT);
            user.setFirstName(StudentFieldNormalizer.titleCase(req.getFirstName()));
            user.setLastName(StudentFieldNormalizer.titleCase(req.getLastName()));
            user.setPhone(StudentFieldNormalizer.phoneDigits(req.getPhone()));
            user.setActive(true);
            user.setLocked(false);
            user.setFailedLoginAttempts(0);
            user.setCreatedAt(Instant.now());

            userRepository.save(user);
            log.info("Auto-created Student User: username={}, password={}", loginUsername, password);
            return user.getUserId();
        } catch (Exception e) {
            log.error("Failed to auto-create User for student: {}", e.getMessage());
            return null;
        }
    }

    // ── Helpers ───────────────────────────────────────────────────

    private Student findStudent(String studentId) {
        return studentRepository.findById(studentId)
                .filter(s -> s.getDeletedAt() == null)
                .orElseThrow(() -> new ResourceNotFoundException("Student not found"));
    }

    private Student.Address mapAddress(CreateStudentRequest.AddressDto dto) {
        if (dto == null) return null;
        Student.Address address = new Student.Address();
        address.setStreet(dto.getStreet());
        address.setCity(dto.getCity());
        address.setState(dto.getState());
        address.setZip(dto.getZip());
        return address;
    }

    private Student.Address mapAddress(UpdateStudentRequest.AddressDto dto) {
        if (dto == null) return null;
        Student.Address address = new Student.Address();
        address.setStreet(dto.getStreet());
        address.setCity(dto.getCity());
        address.setState(dto.getState());
        address.setZip(dto.getZip());
        return address;
    }

    /**
     * Apply Title Case + digit-only normalisation to an Address. Returns null
     * when the input is null, and silently drops the address altogether when
     * every field ends up blank (so a row that only set city wins doesn't
     * persist as an {street: null, city: "X", state: null, zip: null}).
     */
    Student.Address normaliseAddress(Student.Address address) {
        if (address == null) return null;
        String street = StudentFieldNormalizer.titleCase(address.getStreet());
        String city = StudentFieldNormalizer.titleCase(address.getCity());
        String state = StudentFieldNormalizer.titleCase(address.getState());
        String zip = StudentFieldNormalizer.trimToNull(address.getZip());
        if (street == null && city == null && state == null && zip == null) return null;
        Student.Address out = new Student.Address();
        out.setStreet(street);
        out.setCity(city);
        out.setState(state);
        out.setZip(zip);
        return out;
    }

    public StudentDto toDto(Student s) {
        StudentDto dto = new StudentDto();
        dto.setStudentId(s.getStudentId());
        dto.setUserId(s.getUserId());
        dto.setFirstName(s.getFirstName());
        dto.setLastName(s.getLastName());
        dto.setPhone(s.getPhone());
        dto.setEmail(s.getEmail());
        dto.setAdmissionNumber(s.getAdmissionNumber());
        dto.setRollNumber(s.getRollNumber());
        dto.setClassId(s.getClassId());
        dto.setSectionId(s.getSectionId());
        dto.setAcademicYearId(s.getAcademicYearId());
        dto.setParentIds(s.getParentIds());
        dto.setDateOfBirth(s.getDateOfBirth());
        dto.setGender(s.getGender());
        dto.setBloodGroup(s.getBloodGroup());
        dto.setParentName(s.getParentName());
        dto.setParentPhone(s.getParentPhone());
        dto.setParentEmail(s.getParentEmail());
        dto.setSubjectIds(s.getSubjectIds());
        dto.setAddress(s.getAddress());
        dto.setAcademicRecords(s.getAcademicRecords());
        dto.setCreatedAt(s.getCreatedAt());
        return dto;
    }

    // ── My Students (teacher view) ───────────────────────────────────

    /**
     * Returns the students for every section where the current teacher is
     * the CLASS_TEACHER. One HTTP call, fully resolved server-side.
     * If the caller has no teacher profile, or no CLASS_TEACHER assignment,
     * the response flags {@code classTeacher=false} with a human-readable
     * reason and an empty classes list.
     */
    public MyClassStudentsResponse getMyClassStudents(String userId) {
        MyClassStudentsResponse res = new MyClassStudentsResponse();

        if (userId == null) {
            res.setClassTeacher(false);
            res.setReason("NO_PROFILE");
            return res;
        }
        Teacher teacher = teacherRepository.findByUserIdAndDeletedAtIsNull(userId).orElse(null);
        if (teacher == null) {
            res.setClassTeacher(false);
            res.setReason("NO_PROFILE");
            return res;
        }

        // Pull all assignments for the teacher — the canonical source — and
        // keep only the rows where they are the CLASS_TEACHER.
        List<TeacherSubjectAssignment> mine = assignmentRepository.findByTeacherId(teacher.getTeacherId());
        List<TeacherSubjectAssignment> classTeacherRows = new ArrayList<>();
        for (TeacherSubjectAssignment a : mine) {
            if (a.getStatus() == TeacherSubjectAssignment.Status.ARCHIVED) continue;
            if (a.getRoles() == null) continue;
            if (!a.getRoles().contains(TeacherSubjectAssignment.Role.CLASS_TEACHER)) continue;
            if (a.getClassId() == null || a.getSectionId() == null) continue;
            classTeacherRows.add(a);
        }

        // Legacy fallback — SchoolClass.sections[].classTeacherId
        if (classTeacherRows.isEmpty()) {
            for (SchoolClass cls : schoolClassRepository.findAll()) {
                if (cls.getSections() == null) continue;
                for (SchoolClass.Section sec : cls.getSections()) {
                    String ct = sec.getClassTeacherId();
                    if (ct == null) continue;
                    if (ct.equals(teacher.getTeacherId()) || ct.equals(teacher.getUserId())) {
                        TeacherSubjectAssignment shim = new TeacherSubjectAssignment();
                        shim.setClassId(cls.getClassId());
                        shim.setSectionId(sec.getSectionId());
                        shim.setAcademicYearId(cls.getAcademicYearId());
                        classTeacherRows.add(shim);
                    }
                }
            }
        }

        if (classTeacherRows.isEmpty()) {
            res.setClassTeacher(false);
            res.setReason("NO_CLASS_TEACHER_ROLE");
            return res;
        }

        // For every class-teacher row, load students and snapshot class/section/AY names.
        for (TeacherSubjectAssignment a : classTeacherRows) {
            MyClassStudentsResponse.ClassStudents block = new MyClassStudentsResponse.ClassStudents();
            block.setClassId(a.getClassId());
            block.setSectionId(a.getSectionId());
            block.setAcademicYearId(a.getAcademicYearId());

            SchoolClass cls = schoolClassRepository.findById(a.getClassId()).orElse(null);
            if (cls != null) {
                block.setClassName(cls.getName());
                if (cls.getSections() != null) {
                    cls.getSections().stream()
                            .filter(s -> a.getSectionId().equals(s.getSectionId()))
                            .findFirst()
                            .ifPresent(s -> block.setSectionName(s.getName()));
                }
            }
            if (a.getAcademicYearId() != null) {
                academicYearRepository.findById(a.getAcademicYearId())
                        .ifPresent(ay -> block.setAcademicYearLabel(ay.getLabel()));
            }

            List<Student> students = studentRepository
                    .findByClassIdAndSectionIdAndDeletedAtIsNull(a.getClassId(), a.getSectionId());
            block.setStudents(students.stream().map(this::toDto).toList());
            res.getClasses().add(block);
        }

        res.setClassTeacher(true);
        return res;
    }

    // ── Student profile summary (attendance + exams for a year) ──────

    /**
     * Aggregates per-student attendance (overall + per-subject) and exam
     * marks for a given academic year. One HTTP call, one response — used
     * by the teacher's "My Students → click student" detail page.
     */
    public StudentProfileSummary getStudentProfileSummary(String studentId, String academicYearId) {
        StudentProfileSummary out = new StudentProfileSummary();

        Student student = studentRepository.findByStudentIdAndDeletedAtIsNull(studentId)
                .orElseThrow(() -> new ResourceNotFoundException("Student not found: " + studentId));

        // Resolve the academic year (fallback to current if not supplied or invalid).
        String yearId = (academicYearId == null || academicYearId.isBlank())
                ? student.getAcademicYearId() : academicYearId;
        AcademicYear ay = null;
        if (yearId != null) ay = academicYearRepository.findById(yearId).orElse(null);
        if (ay == null) {
            ay = academicYearRepository.findByIsCurrent(true).orElse(null);
            if (ay != null) yearId = ay.getAcademicYearId();
        }

        // ── Student snapshot ────────────────────────────────────────
        StudentProfileSummary.StudentInfo info = out.getStudent();
        info.setStudentId(student.getStudentId());
        info.setName(buildFullName(student));
        info.setAdmissionNumber(student.getAdmissionNumber());
        info.setRollNumber(student.getRollNumber());
        info.setGender(student.getGender() == null ? null : student.getGender().name());
        info.setDateOfBirth(student.getDateOfBirth() == null ? null : student.getDateOfBirth().toString());
        info.setClassId(student.getClassId());
        info.setSectionId(student.getSectionId());
        info.setAcademicYearId(yearId);
        info.setAcademicYearLabel(ay == null ? null : ay.getLabel());
        info.setParentName(student.getParentName());
        info.setParentPhone(student.getParentPhone());

        if (student.getClassId() != null) {
            SchoolClass cls = schoolClassRepository.findById(student.getClassId()).orElse(null);
            if (cls != null) {
                info.setClassName(cls.getName());
                if (student.getSectionId() != null && cls.getSections() != null) {
                    cls.getSections().stream()
                            .filter(s -> student.getSectionId().equals(s.getSectionId()))
                            .findFirst()
                            .ifPresent(s -> info.setSectionName(s.getName()));
                }
            }
        }

        // ── Attendance (scan StudentsAttendance batch docs for the year's window) ──
        java.time.LocalDate from = ay != null ? ay.getStartDate() : null;
        java.time.LocalDate to = ay != null ? ay.getEndDate() : null;
        if (from != null && to != null && student.getClassId() != null && student.getSectionId() != null) {
            List<StudentsAttendance> batches = studentsAttendanceRepository
                    .findByClassIdAndSectionIdAndDateGreaterThanEqualAndDateLessThanEqual(student.getClassId(), student.getSectionId(), from, to);
            aggregateAttendance(batches, studentId, out.getAttendance());
        }

        // ── Exam marks for the year ────────────────────────────────
        // Filter to the student's OWN section when the exam doc carries
        // a sectionId — otherwise a class with sections A/B/C will
        // surface 3× the exam rows on the student detail page (one for
        // each section's copy of the same exam). Exams that were
        // scheduled at the class level (no sectionId) still apply to
        // every student in the class — they pass through unfiltered.
        if (yearId != null && student.getClassId() != null) {
            List<Exam> exams = examRepository.findByClassIdAndAcademicYearId(student.getClassId(), yearId);
            String studentSectionId = student.getSectionId();
            if (studentSectionId != null && !studentSectionId.isBlank()) {
                exams = exams.stream()
                        .filter(e -> e.getSectionId() == null
                                || e.getSectionId().isBlank()
                                || studentSectionId.equals(e.getSectionId()))
                        .collect(java.util.stream.Collectors.toList());
            }
            // Elective gate — drop exams whose subject is marked
            // elective AND has an enrolledStudentIds list that
            // doesn't include this student. The student detail page
            // (and student/parent My Marks views built on top of
            // this same response) won't surface a Sanskrit row for
            // a student who only takes Hindi. Non-electives pass
            // through unchanged.
            if (!exams.isEmpty()) {
                java.util.Set<String> subjectIds = exams.stream()
                        .map(Exam::getSubjectId)
                        .filter(java.util.Objects::nonNull)
                        .collect(java.util.stream.Collectors.toSet());
                if (!subjectIds.isEmpty()) {
                    java.util.Map<String, com.saas.school.modules.classes.model.Subject> subjectsById =
                            new java.util.HashMap<>();
                    subjectRepository.findAllById(subjectIds)
                            .forEach(s -> subjectsById.put(s.getSubjectId(), s));
                    exams = exams.stream().filter(e -> {
                        com.saas.school.modules.classes.model.Subject subj =
                                e.getSubjectId() == null ? null : subjectsById.get(e.getSubjectId());
                        if (subj == null) return true;
                        if (!subj.isElective()) return true;
                        if (subj.getEnrolledStudentIds() == null
                                || subj.getEnrolledStudentIds().isEmpty()) return true;
                        return subj.getEnrolledStudentIds().contains(studentId);
                    }).collect(java.util.stream.Collectors.toList());
                }
            }
            if (!exams.isEmpty()) {
                out.setExams(buildExamRows(exams, studentId));
            }
        }

        return out;
    }

    private String buildFullName(Student s) {
        String first = s.getFirstName() == null ? "" : s.getFirstName();
        String last = s.getLastName() == null ? "" : s.getLastName();
        String full = (first + " " + last).trim();
        return full.isEmpty() ? (s.getAdmissionNumber() == null ? "Student" : s.getAdmissionNumber()) : full;
    }

    /** Walk every batch doc, pluck this student's entry, tally overall + per-subject. */
    private void aggregateAttendance(List<StudentsAttendance> batches, String studentId,
                                      StudentProfileSummary.AttendanceSummary out) {
        StudentProfileSummary.AttendanceCounts overall = out.getOverall();
        java.util.Map<String, StudentProfileSummary.SubjectAttendance> bySubject = new java.util.HashMap<>();
        java.util.Set<String> subjectIds = new java.util.HashSet<>();
        // For schools that mark per-period instead of whole-day, derive overall
        // from a per-date roll-up: a day is PRESENT if any period was PRESENT,
        // else LATE if any was LATE, else HALF_DAY if any, else ABSENT.
        java.util.Map<String, String> periodDayStatus = new java.util.HashMap<>();

        for (StudentsAttendance doc : batches) {
            if (doc.getEntries() == null) continue;
            StudentsAttendance.StudentEntry myEntry = doc.getEntries().stream()
                    .filter(e -> studentId.equals(e.getStudentId()))
                    .findFirst().orElse(null);
            if (myEntry == null) continue;
            String status = myEntry.getStatus() == null ? "" : myEntry.getStatus().toUpperCase();

            boolean dayWise = doc.getPeriodNumber() == 0;

            if (dayWise) {
                overall.setTotal(overall.getTotal() + 1);
                bumpStatus(overall, status);
            } else {
                String subjectId = doc.getSubjectId();
                if (subjectId == null) continue;
                subjectIds.add(subjectId);
                StudentProfileSummary.SubjectAttendance sa = bySubject.computeIfAbsent(subjectId, id -> {
                    StudentProfileSummary.SubjectAttendance s = new StudentProfileSummary.SubjectAttendance();
                    s.setSubjectId(id);
                    return s;
                });
                sa.setTotal(sa.getTotal() + 1);
                switch (status) {
                    case "PRESENT":   sa.setPresent(sa.getPresent() + 1); break;
                    case "ABSENT":    sa.setAbsent(sa.getAbsent() + 1);   break;
                    case "LATE":      sa.setLate(sa.getLate() + 1);       break;
                    case "HALF_DAY":  sa.setLate(sa.getLate() + 1);       break; // fold half into late for subject
                    default: /* ignore */ break;
                }

                if (doc.getDate() != null) {
                    String dateKey = doc.getDate().toString();
                    periodDayStatus.merge(dateKey, status, this::mergeDayStatus);
                }
            }
        }

        // No whole-day records → derive overall by summing the per-subject
        // totals. This is honest: a student who was Absent in 1 of 5 periods
        // shouldn't show 100%. Earlier we did a day-best merge (PRESENT wins),
        // which hid every absence on a partially-attended day.
        if (overall.getTotal() == 0 && !bySubject.isEmpty()) {
            for (StudentProfileSummary.SubjectAttendance sa : bySubject.values()) {
                overall.setTotal(overall.getTotal() + sa.getTotal());
                overall.setPresent(overall.getPresent() + sa.getPresent());
                overall.setAbsent(overall.getAbsent() + sa.getAbsent());
                overall.setLate(overall.getLate() + sa.getLate());
            }
        }

        // Resolve subject names in bulk.
        if (!subjectIds.isEmpty()) {
            java.util.Map<String, String> nameById = new java.util.HashMap<>();
            for (Subject s : subjectRepository.findBySubjectIdIn(new java.util.ArrayList<>(subjectIds))) {
                nameById.put(s.getSubjectId(), s.getName());
            }
            for (StudentProfileSummary.SubjectAttendance sa : bySubject.values()) {
                sa.setSubjectName(nameById.getOrDefault(sa.getSubjectId(), sa.getSubjectId()));
                sa.setPercentage(sa.getTotal() == 0 ? 0
                        : Math.round(((double) sa.getPresent() / sa.getTotal()) * 10000.0) / 100.0);
            }
        }

        overall.setPercentage(overall.getTotal() == 0 ? 0
                : Math.round(((double) overall.getPresent() / overall.getTotal()) * 10000.0) / 100.0);

        List<StudentProfileSummary.SubjectAttendance> list = new java.util.ArrayList<>(bySubject.values());
        list.sort(java.util.Comparator.comparing(a ->
                a.getSubjectName() == null ? "" : a.getSubjectName().toLowerCase()));
        out.setBySubject(list);
    }

    /** Pick the "best" status for a day across multiple period entries.
     *  Priority: PRESENT > LATE > HALF_DAY > ABSENT. Anything unknown loses. */
    private String mergeDayStatus(String a, String b) {
        int pa = statusRank(a);
        int pb = statusRank(b);
        return pa >= pb ? a : b;
    }

    private int statusRank(String s) {
        if (s == null) return -1;
        switch (s) {
            case "PRESENT":  return 4;
            case "LATE":     return 3;
            case "HALF_DAY": return 2;
            case "ABSENT":   return 1;
            default:         return 0;
        }
    }

    private void bumpStatus(StudentProfileSummary.AttendanceCounts c, String status) {
        switch (status) {
            case "PRESENT":   c.setPresent(c.getPresent() + 1); break;
            case "ABSENT":    c.setAbsent(c.getAbsent() + 1);   break;
            case "LATE":      c.setLate(c.getLate() + 1);       break;
            case "HALF_DAY":  c.setHalfDay(c.getHalfDay() + 1); break;
            default: /* ignore */ break;
        }
    }

    /** Build one exam row per exam the student has a mark for. */
    private List<StudentProfileSummary.ExamMarkRow> buildExamRows(List<Exam> exams, String studentId) {
        // Prefer the batch collection; fall back to legacy per-mark docs.
        java.util.List<String> examIds = exams.stream().map(Exam::getExamId).toList();
        java.util.Map<String, Double> marksByExamId = new java.util.HashMap<>();
        java.util.Map<String, String> gradeByExamId = new java.util.HashMap<>();
        java.util.Map<String, Boolean> passedByExamId = new java.util.HashMap<>();

        for (StudentAssessments sa : studentAssessmentsRepository.findByExamIdIn(examIds)) {
            if (sa.getEntries() == null) continue;
            for (StudentAssessments.MarkEntry e : sa.getEntries()) {
                if (!studentId.equals(e.getStudentId())) continue;
                if (e.getMarksObtained() != null) marksByExamId.put(sa.getExamId(), e.getMarksObtained());
                if (e.getGrade() != null) gradeByExamId.put(sa.getExamId(), e.getGrade());
                passedByExamId.put(sa.getExamId(), e.isPassed());
                break;
            }
        }
        // Legacy fallback for exams where the batch doc is missing this student.
        for (ExamMark m : examMarkRepository.findByStudentIdAndExamIdIn(studentId, examIds)) {
            if (m.getMarksObtained() != null) marksByExamId.putIfAbsent(m.getExamId(), m.getMarksObtained());
            if (m.getGrade() != null) gradeByExamId.putIfAbsent(m.getExamId(), m.getGrade());
            passedByExamId.putIfAbsent(m.getExamId(), m.isPassed());
        }

        // Collect subject names in bulk.
        java.util.Set<String> subjectIdSet = new java.util.HashSet<>();
        for (Exam e : exams) if (e.getSubjectId() != null) subjectIdSet.add(e.getSubjectId());
        java.util.Map<String, String> subjectNameById = new java.util.HashMap<>();
        if (!subjectIdSet.isEmpty()) {
            for (Subject s : subjectRepository.findBySubjectIdIn(new java.util.ArrayList<>(subjectIdSet))) {
                subjectNameById.put(s.getSubjectId(), s.getName());
            }
        }

        // Dedupe by (examType, name, subjectId, examDate). Same exam can have
        // multiple Exam docs when the admin clicked "Create Exams"
        // more than once (a recent UX bug where the page didn't
        // navigate after create made it look like nothing happened, so
        // admins clicked again). Without this filter the student-detail
        // tab on the teacher app shows "Pre Board — English" twice for
        // the same date, which is the symptom the user reported.
        // The name is part of the key: exams set up from a scheme share
        // one examType for the whole series ("FA" for FA1..FA4, often with
        // no date yet), and per-component exams ("(Theory)", "(Practical)")
        // share type, subject and date — only the name tells them apart.
        // Keep the doc that actually has marks for this student; if
        // none has marks, keep the first by id (stable ordering).
        java.util.Map<String, Exam> dedupedByKey = new java.util.LinkedHashMap<>();
        for (Exam exam : exams) {
            String key = (exam.getExamType() == null ? "" : exam.getExamType())
                    + "|" + (exam.getName() == null ? "" : exam.getName().trim())
                    + "|" + (exam.getSubjectId() == null ? "" : exam.getSubjectId())
                    + "|" + (exam.getExamDate() == null ? "" : exam.getExamDate().toString());
            Exam kept = dedupedByKey.get(key);
            if (kept == null) {
                dedupedByKey.put(key, exam);
            } else {
                // Prefer the doc that has marks for this student over
                // an empty placeholder — the teacher's app should reflect
                // whichever doc actually carries the score.
                boolean keptHasMarks = marksByExamId.containsKey(kept.getExamId());
                boolean newHasMarks  = marksByExamId.containsKey(exam.getExamId());
                if (!keptHasMarks && newHasMarks) {
                    dedupedByKey.put(key, exam);
                }
            }
        }

        List<StudentProfileSummary.ExamMarkRow> rows = new java.util.ArrayList<>();
        for (Exam exam : dedupedByKey.values()) {
            StudentProfileSummary.ExamMarkRow r = new StudentProfileSummary.ExamMarkRow();
            r.setExamId(exam.getExamId());
            r.setExamName(exam.getName());
            r.setExamType(exam.getExamType());
            r.setExamDate(exam.getExamDate() == null ? null : exam.getExamDate().toString());
            r.setSubjectId(exam.getSubjectId());
            r.setSubjectName(subjectNameById.getOrDefault(
                    exam.getSubjectId(),
                    exam.getSubjectName() != null ? exam.getSubjectName() : exam.getSubjectId()));
            r.setMaxMarks(exam.getMaxMarks());
            r.setPassingMarks(exam.getPassingMarks());
            r.setMarksObtained(marksByExamId.get(exam.getExamId()));
            r.setGrade(gradeByExamId.get(exam.getExamId()));
            r.setIsPassed(passedByExamId.get(exam.getExamId()));
            rows.add(r);
        }
        // Newest first.
        rows.sort(java.util.Comparator.comparing(
                (StudentProfileSummary.ExamMarkRow r) -> r.getExamDate() == null ? "" : r.getExamDate())
                .reversed());
        return rows;
    }

    // ── Credentials export (admin-only) ──────────────────────────────────

    /**
     * Build an XLSX workbook listing student login credentials.
     *
     * <p>Scope:
     * <ul>
     *   <li>{@code classId} + {@code sectionId} → one sheet for that section</li>
     *   <li>{@code classId} alone → one sheet per section of the class</li>
     *   <li>no {@code classId} → every class × every section in the tenant,
     *       one sheet per (class, section). The "All Classes" case the
     *       admin picks when they want the whole-school roster in one
     *       download.</li>
     * </ul>
     *
     * <p>Columns per row: {@code Roll No | Student Name | Gender |
     * Username | Default Password}. Default password is the DOB-based
     * password the account was provisioned with ({@code DDMMYYYY} — see
     * {@link StudentFieldNormalizer#dobAsPassword}). If the student has
     * since changed it we can't recover the live password (it's BCrypt
     * hashed), so the sheet carries a note telling the admin to reset
     * via the student edit form when that's the case.
     */
    public byte[] exportCredentialsXlsx(String classId, String sectionId, String academicYearId) {
        // Pick the set of classes to walk: one when a classId was given,
        // every class in the tenant otherwise. We iterate classes rather
        // than loading all students at once so each sheet is cleanly
        // scoped to one (class, section) with the right title.
        List<SchoolClass> classesToExport;
        if (classId != null && !classId.isBlank()) {
            classesToExport = java.util.Collections.singletonList(
                    schoolClassRepository.findById(classId)
                            .orElseThrow(() -> new ResourceNotFoundException("Class not found: " + classId)));
        } else {
            classesToExport = schoolClassRepository.findAll();
            // Deterministic order so the workbook always looks the same
            // on repeated downloads — makes the admin's "find Priya in
            // 1st-A" workflow stable.
            classesToExport.sort(java.util.Comparator
                    .comparing((SchoolClass c) -> c.getName() == null ? "" : c.getName(),
                            java.util.Comparator.naturalOrder()));
        }

        try (org.apache.poi.xssf.usermodel.XSSFWorkbook wb = new org.apache.poi.xssf.usermodel.XSSFWorkbook()) {
            // Shared cell styles.
            org.apache.poi.ss.usermodel.Font headerFont = wb.createFont();
            headerFont.setBold(true);
            headerFont.setColor(org.apache.poi.ss.usermodel.IndexedColors.WHITE.getIndex());
            org.apache.poi.ss.usermodel.CellStyle headerStyle = wb.createCellStyle();
            headerStyle.setFont(headerFont);
            headerStyle.setFillForegroundColor(org.apache.poi.ss.usermodel.IndexedColors.DARK_BLUE.getIndex());
            headerStyle.setFillPattern(org.apache.poi.ss.usermodel.FillPatternType.SOLID_FOREGROUND);
            headerStyle.setAlignment(org.apache.poi.ss.usermodel.HorizontalAlignment.CENTER);

            for (SchoolClass cls : classesToExport) {
                buildClassSheets(wb, cls, sectionId, academicYearId, headerStyle);
            }

            // Workbook must have at least one sheet.
            if (wb.getNumberOfSheets() == 0) {
                org.apache.poi.ss.usermodel.Sheet empty = wb.createSheet("No students");
                empty.createRow(0).createCell(0).setCellValue("No students found for the selected scope.");
            }

            java.io.ByteArrayOutputStream baos = new java.io.ByteArrayOutputStream();
            wb.write(baos);
            return baos.toByteArray();
        } catch (java.io.IOException e) {
            log.error("Failed to build credentials XLSX for classId={}, sectionId={}: {}",
                    classId, sectionId, e.getMessage(), e);
            throw new BusinessException("Failed to generate credentials export: " + e.getMessage());
        }
    }

    /** Append one sheet per section of {@code cls} to the workbook.
     *  Pulled out so the main method can loop classes without nesting
     *  three levels of mapping + sheet building inline. */
    private void buildClassSheets(org.apache.poi.xssf.usermodel.XSSFWorkbook wb,
                                   SchoolClass cls, String sectionIdFilter, String academicYearId,
                                   org.apache.poi.ss.usermodel.CellStyle headerStyle) {
        String classId = cls.getClassId();
        if (classId == null) return;

        // Scope students to this class (+ optional section + year).
        List<Student> students;
        if (sectionIdFilter != null && !sectionIdFilter.isBlank()) {
            students = studentRepository.findByClassIdAndSectionIdAndDeletedAtIsNull(classId, sectionIdFilter);
        } else {
            students = studentRepository.findAllByClassIdAndDeletedAtIsNull(classId);
        }
        if (academicYearId != null && !academicYearId.isBlank()) {
            final String ay = academicYearId;
            students = students.stream()
                    .filter(s -> ay.equals(s.getAcademicYearId()))
                    .collect(java.util.stream.Collectors.toList());
        }
        if (students.isEmpty()) return;

        // One sheet per section. Section order follows the class's own
        // declared sections, stragglers last.
        java.util.Map<String, String> sectionNameById = new java.util.LinkedHashMap<>();
        if (cls.getSections() != null) {
            for (SchoolClass.Section sec : cls.getSections()) {
                if (sec.getSectionId() != null) {
                    sectionNameById.put(sec.getSectionId(), sec.getName() == null ? "—" : sec.getName());
                }
            }
        }
        java.util.Map<String, List<Student>> bySection = new java.util.LinkedHashMap<>();
        for (Student s : students) {
            String sid = s.getSectionId() == null ? "" : s.getSectionId();
            bySection.computeIfAbsent(sid, k -> new ArrayList<>()).add(s);
        }
        java.util.List<String> sectionOrder = new ArrayList<>(sectionNameById.keySet());
        for (String sid : bySection.keySet()) if (!sectionOrder.contains(sid)) sectionOrder.add(sid);

        // Batch-fetch Users for this class's students.
        java.util.List<String> userIds = students.stream()
                .map(Student::getUserId).filter(Objects::nonNull).collect(java.util.stream.Collectors.toList());
        java.util.Map<String, User> usersById = new java.util.HashMap<>();
        if (!userIds.isEmpty()) {
            userRepository.findAllById(userIds).forEach(u -> usersById.put(u.getUserId(), u));
        }

        for (String sid : sectionOrder) {
            List<Student> rows = bySection.get(sid);
            if (rows == null || rows.isEmpty()) continue;

            String sectionName = sectionNameById.getOrDefault(sid, "Unassigned");
            String sheetName = sanitizeSheetName(
                    (cls.getName() == null ? "Class" : cls.getName()) + " - " + sectionName);
            // Collisions can happen when two classes share a sanitized
            // name (very long names truncated to the same 31 chars);
            // suffix a counter so POI doesn't throw.
            sheetName = uniqueSheetName(wb, sheetName);
            org.apache.poi.ss.usermodel.Sheet sheet = wb.createSheet(sheetName);

            // Row 0 — column headers (no leading note row).
            String[] headers = { "Roll No", "Student Name", "Gender", "Username", "Default Password" };
            org.apache.poi.ss.usermodel.Row header = sheet.createRow(0);
            for (int i = 0; i < headers.length; i++) {
                org.apache.poi.ss.usermodel.Cell c = header.createCell(i);
                c.setCellValue(headers[i]);
                c.setCellStyle(headerStyle);
            }

            rows.sort(java.util.Comparator
                    .comparing((Student s) -> s.getRollNumber() == null ? "" : s.getRollNumber(),
                            java.util.Comparator.naturalOrder())
                    .thenComparing(s -> (s.getFirstName() == null ? "" : s.getFirstName())));

            int rIdx = 1;
            for (Student s : rows) {
                User u = s.getUserId() == null ? null : usersById.get(s.getUserId());
                String username = u != null && u.getUsername() != null ? u.getUsername() : "";
                String name = ((s.getFirstName() == null ? "" : s.getFirstName()) + " "
                        + (s.getLastName() == null ? "" : s.getLastName())).trim();
                String gender = s.getGender() == null ? "" : s.getGender().name();
                String defaultPwd = StudentFieldNormalizer.dobAsPassword(s.getDateOfBirth());
                if (defaultPwd == null) defaultPwd = "00000000";

                org.apache.poi.ss.usermodel.Row row = sheet.createRow(rIdx++);
                row.createCell(0).setCellValue(s.getRollNumber() == null ? "" : s.getRollNumber());
                row.createCell(1).setCellValue(name);
                row.createCell(2).setCellValue(gender);
                row.createCell(3).setCellValue(username);
                row.createCell(4).setCellValue(defaultPwd);
            }

            for (int i = 0; i < headers.length; i++) sheet.autoSizeColumn(i);
        }
    }

    /** XLSX disallows duplicate sheet names — suffix "-2", "-3", … as needed. */
    private static String uniqueSheetName(org.apache.poi.xssf.usermodel.XSSFWorkbook wb, String base) {
        if (wb.getSheet(base) == null) return base;
        for (int i = 2; i < 1000; i++) {
            String cand = base.length() > 29 ? base.substring(0, 29) + "-" + i : base + "-" + i;
            if (wb.getSheet(cand) == null) return cand;
        }
        return base + "-x";
    }

    /** XLSX sheet-name rules: max 31 chars; strips the illegal characters. */
    private static String sanitizeSheetName(String name) {
        if (name == null) return "Sheet";
        String cleaned = name.replaceAll("[\\\\/?*\\[\\]:]", "-");
        if (cleaned.length() > 31) cleaned = cleaned.substring(0, 31);
        return cleaned.isBlank() ? "Sheet" : cleaned;
    }
}
