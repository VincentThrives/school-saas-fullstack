package com.saas.school.modules.fee.dto;

import java.util.List;
import java.util.Map;

/**
 * Whole-school fee position for one academic year. Every figure is kept per
 * class so the page can narrow to a class or month without another request.
 */
public record FeeOverview(
        String academicYearId,
        String academicYearLabel,
        String previousYearLabel,
        List<Month> months,
        List<ClassRow> classes) {

    /** {@code key} is yyyy-MM; {@code label} is the short month name. */
    public record Month(String key, String label) {}

    public record ClassRow(
            String classId,
            String className,
            int students,
            /** Students with something to pay — the base for every percentage. */
            int billedStudents,
            int paidStudents,
            int partialStudents,
            int pendingStudents,
            int overdueStudents,
            double due,
            double collected,
            double pending,
            Map<String, Double> collectedByMonth,
            /** Same class last year, collected up to this date. Null when there is no last year. */
            Double lastYearCollectedToDate) {}
}
