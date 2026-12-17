package com.saas.school.modules.fee.controller;

import com.saas.school.common.response.ApiResponse;
import com.saas.school.modules.fee.dto.AdjustFeeRequest;
import com.saas.school.modules.fee.dto.AppendPaymentRequest;
import com.saas.school.modules.fee.dto.FeeOverview;
import com.saas.school.modules.fee.dto.FeeRosterRow;
import com.saas.school.modules.fee.dto.UpdatePaymentRequest;
import com.saas.school.modules.fee.dto.VoidPaymentRequest;
import com.saas.school.modules.fee.dto.YearlyCollection;
import jakarta.validation.Valid;
import com.saas.school.modules.fee.model.StudentFeeLedger;
import com.saas.school.modules.fee.service.FeeOverviewService;
import com.saas.school.modules.fee.service.FeePaymentMigrationService;
import com.saas.school.modules.fee.service.StudentFeeLedgerService;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@Tag(name = "Fee Ledgers")
@RestController
@RequestMapping("/api/v1/fee-ledgers")
public class StudentFeeLedgerController {

    @Autowired
    private StudentFeeLedgerService service;

    @Autowired
    private FeePaymentMigrationService migrationService;

    @Autowired
    private FeeOverviewService overviewService;

    /** Collection summary for the Fees Payment page, one row per class. */
    @GetMapping("/overview")
    @PreAuthorize("hasAnyRole('SCHOOL_ADMIN','PRINCIPAL')")
    public ResponseEntity<ApiResponse<FeeOverview>> overview(@RequestParam String academicYearId) {
        return ResponseEntity.ok(ApiResponse.success(overviewService.overview(academicYearId)));
    }

    /** Collected vs pending for the last six academic years, optionally for one class. */
    @GetMapping("/yearly")
    @PreAuthorize("hasAnyRole('SCHOOL_ADMIN','PRINCIPAL')")
    public ResponseEntity<ApiResponse<List<YearlyCollection>>> yearly(
            @RequestParam String academicYearId,
            @RequestParam(required = false) String classId) {
        return ResponseEntity.ok(ApiResponse.success(overviewService.yearly(academicYearId, classId)));
    }

    /** Every student of a class with their fee position, including those with no ledger yet. */
    @GetMapping("/roster")
    @PreAuthorize("hasAnyRole('SCHOOL_ADMIN','PRINCIPAL')")
    public ResponseEntity<ApiResponse<List<FeeRosterRow>>> roster(
            @RequestParam String academicYearId, @RequestParam String classId) {
        return ResponseEntity.ok(ApiResponse.success(overviewService.roster(academicYearId, classId)));
    }

    /** Roster listing — one row per student with their running totals. */
    @GetMapping
    @PreAuthorize("hasAnyRole('SCHOOL_ADMIN','PRINCIPAL')")
    public ResponseEntity<ApiResponse<List<StudentFeeLedger>>> list(
            @RequestParam(required = false) String academicYearId,
            @RequestParam(required = false) String classId,
            @RequestParam(required = false) String sectionId,
            @RequestParam(required = false) StudentFeeLedger.Status status) {
        return ResponseEntity.ok(ApiResponse.success(service.list(academicYearId, classId, sectionId, status)));
    }

    /** Get (or create) the ledger for a student + year — used to open the detail pane. */
    @GetMapping("/for-student")
    @PreAuthorize("hasAnyRole('SCHOOL_ADMIN','PRINCIPAL','PARENT')")
    public ResponseEntity<ApiResponse<StudentFeeLedger>> forStudent(
            @RequestParam String studentId,
            @RequestParam String academicYearId) {
        return ResponseEntity.ok(ApiResponse.success(service.getOrCreate(studentId, academicYearId)));
    }

    @GetMapping("/{ledgerId}")
    @PreAuthorize("hasAnyRole('SCHOOL_ADMIN','PRINCIPAL','PARENT')")
    public ResponseEntity<ApiResponse<StudentFeeLedger>> getOne(@PathVariable String ledgerId) {
        return ResponseEntity.ok(ApiResponse.success(service.getById(ledgerId)));
    }

    /** Append a new payment to the ledger's embedded array. */
    @PostMapping("/{ledgerId}/payments")
    @PreAuthorize("hasRole('SCHOOL_ADMIN')")
    public ResponseEntity<ApiResponse<StudentFeeLedger>> appendPayment(
            @PathVariable String ledgerId,
            @RequestBody AppendPaymentRequest req,
            @AuthenticationPrincipal String userId) {
        return ResponseEntity.ok(ApiResponse.success(
                service.appendPayment(ledgerId, req, userId),
                "Payment recorded"));
    }

    /** Edit a payment (correction). Supersedes the original — never overwrites. */
    @PutMapping("/{ledgerId}/payments/{paymentId}")
    @PreAuthorize("hasRole('SCHOOL_ADMIN')")
    public ResponseEntity<ApiResponse<StudentFeeLedger>> updatePayment(
            @PathVariable String ledgerId,
            @PathVariable String paymentId,
            @RequestBody UpdatePaymentRequest req,
            @AuthenticationPrincipal String userId) {
        return ResponseEntity.ok(ApiResponse.success(
                service.updatePayment(ledgerId, paymentId, req, userId),
                "Payment corrected"));
    }

    /** Void a payment — keeps it visible but marks it voided and recomputes totals. */
    @PostMapping("/{ledgerId}/payments/{paymentId}/void")
    @PreAuthorize("hasRole('SCHOOL_ADMIN')")
    public ResponseEntity<ApiResponse<StudentFeeLedger>> voidPayment(
            @PathVariable String ledgerId,
            @PathVariable String paymentId,
            @RequestBody(required = false) VoidPaymentRequest req,
            @AuthenticationPrincipal String userId) {
        return ResponseEntity.ok(ApiResponse.success(
                service.voidPayment(ledgerId, paymentId, req, userId),
                "Payment voided"));
    }

    @DeleteMapping("/{ledgerId}")
    @PreAuthorize("hasRole('SCHOOL_ADMIN')")
    public ResponseEntity<ApiResponse<Void>> deleteLedger(@PathVariable String ledgerId) {
        service.deleteLedger(ledgerId);
        return ResponseEntity.ok(ApiResponse.success(null, "Ledger deleted"));
    }

    /**
     * Adjust a single student's fee — set surcharge (extra) + concession
     * (discount) with dropdown-sourced reasons. Recomputes totalDue and
     * logs an ADJUST correction on the ledger so the audit trail records
     * who changed what and why.
     */
    @PutMapping("/{ledgerId}/adjust")
    @PreAuthorize("hasRole('SCHOOL_ADMIN')")
    public ResponseEntity<ApiResponse<StudentFeeLedger>> adjust(
            @PathVariable String ledgerId,
            @Valid @RequestBody AdjustFeeRequest req,
            @AuthenticationPrincipal String userId) {
        return ResponseEntity.ok(ApiResponse.success(
                service.adjust(ledgerId, req, userId),
                "Fee adjusted"));
    }

    /** One-shot (idempotent) migration from the legacy fee_payments collection. */
    @PostMapping("/migrate-legacy")
    @PreAuthorize("hasRole('SCHOOL_ADMIN')")
    public ResponseEntity<ApiResponse<FeePaymentMigrationService.MigrationResult>> migrateLegacy() {
        FeePaymentMigrationService.MigrationResult result = migrationService.runForCurrentTenant();
        return ResponseEntity.ok(ApiResponse.success(result,
                "Migrated " + result.migratedLedgers + " ledger(s) from "
                + result.legacyCount + " legacy row(s)"));
    }

    /**
     * Send an in-app fee-due reminder to a student's parents (and the
     * student themselves if they have a login). Triggered by the bell
     * button on the Fee Payments roster — one click per student.
     * No SMS — see service Javadoc for rationale.
     */
    @PostMapping("/notify-due")
    @PreAuthorize("hasAnyRole('SCHOOL_ADMIN','PRINCIPAL')")
    public ResponseEntity<ApiResponse<Integer>> notifyFeeDue(
            @RequestBody NotifyFeeDueRequest req,
            @AuthenticationPrincipal String userId) {
        int recipients = service.notifyFeeDue(req.getStudentId(),
                req.getAcademicYearId(), req.getOutstandingAmount(), userId);
        return ResponseEntity.ok(ApiResponse.success(recipients,
                recipients == 0
                        ? "No login accounts found for this student."
                        : "Reminder sent to " + recipients + " recipient(s)."));
    }

    /**
     * Flip hostel enrollment for a student from the Fee Payments row —
     * the primary flow for existing schools that don't want to open each
     * student profile to change one flag. Refreshes the ledger's hostel
     * line from the class's FeeStructure.hostelAmount and recomputes
     * totalDue / balance / status.
     */
    @PatchMapping("/hostel-enrollment")
    @PreAuthorize("hasAnyRole('SCHOOL_ADMIN','PRINCIPAL')")
    public ResponseEntity<ApiResponse<StudentFeeLedger>> setHostelEnrollment(
            @RequestBody HostelEnrollmentRequest req) {
        return ResponseEntity.ok(ApiResponse.success(
                service.setHostelEnrollment(req.getStudentId(), req.getAcademicYearId(),
                        req.isHostelEnrolled(), req.getHostelPlan()),
                req.isHostelEnrolled() ? "Marked as hostel resident" : "Hostel enrollment removed"));
    }

    /** Minimal request body for /notify-due. */
    public static class NotifyFeeDueRequest {
        private String studentId;
        private String academicYearId;
        private double outstandingAmount;

        public String getStudentId() { return studentId; }
        public void setStudentId(String studentId) { this.studentId = studentId; }
        public String getAcademicYearId() { return academicYearId; }
        public void setAcademicYearId(String academicYearId) { this.academicYearId = academicYearId; }
        public double getOutstandingAmount() { return outstandingAmount; }
        public void setOutstandingAmount(double outstandingAmount) { this.outstandingAmount = outstandingAmount; }
    }

    /** Request body for /hostel-enrollment. */
    public static class HostelEnrollmentRequest {
        private String studentId;
        private String academicYearId;
        private boolean hostelEnrolled;
        private String hostelPlan;

        public String getStudentId() { return studentId; }
        public void setStudentId(String studentId) { this.studentId = studentId; }
        public String getAcademicYearId() { return academicYearId; }
        public void setAcademicYearId(String academicYearId) { this.academicYearId = academicYearId; }
        public boolean isHostelEnrolled() { return hostelEnrolled; }
        public void setHostelEnrolled(boolean hostelEnrolled) { this.hostelEnrolled = hostelEnrolled; }
        public String getHostelPlan() { return hostelPlan; }
        public void setHostelPlan(String hostelPlan) { this.hostelPlan = hostelPlan; }
    }
}
