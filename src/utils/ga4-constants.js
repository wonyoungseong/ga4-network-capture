/**
 * GA4 / Ecommerce Constants
 * Single source of truth for all mapping tables, field lists, and event definitions.
 * Pure data declarations only - no logic, no imports.
 */

// ============================================================
// Product / Promotion / Impression Abbreviation Maps
// Used by ga4-parser.js to decode compressed GA4 parameters
// ============================================================

/**
 * Compressed product field abbreviation -> display name
 * Covers both 2-char (id, nm) and 3-char (ca2, ca3) keys.
 * parseCompressedProduct() must try 3-char keys before 2-char keys.
 */
export const PRODUCT_ABBREV_TO_DISPLAY = {
  id: 'ID', nm: 'Name', br: 'Brand', ca: 'Category',
  ca2: 'Category2', ca3: 'Category3', ca4: 'Category4', ca5: 'Category5',
  va: 'Variant', pr: 'Price', qt: 'Quantity', cc: 'Coupon Code',
  ps: 'Position', ds: 'Discount', ln: 'List Name', li: 'List ID',
  lp: 'List Position', af: 'Affiliation',
  // Promotion fields (sent in item scope for view_promotion / select_promotion)
  pi: 'promotion_id', pn: 'promotion_name',
  cn: 'creative_name', cs: 'creative_slot'
};

/** Promotion abbreviation -> display name */
export const PROMO_ABBREV_TO_DISPLAY = {
  id: 'ID', nm: 'Name', cr: 'Creative', ps: 'Position'
};

/** Impression list product abbreviation -> display name */
export const IMPRESSION_ABBREV_TO_DISPLAY = {
  id: 'ID', nm: 'Name', br: 'Brand', ca: 'Category',
  va: 'Variant', pr: 'Price', ps: 'Position'
};

// ============================================================
// Schema <-> Data Key Mappings
// Used for comparing GTM schema definitions against captured data
// ============================================================

/**
 * Schema item property name -> captured data key(s)
 * e.g. schema says "item_id", captured data has "ID" (from compressed format)
 * Array values indicate multiple possible keys (checked in order).
 */
export const SCHEMA_ITEM_TO_DATA_KEY = {
  item_id: 'ID',
  item_name: 'Name',
  item_brand: 'Brand',
  item_category: 'Category',
  item_category2: 'Category2',
  item_category3: 'Category3',
  item_category4: 'Category4',
  item_category5: 'Category5',
  item_variant: 'Variant',
  price: 'Price',
  quantity: 'Quantity',
  coupon: 'Coupon Code',
  index: ['Position', 'List Position'],
  discount: 'Discount',
  affiliation: 'Affiliation',
  item_list_name: 'List Name',
  item_list_id: 'List ID',
  location_id: 'Location ID',
  promotion_id: 'promotion_id',
  promotion_name: 'promotion_name',
  creative_name: 'creative_name',
  creative_slot: 'creative_slot',
  // Short aliases (used by item-funnel.js when schema uses abbreviated names)
  id: 'ID',
  name: 'Name',
  brand: 'Brand',
  category: 'Category',
  variant: 'Variant'
};

/**
 * Captured data key -> schema item property name
 * Handles both abbreviated keys (id, nm) and display names (ID, Name).
 * Used by excel-export.js to normalize item properties for column headers.
 */
export const DATA_KEY_TO_SCHEMA_ITEM = {
  // Abbreviated keys (from non-compressed format: pr1id, pr1nm, ...)
  'id': 'item_id',
  'nm': 'item_name',
  'br': 'item_brand',
  'ca': 'item_category',
  'ca2': 'item_category2',
  'ca3': 'item_category3',
  'ca4': 'item_category4',
  'ca5': 'item_category5',
  'va': 'item_variant',
  'pr': 'price',
  'qt': 'quantity',
  'cp': 'coupon',
  'ds': 'discount',
  'af': 'affiliation',
  'lo': 'item_list_name',
  'li': 'item_list_id',
  'lp': 'index',
  'ln': 'location_id',
  // Display names (from compressed format parsing: ID, Name, ...)
  'ID': 'item_id',
  'Name': 'item_name',
  'Brand': 'item_brand',
  'Category': 'item_category',
  'Category2': 'item_category2',
  'Category3': 'item_category3',
  'Category4': 'item_category4',
  'Category5': 'item_category5',
  'Variant': 'item_variant',
  'Price': 'price',
  'Quantity': 'quantity',
  'Coupon Code': 'coupon',
  'Discount': 'discount',
  'Affiliation': 'affiliation',
  'List Name': 'item_list_name',
  'List ID': 'item_list_id',
  'List Position': 'index',
  'Position': 'position'
};

// ============================================================
// Schema Parameter <-> GA4 Common Key Mapping
// Merged superset from schema-comparison.js + excel-export.js
// ============================================================

/**
 * Schema parameter name -> GA4 URL parameter key
 * e.g. schema says "currency", GA4 sends "cu"
 */
export const SCHEMA_PARAM_TO_GA4_KEY = {
  // Ecommerce
  currency: 'cu',
  transaction_id: 'ti',
  affiliation: 'ta',
  transaction_affiliation: 'ta',
  value: 'tr',
  transaction_revenue: 'tr',
  shipping: 'ts',
  transaction_shipping: 'ts',
  tax: 'tt',
  transaction_tax: 'tt',
  coupon: 'tcc',
  coupon_code: 'tcc',
  // Campaign
  campaign_id: 'ci',
  campaign_name: 'cn',
  campaign_source: 'cs',
  campaign_medium: 'cm',
  campaign_keyword: 'ck',
  campaign_content: 'cc',
  campaign: 'cn',
  source: 'cs',
  medium: 'cm',
  // Click IDs
  gclid: 'gclid',
  dclid: 'dclid'
};

// ============================================================
// GA4 Key -> Display Name (for export column headers)
// ============================================================

/**
 * GA4 common parameter key -> human-readable display name
 * Used for Excel/CSV column headers.
 */
export const GA4_ECOMMERCE_KEY_TO_DISPLAY = {
  // General
  cid: 'client_id',
  sid: 'session_id',
  dl: 'page_location',
  dt: 'page_title',
  dr: 'page_referrer',
  tid: 'measurement_id',
  // Ecommerce
  cu: 'currency',
  ta: 'transaction_affiliation',
  tr: 'transaction_revenue',
  ts: 'transaction_shipping',
  tt: 'transaction_tax',
  tcc: 'coupon_code'
};

// ============================================================
// Standard Field Lists
// ============================================================

/**
 * Standard GA4 ecommerce item fields
 * Used as default schema when sendEcommerceData: true (dataLayer.ecommerce.items)
 */
export const GA4_STANDARD_ITEM_FIELDS = [
  'item_id', 'item_name', 'item_brand',
  'item_category', 'item_category2', 'item_category3', 'item_category4', 'item_category5',
  'item_variant', 'item_list_name', 'item_list_id',
  'price', 'quantity', 'coupon', 'discount', 'index', 'affiliation'
];

/**
 * Standard GA4 ecommerce events (in funnel order)
 */
export const ECOMMERCE_EVENTS = [
  'view_item_list',
  'select_item', 'view_item', 'add_to_cart', 'remove_from_cart',
  'view_cart', 'begin_checkout', 'add_shipping_info', 'add_payment_info', 'purchase'
];

/**
 * Default item fields for consistency comparison (item-funnel diff view)
 */
export const DEFAULT_ITEM_COMPARE_FIELDS = [
  { key: 'ID', label: 'item_id' },
  { key: 'Name', label: 'item_name' },
  { key: 'Brand', label: 'item_brand' },
  { key: 'Category', label: 'item_category' },
  { key: 'Price', label: 'price' },
  { key: 'Quantity', label: 'quantity' },
  { key: 'Variant', label: 'item_variant' }
];

/**
 * Promotion funnel events (in funnel order)
 */
export const PROMOTION_EVENTS = [
  'view_promotion', 'select_promotion', 'view_promotion_detail'
];

/**
 * Standard GA4 promotion fields (item scope for view_promotion/select_promotion)
 * Used as fallback schema when a GTM tag's items variable is a pass-through
 * pattern (returns a dataLayer array as-is) and parseJSItemPropertyMappings
 * cannot extract field mappings from object literal assignments.
 */
export const GA4_STANDARD_PROMOTION_FIELDS = [
  'promotion_id', 'promotion_name', 'creative_name', 'creative_slot', 'location_id'
];

/**
 * Default promotion fields for consistency comparison (promo-funnel diff view)
 */
export const DEFAULT_PROMO_COMPARE_FIELDS = [
  { key: 'promotion_id', label: 'promotion_id' },
  { key: 'promotion_name', label: 'promotion_name' },
  { key: 'creative_name', label: 'creative_name' },
  { key: 'creative_slot', label: 'creative_slot' },
  { key: 'item_id', label: 'item_id' },
  { key: 'item_name', label: 'item_name' }
];
