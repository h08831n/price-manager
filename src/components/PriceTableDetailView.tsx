import React, { useState, useEffect } from 'react';
import {
  ArrowRight,
  Play,
  Globe,
  Plus,
  Edit2,
  Trash2,
  X,
  Check,
  Sliders,
  ChevronDown,
  ChevronUp,
  MousePointerClick,
  Code,
  Layers,
  Clock,
  MousePointer,
  Scroll,
  Eye,
  RotateCcw,
  CheckCircle2,
  ExternalLink,
  MoveUp,
  MoveDown,
  AlertTriangle,
  AlertCircle,
  Table,
  Search,
  CheckSquare,
  Square,
  Download,
  FileCode2,
  Zap
} from 'lucide-react';
import {
  PriceTable,
  TableSource,
  Product,
  ProductSelector,
  TableRevision,
  TableRevisionItem,
  Site,
  Factory,
  PageAction,
  PageActionType
} from '../types';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface PriceTableDetailViewProps {
  table: PriceTable;
  sources: TableSource[];
  products: Product[];
  selectors?: ProductSelector[];
  revisions: TableRevision[];
  revisionItems: TableRevisionItem[];
  sites?: Site[];
  pageActions?: PageAction[];
  factories?: Factory[];
  onBack: () => void;
  onRunTable: (tableId: number, options?: { forceDate?: boolean; bypassPriceGuard?: boolean }) => Promise<any>;
  onRunSource: (sourceId: number, forceDate?: boolean, bypassPriceGuard?: boolean) => Promise<any>;
  onSaveTable?: (table: Partial<PriceTable>) => Promise<void>;
  onDeleteTable?: (tableId: number) => Promise<void>;
  onSaveTableSource?: (data: Partial<TableSource> & { url?: string; new_url?: string }) => Promise<void>;
  onDeleteTableSource?: (id: number) => Promise<void>;
  onSaveSelector?: (tableSourceId: number, productId: number, data: { price_xpath?: string; update_time_xpath?: string; active?: boolean }) => Promise<void>;
  onSavePageAction?: (action: Partial<PageAction>) => Promise<void>;
  onDeletePageAction?: (id: number) => Promise<void>;
  onClearTableSourceActions?: (tableSourceId: number) => Promise<void>;
  onOpenPicker: (url: string, sourceId?: number, onSelect?: (xpath: string) => void, target?: 'TABLE_UPDATE' | 'PRODUCT_UPDATE' | 'PRODUCT_PRICE') => void;
  onOpenTester: (sourceId: number, url: string, xpath?: string, type?: 'PRICE' | 'DATE', onApply?: (xpath: string) => void) => void;
  onRetryPublish: (revisionId: number) => Promise<void>;
  onRefresh?: () => Promise<void> | void;
}

export const PriceTableDetailView: React.FC<PriceTableDetailViewProps> = ({
  table,
  sources,
  products,
  selectors = [],
  revisions,
  revisionItems,
  sites = [],
  pageActions = [],
  factories = [],
  onBack,
  onRunTable,
  onRunSource,
  onSaveTable,
  onDeleteTable,
  onSaveTableSource,
  onDeleteTableSource,
  onSaveSelector,
  onSavePageAction,
  onDeletePageAction,
  onClearTableSourceActions,
  onOpenPicker,
  onOpenTester,
  onRetryPublish,
  onRefresh
}) => {
  const [activeTab, setActiveTab] = useState<'sources' | 'prices' | 'settings'>('sources');
  const [priceSearchTerm, setPriceSearchTerm] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [isForceRunning, setIsForceRunning] = useState(false);
  const [runningSourceId, setRunningSourceId] = useState<number | null>(null);
  const [isDeleteTableModalOpen, setIsDeleteTableModalOpen] = useState(false);
  const [isDeletingTable, setIsDeletingTable] = useState(false);

  // General Table Settings state
  const [tableSettings, setTableSettings] = useState({
    name: table.name,
    factory_id: table.factory_id,
    start_time: table.start_time || '11:00',
    retry_interval_minutes: table.retry_interval_minutes || 30,
    max_attempts: table.max_attempts || 5,
    price_guard_percent: table.price_guard_percent || 30,
    default_price_adjustment: table.default_price_adjustment ?? 0,
    vat_percent: table.vat_percent ?? 10,
    assignment_mode: table.assignment_mode || (table.manual_product_ids && table.manual_product_ids.length > 0 ? 'MANUAL' : 'TAXONOMY'),
    manual_product_ids: table.manual_product_ids || [],
    active: table.active ?? true
  });
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSavedSuccess, setSettingsSavedSuccess] = useState(false);
  const [isSyncingTime, setIsSyncingTime] = useState(false);
  const [syncTimeMessage, setSyncTimeMessage] = useState<string | null>(null);
  const [syncedLastUpdateTime, setSyncedLastUpdateTime] = useState<number | undefined>(table.last_update_time);

  useEffect(() => {
    setSyncedLastUpdateTime(table.last_update_time);
  }, [table.id, table.last_update_time]);

  const handleSyncWordpressTime = async () => {
    setIsSyncingTime(true);
    setSyncTimeMessage(null);
    try {
      const token = localStorage.getItem('crawler_auth_token');
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      const res = await fetch(`/api/price-tables/${table.id}/update-wordpress-time`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ last_update_time: Math.floor(Date.now() / 1000) })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        const updatedTs = data.last_update_time || Math.floor(Date.now() / 1000);
        setSyncedLastUpdateTime(updatedTs);
        setSyncTimeMessage('تاریخ بروزرسانی جدول با موفقیت در وردپرس ثبت و ذخیره شد.');
        if (onRefresh) {
          await onRefresh();
        }
      } else {
        setSyncTimeMessage(`خطا: ${data.message || data.error || 'ارسال ناموفق'}`);
      }
    } catch (err: any) {
      setSyncTimeMessage(`خطا در ارتباط: ${err.message}`);
    } finally {
      setIsSyncingTime(false);
    }
  };

  // Manual Products Picker Modal state (ACF get_field('products'))
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);
  const [manualProductIdsDraft, setManualProductIdsDraft] = useState<number[]>(table.manual_product_ids || []);
  const [manualProductSearch, setManualProductSearch] = useState('');
  const [isSavingManualProducts, setIsSavingManualProducts] = useState(false);

  // New TableSource Modal state
  const [isAddSourceModalOpen, setIsAddSourceModalOpen] = useState(false);
  const [newSourceForm, setNewSourceForm] = useState({
    site_id: sites[0]?.id || 1,
    url: '',
    update_time_xpath: '',
    recheck_enabled: false,
    active: true,
    max_attempts_override: '',
    retry_interval_override: '',
    timeout_override: '',
    price_guard_override: ''
  });
  const [isSubmittingNewSource, setIsSubmittingNewSource] = useState(false);

  // Edit Source Settings Modal state
  const [editingSourceSettings, setEditingSourceSettings] = useState<TableSource | null>(null);

  // Inline inputs state for each TableSource
  const [sourceSites, setSourceSites] = useState<Record<number, number>>({});
  const [sourceUrls, setSourceUrls] = useState<Record<number, string>>({});
  const [sourceUpdateXPaths, setSourceUpdateXPaths] = useState<Record<number, string>>({});
  const [savingSourceId, setSavingSourceId] = useState<number | null>(null);
  const [sourceTestReports, setSourceTestReports] = useState<Record<number, any>>({});

  // Expanded states for accordions
  const [expandedSources, setExpandedSources] = useState<Record<number, boolean>>({});
  const [expandedProducts, setExpandedProducts] = useState<Record<number, boolean>>({});
  const [expandedActions, setExpandedActions] = useState<Record<number, boolean>>({});

  // Product Selector inline edits: Record<`sourceId_productId`, { price_xpath: string; update_time_xpath: string }>
  const [editingSelectors, setEditingSelectors] = useState<Record<string, { price_xpath: string; update_time_xpath: string }>>({});
  const [savingSelectorKey, setSavingSelectorKey] = useState<string | null>(null);
  const [savedSelectorKey, setSavedSelectorKey] = useState<string | null>(null);

  // Page Action Add / Edit Modal state for TableSource
  const [actionModal, setActionModal] = useState<{
    isOpen: boolean;
    sourceId: number | null;
    actionId: number | null;
    action_type: PageActionType;
    selector: string;
    value: string;
    active: boolean;
  }>({
    isOpen: false,
    sourceId: null,
    actionId: null,
    action_type: 'WAIT',
    selector: '',
    value: '1000',
    active: true
  });
  const [isSubmittingAction, setIsSubmittingAction] = useState(false);

  // Modals for deleting a TableSource and reverting actions to site defaults
  const [deletingSource, setDeletingSource] = useState<TableSource | null>(null);
  const [isDeletingSource, setIsDeletingSource] = useState(false);
  const [revertingSourceId, setRevertingSourceId] = useState<number | null>(null);
  const [isRevertingSource, setIsRevertingSource] = useState(false);
  const [addSourceError, setAddSourceError] = useState<string | null>(null);

  // Close modals on Escape
  useEscapeKey(() => {
    if (deletingSource) setDeletingSource(null);
    else if (revertingSourceId) setRevertingSourceId(null);
    else if (isDeleteTableModalOpen) setIsDeleteTableModalOpen(false);
    else if (actionModal.isOpen) setActionModal((prev) => ({ ...prev, isOpen: false }));
    else if (editingSourceSettings) setEditingSourceSettings(null);
    else if (isAddSourceModalOpen) setIsAddSourceModalOpen(false);
  }, Boolean(deletingSource || revertingSourceId || isDeleteTableModalOpen || actionModal.isOpen || editingSourceSettings || isAddSourceModalOpen));

  const tableSources = sources.filter((s) => s.price_table_id === table.id);
  const tableProducts = (() => {
    // Mode 1: Manual Products selection (ACF get_field('products'))
    if (table.manual_product_ids && table.manual_product_ids.length > 0) {
      const manualList: Product[] = [];
      for (const manualId of table.manual_product_ids) {
        const found = products.find(
          (p) => p.post_id === manualId || p.destination_id === manualId || p.id === manualId
        );
        if (found) {
          manualList.push(found);
        }
      }
      if (manualList.length > 0) return manualList;
    }

    // Mode 2: Attribute-based filtering (ACF product_by_attr repeater)
    if (table.product_by_attr && table.product_by_attr.length > 0) {
      const attrFiltered = products.filter((p) => {
        if (table.factory_id && p.factory_id !== table.factory_id) return false;
        if (table.category_id && p.category_id !== table.category_id) return false;

        for (const rule of table.product_by_attr!) {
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

    // Mode 3: Automatic Taxonomy match (company + product_cat) or direct price_table_id
    return products.filter((p) => {
      if (p.price_table_id === table.id) return true;
      if (
        table.factory_id &&
        table.category_id &&
        p.factory_id === table.factory_id &&
        p.category_id === table.category_id
      ) {
        return true;
      }
      if (
        table.factory_id &&
        p.factory_id === table.factory_id &&
        table.category_name &&
        p.category_name &&
        table.category_name.trim().toLowerCase() === p.category_name.trim().toLowerCase()
      ) {
        return true;
      }
      return false;
    });
  })();

  // Helpers for Source Page URLs, Sites, and Actions
  const getSourceSiteId = (source: TableSource): number => {
    if (sourceSites[source.id] !== undefined) return sourceSites[source.id];
    return source.site_id;
  };

  const getSourceUrl = (source: TableSource): string => {
    if (sourceUrls[source.id] !== undefined) return sourceUrls[source.id];
    return source.url || source.source_page_url || '';
  };

  const getSourceUpdateXPath = (source: TableSource): string => {
    if (sourceUpdateXPaths[source.id] !== undefined) return sourceUpdateXPaths[source.id];
    return source.update_time_xpath || '';
  };

  // Get override actions for a source
  const getSourceOverrideActions = (sourceId: number): PageAction[] => {
    return pageActions
      .filter((a) => a.scope === 'TABLE_SOURCE' && a.table_source_id === sourceId)
      .sort((a, b) => a.order - b.order);
  };

  // Get default actions for a site
  const getSiteDefaultActions = (siteId: number): PageAction[] => {
    return pageActions
      .filter(
        (a) =>
          (a.scope === 'SITE_DEFAULT' && a.site_id === siteId) ||
          (!a.scope && a.site_id === siteId && !a.table_source_id && !a.source_page_id)
      )
      .sort((a, b) => a.order - b.order);
  };

  const getSelectorForProduct = (sourceId: number, productId: number): ProductSelector | undefined => {
    return selectors.find((s) => s.table_source_id === sourceId && s.product_id === productId);
  };

  const getSelectorInputValues = (sourceId: number, productId: number) => {
    const key = `${sourceId}_${productId}`;
    if (editingSelectors[key]) return editingSelectors[key];
    const existing = getSelectorForProduct(sourceId, productId);
    return {
      price_xpath: existing?.price_xpath || '',
      update_time_xpath: existing?.update_time_xpath || ''
    };
  };

  const handleRunTable = async (force: boolean = false) => {
    if (force) {
      setIsForceRunning(true);
    } else {
      setIsRunning(true);
    }
    try {
      await onRunTable(table.id, force ? { forceDate: true, bypassPriceGuard: true } : undefined);
    } finally {
      if (force) {
        setIsForceRunning(false);
      } else {
        setIsRunning(false);
      }
    }
  };

  const handleRunSource = async (sourceId: number, forceDate: boolean = false) => {
    setRunningSourceId(sourceId);
    try {
      // 1. Auto-save source configuration if modified in UI
      const source = sources.find((s) => s.id === sourceId);
      if (source && onSaveTableSource) {
        const siteIdVal = getSourceSiteId(source);
        const urlVal = getSourceUrl(source).trim();
        const xpathVal = getSourceUpdateXPath(source).trim();

        const isSourceDirty =
          siteIdVal !== source.site_id ||
          urlVal !== (source.url || source.source_page_url || '').trim() ||
          xpathVal !== (source.update_time_xpath || '').trim();

        if (isSourceDirty) {
          await onSaveTableSource({
            id: source.id,
            site_id: siteIdVal,
            url: urlVal,
            update_time_xpath: xpathVal
          });
        }
      }

      // 2. Auto-save any modified product selectors for this source
      if (onSaveSelector) {
        for (const product of tableProducts) {
          const key = `${sourceId}_${product.id}`;
          const pending = editingSelectors[key];
          if (pending) {
            const existing = getSelectorForProduct(sourceId, product.id);
            const isSelectorDirty =
              pending.price_xpath.trim() !== (existing?.price_xpath || '').trim() ||
              pending.update_time_xpath.trim() !== (existing?.update_time_xpath || '').trim();

            if (isSelectorDirty) {
              await onSaveSelector(sourceId, product.id, {
                price_xpath: pending.price_xpath.trim(),
                update_time_xpath: pending.update_time_xpath.trim() || undefined
              });
            }
          }
        }
      }

      // 3. Now execute source run (when forceDate is true, also bypass Price Guard & apply to destination)
      const report = await onRunSource(sourceId, forceDate, forceDate);
      if (report) {
        setSourceTestReports((prev) => ({ ...prev, [sourceId]: report }));
      }
    } finally {
      setRunningSourceId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveTable) return;
    setSavingSettings(true);
    try {
      await onSaveTable({
        id: table.id,
        ...tableSettings
      });
      setSettingsSavedSuccess(true);
      setTimeout(() => setSettingsSavedSuccess(false), 3000);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveSourceInline = async (source: TableSource) => {
    if (!onSaveTableSource) return;
    setSavingSourceId(source.id);
    try {
      const siteIdVal = getSourceSiteId(source);
      const urlVal = getSourceUrl(source).trim();
      const xpathVal = getSourceUpdateXPath(source).trim();
      await onSaveTableSource({
        id: source.id,
        site_id: siteIdVal,
        url: urlVal,
        update_time_xpath: xpathVal
      });
    } finally {
      setSavingSourceId(null);
    }
  };

  // Helper to ensure source config is saved before launching Tester or Picker (Requirement #3)
  const ensureSourceSavedBeforeInspect = async (source: TableSource) => {
    const siteIdVal = getSourceSiteId(source);
    const urlVal = getSourceUrl(source).trim();
    const xpathVal = getSourceUpdateXPath(source).trim();

    const isDirty =
      siteIdVal !== source.site_id ||
      urlVal !== (source.url || source.source_page_url || '').trim() ||
      xpathVal !== (source.update_time_xpath || '').trim();

    if (isDirty && onSaveTableSource) {
      await handleSaveSourceInline(source);
    }
    return { siteIdVal, urlVal, xpathVal };
  };

  const handleOpenSourceTester = async (source: TableSource, xpathVal?: string, type: 'PRICE' | 'DATE' = 'DATE') => {
    const { urlVal } = await ensureSourceSavedBeforeInspect(source);
    onOpenTester(source.id, urlVal, xpathVal || undefined, type, (appliedXPath) => {
      setSourceUpdateXPaths((prev) => ({ ...prev, [source.id]: appliedXPath }));
    });
  };

  const handleOpenSourcePicker = async (
    source: TableSource,
    onSelect: (xpath: string) => void,
    target: 'TABLE_UPDATE' | 'PRODUCT_UPDATE' | 'PRODUCT_PRICE'
  ) => {
    const { urlVal } = await ensureSourceSavedBeforeInspect(source);
    onOpenPicker(urlVal, source.id, onSelect, target);
  };

  const handleDeleteSource = (source: TableSource) => {
    setDeletingSource(source);
  };

  const handleAddSourceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveTableSource) return;
    if (!newSourceForm.url.trim()) {
      setAddSourceError('لطفاً آدرس صفحه (URL) منبع را وارد نمایید.');
      return;
    }
    setAddSourceError(null);

    setIsSubmittingNewSource(true);
    try {
      await onSaveTableSource({
        price_table_id: table.id,
        site_id: newSourceForm.site_id,
        url: newSourceForm.url.trim(),
        update_time_xpath: newSourceForm.update_time_xpath.trim(),
        recheck_enabled: newSourceForm.recheck_enabled,
        active: newSourceForm.active,
        max_attempts_override: newSourceForm.max_attempts_override ? parseInt(newSourceForm.max_attempts_override, 10) : null,
        retry_interval_override: newSourceForm.retry_interval_override ? parseInt(newSourceForm.retry_interval_override, 10) : null,
        timeout_override: newSourceForm.timeout_override ? parseInt(newSourceForm.timeout_override, 10) : null,
        price_guard_override: newSourceForm.price_guard_override ? parseFloat(newSourceForm.price_guard_override) : null
      });
      setIsAddSourceModalOpen(false);
      setNewSourceForm({
        site_id: sites[0]?.id || 1,
        url: '',
        update_time_xpath: '',
        recheck_enabled: false,
        active: true,
        max_attempts_override: '',
        retry_interval_override: '',
        timeout_override: '',
        price_guard_override: ''
      });
    } finally {
      setIsSubmittingNewSource(false);
    }
  };

  const handleSaveSelector = async (sourceId: number, productId: number) => {
    if (!onSaveSelector) return;
    const key = `${sourceId}_${productId}`;
    const vals = getSelectorInputValues(sourceId, productId);
    setSavingSelectorKey(key);
    try {
      await onSaveSelector(sourceId, productId, {
        price_xpath: vals.price_xpath.trim(),
        update_time_xpath: vals.update_time_xpath.trim() || undefined,
        active: true
      });
      setSavedSelectorKey(key);
      setTimeout(() => setSavedSelectorKey(null), 2500);
    } finally {
      setSavingSelectorKey(null);
    }
  };

  // Actions management
  const handleSaveSourceAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSavePageAction || !actionModal.sourceId) return;
    setIsSubmittingAction(true);
    try {
      const overrides = getSourceOverrideActions(actionModal.sourceId);
      if (actionModal.actionId) {
        const existing = overrides.find((a) => a.id === actionModal.actionId);
        await onSavePageAction({
          id: actionModal.actionId,
          scope: 'TABLE_SOURCE',
          table_source_id: actionModal.sourceId,
          order: existing?.order || 1,
          action_type: actionModal.action_type,
          selector: actionModal.selector.trim(),
          value: actionModal.value.trim(),
          active: actionModal.active
        });
      } else {
        await onSavePageAction({
          scope: 'TABLE_SOURCE',
          table_source_id: actionModal.sourceId,
          order: overrides.length + 1,
          action_type: actionModal.action_type,
          selector: actionModal.selector.trim(),
          value: actionModal.value.trim(),
          active: actionModal.active
        });
      }
      setActionModal((prev) => ({ ...prev, isOpen: false }));
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const handleRevertToSiteDefaults = (sourceId: number) => {
    setRevertingSourceId(sourceId);
  };

  const handleMoveSourceAction = async (sourceId: number, index: number, direction: 'UP' | 'DOWN') => {
    if (!onSavePageAction) return;
    const overrides = getSourceOverrideActions(sourceId);
    const targetIndex = direction === 'UP' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= overrides.length) return;

    const currentItem = overrides[index];
    const targetItem = overrides[targetIndex];

    await onSavePageAction({
      id: currentItem.id,
      scope: 'TABLE_SOURCE',
      table_source_id: sourceId,
      order: targetItem.order
    });

    await onSavePageAction({
      id: targetItem.id,
      scope: 'TABLE_SOURCE',
      table_source_id: sourceId,
      order: currentItem.order
    });
  };

  const getActionTypeLabel = (type: PageActionType) => {
    switch (type) {
      case 'WAIT':
        return { label: 'توقف (WAIT)', icon: Clock, color: 'bg-amber-50 text-amber-800 border-amber-200' };
      case 'CLICK':
        return { label: 'کلیک (CLICK)', icon: MousePointer, color: 'bg-blue-50 text-blue-800 border-blue-200' };
      case 'SCROLL':
        return { label: 'اسکرول (SCROLL)', icon: Scroll, color: 'bg-indigo-50 text-indigo-800 border-indigo-200' };
      case 'SCROLL_TO':
        return { label: 'اسکرول به (SCROLL_TO)', icon: Scroll, color: 'bg-purple-50 text-purple-800 border-purple-200' };
      case 'WAIT_FOR_ELEMENT':
        return { label: 'انتظار عنصر (WAIT_FOR_ELEMENT)', icon: Eye, color: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
      default:
        return { label: type, icon: Clock, color: 'bg-gray-50 text-gray-800 border-gray-200' };
    }
  };

  return (
    <div className="space-y-6">
      {/* Detail Header */}
      <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="p-2 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-md transition-colors"
            title="بازگشت به لیست جداول"
          >
            <ArrowRight className="w-5 h-5" />
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold text-gray-900">{table.name}</h1>
              {table.category_name && (
                <span className="text-xs px-2.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-medium border border-indigo-200">
                  دسته: {table.category_name}
                </span>
              )}
              {table.factory_name && (
                <span className="text-xs px-2.5 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                  کارخانه: {table.factory_name}
                </span>
              )}
              <span
                className={`text-xs px-2.5 py-0.5 rounded-full font-bold border ${
                  table.active
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-gray-100 text-gray-600 border-gray-300'
                }`}
              >
                {table.active ? 'فعال (قیمت‌ها بروزرسانی می‌شوند)' : 'غیرفعال (بدون تغییر قیمت مقصد)'}
              </span>
              <span
                className={`text-xs px-2.5 py-0.5 rounded font-medium ${
                  table.today_status === 'COMPLETED'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {table.today_status === 'COMPLETED' ? 'کامل شده امروز' : 'در حال انتظار یا تلاش'}
              </span>

              {/* Assignment Mode Badge */}
              {table.manual_product_ids && table.manual_product_ids.length > 0 ? (
                <span className="text-xs px-2.5 py-0.5 rounded-full font-bold bg-purple-50 text-purple-700 border border-purple-200" title="محصولات به صورت دستی در ACF انتخاب شده‌اند">
                  انتخاب دستی محصولات (ACF: {table.manual_product_ids.length} کالا)
                </span>
              ) : table.product_by_attr && table.product_by_attr.length > 0 ? (
                <span className="text-xs px-2.5 py-0.5 rounded-full font-bold bg-blue-50 text-blue-700 border border-blue-200" title="محصولات بر اساس ویژگی‌های ACF فیلتر شده‌اند">
                  فیلتر با ویژگی‌ها (product_by_attr)
                </span>
              ) : (
                <span className="text-xs px-2.5 py-0.5 rounded-full font-bold bg-slate-50 text-slate-700 border border-slate-200" title="اتصال خودکار به محصولات دارای همین دسته و کارخانه">
                  اتصال خودکار (کارخانه + دسته‌بندی)
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs text-gray-500 mt-2">
              <span>ساعت شروع: <strong className="text-gray-700">{table.start_time}</strong></span>
              <span>فاصله تکرار: <strong className="text-gray-700">{table.retry_interval_minutes} دقیقه</strong></span>
              <span>حداکثر تلاش: <strong className="text-gray-700">{table.max_attempts} بار</strong></span>
              <span>آستانه Price Guard: <strong className="text-gray-700">{table.price_guard_percent}٪</strong></span>
              <span>
                آخرین بروزرسانی در وردپرس:{' '}
                <strong className="text-emerald-700 font-mono">
                  {(syncedLastUpdateTime ?? table.last_update_time)
                    ? new Date((syncedLastUpdateTime ?? table.last_update_time)! * 1000).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })
                    : 'ثبت نشده'}
                </strong>
              </span>
            </div>
          </div>
        </div>

        {/* Header Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {onDeleteTable && (
            <button
              type="button"
              onClick={() => setIsDeleteTableModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-md transition-colors shadow-xs"
              title="حذف این جدول قیمت"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>حذف جدول</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleSyncWordpressTime}
            disabled={isSyncingTime}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-md transition-colors shadow-xs"
            title="ارسال و ثبت متای last_update_time جدول در وب‌سایت وردپرس"
          >
            <Clock className={`w-3.5 h-3.5 ${isSyncingTime ? 'animate-spin' : ''}`} />
            <span>{isSyncingTime ? 'در حال ثبت...' : 'بروزرسانی تاریخ در وردپرس'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              window.open(`/api/price-tables/config/export?table_id=${table.id}&download=1`, '_blank');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-purple-900 bg-purple-50 hover:bg-purple-100 border border-purple-300 rounded-md transition-colors shadow-xs cursor-pointer"
            title="خروجی گرفتن از تنظیمات این جدول قیمت و تمام منابع، سلکتورها و دستورات مرتبط به فرمت JSON"
          >
            <FileCode2 className="w-3.5 h-3.5 text-purple-700" />
            <span>خروجی تنظیمات (JSON)</span>
          </button>

          <button
            id={`btn-force-run-table-${table.id}`}
            type="button"
            onClick={() => handleRunTable(true)}
            disabled={isRunning || isForceRunning}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-950 bg-amber-100 hover:bg-amber-200 border border-amber-400 disabled:opacity-50 rounded-md transition-colors shadow-xs cursor-pointer"
            title="دریافت قیمت از تمام منابع فعال جدول بدون شرط تاریخ و Price Guard و اعمال مستقیم روی سایت مقصد"
          >
            <Zap className={`w-3.5 h-3.5 text-amber-700 ${isForceRunning ? 'animate-pulse' : ''}`} />
            <span>{isForceRunning ? 'در حال دریافت و اعمال...' : 'دریافت و اعمال بدون شرط'}</span>
          </button>

          <button
            id={`btn-run-full-table-${table.id}`}
            onClick={() => handleRunTable(false)}
            disabled={isRunning || isForceRunning}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md transition-colors shadow-xs"
          >
            <Play className={`w-3.5 h-3.5 ${isRunning ? 'animate-spin' : ''}`} />
            <span>{isRunning ? 'در حال اجرای سراسری...' : 'اجرای سراسری جدول'}</span>
          </button>
        </div>
      </div>

      {syncTimeMessage && (
        <div className={`p-3 rounded-lg text-xs font-medium border flex items-center justify-between ${
          syncTimeMessage.startsWith('خطا') ? 'bg-rose-50 text-rose-800 border-rose-200' : 'bg-emerald-50 text-emerald-800 border-emerald-200'
        }`}>
          <span>{syncTimeMessage}</span>
          <button onClick={() => setSyncTimeMessage(null)} className="text-gray-400 hover:text-gray-600">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Navigation Tabs between Sources & Table Settings */}
      <div className="flex border-b border-gray-200 gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('sources')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-colors ${
            activeTab === 'sources'
              ? 'border-slate-900 text-slate-900 bg-white'
              : 'border-transparent text-gray-500 hover:text-gray-900 hover:border-gray-300'
          }`}
        >
          <Globe className="w-4 h-4 text-slate-700" />
          <span>منابع قیمت و سلکتورها</span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-gray-100 text-gray-700 font-mono">
            {tableSources.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('prices')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-colors ${
            activeTab === 'prices'
              ? 'border-slate-900 text-slate-900 bg-white'
              : 'border-transparent text-gray-500 hover:text-gray-900 hover:border-gray-300'
          }`}
        >
          <Table className="w-4 h-4 text-slate-700" />
          <span>جدول مقایسه لحظه‌ای منابع و قیمت نهایی</span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-emerald-100 text-emerald-800 font-mono font-bold">
            {tableProducts.length} کالا
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-colors ${
            activeTab === 'settings'
              ? 'border-slate-900 text-slate-900 bg-white'
              : 'border-transparent text-gray-500 hover:text-gray-900 hover:border-gray-300'
          }`}
        >
          <Sliders className="w-4 h-4 text-slate-700" />
          <span>تنظیمات عمومی جدول</span>
        </button>
      </div>

      {activeTab === 'settings' ? (
        /* Settings Section */
        <div className="bg-white rounded-lg border border-gray-200 shadow-xs p-6 max-w-3xl animate-in fade-in duration-150">
          <div className="border-b border-gray-100 pb-4 mb-5 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                <Sliders className="w-4 h-4 text-slate-700" />
                تنظیمات عمومی جدول: {table.name}
              </h2>
              <p className="text-xs text-gray-500 mt-1">
                پیکربندی کارخانه، زمان‌بندی روزانه، دفعات تلاش مجدد و آستانه نوسان قیمت (Price Guard)
              </p>
            </div>
            {settingsSavedSuccess && (
              <span className="inline-flex items-center gap-1 px-3 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded text-xs font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                تنظیمات با موفقیت ذخیره شد
              </span>
            )}
          </div>

          <form onSubmit={handleSaveSettings} className="space-y-4 text-xs">
            <div>
              <label className="block text-gray-700 font-semibold mb-1">
                نام جدول قیمت <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={tableSettings.name}
                onChange={(e) => setTableSettings((prev) => ({ ...prev, name: e.target.value }))}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800"
              />
            </div>

            <div>
              <label className="block text-gray-700 font-semibold mb-1">کارخانه تولیدکننده</label>
              <select
                value={tableSettings.factory_id}
                onChange={(e) => setTableSettings((prev) => ({ ...prev, factory_id: parseInt(e.target.value, 10) }))}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800"
              >
                {factories.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-gray-700 font-semibold mb-1">ساعت شروع پایش روزانه</label>
                <input
                  type="time"
                  value={tableSettings.start_time}
                  onChange={(e) => setTableSettings((prev) => ({ ...prev, start_time: e.target.value }))}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 text-left font-mono"
                />
              </div>

              <div>
                <label className="block text-gray-700 font-semibold mb-1">فاصله تلاش مجدد در صورت عدم انتشار (دقیقه)</label>
                <input
                  type="number"
                  min="5"
                  max="120"
                  value={tableSettings.retry_interval_minutes}
                  onChange={(e) =>
                    setTableSettings((prev) => ({ ...prev, retry_interval_minutes: parseInt(e.target.value, 10) }))
                  }
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono"
                />
              </div>

              <div>
                <label className="block text-gray-700 font-semibold mb-1">حداکثر دفعات تلاش مجدد در روز</label>
                <input
                  type="number"
                  min="1"
                  max="20"
                  value={tableSettings.max_attempts}
                  onChange={(e) => setTableSettings((prev) => ({ ...prev, max_attempts: parseInt(e.target.value, 10) }))}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono"
                />
              </div>

              <div>
                <label className="block text-gray-700 font-semibold mb-1">آستانه محافظ نوسان قیمت (Price Guard درصد)</label>
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={tableSettings.price_guard_percent}
                  onChange={(e) =>
                    setTableSettings((prev) => ({ ...prev, price_guard_percent: parseFloat(e.target.value) }))
                  }
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono"
                />
              </div>

              <div>
                <label className="block text-gray-700 font-semibold mb-1">
                  درصد مالیات بر ارزش افزوده (ارزش افزوده)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={tableSettings.vat_percent ?? 10}
                    onChange={(e) =>
                      setTableSettings((prev) => ({
                        ...prev,
                        vat_percent: e.target.value === '' ? 10 : parseFloat(e.target.value)
                      }))
                    }
                    className="flex-1 px-3 py-2 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono text-xs"
                  />
                  <span className="text-xs text-gray-600 font-medium font-mono">٪</span>
                </div>
                <p className="text-[11px] text-gray-500 mt-1">
                  قیمت نهایی ارسالی به وب‌سایت وردپرس/ووکامرس مقصد، قیمت با احتساب ارزش افزوده خواهد بود (پیش‌فرض: ۱۰٪).
                </p>
              </div>

              <div className="md:col-span-2 p-3 bg-blue-50/60 border border-blue-200/80 rounded-lg">
                <label className="block text-slate-900 font-bold mb-1">
                  تعدیل پیش‌فرض قیمت جدول (تومان)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    placeholder="مثلاً 100- یا 200+ (پیش‌فرض: 0)"
                    value={tableSettings.default_price_adjustment || ''}
                    onChange={(e) =>
                      setTableSettings((prev) => ({
                        ...prev,
                        default_price_adjustment: e.target.value === '' ? 0 : parseFloat(e.target.value)
                      }))
                    }
                    className="flex-1 px-3 py-2 bg-white border border-blue-300 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono text-xs"
                  />
                  <span className="text-xs text-blue-900 font-medium">تومان</span>
                </div>
                <p className="text-[11px] text-blue-800/80 mt-1.5 leading-relaxed">
                  مقدار اضافه یا کسر برای تمام کالاهای این جدول (مثلاً <strong>100-</strong> برای کسر ۱۰۰ تومان از کمترین قیمت بازار، یا <strong>150+</strong> برای افزایش). در صورتی که برای کالایی تعدیل اختصاصی در فرم ویرایش محصول تنظیم شده باشد، اولویت با تنظیم تکی آن کالا خواهد بود.
                </p>
              </div>
            </div>

            {/* Product Assignment & ACF Mode Section */}
            <div className="p-4 bg-purple-50/70 border border-purple-200 rounded-lg space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <label className="block text-purple-950 font-bold text-xs">
                    نحوه انتساب کالاها به جدول (بر اساس ساختار قالب وردپرس - generateDataTable.php)
                  </label>
                  <p className="text-[11px] text-purple-800/80 mt-0.5">
                    سیستم اولویت انتساب را به ترتیب بررسی می‌کند: ۱. انتخاب دستی (ACF products) ۲. فیلتر ویژگی‌ها (product_by_attr) ۳. دسته و کارخانه خودکار.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setManualProductIdsDraft(tableSettings.manual_product_ids || []);
                    setIsManualModalOpen(true);
                  }}
                  className="px-3 py-1.5 bg-purple-700 hover:bg-purple-800 text-white rounded text-xs font-semibold shadow-xs flex items-center gap-1.5 cursor-pointer shrink-0 self-start sm:self-auto"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>مدیریت محصولات دستی (ACF Products)</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                <span className="font-semibold text-purple-900">وضعیت پیوند کالاها:</span>
                {tableSettings.manual_product_ids && tableSettings.manual_product_ids.length > 0 ? (
                  <span className="px-2.5 py-0.5 bg-purple-100 text-purple-800 rounded font-bold border border-purple-300">
                    دستی: {tableSettings.manual_product_ids.length} کالا مستقیماً در این جدول چیده شده‌اند
                  </span>
                ) : table.product_by_attr && table.product_by_attr.length > 0 ? (
                  <span className="px-2.5 py-0.5 bg-blue-100 text-blue-800 rounded font-bold border border-blue-300">
                    بر اساس ویژگی‌ها: {table.product_by_attr.length} شرط ویژگی فعال است
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 bg-gray-100 text-gray-800 rounded font-bold border border-gray-300">
                    اتصال خودکار: کالاهای دارای کارخانه «{table.factory_name}» و دسته «{table.category_name || 'همه'}»
                  </span>
                )}

                {tableSettings.manual_product_ids && tableSettings.manual_product_ids.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setTableSettings((prev) => ({
                        ...prev,
                        assignment_mode: 'TAXONOMY',
                        manual_product_ids: []
                      }));
                    }}
                    className="text-[11px] text-rose-600 hover:underline mr-auto font-medium"
                  >
                    تغییر به اتصال خودکار (حذف لیست دستی)
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <input
                type="checkbox"
                id="active-toggle"
                checked={tableSettings.active}
                onChange={(e) => setTableSettings((prev) => ({ ...prev, active: e.target.checked }))}
                className="rounded border-gray-300 text-slate-800 focus:ring-slate-800"
              />
              <label htmlFor="active-toggle" className="text-gray-700 font-medium">
                این جدول قیمت فعال باشد (کلید اصلی پایش و به‌روزرسانی قیمت‌ها در سایت مقصد)
              </label>
            </div>

            <div className="pt-4 border-t border-gray-100 flex justify-end">
              <button
                type="submit"
                disabled={savingSettings}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded transition-colors shadow-xs"
              >
                {savingSettings ? 'در حال ذخیره...' : 'ذخیره تنظیمات جدول'}
              </button>
            </div>
          </form>

          {onDeleteTable && (
            <div className="mt-8 pt-6 border-t border-rose-100">
              <div className="p-4 bg-rose-50/60 rounded-lg border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="text-xs font-bold text-rose-800 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-rose-600" />
                    حذف این جدول قیمت
                  </h4>
                  <p className="text-[11px] text-rose-600 mt-0.5">
                    با حذف جدول، کلیه منابع متصل، سلکتورها و تاریخچه نسخه‌های آن حذف خواهند شد.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsDeleteTableModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-md transition-colors shadow-xs shrink-0 self-start sm:self-auto"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف جدول قیمت</span>
                </button>
              </div>
            </div>
          )}
        </div>
      ) : activeTab === 'prices' ? (
        /* Prices Matrix & Source Comparison Section */
        <div className="space-y-4 animate-in fade-in duration-150">
          {/* Header & Filter Controls */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-lg border border-gray-200 shadow-xs">
            <div>
              <h2 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                <Table className="w-4 h-4 text-slate-800" />
                <span>جدول مقایسه لحظه‌ای قیمت‌ها بین تمام منابع ({table.name})</span>
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                مقایسه شفاف آخرین قیمت‌های استخراج‌شده از هر سورس به همراه محاسبه حداقل قیمت (کمترین نرخ بازار) و قیمت جاری سیستم
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={priceSearchTerm}
                  onChange={(e) => setPriceSearchTerm(e.target.value)}
                  placeholder="جستجو در کالاها یا سایز..."
                  className="pl-3 pr-8 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-md focus:bg-white focus:outline-none focus:border-slate-800 w-48 sm:w-56"
                />
              </div>

              <button
                type="button"
                onClick={() => handleRunTable(true)}
                disabled={isRunning || isForceRunning}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-amber-100 hover:bg-amber-200 border border-amber-400 disabled:opacity-50 rounded-md transition-colors shadow-xs shrink-0 cursor-pointer"
                title="دریافت قیمت تمام منابع جدول بدون شرط تاریخ و Price Guard و اعمال مستقیم روی سایت مقصد"
              >
                <Zap className={`w-3 h-3 text-amber-700 ${isForceRunning ? 'animate-pulse' : ''}`} />
                <span>{isForceRunning ? 'در حال اعمال...' : 'دریافت و اعمال بدون شرط'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleRunTable(false)}
                disabled={isRunning || isForceRunning}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md transition-colors shadow-xs shrink-0 cursor-pointer"
              >
                <Play className={`w-3 h-3 ${isRunning ? 'animate-spin' : ''}`} />
                <span>{isRunning ? 'در حال پایش...' : 'بروزرسانی مجدد قیمت‌ها'}</span>
              </button>
            </div>
          </div>

          {/* Quick Metrics Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="bg-white p-3 rounded-lg border border-gray-200 shadow-xs">
              <span className="text-gray-500 block text-[11px]">تعداد کل کالاهای جدول</span>
              <span className="font-bold text-slate-900 text-sm font-mono mt-0.5 block">{tableProducts.length} کالا</span>
            </div>
            <div className="bg-white p-3 rounded-lg border border-gray-200 shadow-xs">
              <span className="text-gray-500 block text-[11px]">منابع استخراج فعال</span>
              <span className="font-bold text-slate-900 text-sm font-mono mt-0.5 block">{tableSources.length} منبع رقیب</span>
            </div>
            <div className="bg-white p-3 rounded-lg border border-gray-200 shadow-xs">
              <span className="text-gray-500 block text-[11px]">منابع بروزرسانی شده امروز</span>
              <span className="font-bold text-emerald-700 text-sm font-mono mt-0.5 block">
                {tableSources.filter((s) => s.today_status === 'UPDATED' || s.today_status === 'DONE').length} از {tableSources.length}
              </span>
            </div>
            <div className="bg-white p-3 rounded-lg border border-gray-200 shadow-xs">
              <span className="text-gray-500 block text-[11px]">وضعیت پایش سراسری</span>
              <span className="font-bold text-slate-800 text-xs mt-1 block">
                {table.today_status === 'COMPLETED' ? '✓ کامل شده امروز' : 'در حال انتظار یا پایش'}
              </span>
            </div>
          </div>

          {/* Price Matrix Table */}
          <div className="bg-white rounded-lg border border-gray-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-gray-200 text-gray-600 font-semibold">
                    <th className="py-3 px-3 w-10 text-center">#</th>
                    <th className="py-3 px-3 min-w-[140px]">نام محصول</th>
                    <th className="py-3 px-3 w-20 text-center">کد WP</th>
                    <th className="py-3 px-3 w-20 text-center">سایز</th>

                    {/* Columns for each active source */}
                    {tableSources.map((source) => (
                      <th key={source.id} className="py-3 px-3 min-w-[130px] border-r border-gray-200/80 bg-slate-100/40">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-bold text-slate-900 truncate" title={source.site_name || `منبع #${source.id}`}>
                            {source.site_name || `منبع #${source.id}`}
                          </span>
                          <span
                            className={`text-[9px] px-1.5 py-0.2 rounded w-fit font-medium ${
                              source.today_status === 'UPDATED' || source.today_status === 'DONE'
                                ? 'bg-emerald-100 text-emerald-800'
                                : source.today_status === 'FAILED'
                                ? 'bg-rose-100 text-rose-800'
                                : source.today_status === 'NOT_UPDATED'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-gray-200 text-gray-700'
                            }`}
                          >
                            {source.today_status === 'UPDATED' || source.today_status === 'DONE'
                              ? 'بروز'
                              : source.today_status === 'FAILED'
                              ? 'خطا'
                              : source.today_status === 'NOT_UPDATED'
                              ? 'قدیمی'
                              : 'در انتظار'}
                          </span>
                        </div>
                      </th>
                    ))}

                    <th className="py-3 px-3 min-w-[120px] bg-emerald-50 text-emerald-950 font-bold border-r border-emerald-200">
                      کمترین قیمت بازار ★
                    </th>
                    <th className="py-3 px-3 min-w-[100px] bg-purple-50 text-purple-950 font-bold border-r border-purple-200 text-center">
                      تعدیل قیمت (افست)
                    </th>
                    <th className="py-3 px-3 min-w-[150px] bg-blue-50 text-blue-950 font-bold border-r border-blue-200">
                      قیمت ارسالی به مقصد (با ارزش افزوده) ★
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-gray-100">
                  {tableProducts
                    .filter((p) => {
                      if (!priceSearchTerm.trim()) return true;
                      const term = priceSearchTerm.toLowerCase();
                      return (
                        p.name.toLowerCase().includes(term) ||
                        String(p.post_id).includes(term) ||
                        (p.sku && p.sku.toLowerCase().includes(term)) ||
                        (p.attributes?.pa_size && String(p.attributes.pa_size).toLowerCase().includes(term))
                      );
                    })
                    .map((product, idx) => {
                      // Collect all extracted valid prices for this product across sources
                      const sourceObservations = tableSources.map((source) => {
                        const sel = getSelectorForProduct(source.id, product.id);
                        const raw = sel?.last_extracted_value;
                        const num = sel?.last_parsed_price || (raw ? parseInt(raw.replace(/[^0-9]/g, ''), 10) : 0);
                        const isValid = sel?.last_status === 'VALID' && num > 0;
                        return {
                          sourceId: source.id,
                          selector: sel,
                          raw,
                          num,
                          isValid
                        };
                      });

                      const validPrices = sourceObservations.filter((s) => s.isValid).map((s) => s.num);
                      const minPrice = validPrices.length > 0 ? Math.min(...validPrices) : null;
                      const vatPercent = typeof table.vat_percent === 'number' ? table.vat_percent : 10;
                      const effectiveAdj =
                        product.price_adjustment !== undefined && product.price_adjustment !== null
                          ? product.price_adjustment
                          : (table.default_price_adjustment || 0);

                      const baseCalcPrice =
                        minPrice !== null
                          ? Math.max(0, minPrice + effectiveAdj)
                          : (product.current_price || 0);

                      const roundUpTo50 = (val: number): number => {
                        if (!Number.isFinite(val) || val <= 0) return 0;
                        const cleaned = Math.round(val * 1e6) / 1e6;
                        return Math.ceil(cleaned / 50) * 50;
                      };

                      const computedVatPrice =
                        baseCalcPrice > 0
                          ? roundUpTo50(vatPercent > 0 ? (baseCalcPrice * (100 + vatPercent)) / 100 : baseCalcPrice)
                          : 0;

                      const finalVatPrice =
                        computedVatPrice > 0
                          ? computedVatPrice
                          : (product.price_with_vat ? roundUpTo50(product.price_with_vat) : 0);

                      return (
                        <tr key={product.id} className="hover:bg-gray-50/80 transition-colors">
                          <td className="py-3 px-3 text-center text-gray-400 font-mono text-[11px]">{idx + 1}</td>
                          <td className="py-3 px-3 font-semibold text-gray-900">{product.name}</td>
                          <td className="py-3 px-3 text-center font-mono text-gray-500 text-[11px]">{product.post_id}</td>
                          <td className="py-3 px-3 text-center text-gray-600 font-mono">
                            {product.attributes?.pa_size || '—'}
                          </td>

                          {/* Source values */}
                          {sourceObservations.map((obs) => {
                            const isMinWinner = obs.isValid && minPrice !== null && obs.num === minPrice;

                            return (
                              <td
                                key={obs.sourceId}
                                className={`py-3 px-3 border-r border-gray-100 ${
                                  isMinWinner ? 'bg-emerald-50/40' : ''
                                }`}
                              >
                                {obs.raw ? (
                                  <div className="flex flex-col gap-0.5">
                                    <div className="flex items-center gap-1">
                                      <strong
                                        className={`font-mono font-bold text-xs ${
                                          isMinWinner ? 'text-emerald-700' : 'text-gray-900'
                                        }`}
                                      >
                                        {obs.raw}
                                      </strong>
                                      <span className="text-[10px] text-gray-400">تومان</span>
                                      {isMinWinner && (
                                        <span className="bg-emerald-100 text-emerald-800 text-[9px] font-bold px-1 py-0.2 rounded shrink-0">
                                          کمترین ★
                                        </span>
                                      )}
                                    </div>
                                    {obs.selector?.last_extracted_at && (
                                      <span
                                        className="text-[9px] text-gray-400 truncate"
                                        title={new Date(obs.selector.last_extracted_at).toLocaleString('fa-IR')}
                                      >
                                        {new Date(obs.selector.last_extracted_at).toLocaleTimeString('fa-IR', {
                                          hour: '2-digit',
                                          minute: '2-digit'
                                        })}
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-gray-300 text-xs">—</span>
                                )}
                              </td>
                            );
                          })}

                          {/* Minimum Calculated Price */}
                          <td className="py-3 px-3 border-r border-emerald-100 bg-emerald-50/20">
                            {minPrice !== null ? (
                              <div className="flex items-center gap-1 font-bold text-emerald-800 font-mono">
                                <span>{minPrice.toLocaleString('fa-IR')}</span>
                                <span className="text-[10px] text-emerald-600 font-normal">تومان</span>
                              </div>
                            ) : (
                              <span className="text-gray-400 text-xs italic">در انتظار استخراج</span>
                            )}
                          </td>

                          {/* Price Adjustment (Offset) */}
                          <td className="py-3 px-3 border-r border-purple-100 bg-purple-50/10 text-center font-mono">
                            {(() => {
                              const hasCustom = product.price_adjustment !== undefined && product.price_adjustment !== null;
                              if (effectiveAdj === 0) {
                                return <span className="text-gray-400 text-[11px]">بدون تغییر (۰)</span>;
                              }

                              return (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold ${
                                    effectiveAdj < 0
                                      ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  }`}
                                  title={hasCustom ? 'تنظیم اختصاصی این کالا' : 'ارث‌بری از تنظیم جدول'}
                                >
                                  <span>{effectiveAdj > 0 ? `+${effectiveAdj.toLocaleString('fa-IR')}` : effectiveAdj.toLocaleString('fa-IR')}</span>
                                  <span className="text-[9px] font-normal">{hasCustom ? 'تک' : 'جدول'}</span>
                                </span>
                              );
                            })()}
                          </td>

                          {/* Final Published Price Sent to Destination (WITH VAT) */}
                          <td className="py-3 px-3 border-r border-blue-100 bg-blue-50/30">
                            <div className="flex flex-col gap-1">
                              <div className="flex items-center gap-1 font-bold text-blue-950 font-mono text-sm">
                                <span>
                                  {finalVatPrice > 0
                                    ? finalVatPrice.toLocaleString('fa-IR')
                                    : '—'}
                                </span>
                                <span className="text-[10px] text-blue-700 font-normal">تومان</span>
                                {finalVatPrice > 0 && (
                                  <span className="inline-flex items-center text-[9px] font-bold text-blue-800 bg-blue-100 px-1 py-0.5 rounded border border-blue-200">
                                    با ارزش افزوده ({vatPercent}٪)
                                  </span>
                                )}
                              </div>

                              {baseCalcPrice > 0 && (
                                <div className="text-[10px] text-gray-500 font-mono">
                                  <span>پایه (بدون مالیات): </span>
                                  <span className="font-semibold">{baseCalcPrice.toLocaleString('fa-IR')} تومان</span>
                                </div>
                              )}

                              {/* WordPress price fluctuation status & diff (matches generateDataTable.php) */}
                              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                {product.price_status === 2 || (product.previous_price && product.current_price > product.previous_price) ? (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                                    <span>▲</span>
                                    <span>+{(product.price_diff || (product.previous_price ? product.current_price - product.previous_price : 0)).toLocaleString('fa-IR')}</span>
                                    <span className="text-[9px] font-normal">افزایش</span>
                                  </span>
                                ) : product.price_status === 1 || (product.previous_price && product.current_price < product.previous_price) ? (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200">
                                    <span>▼</span>
                                    <span>-{(product.price_diff || (product.previous_price ? product.previous_price - product.current_price : 0)).toLocaleString('fa-IR')}</span>
                                    <span className="text-[9px] font-normal">کاهش</span>
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-gray-400 bg-gray-50 px-1.5 py-0.2 rounded border border-gray-100">
                                    ثابت
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })}

                  {tableProducts.length === 0 && (
                    <tr>
                      <td colSpan={6 + tableSources.length} className="py-8 text-center text-gray-400 text-xs">
                        هیچ کالایی برای این جدول قیمت یافت نشد.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* Sources & Selectors Section */
        <div className="space-y-4">
          <div className="flex items-center justify-between bg-white p-4 rounded-lg border border-gray-200 shadow-xs">
            <div>
              <h2 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                <Globe className="w-4 h-4 text-slate-800" />
                منابع استخراج قیمت برای این جدول
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                تعریف سایت رقیب، آدرس URL، سلکتور تاریخ جدول، دستورات قبل از استخراج و XPath قیمت محصولات
              </p>
            </div>

            <div className="flex items-center gap-2">
              {tableSources.length > 1 && (
                <div className="flex items-center gap-1 border border-gray-200 rounded-md p-0.5 bg-gray-50">
                  <button
                    type="button"
                    onClick={() => {
                      const allOpen: Record<number, boolean> = {};
                      tableSources.forEach((s) => (allOpen[s.id] = true));
                      setExpandedSources(allOpen);
                    }}
                    className="px-2 py-1 text-[11px] font-medium text-gray-700 hover:text-slate-900 hover:bg-white rounded transition-colors"
                    title="باز کردن تمام منابع"
                  >
                    باز کردن همه
                  </button>
                  <span className="text-gray-300">|</span>
                  <button
                    type="button"
                    onClick={() => {
                      const allClosed: Record<number, boolean> = {};
                      tableSources.forEach((s) => (allClosed[s.id] = false));
                      setExpandedSources(allClosed);
                    }}
                    className="px-2 py-1 text-[11px] font-medium text-gray-700 hover:text-slate-900 hover:bg-white rounded transition-colors"
                    title="بستن تمام منابع"
                  >
                    بستن همه
                  </button>
                </div>
              )}

              {onSaveTableSource && (
                <button
                  type="button"
                  onClick={() => setIsAddSourceModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors shadow-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>افزودن منبع جدید</span>
                </button>
              )}
            </div>
          </div>

          {tableSources.length === 0 ? (
            <div className="bg-white p-8 text-center rounded-lg border border-dashed border-gray-300 text-xs text-gray-400">
              هنوز هیچ منبعی برای این جدول تعریف نشده است.
              <br />
              برای شروع روی دکمه «افزودن منبع جدید» کلیک کنید و سایت رقیب و URL صفحه را وارد نمایید.
            </div>
          ) : (
            <div className="space-y-5">
              {tableSources.map((source) => {
                const currentSiteIdVal = getSourceSiteId(source);
                const currentUrlVal = getSourceUrl(source);
                const currentXPathVal = getSourceUpdateXPath(source);
                const siteObj = sites.find((s) => s.id === currentSiteIdVal) || sites.find((s) => s.id === source.site_id);
                const overrideActions = getSourceOverrideActions(source.id);
                const siteDefaults = getSiteDefaultActions(currentSiteIdVal);
                const hasOverrides = overrideActions.length > 0;
                const isSourceOpen = expandedSources[source.id] !== false; // open by default, can be collapsed
                const isProductsOpen = expandedProducts[source.id] !== false; // open by default
                const isActionsOpen = expandedActions[source.id] === true;

                return (
                  <div
                    key={source.id}
                    className="bg-white rounded-lg border border-gray-200 shadow-xs overflow-hidden transition-all"
                  >
                    {/* Source Card Header */}
                    <div 
                      className="p-4 bg-slate-50/80 border-b border-gray-200 flex flex-col md:flex-row md:items-center justify-between gap-3 cursor-pointer select-none hover:bg-slate-100/70 transition-colors"
                      onClick={() => setExpandedSources((prev) => ({ ...prev, [source.id]: !isSourceOpen }))}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {/* Collapse / Expand Indicator Icon */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedSources((prev) => ({ ...prev, [source.id]: !isSourceOpen }));
                          }}
                          className="p-1 text-slate-700 hover:text-slate-900 hover:bg-gray-200/70 rounded transition-colors"
                          title={isSourceOpen ? 'بستن منبع (Collapse)' : 'باز کردن منبع (Expand)'}
                        >
                          {isSourceOpen ? (
                            <ChevronUp className="w-4 h-4 text-slate-700" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-slate-700" />
                          )}
                        </button>

                        <span className="font-bold text-sm text-gray-900 flex items-center gap-1.5">
                          <Globe className="w-4 h-4 text-slate-700" />
                          {source.site_name || siteObj?.name || `سایت ${source.site_id}`}
                        </span>

                        <span
                          className={`text-[11px] px-2 py-0.5 rounded font-medium border ${
                            siteObj?.scrape_method === 'PLAYWRIGHT'
                              ? 'bg-purple-50 text-purple-700 border-purple-200'
                              : 'bg-blue-50 text-blue-700 border-blue-200'
                          }`}
                        >
                          {siteObj?.scrape_method === 'PLAYWRIGHT' ? 'Playwright' : 'FETCH'}
                        </span>

                        <span
                          className={`text-[11px] px-2 py-0.5 rounded font-medium ${
                            source.fresh
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                        >
                          {source.fresh ? 'بروز امروز' : 'قدیمی / نامشخص'}
                        </span>

                        <span
                          className={`text-[11px] px-2 py-0.5 rounded font-medium ${
                            source.today_status === 'DONE' || source.today_status === 'UPDATED'
                              ? 'bg-emerald-100 text-emerald-800'
                              : source.today_status === 'FAILED'
                              ? 'bg-rose-100 text-rose-800 border border-rose-200'
                              : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {source.today_status === 'DONE' || source.today_status === 'UPDATED'
                            ? 'استخراج موفق'
                            : source.today_status === 'FAILED'
                            ? 'خطا در استخراج'
                            : 'در انتظار'}
                        </span>

                        {source.today_status === 'FAILED' && source.last_error && (
                          <span
                            className="text-[11px] text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200 font-medium max-w-sm truncate"
                            title={source.last_error}
                          >
                            علت خطا: {source.last_error}
                          </span>
                        )}

                        {source.last_update_text && (
                          <span className="text-xs text-gray-500 mr-2">
                            تاریخ خوانده شده: <strong className="text-gray-800">{source.last_update_text}</strong>
                          </span>
                        )}
                      </div>

                      {/* Header Controls */}
                      <div className="flex items-center gap-1.5 self-end md:self-auto" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => handleRunSource(source.id, false)}
                          disabled={runningSourceId === source.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-800 bg-white border border-gray-300 rounded hover:bg-gray-50 shadow-xs disabled:opacity-50 transition-colors"
                          title="اجرای مستقل این منبع (با بررسی شرط تاریخ)"
                        >
                          <Play className={`w-3 h-3 ${runningSourceId === source.id ? 'animate-spin' : ''}`} />
                          <span>تست استخراج</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRunSource(source.id, true)}
                          disabled={runningSourceId === source.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-amber-950 bg-amber-100 hover:bg-amber-200 border border-amber-400 rounded shadow-xs disabled:opacity-50 transition-colors cursor-pointer"
                          title="دریافت قیمت این منبع بدون شرط تاریخ و Price Guard و اعمال مستقیم روی سایت مقصد"
                        >
                          <Zap className={`w-3 h-3 text-amber-700 ${runningSourceId === source.id ? 'animate-spin' : ''}`} />
                          <span>دریافت و اعمال بدون شرط</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setEditingSourceSettings(source)}
                          className="p-1.5 text-gray-500 hover:text-slate-900 border border-gray-200 rounded hover:bg-gray-50 transition-colors"
                          title="تنظیمات پیشرفته منبع"
                        >
                          <Sliders className="w-3.5 h-3.5" />
                        </button>

                        {onDeleteTableSource && (
                          <button
                            type="button"
                            onClick={() => handleDeleteSource(source)}
                            className="p-1.5 text-rose-500 hover:text-rose-700 border border-rose-200 rounded hover:bg-rose-50 transition-colors"
                            title="حذف این منبع"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setExpandedSources((prev) => ({ ...prev, [source.id]: !isSourceOpen }))}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-gray-100 hover:bg-gray-200 border border-gray-300 rounded transition-colors"
                          title={isSourceOpen ? 'بستن مشخصات منبع' : 'مشاهده و باز کردن مشخصات منبع'}
                        >
                          <span>{isSourceOpen ? 'بستن' : 'باز کردن'}</span>
                          {isSourceOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    {/* Source Body (Collapsible) */}
                    {isSourceOpen && (
                      <div className="divide-y divide-gray-100 animate-in fade-in duration-150">

                    {/* Live Test Extraction Feedback Report */}
                    {sourceTestReports[source.id] && (
                      <div className="p-4 bg-slate-50 border-b border-gray-200 text-xs space-y-3 animate-in fade-in duration-200">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            {sourceTestReports[source.id].success ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            ) : (
                              <AlertCircle className="w-4 h-4 text-amber-600" />
                            )}
                            <span className="font-bold text-gray-900">
                              گزارش تست استخراج: {sourceTestReports[source.id].message || (sourceTestReports[source.id].success ? 'موفق' : 'ناموفق')}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setSourceTestReports((prev) => {
                              const next = { ...prev };
                              delete next[source.id];
                              return next;
                            })}
                            className="text-gray-400 hover:text-gray-600 text-[11px] p-1 font-semibold"
                          >
                            بستن گزارش ✕
                          </button>
                        </div>

                        {/* Date Evaluation */}
                        <div className="flex items-center gap-2 text-[11px] bg-white p-2.5 rounded border border-gray-200">
                          <span className="text-gray-500 font-medium">تاریخ خوانده شده از صفحه:</span>
                          <span className="font-semibold text-gray-800">
                            {sourceTestReports[source.id].last_update_text || 'خوانده نشد یا تعیین نشده است'}
                          </span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            sourceTestReports[source.id].forced
                              ? 'bg-amber-100 text-amber-900 border border-amber-300'
                              : sourceTestReports[source.id].fresh
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}>
                            {sourceTestReports[source.id].forced
                              ? 'ثبت و اعمال اجباری (بدون شرط تاریخ و Price Guard)'
                              : sourceTestReports[source.id].fresh
                              ? 'بروز امروز'
                              : 'قدیمی یا نامشخص'}
                          </span>
                          {sourceTestReports[source.id].wordpress_status &&
                            sourceTestReports[source.id].wordpress_status !== 'SKIPPED' && (
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                sourceTestReports[source.id].wordpress_status === 'SUCCESS'
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                  : 'bg-rose-100 text-rose-800 border border-rose-300'
                              }`}>
                                {sourceTestReports[source.id].wordpress_status === 'SUCCESS'
                                  ? `اعمال در سایت مقصد: ${sourceTestReports[source.id].wordpress_updated ?? 0} محصول`
                                  : `خطای ارسال به مقصد`}
                              </span>
                            )}
                        </div>

                        {/* Product Results */}
                        {Array.isArray(sourceTestReports[source.id].product_results) &&
                         sourceTestReports[source.id].product_results.length > 0 && (
                          <div className="bg-white rounded border border-gray-200 overflow-hidden">
                            <div className="px-3 py-2 bg-gray-50 font-semibold text-gray-700 text-[11px] border-b border-gray-200 flex justify-between items-center">
                              <span>وضعیت سلکتورهای کالاهای این منبع:</span>
                              {sourceTestReports[source.id].stale_date_skipped ||
                              sourceTestReports[source.id].source_status === 'NOT_UPDATED' ? (
                                <span className="text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 font-bold">
                                  متوقف به‌علت قدیمی بودن تاریخ ({sourceTestReports[source.id].product_results.length} کالا)
                                </span>
                              ) : (
                                <span className="text-emerald-700 font-bold">
                                  {sourceTestReports[source.id].products_extracted} موفق از {sourceTestReports[source.id].product_results.length} کالا
                                </span>
                              )}
                            </div>
                            <div className="divide-y divide-gray-100 max-h-48 overflow-y-auto">
                              {sourceTestReports[source.id].product_results.map((pr: any) => (
                                <div key={pr.product_id} className="p-2.5 flex items-center justify-between text-[11px]">
                                  <div className="space-y-0.5">
                                    <span className="font-bold text-gray-800 block">{pr.product_name}</span>
                                    <span className="font-mono text-[10px] text-gray-400 dir-ltr block">{pr.price_xpath}</span>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    {pr.success ? (
                                      <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 font-mono">
                                        {Number(pr.extracted_price).toLocaleString('fa-IR')} تومان
                                      </span>
                                    ) : pr.status === 'SKIPPED_STALE_DATE' || pr.status === 'NOT_UPDATED' ? (
                                      <span className="text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 font-medium">
                                        {pr.error || 'استخراج نشد (تاریخ بروز نیست)'}
                                      </span>
                                    ) : (
                                      <span className="text-rose-600 bg-rose-50 px-2 py-0.5 rounded border border-rose-200 font-medium">
                                        {pr.error || 'المان با این XPath یافت نشد'}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                      {/* Source Site, URL & Table Update XPath Form */}
                      <div className="p-4 border-b border-gray-100 space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                          {/* Site Select Input */}
                          <div className="md:col-span-3">
                            <label className="block text-xs font-semibold text-gray-700 mb-1">
                              سایت منبع
                            </label>
                            <select
                              value={currentSiteIdVal}
                              onChange={(e) => setSourceSites((prev) => ({ ...prev, [source.id]: parseInt(e.target.value, 10) }))}
                              className="w-full px-2.5 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded focus:bg-white focus:border-slate-800 focus:outline-none"
                            >
                              {sites.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          </div>

                          {/* URL Direct Input */}
                          <div className="md:col-span-5">
                            <label className="block text-xs font-semibold text-gray-700 mb-1">
                              آدرس صفحه استخراج (URL مستقیم)
                            </label>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="url"
                                value={currentUrlVal}
                                onChange={(e) => setSourceUrls((prev) => ({ ...prev, [source.id]: e.target.value }))}
                                placeholder="https://example.com/rebar/zobahan"
                                className="w-full px-3 py-1.5 font-mono text-xs dir-ltr text-right bg-gray-50 border border-gray-200 rounded focus:bg-white focus:border-slate-800 focus:outline-none"
                              />
                              {currentUrlVal && (
                                <a
                                  href={currentUrlVal}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="p-1.5 text-gray-400 hover:text-slate-800 border border-gray-200 rounded hover:bg-gray-50"
                                  title="باز کردن در تب جدید"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              )}
                            </div>
                          </div>

                          {/* Table Update XPath Input */}
                          <div className="md:col-span-4">
                            <div className="flex items-center justify-between mb-1">
                              <label className="block text-xs font-semibold text-gray-700">
                                XPath تاریخ کل جدول
                              </label>
                              <span className="text-[11px] text-gray-400">اختیاری</span>
                            </div>
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                value={currentXPathVal}
                                onChange={(e) => setSourceUpdateXPaths((prev) => ({ ...prev, [source.id]: e.target.value }))}
                                placeholder="//div[@class='update-time']"
                                className="w-full px-2.5 py-1.5 font-mono text-xs dir-ltr text-right bg-gray-50 border border-gray-200 rounded focus:bg-white focus:border-slate-800 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleOpenSourceTester(source, currentXPathVal || undefined, 'DATE')}
                                className="p-1.5 text-gray-600 hover:text-slate-900 border border-gray-200 rounded hover:bg-gray-100 transition-colors"
                                title="تست XPath تاریخ جدول"
                              >
                                <Play className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleOpenSourcePicker(
                                    source,
                                    (pickedXPath) => {
                                      setSourceUpdateXPaths((prev) => ({ ...prev, [source.id]: pickedXPath }));
                                    },
                                    'TABLE_UPDATE'
                                  )
                                }
                                className="p-1.5 text-gray-600 hover:text-slate-900 border border-gray-200 rounded hover:bg-gray-100 transition-colors"
                                title="انتخابگر تعاملی تاریخ با موس (Picker)"
                              >
                                <MousePointerClick className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setSourceUpdateXPaths((prev) => ({ ...prev, [source.id]: '' }))}
                                className="p-1.5 text-gray-400 hover:text-rose-600 border border-gray-200 rounded hover:bg-gray-100 transition-colors"
                                title="پاک کردن"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                              {onSaveTableSource && (
                                <button
                                  type="button"
                                  onClick={() => handleSaveSourceInline(source)}
                                  disabled={savingSourceId === source.id}
                                  className="px-2.5 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded transition-colors disabled:opacity-50 flex items-center gap-1 shrink-0"
                                  title="ذخیره سایت، URL و XPath منبع"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>{savingSourceId === source.id ? '...' : 'ذخیره'}</span>
                                </button>
                              )}
                            </div>
                            {source.today_status === 'FAILED' && source.last_error?.includes('المان تاریخ') && (
                              <p className="text-[11px] text-rose-600 mt-1.5 leading-relaxed bg-rose-50/70 p-1.5 rounded border border-rose-200/70">
                                ⚠️ المان تاریخ با این XPath در صفحه پیدا نشد. می‌توانید با دکمه انتخابگر (موس) آن را دوباره انتخاب کنید یا در صورت عدم نیاز به اعتبارسنجی تاریخ، این فیلد را پاک کرده و ذخیره نمایید.
                              </p>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Pre-Extraction Page Actions for this Source (Requirement #5) */}
                      <div className="bg-slate-50/60 rounded-md border border-gray-200 p-3 space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Layers className="w-4 h-4 text-slate-700" />
                            <span className="text-xs font-bold text-gray-800">دستورات قبل از استخراج:</span>
                            {hasOverrides ? (
                              <span className="text-[11px] px-2 py-0.5 rounded font-semibold bg-purple-50 text-purple-700 border border-purple-200">
                                در حال استفاده از {overrideActions.length} دستور اختصاصی این منبع
                              </span>
                            ) : (
                              <span className="text-[11px] px-2 py-0.5 rounded font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                                در حال استفاده از {siteDefaults.length} دستور پیش‌فرض سایت ({siteObj?.name || source.site_name || `سایت ${currentSiteIdVal}`})
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            {hasOverrides ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActionModal({
                                      isOpen: true,
                                      sourceId: source.id,
                                      actionId: null,
                                      action_type: 'WAIT',
                                      selector: '',
                                      value: '1000',
                                      active: true
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-800 bg-white border border-gray-300 rounded hover:bg-gray-50"
                                >
                                  <Plus className="w-3 h-3" />
                                  <span>افزودن دستور اختصاصی</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRevertToSiteDefaults(source.id)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded transition-colors"
                                  title="حذف دستورات اختصاصی و بازگشت به پیش‌فرض‌های سایت"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>بازگشت به پیش‌فرض سایت</span>
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setActionModal({
                                    isOpen: true,
                                    sourceId: source.id,
                                    actionId: null,
                                    action_type: 'WAIT',
                                    selector: '',
                                    value: '1000',
                                    active: true
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-800 bg-white border border-gray-300 rounded hover:bg-gray-50 shadow-xs"
                              >
                                <Plus className="w-3 h-3" />
                                <span>تعریف دستورات اختصاصی برای این منبع</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => setExpandedActions((prev) => ({ ...prev, [source.id]: !isActionsOpen }))}
                              className="p-1 text-gray-500 hover:text-gray-900 rounded"
                              title={isActionsOpen ? 'بستن لیست دستورات' : 'مشاهده لیست دستورات'}
                            >
                              {isActionsOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>

                        {/* Expandable actions preview / editor */}
                        {isActionsOpen && (
                          <div className="pt-2 border-t border-gray-200 space-y-2">
                            {hasOverrides ? (
                              <div className="space-y-1.5">
                                <div className="text-[11px] text-gray-500">
                                  دستورات اختصاصی زیر قبل از استخراج این منبع به ترتیب اجرا می‌شوند:
                                </div>
                                {overrideActions.map((action, idx) => {
                                  const typeInfo = getActionTypeLabel(action.action_type);
                                  const Icon = typeInfo.icon;
                                  return (
                                    <div
                                      key={action.id}
                                      className="flex items-center justify-between p-2 rounded bg-white border border-gray-200 text-xs"
                                    >
                                      <div className="flex items-center gap-2">
                                        <div className="flex flex-col gap-0.5">
                                          <button
                                            type="button"
                                            disabled={idx === 0}
                                            onClick={() => handleMoveSourceAction(source.id, idx, 'UP')}
                                            className="p-0.5 text-gray-400 hover:text-slate-800 disabled:opacity-20"
                                          >
                                            <MoveUp className="w-3 h-3" />
                                          </button>
                                          <button
                                            type="button"
                                            disabled={idx === overrideActions.length - 1}
                                            onClick={() => handleMoveSourceAction(source.id, idx, 'DOWN')}
                                            className="p-0.5 text-gray-400 hover:text-slate-800 disabled:opacity-20"
                                          >
                                            <MoveDown className="w-3 h-3" />
                                          </button>
                                        </div>
                                        <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-700 font-mono text-[10px] flex items-center justify-center font-bold">
                                          {idx + 1}
                                        </span>
                                        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${typeInfo.color}`}>
                                          <Icon className="w-3 h-3" />
                                          <span>{typeInfo.label}</span>
                                        </span>
                                        {action.selector && (
                                          <span className="font-mono text-[11px] dir-ltr text-slate-800 bg-gray-50 px-1.5 py-0.5 rounded border border-gray-100">
                                            {action.selector}
                                          </span>
                                        )}
                                        {action.value && (
                                          <span className="text-[11px] text-gray-500 font-mono">
                                            {action.value} {action.action_type === 'WAIT' ? 'ms' : ''}
                                          </span>
                                        )}
                                      </div>

                                      <div className="flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setActionModal({
                                              isOpen: true,
                                              sourceId: source.id,
                                              actionId: action.id,
                                              action_type: action.action_type,
                                              selector: action.selector || '',
                                              value: action.value || '',
                                              active: action.active
                                            })
                                          }
                                          className="p-1 text-gray-500 hover:text-slate-900 rounded"
                                        >
                                          <Edit2 className="w-3 h-3" />
                                        </button>
                                        {onDeletePageAction && (
                                          <button
                                            type="button"
                                            onClick={() => onDeletePageAction(action.id)}
                                            className="p-1 text-rose-500 hover:text-rose-700 rounded"
                                          >
                                            <Trash2 className="w-3 h-3" />
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <div className="space-y-1 text-xs text-gray-600">
                                <div className="text-[11px] text-gray-500">
                                  در حال حاضر از دستورات پیش‌فرض تعریف‌شده در بخش سایت‌ها استفاده می‌شود:
                                </div>
                                {siteDefaults.length === 0 ? (
                                  <div className="text-gray-400 italic text-[11px]">هیچ دستور پیش‌فرضی در سایت تعریف نشده است.</div>
                                ) : (
                                  <div className="space-y-1">
                                    {siteDefaults.map((action, idx) => {
                                      const typeInfo = getActionTypeLabel(action.action_type);
                                      const Icon = typeInfo.icon;
                                      return (
                                        <div key={action.id} className="flex items-center gap-2 p-1.5 rounded bg-white border border-gray-100 text-[11px]">
                                          <span className="w-4 h-4 rounded-full bg-slate-100 text-slate-700 font-mono text-[10px] flex items-center justify-center font-bold">
                                            {idx + 1}
                                          </span>
                                          <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${typeInfo.color}`}>
                                            <Icon className="w-2.5 h-2.5" />
                                            <span>{typeInfo.label}</span>
                                          </span>
                                          {action.selector && (
                                            <span className="font-mono text-[10px] dir-ltr text-slate-700">{action.selector}</span>
                                          )}
                                          {action.value && (
                                            <span className="text-gray-500 font-mono text-[10px]">
                                              {action.value} {action.action_type === 'WAIT' ? 'ms' : ''}
                                            </span>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                    {/* Product Selectors under this Source (Requirement #6) */}
                    <div className="p-4 bg-white">
                      <button
                        type="button"
                        onClick={() => setExpandedProducts((prev) => ({ ...prev, [source.id]: !isProductsOpen }))}
                        className="w-full flex items-center justify-between p-2.5 bg-gray-50 hover:bg-gray-100 rounded-md border border-gray-200 transition-colors text-right"
                      >
                        <div className="flex items-center gap-2">
                          <Code className="w-4 h-4 text-slate-800" />
                          <span className="text-xs font-bold text-gray-900">
                            محصولات این منبع و سلکتورهای استخراج قیمت و تاریخ
                          </span>
                          <span className="text-[11px] font-mono px-2 py-0.5 bg-slate-200 text-slate-800 rounded-full font-semibold">
                            {tableProducts.length} محصول
                          </span>
                        </div>

                        <div className="flex items-center gap-1 text-xs text-gray-500 font-medium">
                          <span>{isProductsOpen ? 'بستن محصولات' : 'مشاهده محصولات و XPathها'}</span>
                          {isProductsOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </div>
                      </button>

                      {/* Products List */}
                      {isProductsOpen && (
                        <div className="mt-3 space-y-3">
                          {tableProducts.length === 0 ? (
                            <div className="p-6 text-center text-xs text-gray-400 border border-dashed border-gray-200 rounded">
                              هیچ کالایی برای این جدول قیمت تعریف نشده است.
                            </div>
                          ) : (
                            tableProducts.map((product) => {
                              const key = `${source.id}_${product.id}`;
                              const inputVals = getSelectorInputValues(source.id, product.id);
                              const isSaving = savingSelectorKey === key;
                              const isSaved = savedSelectorKey === key;

                              return (
                                <div
                                  key={product.id}
                                  className="p-3.5 rounded-lg border border-gray-200 hover:border-gray-300 bg-white transition-all space-y-3"
                                >
                                  {/* Product Row Header */}
                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 pb-2">
                                    <div className="flex items-center gap-2">
                                      <span className="font-bold text-xs text-gray-900">{product.name}</span>
                                      <span className="text-[10px] font-mono bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                                        کد وردپرس: {product.post_id}
                                      </span>
                                      {product.attributes?.pa_size && (
                                        <span className="text-[10px] bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded">
                                          سایز: {product.attributes.pa_size}
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2 text-xs">
                                      {/* Last Extracted Price From THIS Source */}
                                      <div className="flex items-center gap-1.5 px-2.5 py-1 bg-emerald-50/70 border border-emerald-200/80 rounded-md">
                                        <span className="text-[11px] text-emerald-800 font-medium">آخرین قیمت استخراج‌شده این منبع:</span>
                                        {(() => {
                                          const sel = getSelectorForProduct(source.id, product.id);
                                          if (sel?.last_extracted_value) {
                                            return (
                                              <span className="inline-flex items-center gap-1">
                                                <strong className="font-bold text-emerald-900 font-mono text-xs">
                                                  {sel.last_extracted_value}
                                                </strong>
                                                <span className="text-[10px] text-emerald-700">تومان</span>
                                                {sel.last_status === 'VALID' && (
                                                  <span className="text-[10px] text-emerald-700 font-semibold bg-white px-1 py-0.5 rounded border border-emerald-300">
                                                    ✓ بروز و معتبر
                                                  </span>
                                                )}
                                                {sel.last_status === 'INVALID' && (
                                                  <span className="text-[10px] text-rose-700 font-semibold bg-rose-50 px-1 py-0.5 rounded border border-rose-200">
                                                    نامعتبر
                                                  </span>
                                                )}
                                                {sel.last_status === 'NOT_UPDATED' && (
                                                  <span className="text-[10px] text-amber-700 font-semibold bg-amber-50 px-1 py-0.5 rounded border border-amber-200">
                                                    قدیمی
                                                  </span>
                                                )}
                                                {sel.last_extracted_at && (
                                                  <span className="text-[10px] text-gray-400 mr-1" title={new Date(sel.last_extracted_at).toLocaleString('fa-IR')}>
                                                    ({new Date(sel.last_extracted_at).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })})
                                                  </span>
                                                )}
                                              </span>
                                            );
                                          }
                                          return (
                                            <span className="text-[11px] text-gray-500 italic bg-white px-1.5 py-0.5 rounded border border-gray-200">
                                              هنوز استخراج نشده
                                            </span>
                                          );
                                        })()}
                                      </div>

                                      {/* Overall Current Price in System */}
                                      <div className="flex items-center gap-1.5 px-2.5 py-1 bg-gray-50 border border-gray-200 rounded-md">
                                        <span className="text-[11px] text-gray-500 font-medium">قیمت نهایی جدول:</span>
                                        <strong className="text-slate-800 font-mono text-xs">
                                          {product.current_price > 0 ? `${product.current_price.toLocaleString('fa-IR')} تومان` : '—'}
                                        </strong>
                                      </div>
                                    </div>
                                  </div>

                                  {/* Product Selectors Inputs Grid */}
                                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                                    {/* Price XPath */}
                                    <div>
                                      <div className="flex items-center justify-between mb-1">
                                        <label className="font-semibold text-gray-700">
                                          XPath قیمت محصول <span className="text-rose-500">*</span>
                                        </label>
                                        <span className="text-[10px] text-gray-400">الزامی برای استخراج</span>
                                      </div>
                                      <div className="flex items-center gap-1">
                                        <input
                                          type="text"
                                          value={inputVals.price_xpath}
                                          onChange={(e) =>
                                            setEditingSelectors((prev) => ({
                                              ...prev,
                                              [key]: { ...inputVals, price_xpath: e.target.value }
                                            }))
                                          }
                                          placeholder="//table//tr[1]/td[2]"
                                          className="w-full px-2.5 py-1.5 font-mono text-xs dir-ltr text-right bg-gray-50 border border-gray-200 rounded focus:bg-white focus:border-slate-800 focus:outline-none"
                                        />
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            const { urlVal } = await ensureSourceSavedBeforeInspect(source);
                                            onOpenTester(
                                              source.id,
                                              urlVal,
                                              inputVals.price_xpath || undefined,
                                              'PRICE',
                                              (appliedXPath) => {
                                                setEditingSelectors((prev) => ({
                                                  ...prev,
                                                  [key]: { ...inputVals, price_xpath: appliedXPath }
                                                }));
                                              }
                                            );
                                          }}
                                          className="p-1.5 text-gray-600 hover:text-slate-900 border border-gray-200 rounded hover:bg-gray-100"
                                          title="تست استخراج قیمت"
                                        >
                                          <Play className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            const { urlVal } = await ensureSourceSavedBeforeInspect(source);
                                            onOpenPicker(
                                              urlVal,
                                              source.id,
                                              (pickedXPath) => {
                                                setEditingSelectors((prev) => ({
                                                  ...prev,
                                                  [key]: { ...inputVals, price_xpath: pickedXPath }
                                                }));
                                              },
                                              'PRODUCT_PRICE'
                                            );
                                          }}
                                          className="p-1.5 text-gray-600 hover:text-slate-900 border border-gray-200 rounded hover:bg-gray-100"
                                          title="انتخابگر قیمت با موس (Picker)"
                                        >
                                          <MousePointerClick className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    </div>

                                    {/* Date XPath */}
                                    <div>
                                      <div className="flex items-center justify-between mb-1">
                                        <label className="font-semibold text-gray-700">XPath تاریخ اختصاصی کالا</label>
                                        <span className="text-[10px] text-gray-400">
                                          اختیاری (در صورت خالی بودن، تاریخ کل جدول ملاک است)
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-1">
                                        <input
                                          type="text"
                                          value={inputVals.update_time_xpath}
                                          onChange={(e) =>
                                            setEditingSelectors((prev) => ({
                                              ...prev,
                                              [key]: { ...inputVals, update_time_xpath: e.target.value }
                                            }))
                                          }
                                          placeholder="ارث‌بری از تاریخ جدول"
                                          className="w-full px-2.5 py-1.5 font-mono text-xs dir-ltr text-right bg-gray-50 border border-gray-200 rounded focus:bg-white focus:border-slate-800 focus:outline-none placeholder:text-gray-400 placeholder:font-sans"
                                        />
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            const { urlVal } = await ensureSourceSavedBeforeInspect(source);
                                            onOpenTester(
                                              source.id,
                                              urlVal,
                                              inputVals.update_time_xpath || undefined,
                                              'DATE',
                                              (appliedXPath) => {
                                                setEditingSelectors((prev) => ({
                                                  ...prev,
                                                  [key]: { ...inputVals, update_time_xpath: appliedXPath }
                                                }));
                                              }
                                            );
                                          }}
                                          className="p-1.5 text-gray-600 hover:text-slate-900 border border-gray-200 rounded hover:bg-gray-100"
                                          title="تست تاریخ کالا"
                                        >
                                          <Play className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            const { urlVal } = await ensureSourceSavedBeforeInspect(source);
                                            onOpenPicker(
                                              urlVal,
                                              source.id,
                                              (pickedXPath) => {
                                                setEditingSelectors((prev) => ({
                                                  ...prev,
                                                  [key]: { ...inputVals, update_time_xpath: pickedXPath }
                                                }));
                                              },
                                              'PRODUCT_UPDATE'
                                            );
                                          }}
                                          className="p-1.5 text-gray-600 hover:text-slate-900 border border-gray-200 rounded hover:bg-gray-100"
                                          title="انتخابگر تاریخ کالا با موس (Picker)"
                                        >
                                          <MousePointerClick className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleSaveSelector(source.id, product.id)}
                                          disabled={isSaving}
                                          className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded transition-colors disabled:opacity-50 whitespace-nowrap flex items-center gap-1 shadow-xs"
                                        >
                                          {isSaved ? (
                                            <>
                                              <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                                              <span>ذخیره شد</span>
                                            </>
                                          ) : (
                                            <span>{isSaving ? '...' : 'ذخیره'}</span>
                                          )}
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
            </div>
          )}
        </div>
      )}

      {/* Add New Source Modal (Direct Site + URL) */}
      {isAddSourceModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                <Plus className="w-4 h-4 text-slate-800" />
                افزودن منبع قیمت جدید برای {table.name}
              </h3>
              <button
                type="button"
                onClick={() => setIsAddSourceModalOpen(false)}
                className="text-gray-400 hover:text-gray-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {addSourceError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded">
                {addSourceError}
              </div>
            )}

            <form onSubmit={handleAddSourceSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-gray-700 font-semibold mb-1">
                  انتخاب سایت رقیب <span className="text-rose-500">*</span>
                </label>
                <select
                  value={newSourceForm.site_id}
                  onChange={(e) => setNewSourceForm({ ...newSourceForm, site_id: parseInt(e.target.value, 10) })}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800"
                >
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.base_url}) - {s.scrape_method}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-gray-700 font-semibold mb-1">
                  آدرس مستقیم صفحه استخراج (URL) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="url"
                  required
                  value={newSourceForm.url}
                  onChange={(e) => setNewSourceForm({ ...newSourceForm, url: e.target.value })}
                  placeholder="https://example.com/rebar/zobahan"
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono text-[11px] dir-ltr text-right"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-gray-700 font-semibold">XPath تاریخ کل جدول</label>
                  <span className="text-gray-400 text-[10px]">اختیاری</span>
                </div>
                <input
                  type="text"
                  value={newSourceForm.update_time_xpath}
                  onChange={(e) => setNewSourceForm({ ...newSourceForm, update_time_xpath: e.target.value })}
                  placeholder="//div[@class='update-date']"
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono text-[11px] dir-ltr text-right"
                />
              </div>

              <div className="pt-2 border-t border-gray-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddSourceModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-gray-600 hover:text-gray-800"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingNewSource}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded transition-colors shadow-xs"
                >
                  {isSubmittingNewSource ? 'در حال ایجاد...' : 'افزودن منبع به جدول'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Advanced Settings Modal for TableSource (Overrides) */}
      {editingSourceSettings && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h3 className="text-sm font-bold text-gray-900">
                تنظیمات پیشرفته و Overrideهای منبع: {editingSourceSettings.site_name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingSourceSettings(null)}
                className="text-gray-400 hover:text-gray-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!onSaveTableSource) return;
                await onSaveTableSource({
                  id: editingSourceSettings.id,
                  recheck_enabled: editingSourceSettings.recheck_enabled,
                  active: editingSourceSettings.active,
                  max_attempts_override: editingSourceSettings.max_attempts_override,
                  retry_interval_override: editingSourceSettings.retry_interval_override,
                  timeout_override: editingSourceSettings.timeout_override,
                  price_guard_override: editingSourceSettings.price_guard_override
                });
                setEditingSourceSettings(null);
              }}
              className="space-y-4 text-xs"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-gray-700 font-semibold mb-1">تلاش مجدد اختصاصی</label>
                  <input
                    type="number"
                    value={editingSourceSettings.max_attempts_override ?? ''}
                    onChange={(e) =>
                      setEditingSourceSettings({
                        ...editingSourceSettings,
                        max_attempts_override: e.target.value ? parseInt(e.target.value, 10) : (null as any)
                      })
                    }
                    placeholder="پیش‌فرض جدول"
                    className="w-full px-3 py-1.5 bg-gray-50 border border-gray-200 rounded font-mono"
                  />
                </div>

                <div>
                  <label className="block text-gray-700 font-semibold mb-1">فاصله تکرار (دقیقه)</label>
                  <input
                    type="number"
                    value={editingSourceSettings.retry_interval_override ?? ''}
                    onChange={(e) =>
                      setEditingSourceSettings({
                        ...editingSourceSettings,
                        retry_interval_override: e.target.value ? parseInt(e.target.value, 10) : (null as any)
                      })
                    }
                    placeholder="پیش‌فرض جدول"
                    className="w-full px-3 py-1.5 bg-gray-50 border border-gray-200 rounded font-mono"
                  />
                </div>

                <div>
                  <label className="block text-gray-700 font-semibold mb-1">Timeout بارگذاری (ثانیه)</label>
                  <input
                    type="number"
                    value={editingSourceSettings.timeout_override ?? ''}
                    onChange={(e) =>
                      setEditingSourceSettings({
                        ...editingSourceSettings,
                        timeout_override: e.target.value ? parseInt(e.target.value, 10) : (null as any)
                      })
                    }
                    placeholder="پیش‌فرض سایت"
                    className="w-full px-3 py-1.5 bg-gray-50 border border-gray-200 rounded font-mono"
                  />
                </div>

                <div>
                  <label className="block text-gray-700 font-semibold mb-1">Price Guard اختصاصی (٪)</label>
                  <input
                    type="number"
                    value={editingSourceSettings.price_guard_override ?? ''}
                    onChange={(e) =>
                      setEditingSourceSettings({
                        ...editingSourceSettings,
                        price_guard_override: e.target.value ? parseFloat(e.target.value) : (null as any)
                      })
                    }
                    placeholder="پیش‌فرض جدول"
                    className="w-full px-3 py-1.5 bg-gray-50 border border-gray-200 rounded font-mono"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <input
                  type="checkbox"
                  id="source-active-override"
                  checked={editingSourceSettings.active}
                  onChange={(e) =>
                    setEditingSourceSettings({ ...editingSourceSettings, active: e.target.checked })
                  }
                  className="rounded border-gray-300 text-slate-800"
                />
                <label htmlFor="source-active-override" className="text-gray-700 font-medium">
                  منبع فعال باشد
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setEditingSourceSettings(null)}
                  className="px-4 py-2 text-xs font-semibold text-gray-600 hover:text-gray-800"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded transition-colors"
                >
                  ذخیره تنظیمات
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit TableSource Override Action Modal */}
      {actionModal.isOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-sm font-bold text-gray-900 border-b border-gray-100 pb-3">
              {actionModal.actionId ? 'ویرایش دستور اختصاصی منبع' : 'افزودن دستور اختصاصی قبل از استخراج منبع'}
            </h3>

            <form onSubmit={handleSaveSourceAction} className="space-y-4 text-xs">
              <div>
                <label className="block text-gray-700 font-semibold mb-1">
                  نوع دستور (Action Type) <span className="text-rose-500">*</span>
                </label>
                <select
                  value={actionModal.action_type}
                  onChange={(e) =>
                    setActionModal((prev) => ({ ...prev, action_type: e.target.value as PageActionType }))
                  }
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800"
                >
                  <option value="WAIT">توقف زمانی (WAIT) - برحسب میلی‌ثانیه</option>
                  <option value="CLICK">کلیک روی عنصر (CLICK)</option>
                  <option value="SCROLL">اسکرول صفحه (SCROLL)</option>
                  <option value="SCROLL_TO">اسکرول به عنصر خاص (SCROLL_TO)</option>
                  <option value="WAIT_FOR_ELEMENT">انتظار برای ظاهر شدن عنصر (WAIT_FOR_ELEMENT)</option>
                </select>
              </div>

              {(actionModal.action_type === 'CLICK' ||
                actionModal.action_type === 'WAIT_FOR_ELEMENT' ||
                actionModal.action_type === 'SCROLL_TO') && (
                <div>
                  <label className="block text-gray-700 font-semibold mb-1">
                    سلکتور عنصر (XPath یا CSS Selector) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={actionModal.selector}
                    onChange={(e) => setActionModal((prev) => ({ ...prev, selector: e.target.value }))}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono text-[11px] dir-ltr text-right"
                    placeholder="//button[@id='show-prices'] یا #show-prices"
                  />
                </div>
              )}

              <div>
                <label className="block text-gray-700 font-semibold mb-1">
                  {actionModal.action_type === 'WAIT'
                    ? 'مدت زمان انتظار (میلی‌ثانیه)'
                    : actionModal.action_type === 'WAIT_FOR_ELEMENT'
                    ? 'حداکثر زمان انتظار (میلی‌ثانیه - اختیاری)'
                    : actionModal.action_type === 'SCROLL'
                    ? 'مقدار اسکرول (پیکسل یا ۵۰۰)'
                    : 'مقدار کمکی (اختیاری)'}
                </label>
                <input
                  type="text"
                  value={actionModal.value}
                  onChange={(e) => setActionModal((prev) => ({ ...prev, value: e.target.value }))}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono text-[11px] dir-ltr text-right"
                  placeholder={actionModal.action_type === 'WAIT' ? '1500' : ''}
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="source-action-active"
                  checked={actionModal.active}
                  onChange={(e) => setActionModal((prev) => ({ ...prev, active: e.target.checked }))}
                  className="rounded border-gray-300 text-slate-800"
                />
                <label htmlFor="source-action-active" className="text-gray-700 font-medium">
                  این دستور در فرآیند استخراج فعال باشد
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setActionModal((prev) => ({ ...prev, isOpen: false }))}
                  className="px-4 py-2 text-xs font-semibold text-gray-600 hover:text-gray-800"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingAction}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded transition-colors"
                >
                  {isSubmittingAction ? 'در حال ذخیره...' : 'ذخیره دستور'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Delete Entire PriceTable Confirmation Modal */}
      {isDeleteTableModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl border border-gray-200 w-full max-w-md p-6 animate-in fade-in zoom-in-95 duration-150 space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="p-2.5 bg-rose-50 rounded-full">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-gray-900">تأیید حذف جدول قیمت</h3>
                <p className="text-xs text-gray-500 mt-0.5">عملیات حذف جدول و منابع وابسته</p>
              </div>
            </div>

            <div className="p-3 bg-gray-50 rounded-lg border border-gray-200 text-xs text-gray-700 space-y-1">
              <p>
                آیا از حذف کامل جدول قیمت <strong>«{table.name}»</strong> اطمینان دارید؟
              </p>
              <p className="text-[11px] text-rose-700 font-medium pt-1">
                ⚠️ هشدار: با حذف این جدول، تمامی منابع استخراج، سلکتورهای محصولات و تاریخچه نسخه‌ها حذف خواهند شد!
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                disabled={isDeletingTable}
                onClick={() => setIsDeleteTableModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-100 rounded-md transition-colors"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={isDeletingTable}
                onClick={async () => {
                  if (!onDeleteTable) return;
                  setIsDeletingTable(true);
                  try {
                    await onDeleteTable(table.id);
                    setIsDeleteTableModalOpen(false);
                    onBack();
                  } finally {
                    setIsDeletingTable(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-md transition-colors shadow-xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isDeletingTable ? 'در حال حذف...' : 'حذف قطعی جدول'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Source Confirmation Modal */}
      {deletingSource && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl border border-gray-200 w-full max-w-md p-6 animate-in fade-in zoom-in-95 duration-150 space-y-4">
            <div className="flex items-center gap-3 text-rose-600">
              <div className="p-2.5 bg-rose-50 rounded-full">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-gray-900">تأیید حذف منبع قیمت</h3>
                <p className="text-xs text-gray-500 mt-0.5">عملیات حذف وابسته (Cascade Delete)</p>
              </div>
            </div>

            <div className="p-3 bg-gray-50 rounded-lg border border-gray-200 text-xs text-gray-700 space-y-1">
              <p>
                آیا از حذف منبع مربوط به سایت <strong>«{deletingSource.site_name || `سایت شماره ${deletingSource.site_id}`}»</strong> اطمینان دارید؟
              </p>
              <p className="text-[11px] text-rose-700 font-medium pt-1">
                ⚠️ با حذف این منبع، تمام سلکتورهای استخراج و دستورات اختصاصی متصل به آن حذف خواهند شد.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                disabled={isDeletingSource}
                onClick={() => setDeletingSource(null)}
                className="px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-100 rounded-md transition-colors"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={isDeletingSource}
                onClick={async () => {
                  if (!onDeleteTableSource || !deletingSource) return;
                  setIsDeletingSource(true);
                  try {
                    await onDeleteTableSource(deletingSource.id);
                    setDeletingSource(null);
                  } finally {
                    setIsDeletingSource(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-md transition-colors shadow-xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isDeletingSource ? 'در حال حذف...' : 'حذف قطعی منبع'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Revert Actions to Site Defaults Modal */}
      {revertingSourceId && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl border border-gray-200 w-full max-w-md p-6 animate-in fade-in zoom-in-95 duration-150 space-y-4">
            <div className="flex items-center gap-3 text-amber-600">
              <div className="p-2.5 bg-amber-50 rounded-full">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-gray-900">بازنشانی دستورات به پیش‌فرض سایت</h3>
                <p className="text-xs text-gray-500 mt-0.5">حذف دستورات سفارشی منبع</p>
              </div>
            </div>

            <div className="p-3 bg-gray-50 rounded-lg border border-gray-200 text-xs text-gray-700">
              <p>
                آیا می‌خواهید دستورات اختصاصی این منبع حذف شوند و فرایند استخراج از دستورات پیش‌فرض سایت استفاده کند؟
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                disabled={isRevertingSource}
                onClick={() => setRevertingSourceId(null)}
                className="px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-100 rounded-md transition-colors"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={isRevertingSource}
                onClick={async () => {
                  if (!revertingSourceId) return;
                  setIsRevertingSource(true);
                  try {
                    if (onClearTableSourceActions) {
                      await onClearTableSourceActions(revertingSourceId);
                    } else if (onDeletePageAction) {
                      const overrides = getSourceOverrideActions(revertingSourceId);
                      for (const act of overrides) {
                        await onDeletePageAction(act.id);
                      }
                    }
                    setRevertingSourceId(null);
                  } finally {
                    setIsRevertingSource(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 rounded-md transition-colors shadow-xs"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isRevertingSource ? 'در حال بازنشانی...' : 'تأیید بازنشانی'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal for Managing Manual Products (ACF get_field('products')) */}
      {isManualModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl border border-gray-200 w-full max-w-2xl max-h-[90vh] flex flex-col animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="p-5 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                  <Table className="w-4 h-4 text-purple-700" />
                  <span>انتخاب دستی محصولات برای جدول «{table.name}»</span>
                </h3>
                <p className="text-xs text-gray-500 mt-1">
                  مطابق فیلد ارتباطی ACF (<code className="font-mono text-purple-700">products</code>)؛ در صورت انتخاب، جدول منحصراً این کالاها را پایش می‌کند.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsManualModalOpen(false)}
                className="text-gray-400 hover:text-gray-700 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Search & Selection Summary */}
            <div className="p-4 bg-gray-50/70 border-b border-gray-100 space-y-3">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    value={manualProductSearch}
                    onChange={(e) => setManualProductSearch(e.target.value)}
                    placeholder="جستجو بر اساس نام کالا، شناسه وردپرس یا کارخانه..."
                    className="w-full pl-3 pr-8 py-2 text-xs bg-white border border-gray-200 rounded-md focus:outline-none focus:border-slate-800"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const filtered = products.filter((p) => {
                      if (!manualProductSearch.trim()) return true;
                      const q = manualProductSearch.toLowerCase();
                      return (
                        p.name.toLowerCase().includes(q) ||
                        String(p.post_id).includes(q) ||
                        (p.factory_name && p.factory_name.toLowerCase().includes(q))
                      );
                    });
                    const filteredIds = filtered.map((p) => p.post_id || p.id);
                    const allSelected = filteredIds.every((id) => manualProductIdsDraft.includes(id));
                    if (allSelected) {
                      setManualProductIdsDraft((prev) => prev.filter((id) => !filteredIds.includes(id)));
                    } else {
                      const next = new Set([...manualProductIdsDraft, ...filteredIds]);
                      setManualProductIdsDraft(Array.from(next));
                    }
                  }}
                  className="px-3 py-2 text-xs font-semibold bg-white border border-gray-200 hover:bg-gray-100 text-gray-700 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  انتخاب همگی نتایج
                </button>
              </div>

              <div className="flex items-center justify-between text-xs text-gray-600">
                <span>
                  تعداد انتخاب‌شده: <strong className="text-purple-700 font-mono font-bold">{manualProductIdsDraft.length}</strong> کالا
                </span>
                {manualProductIdsDraft.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setManualProductIdsDraft([])}
                    className="text-rose-600 hover:underline text-[11px]"
                  >
                    پاکسازی همه انتخاب‌ها
                  </button>
                )}
              </div>
            </div>

            {/* Products List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-1.5 divide-y divide-gray-50">
              {products
                .filter((p) => {
                  if (!manualProductSearch.trim()) return true;
                  const q = manualProductSearch.toLowerCase();
                  return (
                    p.name.toLowerCase().includes(q) ||
                    String(p.post_id).includes(q) ||
                    (p.factory_name && p.factory_name.toLowerCase().includes(q)) ||
                    (p.category_name && p.category_name.toLowerCase().includes(q))
                  );
                })
                .map((p) => {
                  const pId = p.post_id || p.id;
                  const isChecked = manualProductIdsDraft.includes(pId);
                  return (
                    <div
                      key={p.id}
                      onClick={() => {
                        if (isChecked) {
                          setManualProductIdsDraft((prev) => prev.filter((id) => id !== pId));
                        } else {
                          setManualProductIdsDraft((prev) => [...prev, pId]);
                        }
                      }}
                      className={`flex items-center justify-between p-2.5 rounded-lg border transition-colors cursor-pointer text-xs ${
                        isChecked
                          ? 'bg-purple-50/70 border-purple-200 text-purple-950'
                          : 'bg-white hover:bg-gray-50 border-gray-200 text-gray-800'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className="text-purple-700">
                          {isChecked ? (
                            <CheckSquare className="w-4 h-4 text-purple-700" />
                          ) : (
                            <Square className="w-4 h-4 text-gray-300" />
                          )}
                        </div>
                        <div>
                          <div className="font-bold flex items-center gap-2">
                            <span>{p.name}</span>
                            <span className="font-mono text-[10px] text-gray-400">#{p.post_id}</span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-gray-500 mt-0.5">
                            {p.factory_name && <span>کارخانه: {p.factory_name}</span>}
                            {p.category_name && <span>دسته: {p.category_name}</span>}
                          </div>
                        </div>
                      </div>

                      <div className="text-left font-mono">
                        <span className="font-bold text-slate-900">
                          {p.current_price > 0 ? p.current_price.toLocaleString('fa-IR') : 'تماس بگیرید'}
                        </span>
                        {p.current_price > 0 && <span className="text-[10px] text-gray-400 mr-1">تومان</span>}
                      </div>
                    </div>
                  );
                })}
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-gray-100 flex items-center justify-between gap-3 bg-gray-50/50">
              <button
                type="button"
                onClick={() => setIsManualModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-gray-600 hover:text-gray-800"
              >
                انصراف
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isSavingManualProducts}
                  onClick={async () => {
                    setIsSavingManualProducts(true);
                    try {
                      const newAssignmentMode = manualProductIdsDraft.length > 0 ? 'MANUAL' : 'TAXONOMY';
                      setTableSettings((prev) => ({
                        ...prev,
                        assignment_mode: newAssignmentMode,
                        manual_product_ids: manualProductIdsDraft
                      }));
                      if (onSaveTable) {
                        await onSaveTable({
                          id: table.id,
                          assignment_mode: newAssignmentMode,
                          manual_product_ids: manualProductIdsDraft
                        });
                      }
                      setIsManualModalOpen(false);
                    } finally {
                      setIsSavingManualProducts(false);
                    }
                  }}
                  className="px-4 py-2 text-xs font-semibold text-white bg-purple-700 hover:bg-purple-800 disabled:opacity-50 rounded-md transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  {isSavingManualProducts ? (
                    <span>در حال ذخیره...</span>
                  ) : (
                    <span>ذخیره چینش دستی ({manualProductIdsDraft.length} کالا)</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
