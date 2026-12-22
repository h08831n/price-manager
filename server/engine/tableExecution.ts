// Complete Price Table Execution Engine implementing Requirements #18-#27 and #81-#86
import { db } from '../db/database';
import { scrapeTableSource } from '../scraper/engine';
import { getEffectiveConfig, checkPriceGuard, calculateMinimumPrices, calculatePriceWithVat } from './priceGuard';
import { publishTableToWordPress, updateWordPressTableTime, WordPressProductPayload } from '../wordpress/client';
import { Run, RunTriggerType, AppError, TableRevision, PriceTable, Product } from '../../src/types';

/**
 * Resolves the products associated with a price table following the 3 WordPress template modes
 * discovered in generateDataTable.php:
 * 1. Mode 1 (Manual / Explicit): ACF repeater/relationship field `products` (`products_product`)
 * 2. Mode 2 (Attributes): ACF repeater `product_by_attr` (taxonomy & term) + company & category
 * 3. Mode 3 (Taxonomy Default): company taxonomy (factory_id) + product_cat taxonomy (category_id)
 */
export function resolveProductsForTable(priceTable: PriceTable, allProducts: Product[]): Product[] {
  // Mode 1: Manual Products selection (ACF get_field('products'))
  if (priceTable.manual_product_ids && priceTable.manual_product_ids.length > 0) {
    const manualList: Product[] = [];
    for (const manualId of priceTable.manual_product_ids) {
      const found = allProducts.find(
        (p) => p.post_id === manualId || p.destination_id === manualId || p.id === manualId
      );
      if (found && found.active) {
        manualList.push(found);
      }
    }
    if (manualList.length > 0) return manualList;
  }

  // Mode 2: Attribute-based filtering (ACF product_by_attr repeater)
  if (priceTable.product_by_attr && priceTable.product_by_attr.length > 0) {
    const attrFiltered = allProducts.filter((p) => {
      if (!p.active) return false;
      if (priceTable.factory_id && p.factory_id !== priceTable.factory_id) return false;
      if (priceTable.category_id && p.category_id !== priceTable.category_id) return false;

      // Check attribute terms
      for (const rule of priceTable.product_by_attr!) {
        const terms = rule.term.split(',').map((t) => t.trim().toLowerCase());
        const attrVal = String(
          p.attributes?.[rule.taxonomy] || p.attributes?.['pa_' + rule.taxonomy] || ''
        ).toLowerCase();
        if (!terms.some((t) => attrVal.includes(t))) return false;
      }
      return true;
    });
    if (attrFiltered.length > 0) return attrFiltered;
  }

  // Mode 3: Automatic Taxonomy Match (company + product_cat) or direct price_table_id
  return allProducts.filter((p) => {
    if (!p.active) return false;
    if (p.price_table_id === priceTable.id) return true;
    if (
      priceTable.factory_id &&
      priceTable.category_id &&
      p.factory_id === priceTable.factory_id &&
      p.category_id === priceTable.category_id
    ) {
      return true;
    }
    if (
      priceTable.factory_id &&
      p.factory_id === priceTable.factory_id &&
      priceTable.category_name &&
      p.category_name &&
      priceTable.category_name.trim().toLowerCase() === p.category_name.trim().toLowerCase()
    ) {
      return true;
    }
    return false;
  });
}

export interface ExecuteTableOptions {
  triggerType: RunTriggerType;
  attemptNumber?: number;
  specificSourceId?: number; // If manual single source run
  forceDate?: boolean; // Force extraction and recording even if source date is stale/not fresh
  bypassPriceGuard?: boolean; // Bypass Price Guard threshold blocking on explicit forced runs
}

export async function executePriceTable(
  priceTableId: number,
  options: ExecuteTableOptions
): Promise<Run> {
  const schema = db.getSchema();
  const priceTable = schema.price_tables.find((t) => t.id === priceTableId);

  if (!priceTable) {
    throw new Error(`جدول قیمت با شناسه ${priceTableId} یافت نشد.`);
  }

  // Active Check: Inactive tables must not crawl prices or publish
  if (!priceTable.active) {
    db.log(
      'WARNING',
      `جدول قیمت «${priceTable.name}» در وضعیت غیرفعال قرار دارد. سیستم برای جداول غیرفعال قیمت دریافت نمی‌کند.`,
      { priceTableId }
    );
    throw new Error(
      `جدول قیمت «${priceTable.name}» غیرفعال است. برای اینکه سیستم برای این جدول و محصولاتش قیمت دریافت کند، ابتدا آن را فعال نمایید.`
    );
  }

  const runId = db.getNextId('runs');
  const startTime = Date.now();
  const todayStr = new Date().toISOString().split('T')[0];

  // 1. Run Lock
  const lockKey = `price_table:${priceTableId}`;
  const locked = db.acquireLock(lockKey, runId, 300);
  if (!locked) {
    throw new Error(`جدول قیمت «${priceTable.name}» در حال حاضر توسط پردازش دیگری در حال اجراست.`);
  }

  // Create Run Record
  const runRecord: Run = {
    id: runId,
    trigger_type: options.triggerType,
    status: 'RUNNING',
    price_table_id: priceTableId,
    price_table_name: priceTable.name,
    attempt_number: options.attemptNumber || 1,
    started_at: new Date().toISOString(),
    products_expected: 0,
    products_extracted: 0,
    products_failed: 0,
    error_count: 0
  };
  schema.runs.unshift(runRecord);
  db.save();

  db.log(
    'INFO',
    `شروع اجرای جدول قیمت «${priceTable.name}» (تلاش شماره ${runRecord.attempt_number}) [نوع: ${options.triggerType}]`,
    { priceTableId, attempt: runRecord.attempt_number, triggerType: options.triggerType },
    { run_id: runId, price_table_id: priceTableId }
  );

  try {
    const tableProducts = resolveProductsForTable(priceTable, schema.products);
    runRecord.products_expected = tableProducts.length;

    let activeSources = schema.table_sources.filter(
      (ts) => ts.price_table_id === priceTableId && ts.active
    );

    if (options.specificSourceId) {
      activeSources = activeSources.filter((s) => s.id === options.specificSourceId);
    }

    // 2. Identify which sources to check in this attempt (Requirement #20 & #21 & #81)
    const sourcesToCheck = activeSources.filter((source) => {
      // If manual run, check unconditionally
      if (options.triggerType === 'MANUAL_TABLE' || options.triggerType === 'MANUAL_SOURCE') {
        return true;
      }

      // Find daily source run
      const dailySource = schema.daily_source_runs.find(
        (ds) => ds.price_table_id === priceTableId && ds.table_source_id === source.id && ds.run_date === todayStr
      );

      if (!dailySource) return true; // Never checked today
      if (dailySource.status === 'DONE' || dailySource.status === 'UPDATED' || dailySource.fresh) {
        // Already updated today: do not re-scrape on scheduled/recheck runs
        return false;
      }

      // If pending or failed, check again if under max attempts
      const effectiveCfg = getEffectiveConfig(source, priceTable);
      return dailySource.attempt_count < effectiveCfg.max_attempts;
    });

    db.log(
      'INFO',
      `تعداد ${sourcesToCheck.length} منبع از مجموع ${activeSources.length} منبع در این دور بررسی خواهند شد.`,
      { sourcesToCheckCount: sourcesToCheck.length },
      { run_id: runId, price_table_id: priceTableId }
    );

    // Shared Page Optimization (Requirement #10 & #54): Group by source_page_id or URL
    const pageCache = new Map<any, string>();
    const scrapeResults = [];
    let newlyExtractedRecordsCount = 0;
    let updatedSourcesInThisRun = 0;
    const isForced = Boolean(options.forceDate || options.bypassPriceGuard);
    const isManualRun = options.triggerType === 'MANUAL_TABLE' || options.triggerType === 'MANUAL_SOURCE';

    for (const source of sourcesToCheck) {
      let preloadedHtml: string | undefined = undefined;
      if (source.source_page_id && pageCache.has(source.source_page_id)) {
        preloadedHtml = pageCache.get(source.source_page_id);
      } else if (source.url && pageCache.has(source.url)) {
        preloadedHtml = pageCache.get(source.url);
      }

      // Ensure daily record exists
      let dailySource = schema.daily_source_runs.find(
        (ds) => ds.price_table_id === priceTableId && ds.table_source_id === source.id && ds.run_date === todayStr
      );
      if (!dailySource) {
        dailySource = {
          id: db.getNextId('daily_source_runs'),
          price_table_id: priceTableId,
          table_source_id: source.id,
          run_date: todayStr,
          status: 'RUNNING',
          attempt_count: 0,
          fresh: false,
          recheck_count: 0
        };
        schema.daily_source_runs.push(dailySource);
      }

      dailySource.status = 'RUNNING';
      dailySource.attempt_count += 1;
      dailySource.last_check_at = new Date().toISOString();
      if (!dailySource.first_check_at) dailySource.first_check_at = dailySource.last_check_at;
      if (dailySource.fresh && source.recheck_enabled) {
        dailySource.recheck_count += 1;
      }

      const res = await scrapeTableSource(source, runId, preloadedHtml, { forceDate: options.forceDate });
      scrapeResults.push({ source, res });

      // Cache page HTML for shared page optimization so duplicate requests to same page are eliminated
      if (res.pageHtml) {
        if (source.source_page_id) {
          pageCache.set(source.source_page_id, res.pageHtml);
        }
        if (source.url) {
          // Also allow lookup by URL hash/string if shared URL
          pageCache.set(source.url as any, res.pageHtml);
        }
      }

      // Update daily source record
      dailySource.raw_update_text = res.updateResult.raw_text;
      dailySource.normalized_update_date = res.updateResult.normalized_date || undefined;
      dailySource.fresh = options.forceDate ? true : res.fresh;

      if (!res.success && (res.errors.length > 0 || res.structuredErrors?.length > 0)) {
        dailySource.status = 'FAILED';
        dailySource.last_error =
          res.structuredErrors?.[0]?.message ||
          res.errors[0] ||
          'خطا در استخراج مقادیر یا المان‌های صفحه';
        // Create error in error center with rich structured details
        if (res.structuredErrors && res.structuredErrors.length > 0) {
          for (const sErr of res.structuredErrors) {
            createErrorRecord({
              run_id: runId,
              price_table_id: priceTableId,
              site_id: sErr.site_id || source.site_id,
              source_page_id: sErr.source_page_id || source.source_page_id,
              product_id: sErr.product_id,
              post_id: sErr.post_id,
              error_type: sErr.type as any,
              error_message: sErr.message,
              xpath: sErr.xpath,
              attempt_number: dailySource.attempt_count,
              execution_stage: 'SCRAPING',
              screenshot_path: res.screenshotPath,
              html_snapshot_path: res.htmlSnapshotPath
            });
          }
        } else {
          for (const errMsg of res.errors) {
            const errType = errMsg.includes('المان تاریخ محصول')
              ? 'PRODUCT_UPDATE_XPATH_NOT_FOUND'
              : errMsg.includes('المان تاریخ و زمان بروزرسانی جدول')
              ? 'UPDATE_XPATH_NOT_FOUND'
              : errMsg.includes('قیمت محصول')
              ? 'PRICE_XPATH_NOT_FOUND'
              : errMsg.includes('دستور صفحه')
              ? 'PAGE_ACTION_FAILED'
              : errMsg.includes('مهلت بارگذاری')
              ? 'PAGE_TIMEOUT'
              : 'PAGE_LOAD_FAILED';

            createErrorRecord({
              run_id: runId,
              price_table_id: priceTableId,
              site_id: source.site_id,
              source_page_id: source.source_page_id,
              error_type: errType as any,
              error_message: errMsg,
              attempt_number: dailySource.attempt_count,
              execution_stage: 'SCRAPING',
              screenshot_path: res.screenshotPath,
              html_snapshot_path: res.htmlSnapshotPath
            });
          }
        }
      } else if (!res.fresh && !options.forceDate) {
        dailySource.status = 'NOT_UPDATED';
        dailySource.last_error = undefined;
      } else {
        dailySource.status = 'UPDATED';
        dailySource.fresh = true;
        dailySource.last_error = undefined;
        dailySource.last_price_fetch_at = new Date().toISOString();
        updatedSourcesInThisRun++;
      }

      // Save price records
      for (const prodRes of res.products) {
        if (prodRes.valid && prodRes.parsed_price > 0) {
          newlyExtractedRecordsCount++;
          schema.price_records.push({
            id: db.getNextId('price_records'),
            product_id: prodRes.product_id,
            post_id: prodRes.post_id,
            table_source_id: source.id,
            site_id: source.site_id,
            price_table_id: priceTableId,
            raw_value: prodRes.raw_value,
            parsed_price: prodRes.parsed_price,
            source_update_date: prodRes.product_update_date || res.updateResult.normalized_date || undefined,
            source_update_time: prodRes.product_update_time || res.updateResult.normalized_time || undefined,
            attempt_number: dailySource.attempt_count,
            is_recheck: dailySource.recheck_count > 0,
            extracted_at: new Date().toISOString(),
            status: 'VALID',
            run_id: runId
          });
        }
      }
    }

    db.save();

    // 3. Collect ALL valid observations for today from ALL updated sources (including previous attempts)
    // 3. Collect ALL valid observations from ALL table sources (Requirement #19, #81, lowest market price)
    const allValidTodayObservations: Array<{
      table_source_id: number;
      site_id: number;
      product_id: number;
      post_id: number;
      parsed_price: number;
      valid: boolean;
    }> = [];

    // Check all active sources of this table (not just the single source that was manually triggered)
    const allTableActiveSources = schema.table_sources.filter(
      (ts) => ts.price_table_id === priceTableId && ts.active
    );

    for (const source of allTableActiveSources) {
      for (const prod of tableProducts) {
        // Find latest valid record for this source (prioritize today, then latest ever)
        const records = schema.price_records
          .filter(
            (r) =>
              r.price_table_id === priceTableId &&
              r.table_source_id === source.id &&
              r.product_id === prod.id &&
              r.status === 'VALID' &&
              r.parsed_price > 0
          )
          .sort((a, b) => new Date(b.extracted_at).getTime() - new Date(a.extracted_at).getTime());

        let bestRecord = records.find((r) => r.extracted_at.startsWith(todayStr)) || records[0];

        // Also check if selector has valid last extracted price
        const sel = schema.product_selectors.find(
          (s) => s.table_source_id === source.id && s.product_id === prod.id && s.last_status === 'VALID'
        );
        const selPrice = sel?.last_parsed_price || (sel?.last_extracted_value ? parseInt(sel.last_extracted_value.replace(/[^0-9]/g, ''), 10) : 0);

        let parsedPrice = bestRecord?.parsed_price || (selPrice > 0 ? selPrice : 0);

        if (parsedPrice > 0) {
          allValidTodayObservations.push({
            table_source_id: source.id,
            site_id: source.site_id,
            product_id: prod.id,
            post_id: prod.post_id,
            parsed_price: parsedPrice,
            valid: true
          });
        }
      }
    }

    // Count distinct sources that contributed valid prices
    const updatedSourcesCount = new Set(allValidTodayObservations.map((o) => o.table_source_id)).size;

    let didPublishToWordPress = false;
    let wpStatus: string = 'SKIPPED';
    let wpUpdatedCount = 0;
    let wpFailedCount = 0;
    let wpMessage: string | undefined;
    let blockedCount = 0;
    let hasPriceChanges = false;

    const shouldRecalculateAndPublish =
      updatedSourcesCount > 0 && (isForced || newlyExtractedRecordsCount > 0);

    if (shouldRecalculateAndPublish) {
      db.log(
        'INFO',
        `تعداد ${updatedSourcesCount} منبع معتبر برای محاسبه کمترین قیمت یافت شد (${newlyExtractedRecordsCount} رکورد تازه استخراج شد). محاسبه کمترین قیمت و اعمال تعدیل (Offset)...`,
        { updatedSourcesCount, newlyExtractedRecordsCount, isForced, bypassPriceGuard: Boolean(options.bypassPriceGuard) },
        { run_id: runId, price_table_id: priceTableId }
      );

      // 4. Calculate minimum prices across competitor sources
      const minPricesMap = calculateMinimumPrices(tableProducts, allValidTodayObservations);

      // 5. Price Guard evaluation & Revision Items construction
      const revisionNumber = (schema.table_revisions.filter((tr) => tr.price_table_id === priceTableId).length || 0) + 1;
      const revisionId = db.getNextId('table_revisions');

      const revision: TableRevision = {
        id: revisionId,
        price_table_id: priceTableId,
        price_table_name: priceTable.name,
        revision_number: revisionNumber,
        calculated_at: new Date().toISOString(),
        source_count_used: updatedSourcesCount,
        pending_source_count: allTableActiveSources.length - updatedSourcesCount,
        failed_source_count: 0,
        wordpress_status: 'PENDING',
        run_id: runId,
        items: []
      };

      const wpProductsPayload: WordPressProductPayload[] = [];

      for (const prod of tableProducts) {
        const minData = minPricesMap.get(prod.id);
        if (!minData) continue;

        const rawMinPrice = minData.minPrice;
        // Priority: Product-level price_adjustment first, then PriceTable default_price_adjustment, else 0
        const effectiveAdjustment =
          prod.price_adjustment !== undefined && prod.price_adjustment !== null
            ? prod.price_adjustment
            : (priceTable.default_price_adjustment || 0);

        const calculatedPrice = Math.max(0, rawMinPrice + effectiveAdjustment);
        const previousPrice = prod.current_price || prod.previous_price || 0;
        const previousVatPrice = prod.price_with_vat || 0;

        // VAT Calculation: Value-added tax rate (default 10% or table-specific vat_percent)
        const vatPercent =
          typeof priceTable.vat_percent === 'number'
            ? priceTable.vat_percent
            : (schema.global_settings?.default_vat_percent ?? 10);
        const priceWithVat = calculatePriceWithVat(calculatedPrice, vatPercent);

        // Price Guard check (skipped when bypassPriceGuard is explicitly requested)
        const guardResult = options.bypassPriceGuard
          ? { blocked: false, reason: 'نادیده گرفته شده به درخواست اجرای اجباری کاربر', changePercent: 0 }
          : checkPriceGuard(previousPrice, calculatedPrice, priceTable.price_guard_percent);

        const revisionItem = {
          id: db.getNextId('table_revision_items'),
          table_revision_id: revisionId,
          product_id: prod.id,
          post_id: prod.post_id,
          product_name: prod.name,
          calculated_price: calculatedPrice,
          price_with_vat: priceWithVat,
          vat_percent: vatPercent,
          raw_min_price: rawMinPrice,
          price_adjustment: effectiveAdjustment,
          previous_price: previousPrice,
          is_blocked_by_price_guard: guardResult.blocked,
          status: (guardResult.blocked ? 'BLOCKED' : 'PUBLISHED') as any
        };

        revision.items?.push(revisionItem);
        schema.table_revision_items.push(revisionItem);

        if (guardResult.blocked) {
          blockedCount++;
          // Record blocked price in Price Records
          schema.price_records.push({
            id: db.getNextId('price_records'),
            product_id: prod.id,
            post_id: prod.post_id,
            table_source_id: minData.sourcesUsed[0] || 0,
            site_id: 0,
            price_table_id: priceTableId,
            raw_value: String(calculatedPrice),
            parsed_price: calculatedPrice,
            attempt_number: runRecord.attempt_number,
            is_recheck: false,
            extracted_at: new Date().toISOString(),
            status: 'BLOCKED_BY_PRICE_GUARD',
            run_id: runId
          });

          // Create actionable error in Error Center
          createErrorRecord({
            run_id: runId,
            price_table_id: priceTableId,
            product_id: prod.id,
            post_id: prod.post_id,
            error_type: 'PRICE_GUARD_BLOCKED',
            error_message: guardResult.reason || 'تغییر غیرعادی قیمت توسط Price Guard مسدود شد',
            execution_stage: 'PRICE_GUARD'
          });

          db.log(
            'WARNING',
            `محصول «${prod.name}» (post_id: ${prod.post_id}): ${guardResult.reason}`,
            guardResult,
            { run_id: runId, price_table_id: priceTableId, product_id: prod.id }
          );
        } else {
          if (previousPrice !== calculatedPrice || previousVatPrice !== priceWithVat) {
            hasPriceChanges = true;
          }

          // Update local product prices with lowest raw price + applied offset
          const targetProd = schema.products.find((p) => p.id === prod.id);
          if (targetProd) {
            targetProd.previous_price = previousPrice;
            targetProd.raw_min_price = rawMinPrice;
            targetProd.price_adjustment = prod.price_adjustment ?? null;
            targetProd.effective_adjustment = effectiveAdjustment;
            targetProd.current_price = calculatedPrice;
            targetProd.price_with_vat = priceWithVat;
            targetProd.updated_at = new Date().toISOString();
          }

          // User Requirement: The price sent to destination site MUST be the price with VAT (ارزش افزوده)
          wpProductsPayload.push({
            post_id: prod.post_id,
            price: priceWithVat,
            price_with_vat: priceWithVat,
            base_price: calculatedPrice,
            vat_percent: vatPercent
          });

          // Track price change if price altered
          if (previousPrice > 0 && previousPrice !== calculatedPrice) {
            const diff = calculatedPrice - previousPrice;
            const diffPct = (diff / previousPrice) * 100;
            schema.price_changes.unshift({
              id: db.getNextId('price_changes'),
              product_id: prod.id,
              post_id: prod.post_id,
              product_name: prod.name,
              price_table_id: priceTableId,
              old_price: previousPrice,
              new_price: calculatedPrice,
              change_amount: diff,
              change_percent: Math.round(diffPct * 100) / 100,
              direction: diff > 0 ? 'UP' : 'DOWN',
              created_at: new Date().toISOString()
            });
          }
        }
      }

      schema.table_revisions.unshift(revision);

      // 6. Send to WordPress Bulk API only when there is genuinely new data or an explicit manual/forced push
      const shouldPushToWordPress =
        wpProductsPayload.length > 0 && (isForced || isManualRun || newlyExtractedRecordsCount > 0);

      if (shouldPushToWordPress) {
        try {
          const wpResponse = await publishTableToWordPress(priceTableId, wpProductsPayload);
          revision.wordpress_status = wpResponse.success ? 'SUCCESS' : 'FAILED';
          revision.wordpress_response = wpResponse;
          revision.published_at = new Date().toISOString();
          didPublishToWordPress = wpResponse.success;
          wpStatus = revision.wordpress_status;
          wpUpdatedCount = wpResponse.updated ?? 0;
          wpFailedCount = wpResponse.failed ?? 0;
          wpMessage = wpResponse.message;
        } catch (wpErr: any) {
          revision.wordpress_status = 'FAILED';
          revision.wordpress_response = { error: wpErr.message };
          wpStatus = 'FAILED';
          wpMessage = wpErr.message;

          createErrorRecord({
            run_id: runId,
            price_table_id: priceTableId,
            error_type: 'WORDPRESS_API_FAILED',
            error_message: `خطای ارسال به وردپرس: ${wpErr.message}`,
            execution_stage: 'WORDPRESS_PUBLISH'
          });
        }
      } else {
        revision.wordpress_status = 'SKIPPED';
        wpStatus = 'SKIPPED';
        if (isForced && newlyExtractedRecordsCount > 0 && wpProductsPayload.length === 0) {
          await updateWordPressTableTime(priceTableId);
        }
      }

      runRecord.products_extracted = newlyExtractedRecordsCount > 0 ? newlyExtractedRecordsCount : minPricesMap.size;
    } else if (updatedSourcesCount > 0 && newlyExtractedRecordsCount === 0) {
      db.log(
        'INFO',
        `در این دور قیمت جدیدی از منابع جدول «${priceTable.name}» استخراج نشد؛ ارسال به وردپرس و بروزرسانی تاریخ (last_update_time) انجام نشد.`,
        { updatedSourcesCount, sourcesChecked: sourcesToCheck.length },
        { run_id: runId, price_table_id: priceTableId }
      );
      wpStatus = 'SKIPPED';
    } else {
      db.log(
        'WARNING',
        `هیچ منبع بروزی برای جدول قیمت «${priceTable.name}» یافت نشد. منابع در وضعیت در انتظار بروزرسانی باقی می‌مانند.`,
        {},
        { run_id: runId, price_table_id: priceTableId }
      );
      wpStatus = 'SKIPPED';
    }

    // Update daily_table_runs status when all active sources are updated today
    let dailyTable = schema.daily_table_runs.find(
      (d) => d.price_table_id === priceTableId && d.run_date === todayStr
    );
    if (!dailyTable && allTableActiveSources.length > 0 && !isForced) {
      // Only create if missing during scheduled or successful manual table run
      dailyTable = {
        id: db.getNextId('daily_table_runs'),
        price_table_id: priceTableId,
        run_date: todayStr,
        status: 'PENDING',
        attempt_count: options.attemptNumber || 1,
        last_attempt_at: new Date().toISOString()
      };
      schema.daily_table_runs.push(dailyTable);
    }

    if (dailyTable && allTableActiveSources.length > 0) {
      const allSourcesUpdatedToday = allTableActiveSources.every((src) => {
        const ds = schema.daily_source_runs.find(
          (d) => d.price_table_id === priceTableId && d.table_source_id === src.id && d.run_date === todayStr
        );
        return Boolean(ds && (ds.status === 'UPDATED' || ds.status === 'DONE' || ds.fresh));
      });
      if (allSourcesUpdatedToday) {
        dailyTable.status = 'COMPLETED';
        dailyTable.completed_at = new Date().toISOString();
      } else if (!isManualRun && dailyTable.attempt_count >= priceTable.max_attempts) {
        const anyUpdated = allTableActiveSources.some((src) => {
          const ds = schema.daily_source_runs.find(
            (d) => d.price_table_id === priceTableId && d.table_source_id === src.id && d.run_date === todayStr
          );
          return Boolean(ds && (ds.status === 'UPDATED' || ds.status === 'DONE' || ds.fresh));
        });
        dailyTable.status = anyUpdated ? 'COMPLETED' : 'FAILED';
        dailyTable.completed_at = new Date().toISOString();
      }
    }

    runRecord.sources_updated = updatedSourcesInThisRun;
    runRecord.details = {
      forced: isForced,
      force_date: Boolean(options.forceDate),
      bypass_price_guard: Boolean(options.bypassPriceGuard),
      newly_extracted_count: newlyExtractedRecordsCount,
      has_price_changes: hasPriceChanges,
      wordpress_status: wpStatus,
      wordpress_updated: wpUpdatedCount,
      wordpress_failed: wpFailedCount,
      wordpress_message: wpMessage,
      blocked_by_price_guard: blockedCount,
      published: didPublishToWordPress
    };

    if (options.specificSourceId && scrapeResults.length > 0) {
      const singleRes = scrapeResults[0].res;
      if (!singleRes.success && (singleRes.errors.length > 0 || singleRes.structuredErrors?.length > 0)) {
        runRecord.status = 'FAILED';
        runRecord.error_count = singleRes.errors.length || 1;
      } else {
        runRecord.status = 'DONE';
      }
    } else {
      runRecord.status = 'DONE';
    }
    runRecord.finished_at = new Date().toISOString();
    runRecord.duration_ms = Date.now() - startTime;
  } catch (err: any) {
    runRecord.status = 'FAILED';
    runRecord.finished_at = new Date().toISOString();
    runRecord.duration_ms = Date.now() - startTime;

    createErrorRecord({
      run_id: runId,
      price_table_id: priceTableId,
      error_type: 'UNKNOWN_ERROR',
      error_message: err.message,
      execution_stage: 'TABLE_EXECUTION'
    });
  } finally {
    // Release Run Lock
    db.releaseLock(lockKey, runId);
    db.save();
  }

  return runRecord;
}

function createErrorRecord(data: Partial<AppError>) {
  const schema = db.getSchema();
  const errorId = db.getNextId('errors');
  const errorRecord: AppError = {
    id: errorId,
    price_table_id: data.price_table_id,
    product_id: data.product_id,
    post_id: data.post_id,
    site_id: data.site_id,
    source_page_id: data.source_page_id,
    url: data.url,
    error_type: data.error_type || 'UNKNOWN_ERROR',
    error_message: data.error_message || '',
    execution_stage: data.execution_stage || 'UNKNOWN',
    xpath: data.xpath,
    attempt_number: data.attempt_number,
    run_id: data.run_id,
    screenshot_path: data.screenshot_path,
    html_snapshot_path: data.html_snapshot_path,
    status: 'OPEN',
    created_at: new Date().toISOString()
  };

  schema.errors.unshift(errorRecord);
  db.save();
  return errorRecord;
}

export function recalculateProductPrices(productId?: number, priceTableId?: number): number {
  const schema = db.getSchema();
  let productsToUpdate = schema.products;
  if (productId) {
    productsToUpdate = productsToUpdate.filter((p) => p.id === productId);
  } else if (priceTableId) {
    productsToUpdate = productsToUpdate.filter((p) => p.price_table_id === priceTableId);
  }

  let updatedCount = 0;
  for (const prod of productsToUpdate) {
    const table = schema.price_tables.find((t) => t.id === prod.price_table_id);
    const activeSources = schema.table_sources.filter(
      (ts) => ts.price_table_id === prod.price_table_id && ts.active
    );
    const sourceIds = new Set(activeSources.map((s) => s.id));

    // Find all valid prices from selectors or price_records
    const validPrices: number[] = [];
    for (const sel of schema.product_selectors) {
      if (sel.product_id === prod.id && sourceIds.has(sel.table_source_id) && sel.last_status === 'VALID') {
        const p = sel.last_parsed_price || (sel.last_extracted_value ? parseInt(sel.last_extracted_value.replace(/[^0-9]/g, ''), 10) : 0);
        if (p > 0) validPrices.push(p);
      }
    }

    for (const sourceId of sourceIds) {
      const rec = schema.price_records
        .filter((r) => r.product_id === prod.id && r.table_source_id === sourceId && r.status === 'VALID' && r.parsed_price > 0)
        .sort((a, b) => new Date(b.extracted_at).getTime() - new Date(a.extracted_at).getTime())[0];
      if (rec && rec.parsed_price > 0) {
        validPrices.push(rec.parsed_price);
      }
    }

    if (validPrices.length > 0) {
      const rawMin = Math.min(...validPrices);
      const adjustment =
        prod.price_adjustment !== undefined && prod.price_adjustment !== null
          ? prod.price_adjustment
          : (table?.default_price_adjustment || 0);

      const finalPrice = Math.max(0, rawMin + adjustment);
      const vatPercent =
        typeof table?.vat_percent === 'number'
          ? table.vat_percent
          : (schema.global_settings?.default_vat_percent ?? 10);
      const priceWithVat = calculatePriceWithVat(finalPrice, vatPercent);

      prod.raw_min_price = rawMin;
      prod.effective_adjustment = adjustment;
      const vatPriceChanged = prod.price_with_vat !== priceWithVat;
      prod.price_with_vat = priceWithVat;
      if (prod.current_price !== finalPrice || vatPriceChanged) {
        if (prod.current_price !== finalPrice) {
          prod.previous_price = prod.current_price || finalPrice;
          prod.current_price = finalPrice;
        }
        prod.updated_at = new Date().toISOString();
        updatedCount++;
      }
    }
  }

  if (updatedCount > 0) {
    db.save();
  }
  return updatedCount;
}

