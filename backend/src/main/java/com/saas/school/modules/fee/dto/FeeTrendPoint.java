package com.saas.school.modules.fee.dto;

/** One class's per-student fee in one academic year. {@code amount} is null when no fee was set. */
public record FeeTrendPoint(String academicYearId, String label, Double amount) {}
