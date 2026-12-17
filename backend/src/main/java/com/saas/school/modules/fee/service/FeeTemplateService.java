package com.saas.school.modules.fee.service;

import com.saas.school.common.audit.AuditService;
import com.saas.school.common.exception.BusinessException;
import com.saas.school.common.exception.ResourceNotFoundException;
import com.saas.school.modules.fee.dto.SaveFeeTemplateRequest;
import com.saas.school.modules.fee.dto.SaveFeeTemplateRequest.HeadInput;
import com.saas.school.modules.fee.model.FeeTemplate;
import com.saas.school.modules.fee.repository.FeeTemplateRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

@Service
public class FeeTemplateService {

    @Autowired private FeeTemplateRepository templateRepo;
    @Autowired private AuditService auditService;

    public List<FeeTemplate> list() {
        return templateRepo.findAllByOrderByNameAsc();
    }

    public FeeTemplate create(SaveFeeTemplateRequest req) {
        FeeTemplate template = new FeeTemplate();
        template.setTemplateId(UUID.randomUUID().toString());
        template.setCreatedAt(Instant.now());
        apply(template, req);
        FeeTemplate saved = templateRepo.save(template);
        auditService.log("CREATE_FEE_TEMPLATE", "FeeTemplate", saved.getTemplateId(),
                "Fee template created: " + saved.getName());
        return saved;
    }

    public FeeTemplate update(String templateId, SaveFeeTemplateRequest req) {
        FeeTemplate template = getById(templateId);
        apply(template, req);
        FeeTemplate saved = templateRepo.save(template);
        auditService.log("UPDATE_FEE_TEMPLATE", "FeeTemplate", templateId,
                "Fee template updated: " + saved.getName());
        return saved;
    }

    /** Class fees created from the template hold their own copy, so they are unaffected. */
    public void delete(String templateId) {
        FeeTemplate template = getById(templateId);
        templateRepo.delete(template);
        auditService.log("DELETE_FEE_TEMPLATE", "FeeTemplate", templateId,
                "Fee template deleted: " + template.getName());
    }

    private FeeTemplate getById(String templateId) {
        return templateRepo.findById(templateId)
                .orElseThrow(() -> new ResourceNotFoundException("Fee template not found"));
    }

    private void apply(FeeTemplate template, SaveFeeTemplateRequest req) {
        String name = req.name() == null ? "" : req.name().trim();
        if (name.isEmpty()) throw new BusinessException("Give the template a name.");
        boolean nameTaken = templateRepo.findAll().stream()
                .anyMatch(t -> !t.getTemplateId().equals(template.getTemplateId())
                        && name.equalsIgnoreCase(t.getName()));
        if (nameTaken) throw new BusinessException("A template named \"" + name + "\" already exists.");

        List<HeadInput> inputs = req.heads() == null ? List.of() : req.heads();
        List<String> names = FeeHeadRules.cleanNames(inputs.stream().map(HeadInput::name).toList());
        List<FeeTemplate.Head> heads = new ArrayList<>();
        for (int i = 0; i < inputs.size(); i++) {
            HeadInput in = inputs.get(i);
            Double amount = in.defaultAmount() == null
                    ? null : FeeHeadRules.cleanAmount(names.get(i), in.defaultAmount());
            heads.add(new FeeTemplate.Head(FeeHeadRules.idOrNew(in.headId()), names.get(i), amount));
        }

        template.setName(name);
        template.setDescription(req.description() == null ? null : req.description().trim());
        template.setHeads(heads);
    }
}
