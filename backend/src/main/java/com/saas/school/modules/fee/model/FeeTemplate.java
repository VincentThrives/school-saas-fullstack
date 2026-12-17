package com.saas.school.modules.fee.model;

import org.springframework.data.annotation.Id;
import org.springframework.data.annotation.LastModifiedDate;
import org.springframework.data.mongodb.core.mapping.Document;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * Reusable list of fee heads (Tuition, Transport, Exam…). Not tied to a year
 * or class: applying it copies the heads onto a {@link FeeStructure}, so later
 * template edits never change fees that are already set.
 */
@Document(collection = "fee_templates")
public class FeeTemplate {

    @Id
    private String templateId;
    private String name;
    private String description;
    private List<Head> heads = new ArrayList<>();
    private Instant createdAt;

    @LastModifiedDate
    private Instant updatedAt;

    public String getTemplateId() { return templateId; }
    public void setTemplateId(String templateId) { this.templateId = templateId; }

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }

    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }

    public List<Head> getHeads() { return heads; }
    public void setHeads(List<Head> heads) { this.heads = heads == null ? new ArrayList<>() : heads; }

    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }

    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }

    public static class Head {
        private String headId;
        private String name;
        /** Pre-fills the amount when the template is applied. Null = ask every time. */
        private Double defaultAmount;

        public Head() {}

        public Head(String headId, String name, Double defaultAmount) {
            this.headId = headId;
            this.name = name;
            this.defaultAmount = defaultAmount;
        }

        public String getHeadId() { return headId; }
        public void setHeadId(String headId) { this.headId = headId; }

        public String getName() { return name; }
        public void setName(String name) { this.name = name; }

        public Double getDefaultAmount() { return defaultAmount; }
        public void setDefaultAmount(Double defaultAmount) { this.defaultAmount = defaultAmount; }
    }
}
