package com.saas.school.modules.fee.repository;

import com.saas.school.modules.fee.model.FeeTemplate;
import org.springframework.data.mongodb.repository.MongoRepository;

import java.util.List;

public interface FeeTemplateRepository extends MongoRepository<FeeTemplate, String> {
    List<FeeTemplate> findAllByOrderByNameAsc();
}
