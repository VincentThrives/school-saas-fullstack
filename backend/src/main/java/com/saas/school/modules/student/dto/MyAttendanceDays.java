package com.saas.school.modules.student.dto;

import java.util.ArrayList;
import java.util.List;

/** Every attendance mark for the logged-in student in one academic year,
 *  oldest first. Powers the calendar and "days missed" on the student's
 *  My Attendance page. Read from the same records as the profile summary,
 *  so the counts agree with it.
 *
 *  <p>{@code periodNumber} 0 is a whole-day mark; above 0 is one period
 *  (schools that take attendance subject-wise).</p> */
public class MyAttendanceDays {

    private String academicYearId;
    private String academicYearLabel;
    private String from;              // year start, ISO yyyy-MM-dd
    private String to;                // year end, ISO yyyy-MM-dd
    private List<Mark> marks = new ArrayList<>();

    public String getAcademicYearId() { return academicYearId; }
    public void setAcademicYearId(String academicYearId) { this.academicYearId = academicYearId; }

    public String getAcademicYearLabel() { return academicYearLabel; }
    public void setAcademicYearLabel(String academicYearLabel) { this.academicYearLabel = academicYearLabel; }

    public String getFrom() { return from; }
    public void setFrom(String from) { this.from = from; }

    public String getTo() { return to; }
    public void setTo(String to) { this.to = to; }

    public List<Mark> getMarks() { return marks; }
    public void setMarks(List<Mark> marks) { this.marks = marks; }

    public static class Mark {
        private String date;          // ISO yyyy-MM-dd
        private int periodNumber;     // 0 = whole day
        private String subjectId;     // null for whole-day marks
        private String subjectName;
        private String status;        // PRESENT / ABSENT / LATE / HALF_DAY
        private String remarks;

        public String getDate() { return date; }
        public void setDate(String date) { this.date = date; }

        public int getPeriodNumber() { return periodNumber; }
        public void setPeriodNumber(int periodNumber) { this.periodNumber = periodNumber; }

        public String getSubjectId() { return subjectId; }
        public void setSubjectId(String subjectId) { this.subjectId = subjectId; }

        public String getSubjectName() { return subjectName; }
        public void setSubjectName(String subjectName) { this.subjectName = subjectName; }

        public String getStatus() { return status; }
        public void setStatus(String status) { this.status = status; }

        public String getRemarks() { return remarks; }
        public void setRemarks(String remarks) { this.remarks = remarks; }
    }
}
