package com.saas.school.modules.fee.service;

import com.saas.school.common.exception.ResourceNotFoundException;
import com.saas.school.modules.academicyear.model.AcademicYear;
import com.saas.school.modules.academicyear.repository.AcademicYearRepository;
import com.saas.school.modules.classes.model.SchoolClass;
import com.saas.school.modules.classes.repository.SchoolClassRepository;
import com.saas.school.modules.fee.dto.FeeOverview;
import com.saas.school.modules.fee.dto.FeeRosterRow;
import com.saas.school.modules.fee.dto.FeeRosterRow.Status;
import com.saas.school.modules.fee.dto.FeeTrendPoint;
import com.saas.school.modules.fee.dto.YearlyCollection;
import com.saas.school.modules.fee.model.FeeStructure;
import com.saas.school.modules.fee.model.StudentFeeLedger;
import com.saas.school.modules.fee.model.StudentFeeLedger.Payment;
import com.saas.school.modules.fee.repository.FeeStructureRepository;
import com.saas.school.modules.fee.repository.StudentFeeLedgerRepository;
import com.saas.school.modules.student.model.Student;
import com.saas.school.modules.student.repository.StudentRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.format.TextStyle;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Read-only fee reporting. The overview, the yearly chart and the class roster
 * are all built from {@link #positionsFor}, so their totals always agree.
 */
@Service
public class FeeOverviewService {

    private static final int HISTORY_YEARS = 6;
    private static final double EPSILON = 0.0001;

    @Autowired private StudentFeeLedgerRepository ledgerRepo;
    @Autowired private FeeStructureRepository structureRepo;
    @Autowired private StudentRepository studentRepo;
    @Autowired private SchoolClassRepository classRepo;
    @Autowired private AcademicYearRepository yearRepo;

    /** Where one student stands for one year, with or without a stored ledger. */
    private record Position(FeeRosterRow row, List<Payment> payments) {}

    /** Class and section names, loaded once per request. */
    private record Names(Map<String, String> classes, Map<String, String> sections) {
        String ofClass(String classId) {
            return classes.getOrDefault(classId, "Unknown class");
        }

        /** Classes are re-created every year, so the same class is matched across years by name. */
        String key(String classId) {
            return ofClass(classId).trim().toLowerCase(Locale.ROOT);
        }
    }

    // ── Overview ─────────────────────────────────────────────────────

    public FeeOverview overview(String academicYearId) {
        AcademicYear year = requireYear(academicYearId);
        Names names = loadNames();
        List<Position> positions = positionsFor(academicYearId, names);

        Map<String, List<Position>> byClass = new LinkedHashMap<>();
        classRepo.findByAcademicYearId(academicYearId)
                .forEach(c -> byClass.put(c.getClassId(), new ArrayList<>()));
        for (Position p : positions) {
            byClass.computeIfAbsent(p.row().classId(), k -> new ArrayList<>()).add(p);
        }

        AcademicYear previous = previousYear(year);
        Map<String, Double> lastYear = previous == null
                ? null : collectedByClassKey(previous, LocalDate.now().minusYears(1), names);

        List<FeeOverview.ClassRow> rows = byClass.entrySet().stream().map(e -> classRow(
                e.getKey(), names.ofClass(e.getKey()), e.getValue(),
                lastYear == null ? null : round2(lastYear.getOrDefault(names.key(e.getKey()), 0.0)))).toList();

        return new FeeOverview(academicYearId, year.getLabel(),
                previous == null ? null : previous.getLabel(), months(year, positions), rows);
    }

    private FeeOverview.ClassRow classRow(String classId, String className, List<Position> positions,
                                          Double lastYearCollected) {
        int billed = 0, paid = 0, partial = 0, pending = 0, overdue = 0;
        double due = 0, collected = 0, outstanding = 0;
        Map<String, Double> byMonth = new TreeMap<>();

        for (Position p : positions) {
            FeeRosterRow r = p.row();
            due += r.due();
            collected += r.paid();
            for (Payment pay : p.payments()) byMonth.merge(monthOf(pay).toString(), pay.getAmount(), Double::sum);
            if (r.status() == Status.NO_FEE) continue;
            billed++;
            if (r.status() == Status.PAID) {
                paid++;
                continue;
            }
            pending++;
            outstanding += r.balance();
            if (r.paid() > 0) partial++;
            if (r.status() == Status.OVERDUE) overdue++;
        }
        byMonth.replaceAll((k, v) -> round2(v));
        return new FeeOverview.ClassRow(classId, className, positions.size(), billed, paid, partial, pending,
                overdue, round2(due), round2(collected), round2(outstanding), byMonth, lastYearCollected);
    }

    /** First month of the year up to now (or year end), plus any other month that has a payment. */
    private List<FeeOverview.Month> months(AcademicYear year, List<Position> positions) {
        TreeSet<YearMonth> months = new TreeSet<>();
        if (year.getStartDate() != null) {
            YearMonth last = YearMonth.now();
            if (year.getEndDate() != null && YearMonth.from(year.getEndDate()).isBefore(last)) {
                last = YearMonth.from(year.getEndDate());
            }
            for (YearMonth m = YearMonth.from(year.getStartDate()); !m.isAfter(last); m = m.plusMonths(1)) {
                months.add(m);
            }
        }
        positions.forEach(p -> p.payments().forEach(pay -> months.add(monthOf(pay))));
        return months.stream()
                .map(m -> new FeeOverview.Month(m.toString(),
                        m.getMonth().getDisplayName(TextStyle.SHORT, Locale.ENGLISH)))
                .toList();
    }

    // ── Class roster ─────────────────────────────────────────────────

    public List<FeeRosterRow> roster(String academicYearId, String classId) {
        return positionsFor(academicYearId, loadNames()).stream()
                .map(Position::row)
                .filter(r -> classId.equals(r.classId()))
                .sorted(Comparator
                        .comparing((FeeRosterRow r) -> r.sectionName() == null ? "~" : r.sectionName())
                        .thenComparingInt(r -> rollOrder(r.rollNumber()))
                        .thenComparing(r -> r.studentName() == null ? "" : r.studentName()))
                .toList();
    }

    // ── History ──────────────────────────────────────────────────────

    public List<YearlyCollection> yearly(String academicYearId, String classId) {
        Names names = loadNames();
        return yearsUpTo(requireYear(academicYearId)).stream().map(year -> {
            double collected = 0, pending = 0;
            for (Position p : positionsFor(year.getAcademicYearId(), names)) {
                FeeRosterRow r = p.row();
                if (classId != null && !names.key(classId).equals(names.key(r.classId()))) continue;
                collected += r.paid();
                pending += Math.max(0, r.balance());
            }
            return new YearlyCollection(year.getAcademicYearId(), year.getLabel(), round2(collected), round2(pending));
        }).toList();
    }

    public List<FeeTrendPoint> trend(String academicYearId, String classId) {
        Names names = loadNames();
        return yearsUpTo(requireYear(academicYearId)).stream().map(year -> {
            List<FeeStructure> matches = structureRepo.findByAcademicYearId(year.getAcademicYearId()).stream()
                    .filter(fs -> names.key(classId).equals(names.key(fs.getClassId())))
                    .toList();
            Double amount = matches.isEmpty()
                    ? null : round2(matches.stream().mapToDouble(FeeStructure::getAmount).sum());
            return new FeeTrendPoint(year.getAcademicYearId(), year.getLabel(), amount);
        }).toList();
    }

    private Map<String, Double> collectedByClassKey(AcademicYear year, LocalDate upTo, Names names) {
        Map<String, Double> out = new HashMap<>();
        for (Position p : positionsFor(year.getAcademicYearId(), names)) {
            double sum = p.payments().stream().filter(pay -> !dateOf(pay).isAfter(upTo))
                    .mapToDouble(Payment::getAmount).sum();
            out.merge(names.key(p.row().classId()), sum, Double::sum);
        }
        return out;
    }

    // ── Shared calculation ───────────────────────────────────────────

    /**
     * Everyone on the year's roll, plus anyone who still has a ledger for it.
     * Students without a ledger are priced the way their ledger would be
     * created, without creating one.
     */
    private List<Position> positionsFor(String academicYearId, Names names) {
        Map<String, StudentFeeLedger> ledgers = new LinkedHashMap<>();
        for (StudentFeeLedger l : ledgerRepo.findByAcademicYearId(academicYearId)) {
            if (l.getStudentId() != null) ledgers.put(l.getStudentId(), l);
        }
        Map<String, List<FeeStructure>> structures = structureRepo.findByAcademicYearId(academicYearId).stream()
                .filter(fs -> fs.getClassId() != null)
                .collect(Collectors.groupingBy(FeeStructure::getClassId));

        List<Position> out = new ArrayList<>();
        for (Student s : studentRepo.findAllByAcademicYearIdAndDeletedAtIsNull(academicYearId)) {
            if (s.getClassId() == null) continue;
            StudentFeeLedger ledger = ledgers.remove(s.getStudentId());
            out.add(ledger != null
                    ? fromLedger(ledger, s, names)
                    : withoutLedger(s, structures.getOrDefault(s.getClassId(), List.of()), names));
        }

        // What is left belongs to students promoted to another year, or removed.
        for (StudentFeeLedger ledger : ledgers.values()) {
            if (ledger.getClassId() == null) continue;
            out.add(position(ledger, ledger.getStudentName(), ledger.getClassId(), ledger.getSectionId(),
                    ledger.getHostelFee() > 0, false, names));
        }
        return out;
    }

    private Position fromLedger(StudentFeeLedger l, Student s, Names names) {
        return position(l, fullName(s), s.getClassId(), s.getSectionId(), s.isHostelEnrolled(), true, names);
    }

    private Position position(StudentFeeLedger l, String studentName, String classId, String sectionId,
                              boolean hostel, boolean onRoll, Names names) {
        List<Payment> payments = l.getPayments().stream().filter(p -> !p.isVoided()).toList();
        LocalDate lastPaid = payments.stream().map(FeeOverviewService::dateOf)
                .max(Comparator.naturalOrder()).orElse(null);
        boolean billed = l.getTotalFee() + l.getHostelFee() + l.getSurcharge() > 0;
        return new Position(new FeeRosterRow(l.getStudentId(), studentName, l.getAdmissionNumber(),
                l.getRollNumber(), classId, sectionId, names.sections().getOrDefault(sectionId, l.getSectionName()),
                hostel, onRoll, l.getTotalDue(), l.getTotalPaid(), l.getBalance(),
                status(billed, l.getTotalPaid(), l.getBalance(), l.getDueDate()), l.getDueDate(), lastPaid), payments);
    }

    private Position withoutLedger(Student s, List<FeeStructure> structures, Names names) {
        String gender = s.getGender() == null ? null : s.getGender().name();
        double due = structures.stream()
                .mapToDouble(fs -> fs.getAmount() + (s.isHostelEnrolled() ? fs.resolveHostelAmountFor(gender) : 0))
                .sum();
        LocalDate dueDate = structures.stream().map(FeeStructure::getDueDate).filter(Objects::nonNull)
                .min(Comparator.naturalOrder()).orElse(null);
        return new Position(new FeeRosterRow(s.getStudentId(), fullName(s), s.getAdmissionNumber(),
                s.getRollNumber(), s.getClassId(), s.getSectionId(), names.sections().get(s.getSectionId()),
                s.isHostelEnrolled(), true, due, 0, due,
                status(due > 0, 0, due, dueDate), dueDate, null), List.of());
    }

    /** Evaluated now: the stored ledger status only moves to OVERDUE when the ledger is next written. */
    private static Status status(boolean billed, double paid, double balance, LocalDate dueDate) {
        if (!billed) return Status.NO_FEE;
        if (balance <= EPSILON) return Status.PAID;
        if (dueDate != null && LocalDate.now().isAfter(dueDate)) return Status.OVERDUE;
        return paid > 0 ? Status.PARTIAL : Status.UNPAID;
    }

    // ── Lookups ──────────────────────────────────────────────────────

    private AcademicYear requireYear(String academicYearId) {
        return yearRepo.findById(academicYearId)
                .orElseThrow(() -> new ResourceNotFoundException("Academic year not found"));
    }

    /** The given year and up to five before it, oldest first. */
    private List<AcademicYear> yearsUpTo(AcademicYear last) {
        if (last.getStartDate() == null) return List.of(last);
        List<AcademicYear> years = yearRepo.findAll().stream()
                .filter(y -> y.getStartDate() != null && !y.getStartDate().isAfter(last.getStartDate()))
                .sorted(Comparator.comparing(AcademicYear::getStartDate))
                .toList();
        return years.subList(Math.max(0, years.size() - HISTORY_YEARS), years.size());
    }

    private AcademicYear previousYear(AcademicYear year) {
        return yearsUpTo(year).stream()
                .filter(y -> !y.getAcademicYearId().equals(year.getAcademicYearId()))
                .reduce((a, b) -> b).orElse(null);
    }

    private Names loadNames() {
        Map<String, String> classes = new HashMap<>();
        Map<String, String> sections = new HashMap<>();
        for (SchoolClass c : classRepo.findAll()) {
            if (c.getName() != null) classes.put(c.getClassId(), c.getName());
            if (c.getSections() != null) c.getSections().forEach(s -> sections.put(s.getSectionId(), s.getName()));
        }
        return new Names(classes, sections);
    }

    private static String fullName(Student s) {
        String name = ((s.getFirstName() == null ? "" : s.getFirstName()) + " "
                + (s.getLastName() == null ? "" : s.getLastName())).trim();
        return name.isEmpty() ? s.getAdmissionNumber() : name;
    }

    private static LocalDate dateOf(Payment p) {
        if (p.getPaidAt() != null) return p.getPaidAt();
        return p.getCreatedAt() == null
                ? LocalDate.now() : p.getCreatedAt().atZone(ZoneId.systemDefault()).toLocalDate();
    }

    private static YearMonth monthOf(Payment p) {
        return YearMonth.from(dateOf(p));
    }

    private static int rollOrder(String roll) {
        try {
            return Integer.parseInt(roll == null ? "" : roll.trim());
        } catch (NumberFormatException e) {
            return Integer.MAX_VALUE;
        }
    }

    private static double round2(double v) {
        return Math.round(v * 100.0) / 100.0;
    }
}
