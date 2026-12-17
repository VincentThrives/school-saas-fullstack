package com.saas.school.modules.fee.dto;

import java.time.LocalDate;

/**
 * One student's fee position. Students whose ledger has not been created yet
 * are included with the amounts the ledger would start from.
 */
public record FeeRosterRow(
        String studentId,
        String studentName,
        String admissionNumber,
        String rollNumber,
        String classId,
        String sectionId,
        String sectionName,
        boolean hostelEnrolled,
        /** False for a student who was promoted or removed but still has a ledger for this year. */
        boolean onRoll,
        double due,
        double paid,
        double balance,
        Status status,
        LocalDate dueDate,
        LocalDate lastPaidOn) {

    /** Like the ledger status, but evaluated today, plus NO_FEE for classes without a fee. */
    public enum Status { NO_FEE, UNPAID, PARTIAL, PAID, OVERDUE }
}
