package com.saas.school.modules.fee.dto;

import java.util.List;

public record SaveFeeTemplateRequest(String name, String description, List<HeadInput> heads) {

    /** {@code headId} is null for a newly added head. */
    public record HeadInput(String headId, String name, Double defaultAmount) {}
}
