// Core Scraper Engine with Page Actions, Snapshots, and Shared Page Optimization
import fs from 'fs';
import path from 'path';
import { db } from '../db/database';
import { FIXTURE_PAGES } from '../fixtures/fixtures';
import { extractXPathFromHtml, XPathResult } from './xpathExtractor';
import { evaluateFreshness, FreshnessResult } from './freshness';
import { parseProductPrice } from './priceParser';
import { TableSource, SourcePage, ProductSelector, PageAction, Site } from '../../src/types';
import { loadSourcePage, LoadedPage, PageActionError } from './pageLoader';
import { resolveEffectivePageActions } from './pageActions';
import {
  proxyManager,
  fetchHtmlViaProxy,
  maskProxyUrl,
  getRotatingUserAgent
} from './proxyManager';

const SNAPSHOTS_DIR = path.join(process.cwd(), 'data', 'snapshots');
const SCREENSHOTS_DIR = path.join(process.cwd(), 'data', 'screenshots');

if (!fs.existsSync(SNAPSHOTS_DIR)) fs.mkdirSync(SNAPSHOTS_DIR, { recursive: true });
if (!fs.existsSync(SCREENSHOTS_DIR)) fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });

export interface StructuredScraperError {
  type:
    | 'UPDATE_XPATH_NOT_FOUND'
    | 'PRODUCT_UPDATE_XPATH_NOT_FOUND'
    | 'PRICE_XPATH_NOT_FOUND'
    | 'INVALID_PRICE'
    | 'PAGE_ACTION_FAILED'
    | 'PAGE_LOAD_FAILED'
    | 'PAGE_TIMEOUT';
  message: string;
  table_source_id: number;
  site_id: number;
  source_page_id: number;
  product_id?: number;
  post_id?: number;
  selector_id?: number;
  xpath?: string;
  action_id?: number;
  action_order?: number;
  action_type?: string;
}

export interface ScrapedProductResult {
  product_id: number;
  post_id: number;
  selector_id: number;
  price_xpath: string;
  raw_value: string;
  parsed_price: number;
  valid: boolean;
  product_update_date?: string | null;
  product_update_time?: string | null;
  product_fresh?: boolean | null;
  error?: string;
}

export interface SourceScrapeResult {
  table_source_id: number;
  site_id: number;
  source_page_id: number;
  url: string;
  success: boolean;
  fresh: boolean;
  updateResult: FreshnessResult;
  products: ScrapedProductResult[];
  errors: string[];
  structuredErrors: StructuredScraperError[];
  htmlSnapshotPath?: string;
  screenshotPath?: string;
  pageHtml?: string;
  duration_ms: number;
}

async function directFetchHtml(url: string, timeoutMs: number): Promise<string> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': getRotatingUserAgent(),
        'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7'
      }
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`خطای بارگذاری صفحه با وضعیت HTTP ${response.status} ${response.statusText}`);
    }

    return await response.text();
  } catch (err: any) {
    clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      throw new Error(`مهلت بارگذاری صفحه به پایان رسید (${timeoutMs / 1000} ثانیه)`);
    }
    throw err;
  }
}

export async function fetchHtmlForUrl(
  url: string,
  timeoutMs: number = 30000,
  options?: { site?: Partial<Site> | null; forceDirect?: boolean; onProxyUsed?: (maskedProxy: string) => void }
): Promise<string> {
  // 1. Check if it is a local fixture URL (e.g. /fixtures/source-a.html or http://localhost:3000/fixtures/source-a.html)
  const fixtureMatch = url.match(/\/fixtures\/([^\/\?#]+)/);
  if (fixtureMatch && FIXTURE_PAGES[fixtureMatch[1]]) {
    return FIXTURE_PAGES[fixtureMatch[1]];
  }

  // 2. Proxy rotation path when enabled globally or on this site
  if (!options?.forceDirect && proxyManager.shouldUseProxyForSite(options?.site)) {
    const cfg = proxyManager.getProxySettings();
    const proxies = await proxyManager.acquireProxiesForAttempt(cfg.maxRetries, { allowSocks4: false });
    const errors: string[] = [];

    for (const proxy of proxies) {
      const masked = maskProxyUrl(proxy);
      const attemptStart = Date.now();
      try {
        const perProxyTimeout = Math.min(timeoutMs, 18000);
        const res = await fetchHtmlViaProxy(url, perProxyTimeout, proxy);
        if (res.status >= 200 && res.status < 400 && res.text) {
          proxyManager.markProxySuccess(proxy, Date.now() - attemptStart);
          options?.onProxyUsed?.(masked);
          console.log(`[Proxy FETCH] Loaded ${url} via ${masked} in ${Date.now() - attemptStart}ms`);
          return res.text;
        }
        proxyManager.markProxyFailed(proxy);
        errors.push(`${masked}: HTTP ${res.status}`);
      } catch (err: any) {
        proxyManager.markProxyFailed(proxy);
        errors.push(`${masked}: ${err?.name === 'AbortError' ? 'Timeout' : err?.message || 'Error'}`);
      }
    }

    if (!cfg.fallbackDirect) {
      throw new Error(
        proxies.length === 0
          ? 'پروکسی سالمی در استخر موجود نیست (اتصال مستقیم نیز غیرفعال است).'
          : `بارگذاری صفحه با ${proxies.length} پروکسی ناموفق بود: ${errors.slice(0, 3).join(' | ')}`
      );
    }

    console.warn(`[Proxy FETCH] All ${proxies.length} proxy attempts failed for ${url}; falling back to direct connection.`);
  }

  // 3. Direct fetch fallback / default
  return directFetchHtml(url, timeoutMs);
}

export async function scrapeTableSource(
  tableSource: TableSource,
  runId: number,
  preloadedHtml?: string,
  options?: { forceDate?: boolean }
): Promise<SourceScrapeResult> {
  const startTime = Date.now();
  const schema = db.getSchema();
  const sourcePage = schema.source_pages.find((p) => p.id === tableSource.source_page_id);
  const site = schema.sites.find((s) => s.id === tableSource.site_id) || {
    id: tableSource.site_id,
    name: 'سایت',
    base_url: '',
    scrape_method: 'FETCH' as const,
    browser: 'Chromium' as const,
    timeout: 30,
    wait_after_load: 1000,
    active: true,
    created_at: '',
    updated_at: ''
  };

  const selectors = schema.product_selectors.filter(
    (sel) => sel.table_source_id === tableSource.id && sel.active
  );
  const actions = resolveEffectivePageActions(tableSource.id);

  const url = sourcePage?.url || (tableSource as any).url || (tableSource as any).source_page_url || site?.base_url || '';
  const timeoutMs = (tableSource.timeout_override || site?.timeout || 30) * 1000;

  const result: SourceScrapeResult = {
    table_source_id: tableSource.id,
    site_id: tableSource.site_id,
    source_page_id: tableSource.source_page_id,
    url,
    success: false,
    fresh: false,
    updateResult: {
      raw_text: '',
      normalized_date: null,
      normalized_time: null,
      fresh: false,
      reason: 'هنوز بررسی نشده'
    },
    products: [],
    errors: [],
    structuredErrors: [],
    duration_ms: 0
  };

  if (!url) {
    const noUrlMsg = 'آدرس صفحه مبدا (URL) یافت نشد';
    result.errors.push(noUrlMsg);
    result.structuredErrors.push({
      type: 'PAGE_LOAD_FAILED',
      message: noUrlMsg,
      table_source_id: tableSource.id,
      site_id: tableSource.site_id,
      source_page_id: tableSource.source_page_id
    });
    result.duration_ms = Date.now() - startTime;
    return result;
  }

  let loadedPage: LoadedPage | null = null;

  try {
    db.log(
      'INFO',
      `بارگذاری صفحه منبع: ${url} (روش: ${site?.scrape_method || 'FETCH'})`,
      { url, table_source_id: tableSource.id, scrape_method: site?.scrape_method },
      { run_id: runId, table_source_id: tableSource.id, site_id: tableSource.site_id }
    );

    // Single page load for this table source
    loadedPage = await loadSourcePage(url, site, actions, timeoutMs, preloadedHtml);

    if (loadedPage.proxyUsed) {
      db.log(
        'INFO',
        `صفحه با موفقیت از طریق پروکسی ${loadedPage.proxyUsed} بارگذاری شد.`,
        { url, proxy: loadedPage.proxyUsed, scrape_method: loadedPage.scrapeMethod },
        { run_id: runId, table_source_id: tableSource.id, site_id: tableSource.site_id }
      );
    }

    // 1. Table-Level Freshness Check (Rule 1 & Rule 2)
    if (tableSource.update_time_xpath && tableSource.update_time_xpath.trim()) {
      const updateExtraction = await loadedPage.evaluateXPath(tableSource.update_time_xpath.trim());
      if (!updateExtraction.success || !updateExtraction.firstValue) {
        const snapshot = await loadedPage.captureSnapshot(`update_xpath_fail_${tableSource.id}`);
        result.htmlSnapshotPath = snapshot.htmlPath;
        result.screenshotPath = snapshot.screenshotPath;
        const msg = `المان تاریخ و زمان بروزرسانی جدول با XPath (${tableSource.update_time_xpath}) یافت نشد`;
        result.errors.push(msg);
        result.structuredErrors.push({
          type: 'UPDATE_XPATH_NOT_FOUND',
          message: msg,
          table_source_id: tableSource.id,
          site_id: tableSource.site_id,
          source_page_id: tableSource.source_page_id,
          xpath: tableSource.update_time_xpath
        });
        if (selectors.length === 0) {
          throw new Error(msg);
        }
      } else {
        result.updateResult = evaluateFreshness(updateExtraction.firstValue);
        
        if (options?.forceDate) {
          result.fresh = true;
          result.updateResult.fresh = true;
          result.updateResult.reason = `اجرای دستی اجباری توسط کاربر (صرف‌نظر از تاریخ: ${result.updateResult.raw_text})`;
          db.log(
            'INFO',
            `[استخراج اجباری] تاریخ منبع بررسی شد اما شرط تاریخ با درخواست کاربر نادیده گرفته شد: ${result.updateResult.raw_text}`,
            result.updateResult,
            { run_id: runId, table_source_id: tableSource.id, site_id: tableSource.site_id }
          );
        } else {
          result.fresh = result.updateResult.fresh;

          db.log(
            result.fresh ? 'INFO' : 'WARNING',
            `بررسی تازگی جدول منبع: ${result.updateResult.raw_text} -> ${result.fresh ? 'بروز (امروز)' : 'قدیمی'} (${result.updateResult.reason})`,
            result.updateResult,
            { run_id: runId, table_source_id: tableSource.id, site_id: tableSource.site_id }
          );

          // If table-level update is stale: mark NOT_UPDATED and do not extract products
          if (!result.fresh) {
            result.success = true; // Completed without crash, but not updated yet today
            result.duration_ms = Date.now() - startTime;
            return result;
          }
        }
      }
    } else {
      // Table update XPath not configured: proceed directly to products
      result.fresh = true;
      result.updateResult = {
        raw_text: 'بدون XPath تاریخ جدول',
        normalized_date: null,
        normalized_time: null,
        fresh: true,
        reason: 'فاقد سلکتور تاریخ جدول'
      };
    }

    // 2. Product-Level Extractions (Rule 3)
    let freshProductCount = 0;

    for (const selector of selectors) {
      // Product-Level Date Freshness Check
      let productFresh = true;
      let prodUpdateDate: string | null = null;
      let prodUpdateTime: string | null = null;

      if (selector.update_time_xpath && selector.update_time_xpath.trim()) {
        const prodDateExt = await loadedPage.evaluateXPath(selector.update_time_xpath.trim());
        if (!prodDateExt.success || !prodDateExt.firstValue) {
          const errMsg = `المان تاریخ محصول با XPath (${selector.update_time_xpath}) یافت نشد`;
          result.errors.push(errMsg);
          result.structuredErrors.push({
            type: 'PRODUCT_UPDATE_XPATH_NOT_FOUND',
            message: errMsg,
            table_source_id: tableSource.id,
            site_id: tableSource.site_id,
            source_page_id: tableSource.source_page_id,
            product_id: selector.product_id,
            post_id: selector.post_id,
            selector_id: selector.id,
            xpath: selector.update_time_xpath || ''
          });
          selector.last_status = 'NOT_FOUND';
          selector.last_extracted_value = null;
          selector.last_extracted_at = new Date().toISOString();
          continue;
        }

        const evaluatedProdDate = evaluateFreshness(prodDateExt.firstValue);
        selector.last_update_text = prodDateExt.firstValue;
        selector.last_update_date = evaluatedProdDate.normalized_date;
        selector.last_update_time = evaluatedProdDate.normalized_time;
        selector.last_fresh = evaluatedProdDate.fresh;
        prodUpdateDate = evaluatedProdDate.normalized_date;
        prodUpdateTime = evaluatedProdDate.normalized_time;
        productFresh = evaluatedProdDate.fresh;

        if (options?.forceDate) {
          productFresh = true;
          selector.last_fresh = true;
          db.log(
            'INFO',
            `[استخراج اجباری کالا] استخراج قیمت کالا ${selector.product_id} بدون شرط تاریخ انجام می‌شود (تاریخ صفحه: ${evaluatedProdDate.raw_text}).`,
            { selector_id: selector.id, raw_date: evaluatedProdDate.raw_text },
            { run_id: runId, table_source_id: tableSource.id, site_id: tableSource.site_id }
          );
        } else if (!productFresh) {
          selector.last_status = 'NOT_UPDATED';
          selector.last_extracted_at = new Date().toISOString();
          result.products.push({
            product_id: selector.product_id,
            post_id: selector.post_id,
            selector_id: selector.id,
            price_xpath: selector.price_xpath,
            raw_value: '',
            parsed_price: 0,
            valid: false,
            product_update_date: prodUpdateDate,
            product_update_time: prodUpdateTime,
            product_fresh: false,
            error: `محصول بروزرسانی امروز نشده است: ${evaluatedProdDate.raw_text}`
          });
          db.log(
            'INFO',
            `تاریخ محصول ${selector.product_id} قدیمی است (${evaluatedProdDate.raw_text})؛ قیمت از این منبع استخراج نشد.`,
            { selector_id: selector.id, raw_date: evaluatedProdDate.raw_text },
            { run_id: runId, table_source_id: tableSource.id, site_id: tableSource.site_id }
          );
          continue;
        }
      } else {
        // Inherit table date if present
        prodUpdateDate = result.updateResult.normalized_date;
        prodUpdateTime = result.updateResult.normalized_time;
      }

      // Extract Product Price
      const priceExtraction = await loadedPage.evaluateXPath(selector.price_xpath);

      if (!priceExtraction.success || !priceExtraction.firstValue) {
        const errorMsg = `قیمت محصول با XPath (${selector.price_xpath}) یافت نشد`;
        result.products.push({
          product_id: selector.product_id,
          post_id: selector.post_id,
          selector_id: selector.id,
          price_xpath: selector.price_xpath,
          raw_value: '',
          parsed_price: 0,
          valid: false,
          product_update_date: prodUpdateDate,
          product_update_time: prodUpdateTime,
          product_fresh: productFresh,
          error: errorMsg
        });
        result.errors.push(errorMsg);
        result.structuredErrors.push({
          type: 'PRICE_XPATH_NOT_FOUND',
          message: errorMsg,
          table_source_id: tableSource.id,
          site_id: tableSource.site_id,
          source_page_id: tableSource.source_page_id,
          product_id: selector.product_id,
          post_id: selector.post_id,
          selector_id: selector.id,
          xpath: selector.price_xpath
        });

        selector.last_extracted_value = null;
        selector.last_status = 'NOT_FOUND';
        selector.last_extracted_at = new Date().toISOString();
        continue;
      }

      const parsed = parseProductPrice(priceExtraction.firstValue);
      result.products.push({
        product_id: selector.product_id,
        post_id: selector.post_id,
        selector_id: selector.id,
        price_xpath: selector.price_xpath,
        raw_value: parsed.raw,
        parsed_price: parsed.price,
        valid: parsed.valid,
        product_update_date: prodUpdateDate,
        product_update_time: prodUpdateTime,
        product_fresh: productFresh,
        error: parsed.error
      });

      if (!parsed.valid) {
        const invMsg = `قیمت نامعتبر برای محصول ${selector.product_id}: ${parsed.error}`;
        result.errors.push(invMsg);
        result.structuredErrors.push({
          type: 'INVALID_PRICE',
          message: invMsg,
          table_source_id: tableSource.id,
          site_id: tableSource.site_id,
          source_page_id: tableSource.source_page_id,
          product_id: selector.product_id,
          post_id: selector.post_id,
          selector_id: selector.id,
          xpath: selector.price_xpath
        });
      } else {
        freshProductCount++;
      }

      // Update selector status in DB
      selector.last_extracted_value = parsed.raw;
      selector.last_parsed_price = parsed.valid ? parsed.price : null;
      selector.last_status = parsed.valid ? 'VALID' : 'INVALID';
      selector.last_extracted_at = new Date().toISOString();
    }

    // 3. Overall Source Freshness & Status Calculation (Rule 4)
    const allSelectorsHadProductDate =
      selectors.length > 0 && selectors.every((s) => s.update_time_xpath && s.update_time_xpath.trim());

    if (allSelectorsHadProductDate && freshProductCount === 0) {
      // If all products had individual dates and all were stale -> source is NOT_UPDATED
      result.fresh = false;
      result.success = true;
    } else {
      result.fresh = freshProductCount > 0 || (result.fresh && selectors.length === 0);
      result.success = result.errors.length === 0 || freshProductCount > 0;
    }
  } catch (err: any) {
    result.errors.push(err.message);
    result.success = false;

    const errorLoadedPage = loadedPage || (err.loadedPage as LoadedPage | undefined);

    if (err instanceof PageActionError) {
      result.structuredErrors.push({
        type: 'PAGE_ACTION_FAILED',
        message: err.message,
        table_source_id: tableSource.id,
        site_id: tableSource.site_id,
        source_page_id: tableSource.source_page_id,
        action_id: err.action?.id,
        action_order: err.action?.order,
        action_type: err.action?.action_type,
        xpath: err.action?.selector
      });
    } else if (result.structuredErrors.length === 0) {
      const errType = err.message.includes('مهلت بارگذاری')
        ? 'PAGE_TIMEOUT'
        : 'PAGE_LOAD_FAILED';
      result.structuredErrors.push({
        type: errType,
        message: err.message,
        table_source_id: tableSource.id,
        site_id: tableSource.site_id,
        source_page_id: tableSource.source_page_id
      });
    }

    if (errorLoadedPage && !result.htmlSnapshotPath) {
      try {
        const snapshot = await errorLoadedPage.captureSnapshot(`error_${tableSource.id}`);
        result.htmlSnapshotPath = snapshot.htmlPath;
        result.screenshotPath = snapshot.screenshotPath;
      } catch {
        // Snapshot failed
      }
    }

    if (err.loadedPage) {
      await err.loadedPage.close().catch(() => {});
    }
  } finally {
    if (loadedPage) {
      result.pageHtml = loadedPage.content;
      await loadedPage.close().catch(() => {});
    }
  }

  result.duration_ms = Date.now() - startTime;
  return result;
}
