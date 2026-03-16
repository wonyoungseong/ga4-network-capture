/**
 * Schema Comparison Utilities
 * Shared between DevTools panel (detail-panel.js) and Report Viewer (report-schema-view.js)
 */

import {
  SCHEMA_PARAM_TO_GA4_KEY,
  SCHEMA_ITEM_TO_DATA_KEY
} from './ga4-constants.js';

// Re-export for backward compatibility (detail-panel.js, etc.)
export { SCHEMA_PARAM_TO_GA4_KEY as SCHEMA_TO_GA4_COMMON_MAP };
export { SCHEMA_ITEM_TO_DATA_KEY as ITEMS_TO_PR_MAP };

/**
 * Find actual value for a schema parameter
 */
export function findActualParamValue(schemaParamName, eventParams, commonParams) {
  if (eventParams[schemaParamName] !== undefined) {
    const val = eventParams[schemaParamName];
    return { value: val.value !== undefined ? val.value : val, source: 'event' };
  }

  const ga4Key = SCHEMA_PARAM_TO_GA4_KEY[schemaParamName];
  if (ga4Key && commonParams[ga4Key] !== undefined) {
    return { value: commonParams[ga4Key], source: 'common' };
  }

  if (commonParams[schemaParamName] !== undefined) {
    return { value: commonParams[schemaParamName], source: 'common' };
  }

  return null;
}

/**
 * Get product field value using ITEMS_TO_PR_MAP
 */
export function getProductFieldValue(product, schemaProp) {
  const mapping = SCHEMA_ITEM_TO_DATA_KEY[schemaProp];

  if (Array.isArray(mapping)) {
    for (const fieldName of mapping) {
      if (product[fieldName] !== undefined) {
        return product[fieldName];
      }
    }
  } else if (mapping && product[mapping] !== undefined) {
    return product[mapping];
  }

  if (product[schemaProp] !== undefined) {
    return product[schemaProp];
  }

  return undefined;
}

/**
 * Analyze parameters against schema
 */
export function analyzeParams(schemaParams, actualParams, ga4Common, excludeFromExtra = new Set(), paramSettings = {}) {
  const params = [];
  let collected = 0;
  const extra = [];

  schemaParams.forEach(sp => {
    const found = findActualParamValue(sp.name, actualParams, ga4Common);
    const savedStatus = paramSettings[sp.name]?.status || null;

    if (found && found.value !== null && found.value !== undefined && found.value !== '') {
      params.push({
        name: sp.name,
        value: found.value,
        expected: sp.value,
        status: 'present',
        paramStatus: savedStatus,
        variableTrace: sp.variableTrace || null
      });
      collected++;
    } else {
      params.push({
        name: sp.name,
        value: '',
        expected: sp.value,
        status: 'missing',
        paramStatus: savedStatus,
        variableTrace: sp.variableTrace || null
      });
    }
  });

  const schemaNames = new Set(schemaParams.map(p => p.name));
  Object.keys(actualParams).forEach(key => {
    if (!schemaNames.has(key) && !excludeFromExtra.has(key)) {
      const val = actualParams[key];
      extra.push({ name: key, value: val.value !== undefined ? val.value : val });
    }
  });

  return { params, collected, total: schemaParams.length, extra };
}

/**
 * Analyze items against schema
 */
export function analyzeItems(itemsSchema, products, paramSettings = {}) {
  const productEntries = Object.entries(products);
  let collected = 0;
  let total = 0;

  if (!itemsSchema || itemsSchema.length === 0) {
    return { collected: 0, total: 0, products: [], schema: [] };
  }

  const normalizedSchema = itemsSchema.map(item => {
    if (typeof item === 'string') {
      return { name: item, source: null, sourceDescription: null, variableTrace: null };
    }
    return item;
  });

  const analyzedProducts = productEntries.map(([idx, product]) => {
    const props = [];
    let productCollected = 0;

    normalizedSchema.forEach(schemaProp => {
      const propName = schemaProp.name;
      const foundValue = getProductFieldValue(product, propName);
      const savedStatus = paramSettings[propName]?.status || null;

      if (foundValue !== undefined && foundValue !== null && foundValue !== '') {
        props.push({
          name: propName,
          value: foundValue,
          status: 'present',
          paramStatus: savedStatus,
          source: schemaProp.source,
          sourceDescription: schemaProp.sourceDescription,
          variableTrace: schemaProp.variableTrace,
          itemsVariable: schemaProp.itemsVariable
        });
        productCollected++;
      } else {
        props.push({
          name: propName,
          value: '',
          status: 'missing',
          paramStatus: savedStatus,
          source: schemaProp.source,
          sourceDescription: schemaProp.sourceDescription,
          variableTrace: schemaProp.variableTrace,
          itemsVariable: schemaProp.itemsVariable
        });
      }
    });

    collected += productCollected;
    total += normalizedSchema.length;

    return { idx, props, collected: productCollected, total: normalizedSchema.length };
  });

  if (productEntries.length === 0 && normalizedSchema.length > 0) {
    total = normalizedSchema.length;
  }

  return { collected, total, products: analyzedProducts, schema: normalizedSchema };
}

/**
 * Get adjusted counts for display
 */
export function getAdjustedCounts(results) {
  let collected = 0;
  let total = 0;
  let errors = 0;

  results.params.forEach(p => {
    if (p.paramStatus === 'excluded') {
      return;
    }
    total++;
    if (p.status === 'present') {
      collected++;
    } else if (p.paramStatus !== 'optional') {
      errors++;
    }
  });

  return { collected, total, hasErrors: errors > 0 };
}

/**
 * Get adjusted counts for items
 */
export function getAdjustedItemsCounts(itemsResults) {
  if (!itemsResults.products || itemsResults.products.length === 0) {
    return { collected: 0, total: itemsResults.schema?.length || 0, hasErrors: itemsResults.schema?.length > 0 };
  }

  let collected = 0;
  let total = 0;
  let errors = 0;

  itemsResults.products.forEach(product => {
    product.props.forEach(p => {
      if (p.paramStatus === 'excluded') {
        return;
      }
      total++;
      if (p.status === 'present') {
        collected++;
      } else if (p.paramStatus !== 'optional') {
        errors++;
      }
    });
  });

  return { collected, total, hasErrors: errors > 0 };
}
