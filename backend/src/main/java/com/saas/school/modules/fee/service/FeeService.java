package com.saas.school.modules.fee.service;

import com.saas.school.common.audit.AuditService;
import com.saas.school.common.exception.BusinessException;
import com.saas.school.common.exception.ResourceNotFoundException;
import com.saas.school.modules.fee.dto.BulkFeeStructureRequest;
import com.saas.school.modules.fee.model.*;
import com.saas.school.modules.fee.repository.*;
import com.saas.school.modules.student.model.Student;
import com.saas.school.modules.student.repository.StudentRepository;
import com.saas.school.modules.user.repository.UserRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.LocalDate;
import java.util.*;

@Service
public class FeeService {
    @Autowired private FeeStructureRepository structureRepo;
    @Autowired private FeePaymentRepository paymentRepo;
    @Autowired private StudentRepository studentRepo;
    @Autowired private AuditService auditService;
    @Autowired private StudentFeeLedgerRepository ledgerRepo;
    @Autowired private StudentFeeLedgerService ledgerService;
    @Autowired private FeeTemplateRepository templateRepo;
    @Autowired private UserRepository userRepo;

    // ── Fee Structures ────────────────────────────────────────────

    public FeeStructure createStructure(FeeStructure req, String userId) {
        // Reject a second structure for the same (year, class). The
        // ledger materialiser SUMS across structures per class, so
        // creating "1st = ₹40k" + "1st = ₹50k" silently charged
        // every 1st student ₹90k. One row per class, admin edits it
        // to change the amount.
        if (req.getAcademicYearId() != null && req.getClassId() != null) {
            List<FeeStructure> existingForClass = structureRepo.findByAcademicYearIdAndClassId(
                    req.getAcademicYearId(), req.getClassId());
            if (!existingForClass.isEmpty()) {
                throw new BusinessException(
                        "A fee structure already exists for this class in the selected academic year. Edit the existing row to change the amount.");
            }
        }
        req.setFeeStructureId(UUID.randomUUID().toString());
        req.setCreatedAt(Instant.now());
        req.setUpdatedByName(userName(userId));
        if (req.getComponents() != null) setComponents(req, req.getComponents());
        FeeStructure saved = structureRepo.save(req);
        // Cascade: any existing ledgers for this (year, class) need their
        // totalFee snapshot refreshed so the new component is included.
        refreshLedgersFor(saved.getAcademicYearId(), saved.getClassId());
        return saved;
    }

    /**
     * Sets one fee structure on many classes at once. A class that already has
     * a fee is overwritten; every student ledger of those classes is refreshed.
     */
    public List<FeeStructure> applyToClasses(BulkFeeStructureRequest req, String userId) {
        if (req.academicYearId() == null || req.academicYearId().isBlank()) {
            throw new BusinessException("Select an academic year.");
        }
        Set<String> classIds = new LinkedHashSet<>(req.classIds() == null ? List.of() : req.classIds());
        if (classIds.isEmpty()) throw new BusinessException("Select at least one class.");

        List<FeeStructure.Component> components = cleanComponents(req.components());
        FeeTemplate template = req.templateId() == null
                ? null : templateRepo.findById(req.templateId()).orElse(null);
        String userName = userName(userId);

        List<FeeStructure> saved = new ArrayList<>();
        for (String classId : classIds) {
            List<FeeStructure> existing = structureRepo.findByAcademicYearIdAndClassId(req.academicYearId(), classId);
            double oldAmount = existing.stream().mapToDouble(FeeStructure::getAmount).sum();
            FeeStructure fs = existing.isEmpty() ? newStructure(req.academicYearId(), classId) : existing.get(0);

            fs.setComponents(components);
            fs.setAmount(total(components));
            fs.setTemplateId(template == null ? null : template.getTemplateId());
            fs.setTemplateName(template == null ? null : template.getName());
            fs.setHostelEnabled(req.hostelEnabled());
            fs.setHostelGenderSplit(req.hostelEnabled() && req.hostelGenderSplit());
            fs.setHostelAmount(req.hostelAmount());
            fs.setHostelBoysAmount(req.hostelBoysAmount());
            fs.setHostelGirlsAmount(req.hostelGirlsAmount());
            fs.setDueDate(req.dueDate());
            fs.setDescription(req.description());
            fs.setUpdatedByName(userName);
            saved.add(structureRepo.save(fs));

            // Old data can hold several rows per class, and ledgers add them
            // up. The new total replaces all of them.
            if (existing.size() > 1) structureRepo.deleteAll(existing.subList(1, existing.size()));

            auditService.log("SET_FEE_STRUCTURE", "FeeStructure", fs.getFeeStructureId(),
                    "Class " + classId + " fee " + oldAmount + " → " + fs.getAmount());
            refreshLedgersFor(req.academicYearId(), classId);
        }
        return saved;
    }

    private FeeStructure newStructure(String academicYearId, String classId) {
        FeeStructure fs = new FeeStructure();
        fs.setFeeStructureId(UUID.randomUUID().toString());
        fs.setAcademicYearId(academicYearId);
        fs.setClassId(classId);
        fs.setCreatedAt(Instant.now());
        return fs;
    }

    public FeeStructure updateStructure(String id, FeeStructure req, String userId) {
        FeeStructure existing = structureRepo.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Fee structure not found"));
        // Copy fields unconditionally so admins can clear a value (set
        // amount to 0 for a free class, toggle hostel off, etc.). The
        // old `if (amount > 0)` gate silently ignored zero-amount edits.
        existing.setAmount(req.getAmount());
        existing.setUpdatedByName(userName(userId));
        if (req.getComponents() != null) {
            setComponents(existing, req.getComponents());
        } else if (existing.getComponents() != null
                && Math.abs(total(existing.getComponents()) - req.getAmount()) > 0.0001) {
            // App builds from before fee heads send only a total. Once it no
            // longer matches the heads, the total wins and the split is dropped.
            existing.setComponents(null);
            existing.setTemplateId(null);
            existing.setTemplateName(null);
        }
        if (req.getDueDate() != null) existing.setDueDate(req.getDueDate());
        if (req.getDescription() != null) existing.setDescription(req.getDescription());
        if (req.getFeeType() != null) existing.setFeeType(req.getFeeType());
        // Hostel fields — always copied so toggling hostel off through
        // the form actually persists (previously they were dropped).
        existing.setHostelEnabled(req.isHostelEnabled());
        existing.setHostelGenderSplit(req.isHostelGenderSplit());
        existing.setHostelAmount(req.getHostelAmount());
        existing.setHostelBoysAmount(req.getHostelBoysAmount());
        existing.setHostelGirlsAmount(req.getHostelGirlsAmount());
        FeeStructure saved = structureRepo.save(existing);
        // Cascade: refresh every ledger so balance/status reflect the new amount.
        refreshLedgersFor(saved.getAcademicYearId(), saved.getClassId());
        return saved;
    }

    public void deleteStructure(String id) {
        FeeStructure existing = structureRepo.findById(id).orElse(null);
        structureRepo.deleteById(id);
        auditService.log("DELETE_FEE_STRUCTURE", "FeeStructure", id, "Fee structure deleted");
        if (existing != null) {
            // Cascade: removing a component shrinks every ledger's totalFee.
            refreshLedgersFor(existing.getAcademicYearId(), existing.getClassId());
        }
    }

    /**
     * Recompute every {@link com.saas.school.modules.fee.model.StudentFeeLedger}
     * for the given (academicYearId, classId) so its {@code totalFee} matches
     * the current sum of all FeeStructure rows for that slot.
     *
     * Without this, a fee structure edit (e.g. ₹1,00,000 → ₹1,50,000) would
     * be invisible on the Fees Payments page until each student's ledger was
     * touched manually — payments still show as PARTIAL of the old total.
     *
     * Concession is preserved per-ledger (admins may have granted waivers).
     * The earliest fee due-date wins.
     */
    private void refreshLedgersFor(String academicYearId, String classId) {
        if (academicYearId == null || classId == null) return;

        // 1) Recompute the canonical per-student fee from the current structures.
        List<FeeStructure> structures = structureRepo.findByAcademicYearIdAndClassId(academicYearId, classId);
        double perStudentFee = 0.0;
        java.time.LocalDate earliestDue = null;
        String firstStructureId = null;
        for (FeeStructure fs : structures) {
            perStudentFee += fs.getAmount();
            if (firstStructureId == null) firstStructureId = fs.getFeeStructureId();
            if (fs.getDueDate() != null
                    && (earliestDue == null || fs.getDueDate().isBefore(earliestDue))) {
                earliestDue = fs.getDueDate();
            }
        }

        // 2) Apply to every ledger for this (year, class).
        List<StudentFeeLedger> ledgers = ledgerRepo.findByClassIdAndAcademicYearId(classId, academicYearId);
        for (StudentFeeLedger ledger : ledgers) {
            ledger.setTotalFee(perStudentFee);
            if (firstStructureId != null) ledger.setFeeStructureId(firstStructureId);
            ledger.setDueDate(earliestDue);
            // Also refresh the hostel line — if the structure edit
            // changed hostel amount, added a gender split, or turned
            // hostel off, this student's ledger picks up the new
            // number on the next read. Non-hostel students naturally
            // resolve to 0.
            if (ledger.getStudentId() != null) {
                studentRepo.findByStudentIdAndDeletedAtIsNull(ledger.getStudentId()).ifPresent(student -> {
                    if (!student.isHostelEnrolled()) {
                        ledger.setHostelFee(0);
                        return;
                    }
                    String gender = student.getGender() == null ? null : student.getGender().name();
                    double hostel = 0;
                    for (FeeStructure fs : structures) {
                        hostel += fs.resolveHostelAmountFor(gender);
                    }
                    ledger.setHostelFee(hostel);
                });
            }
            // recompute() reads totalFee + hostelFee + concession + payments
            // to refresh totalDue / totalPaid / balance / status atomically.
            ledgerService.recompute(ledger);
            ledgerRepo.save(ledger);
        }
    }

    public List<FeeStructure> listStructures(String academicYearId, String classId) {
        return classId != null
                ? structureRepo.findByAcademicYearIdAndClassId(academicYearId, classId)
                : structureRepo.findByAcademicYearId(academicYearId);
    }

    // ── Fee Payments ──────────────────────────────────────────────

    public FeePayment recordPayment(FeePayment req, String recordedBy) {
        req.setPaymentId(UUID.randomUUID().toString());
        req.setReceiptNumber(generateReceiptNumber());
        req.setRecordedBy(recordedBy);
        if (req.getPaymentDate() == null) req.setPaymentDate(LocalDate.now());
        FeePayment saved = paymentRepo.save(req);
        auditService.log("RECORD_PAYMENT", "FeePayment", saved.getPaymentId(),
                "Payment recorded for student " + req.getStudentId() + ": " + req.getAmountPaid());
        return saved;
    }

    public FeePayment updatePayment(String id, FeePayment req) {
        FeePayment existing = paymentRepo.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Payment not found"));
        if (req.getAmountPaid() > 0) existing.setAmountPaid(req.getAmountPaid());
        if (req.getPaymentMode() != null) existing.setPaymentMode(req.getPaymentMode());
        if (req.getPaymentStatus() != null) existing.setPaymentStatus(req.getPaymentStatus());
        if (req.getPaymentDate() != null) existing.setPaymentDate(req.getPaymentDate());
        if (req.getRemarks() != null) existing.setRemarks(req.getRemarks());
        return paymentRepo.save(existing);
    }

    public void deletePayment(String id) {
        paymentRepo.deleteById(id);
        auditService.log("DELETE_PAYMENT", "FeePayment", id, "Payment deleted");
    }

    public List<FeePayment> getStudentPayments(String studentId) {
        return paymentRepo.findByStudentId(studentId);
    }

    // ── Student Fee Summary ───────────────────────────────────────

    public Map<String, Object> getStudentFeeDetails(String studentId, String academicYearId) {
        // Get student to find classId
        Student student = studentRepo.findByStudentIdAndDeletedAtIsNull(studentId)
                .orElseThrow(() -> new ResourceNotFoundException("Student not found"));

        // Get fee structure for this class + academic year
        List<FeeStructure> structures = structureRepo.findByAcademicYearIdAndClassId(
                academicYearId, student.getClassId());
        double totalFee = structures.stream().mapToDouble(FeeStructure::getAmount).sum();

        // Get all payments for this student + academic year
        List<FeePayment> payments = paymentRepo.findByStudentIdAndAcademicYearId(studentId, academicYearId);
        double totalPaid = payments.stream().mapToDouble(FeePayment::getAmountPaid).sum();

        double pending = totalFee - totalPaid;

        // Determine status
        String status;
        if (totalPaid >= totalFee && totalFee > 0) {
            status = "PAID";
        } else if (totalPaid > 0) {
            // Check if overdue
            boolean overdue = structures.stream()
                    .anyMatch(s -> s.getDueDate() != null && s.getDueDate().isBefore(LocalDate.now()));
            status = overdue ? "OVERDUE" : "PARTIAL";
        } else if (totalFee > 0) {
            boolean overdue = structures.stream()
                    .anyMatch(s -> s.getDueDate() != null && s.getDueDate().isBefore(LocalDate.now()));
            status = overdue ? "OVERDUE" : "UNPAID";
        } else {
            status = "NO_FEE";
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("studentId", studentId);
        result.put("totalFee", totalFee);
        result.put("totalPaid", totalPaid);
        result.put("pending", Math.max(pending, 0));
        result.put("status", status);
        result.put("payments", payments);
        result.put("structures", structures);
        return result;
    }

    // ── Helpers ───────────────────────────────────────────────────

    private void setComponents(FeeStructure fs, List<FeeStructure.Component> components) {
        List<FeeStructure.Component> clean = cleanComponents(components);
        fs.setComponents(clean);
        fs.setAmount(total(clean));
    }

    private List<FeeStructure.Component> cleanComponents(List<FeeStructure.Component> components) {
        List<FeeStructure.Component> input = components == null ? List.of() : components;
        List<String> names = FeeHeadRules.cleanNames(
                input.stream().map(FeeStructure.Component::getName).toList());
        List<FeeStructure.Component> clean = new ArrayList<>();
        for (int i = 0; i < input.size(); i++) {
            FeeStructure.Component c = input.get(i);
            clean.add(new FeeStructure.Component(FeeHeadRules.idOrNew(c.getHeadId()), names.get(i),
                    FeeHeadRules.cleanAmount(names.get(i), c.getAmount())));
        }
        return clean;
    }

    private double total(List<FeeStructure.Component> components) {
        double sum = components.stream().mapToDouble(FeeStructure.Component::getAmount).sum();
        return Math.round(sum * 100.0) / 100.0;
    }

    private String userName(String userId) {
        if (userId == null) return null;
        return userRepo.findById(userId)
                .map(u -> ((u.getFirstName() == null ? "" : u.getFirstName()) + " "
                        + (u.getLastName() == null ? "" : u.getLastName())).trim())
                .filter(name -> !name.isEmpty())
                .orElse(null);
    }

    private String generateReceiptNumber() {
        return "RCP-" + LocalDate.now().getYear() + "-" + String.format("%06d", (long) (Math.random() * 1000000));
    }
}
