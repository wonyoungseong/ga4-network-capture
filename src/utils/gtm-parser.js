/**
 * GTM JSON Parser
 * Dynamically extracts GA4 event schemas from Google Tag Manager container exports
 */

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
  const variables = buildVariableMap(container.variable || []);

  // Find GA4 tags (type: gaawe) and Google Tags (type: googtag)
  const ga4Tags = (container.tag || []).filter(tag =>
    tag.type === 'gaawe' || tag.type === 'googtag'
  );

  // Extract common parameters from Event Settings Variable
  let commonParameters = [];
  const eventSettingsVarName = findEventSettingsVariable(ga4Tags, variables);
  if (eventSettingsVarName) {
    commonParameters = extractCommonParameters(eventSettingsVarName, variables);
  }

  // Extract events from each GA4 tag
  const events = ga4Tags.map(tag => {
    const eventName = extractEventName(tag);
    const parameters = extractEventParameters(tag);
    const itemsSchema = extractItemsSchema(parameters, variables);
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

  return {
    containerName: container.container?.name || jsonData.containerVersion?.name || 'Unknown',
    containerId: container.container?.publicId || container.containerId || '',
    exportTime: jsonData.exportTime || new Date().toISOString(),
    commonParameters,
    events
  };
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
 * @returns {Array} Common parameters
 */
function extractCommonParameters(varName, variables) {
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
        params.push({
          name: nameEntry.value,
          value: valueEntry?.value || '',
          type: isVariableReference(valueEntry?.value) ? 'variable' : 'static'
        });
      }
    });
  }

  return params;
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
 * @returns {Array} Event parameters
 */
function extractEventParameters(tag) {
  const params = [];
  const tagParams = tag.parameter || [];

  // For googtag (Google Tag / Config), check configSettingsTable
  if (tag.type === 'googtag') {
    const configTable = tagParams.find(p => p.key === 'configSettingsTable');
    if (configTable && configTable.list) {
      configTable.list.forEach(item => {
        const paramMap = item.map || [];
        const nameEntry = paramMap.find(m => m.key === 'parameter');
        const valueEntry = paramMap.find(m => m.key === 'parameterValue');

        if (nameEntry) {
          params.push({
            name: nameEntry.value,
            value: valueEntry?.value || '',
            type: isVariableReference(valueEntry?.value) ? 'variable' : 'static'
          });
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
        params.push({
          name: nameEntry.value,
          value: valueEntry?.value || '',
          type: isVariableReference(valueEntry?.value) ? 'variable' : 'static'
        });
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
      type: 'ecommerce'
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
        params.push({
          name: `user_property:${nameEntry.value}`,
          value: valueEntry?.value || '',
          type: isVariableReference(valueEntry?.value) ? 'variable' : 'static',
          isUserProperty: true
        });
      }
    });
  }

  return params;
}

/**
 * Extract items schema from parameters and variables
 * @param {Array} params - Event parameters
 * @param {Map} variables - Variable map
 * @returns {Array|null} Items schema (property names)
 */
function extractItemsSchema(params, variables) {
  // Find items parameter
  const itemsParam = params.find(p => p.name === 'items');
  if (!itemsParam) {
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
        return parseJSObjectProperties(jsParam.value);
      }
    }
  }

  return null;
}

/**
 * Parse JavaScript code to extract object properties
 * Supports multiple patterns:
 * - itemObj.property = value
 * - itemObj["property"] = value
 * - { property: value }
 * @param {string} jsCode - JavaScript code
 * @returns {Array} Property names
 */
function parseJSObjectProperties(jsCode) {
  const properties = new Set();

  // Pattern 1: itemObj.property = (or similar patterns)
  const dotPattern = /(?:itemObj|item|obj|product)\.(\w+)\s*=/gi;
  let match;
  while ((match = dotPattern.exec(jsCode)) !== null) {
    properties.add(match[1]);
  }

  // Pattern 2: itemObj["property"] = or itemObj['property'] =
  const bracketPattern = /(?:itemObj|item|obj|product)\[["'](\w+)["']\]\s*=/gi;
  while ((match = bracketPattern.exec(jsCode)) !== null) {
    properties.add(match[1]);
  }

  // Pattern 3: Object literal { key: value } - for return statements
  const objectPattern = /return\s*\{([^}]+)\}/gi;
  while ((match = objectPattern.exec(jsCode)) !== null) {
    const objContent = match[1];
    const keyPattern = /(\w+)\s*:/g;
    let keyMatch;
    while ((keyMatch = keyPattern.exec(objContent)) !== null) {
      properties.add(keyMatch[1]);
    }
  }

  // Pattern 4: Standard GA4 item properties if found in code
  const ga4ItemProps = [
    'item_id', 'item_name', 'item_brand', 'item_category',
    'item_category2', 'item_category3', 'item_category4', 'item_category5',
    'item_variant', 'item_list_name', 'item_list_id',
    'price', 'quantity', 'discount', 'index', 'coupon', 'affiliation',
    'currency', 'location_id'
  ];

  ga4ItemProps.forEach(prop => {
    if (jsCode.includes(prop)) {
      properties.add(prop);
    }
  });

  return Array.from(properties);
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
