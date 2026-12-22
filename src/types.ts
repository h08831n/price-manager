// Global Types for Price Collector & WordPress Sync System

export type PersianDirection = 'rtl';

export interface Factory {
  id: number;
  destination_id?: number | null; // ID of the factory / term / post in the destination site (WordPress/WooCommerce)
  name: string;
  active: boolean;
  created_at: string;
  updated_at: string;
  product_count?: number;
  table_count?: number;
  last_synced_at?: string | null;
  sync_status?: 'SYNCED' | 'NOT_SYNCED' | 'PENDING' | 'FAILED';
}

export interface Category {
  id: number;
  destination_id?: number | null; // Category term ID in destination site (product_cat)
  name: string;
  slug?: string;
  active: boolean;
  created_at: string;
  updated_at: string;
  product_count?: number;
  table_count?: number;
}

export interface PriceTable {
  id: number;
  destination_id?: number | null; // ID of the price table / post of post_type 'price' in destination site
  name: string;
  factory_id: number;
  factory_name?: string;
  category_id?: number | null;
  category_name?: string;
  active: boolean;
  start_time: string; // e.g. "11:00"
  retry_interval_minutes: number; // e.g. 30
  max_attempts: number; // e.g. 5
  price_guard_percent: number; // e.g. 30
  default_price_adjustment?: number; // e.g. -100 or +100 Tomans table-wide default
  vat_percent?: number; // e.g. 10 (percentage of value added tax applied before sending to destination site)
  working_days?: string;
  recheck_default?: boolean;
  // WordPress ACF & Template Matching Modes:
  assignment_mode?: 'MANUAL' | 'ATTRIBUTE' | 'TAXONOMY'; // MANUAL: get_field('products'), ATTRIBUTE: get_field('product_by_attr'), TAXONOMY: company + product_cat
  manual_product_ids?: number[]; // Explicit list of WooCommerce post_ids / product IDs selected manually in ACF
  product_by_attr?: Array<{ taxonomy: string; term: string }>; // ACF product_by_attr repeater
  product_by_attr_company?: boolean;
  last_update_time?: number; // Timestamp of last price update (stored in WP post meta 'last_update_time')
  cache_version?: number; // WP _price_table_cache_v
  created_at: string;
  updated_at: string;
  source_count?: number;
  product_count?: number;
  today_status?: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  last_synced_at?: string | null;
  sync_status?: 'SYNCED' | 'NOT_SYNCED' | 'PENDING' | 'FAILED';
}

export interface ProductAttribute {
  name: string;
  slug: string;
  value: string | string[];
  is_global: boolean;
}

export interface Product {
  id: number;
  destination_id?: number | null; // Explicit Destination ID (matches post_id in WooCommerce/WordPress)
  post_id: number; // Exact WordPress / WooCommerce post ID
  name: string;
  sku?: string;
  factory_id: number;
  factory_name?: string;
  category_id?: number | null;
  category_name?: string;
  price_table_id: number;
  price_table_name?: string;
  current_price: number;
  price_with_vat?: number; // Final price with VAT sent to destination site (WooCommerce / WordPress)
  previous_price?: number;
  raw_min_price?: number; // Lowest price extracted from sources before adjustment
  price_adjustment?: number | null; // Specific override adjustment in Tomans (highest priority)
  effective_adjustment?: number; // Resulting applied adjustment in Tomans
  active: boolean;
  attributes: Record<string, any>; // e.g. { pa_size: "16", pa_grade: "A3" }
  // WordPress price fluctuation metadata:
  price_status?: 0 | 1 | 2; // 0 = ثابت (fixed), 1 = کاهش (down), 2 = افزایش (up)
  price_diff?: number; // Absolute fluctuation value
  assignment_mode?: 'MANUAL' | 'ATTRIBUTE' | 'TAXONOMY';
  created_at: string;
  updated_at: string;
  last_synced_at?: string | null;
  sync_status?: 'SYNCED' | 'NOT_SYNCED' | 'PENDING' | 'FAILED';
}

export type ScrapeMethod = 'FETCH' | 'PLAYWRIGHT';
export type ProxyMode = 'INHERIT' | 'ALWAYS' | 'NEVER';
export type ProxyRotationStrategy = 'ROUND_ROBIN' | 'RANDOM';

export interface Site {
  id: number;
  name: string;
  base_url: string;
  scrape_method: ScrapeMethod;
  proxy_mode?: ProxyMode;
  browser: 'Chromium';
  timeout: number; // in seconds
  wait_after_load: number; // in milliseconds
  active: boolean;
  created_at: string;
  updated_at: string;
  page_count?: number;
}

export interface SourcePage {
  id: number;
  site_id: number;
  site_name?: string;
  url: string;
  active: boolean;
  created_at: string;
  updated_at: string;
  actions_count?: number;
}

export type PageActionType = 'WAIT' | 'CLICK' | 'SCROLL' | 'SCROLL_TO' | 'WAIT_FOR_ELEMENT';
export type PageActionScope = 'SITE_DEFAULT' | 'TABLE_SOURCE';

export interface PageAction {
  id: number;
  scope?: PageActionScope;
  site_id?: number | null;
  table_source_id?: number | null;
  order: number;
  action_type: PageActionType;
  selector_type?: 'XPATH' | 'CSS';
  selector?: string;
  value?: string; // duration in ms or text/element
  active: boolean;
  created_at: string;
  updated_at?: string;
  // Legacy backward compatibility field:
  source_page_id?: number | null;
}

export interface TableSource {
  id: number;
  price_table_id: number;
  price_table_name?: string;
  site_id: number;
  site_name?: string;
  url?: string;
  source_page_id: number;
  source_page_url?: string;
  active: boolean;
  update_time_xpath?: string | null;
  recheck_enabled: boolean;
  has_action_override?: boolean;
  action_override_count?: number;
  site_default_action_count?: number;
  effective_action_count?: number;
  max_attempts_override?: number | null;
  retry_interval_override?: number | null;
  timeout_override?: number | null;
  price_guard_override?: number | null;
  created_at: string;
  updated_at: string;
  // Dynamic status fields
  today_status?: 'PENDING' | 'RUNNING' | 'UPDATED' | 'DONE' | 'NOT_UPDATED' | 'FAILED' | 'BLOCKED';
  fresh?: boolean;
  attempt_count?: number;
  last_check_at?: string;
  last_update_text?: string;
  last_error?: string;
}

export interface ProductSelector {
  id: number;
  product_id: number;
  post_id: number;
  product_name?: string;
  table_source_id: number;
  site_name?: string;
  update_time_xpath?: string | null;
  price_xpath: string;
  active: boolean;
  last_update_text?: string | null;
  last_update_date?: string | null;
  last_update_time?: string | null;
  last_fresh?: boolean | null;
  last_extracted_value?: string | null;
  last_parsed_price?: number | null;
  last_status?: 'VALID' | 'INVALID' | 'BLOCKED' | 'NOT_FOUND' | 'NOT_UPDATED' | null;
  last_extracted_at?: string | null;
  created_at: string;
  updated_at: string;
}

export type PickerTarget =
  | {
      type: 'TABLE_UPDATE';
      tableSourceId: number;
    }
  | {
      type: 'PRODUCT_UPDATE';
      tableSourceId: number;
      productId: number;
      selectorId?: number;
    }
  | {
      type: 'PRODUCT_PRICE';
      tableSourceId: number;
      productId: number;
      selectorId?: number;
    };

export type SelectorTestType = 'PRICE' | 'DATE';

export type RunTriggerType = 'SCHEDULED' | 'MANUAL_TABLE' | 'MANUAL_SOURCE' | 'TEST_PAGE' | 'TEST_XPATH' | 'RECHECK';
export type RunStatus = 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED' | 'PARTIAL' | 'BLOCKED';

export interface Run {
  id: number;
  trigger_type: RunTriggerType;
  status: RunStatus;
  price_table_id?: number | null;
  price_table_name?: string;
  table_source_id?: number | null;
  source_page_id?: number | null;
  attempt_number: number;
  started_at: string;
  finished_at?: string | null;
  completed_at?: string | null;
  duration_ms?: number | null;
  products_expected: number;
  products_extracted: number;
  products_failed: number;
  error_count: number;
  sources_updated?: number;
  details?: Record<string, any>;
}

export type ErrorType =
  | 'PAGE_TIMEOUT'
  | 'PAGE_LOAD_FAILED'
  | 'UPDATE_XPATH_NOT_FOUND'
  | 'PRODUCT_UPDATE_XPATH_NOT_FOUND'
  | 'PRICE_XPATH_NOT_FOUND'
  | 'PRICE_XPATH_MULTIPLE_MATCHES'
  | 'INVALID_PRICE'
  | 'SOURCE_NOT_UPDATED'
  | 'PAGE_ACTION_FAILED'
  | 'WORDPRESS_API_FAILED'
  | 'WORDPRESS_AUTH_FAILED'
  | 'PRICE_GUARD_BLOCKED'
  | 'EXTRACTION_COUNT_MISMATCH'
  | 'UNKNOWN_ERROR';

export type ErrorStatus = 'OPEN' | 'RETRYING' | 'RESOLVED' | 'IGNORED';

export interface AppError {
  id: number;
  price_table_id?: number | null;
  price_table_name?: string;
  table_source_id?: number | null;
  product_id?: number | null;
  product_name?: string;
  post_id?: number | null;
  site_id?: number | null;
  site_name?: string;
  source_page_id?: number | null;
  url?: string;
  error_type: ErrorType;
  error_message: string;
  execution_stage: string;
  xpath?: string;
  attempt_number?: number;
  run_id?: number;
  screenshot_path?: string | null;
  html_snapshot_path?: string | null;
  status: ErrorStatus;
  created_at: string;
  resolved_at?: string | null;
}

export interface AppLog {
  id: number;
  level: 'INFO' | 'WARNING' | 'ERROR';
  message: string;
  metadata?: Record<string, any>;
  run_id?: number;
  price_table_id?: number;
  table_source_id?: number;
  site_id?: number;
  product_id?: number;
  created_at: string;
}

export interface PriceRecord {
  id: number;
  product_id: number;
  post_id: number;
  table_source_id: number;
  site_id: number;
  price_table_id: number;
  raw_value: string;
  parsed_price: number;
  source_update_date?: string;
  source_update_time?: string;
  attempt_number: number;
  is_recheck: boolean;
  extracted_at: string;
  status: 'VALID' | 'INVALID' | 'BLOCKED_BY_PRICE_GUARD';
  run_id: number;
}

export interface PriceChange {
  id: number;
  product_id: number;
  post_id: number;
  product_name?: string;
  table_source_id?: number;
  site_name?: string;
  price_table_id: number;
  old_price: number;
  new_price: number;
  change_amount: number;
  change_percent: number;
  direction: 'UP' | 'DOWN' | 'UNCHANGED';
  created_at: string;
}

export interface TableRevision {
  id: number;
  price_table_id: number;
  price_table_name?: string;
  revision_number: number;
  calculated_at: string;
  source_count_used: number;
  pending_source_count: number;
  failed_source_count: number;
  published_at?: string | null;
  wordpress_status: 'PENDING' | 'SUCCESS' | 'FAILED' | 'SKIPPED';
  wordpress_response?: any;
  run_id?: number;
  items?: TableRevisionItem[];
}

export interface TableRevisionItem {
  id: number;
  table_revision_id: number;
  product_id: number;
  post_id: number;
  product_name?: string;
  calculated_price: number; // Base calculated price (after adjustment, before VAT)
  price_with_vat?: number; // Final price with VAT sent to WordPress
  vat_percent?: number; // VAT percentage used
  raw_min_price?: number;
  price_adjustment?: number;
  previous_price: number;
  is_blocked_by_price_guard: boolean;
  status: 'PUBLISHED' | 'BLOCKED' | 'FAILED';
  sources_count?: number;
}

export interface GlobalSettings {
  working_hours_start: string; // "08:30"
  working_hours_end: string; // "17:00"
  friday_enabled: boolean; // false
  default_retry_interval: number; // 30 mins
  default_max_attempts: number; // 5
  default_price_guard_percent: number; // 30%
  default_vat_percent?: number; // 10% standard VAT rate in Iran
  default_browser_timeout_sec: number; // 30 sec
  default_page_load_wait_ms: number; // 2000 ms
  default_recheck: boolean; // false
  wordpress_url: string;
  wordpress_api_token: string;
  wordpress_timeout_sec?: number;
  wordpress_auto_publish?: boolean;
  wordpress_stock_status?: 'instock' | 'outofstock' | 'keep_current';
  sync_batch_size?: number; // Number of items sent per chunk (default: 25)
  sync_batch_delay_ms?: number; // Throttle pause in ms between chunks (default: 250)
  timezone: string; // "Asia/Tehran"
  admin_password?: string;
  default_timeout?: number;
  default_wait_after_load?: number;
  // Proxy Rotation & Free Proxy Pool Settings
  proxy_enabled?: boolean;
  proxy_rotation_strategy?: ProxyRotationStrategy;
  proxy_auto_fetch_enabled?: boolean;
  proxy_providers?: string[];
  proxy_custom_list?: string;
  proxy_custom_feed_urls?: string;
  proxy_max_retries?: number;
  proxy_fallback_direct?: boolean;
  proxy_verify_before_use?: boolean;
}

export interface ConfigHistory {
  id: number;
  entity_type: string;
  entity_id?: number;
  field_changed?: string;
  old_value?: string;
  new_value?: any;
  changed_at?: string;
  changed_by?: string;
  action?: string;
  created_at?: string;
  user?: string;
}

export interface ImportHistory {
  id: number;
  file_name: string;
  import_type: string;
  uploaded_at: string;
  rows_total: number;
  rows_new: number;
  rows_updated: number;
  rows_unchanged: number;
  rows_failed: number;
  status: 'SUCCESS' | 'PARTIAL' | 'FAILED';
  error_report?: string;
}

export type ExecutionRun = Run;
export type SystemError = AppError;
export type SystemLog = AppLog;
export type ConfigHistoryItem = ConfigHistory;
export type ImportHistoryItem = ImportHistory;

export interface DashboardData {
  open_errors_count: number;
  running_jobs_count: number;
  pending_sources_count: number;
  completed_tables_today: number;
  total_tables_today: number;
  blocked_prices_today: number;
  failed_sources_today: number;
  last_wordpress_publish?: {
    table_name: string;
    published_at: string;
    products_count: number;
    status: 'SUCCESS' | 'FAILED';
    message?: string;
  } | null;
  recent_errors: AppError[];
  active_runs: Run[];
  pending_updates: {
    price_table_id: number;
    price_table_name: string;
    pending_sources_count: number;
    next_run_at: string;
    attempt_number: number;
    max_attempts: number;
  }[];
}

// ==========================================
// PRICE TABLE CONFIGURATION EXPORT / IMPORT
// ==========================================

export interface PriceTableSelectorConfig {
  product_id?: number;
  post_id?: number;
  product_name?: string;
  price_xpath: string;
  update_time_xpath?: string | null;
  active: boolean;
}

export interface PriceTableActionConfig {
  order: number;
  action_type: PageActionType;
  selector_type?: 'XPATH' | 'CSS';
  selector?: string;
  value?: string;
  active: boolean;
}

export interface PriceTableSourceConfig {
  id?: number;
  url: string;
  site_name?: string;
  site_base_url?: string;
  scrape_method?: 'FETCH' | 'PLAYWRIGHT';
  active: boolean;
  update_time_xpath?: string | null;
  recheck_enabled: boolean;
  max_attempts_override?: number | null;
  retry_interval_override?: number | null;
  timeout_override?: number | null;
  price_guard_override?: number | null;
  selectors: PriceTableSelectorConfig[];
  page_actions: PriceTableActionConfig[];
}

export interface PriceTableConfigItem {
  id?: number;
  destination_id?: number | null;
  name: string;
  factory_id?: number;
  factory_name?: string;
  category_id?: number | null;
  category_name?: string;
  active: boolean;
  start_time: string;
  retry_interval_minutes: number;
  max_attempts: number;
  price_guard_percent: number;
  default_price_adjustment?: number;
  vat_percent?: number;
  working_days?: string;
  recheck_default?: boolean;
  assignment_mode?: 'MANUAL' | 'ATTRIBUTE' | 'TAXONOMY';
  manual_product_ids?: number[];
  manual_product_names?: string[];
  product_by_attr?: Array<{ taxonomy: string; term: string }>;
  product_by_attr_company?: boolean;
  sources: PriceTableSourceConfig[];
}

export interface PriceTablesExportPackage {
  format: 'price_tables_config_export';
  version: number;
  exported_at: string;
  source_app: string;
  total_tables: number;
  total_sources: number;
  total_selectors: number;
  total_page_actions: number;
  tables: PriceTableConfigItem[];
  referenced_sites?: Partial<Site>[];
}

export interface PriceTablesImportPreview {
  valid: boolean;
  version?: number;
  exported_at?: string;
  total_tables: number;
  total_sources: number;
  total_selectors: number;
  total_page_actions: number;
  tables: Array<{
    name: string;
    destination_id?: number | null;
    factory_name?: string;
    category_name?: string;
    sources_count: number;
    selectors_count: number;
    actions_count: number;
    action: 'UPDATE' | 'CREATE';
    existing_table_id?: number;
  }>;
  sites_to_create: string[];
  errors: string[];
}

export interface PriceTablesImportResult {
  success: boolean;
  message: string;
  created_tables: number;
  updated_tables: number;
  created_sources: number;
  updated_sources: number;
  configured_selectors: number;
  configured_actions: number;
  created_sites: number;
}

