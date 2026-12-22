import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Header } from './components/Header';
import { DashboardView } from './components/DashboardView';
import { ProductsView } from './components/ProductsView';
import { CategoriesView } from './components/CategoriesView';
import { FactoriesView } from './components/FactoriesView';
import { PriceTablesView } from './components/PriceTablesView';
import { PriceTableDetailView } from './components/PriceTableDetailView';
import { SitesView } from './components/SitesView';
import { RunsView } from './components/RunsView';
import { ErrorsView } from './components/ErrorsView';
import { LogsView } from './components/LogsView';
import { SettingsView } from './components/SettingsView';
import { HistoryView } from './components/HistoryView';
import { ExcelImportModal } from './components/ExcelImportModal';
import { XPathPickerModal } from './components/XPathPickerModal';
import { XPathTesterModal } from './components/XPathTesterModal';
import { LoginScreen } from './components/LoginScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useEscapeKey } from './hooks/useEscapeKey';
import {
  DashboardData,
  Product,
  Category,
  Factory,
  PriceTable,
  Site,
  SourcePage,
  TableSource,
  ProductSelector,
  PageAction,
  ExecutionRun,
  SystemError,
  SystemLog,
  ConfigHistoryItem,
  ImportHistoryItem,
  PriceChange,
  TableRevision,
  TableRevisionItem,
  GlobalSettings
} from './types';

const PATH_TO_TAB: Record<string, string> = {
  '/': 'dashboard',
  '/products': 'products',
  '/categories': 'categories',
  '/factories': 'factories',
  '/price-tables': 'price_tables',
  '/sites': 'sites',
  '/runs': 'runs',
  '/errors': 'errors',
  '/logs': 'logs',
  '/settings': 'settings',
  '/history': 'history'
};

const TAB_TO_PATH: Record<string, string> = {
  dashboard: '/',
  products: '/products',
  categories: '/categories',
  factories: '/factories',
  price_tables: '/price-tables',
  sites: '/sites',
  runs: '/runs',
  errors: '/errors',
  logs: '/logs',
  settings: '/settings',
  history: '/history'
};

function getTabFromPath(pathname: string): string {
  if (PATH_TO_TAB[pathname]) return PATH_TO_TAB[pathname];
  for (const [route, tab] of Object.entries(PATH_TO_TAB)) {
    if (route !== '/' && pathname.startsWith(route)) {
      return tab;
    }
  }
  return 'dashboard';
}

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<string>(() => getTabFromPath(location.pathname));

  // Sync activeTab when URL pathname changes
  useEffect(() => {
    const tabFromUrl = getTabFromPath(location.pathname);
    if (tabFromUrl !== activeTab) {
      setActiveTab(tabFromUrl);
    }
  }, [location.pathname]);

  const handleTabChange = useCallback((tab: string) => {
    setActiveTab(tab);
    const targetPath = TAB_TO_PATH[tab] || '/';
    if (location.pathname !== targetPath) {
      navigate(targetPath);
    }
  }, [location.pathname, navigate]);

  const [selectedTable, setSelectedTable] = useState<PriceTable | null>(null);
  const selectedTableRef = useRef<PriceTable | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Core Data State
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [factories, setFactories] = useState<Factory[]>([]);
  const [priceTables, setPriceTables] = useState<PriceTable[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [sourcePages, setSourcePages] = useState<SourcePage[]>([]);
  const [tableSources, setTableSources] = useState<TableSource[]>([]);
  const [selectors, setSelectors] = useState<ProductSelector[]>([]);
  const [pageActions, setPageActions] = useState<PageAction[]>([]);
  const [runs, setRuns] = useState<ExecutionRun[]>([]);
  const [errors, setErrors] = useState<SystemError[]>([]);
  const [logs, setLogs] = useState<SystemLog[]>([]);
  const [configHistory, setConfigHistory] = useState<ConfigHistoryItem[]>([]);
  const [importHistory, setImportHistory] = useState<ImportHistoryItem[]>([]);
  const [priceChanges, setPriceChanges] = useState<PriceChange[]>([]);
  const [tableRevisions, setTableRevisions] = useState<TableRevision[]>([]);
  const [tableRevisionItems, setTableRevisionItems] = useState<TableRevisionItem[]>([]);
  const [settings, setSettings] = useState<GlobalSettings | null>(null);

  // Authentication State
  const [authToken, setAuthToken] = useState<string | null>(() => localStorage.getItem('crawler_auth_token'));
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isCheckingAuth, setIsCheckingAuth] = useState<boolean>(true);

  // Global Modals State
  const [importModal, setImportModal] = useState<{ isOpen: boolean; entityType: string; title: string } | null>(null);
  const [pickerModal, setPickerModal] = useState<{
    isOpen: boolean;
    url: string;
    sourceId?: number;
    target?: 'TABLE_UPDATE' | 'PRODUCT_UPDATE' | 'PRODUCT_PRICE';
    onSelect?: (xpath: string) => void;
  } | null>(null);
  const [testerModal, setTesterModal] = useState<{
    isOpen: boolean;
    url: string;
    xpath?: string;
    sourceId?: number;
    type?: 'PRICE' | 'DATE';
    onApply?: (xpath: string) => void;
  } | null>(null);

  // Close global modals on Escape key
  useEscapeKey(() => {
    if (testerModal) setTesterModal(null);
    else if (pickerModal) setPickerModal(null);
    else if (importModal) setImportModal(null);
  }, Boolean(testerModal || pickerModal || importModal));

  // Toast Notification
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  // Safe API Fetch Helpers
  const getAuthHeaders = useCallback((): Record<string, string> => {
    const token = authToken || localStorage.getItem('crawler_auth_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, [authToken]);

  const safeJson = async (res: Response) => {
    try {
      const text = await res.text();
      return text ? JSON.parse(text) : {};
    } catch {
      return { error: `پاسخ نامعتبر از سرور (کد ${res.status})` };
    }
  };

  const fetchJson = async <T,>(url: string, fallback: T): Promise<T> => {
    try {
      const res = await fetch(url, { headers: getAuthHeaders() });
      if (!res.ok) {
        if (res.status === 401) {
          setIsAuthenticated(false);
        }
        console.warn(`[API] Endpoint ${url} returned ${res.status}`);
        return fallback;
      }
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        console.warn(`[API] Endpoint ${url} returned non-JSON response`);
        return fallback;
      }
      return await res.json();
    } catch (err) {
      console.warn(`[API] Fetch failed for ${url}:`, err);
      return fallback;
    }
  };

  // Fetch All Application Data
  const loadAllData = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const [
        dashRes,
        prodRes,
        catRes,
        facRes,
        tblRes,
        siteRes,
        spRes,
        tsRes,
        selRes,
        actRes,
        runRes,
        errRes,
        logRes,
        confHistRes,
        impHistRes,
        changesRes,
        revRes,
        settRes
      ] = await Promise.all([
        fetchJson<DashboardData | null>('/api/dashboard', null),
        fetchJson<Product[]>('/api/products', []),
        fetchJson<Category[]>('/api/categories', []),
        fetchJson<Factory[]>('/api/factories', []),
        fetchJson<PriceTable[]>('/api/price-tables', []),
        fetchJson<Site[]>('/api/sites', []),
        fetchJson<SourcePage[]>('/api/source-pages', []),
        fetchJson<TableSource[]>('/api/table-sources', []),
        fetchJson<ProductSelector[]>('/api/selectors', []),
        fetchJson<PageAction[]>('/api/page-actions', []),
        fetchJson<ExecutionRun[]>('/api/runs', []),
        fetchJson<SystemError[]>('/api/errors', []),
        fetchJson<SystemLog[]>('/api/logs', []),
        fetchJson<ConfigHistoryItem[]>('/api/history/config', []),
        fetchJson<ImportHistoryItem[]>('/api/history/import', []),
        fetchJson<PriceChange[]>('/api/price-changes', []),
        fetchJson<TableRevision[]>('/api/table-revisions', []),
        fetchJson<GlobalSettings | null>('/api/settings', null)
      ]);

      if (dashRes) setDashboardData(dashRes);
      if (Array.isArray(prodRes)) setProducts(prodRes);
      if (Array.isArray(catRes)) setCategories(catRes);
      if (Array.isArray(facRes)) setFactories(facRes);
      if (Array.isArray(tblRes)) setPriceTables(tblRes);
      if (Array.isArray(siteRes)) setSites(siteRes);
      if (Array.isArray(spRes)) setSourcePages(spRes);
      if (Array.isArray(tsRes)) setTableSources(tsRes);
      if (Array.isArray(selRes)) setSelectors(selRes);
      if (Array.isArray(actRes)) setPageActions(actRes);
      if (Array.isArray(runRes)) setRuns(runRes);
      if (Array.isArray(errRes)) setErrors(errRes);
      if (Array.isArray(logRes)) setLogs(logRes);
      if (Array.isArray(confHistRes)) setConfigHistory(confHistRes);
      if (Array.isArray(impHistRes)) setImportHistory(impHistRes);
      if (Array.isArray(changesRes)) setPriceChanges(changesRes);
      if (Array.isArray(revRes)) setTableRevisions(revRes);
      if (settRes) setSettings(settRes);

      // Keep selectedTable in sync only if currently open
      if (selectedTableRef.current && Array.isArray(tblRes)) {
        const refreshedTbl = tblRes.find((t: PriceTable) => t.id === selectedTableRef.current?.id);
        if (refreshedTbl && selectedTableRef.current) {
          setSelectedTable(refreshedTbl);
          selectedTableRef.current = refreshedTbl;
        }
      }
    } catch (err: any) {
      console.error('Error loading data:', err);
      showToast('خطا در برقراری ارتباط با سرور', 'error');
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  // Check auth session validity on startup
  useEffect(() => {
    const checkAuth = async () => {
      const token = localStorage.getItem('crawler_auth_token');
      if (!token) {
        setIsAuthenticated(false);
        setIsCheckingAuth(false);
        return;
      }

      try {
        const res = await fetch('/api/auth/verify', {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          setAuthToken(token);
          setIsAuthenticated(true);
        } else {
          localStorage.removeItem('crawler_auth_token');
          setAuthToken(null);
          setIsAuthenticated(false);
        }
      } catch {
        setIsAuthenticated(false);
      } finally {
        setIsCheckingAuth(false);
      }
    };

    checkAuth();
  }, []);

  // Poll only when authenticated
  useEffect(() => {
    if (!isAuthenticated) return;
    loadAllData();
    // Auto polling every 20s
    const timer = setInterval(() => {
      loadAllData();
    }, 20000);
    return () => clearInterval(timer);
  }, [isAuthenticated, loadAllData]);

  const handleLoginSuccess = (token: string) => {
    localStorage.setItem('crawler_auth_token', token);
    setAuthToken(token);
    setIsAuthenticated(true);
    showToast('ورود با موفقیت انجام شد');
  };

  const handleLogout = async () => {
    try {
      const token = authToken || localStorage.getItem('crawler_auth_token');
      if (token) {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          }
        });
      }
    } catch {}
    localStorage.removeItem('crawler_auth_token');
    setAuthToken(null);
    setIsAuthenticated(false);
    showToast('با موفقیت از سیستم خارج شدید.', 'info');
  };

  // Action Handlers
  const handleRunTable = async (
    tableId: number,
    options?: { forceDate?: boolean; bypassPriceGuard?: boolean }
  ) => {
    const isForced = Boolean(options?.forceDate || options?.bypassPriceGuard);
    try {
      showToast(
        isForced
          ? 'در حال دریافت و اعمال بدون شرط قیمت‌های جدول روی سایت مقصد...'
          : 'اجرای جدول قیمت آغاز شد...',
        'info'
      );
      const res = await fetch(`/api/price-tables/${tableId}/run`, {
        method: 'POST',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          forceDate: Boolean(options?.forceDate),
          bypassPriceGuard: Boolean(options?.bypassPriceGuard)
        })
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'خطا در اجرای جدول');
      const toastType =
        data.wordpress_status === 'FAILED' ? 'error' : 'success';
      showToast(data.message || 'اجرای جدول با موفقیت به پایان رسید', toastType);
      loadAllData();
      return data;
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleRunSource = async (
    sourceId: number,
    forceDate: boolean = false,
    bypassPriceGuard?: boolean
  ) => {
    const effectiveBypass = bypassPriceGuard !== undefined ? bypassPriceGuard : forceDate;
    try {
      showToast(
        forceDate
          ? 'در حال دریافت و اعمال بدون شرط قیمت‌های این منبع روی سایت مقصد...'
          : 'در حال اجرای تست استخراج این منبع...',
        'info'
      );
      const res = await fetch(`/api/table-sources/${sourceId}/run`, {
        method: 'POST',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ forceDate, bypassPriceGuard: effectiveBypass })
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'خطا در برقراری ارتباط با سرور');

      if (!forceDate && (data.source_status === 'NOT_UPDATED' || (!data.fresh && data.source_status !== 'FAILED'))) {
        showToast(
          `صفحه بررسی شد اما تاریخ بروزرسانی منبع امروز نیست (${data.last_update_text || 'تاریخ قدیمی'})`,
          'info'
        );
      } else if (!data.success || data.source_status === 'FAILED') {
        const errMsg = data.last_error || data.error || 'المان‌های قیمت یا تاریخ استخراج نشدند';
        showToast(`خطا در استخراج منبع: ${errMsg}`, 'error');
      } else if (data.wordpress_status === 'FAILED') {
        showToast(data.message || 'قیمت‌ها استخراج شدند اما ارسال به سایت مقصد ناموفق بود', 'error');
      } else {
        showToast(data.message || 'استخراج منبع با موفقیت انجام شد', 'success');
      }
      loadAllData();
      return data;
    } catch (err: any) {
      showToast(err.message, 'error');
      throw err;
    }
  };

  const handleSaveProduct = async (prod: Partial<Product>) => {
    try {
      const method = prod.id ? 'PUT' : 'POST';
      const url = prod.id ? `/api/products/${prod.id}` : '/api/products';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(prod)
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'خطا در ذخیره محصول');
      showToast(prod.id ? 'محصول بروزرسانی شد' : 'محصول با موفقیت اضافه شد');
      loadAllData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleSaveFactory = async (fac: Partial<Factory>) => {
    try {
      const method = fac.id ? 'PUT' : 'POST';
      const url = fac.id ? `/api/factories/${fac.id}` : '/api/factories';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fac)
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'خطا در ثبت کارخانه');
      showToast(fac.id ? 'کارخانه بروزرسانی شد' : 'کارخانه جدید با موفقیت ثبت شد');
      loadAllData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleSaveCategory = async (cat: Partial<Category>) => {
    try {
      const method = cat.id ? 'PUT' : 'POST';
      const url = cat.id ? `/api/categories/${cat.id}` : '/api/categories';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cat)
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'خطا در ثبت دسته‌بندی');
      showToast(cat.id ? 'دسته‌بندی بروزرسانی شد' : 'دسته‌بندی جدید با موفقیت ثبت شد');
      loadAllData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleSyncProducts = async () => {
    try {
      showToast('در حال همگام‌سازی و اتصال محصولات با سایت مقصد...', 'info');
      const res = await fetch('/api/sync/products', {
        method: 'POST',
        headers: getAuthHeaders()
      });
      const data = await safeJson(res);
      if (!res.ok || !data.success) throw new Error(data.message || data.error || 'خطا در همگام‌سازی محصولات');
      showToast(data.message || 'همگام‌سازی محصولات با سایت مقصد با موفقیت انجام شد', 'success');
      loadAllData();
      return data;
    } catch (err: any) {
      showToast(err.message, 'error');
      throw err;
    }
  };

  const handlePullFromDestination = async () => {
    try {
      showToast('در حال استخراج و دریافت تمامی محصولات و کارخانه‌ها از سایت مقصد...', 'info');
      const res = await fetch('/api/sync/pull-from-destination', {
        method: 'POST',
        headers: getAuthHeaders()
      });
      const data = await safeJson(res);
      if (!res.ok || !data.success) {
        throw new Error(data.message || data.error || 'خطا در دریافت اطلاعات از سایت مقصد');
      }
      showToast(data.message || 'اطلاعات با موفقیت از وردپرس دریافت شد و محصولات جدید به صورت غیرفعال ذخیره شدند.', 'success');
      await loadAllData();
      return data;
    } catch (err: any) {
      showToast(err.message, 'error');
      throw err;
    }
  };

  const handleBatchProductStatus = async (ids: number[], active: boolean) => {
    try {
      const res = await fetch('/api/products/batch-status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders()
        },
        body: JSON.stringify({ ids, active })
      });
      const data = await safeJson(res);
      if (!res.ok || !data.success) {
        throw new Error(data.message || data.error || 'خطا در تغییر وضعیت دسته‌ای محصولات');
      }
      showToast(data.message || `وضعیت محصولات با موفقیت ${active ? 'فعال' : 'غیرفعال'} شد.`, 'success');
      await loadAllData();
      return data;
    } catch (err: any) {
      showToast(err.message, 'error');
      throw err;
    }
  };

  const handleBatchProductDelete = async (ids: number[]) => {
    try {
      const res = await fetch('/api/products/batch-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ ids })
      });
      const data = await safeJson(res);
      if (!res.ok || !data.success) throw new Error(data.message || data.error || 'خطا در حذف دسته‌ای محصولات');
      showToast(data.message || `${ids.length} محصول با موفقیت حذف شدند.`);
      await loadAllData();
      return data;
    } catch (err: any) {
      showToast(err.message, 'error');
      throw err;
    }
  };

  const handleBatchPriceTableStatus = async (ids: number[], active: boolean) => {
    try {
      const res = await fetch('/api/price-tables/batch-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ ids, active })
      });
      const data = await safeJson(res);
      if (!res.ok || !data.success) throw new Error(data.message || data.error || 'خطا در تغییر وضعیت دسته‌ای جداول');
      showToast(data.message || `وضعیت جداول با موفقیت ${active ? 'فعال' : 'غیرفعال'} شد.`);
      await loadAllData();
      return data;
    } catch (err: any) {
      showToast(err.message, 'error');
      throw err;
    }
  };

  const handleBatchPriceTableDelete = async (ids: number[]) => {
    try {
      const res = await fetch('/api/price-tables/batch-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ ids })
      });
      const data = await safeJson(res);
      if (!res.ok || !data.success) throw new Error(data.message || data.error || 'خطا در حذف دسته‌ای جداول');
      showToast(data.message || `${ids.length} جدول قیمت با موفقیت حذف شدند.`);
      if (selectedTable && ids.includes(selectedTable.id)) {
        selectedTableRef.current = null;
        setSelectedTable(null);
      }
      await loadAllData();
      return data;
    } catch (err: any) {
      showToast(err.message, 'error');
      throw err;
    }
  };

  const handleBatchPriceTableRun = async (ids: number[]) => {
    try {
      showToast('اجرای گروهی جداول قیمت آغاز شد...', 'info');
      const res = await fetch('/api/price-tables/batch-run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ ids })
      });
      const data = await safeJson(res);
      if (!res.ok || !data.success) throw new Error(data.message || data.error || 'خطا در اجرای گروهی جداول');
      showToast(data.message || 'اجرای گروهی با موفقیت به اتمام رسید.');
      await loadAllData();
      return data;
    } catch (err: any) {
      showToast(err.message, 'error');
      throw err;
    }
  };

  const handleBatchCategoryStatus = async (ids: number[], active: boolean) => {
    try {
      const res = await fetch('/api/categories/batch-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ ids, active })
      });
      const data = await safeJson(res);
      if (!res.ok || !data.success) throw new Error(data.message || data.error || 'خطا در تغییر وضعیت دسته‌ای دسته‌ها');
      showToast(data.message || `وضعیت دسته‌ها با موفقیت ${active ? 'فعال' : 'غیرفعال'} شد.`);
      await loadAllData();
      return data;
    } catch (err: any) {
      showToast(err.message, 'error');
      throw err;
    }
  };

  const handleBatchCategoryDelete = async (ids: number[]) => {
    try {
      const res = await fetch('/api/categories/batch-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ ids })
      });
      const data = await safeJson(res);
      if (!res.ok || !data.success) throw new Error(data.message || data.error || 'خطا در حذف دسته‌ای دسته‌بندی‌ها');
      showToast(data.message || `${ids.length} دسته‌بندی با موفقیت حذف شدند.`);
      await loadAllData();
      return data;
    } catch (err: any) {
      showToast(err.message, 'error');
      throw err;
    }
  };

  const handleBatchFactoryStatus = async (ids: number[], active: boolean) => {
    try {
      const res = await fetch('/api/factories/batch-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ ids, active })
      });
      const data = await safeJson(res);
      if (!res.ok || !data.success) throw new Error(data.message || data.error || 'خطا در تغییر وضعیت دسته‌ای کارخانجات');
      showToast(data.message || `وضعیت کارخانجات با موفقیت ${active ? 'فعال' : 'غیرفعال'} شد.`);
      await loadAllData();
      return data;
    } catch (err: any) {
      showToast(err.message, 'error');
      throw err;
    }
  };

  const handleBatchFactoryDelete = async (ids: number[]) => {
    try {
      const res = await fetch('/api/factories/batch-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ ids })
      });
      const data = await safeJson(res);
      if (!res.ok || !data.success) throw new Error(data.message || data.error || 'خطا در حذف دسته‌ای کارخانجات');
      showToast(data.message || `${ids.length} کارخانه با موفقیت حذف شدند.`);
      await loadAllData();
      return data;
    } catch (err: any) {
      showToast(err.message, 'error');
      throw err;
    }
  };

  const handleSyncFactories = async () => {
    try {
      showToast('در حال همگام‌سازی کارخانجات با سایت مقصد...', 'info');
      const res = await fetch('/api/sync/factories', {
        method: 'POST',
        headers: getAuthHeaders()
      });
      const data = await safeJson(res);
      if (!res.ok || !data.success) throw new Error(data.message || data.error || 'خطا در همگام‌سازی کارخانجات');
      showToast(data.message || 'همگام‌سازی کارخانجات با موفقیت انجام شد', 'success');
      loadAllData();
      return data;
    } catch (err: any) {
      showToast(err.message, 'error');
      throw err;
    }
  };

  const handleSyncPriceTables = async () => {
    try {
      showToast('در حال همگام‌سازی جداول قیمت با سایت مقصد...', 'info');
      const res = await fetch('/api/sync/price-tables', {
        method: 'POST',
        headers: getAuthHeaders()
      });
      const data = await safeJson(res);
      if (!res.ok || !data.success) throw new Error(data.message || data.error || 'خطا در همگام‌سازی جداول');
      showToast(data.message || 'همگام‌سازی جداول قیمت با موفقیت انجام شد', 'success');
      loadAllData();
      return data;
    } catch (err: any) {
      showToast(err.message, 'error');
      throw err;
    }
  };

  const handleSavePriceTable = async (table: Partial<PriceTable>) => {
    try {
      const method = table.id ? 'PUT' : 'POST';
      const url = table.id ? `/api/price-tables/${table.id}` : '/api/price-tables';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(table)
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'خطا در ذخیره جدول');
      showToast(table.id ? 'جدول قیمت بروزرسانی شد' : 'جدول قیمت جدید ثبت شد');
      await loadAllData();
      if (selectedTable && table.id && selectedTable.id === table.id) {
        setSelectedTable((prev) => (prev ? { ...prev, ...data } : null));
      }
      return data;
    } catch (err: any) {
      showToast(err.message, 'error');
      throw err;
    }
  };

  const handleSaveSite = async (site: Partial<Site>) => {
    try {
      const method = site.id ? 'PUT' : 'POST';
      const url = site.id ? `/api/sites/${site.id}` : '/api/sites';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(site)
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'خطا در ثبت سایت');
      showToast('اطلاعات سایت با موفقیت ذخیره شد');
      loadAllData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleSaveSourcePage = async (page: Partial<SourcePage>) => {
    try {
      const res = await fetch('/api/source-pages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(page)
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'خطا در ثبت صفحه');
      showToast('صفحه منبع با موفقیت اضافه شد');
      loadAllData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleSavePageAction = async (action: Partial<PageAction>) => {
    try {
      let url = '/api/page-actions';
      let method = 'POST';

      if (action.scope === 'SITE_DEFAULT' && action.site_id) {
        if (action.id) {
          url = `/api/sites/${action.site_id}/page-actions/${action.id}`;
          method = 'PUT';
        } else {
          url = `/api/sites/${action.site_id}/page-actions`;
          method = 'POST';
        }
      } else if (action.scope === 'TABLE_SOURCE' && action.table_source_id) {
        if (action.id) {
          url = `/api/table-sources/${action.table_source_id}/page-actions/${action.id}`;
          method = 'PUT';
        } else {
          url = `/api/table-sources/${action.table_source_id}/page-actions`;
          method = 'POST';
        }
      } else if (action.id) {
        url = `/api/page-actions/${action.id}`;
        method = 'PUT';
      }

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action)
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'خطا در ثبت دستور');
      showToast('دستور با موفقیت ذخیره شد');
      await loadAllData();
      return data;
    } catch (err: any) {
      showToast(err.message, 'error');
      throw err;
    }
  };

  const handleDeletePageAction = async (id: number) => {
    try {
      const act = pageActions.find((a) => a.id === id);
      let url = `/api/page-actions/${id}`;
      if (act?.scope === 'SITE_DEFAULT' && act.site_id) {
        url = `/api/sites/${act.site_id}/page-actions/${id}`;
      } else if (act?.scope === 'TABLE_SOURCE' && act.table_source_id) {
        url = `/api/table-sources/${act.table_source_id}/page-actions/${id}`;
      }

      const res = await fetch(url, { method: 'DELETE' });
      if (!res.ok) throw new Error('خطا در حذف دستور');
      showToast('دستور حذف گردید');
      await loadAllData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleClearTableSourceActions = async (tableSourceId: number) => {
    try {
      const res = await fetch(`/api/table-sources/${tableSourceId}/page-actions`, { method: 'DELETE' });
      if (!res.ok) throw new Error('خطا در بازنشانی دستورات');
      showToast('دستورات اختصاصی منبع حذف شد و به پیش‌فرض سایت بازگشت');
      await loadAllData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleSaveSelector = async (
    tableSourceId: number,
    productId: number,
    data: { price_xpath?: string; update_time_xpath?: string; active?: boolean }
  ) => {
    try {
      const res = await fetch(`/api/table-sources/${tableSourceId}/products/${productId}/selector`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      const result = await safeJson(res);
      if (!res.ok) throw new Error(result.error || 'خطا در ذخیره سلکتور');
      showToast('سلکتور با موفقیت بروزرسانی شد');
      loadAllData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleSaveTableSource = async (ts: Partial<TableSource>) => {
    try {
      const method = ts.id ? 'PUT' : 'POST';
      const url = ts.id ? `/api/table-sources/${ts.id}` : '/api/table-sources';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ts)
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'خطا در ثبت منبع جدول');
      showToast('اطلاعات منبع با موفقیت ذخیره شد');
      loadAllData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleDeleteTableSource = async (id: number) => {
    try {
      const res = await fetch(`/api/table-sources/${id}`, { method: 'DELETE' });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'خطا در حذف منبع جدول');
      showToast('منبع جدول با موفقیت حذف گردید');
      loadAllData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleDeleteProduct = async (id: number) => {
    try {
      const res = await fetch(`/api/products/${id}`, { method: 'DELETE' });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'خطا در حذف محصول');
      showToast('محصول با موفقیت حذف گردید');
      loadAllData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleDeleteFactory = async (id: number) => {
    try {
      const res = await fetch(`/api/factories/${id}`, { method: 'DELETE' });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'خطا در حذف کارخانه');
      showToast('کارخانه با موفقیت حذف گردید');
      loadAllData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleDeleteCategory = async (id: number) => {
    try {
      const res = await fetch(`/api/categories/${id}`, { method: 'DELETE' });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'خطا در حذف دسته‌بندی');
      showToast('دسته‌بندی با موفقیت حذف گردید');
      loadAllData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleDeletePriceTable = async (id: number) => {
    try {
      const res = await fetch(`/api/price-tables/${id}`, { method: 'DELETE' });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'خطا در حذف جدول');
      showToast('جدول قیمت با موفقیت حذف گردید');
      if (selectedTable?.id === id) {
        setSelectedTable(null);
      }
      loadAllData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleDeleteSite = async (id: number) => {
    try {
      const res = await fetch(`/api/sites/${id}`, { method: 'DELETE' });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'خطا در حذف سایت');
      showToast('سایت با موفقیت حذف گردید');
      loadAllData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleResolveError = async (id: number) => {
    try {
      const res = await fetch(`/api/errors/${id}/resolve`, { method: 'POST' });
      if (!res.ok) throw new Error('خطا در تغییر وضعیت');
      showToast('خطا به عنوان حل شده علامت‌گذاری شد');
      loadAllData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleIgnoreError = async (id: number) => {
    try {
      const res = await fetch(`/api/errors/${id}/ignore`, { method: 'POST' });
      if (!res.ok) throw new Error('خطا در تغییر وضعیت');
      showToast('خطا نادیده گرفته شد');
      loadAllData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleRetryError = async (id: number) => {
    try {
      showToast('تلاش مجدد آغاز شد...', 'info');
      const res = await fetch(`/api/errors/${id}/retry`, { method: 'POST' });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'خطا در تلاش مجدد');
      showToast('تلاش مجدد با موفقیت انجام شد و خطا رفع گردید');
      loadAllData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleRetryPublish = async (revisionId: number) => {
    try {
      showToast('در حال ارسال مجدد به وردپرس...', 'info');
      const res = await fetch(`/api/wordpress/retry-publish/${revisionId}`, { method: 'POST' });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'خطا در ارسال به وردپرس');
      showToast('قیمت‌ها با موفقیت در ووکامرس بروزرسانی شدند');
      loadAllData();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleSaveSettings = async (newSettings: Partial<GlobalSettings>) => {
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newSettings)
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'خطا در ذخیره تنظیمات');
      setSettings(data);
      showToast('تنظیمات با موفقیت در سیستم ذخیره گردید');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  // Excel Downloads
  const handleExport = (entity: string) => {
    window.open(`/api/excel/export/${entity}`, '_blank');
  };

  const handleDownloadTemplate = (entity: string) => {
    window.open(`/api/excel/template/${entity}`, '_blank');
  };

  const openImportModal = (entityType: string) => {
    const titles: Record<string, string> = {
      products: 'محصولات و ویژگی‌های ووکامرس',
      factories: 'کارخانجات',
      price_tables: 'جداول قیمت',
      sites: 'سایت‌های رقیب'
    };
    setImportModal({
      isOpen: true,
      entityType,
      title: titles[entityType] || entityType
    });
  };

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center font-sans">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin mx-auto" />
          <p className="text-xs text-slate-400">در حال بررسی احراز هویت سامانه...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LoginScreen onLoginSuccess={handleLoginSuccess} />;
  }

  return (
    <div className="min-h-screen bg-slate-50/50 text-gray-900 flex flex-col font-sans selection:bg-slate-900 selection:text-white">
      {/* Toast Alert */}
      {toast && (
        <div className="fixed bottom-5 left-5 z-50 animate-in fade-in slide-in-from-bottom-3 duration-200">
          <div
            className={`px-4 py-2.5 rounded-lg shadow-lg text-xs font-semibold flex items-center gap-2 border ${
              toast.type === 'error'
                ? 'bg-rose-900 text-white border-rose-800'
                : toast.type === 'info'
                ? 'bg-slate-900 text-white border-slate-800'
                : 'bg-emerald-900 text-white border-emerald-800'
            }`}
          >
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      {/* Main Header */}
      <Header
        activeTab={activeTab}
        setActiveTab={(tab) => {
          selectedTableRef.current = null;
          setSelectedTable(null);
          handleTabChange(tab);
        }}
        openErrorsCount={dashboardData?.open_errors_count || 0}
        onRefresh={loadAllData}
        isRefreshing={isRefreshing}
        onLogout={handleLogout}
      />

      {/* Main Application Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6">
        <ErrorBoundary
          onReset={() => {
            selectedTableRef.current = null;
            setSelectedTable(null);
            setActiveTab('dashboard');
            loadAllData();
          }}
        >
          {/* If price_tables tab is active and a table is selected */}
          {activeTab === 'price_tables' && selectedTable ? (
            <PriceTableDetailView
              table={selectedTable}
              sources={tableSources}
              products={products}
              selectors={selectors}
              revisions={tableRevisions}
              revisionItems={tableRevisionItems}
              sites={sites}
              pageActions={pageActions}
              factories={factories}
              onBack={() => {
                selectedTableRef.current = null;
                setSelectedTable(null);
              }}
              onRunTable={handleRunTable}
              onRunSource={handleRunSource}
              onSaveTable={handleSavePriceTable}
              onDeleteTable={handleDeletePriceTable}
              onSaveTableSource={handleSaveTableSource}
              onDeleteTableSource={handleDeleteTableSource}
              onSaveSelector={handleSaveSelector}
              onSavePageAction={handleSavePageAction}
              onDeletePageAction={handleDeletePageAction}
              onClearTableSourceActions={handleClearTableSourceActions}
              onOpenPicker={(url, sourceId, onSelect, target) =>
                setPickerModal({ isOpen: true, url, sourceId, onSelect, target })
              }
              onOpenTester={(sourceId, url, xpath, type, onApply) =>
                setTesterModal({ isOpen: true, sourceId, url, xpath, type, onApply })
              }
              onRetryPublish={handleRetryPublish}
              onRefresh={loadAllData}
            />
          ) : (
            <>
            {activeTab === 'dashboard' && (
              <DashboardView
                data={dashboardData}
                onNavigate={(tab) => setActiveTab(tab)}
                onRunTable={handleRunTable}
                onViewError={(errorId) => setActiveTab('errors')}
              />
            )}

            {activeTab === 'products' && (
              <ProductsView
                products={products}
                factories={factories}
                priceTables={priceTables}
                selectors={selectors}
                priceChanges={priceChanges}
                onSaveProduct={handleSaveProduct}
                onDeleteProduct={handleDeleteProduct}
                onOpenImport={openImportModal}
                onExport={handleExport}
                onDownloadTemplate={handleDownloadTemplate}
                onReload={loadAllData}
                onPullFromDestination={handlePullFromDestination}
                onBatchToggleStatus={handleBatchProductStatus}
                onBatchDelete={handleBatchProductDelete}
              />
            )}

            {activeTab === 'categories' && (
              <CategoriesView
                categories={categories}
                onSaveCategory={handleSaveCategory}
                onDeleteCategory={handleDeleteCategory}
                onOpenImport={openImportModal}
                onExport={handleExport}
                onDownloadTemplate={handleDownloadTemplate}
                onPullFromDestination={handlePullFromDestination}
                onBatchToggleStatus={handleBatchCategoryStatus}
                onBatchDelete={handleBatchCategoryDelete}
              />
            )}

            {activeTab === 'factories' && (
              <FactoriesView
                factories={factories}
                onSaveFactory={handleSaveFactory}
                onDeleteFactory={handleDeleteFactory}
                onOpenImport={openImportModal}
                onExport={handleExport}
                onDownloadTemplate={handleDownloadTemplate}
                onPullFromDestination={handlePullFromDestination}
                onBatchToggleStatus={handleBatchFactoryStatus}
                onBatchDelete={handleBatchFactoryDelete}
              />
            )}

            {activeTab === 'price_tables' && (
              <PriceTablesView
                tables={priceTables}
                factories={factories}
                onSelectTable={(table) => {
                  selectedTableRef.current = table;
                  setSelectedTable(table);
                  setActiveTab('price_tables');
                }}
                onRunTable={handleRunTable}
                onSaveTable={handleSavePriceTable}
                onDeleteTable={handleDeletePriceTable}
                onOpenImport={openImportModal}
                onExport={handleExport}
                onDownloadTemplate={handleDownloadTemplate}
                onPullFromDestination={handlePullFromDestination}
                onBatchToggleStatus={handleBatchPriceTableStatus}
                onBatchDelete={handleBatchPriceTableDelete}
                onBatchRun={handleBatchPriceTableRun}
                onReload={loadAllData}
                showToast={showToast}
              />
            )}

            {activeTab === 'sites' && (
              <SitesView
                sites={sites}
                pageActions={pageActions}
                onSaveSite={handleSaveSite}
                onDeleteSite={handleDeleteSite}
                onSavePageAction={handleSavePageAction}
                onDeletePageAction={handleDeletePageAction}
              />
            )}

            {activeTab === 'runs' && <RunsView runs={runs} onExport={handleExport} />}

            {activeTab === 'errors' && (
              <ErrorsView
                errors={errors}
                priceTables={priceTables}
                onResolve={handleResolveError}
                onIgnore={handleIgnoreError}
                onRetry={handleRetryError}
                onOpenTester={(sourceId, url, xpath) =>
                  setTesterModal({ isOpen: true, sourceId, url, xpath })
                }
                onExport={handleExport}
              />
            )}

            {activeTab === 'logs' && <LogsView logs={logs} onExport={handleExport} />}

            {activeTab === 'settings' && settings && (
              <SettingsView settings={settings} onSave={handleSaveSettings} />
            )}

            {activeTab === 'history' && (
              <HistoryView configHistory={configHistory} importHistory={importHistory} />
            )}
          </>
        )}
        </ErrorBoundary>
      </main>

      {/* Global Excel Import Modal */}
      {importModal?.isOpen && (
        <ExcelImportModal
          entityType={importModal.entityType}
          entityTitle={importModal.title}
          onClose={() => setImportModal(null)}
          onSuccess={() => {
            showToast('اطلاعات فایل اکسل با موفقیت اعمال گردید');
            loadAllData();
          }}
        />
      )}

      {/* Interactive XPath Picker Modal */}
      {pickerModal?.isOpen && (
        <XPathPickerModal
          url={pickerModal.url}
          sourceId={pickerModal.sourceId}
          target={pickerModal.target}
          onSelectXPath={(xpath) => {
            if (pickerModal.onSelect) {
              pickerModal.onSelect(xpath);
            }
            showToast(`XPath انتخاب شد: ${xpath}`);
            setPickerModal(null);
          }}
          onClose={() => setPickerModal(null)}
        />
      )}

      {/* Immediate XPath Tester Modal */}
      {testerModal?.isOpen && (
        <XPathTesterModal
          initialUrl={testerModal.url}
          initialXPath={testerModal.xpath}
          initialType={testerModal.type || 'PRICE'}
          sourceId={testerModal.sourceId}
          onApply={testerModal.onApply}
          onClose={() => setTesterModal(null)}
        />
      )}
    </div>
  );
}
