package com.saas.school.modules.fee.service;

import com.saas.school.common.exception.BusinessException;

import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

/** Checks shared by fee templates and fee structures. */
final class FeeHeadRules {

    private FeeHeadRules() {}

    /** Trims each name and rejects an empty list, blank names and case-insensitive duplicates. */
    static List<String> cleanNames(List<String> names) {
        if (names.isEmpty()) throw new BusinessException("Add at least one fee head.");
        Set<String> seen = new HashSet<>();
        return names.stream().map(raw -> {
            String name = raw == null ? "" : raw.trim();
            if (name.isEmpty()) throw new BusinessException("Every fee head needs a name.");
            if (!seen.add(name.toLowerCase(Locale.ROOT))) {
                throw new BusinessException("\"" + name + "\" is added more than once.");
            }
            return name;
        }).toList();
    }

    static double cleanAmount(String headName, Double amount) {
        double value = amount == null ? 0 : amount;
        if (value < 0 || Double.isNaN(value) || Double.isInfinite(value)) {
            throw new BusinessException("Enter a valid amount for \"" + headName + "\".");
        }
        return Math.round(value * 100.0) / 100.0;
    }

    static String idOrNew(String headId) {
        return headId == null || headId.isBlank() ? UUID.randomUUID().toString() : headId;
    }
}
