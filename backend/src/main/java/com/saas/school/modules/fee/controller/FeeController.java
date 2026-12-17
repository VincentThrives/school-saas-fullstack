package com.saas.school.modules.fee.controller;

import com.saas.school.common.response.ApiResponse;
import com.saas.school.modules.fee.dto.BulkFeeStructureRequest;
import com.saas.school.modules.fee.dto.FeeTrendPoint;
import com.saas.school.modules.fee.model.*;
import com.saas.school.modules.fee.service.FeeOverviewService;
import com.saas.school.modules.fee.service.FeeService;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@Tag(name = "Fees")
@RestController
@RequestMapping("/api/v1/fees")
public class FeeController {
    @Autowired private FeeService feeService;
    @Autowired private FeeOverviewService overviewService;

    // ── Fee Structures ────────────────────────────────────────────

    @GetMapping("/structures")
    @PreAuthorize("hasAnyRole('SCHOOL_ADMIN','PRINCIPAL','PARENT')")
    public ResponseEntity<ApiResponse<List<FeeStructure>>> listStructures(
            @RequestParam String academicYearId,
            @RequestParam(required = false) String classId) {
        return ResponseEntity.ok(ApiResponse.success(feeService.listStructures(academicYearId, classId)));
    }

    @PostMapping("/structures")
    @PreAuthorize("hasRole('SCHOOL_ADMIN')")
    public ResponseEntity<ApiResponse<FeeStructure>> createStructure(
            @RequestBody FeeStructure req, @AuthenticationPrincipal String userId) {
        return ResponseEntity.ok(ApiResponse.success(feeService.createStructure(req, userId), "Created"));
    }

    /** Set the same fee heads and amounts on one or more classes. */
    @PostMapping("/structures/bulk")
    @PreAuthorize("hasRole('SCHOOL_ADMIN')")
    public ResponseEntity<ApiResponse<List<FeeStructure>>> applyToClasses(
            @RequestBody BulkFeeStructureRequest req, @AuthenticationPrincipal String userId) {
        return ResponseEntity.ok(ApiResponse.success(feeService.applyToClasses(req, userId), "Fees saved"));
    }

    /** A class's yearly fee over the last six academic years. */
    @GetMapping("/structures/trend")
    @PreAuthorize("hasAnyRole('SCHOOL_ADMIN','PRINCIPAL')")
    public ResponseEntity<ApiResponse<List<FeeTrendPoint>>> trend(
            @RequestParam String academicYearId, @RequestParam String classId) {
        return ResponseEntity.ok(ApiResponse.success(overviewService.trend(academicYearId, classId)));
    }

    @PutMapping("/structures/{id}")
    @PreAuthorize("hasRole('SCHOOL_ADMIN')")
    public ResponseEntity<ApiResponse<FeeStructure>> updateStructure(
            @PathVariable String id, @RequestBody FeeStructure req,
            @AuthenticationPrincipal String userId) {
        return ResponseEntity.ok(ApiResponse.success(feeService.updateStructure(id, req, userId), "Updated"));
    }

    @DeleteMapping("/structures/{id}")
    @PreAuthorize("hasRole('SCHOOL_ADMIN')")
    public ResponseEntity<ApiResponse<Void>> deleteStructure(@PathVariable String id) {
        feeService.deleteStructure(id);
        return ResponseEntity.ok(ApiResponse.success(null, "Deleted"));
    }

    // ── Fee Payments ──────────────────────────────────────────────

    @PostMapping("/payments")
    @PreAuthorize("hasRole('SCHOOL_ADMIN')")
    public ResponseEntity<ApiResponse<FeePayment>> recordPayment(
            @RequestBody FeePayment req, @AuthenticationPrincipal String userId) {
        return ResponseEntity.ok(ApiResponse.success(feeService.recordPayment(req, userId), "Payment recorded"));
    }

    @PutMapping("/payments/{id}")
    @PreAuthorize("hasRole('SCHOOL_ADMIN')")
    public ResponseEntity<ApiResponse<FeePayment>> updatePayment(
            @PathVariable String id, @RequestBody FeePayment req) {
        return ResponseEntity.ok(ApiResponse.success(feeService.updatePayment(id, req), "Payment updated"));
    }

    @DeleteMapping("/payments/{id}")
    @PreAuthorize("hasRole('SCHOOL_ADMIN')")
    public ResponseEntity<ApiResponse<Void>> deletePayment(@PathVariable String id) {
        feeService.deletePayment(id);
        return ResponseEntity.ok(ApiResponse.success(null, "Payment deleted"));
    }

    @GetMapping("/payments/student/{studentId}")
    @PreAuthorize("hasAnyRole('SCHOOL_ADMIN','PRINCIPAL','PARENT')")
    public ResponseEntity<ApiResponse<List<FeePayment>>> studentPayments(@PathVariable String studentId) {
        return ResponseEntity.ok(ApiResponse.success(feeService.getStudentPayments(studentId)));
    }

    // ── Student Fee Summary ───────────────────────────────────────

    @GetMapping("/student/{studentId}")
    @PreAuthorize("hasAnyRole('SCHOOL_ADMIN','PRINCIPAL','PARENT')")
    public ResponseEntity<ApiResponse<Map<String, Object>>> studentFeeDetails(
            @PathVariable String studentId,
            @RequestParam String academicYearId) {
        return ResponseEntity.ok(ApiResponse.success(feeService.getStudentFeeDetails(studentId, academicYearId)));
    }
}
