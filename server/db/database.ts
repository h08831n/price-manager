// Relational In-Memory + Synchronously Persisted Database Engine
import fs from 'fs';
import path from 'path';
import {
  Factory,
  Category,
  PriceTable,
  Product,
  Site,
  SourcePage,
  TableSource,
  ProductSelector,
  PageAction,
  GlobalSettings,
  Run,
  AppError,
  AppLog,
  PriceRecord,
  PriceChange,
  TableRevision,
  TableRevisionItem,
  ConfigHistory,
  ImportHistory
} from '../../src/types';

import { executeMigrations } from './migrations';

export interface RunLock {
  key: string;
  locked_at: string;
  expires_at: string;
  owner_run_id: number;
}

export interface DailyTableRun {
  id: number;
  price_table_id: number;
  run_date: string; // YYYY-MM-DD
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  attempt_count: number;
  last_attempt_at?: string;
  completed_at?: string;
}

export interface DailySourceRun {
  id: number;
  price_table_id: number;
  table_source_id: number;
  run_date: string; // YYYY-MM-DD
  status: 'PENDING' | 'RUNNING' | 'UPDATED' | 'DONE' | 'NOT_UPDATED' | 'FAILED' | 'BLOCKED';
  attempt_count: number;
  raw_update_text?: string;
  normalized_update_date?: string;
  fresh: boolean;
  first_check_at?: string;
  last_check_at?: string;
  last_price_fetch_at?: string;
  recheck_count: number;
  last_error?: string;
}

export interface DatabaseSchema {
  factories: Factory[];
  categories: Category[];
  price_tables: PriceTable[];
  products: Product[];
  sites: Site[];
  source_pages: SourcePage[];
  table_sources: TableSource[];
  product_selectors: ProductSelector[];
  page_actions: PageAction[];
  global_settings: GlobalSettings;
  runs: Run[];
  run_locks: RunLock[];
  daily_table_runs: DailyTableRun[];
  daily_source_runs: DailySourceRun[];
  price_records: PriceRecord[];
  price_changes: PriceChange[];
  table_revisions: TableRevision[];
  table_revision_items: TableRevisionItem[];
  errors: AppError[];
  logs: AppLog[];
  config_history: ConfigHistory[];
  import_history: ImportHistory[];
  schema_version?: number;
  schema_migrations?: Array<{ version: number; name: string; description: string; applied_at: string }>;
}

const DATA_DIR = path.join(process.cwd(), 'data');
const DEFAULT_DB_FILE = path.join(DATA_DIR, 'database.json');

export function migratePageActions(
  rawActions: any[],
  tableSources: TableSource[] = [],
  sourcePages: SourcePage[] = []
): PageAction[] {
  const migrated: PageAction[] = [];
  let maxId = rawActions.reduce((max, a) => Math.max(max, a.id || 0), 0);

  for (const act of rawActions) {
    if (act.scope === 'SITE_DEFAULT' || act.scope === 'TABLE_SOURCE') {
      migrated.push({
        id: act.id,
        scope: act.scope,
        site_id: act.site_id ?? null,
        table_source_id: act.table_source_id ?? null,
        order: act.order || 1,
        action_type: act.action_type || 'WAIT',
        selector_type: act.selector_type,
        selector: act.selector || '',
        value: act.value || '',
        active: act.active !== undefined ? Boolean(act.active) : true,
        created_at: act.created_at || new Date().toISOString(),
        updated_at: act.updated_at,
        source_page_id: act.source_page_id ?? null
      });
      continue;
    }

    // Legacy action without scope
    // Case A: Has table_source_id
    if (act.table_source_id) {
      const ts = tableSources.find((t) => t.id === act.table_source_id);
      migrated.push({
        id: act.id,
        scope: 'TABLE_SOURCE',
        table_source_id: act.table_source_id,
        site_id: ts ? ts.site_id : (act.site_id ?? null),
        order: act.order || 1,
        action_type: act.action_type || 'WAIT',
        selector_type: act.selector_type,
        selector: act.selector || '',
        value: act.value || '',
        active: act.active !== undefined ? Boolean(act.active) : true,
        created_at: act.created_at || new Date().toISOString(),
        updated_at: act.updated_at,
        source_page_id: act.source_page_id ?? null
      });
      continue;
    }

    // Case B: Has site_id and no source_page_id
    if (act.site_id && !act.source_page_id) {
      migrated.push({
        id: act.id,
        scope: 'SITE_DEFAULT',
        site_id: act.site_id,
        table_source_id: null,
        order: act.order || 1,
        action_type: act.action_type || 'WAIT',
        selector_type: act.selector_type,
        selector: act.selector || '',
        value: act.value || '',
        active: act.active !== undefined ? Boolean(act.active) : true,
        created_at: act.created_at || new Date().toISOString(),
        updated_at: act.updated_at,
        source_page_id: null
      });
      continue;
    }

    // Case C: Legacy action attached to source_page_id
    if (act.source_page_id) {
      const matchingSources = tableSources.filter((ts) => ts.source_page_id === act.source_page_id);
      if (matchingSources.length > 0) {
        matchingSources.forEach((ts, idx) => {
          maxId++;
          migrated.push({
            id: idx === 0 ? act.id : maxId,
            scope: 'TABLE_SOURCE',
            table_source_id: ts.id,
            site_id: ts.site_id,
            order: act.order || 1,
            action_type: act.action_type || 'WAIT',
            selector_type: act.selector_type,
            selector: act.selector || '',
            value: act.value || '',
            active: act.active !== undefined ? Boolean(act.active) : true,
            created_at: act.created_at || new Date().toISOString(),
            updated_at: act.updated_at,
            source_page_id: act.source_page_id
          });
        });
      } else {
        const sp = sourcePages.find((p) => p.id === act.source_page_id);
        const resolvedSiteId = sp ? sp.site_id : (act.site_id ?? 1);
        migrated.push({
          id: act.id,
          scope: 'SITE_DEFAULT',
          site_id: resolvedSiteId,
          table_source_id: null,
          order: act.order || 1,
          action_type: act.action_type || 'WAIT',
          selector_type: act.selector_type,
          selector: act.selector || '',
          value: act.value || '',
          active: act.active !== undefined ? Boolean(act.active) : true,
          created_at: act.created_at || new Date().toISOString(),
          updated_at: act.updated_at,
          source_page_id: act.source_page_id
        });
      }
      continue;
    }

    // Fallback default
    migrated.push({
      id: act.id || ++maxId,
      scope: 'SITE_DEFAULT',
      site_id: act.site_id ?? 1,
      table_source_id: null,
      order: act.order || 1,
      action_type: act.action_type || 'WAIT',
      selector_type: act.selector_type,
      selector: act.selector || '',
      value: act.value || '',
      active: act.active !== undefined ? Boolean(act.active) : true,
      created_at: act.created_at || new Date().toISOString(),
      updated_at: act.updated_at,
      source_page_id: act.source_page_id ?? null
    });
  }

  return migrated;
}

export class DatabaseManager {
  private data: DatabaseSchema;
  private dbFile: string;

  constructor(customPath?: string) {
    this.dbFile = customPath || process.env.DATABASE_FILE || DEFAULT_DB_FILE;
    this.ensureDirs();
    this.data = this.loadDatabase();
  }

  public getDatabaseFile(): string {
    return this.dbFile;
  }

  public setDatabaseFile(filePath: string): void {
    this.dbFile = filePath;
    this.ensureDirs();
    this.data = this.loadDatabase();
  }

  private ensureDirs() {
    const dir = path.dirname(this.dbFile);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const snapshotsDir = path.join(dir, 'snapshots');
    if (!fs.existsSync(snapshotsDir)) fs.mkdirSync(snapshotsDir, { recursive: true });
    const screenshotsDir = path.join(dir, 'screenshots');
    if (!fs.existsSync(screenshotsDir)) fs.mkdirSync(screenshotsDir, { recursive: true });
  }

  private getSecretsFile(): string {
    return path.join(path.dirname(this.dbFile), '.system_secrets.json');
  }

  public getSavedSecrets(): {
    admin_password?: string;
    wordpress_url?: string;
    wordpress_api_token?: string;
  } {
    try {
      const file = this.getSecretsFile();
      if (fs.existsSync(file)) {
        const raw = fs.readFileSync(file, 'utf-8');
        return JSON.parse(raw);
      }
    } catch (e) {
      console.warn('⚠️ Could not read system secrets vault:', e);
    }
    return {};
  }

  public saveSecrets(secrets: {
    admin_password?: string;
    wordpress_url?: string;
    wordpress_api_token?: string;
  }) {
    try {
      const file = this.getSecretsFile();
      const existing = this.getSavedSecrets();
      const updated = {
        ...existing,
        ...secrets,
        updated_at: new Date().toISOString()
      };
      fs.writeFileSync(file, JSON.stringify(updated, null, 2), 'utf-8');
    } catch (e) {
      console.warn('⚠️ Could not save system secrets vault:', e);
    }
  }

  private getDefaultSettings(): GlobalSettings {
    const secrets = this.getSavedSecrets();
    return {
      working_hours_start: '08:30',
      working_hours_end: '17:00',
      friday_enabled: false,
      default_retry_interval: 30,
      default_max_attempts: 5,
      default_price_guard_percent: 30,
      default_browser_timeout_sec: 30,
      default_page_load_wait_ms: 1500,
      default_recheck: false,
      wordpress_url: secrets.wordpress_url || process.env.WORDPRESS_URL || 'http://localhost:3000/api/mock-wordpress',
      wordpress_api_token: secrets.wordpress_api_token || process.env.WORDPRESS_API_TOKEN || 'secure-test-token-xyz',
      timezone: process.env.TZ || 'Asia/Tehran',
      admin_password: secrets.admin_password || process.env.ADMIN_PASSWORD || 'admin123',
      proxy_enabled: false,
      proxy_rotation_strategy: 'ROUND_ROBIN',
      proxy_auto_fetch_enabled: true,
      proxy_providers: ['proxyscrape_http', 'geonode_http', 'speedx_http', 'proxyscrape_socks5'],
      proxy_custom_list: '',
      proxy_custom_feed_urls: '',
      proxy_max_retries: 4,
      proxy_fallback_direct: true,
      proxy_verify_before_use: true
    };
  }

  private loadDatabase(): DatabaseSchema {
    if (fs.existsSync(this.dbFile)) {
      try {
        const raw = fs.readFileSync(this.dbFile, 'utf-8');
        let parsed = JSON.parse(raw);

        // Check for backup recovery if current file was truncated or has fewer products than server backup
        const backupCandidates = [
          path.join(process.cwd(), 'persistent_data', 'database.json'),
          path.join(process.cwd(), 'data_backup', 'database.json.bak'),
          path.join('/opt/price-collector/data_backup', 'database.json.bak'),
          path.join(process.cwd(), 'data_backup', 'database_latest.json')
        ];
        for (const bkp of backupCandidates) {
          try {
            if (fs.existsSync(bkp)) {
              const bkpRaw = fs.readFileSync(bkp, 'utf-8');
              const bkpParsed = JSON.parse(bkpRaw);
              if (
                Array.isArray(bkpParsed.products) &&
                bkpParsed.products.length > (parsed.products?.length || 0)
              ) {
                console.log(`🛡️ [DB Protection] Recovering rich product data (${bkpParsed.products.length} products) from backup: ${bkp}`);
                parsed = bkpParsed;
                break;
              }
            }
          } catch {}
        }

        const sites = (parsed.sites || []).map((s: any) => ({
          ...s,
          scrape_method: s.scrape_method === 'PLAYWRIGHT' ? 'PLAYWRIGHT' : 'FETCH',
          browser: 'Chromium'
        }));
        const table_sources = (parsed.table_sources || []).map((ts: any) => ({
          ...ts,
          update_time_xpath: ts.update_time_xpath ?? null
        }));
        const product_selectors = (parsed.product_selectors || []).map((ps: any) => ({
          ...ps,
          update_time_xpath: ps.update_time_xpath ?? null
        }));
        const source_pages = parsed.source_pages || [];
        const page_actions = migratePageActions(parsed.page_actions || [], table_sources, source_pages);

        // Enforce user secrets vault on loaded global settings
        const secrets = this.getSavedSecrets();
        const settings: GlobalSettings = {
          ...this.getDefaultSettings(),
          ...(parsed.global_settings || {})
        };

        // Recover custom password from backup if current is default
        if (!secrets.admin_password && (!settings.admin_password || settings.admin_password === 'admin123')) {
          for (const bkp of backupCandidates) {
            try {
              if (fs.existsSync(bkp)) {
                const bkpRaw = fs.readFileSync(bkp, 'utf-8');
                const bkpParsed = JSON.parse(bkpRaw);
                const bkpPass = bkpParsed.global_settings?.admin_password;
                if (bkpPass && bkpPass !== 'admin123') {
                  console.log(`🛡️ [DB Protection] Restored custom admin password from server backup: ${bkp}`);
                  secrets.admin_password = bkpPass;
                  this.saveSecrets({ admin_password: bkpPass });
                  break;
                }
              }
            } catch {}
          }
        }

        if (secrets.admin_password) {
          settings.admin_password = secrets.admin_password;
        } else if (settings.admin_password && settings.admin_password !== 'admin123') {
          this.saveSecrets({ admin_password: settings.admin_password });
        }

        if (secrets.wordpress_url) {
          settings.wordpress_url = secrets.wordpress_url;
        } else if (settings.wordpress_url && !settings.wordpress_url.includes('localhost:3000/api/mock-wordpress')) {
          this.saveSecrets({ wordpress_url: settings.wordpress_url });
        }

        if (secrets.wordpress_api_token) {
          settings.wordpress_api_token = secrets.wordpress_api_token;
        } else if (settings.wordpress_api_token && settings.wordpress_api_token !== 'secure-test-token-xyz') {
          this.saveSecrets({ wordpress_api_token: settings.wordpress_api_token });
        }

        const loadedSchema: DatabaseSchema = {
          factories: parsed.factories || [],
          categories: parsed.categories || [],
          price_tables: parsed.price_tables || [],
          products: parsed.products || [],
          sites,
          source_pages,
          table_sources,
          product_selectors,
          page_actions,
          global_settings: settings,
          runs: parsed.runs || [],
          run_locks: parsed.run_locks || [],
          daily_table_runs: parsed.daily_table_runs || [],
          daily_source_runs: parsed.daily_source_runs || [],
          price_records: parsed.price_records || [],
          price_changes: parsed.price_changes || [],
          table_revisions: parsed.table_revisions || [],
          table_revision_items: parsed.table_revision_items || [],
          errors: parsed.errors || [],
          logs: parsed.logs || [],
          config_history: parsed.config_history || [],
          import_history: parsed.import_history || [],
          schema_version: parsed.schema_version,
          schema_migrations: parsed.schema_migrations
        };

        const backupDir = path.join(path.dirname(this.dbFile), 'backups');
        const migrationResult = executeMigrations(loadedSchema, backupDir);
        if (migrationResult.applied.length > 0) {
          try {
            fs.writeFileSync(this.dbFile, JSON.stringify(loadedSchema, null, 2), 'utf-8');
            console.log(`💾 [DB Migration] Saved updated database schema to ${this.dbFile}`);
          } catch (err) {
            console.warn('⚠️ Could not persist migrated database immediately:', err);
          }
        }
        return loadedSchema;
      } catch (e) {
        console.error(`Error loading ${this.dbFile}, initializing fresh data store:`, e);
      }
    }

    const initial: DatabaseSchema = {
      factories: [],
      categories: [],
      price_tables: [],
      products: [],
      sites: [],
      source_pages: [],
      table_sources: [],
      product_selectors: [],
      page_actions: [],
      global_settings: this.getDefaultSettings(),
      runs: [],
      run_locks: [],
      daily_table_runs: [],
      daily_source_runs: [],
      price_records: [],
      price_changes: [],
      table_revisions: [],
      table_revision_items: [],
      errors: [],
      logs: [],
      config_history: [],
      import_history: [],
      schema_version: 6,
      schema_migrations: []
    };

    executeMigrations(initial);
    this.persistSync(initial);
    return initial;
  }

  public persistSync(dataToSave: DatabaseSchema = this.data) {
    try {
      this.ensureDirs();
      const tempPath = `${this.dbFile}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(dataToSave, null, 2), 'utf-8');
      fs.renameSync(tempPath, this.dbFile);
    } catch (err) {
      console.error(`Failed to persist ${this.dbFile}:`, err);
    }
  }

  public save() {
    this.persistSync(this.data);
  }

  public resetWith(newData: DatabaseSchema): void {
    this.data = JSON.parse(JSON.stringify(newData));
    this.persistSync(this.data);
  }

  public reload(): void {
    this.data = this.loadDatabase();
  }

  // Get raw schema references
  public getSchema(): DatabaseSchema {
    return this.data;
  }

  // Next auto-increment ID helper
  public getNextId(collection: keyof DatabaseSchema): number {
    const list = this.data[collection] as any[];
    if (!Array.isArray(list) || list.length === 0) return 1;
    const max = Math.max(...list.map((item) => (typeof item.id === 'number' ? item.id : 0)));
    return max + 1;
  }

  // Run locking
  public acquireLock(key: string, ownerRunId: number, ttlSeconds: number = 180): boolean {
    const now = new Date();
    this.cleanExpiredLocks();

    const existing = this.data.run_locks.find((l) => l.key === key);
    if (existing) {
      if (new Date(existing.expires_at) > now && existing.owner_run_id !== ownerRunId) {
        return false; // Still locked by another run
      }
      // Update lock
      existing.locked_at = now.toISOString();
      existing.expires_at = new Date(now.getTime() + ttlSeconds * 1000).toISOString();
      existing.owner_run_id = ownerRunId;
    } else {
      this.data.run_locks.push({
        key,
        locked_at: now.toISOString(),
        expires_at: new Date(now.getTime() + ttlSeconds * 1000).toISOString(),
        owner_run_id: ownerRunId
      });
    }

    this.save();
    return true;
  }

  public releaseLock(key: string, ownerRunId: number): void {
    this.data.run_locks = this.data.run_locks.filter(
      (l) => !(l.key === key && l.owner_run_id === ownerRunId)
    );
    this.save();
  }

  public cleanExpiredLocks(): void {
    const now = new Date().toISOString();
    this.data.run_locks = this.data.run_locks.filter((l) => l.expires_at > now);
  }

  // Logging helper
  public log(
    level: 'INFO' | 'WARNING' | 'ERROR',
    message: string,
    metadata?: Record<string, any>,
    context?: {
      run_id?: number;
      price_table_id?: number;
      table_source_id?: number;
      site_id?: number;
      product_id?: number;
    }
  ): AppLog {
    const entry: AppLog = {
      id: this.getNextId('logs'),
      level,
      message,
      metadata: metadata || {},
      run_id: context?.run_id,
      price_table_id: context?.price_table_id,
      table_source_id: context?.table_source_id,
      site_id: context?.site_id,
      product_id: context?.product_id,
      created_at: new Date().toISOString()
    };
    this.data.logs.unshift(entry);
    // Limit logs in memory to 2000 items
    if (this.data.logs.length > 2000) {
      this.data.logs = this.data.logs.slice(0, 2000);
    }
    this.save();
    return entry;
  }

  // Config audit logging
  public logConfigChange(
    entity_type: string,
    entity_id: number,
    field_changed: string,
    old_value: any,
    new_value: any,
    changed_by: string = 'مدیر سیستم'
  ): void {
    this.data.config_history.unshift({
      id: this.getNextId('config_history'),
      entity_type,
      entity_id,
      field_changed,
      old_value: String(old_value ?? ''),
      new_value: String(new_value ?? ''),
      changed_at: new Date().toISOString(),
      changed_by
    });
    this.save();
  }
}

export const db = new DatabaseManager();
