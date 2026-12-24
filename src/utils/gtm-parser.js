/**
 * GTM JSON Parser
 * Dynamically extracts GA4 event schemas from Google Tag Manager container exports
 */

import {
  GA4_STANDARD_ITEM_FIELDS,
  PROMOTION_EVENTS,
  GA4_STANDARD_PROMOTION_FIELDS
} from './ga4-constants.js';

// GTM Built-in Variables List
const GTM_BUILTIN_VARIABLES = new Set([
  'Page Hostname', 'Page Path', 'Page URL', 'Referrer',
  'Event', 'Click Element', 'Click Classes', 'Click ID', 'Click Target', 'Click URL', 'Click Text',
  'Debug Mode', 'Container ID', 'Container Version', 'Random Number',
  'HTML ID', 'Form Element', 'Form Classes', 'Form ID', 'Form Target', 'Form URL', 'Form Text',
  'Scroll Depth Threshold', 'Scroll Depth Units', 'Scroll Direction',
  'Video Provider', 'Video URL', 'Video Title', 'Video Duration', 'Video Current Time',
  'Video Percent', 'Video Visible', 'Video Status', 'Element Visibility'
]);

// Variable Type Labels
const VARIABLE_TYPE_LABELS = {
  'jsm': 'JavaScript',
  'v': 'DataLayer 변수',
  'remm': 'RegEx 테이블',
  'smm': 'Lookup 테이블',
  'gtes': 'Event Settings',
  'c': '상수',
  'aev': 'Auto-Event 변수',
  'k': '쿠키 변수',
  'f': 'First Party 쿠키',
  'j': 'JavaScript 변수',
  'jsm': 'Custom JS',
  'd': 'DOM Element',
  'u': 'URL 변수',
  'gas': 'GA Settings',
  'uv': '사용자 정의 변수',
  'gtcs': 'Container 변수',
  'builtin': '내장 변수',
  'unknown': '알 수 없음'
};

/**
 * Parse GTM container JSON and extract GA4 schemas
 * @param {Object} jsonData - Raw GTM JSON data
 * @returns {Object} Parsed schema object
 */
export function parseGTMContainer(jsonData) {
  const container = jsonData.containerVersion;
  if (!container) {
    throw new Error('Invalid GTM JSON: missing containerVersion');
  }

  // Build variable map: variable name -> variable definition
  const variablesList = container.variable || [];
  const variables = buildVariableMap(variablesList);

  // Build dependency graph for variable tracing
  const variableGraph = buildDependencyGraph(variablesList);

  // Find GA4 tags (type: gaawe) and Google Tags (type: googtag)
  const allTags = container.tag || [];
  const ga4Tags = allTags.filter(tag =>
    tag.type === 'gaawe' || tag.type === 'googtag'
  );

  // Build variable-to-tags mapping (which tags use which variables)
  const variableUsageMap = buildVariableUsageMap(allTags, variableGraph);

  // Add tag usage info to variableGraph nodes
  variableGraph.nodes.forEach((node, varName) => {
    node.usedInTags = variableUsageMap.get(varName) || [];
  });

  // Extract common parameters from Event Settings Variable
  let commonParameters = [];
  const eventSettingsVarName = findEventSettingsVariable(ga4Tags, variables);
  if (eventSettingsVarName) {
    commonParameters = extractCommonParameters(eventSettingsVarName, variables, variableGraph);
  }

  // Extract events from each GA4 tag
  const events = ga4Tags.map(tag => {
    const eventName = extractEventName(tag);
    const parameters = extractEventParameters(tag, variableGraph);
    const itemsSchema = extractItemsSchema(parameters, variables, variableGraph);
    const measurementId = extractMeasurementId(tag, variables);

    return {
      tagName: tag.name,
      tagType: tag.type, // 'gaawe' or 'googtag'
      eventName,
      parameters,
      itemsSchema,
      measurementId
    };
  });

  // Apply promotion fallback for pass-through jsm patterns that yield empty
  // itemsSchema (e.g. AIBC `JS - View Promotion DataLayer` returns dlVar as-is).
  applyPromotionFallback(events);

  return {
    containerName: container.container?.name || jsonData.containerVersion?.name || 'Unknown',
    containerId: container.container?.publicId || container.containerId || '',
    exportTime: jsonData.exportTime || new Date().toISOString(),
    commonParameters,
    events,
    variableGraph  // Include for runtime variable tracing
  };
}

/**
 * Build a map of which tags use which variables
 * @param {Array} tags - All GTM tags
 * @param {Object} variableGraph - Variable dependency graph
 * @returns {Map} Variable name -> Array of tag info
 */
function buildVariableUsageMap(tags, variableGraph) {
  const usageMap = new Map();

  tags.forEach(tag => {
    // Extract all variable references from tag
    const tagJson = JSON.stringify(tag);
    const varRefs = extractVariableReferences(tagJson);

    varRefs.forEach(varName => {
      if (!usageMap.has(varName)) {
        usageMap.set(varName, []);
      }
      usageMap.get(varName).push({
        tagName: tag.name,
        tagType: tag.type,
        eventName: extractEventNameFromTag(tag)
      });

      // Also mark dependent variables as used by this tag
      const deps = getAllDependencies(varName, variableGraph);
      deps.forEach(depName => {
        if (!usageMap.has(depName)) {
          usageMap.set(depName, []);
        }
        // Avoid duplicates
        const existing = usageMap.get(depName);
        if (!existing.some(t => t.tagName === tag.name)) {
          existing.push({
            tagName: tag.name,
            tagType: tag.type,
            eventName: extractEventNameFromTag(tag),
            indirect: true // This variable is used indirectly
          });
        }
      });
    });
  });

  return usageMap;
}

/**
 * Get all dependencies of a variable recursively
 */
function getAllDependencies(varName, graph, visited = new Set()) {
  if (visited.has(varName)) return [];
  visited.add(varName);

  const node = graph.nodes.get(varName);
  if (!node) return [];

  const deps = [];
  (node.dependencies || []).forEach(depName => {
    deps.push(depName);
    deps.push(...getAllDependencies(depName, graph, visited));
  });

  return deps;
}

/**
 * Extract event name from tag for usage display
 */
function extractEventNameFromTag(tag) {
  const params = tag.parameter || [];
  const eventNameParam = params.find(p => p.key === 'eventName');
  if (eventNameParam?.value) {
    return eventNameParam.value;
  }
  // For googtag, check if it's a config tag
  if (tag.type === 'googtag') {
    const tagType = params.find(p => p.key === 'tagTypeOption');
    return tagType?.value === 'TAG_TYPE_CONFIG_ONLY' ? '[config]' : '[event]';
  }
  return null;
}

/**
 * Build a map of variable names to their definitions
 * @param {Array} variables - GTM variables array
 * @returns {Map} Variable name -> definition map
 */
function buildVariableMap(variables) {
  const map = new Map();

  variables.forEach(v => {
    // Store by both name and formatted name ({{name}})
    map.set(v.name, v);
    map.set(`{{${v.name}}}`, v);
  });

  return map;
}

/**
 * Find the Event Settings Variable used by GA4 tags
 * @param {Array} ga4Tags - GA4 tags
 * @param {Map} variables - Variable map
 * @returns {string|null} Event Settings variable name
 */
function findEventSettingsVariable(ga4Tags, variables) {
  for (const tag of ga4Tags) {
    const params = tag.parameter || [];
    const settingsParam = params.find(p => p.key === 'eventSettingsVariable');
    if (settingsParam && settingsParam.value) {
      return settingsParam.value;
    }
  }
  return null;
}

/**
 * Extract common parameters from Event Settings Variable
 * @param {string} varName - Variable name (e.g., "{{GT - Event Settings}}")
 * @param {Map} variables - Variable map
 * @param {Object} variableGraph - Dependency graph for variable tracing
 * @returns {Array} Common parameters
 */
function extractCommonParameters(varName, variables, variableGraph = null) {
  const settingsVar = variables.get(varName);
  if (!settingsVar || settingsVar.type !== 'gtes') {
    return [];
  }

  const params = [];
  const paramsList = settingsVar.parameter || [];

  // Find eventSettingsTable in the gtes variable
  const settingsTable = paramsList.find(p => p.key === 'eventSettingsTable');
  if (settingsTable && settingsTable.list) {
    settingsTable.list.forEach(item => {
      const paramMap = item.map || [];
      const nameEntry = paramMap.find(m => m.key === 'parameter');
      const valueEntry = paramMap.find(m => m.key === 'parameterValue');

      if (nameEntry) {
        const paramValue = valueEntry?.value || '';
        const isVar = isVariableReference(paramValue);
        params.push({
          name: nameEntry.value,
          value: paramValue,
          type: isVar ? 'variable' : 'static',
          variableTrace: isVar && variableGraph ? getVariableTraceInternal(paramValue, variableGraph) : null
        });
      }
    });
  }

  return params;
}

/**
 * Internal helper to get variable trace (used before export functions are available)
 */
function getVariableTraceInternal(paramValue, graph) {
  if (!isVariableReference(paramValue)) return null;
  if (!graph) return null;
  const varName = paramValue.replace(/^\{\{|\}\}$/g, '');
  return traceVariableDependenciesInternal(varName, graph, new Set());
}

/**
 * Internal helper to trace dependencies (used before export functions are available)
 */
function traceVariableDependenciesInternal(varName, graph, visited) {
  const chain = [];

  if (visited.has(varName)) {
    return [{
      name: varName,
      type: 'cycle',
      typeLabel: '순환 참조',
      description: `순환 의존성: ${varName}`,
      dependencies: [],
      meta: {}
    }];
  }
  visited.add(varName);

  const node = graph.nodes.get(varName);
  if (!node) {
    return [{
      name: varName,
      type: 'unknown',
      typeLabel: '알 수 없음',
      description: `컨테이너에 없는 변수`,
      dependencies: [],
      meta: {}
    }];
  }

  chain.push(node);
  node.dependencies.forEach(depName => {
    chain.push(...traceVariableDependenciesInternal(depName, graph, new Set(visited)));
  });

  return chain;
}

/**
 * Extract event name from GA4 tag
 * @param {Object} tag - GA4 tag object
 * @returns {string} Event name
 */
function extractEventName(tag) {
  const params = tag.parameter || [];

  // For googtag (Google Tag / Config), default event is page_view
  if (tag.type === 'googtag') {
    const eventNameParam = params.find(p => p.key === 'eventName');
    return eventNameParam?.value || 'page_view';
  }

  // For gaawe (GA4 Event)
  const eventNameParam = params.find(p => p.key === 'eventName');
  return eventNameParam?.value || '';
}

/**
 * Extract event-specific parameters from GA4 tag
 * @param {Object} tag - GA4 tag object
 * @param {Object} variableGraph - Dependency graph for variable tracing
 * @returns {Array} Event parameters
 */
function extractEventParameters(tag, variableGraph = null) {
  const params = [];
  const tagParams = tag.parameter || [];

  // Helper to create parameter object with optional variableTrace
  const createParam = (name, value, type, extra = {}) => {
    const isVar = isVariableReference(value);
    return {
      name,
      value,
      type: type || (isVar ? 'variable' : 'static'),
      variableTrace: isVar && variableGraph ? getVariableTraceInternal(value, variableGraph) : null,
      ...extra
    };
  };

  // For googtag (Google Tag / Config), check configSettingsTable
  if (tag.type === 'googtag') {
    const configTable = tagParams.find(p => p.key === 'configSettingsTable');
    if (configTable && configTable.list) {
      configTable.list.forEach(item => {
        const paramMap = item.map || [];
        const nameEntry = paramMap.find(m => m.key === 'parameter');
        const valueEntry = paramMap.find(m => m.key === 'parameterValue');

        if (nameEntry) {
          params.push(createParam(nameEntry.value, valueEntry?.value || ''));
        }
      });
    }
  }

  // Find eventSettingsTable (for both gaawe and googtag)
  const settingsTable = tagParams.find(p => p.key === 'eventSettingsTable');
  if (settingsTable && settingsTable.list) {
    settingsTable.list.forEach(item => {
      const paramMap = item.map || [];
      const nameEntry = paramMap.find(m => m.key === 'parameter');
      const valueEntry = paramMap.find(m => m.key === 'parameterValue');

      if (nameEntry) {
        params.push(createParam(nameEntry.value, valueEntry?.value || ''));
      }
    });
  }

  // Check for sendEcommerceData flag
  const ecommerceParam = tagParams.find(p => p.key === 'sendEcommerceData');
  if (ecommerceParam?.value === 'true') {
    // Find getEcommerceDataFrom parameter
    const ecommerceSource = tagParams.find(p => p.key === 'getEcommerceDataFrom');
    params.push({
      name: 'ecommerce',
      value: ecommerceSource?.value || 'dataLayer',
      type: 'ecommerce',
      variableTrace: null
    });
  }

  // Check for userProperties
  const userPropsTable = tagParams.find(p => p.key === 'userProperties');
  if (userPropsTable && userPropsTable.list) {
    userPropsTable.list.forEach(item => {
      const propMap = item.map || [];
      const nameEntry = propMap.find(m => m.key === 'name');
      const valueEntry = propMap.find(m => m.key === 'value');

      if (nameEntry) {
        params.push(createParam(
          `user_property:${nameEntry.value}`,
          valueEntry?.value || '',
          null,
          { isUserProperty: true }
        ));
      }
    });
  }

  return params;
}

/**
 * Extract items schema from parameters and variables
 * Now returns enhanced schema with source mapping and variableTrace
 * @param {Array} params - Event parameters
 * @param {Map} variables - Variable map
 * @param {Object} variableGraph - Dependency graph for variable tracing
 * @returns {Array|null} Items schema with property mappings
 */
function extractItemsSchema(params, variables, variableGraph = null) {
  // Find items parameter
  const itemsParam = params.find(p => p.name === 'items');

  // If no explicit items param, check for sendEcommerceData (ecommerce parameter)
  if (!itemsParam) {
    const ecommerceParam = params.find(p => p.name === 'ecommerce' && p.type === 'ecommerce');
    if (ecommerceParam) {
      // sendEcommerceData: true → items come from dataLayer.ecommerce.items
      // Return standard GA4 ecommerce item fields as default schema
      return GA4_STANDARD_ITEM_FIELDS.map(field => ({
        name: field,
        source: `ecommerce.items[].${field}`,
        sourceDescription: `dataLayer.ecommerce.items[].${field}`,
        variableTrace: null,
        itemsVariable: null
      }));
    }
    return null;
  }

  // If items value is a variable reference, try to parse the JS code
  if (isVariableReference(itemsParam.value)) {
    const varName = itemsParam.value;
    const jsVar = variables.get(varName);

    if (jsVar && jsVar.type === 'jsm') {
      // Find the javascript parameter
      const jsParam = (jsVar.parameter || []).find(p => p.key === 'javascript');
      if (jsParam && jsParam.value) {
        const jsCode = jsParam.value;

        // Extract property mappings with source info
        const mappings = parseJSItemPropertyMappings(jsCode);

        // Find the main data source variable (the one used in forEach/map or assigned to itemList)
        const mainDataSource = findItemsDataSource(jsCode);

        // Build enhanced items schema with variableTrace
        return mappings.map(mapping => {
          // Try to trace the source
          let variableTrace = null;
          let sourceDescription = mapping.source;

          // If we found a data source variable, trace it
          if (mainDataSource && variableGraph) {
            variableTrace = getVariableTraceInternal(
              `{{${mainDataSource}}}`,
              variableGraph
            );

            // Enhance source description
            if (mapping.source.startsWith('item.') || mapping.source.startsWith('product.')) {
              const field = mapping.source.split('.')[1];
              sourceDescription = `{{${mainDataSource}}}.${field}`;
            }
          }

          return {
            name: mapping.property,
            source: mapping.source,
            sourceDescription,
            variableTrace,
            itemsVariable: varName.replace(/^\{\{|\}\}$/g, '')
          };
        });
      }
    }
  }

  return null;
}

// GA4_STANDARD_ITEM_FIELDS imported from ga4-constants.js

/**
 * Find the main data source variable in items JavaScript code
 * Looks for patterns like: var itemList = {{DL - Product Info}}
 * or: {{DL - Product Info}}.forEach
 * @param {string} jsCode - JavaScript code
 * @returns {string|null} Variable name (without {{ }})
 */
function findItemsDataSource(jsCode) {
  // Pattern 1: var itemList = {{Variable Name}}
  // or: var products = {{Variable Name}}
  // or: item = {{Variable Name}} (common in single item events)
  const assignPattern = /(?:var\s+)?(?:itemList|items|products|productList|data|list|item|product)\s*=\s*\{\{([^}]+)\}\}/i;
  const assignMatch = jsCode.match(assignPattern);
  if (assignMatch) {
    return assignMatch[1].trim();
  }

  // Pattern 2: {{Variable Name}}.forEach or {{Variable Name}}.map
  const forEachPattern = /\{\{([^}]+)\}\}\.(?:forEach|map|filter)/i;
  const forEachMatch = jsCode.match(forEachPattern);
  if (forEachMatch) {
    return forEachMatch[1].trim();
  }

  // Pattern 3: {{Variable Name}}.length (often used in conditions)
  // But only if it's used with iteration-related patterns
  const lengthPattern = /\{\{([^}]+)\}\}\.length\s*[><=]/i;
  const lengthMatch = jsCode.match(lengthPattern);
  if (lengthMatch) {
    // Verify this variable is also used elsewhere (not just in condition)
    const varName = lengthMatch[1].trim();
    // Check if it's also assigned or iterated
    if (jsCode.includes(`= {{${varName}}}`) || jsCode.includes(`{{${varName}}}.forEach`)) {
      return varName;
    }
  }

  // Pattern 4: Find DL (DataLayer) or Product-related variables
  // These are most likely to be the data source
  const dlPattern = /\{\{(DL[^}]+|.*Product[^}]*|.*Item[^}]*)\}\}/i;
  const dlMatch = jsCode.match(dlPattern);
  if (dlMatch) {
    return dlMatch[1].trim();
  }

  // Fallback: Get all variable references and find one that's likely a data source
  const allRefs = extractVariableReferences(jsCode);
  // Filter out common non-data variables like Event, Page URL, etc.
  const dataVars = allRefs.filter(v =>
    !['Event', 'Page URL', 'Page Hostname', 'Page Path', 'Referrer', 'Click Element',
      'Click Classes', 'Click ID', 'Click URL', 'Click Text', 'Debug Mode'].includes(v)
  );

  return dataVars.length > 0 ? dataVars[0] : null;
}

/**
 * Parse JavaScript code to extract item property mappings
 * Returns both property names and their source expressions
 * @param {string} jsCode - JavaScript code
 * @returns {Array} Array of {property, source} objects
 */
function parseJSItemPropertyMappings(jsCode) {
  const mappings = [];
  const seenProperties = new Set();

  // Helper to add mapping without duplicates
  const addMapping = (property, source) => {
    if (!seenProperties.has(property)) {
      seenProperties.add(property);
      // Clean up the source expression
      let cleanSource = (source || 'unknown').trim();
      // Remove trailing semicolons, commas
      cleanSource = cleanSource.replace(/[;,]+$/, '');
      // Remove ternary expressions (keep only the main part before ?)
      if (cleanSource.includes('?')) {
        cleanSource = cleanSource.split('?')[0].trim();
      }
      // Keep only the main expression (e.g., item.code, not complex expressions)
      if (cleanSource.match(/^[\w.[\]'"]+$/)) {
        // Simple property access - keep as is
      } else {
        // Complex expression - try to extract the main part
        const simpleMatch = cleanSource.match(/^([\w.]+)/);
        if (simpleMatch) {
          cleanSource = simpleMatch[1];
        }
      }
      mappings.push({ property, source: cleanSource });
    }
  };

  // Detect item object names dynamically from push patterns
  // e.g., items.push(uniqueObj) → uniqueObj, items.push(promoObj) → promoObj
  const itemObjNames = new Set(['itemObj', 'obj']);
  const pushPattern = /\.push\((\w+)\)/g;
  let match;
  while ((match = pushPattern.exec(jsCode)) !== null) {
    itemObjNames.add(match[1]);
  }
  // Also detect from = {} initialization followed by .prop assignments
  const initPattern = /var\s+(\w+)\s*=\s*\{\s*\}/g;
  while ((match = initPattern.exec(jsCode)) !== null) {
    const varName = match[1];
    // Only add if this variable has property assignments (not just any empty object)
    if (new RegExp(`${varName}\\.\\w+\\s*=`).test(jsCode)) {
      itemObjNames.add(varName);
    }
  }
  const namesPattern = Array.from(itemObjNames).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');

  // Pattern 1: obj.property = item.field (single line)
  // Dynamically matches detected item object names (itemObj, obj, promoObj, uniqueObj, etc.)
  const dotAssignPattern = new RegExp(`(?:${namesPattern})\\.(\\w+)\\s*=\\s*([^\\n;]+)`, 'g');
  while ((match = dotAssignPattern.exec(jsCode)) !== null) {
    const property = match[1];
    const source = match[2].trim();
    addMapping(property, source);
  }

  // Pattern 2: obj["property"] = value
  const bracketAssignPattern = new RegExp(`(?:${namesPattern})\\[["'](\\w+)["']\\]\\s*=\\s*([^\\n;]+)`, 'g');
  while ((match = bracketAssignPattern.exec(jsCode)) !== null) {
    const property = match[1];
    const source = match[2].trim();
    addMapping(property, source);
  }

  // Pattern 3: Object literal { key: value }
  const objectPattern = /return\s*\{([^}]+)\}/gi;
  while ((match = objectPattern.exec(jsCode)) !== null) {
    const objContent = match[1];
    // Match key: value pairs
    const pairPattern = /(\w+)\s*:\s*([^,}\n]+)/g;
    let pairMatch;
    while ((pairMatch = pairPattern.exec(objContent)) !== null) {
      const property = pairMatch[1];
      const source = pairMatch[2].trim();
      addMapping(property, source);
    }
  }

  // Pattern 4: Standard GA4 item properties if found in code (fallback)
  const ga4ItemProps = [
    'item_id', 'item_name', 'item_brand', 'item_category',
    'item_category2', 'item_category3', 'item_category4', 'item_category5',
    'item_variant', 'item_list_name', 'item_list_id',
    'price', 'quantity', 'discount', 'index', 'coupon', 'affiliation',
    'currency', 'location_id',
    'promotion_id', 'promotion_name', 'creative_name', 'creative_slot'
  ];

  ga4ItemProps.forEach(prop => {
    if (jsCode.includes(prop) && !seenProperties.has(prop)) {
      // Try to find the source for this property
      const propPattern = new RegExp(`${prop}\\s*[=:]\\s*([^;,}\\n]+)`, 'i');
      const propMatch = jsCode.match(propPattern);
      if (propMatch) {
        addMapping(prop, propMatch[1].trim());
      } else {
        addMapping(prop, 'unknown');
      }
    }
  });

  return mappings;
}

/**
 * Legacy function for backward compatibility
 * Returns just property names (used by some comparison functions)
 * @param {string} jsCode - JavaScript code
 * @returns {Array} Property names
 */
function parseJSObjectProperties(jsCode) {
  return parseJSItemPropertyMappings(jsCode).map(m => m.property);
}

/**
 * Extract measurement ID from GA4 tag
 * @param {Object} tag - GA4 tag object
 * @param {Map} variables - Variable map
 * @returns {string} Measurement ID
 */
function extractMeasurementId(tag, variables) {
  const params = tag.parameter || [];

  // Check for measurementId parameter
  const midParam = params.find(p => p.key === 'measurementId');
  if (midParam && midParam.value) {
    if (isVariableReference(midParam.value)) {
      // Try to resolve the variable
      const v = variables.get(midParam.value);
      if (v && v.type === 'c') { // Constant variable
        const valueParam = (v.parameter || []).find(p => p.key === 'value');
        return valueParam?.value || midParam.value;
      }
      return midParam.value; // Return the variable reference
    }
    return midParam.value;
  }

  // Check for measurementIdOverride
  const overrideParam = params.find(p => p.key === 'measurementIdOverride');
  if (overrideParam && overrideParam.value) {
    return overrideParam.value;
  }

  // Check for tagId (used in some GTM configurations)
  const tagIdParam = params.find(p => p.key === 'tagId');
  if (tagIdParam && tagIdParam.value) {
    return tagIdParam.value;
  }

  return '';
}

/**
 * Check if a value is a GTM variable reference
 * @param {string} value - Value to check
 * @returns {boolean} True if variable reference
 */
function isVariableReference(value) {
  return typeof value === 'string' && value.startsWith('{{') && value.endsWith('}}');
}

/**
 * Compare captured event with schema
 * @param {Object} capturedEvent - Captured GA4 event data
 * @param {Object} schema - Schema object from parseGTMContainer
 * @returns {Object} Comparison result
 */
export function compareWithSchema(capturedEvent, schema) {
  if (!schema || !schema.events) {
    return { matched: false, reason: 'No schema loaded' };
  }

  // Find matching event schema
  const eventSchema = schema.events.find(e =>
    e.eventName === capturedEvent.eventName ||
    e.eventName === capturedEvent.name
  );

  if (!eventSchema) {
    return {
      matched: false,
      reason: 'Event not found in schema',
      eventName: capturedEvent.eventName || capturedEvent.name
    };
  }

  // Combine common parameters with event parameters
  const expectedParams = [
    ...schema.commonParameters,
    ...eventSchema.parameters.filter(p => !p.isUserProperty)
  ];

  const expectedUserProps = eventSchema.parameters.filter(p => p.isUserProperty);

  // Get actual parameters from captured event
  const actualParams = capturedEvent.params || capturedEvent.parameters || {};
  const actualUserProps = capturedEvent.userProperties || {};

  // Find missing and extra parameters
  const missing = [];
  const present = [];
  const extra = [];

  expectedParams.forEach(ep => {
    const paramName = ep.name;
    const actualValue = actualParams[paramName];

    if (actualValue !== undefined) {
      present.push({
        name: paramName,
        expected: ep.value,
        actual: actualValue,
        type: ep.type
      });
    } else {
      missing.push({
        name: paramName,
        expected: ep.value,
        type: ep.type
      });
    }
  });

  // Check for extra parameters (not in schema)
  Object.keys(actualParams).forEach(key => {
    const isExpected = expectedParams.some(ep => ep.name === key);
    if (!isExpected) {
      extra.push({
        name: key,
        value: actualParams[key]
      });
    }
  });

  // Items comparison
  let itemsComparison = null;
  if (eventSchema.itemsSchema && eventSchema.itemsSchema.length > 0) {
    const actualItems = capturedEvent.items || [];
    itemsComparison = compareItems(actualItems, eventSchema.itemsSchema);
  }

  return {
    matched: true,
    tagName: eventSchema.tagName,
    eventName: eventSchema.eventName,
    expectedParams,
    actualParams,
    present,
    missing,
    extra,
    itemsComparison,
    missingCount: missing.length,
    extraCount: extra.length
  };
}

/**
 * Compare captured items with schema
 * @param {Array} actualItems - Captured items array
 * @param {Array} expectedSchema - Expected item properties
 * @returns {Object} Items comparison result
 */
function compareItems(actualItems, expectedSchema) {
  if (!actualItems || actualItems.length === 0) {
    return {
      hasItems: false,
      expectedProperties: expectedSchema,
      items: []
    };
  }

  const itemResults = actualItems.map((item, index) => {
    const present = [];
    const missing = [];
    const extra = [];

    expectedSchema.forEach(prop => {
      if (item[prop] !== undefined) {
        present.push({ name: prop, value: item[prop] });
      } else {
        missing.push({ name: prop });
      }
    });

    Object.keys(item).forEach(key => {
      if (!expectedSchema.includes(key)) {
        extra.push({ name: key, value: item[key] });
      }
    });

    return {
      index,
      present,
      missing,
      extra,
      missingCount: missing.length,
      extraCount: extra.length
    };
  });

  return {
    hasItems: true,
    expectedProperties: expectedSchema,
    items: itemResults,
    totalItems: actualItems.length
  };
}

/**
 * Get schema summary for display
 * @param {Object} schema - Parsed schema
 * @returns {Object} Summary info
 */
export function getSchemaSummary(schema) {
  if (!schema) {
    return null;
  }

  return {
    containerName: schema.containerName,
    containerId: schema.containerId,
    exportTime: schema.exportTime,
    commonParameterCount: schema.commonParameters.length,
    eventCount: schema.events.length,
    events: schema.events.map(e => ({
      tagName: e.tagName,
      eventName: e.eventName,
      parameterCount: e.parameters.length,
      hasItemsSchema: e.itemsSchema && e.itemsSchema.length > 0,
      itemsPropertyCount: e.itemsSchema?.length || 0
    }))
  };
}

/**
 * Apply promotion fallback in-place to an array of parsed events.
 *
 * For promotion-family events (view_promotion / select_promotion / etc.),
 * when extractItemsSchema returned null or [] because the items jsm variable
 * is a pass-through pattern (returns a dataLayer array as-is rather than
 * constructing object literals), populate itemsSchema with the GA4 standard
 * promotion fields so the items panel can still display expected fields.
 *
 * Idempotent: safe to call multiple times on the same events array.
 * Used both at parse time (parseGTMContainer) and at load time (schema-tab.js)
 * so existing cached schemas in chrome.storage upgrade without re-upload.
 *
 * @param {Array} events - Array of event schema objects (mutated in place)
 * @returns {number} Number of events that received the fallback
 */
export function applyPromotionFallback(events) {
  if (!Array.isArray(events)) return 0;

  let applied = 0;
  events.forEach(event => {
    if (!event || !PROMOTION_EVENTS.includes(event.eventName)) return;
    if (event.itemsSchema && event.itemsSchema.length > 0) return;

    event.itemsSchema = GA4_STANDARD_PROMOTION_FIELDS.map(field => ({
      name: field,
      source: `promotion item[].${field}`,
      sourceDescription: 'GA4 표준 promotion 필드 (fallback)',
      variableTrace: null,
      itemsVariable: null,
      isFallback: true
    }));
    applied++;
  });
  return applied;
}

/**
 * Get aggregated event schema from all tags with the same eventName
 * @param {string} eventName - Event name to search
 * @param {Object} schema - Parsed schema from parseGTMContainer
 * @returns {Object|null} Aggregated event schema
 */
export function getAggregatedEventSchema(eventName, schema) {
  if (!schema || !schema.events) return null;

  const matchingEvents = schema.events.filter(e => e.eventName === eventName);
  if (matchingEvents.length === 0) return null;

  // Aggregate parameters (deduplicate by name)
  const paramMap = new Map();
  matchingEvents.forEach(event => {
    (event.parameters || []).forEach(p => {
      if (!paramMap.has(p.name)) {
        paramMap.set(p.name, p);
      }
    });
  });

  // Aggregate itemsSchema (deduplicate by name)
  const itemsMap = new Map();
  matchingEvents.forEach(event => {
    (event.itemsSchema || []).forEach(item => {
      const name = typeof item === 'string' ? item : item.name;
      if (!itemsMap.has(name)) {
        itemsMap.set(name, item);
      }
    });
  });

  return {
    eventName,
    tagNames: matchingEvents.map(e => e.tagName),
    tagCount: matchingEvents.length,
    parameters: Array.from(paramMap.values()),
    itemsSchema: Array.from(itemsMap.values()),
    measurementId: matchingEvents[0].measurementId
  };
}

// ============================================================
// Variable Dependency Tracing Functions
// ============================================================

/**
 * Extract {{varName}} references from text
 * @param {string} text - Text to search
 * @returns {Array} List of variable names found
 */
function extractVariableReferences(text) {
  if (!text || typeof text !== 'string') return [];
  const pattern = /\{\{([^}]+)\}\}/g;
  const matches = [];
  let match;
  while ((match = pattern.exec(text)) !== null) {
    matches.push(match[1].trim());
  }
  return [...new Set(matches)];
}

/**
 * Parse a single variable definition to extract dependency info
 * @param {Object} variable - GTM variable object
 * @returns {Object} Dependency information
 */
function parseVariableDependency(variable) {
  const params = variable.parameter || [];
  const dependencies = [];
  const meta = {};
  let description = '';

  switch (variable.type) {
    case 'jsm': {
      // Custom JavaScript Variable
      const jsParam = params.find(p => p.key === 'javascript');
      if (jsParam?.value) {
        dependencies.push(...extractVariableReferences(jsParam.value));
        // Store full code for popup display
        meta.fullCode = jsParam.value;
        // Keep code snippet for inline display (first 200 chars)
        meta.codeSnippet = jsParam.value.length > 200
          ? jsParam.value.substring(0, 200) + '...'
          : jsParam.value;
        // Detect global JavaScript variables (AP_*, window.*)
        const globalPattern = /(?:window\.)?AP_[A-Z_]+/g;
        const globals = [...new Set(jsParam.value.match(globalPattern) || [])];
        if (globals.length > 0) meta.jsGlobals = globals;
      }
      description = `JavaScript 실행${meta.jsGlobals ? `, 참조: ${meta.jsGlobals.join(', ')}` : ''}`;
      break;
    }
    case 'v': {
      // Data Layer Variable
      const nameParam = params.find(p => p.key === 'name');
      if (nameParam) {
        meta.dataLayerKey = nameParam.value;
        description = `dataLayer.${nameParam.value} 읽음`;
        // Also extract variable references from the data layer path
        dependencies.push(...extractVariableReferences(nameParam.value));
      }
      break;
    }
    case 'remm':
    case 'smm': {
      // RegEx Table or Lookup Table
      const inputParam = params.find(p => p.key === 'input');
      if (inputParam?.value) {
        dependencies.push(...extractVariableReferences(inputParam.value));
        meta.inputVariable = inputParam.value;
      }
      const defaultParam = params.find(p => p.key === 'defaultValue');
      if (defaultParam) meta.defaultValue = defaultParam.value;
      // Extract mapping table
      const mapParam = params.find(p => p.key === 'map');
      if (mapParam?.list) {
        meta.mappings = mapParam.list.map(item => {
          const keyEntry = (item.map || []).find(m => m.key === 'key');
          const valueEntry = (item.map || []).find(m => m.key === 'value');
          return { pattern: keyEntry?.value || '', output: valueEntry?.value || '' };
        });
      }
      description = variable.type === 'remm'
        ? `RegEx 매칭: ${meta.inputVariable || 'input'}`
        : `Lookup 테이블: ${meta.inputVariable || 'input'}`;
      break;
    }
    case 'c': {
      // Constant
      const valueParam = params.find(p => p.key === 'value');
      if (valueParam) {
        meta.constantValue = valueParam.value;
        description = `상수: "${valueParam.value}"`;
      }
      break;
    }
    case 'gtes': {
      // Event Settings Variable
      const settingsTable = params.find(p => p.key === 'eventSettingsTable');
      if (settingsTable?.list) {
        settingsTable.list.forEach(item => {
          const valueEntry = (item.map || []).find(m => m.key === 'parameterValue');
          if (valueEntry?.value) {
            dependencies.push(...extractVariableReferences(valueEntry.value));
          }
        });
      }
      description = 'Event Settings 변수';
      break;
    }
    case 'j': {
      // JavaScript Variable (global)
      const nameParam = params.find(p => p.key === 'name');
      if (nameParam) {
        meta.globalVarName = nameParam.value;
        description = `전역변수: ${nameParam.value}`;
      }
      break;
    }
    case 'k': {
      // Cookie
      const nameParam = params.find(p => p.key === 'name');
      if (nameParam) {
        meta.cookieName = nameParam.value;
        description = `쿠키: ${nameParam.value}`;
      }
      break;
    }
    case 'd': {
      // DOM Element
      const selectorParam = params.find(p => p.key === 'elementId') || params.find(p => p.key === 'selectorType');
      if (selectorParam) {
        meta.selector = selectorParam.value;
        description = `DOM 요소: ${selectorParam.value}`;
      }
      break;
    }
    case 'u': {
      // URL Variable
      const componentParam = params.find(p => p.key === 'component');
      if (componentParam) {
        meta.urlComponent = componentParam.value;
        description = `URL ${componentParam.value}`;
      }
      break;
    }
    default:
      description = `변수 타입: ${variable.type}`;
  }

  // Store raw variable config for full code popup
  meta.rawVariable = {
    name: variable.name,
    type: variable.type,
    parameter: variable.parameter
  };

  return {
    name: variable.name,
    type: variable.type,
    typeLabel: VARIABLE_TYPE_LABELS[variable.type] || variable.type,
    description,
    dependencies: dependencies.filter(d => d !== variable.name), // Exclude self-references
    meta
  };
}

/**
 * Build dependency graph from all variables
 * @param {Array} variables - GTM variables array
 * @returns {Object} Graph with nodes and edges
 */
export function buildDependencyGraph(variables) {
  const nodes = new Map();
  const edges = new Map();

  variables.forEach(v => {
    const dep = parseVariableDependency(v);
    nodes.set(v.name, dep);
    edges.set(v.name, dep.dependencies);
  });

  // Add built-in variable nodes
  GTM_BUILTIN_VARIABLES.forEach(name => {
    if (!nodes.has(name)) {
      nodes.set(name, {
        name,
        type: 'builtin',
        typeLabel: '내장 변수',
        description: `GTM 내장: ${name}`,
        dependencies: [],
        meta: {}
      });
      edges.set(name, []);
    }
  });

  return { nodes, edges };
}

/**
 * Trace full dependency chain for a variable
 * @param {string} varName - Variable name to trace
 * @param {Object} graph - Dependency graph from buildDependencyGraph
 * @param {Set} visited - Set of already visited nodes (for cycle detection)
 * @returns {Array} Chain of dependency nodes
 */
export function traceVariableDependencies(varName, graph, visited = new Set()) {
  const chain = [];

  // Cycle detection
  if (visited.has(varName)) {
    return [{
      name: varName,
      type: 'cycle',
      typeLabel: '순환 참조',
      description: `순환 의존성: ${varName}`,
      dependencies: [],
      meta: {}
    }];
  }
  visited.add(varName);

  const node = graph.nodes.get(varName);
  if (!node) {
    // Variable not found in container
    return [{
      name: varName,
      type: 'unknown',
      typeLabel: '알 수 없음',
      description: `컨테이너에 없는 변수`,
      dependencies: [],
      meta: {}
    }];
  }

  chain.push(node);

  // Recursively trace dependencies
  node.dependencies.forEach(depName => {
    chain.push(...traceVariableDependencies(depName, graph, new Set(visited)));
  });

  return chain;
}

/**
 * Get variable trace for a parameter value
 * @param {string} paramValue - Parameter value (e.g., "{{JS - Site Env}}")
 * @param {Object} graph - Dependency graph
 * @returns {Array|null} Trace chain or null if not a variable reference
 */
export function getVariableTrace(paramValue, graph) {
  if (!isVariableReference(paramValue)) return null;
  if (!graph) return null;
  const varName = paramValue.replace(/^\{\{|\}\}$/g, '');
  return traceVariableDependencies(varName, graph);
}
