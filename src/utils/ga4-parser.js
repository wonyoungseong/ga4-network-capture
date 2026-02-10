/**
 * GA4 Parameter Definitions
 * Reference: https://www.thyngster.com/ga4-measurement-protocol-cheatsheet/
 * Based on Omnibug's GoogleAnalytics4Provider
 */

export const GA4_PARAMS = {
  // Core Parameters
  v: { name: 'Protocol Version', group: 'general' },
  tid: { name: 'Tracking ID', group: 'general' },
  gtm: { name: 'GTM Hash', group: 'general' },
  _p: { name: 'Page Load Hash', group: 'general' },
  cid: { name: 'Client ID', group: 'general' },
  uid: { name: 'User ID', group: 'general' },
  _s: { name: 'Hit Counter', group: 'general' },
  z: { name: 'Cache Buster', group: 'general' },
  aip: { name: 'Anonymize IP', group: 'general' },
  qt: { name: 'Queue Time', group: 'general' },
  sc: { name: 'Session Control', group: 'general' },
  ds: { name: 'Data Source', group: 'general' },
  linkid: { name: 'Link ID', group: 'general' },
  _r: { name: 'Display Features Enabled', group: 'general' },
  
  // Session
  sid: { name: 'Session ID', group: 'general' },
  sct: { name: 'Session Count', group: 'general' },
  seg: { name: 'Session Engagement', group: 'general' },
  
  // Event/Hit
  t: { name: 'Hit Type', group: 'general' },
  en: { name: 'Event Name', group: 'events' },
  _et: { name: 'Engagement Time', group: 'events' },
  _c: { name: 'Is Conversion', group: 'events' },
  _ee: { name: 'External Event', group: 'events' },
  ni: { name: 'Non-Interaction Hit', group: 'events' },
  ec: { name: 'Event Category', group: 'events' },
  ea: { name: 'Event Action', group: 'events' },
  el: { name: 'Event Label', group: 'events' },
  ev: { name: 'Event Value', group: 'events' },
  exd: { name: 'Exception Description', group: 'events' },
  exf: { name: 'Is Exception Fatal?', group: 'events' },
  
  // Social
  sn: { name: 'Social Network', group: 'events' },
  sa: { name: 'Social Action', group: 'events' },
  st: { name: 'Social Action Target', group: 'events' },
  
  // Page
  dl: { name: 'Document Location URL', group: 'general' },
  dr: { name: 'Document Referrer', group: 'general' },
  dt: { name: 'Document Title', group: 'general' },
  dh: { name: 'Document Host Name', group: 'general' },
  dp: { name: 'Document Path', group: 'general' },
  cd: { name: 'Content Description', group: 'general' },
  
  // App
  an: { name: 'Application Name', group: 'general' },
  av: { name: 'Application Version', group: 'general' },
  
  // Device
  sr: { name: 'Screen Resolution', group: 'general' },
  vp: { name: 'Viewport Size', group: 'general' },
  de: { name: 'Document Encoding', group: 'general' },
  sd: { name: 'Screen Colors', group: 'general' },
  ul: { name: 'User Language', group: 'general' },
  je: { name: 'Java Enabled', group: 'general' },
  fl: { name: 'Flash Version', group: 'general' },
  
  // Campaign
  cn: { name: 'Campaign Name', group: 'campaign' },
  cs: { name: 'Campaign Source', group: 'campaign' },
  cm: { name: 'Campaign Medium', group: 'campaign' },
  ck: { name: 'Campaign Keyword', group: 'campaign' },
  cc: { name: 'Campaign Content', group: 'campaign' },
  ci: { name: 'Campaign ID', group: 'campaign' },
  gclid: { name: 'Google AdWords ID', group: 'campaign' },
  dclid: { name: 'Google Display Ads ID', group: 'campaign' },
  
  // Consent
  gcs: { name: 'Consent Mode', group: 'general' },
  gcu: { name: 'Google Consent Update', group: 'general' },
  gcut: { name: 'Consent Update Type', group: 'general' },
  gcd: { name: 'Google Consent Default', group: 'general' },
  
  // Debug
  _dbg: { name: 'Debug Mode', group: 'general' },
  _edid: { name: 'Event Debug ID', group: 'general' },
  
  // Traffic
  tt: { name: 'Traffic Type', group: 'general' },
  ti: { name: 'Traffic Type', group: 'general' },
  ir: { name: 'Ignore Referrer', group: 'general' },
  
  // E-commerce
  cu: { name: 'Currency Code', group: 'ecommerce' },
  ta: { name: 'Transaction Affiliation', group: 'ecommerce' },
  tr: { name: 'Transaction Revenue', group: 'ecommerce' },
  ts: { name: 'Transaction Shipping', group: 'ecommerce' },
  in: { name: 'Item Name', group: 'ecommerce' },
  ip: { name: 'Item Price', group: 'ecommerce' },
  iq: { name: 'Item Quantity', group: 'ecommerce' },
  ic: { name: 'Item Code', group: 'ecommerce' },
  iv: { name: 'Item Category', group: 'ecommerce' },
  pa: { name: 'Product Action', group: 'ecommerce' },
  tcc: { name: 'Coupon Code', group: 'ecommerce' },
  pal: { name: 'Product Action List', group: 'ecommerce' },
  cos: { name: 'Checkout Step', group: 'ecommerce' },
  col: { name: 'Checkout Step Option', group: 'ecommerce' },
  promoa: { name: 'Promotion Action', group: 'ecommerce' },
  
  // Timing
  utc: { name: 'User Timing Category', group: 'timing' },
  utv: { name: 'User Timing Variable Name', group: 'timing' },
  utt: { name: 'User Timing Time', group: 'timing' },
  utl: { name: 'User Timing Label', group: 'timing' },
  plt: { name: 'Page Load Time', group: 'timing' },
  dns: { name: 'DNS Time', group: 'timing' },
  pdt: { name: 'Page Download Time', group: 'timing' },
  rrt: { name: 'Redirect Response Time', group: 'timing' },
  tcp: { name: 'TCP Connect Time', group: 'timing' },
  srt: { name: 'Server Response Time', group: 'timing' },
};

/**
 * Parameter groups for UI organization
 */
export const PARAM_GROUPS = [
  { key: 'general', name: 'General' },
  { key: 'campaign', name: 'Campaign' },
  { key: 'events', name: 'Events' },
  { key: 'ecommerce', name: 'Ecommerce' },
  { key: 'timing', name: 'Timing' },
  { key: 'promo', name: 'Promotions' },
  { key: 'contentgroup', name: 'Content Group' },
];

/**
 * Parse POST data (Omnibug style)
 * Handles batched events where multiple events are separated by whitespace
 * Each event starts with 'en=' 
 */
export function parsePostData(postData = '') {
  const params = [];
  
  if (typeof postData === 'string' && postData !== '') {
    // Check if this is batched events (starts with en=)
    if (/^en=/.test(postData)) {
      // Split events by whitespace (newline, space, etc.)
      const events = postData.split(/\s+/);
      let eventNumber = 0;
      
      events.forEach((event) => {
        if (!event.trim()) return;
        
        const eventParams = event.split('&');
        eventParams.forEach((eventParam) => {
          const splitPair = eventParam.split('=');
          const eventKey = splitPair[0].split('.');
          
          // Transform: en -> en[0], ep.param -> ep[0].param
          eventKey[0] = `${eventKey[0]}[${eventNumber}]`;
          
          params.push([
            eventKey.join('.'),
            decodeURIComponent(splitPair[1] || '')
          ]);
        });
        eventNumber++;
      });
    } else {
      // Standard URL-encoded params
      const keyPairs = postData.split('&');
      keyPairs.forEach((keyPair) => {
        const splitPair = keyPair.split('=');
        params.push([
          splitPair[0],
          decodeURIComponent(splitPair[1] || '')
        ]);
      });
    }
  } else if (typeof postData === 'object' && postData !== null) {
    // Handle formData object
    Object.entries(postData).forEach((entry) => {
      const value = Array.isArray(entry[1]) ? entry[1][0] : entry[1];
      params.push([entry[0], value.toString()]);
    });
  }
  
  return params;
}

/**
 * Parse compressed product format: id123~nmName~brBrand~ca美容液~ca2化粧水~qt1~pr3410
 * Keys can be 2-3 characters (e.g., ca, ca2, ca3, etc.), followed by value, separated by ~
 * Custom dimensions: k0=dimension_name, v0=dimension_value → "dimension_name: value"
 * @param {string} compressedValue - The compressed product string
 * @returns {Object} Parsed product with field names
 */
function parseCompressedProduct(compressedValue) {
  // 3-char keys must be checked first (ca2, ca3, ca4, ca5)
  const lookup3 = {
    ca2: 'Category2', ca3: 'Category3', ca4: 'Category4', ca5: 'Category5'
  };

  // 2-char keys
  const lookup2 = {
    id: 'ID', nm: 'Name', br: 'Brand', ca: 'Category',
    va: 'Variant', pr: 'Price', qt: 'Quantity', cc: 'Coupon Code',
    ps: 'Position', ds: 'Discount', ln: 'List Name', li: 'List ID',
    lp: 'List Position', af: 'Affiliation'
  };

  const result = {};
  const customDimKeys = {};  // k0 -> "apg_brand_code"
  const customDimVals = {};  // v0 -> "11177"
  const customMetVals = {};  // m0 -> metric value

  const parts = compressedValue.split('~');

  for (const part of parts) {
    if (part.length < 2) continue;

    let key, value, fieldName;

    // Try 3-char key first (ca2, ca3, ca4, ca5)
    if (part.length >= 3) {
      const key3 = part.substring(0, 3).toLowerCase();
      if (lookup3[key3]) {
        key = key3;
        value = part.substring(3);
        fieldName = lookup3[key3];
        result[fieldName] = value;
        continue;
      }
    }

    // Fall back to 2-char key
    key = part.substring(0, 2).toLowerCase();
    value = part.substring(2);

    // Custom dimension keys (k0, k1, etc.) - stores the dimension name
    if (/^k\d$/.test(key)) {
      const idx = key.charAt(1);
      customDimKeys[idx] = value;
      continue;
    }

    // Custom dimension values (v0, v1, etc.) - stores the dimension value
    if (/^v\d$/.test(key)) {
      const idx = key.charAt(1);
      customDimVals[idx] = value;
      continue;
    }

    // Custom metric values (m0, m1, etc.)
    if (/^m\d$/.test(key)) {
      const idx = key.charAt(1);
      customMetVals[idx] = value;
      continue;
    }

    fieldName = lookup2[key];
    if (fieldName) {
      result[fieldName] = value;
    } else {
      // Unknown key, store as-is
      result[key] = value;
    }
  }

  // Merge custom dimensions: k0 + v0 → "apg_brand_code: 11177"
  for (const idx of Object.keys(customDimKeys)) {
    const dimName = customDimKeys[idx];
    const dimValue = customDimVals[idx] || '';
    result[dimName] = dimValue;
  }

  // Merge custom metrics: metric key + m value
  for (const idx of Object.keys(customMetVals)) {
    const metricName = customDimKeys[idx] || `Metric ${idx}`;
    result[`${metricName} (metric)`] = customMetVals[idx];
  }

  return result;
}

/**
 * Handle special GA4 parameter patterns (Omnibug style)
 */
function handleQueryParam(name, value) {
  let result = { key: name, value, group: 'general' };
  
  // Batched event name: en[0], en[1], etc.
  if (/^en\[(\d+)]$/.test(name)) {
    const eventKey = parseInt(RegExp.$1, 10) + 1;
    result = {
      key: name,
      field: `Event ${eventKey} Type`,
      value,
      group: 'events',
      eventIndex: parseInt(RegExp.$1, 10)
    };
  }
  // Batched event parameters: ep[0].param_name, epn[0].param_name
  else if (/^epn?\[(\d+)]\.(.+)$/.test(name)) {
    const eventKey = parseInt(RegExp.$1, 10) + 1;
    const paramName = RegExp.$2;
    const isNumber = name.startsWith('epn');
    result = {
      key: name,
      field: `Event ${eventKey} Data (${paramName})`,
      value: isNumber ? parseFloat(value) : value,
      group: 'events',
      eventIndex: parseInt(RegExp.$1, 10),
      paramName,
      paramType: isNumber ? 'number' : 'string'
    };
  }
  // Single event parameters: ep.param_name, epn.param_name
  else if (/^epn?\.(.+)$/.test(name)) {
    const paramName = RegExp.$1;
    const isNumber = name.startsWith('epn');
    result = {
      key: name,
      field: `Event Data (${paramName})`,
      value: isNumber ? parseFloat(value) : value,
      group: 'events',
      paramName,
      paramType: isNumber ? 'number' : 'string'
    };
  }
  // User properties: up.name, upn.name
  else if (/^upn?\.(.+)$/.test(name)) {
    const propName = RegExp.$1;
    const isNumber = name.startsWith('upn');
    result = {
      key: name,
      field: `User Property (${propName})`,
      value: isNumber ? parseFloat(value) : value,
      group: 'general',
      userProperty: propName,
      propType: isNumber ? 'number' : 'string'
    };
  }
  // Content groups: cg1, cg2, etc.
  else if (/^cg(\d+)$/i.test(name)) {
    result = {
      key: name,
      field: `Content Group ${RegExp.$1}`,
      value,
      group: 'contentgroup'
    };
  }
  // Promotions: promo1id, promo1nm, etc. (also handles batched: promo1id[0])
  else if (/^promo(\d+)([a-z]{2})(?:\[\d+\])?$/i.test(name)) {
    const lookup = { id: 'ID', nm: 'Name', cr: 'Creative', ps: 'Position' };
    const type = lookup[RegExp.$2] || RegExp.$2;
    result = {
      key: name,
      field: `Promotion ${RegExp.$1} ${type}`,
      value,
      group: 'promo'
    };
  }
  // Compressed product format: pr1=id123~nmName~brBrand (also handles batched: pr1[0])
  else if (/^pr(\d+)(?:\[(\d+)\])?$/i.test(name) && value.includes('~')) {
    const productIndex = parseInt(RegExp.$1, 10);
    const eventIndex = RegExp.$2 !== '' ? parseInt(RegExp.$2, 10) : undefined;
    result = {
      key: name,
      field: `Product ${productIndex} (compressed)`,
      value,
      group: 'ecommerce',
      productIndex,
      eventIndex,
      compressedProduct: parseCompressedProduct(value)
    };
  }
  // Products: pr1id, pr1nm, pr1br, etc. (also handles batched: pr1id[0])
  else if (/^pr(\d+)([a-z]{2}\d*)(?:\[(\d+)\])?$/i.test(name)) {
    const lookup = {
      id: 'ID', nm: 'Name', br: 'Brand', ca: 'Category',
      va: 'Variant', pr: 'Price', qt: 'Quantity', cc: 'Coupon Code', ps: 'Position',
      ln: 'List Name', li: 'List ID', lp: 'List Position', ds: 'Discount'
    };
    const fieldKey = RegExp.$2.toLowerCase();
    const type = lookup[fieldKey] || fieldKey;
    const eventIndex = RegExp.$3 !== '' ? parseInt(RegExp.$3, 10) : undefined;
    result = {
      key: name,
      field: `Product ${RegExp.$1} ${type}`,
      value,
      group: 'ecommerce',
      productIndex: parseInt(RegExp.$1, 10),
      eventIndex
    };
  }
  // Product custom dimensions/metrics: pr1cd1, pr1cm1 (also handles batched)
  else if (/^pr(\d+)(cd|cm)(\d+)(?:\[(\d+)\])?$/i.test(name)) {
    const lookup = { cd: 'Dimension', cm: 'Metric' };
    const type = lookup[RegExp.$2] || '';
    const eventIndex = RegExp.$4 !== '' ? parseInt(RegExp.$4, 10) : undefined;
    result = {
      key: name,
      field: `Product ${RegExp.$1} ${type} ${RegExp.$3}`,
      value,
      group: 'ecommerce',
      productIndex: parseInt(RegExp.$1, 10),
      eventIndex
    };
  }
  // Impression lists: il1nm (also handles batched)
  else if (/^il(\d+)nm(?:\[\d+\])?$/i.test(name)) {
    result = {
      key: name,
      field: `Impression List ${RegExp.$1}`,
      value,
      group: 'ecommerce'
    };
  }
  // Impression list products: il1pi1id, il1pi1nm, etc. (also handles batched)
  else if (/^il(\d+)pi(\d+)([a-z]{2})(?:\[\d+\])?$/i.test(name)) {
    const lookup = {
      id: 'ID', nm: 'Name', br: 'Brand', ca: 'Category',
      va: 'Variant', pr: 'Price', ps: 'Position'
    };
    const type = lookup[RegExp.$3] || RegExp.$3;
    result = {
      key: name,
      field: `Impression List ${RegExp.$1} Product ${RegExp.$2} ${type}`,
      value,
      group: 'ecommerce'
    };
  }
  // Known parameters (also handles batched: cu[0], ta[0], etc.)
  else if (GA4_PARAMS[name] || GA4_PARAMS[name.replace(/\[\d+\]$/, '')]) {
    const cleanName = name.replace(/\[\d+\]$/, '');
    const paramDef = GA4_PARAMS[cleanName];
    result = {
      key: name,
      field: paramDef.name,
      value,
      group: paramDef.group || 'general'
    };
  }
  // Unknown parameters
  else {
    result = {
      key: name,
      field: name,
      value,
      group: 'general'
    };
  }
  
  return result;
}

/**
 * Parse GA4 request URL and body
 */
export function parseGA4Request(url, postData = null) {
  const urlObj = new URL(url);
  const urlParams = new URLSearchParams(urlObj.search);
  
  const parsed = {
    timestamp: new Date().toISOString(),
    url: url,
    hostname: urlObj.hostname,
    measurementId: '',
    requestType: '',
    events: [],
    params: [],      // All parsed parameters with metadata
    common: {},      // Common/shared parameters
    products: {},    // E-commerce products
    userProperties: {}
  };
  
  // Collect all parameters (URL + POST body)
  const allParams = [];
  
  // URL query parameters
  for (const [key, value] of urlParams) {
    allParams.push([key, value]);
  }
  
  // POST body parameters (Omnibug style parsing)
  if (postData) {
    const postParams = parsePostData(postData);
    allParams.push(...postParams);
  }
  
  // Track event indices for batched events
  const eventMap = new Map();
  
  // Process all parameters
  for (const [key, value] of allParams) {
    const param = handleQueryParam(key, value);
    parsed.params.push(param);
    
    // Extract measurement ID
    if (key === 'tid') {
      parsed.measurementId = value;
    }
    
    // Handle batched events
    if (param.eventIndex !== undefined) {
      if (!eventMap.has(param.eventIndex)) {
        eventMap.set(param.eventIndex, { name: '', params: {} });
      }
      const event = eventMap.get(param.eventIndex);

      if (key.match(/^en\[\d+]$/)) {
        event.name = value;
      } else if (param.paramName) {
        event.params[param.paramName] = {
          value: param.value,
          type: param.paramType
        };
      }

      // Handle products within batched events (pr1[0], pr1[1], etc.)
      if (param.productIndex !== undefined) {
        if (!event.products) event.products = {};
        if (!event.products[param.productIndex]) {
          event.products[param.productIndex] = {};
        }
        if (param.compressedProduct) {
          for (const [fieldName, fieldValue] of Object.entries(param.compressedProduct)) {
            event.products[param.productIndex][fieldName] = fieldValue;
          }
        } else {
          const simpleField = param.field.replace(/^Product \d+ /, '');
          event.products[param.productIndex][simpleField] = value;
        }
      }
    }
    // Handle single event (non-batched)
    else if (key === 'en') {
      if (!eventMap.has(0)) {
        eventMap.set(0, { name: value, params: {} });
      } else {
        eventMap.get(0).name = value;
      }
    }
    else if (param.paramName && param.eventIndex === undefined) {
      if (!eventMap.has(0)) {
        eventMap.set(0, { name: '', params: {} });
      }
      eventMap.get(0).params[param.paramName] = {
        value: param.value,
        type: param.paramType
      };
    }
    // User properties
    else if (param.userProperty) {
      parsed.userProperties[param.userProperty] = {
        value: param.value,
        type: param.propType
      };
    }
    // Products - store per-event for batched requests
    else if (param.productIndex !== undefined) {
      // Determine target: per-event products if batched, request-level if not
      let targetProducts = parsed.products;
      if (param.eventIndex !== undefined && eventMap.has(param.eventIndex)) {
        const evt = eventMap.get(param.eventIndex);
        if (!evt.products) evt.products = {};
        targetProducts = evt.products;
      }

      if (!targetProducts[param.productIndex]) {
        targetProducts[param.productIndex] = {};
      }

      // Handle compressed product format - store with simple field keys
      if (param.compressedProduct) {
        for (const [fieldName, fieldValue] of Object.entries(param.compressedProduct)) {
          targetProducts[param.productIndex][fieldName] = fieldValue;
        }
      } else {
        // Extract simple field name from "Product N FieldName" format
        const simpleField = param.field.replace(/^Product \d+ /, '');
        targetProducts[param.productIndex][simpleField] = value;
      }
    }
    // Common parameters (handle batched keys like cu[0] -> cu)
    else {
      const cleanKey = key.replace(/\[\d+\]$/, '');
      if (GA4_PARAMS[cleanKey]) {
        parsed.common[cleanKey] = value;
      }
    }
  }
  
  // Convert event map to array, ensuring each event has products
  parsed.events = Array.from(eventMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, event]) => {
      if (!event.products) {
        // Non-batched: use request-level products
        event.products = parsed.products;
      } else {
        // Batched: merge event products into parsed.products (aggregate)
        Object.entries(event.products).forEach(([idx, product]) => {
          if (!parsed.products[idx]) {
            parsed.products[idx] = {};
          }
          Object.assign(parsed.products[idx], product);
        });
      }
      return event;
    });
  
  // Determine request type (Omnibug style)
  const types = parsed.events
    .filter(e => e.name)
    .map(e => {
      const hitType = e.name.toLowerCase();
      if (hitType === 'pageview' || hitType === 'page_view' || hitType === 'screenview') {
        return 'Page View';
      } else if (hitType.includes('_')) {
        return hitType.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
      }
      return hitType.charAt(0).toUpperCase() + hitType.slice(1);
    });
  
  if (types.length > 1) {
    parsed.requestType = `(${types.length}) ${types.join(', ')}`;
  } else if (types.length === 1) {
    parsed.requestType = types[0];
  } else {
    parsed.requestType = 'Other';
  }
  
  return parsed;
}

/**
 * Flatten parsed GA4 data for CSV export
 */
export function flattenForCSV(parsed) {
  const rows = [];
  
  // If no events, create one row with common data
  if (!parsed.events.length) {
    rows.push(createBaseRow(parsed));
    return rows;
  }
  
  for (const event of parsed.events) {
    const row = createBaseRow(parsed);
    row.eventName = event.name || '';
    
    // Add event parameters
    for (const [key, data] of Object.entries(event.params || {})) {
      row[`ep_${key}`] = data.value;
    }
    
    rows.push(row);
  }
  
  return rows;
}

/**
 * Create base row with common fields
 */
function createBaseRow(parsed) {
  const row = {
    timestamp: parsed.timestamp,
    measurementId: parsed.measurementId,
    requestType: parsed.requestType,
    eventName: '',
    clientId: parsed.common.cid || '',
    userId: parsed.common.uid || '',
    sessionId: parsed.common.sid || '',
    pageLocation: parsed.common.dl || '',
    pageTitle: parsed.common.dt || '',
    pageReferrer: parsed.common.dr || '',
    hostname: parsed.hostname || '',
  };
  
  // Add user properties
  for (const [key, data] of Object.entries(parsed.userProperties || {})) {
    row[`up_${key}`] = data.value;
  }
  
  // Add common parameters (excluding already mapped ones)
  const mappedKeys = ['tid', 'cid', 'uid', 'sid', 'dl', 'dt', 'dr'];
  for (const [key, value] of Object.entries(parsed.common)) {
    if (!mappedKeys.includes(key)) {
      const param = GA4_PARAMS[key];
      const fieldName = param ? param.name.replace(/\s+/g, '_') : key;
      row[fieldName] = value;
    }
  }
  
  return row;
}
