package com.saas.school.modules.dashboard;

import com.saas.school.modules.academicyear.repository.AcademicYearRepository;
import com.saas.school.modules.attendance.repository.AttendanceRepository;
import com.saas.school.modules.attendance.repository.StudentsAttendanceRepository;
import com.saas.school.modules.classes.model.SchoolClass;
import com.saas.school.modules.classes.repository.SchoolClassRepository;
import com.saas.school.modules.dashboard.controller.DashboardController;
import com.saas.school.modules.dashboard.dto.ClassFeeSummary;
import com.saas.school.modules.fee.model.FeeStructure;
import com.saas.school.modules.fee.model.StudentFeeLedger;
import com.saas.school.modules.fee.repository.FeeStructureRepository;
import com.saas.school.modules.fee.repository.StudentFeeLedgerRepository;
import com.saas.school.modules.student.model.Student;
import com.saas.school.modules.student.repository.StudentRepository;
import com.saas.school.modules.teacher.repository.TeacherRepository;
import com.saas.school.modules.user.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.when;

/** The dashboard's class-wise fees: who has paid, partly paid, or not paid. */
@ExtendWith(MockitoExtension.class)
class FeesByClassTest {

    private static final String YEAR = "y1";

    @Mock private StudentRepository studentRepo;
    @Mock private TeacherRepository teacherRepo;
    @Mock private UserRepository userRepo;
    @Mock private SchoolClassRepository classRepo;
    @Mock private AttendanceRepository attendanceRepo;
    @Mock private StudentsAttendanceRepository batchAttendanceRepo;
    @Mock private AcademicYearRepository academicYearRepo;
    @Mock private StudentFeeLedgerRepository feeLedgerRepo;
    @Mock private FeeStructureRepository feeStructureRepo;
    @InjectMocks private DashboardController controller;

    @Test
    void countsPartlyPaidStudentsWithinPending() {
        when(classRepo.findAll()).thenReturn(List.of(schoolClass("c1", "1st"), schoolClass("c2", "2nd")));
        when(feeStructureRepo.findByAcademicYearId(YEAR)).thenReturn(List.of(structure("c1", 1000)));
        when(studentRepo.findByDeletedAtIsNull()).thenReturn(List.of(
                student("paid", "c1"), student("part", "c1"), student("unpaid", "c1"),
                student("noLedger", "c1"), student("noFee", "c2")));
        when(feeLedgerRepo.findByAcademicYearId(YEAR)).thenReturn(List.of(
                ledger("paid", 1000, 1000), ledger("part", 1000, 400), ledger("unpaid", 1000, 0),
                // No longer on the roll, but still owes part of the fee.
                ledger("left", 1000, 250)));

        List<ClassFeeSummary> rows = controller.getFeesByClass(YEAR).getBody().getData();

        ClassFeeSummary first = rows.get(0);
        assertEquals("1st", first.getClassName());
        assertEquals(5, first.getStudentCount());
        assertEquals(4, first.getPendingStudents());
        assertEquals(2, first.getPartialStudents());
        assertEquals(5000, first.getTotalDue());
        assertEquals(1650, first.getTotalPaid());
        assertEquals(3350, first.getTotalPending());

        ClassFeeSummary second = rows.get(1);
        assertEquals("2nd", second.getClassName());
        assertEquals(0, second.getPendingStudents());
        assertEquals(0, second.getPartialStudents());
        assertEquals(0, second.getTotalDue());
    }

    private static SchoolClass schoolClass(String id, String name) {
        SchoolClass c = new SchoolClass();
        c.setClassId(id);
        c.setName(name);
        return c;
    }

    private static FeeStructure structure(String classId, double amount) {
        FeeStructure fs = new FeeStructure();
        fs.setClassId(classId);
        fs.setAmount(amount);
        return fs;
    }

    private static Student student(String id, String classId) {
        Student s = new Student();
        s.setStudentId(id);
        s.setClassId(classId);
        s.setAcademicYearId(YEAR);
        return s;
    }

    private static StudentFeeLedger ledger(String studentId, double due, double paid) {
        StudentFeeLedger l = new StudentFeeLedger();
        l.setStudentId(studentId);
        l.setClassId("c1");
        l.setTotalDue(due);
        l.setTotalPaid(paid);
        l.setBalance(due - paid);
        return l;
    }
}
