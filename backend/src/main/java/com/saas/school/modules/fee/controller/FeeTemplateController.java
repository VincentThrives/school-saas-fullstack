package com.saas.school.modules.fee.controller;

import com.saas.school.common.response.ApiResponse;
import com.saas.school.modules.fee.dto.SaveFeeTemplateRequest;
import com.saas.school.modules.fee.model.FeeTemplate;
import com.saas.school.modules.fee.service.FeeTemplateService;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@Tag(name = "Fee Templates")
@RestController
@RequestMapping("/api/v1/fees/templates")
public class FeeTemplateController {

    @Autowired private FeeTemplateService service;

    @GetMapping
    @PreAuthorize("hasAnyRole('SCHOOL_ADMIN','PRINCIPAL')")
    public ResponseEntity<ApiResponse<List<FeeTemplate>>> list() {
        return ResponseEntity.ok(ApiResponse.success(service.list()));
    }

    @PostMapping
    @PreAuthorize("hasRole('SCHOOL_ADMIN')")
    public ResponseEntity<ApiResponse<FeeTemplate>> create(@RequestBody SaveFeeTemplateRequest req) {
        return ResponseEntity.ok(ApiResponse.success(service.create(req), "Template created"));
    }

    @PutMapping("/{templateId}")
    @PreAuthorize("hasRole('SCHOOL_ADMIN')")
    public ResponseEntity<ApiResponse<FeeTemplate>> update(
            @PathVariable String templateId, @RequestBody SaveFeeTemplateRequest req) {
        return ResponseEntity.ok(ApiResponse.success(service.update(templateId, req), "Template updated"));
    }

    @DeleteMapping("/{templateId}")
    @PreAuthorize("hasRole('SCHOOL_ADMIN')")
    public ResponseEntity<ApiResponse<Void>> delete(@PathVariable String templateId) {
        service.delete(templateId);
        return ResponseEntity.ok(ApiResponse.success(null, "Template deleted"));
    }
}
