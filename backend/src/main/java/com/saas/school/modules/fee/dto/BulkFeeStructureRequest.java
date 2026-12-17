package com.saas.school.modules.fee.dto;

import com.saas.school.modules.fee.model.FeeStructure;

import java.time.LocalDate;
import java.util.List;

/** Sets the same fee structure on one or more classes, replacing what each had. */
public record BulkFeeStructureRequest(
        String academicYearId,
        List<String> classIds,
        String templateId,
        List<FeeStructure.Component> components,
        boolean hostelEnabled,
        boolean hostelGenderSplit,
        double hostelAmount,
        double hostelBoysAmount,
        double hostelGirlsAmount,
        LocalDate dueDate,
        String description) {}
