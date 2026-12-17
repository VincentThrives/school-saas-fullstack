package com.saas.school.modules.fee.model;

import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.annotation.Id;
import org.springframework.data.annotation.LastModifiedDate;
import org.springframework.data.mongodb.core.mapping.Document;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

@Document(collection = "fee_structures")
public class FeeStructure {
    @Id
    private String feeStructureId;
    private String academicYearId;
    private String classId;
    private FeeType feeType;
    /** Yearly fee per student. Always the sum of {@link #components} when those are set. */
    private double amount;
    /** Fee heads that make up {@link #amount}. Null on structures saved as a single total. */
    private List<Component> components;
    /** Template the heads were copied from, if any. The name is a snapshot. */
    private String templateId;
    private String templateName;
    /**
     * True when this class offers a hostel option. Gates the per-student
     * hostel toggle on the Fee Payments page and controls whether the
     * ledger materializer ever considers a hostel line for this class.
     * Old rows deserialize as false — zero-touch migration.
     */
    private boolean hostelEnabled;
    /**
     * True when the school charges different hostel fees for boys vs
     * girls in this class. Uses {@link #hostelBoysAmount} /
     * {@link #hostelGirlsAmount} keyed on {@code Student.gender} when
     * true; otherwise falls back to the single {@link #hostelAmount}.
     */
    private boolean hostelGenderSplit;
    /** Single hostel add-on — used when {@link #hostelEnabled}=true AND
     *  {@link #hostelGenderSplit}=false. */
    private double hostelAmount;
    /** Boys hostel fee — used when {@link #hostelGenderSplit}=true. */
    private double hostelBoysAmount;
    /** Girls hostel fee — used when {@link #hostelGenderSplit}=true. */
    private double hostelGirlsAmount;
    private LocalDate dueDate;
    private String description;

    @CreatedDate
    private Instant createdAt;

    @LastModifiedDate
    private Instant updatedAt;
    private String updatedByName;

    // ── Constructors ──────────────────────────────────────────────

    public FeeStructure() {
    }

    public FeeStructure(String feeStructureId, String academicYearId, String classId, FeeType feeType,
                        double amount, LocalDate dueDate, String description, Instant createdAt) {
        this.feeStructureId = feeStructureId;
        this.academicYearId = academicYearId;
        this.classId = classId;
        this.feeType = feeType;
        this.amount = amount;
        this.dueDate = dueDate;
        this.description = description;
        this.createdAt = createdAt;
    }

    // ── Getters and Setters ───────────────────────────────────────

    public String getFeeStructureId() {
        return feeStructureId;
    }

    public void setFeeStructureId(String feeStructureId) {
        this.feeStructureId = feeStructureId;
    }

    public String getAcademicYearId() {
        return academicYearId;
    }

    public void setAcademicYearId(String academicYearId) {
        this.academicYearId = academicYearId;
    }

    public String getClassId() {
        return classId;
    }

    public void setClassId(String classId) {
        this.classId = classId;
    }

    public FeeType getFeeType() {
        return feeType;
    }

    public void setFeeType(FeeType feeType) {
        this.feeType = feeType;
    }

    public double getAmount() {
        return amount;
    }

    public void setAmount(double amount) {
        this.amount = amount;
    }

    public List<Component> getComponents() { return components; }
    public void setComponents(List<Component> components) { this.components = components; }

    public String getTemplateId() { return templateId; }
    public void setTemplateId(String templateId) { this.templateId = templateId; }

    public String getTemplateName() { return templateName; }
    public void setTemplateName(String templateName) { this.templateName = templateName; }

    public boolean isHostelEnabled() { return hostelEnabled; }
    public void setHostelEnabled(boolean hostelEnabled) { this.hostelEnabled = hostelEnabled; }

    public boolean isHostelGenderSplit() { return hostelGenderSplit; }
    public void setHostelGenderSplit(boolean hostelGenderSplit) { this.hostelGenderSplit = hostelGenderSplit; }

    public double getHostelAmount() { return hostelAmount; }
    public void setHostelAmount(double hostelAmount) { this.hostelAmount = hostelAmount; }

    public double getHostelBoysAmount() { return hostelBoysAmount; }
    public void setHostelBoysAmount(double hostelBoysAmount) { this.hostelBoysAmount = hostelBoysAmount; }

    public double getHostelGirlsAmount() { return hostelGirlsAmount; }
    public void setHostelGirlsAmount(double hostelGirlsAmount) { this.hostelGirlsAmount = hostelGirlsAmount; }

    /** Resolve the hostel amount for a specific student based on this
     *  structure's config. Returns 0 when hostel isn't enabled for this
     *  class. Gender fallback: if split is on but gender is unset,
     *  returns 0 (admin flagged this student as hostel resident
     *  without a gender — safer to skip than guess). */
    public double resolveHostelAmountFor(String gender) {
        if (!hostelEnabled) return 0;
        if (!hostelGenderSplit) return hostelAmount;
        if (gender == null) return 0;
        if ("MALE".equalsIgnoreCase(gender)) return hostelBoysAmount;
        if ("FEMALE".equalsIgnoreCase(gender)) return hostelGirlsAmount;
        // OTHER — no gender-specific amount. Fall back to whichever is
        // non-zero, or 0 if both are unset. Rare case; admin decision.
        return hostelBoysAmount > 0 ? hostelBoysAmount : hostelGirlsAmount;
    }

    public LocalDate getDueDate() {
        return dueDate;
    }

    public void setDueDate(LocalDate dueDate) {
        this.dueDate = dueDate;
    }

    public String getDescription() {
        return description;
    }

    public void setDescription(String description) {
        this.description = description;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Instant createdAt) {
        this.createdAt = createdAt;
    }

    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }

    public String getUpdatedByName() { return updatedByName; }
    public void setUpdatedByName(String updatedByName) { this.updatedByName = updatedByName; }

    // ── Nested types ──────────────────────────────────────────────

    public enum FeeType { TUITION, EXAM, LABORATORY, SPORTS, TRANSPORT, LIBRARY, OTHER }

    /** One fee head and its yearly amount, e.g. Tuition Fee 12,000. */
    public static class Component {
        private String headId;
        private String name;
        private double amount;

        public Component() {}

        public Component(String headId, String name, double amount) {
            this.headId = headId;
            this.name = name;
            this.amount = amount;
        }

        public String getHeadId() { return headId; }
        public void setHeadId(String headId) { this.headId = headId; }

        public String getName() { return name; }
        public void setName(String name) { this.name = name; }

        public double getAmount() { return amount; }
        public void setAmount(double amount) { this.amount = amount; }
    }
}
