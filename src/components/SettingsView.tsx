import React, { useState, useEffect } from 'react';
import {
  Save,
  Check,
  Globe,
  Clock,
  ShieldCheck,
  Key,
  RefreshCw,
  Lock,
  AlertCircle,
  Eye,
  EyeOff,
  CheckCircle2,
  XCircle,
  Wifi,
  Layers,
  Download,
  Shuffle,
  Server,
  ExternalLink,
  Play
} from 'lucide-react';
import { GlobalSettings, ProxyRotationStrategy } from '../types';

interface ProxyStatusResponse {
  enabled: boolean;
  rotation_strategy: ProxyRotationStrategy;
  auto_fetch_enabled: boolean;
  providers: string[];
  available_providers: Array<{
    id: string;
    name: string;
    description: string;
    protocol: string;
    website: string;
    last_fetched: number | null;
    last_error: string | null;
  }>;
  pool_summary: {
    total: number;
    manual: number;
    auto: number;
    verified: number;
    healthy: number;
    on_cooldown: number;
    last_refreshed_at: string | null;
  };
  sample_proxies: Array<{
    server: string;
    protocol: string;
    source: string;
    verified: boolean;
    latency_ms?: number;
    country?: string;
    success_count?: number;
    failure_count?: number;
    on_cooldown?: boolean;
  }>;
}

const DEFAULT_PROXY_PROVIDERS = ['proxyscrape_http', 'geonode_http', 'speedx_http', 'proxyscrape_socks5'];

interface SettingsViewProps {
  settings: GlobalSettings;
  onSave: (settings: Partial<GlobalSettings>) => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ settings, onSave }) => {
  const [formData, setFormData] = useState<GlobalSettings>({
    ...settings,
    wordpress_timeout_sec: settings.wordpress_timeout_sec || 15,
    wordpress_auto_publish: settings.wordpress_auto_publish ?? true,
    wordpress_stock_status: settings.wordpress_stock_status || 'keep_current',
    sync_batch_size: settings.sync_batch_size || 25,
    sync_batch_delay_ms: settings.sync_batch_delay_ms ?? 250,
    proxy_enabled: settings.proxy_enabled ?? false,
    proxy_rotation_strategy: settings.proxy_rotation_strategy || 'ROUND_ROBIN',
    proxy_auto_fetch_enabled: settings.proxy_auto_fetch_enabled ?? true,
    proxy_providers:
      Array.isArray(settings.proxy_providers) && settings.proxy_providers.length > 0
        ? settings.proxy_providers
        : DEFAULT_PROXY_PROVIDERS,
    proxy_custom_list: settings.proxy_custom_list || '',
    proxy_custom_feed_urls: settings.proxy_custom_feed_urls || '',
    proxy_max_retries: settings.proxy_max_retries || 4,
    proxy_fallback_direct: settings.proxy_fallback_direct ?? true,
    proxy_verify_before_use: settings.proxy_verify_before_use ?? true
  });
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Proxy pool live status & test state
  const [proxyStatus, setProxyStatus] = useState<ProxyStatusResponse | null>(null);
  const [isRefreshingProxies, setIsRefreshingProxies] = useState(false);
  const [proxyRefreshMessage, setProxyRefreshMessage] = useState<{ success: boolean; text: string } | null>(null);
  const [proxyTestUrl, setProxyTestUrl] = useState('https://ahanmelal.com/steel-sheet/steel-black-sheet-price');
  const [isTestingProxy, setIsTestingProxy] = useState(false);
  const [proxyTestResult, setProxyTestResult] = useState<{
    success: boolean;
    message: string;
    proxy_used?: string;
    latency_ms?: number;
    title?: string;
  } | null>(null);

  const loadProxyStatus = async () => {
    try {
      const res = await fetch('/api/proxies/status');
      if (res.ok) {
        const data = await res.json();
        setProxyStatus(data);
      }
    } catch {
      // Non-fatal
    }
  };

  useEffect(() => {
    loadProxyStatus();
  }, []);

  const handleToggleProxyProvider = (providerId: string) => {
    const current = formData.proxy_providers || DEFAULT_PROXY_PROVIDERS;
    const exists = current.includes(providerId);
    const updated = exists ? current.filter((id) => id !== providerId) : [...current, providerId];
    setFormData({ ...formData, proxy_providers: updated });
  };

  const handleRefreshProxies = async () => {
    setIsRefreshingProxies(true);
    setProxyRefreshMessage(null);
    try {
      const res = await fetch('/api/proxies/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          proxy_providers: formData.proxy_providers,
          proxy_custom_list: formData.proxy_custom_list,
          proxy_custom_feed_urls: formData.proxy_custom_feed_urls,
          proxy_auto_fetch_enabled: formData.proxy_auto_fetch_enabled,
          proxy_verify_before_use: formData.proxy_verify_before_use,
          verify: formData.proxy_verify_before_use !== false
        })
      });
      const data = await res.json();
      if (data.status) {
        setProxyStatus(data.status);
      } else {
        await loadProxyStatus();
      }
      setProxyRefreshMessage({
        success: Boolean(data.success),
        text: data.message || data.error || 'بروزرسانی استخر پروکسی انجام شد.'
      });
    } catch (err: any) {
      setProxyRefreshMessage({
        success: false,
        text: `خطا در دریافت پروکسی‌ها: ${err.message}`
      });
    } finally {
      setIsRefreshingProxies(false);
    }
  };

  const handleTestProxyUrl = async () => {
    setIsTestingProxy(true);
    setProxyTestResult(null);
    try {
      const res = await fetch('/api/proxies/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: proxyTestUrl.trim() })
      });
      const data = await res.json();
      setProxyTestResult({
        success: Boolean(data.success),
        message: data.message || data.error || 'نتیجه نامشخص',
        proxy_used: data.proxy_used,
        latency_ms: data.latency_ms,
        title: data.title
      });
      await loadProxyStatus();
    } catch (err: any) {
      setProxyTestResult({
        success: false,
        message: `خطا در تست پروکسی: ${err.message}`
      });
    } finally {
      setIsTestingProxy(false);
    }
  };

  // WordPress live test state
  const [showToken, setShowToken] = useState(false);
  const [isTestingWp, setIsTestingWp] = useState(false);
  const [wpTestResult, setWpTestResult] = useState<{
    success: boolean;
    message: string;
    site_name?: string;
    site_url?: string;
    woocommerce_active?: boolean;
  } | null>(null);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const handleTestWpConnection = async () => {
    setIsTestingWp(true);
    setWpTestResult(null);
    try {
      const res = await fetch('/api/wordpress/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          wordpress_url: formData.wordpress_url,
          wordpress_api_token: formData.wordpress_api_token
        })
      });
      const data = await res.json();
      setWpTestResult(data);
    } catch (err: any) {
      setWpTestResult({
        success: false,
        message: `خطای ارتباط با سرور: ${err.message}`
      });
    } finally {
      setIsTestingWp(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword) {
      setPasswordError('لطفاً رمز عبور فعلی را وارد نمایید.');
      return;
    }
    if (!newPassword || newPassword.length < 4) {
      setPasswordError('رمز عبور جدید باید حداقل ۴ کاراکتر باشد.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('تکرار رمز عبور با رمز عبور جدید یکسان نیست.');
      return;
    }

    setPasswordLoading(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'خطا در تغییر رمز عبور');
      }

      setPasswordSuccess('رمز عبور پنل با موفقیت تغییر یافت.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setTimeout(() => setPasswordSuccess(null), 4000);
    } catch (err: any) {
      setPasswordError(err.message || 'خطا در برقراری ارتباط با سرور');
    } finally {
      setPasswordLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setSaveSuccess(false);

    try {
      await onSave(formData);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="bg-white p-5 rounded-lg border border-gray-200 shadow-xs flex items-center justify-between">
        <div>
          <h2 className="text-sm font-bold text-gray-900">تنظیمات سراسری سیستم (Global Settings)</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            ساعات کاری زمان‌بند، مقادیر پیش‌فرض ارث‌بری، آستانه امنیتی Price Guard و اتصال به وردپرس
          </p>
        </div>

        {saveSuccess && (
          <span className="inline-flex items-center gap-1 px-3 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md text-xs font-semibold">
            <Check className="w-3.5 h-3.5" />
            تنظیمات با موفقیت ذخیره شد
          </span>
        )}
      </div>

      <form onSubmit={handleSubmit} className="space-y-6 text-xs">
        {/* Working Hours & Scheduler (Requirement #7, #18, #20) */}
        <div className="bg-white p-6 rounded-lg border border-gray-200 shadow-xs space-y-4">
          <div className="flex items-center gap-2 border-b border-gray-100 pb-3">
            <Clock className="w-4 h-4 text-slate-800" />
            <h3 className="font-bold text-gray-900 text-sm">تنظیمات ساعات کاری زمان‌بند خودکار</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-gray-700 font-medium mb-1">ساعت شروع کار سیستم (HH:mm)</label>
              <input
                type="text"
                value={formData.working_hours_start}
                onChange={(e) => setFormData({ ...formData, working_hours_start: e.target.value })}
                className="w-full px-3 py-1.5 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono text-left"
              />
            </div>

            <div>
              <label className="block text-gray-700 font-medium mb-1">ساعت پایان کار سیستم (HH:mm)</label>
              <input
                type="text"
                value={formData.working_hours_end}
                onChange={(e) => setFormData({ ...formData, working_hours_end: e.target.value })}
                className="w-full px-3 py-1.5 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono text-left"
              />
            </div>

            <div>
              <label className="block text-gray-700 font-medium mb-1">منطقه زمانی (Timezone)</label>
              <input
                type="text"
                disabled
                value={formData.timezone}
                className="w-full px-3 py-1.5 bg-gray-100 border border-gray-200 rounded font-mono text-left text-gray-500 cursor-not-allowed"
              />
            </div>
          </div>

          <div className="pt-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.friday_enabled}
                onChange={(e) => setFormData({ ...formData, friday_enabled: e.target.checked })}
                className="rounded text-slate-900 focus:ring-0"
              />
              <span className="text-gray-700 font-medium">
                فعال‌سازی پایش در روز جمعه (به طور پیش‌فرض غیرفعال است)
              </span>
            </label>
          </div>
        </div>

        {/* Default Cascading Inheritance Values (Requirement #7, #21) */}
        <div className="bg-white p-6 rounded-lg border border-gray-200 shadow-xs space-y-4">
          <div className="flex items-center gap-2 border-b border-gray-100 pb-3">
            <ShieldCheck className="w-4 h-4 text-slate-800" />
            <h3 className="font-bold text-gray-900 text-sm">مقادیر پیش‌فرض ارث‌بری و امنیت Price Guard</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-gray-700 font-medium mb-1">فاصله پیش‌فرض تلاش مجدد (دقیقه)</label>
              <input
                type="number"
                value={formData.default_retry_interval}
                onChange={(e) =>
                  setFormData({ ...formData, default_retry_interval: parseInt(e.target.value, 10) })
                }
                className="w-full px-3 py-1.5 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono"
              />
            </div>

            <div>
              <label className="block text-gray-700 font-medium mb-1">سقف پیش‌فرض تعداد دفعات تلاش (Max Attempts)</label>
              <input
                type="number"
                value={formData.default_max_attempts}
                onChange={(e) =>
                  setFormData({ ...formData, default_max_attempts: parseInt(e.target.value, 10) })
                }
                className="w-full px-3 py-1.5 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono"
              />
            </div>

            <div>
              <label className="block text-gray-700 font-medium mb-1">درصد پیش‌فرض آستانه Price Guard</label>
              <input
                type="number"
                value={formData.default_price_guard_percent}
                onChange={(e) =>
                  setFormData({ ...formData, default_price_guard_percent: parseFloat(e.target.value) })
                }
                className="w-full px-3 py-1.5 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono"
              />
            </div>
          </div>
        </div>

        {/* Browser & Scraping Limits */}
        <div className="bg-white p-6 rounded-lg border border-gray-200 shadow-xs space-y-4">
          <div className="flex items-center gap-2 border-b border-gray-100 pb-3">
            <Globe className="w-4 h-4 text-slate-800" />
            <h3 className="font-bold text-gray-900 text-sm">تنظیمات موتور خزش و مرورگر</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-gray-700 font-medium mb-1">مهلت پیش‌فرض بارگذاری صفحه (Timeout - ثانیه)</label>
              <input
                type="number"
                value={formData.default_timeout}
                onChange={(e) =>
                  setFormData({ ...formData, default_timeout: parseInt(e.target.value, 10) })
                }
                className="w-full px-3 py-1.5 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono"
              />
            </div>

            <div>
              <label className="block text-gray-700 font-medium mb-1">مدت زمان انتظار پس از بارگذاری کامل صفحه (ms)</label>
              <input
                type="number"
                value={formData.default_wait_after_load}
                onChange={(e) =>
                  setFormData({ ...formData, default_wait_after_load: parseInt(e.target.value, 10) })
                }
                className="w-full px-3 py-1.5 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono"
              />
            </div>
          </div>
        </div>

        {/* Proxy Rotation & Free Proxy Pool */}
        <div className="bg-white p-6 rounded-lg border border-gray-200 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-3">
            <div className="flex items-center gap-2">
              <Shuffle className="w-4 h-4 text-slate-800" />
              <div>
                <h3 className="font-bold text-gray-900 text-sm">
                  تنظیمات پروکسی و چرخش خودکار IP (Proxy Rotation)
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  بارگذاری صفحات با IPهای متفاوت (پشتیبانی از لیست پروکسی رایگان و پروکسی اختصاصی/ایرانی)
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleRefreshProxies}
              disabled={isRefreshingProxies}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200 rounded-md text-xs font-semibold transition-colors disabled:opacity-50 self-start sm:self-auto"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-emerald-700 ${isRefreshingProxies ? 'animate-spin' : ''}`} />
              <span>{isRefreshingProxies ? 'در حال دریافت و تست پروکسی‌ها...' : 'دریافت و تست پروکسی‌های رایگان'}</span>
            </button>
          </div>

          {/* Master Toggle + Pool Summary */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-slate-50 rounded-lg border border-slate-200">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(formData.proxy_enabled)}
                onChange={(e) => setFormData({ ...formData, proxy_enabled: e.target.checked })}
                className="rounded text-slate-900 focus:ring-0 w-4 h-4"
              />
              <div>
                <span className="text-gray-900 font-bold block">
                  فعال‌سازی چرخش پروکسی در سراسر سیستم
                </span>
                <span className="text-[11px] text-gray-500">
                  همچنین می‌توانید در بخش «سایت‌های رقیب» برای هر سایت جداگانه تعیین کنید با پروکسی یا مستقیم باز شود.
                </span>
              </div>
            </label>

            {proxyStatus && (
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="px-2 py-1 rounded bg-white border border-gray-200 text-gray-700 font-mono">
                  کل استخر: <strong>{proxyStatus.pool_summary.total}</strong>
                </span>
                <span className="px-2 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-mono">
                  سالم/تاییدشده: <strong>{proxyStatus.pool_summary.verified}</strong>
                </span>
                <span className="px-2 py-1 rounded bg-blue-50 border border-blue-200 text-blue-800 font-mono">
                  دستی: <strong>{proxyStatus.pool_summary.manual}</strong>
                </span>
              </div>
            )}
          </div>

          {proxyRefreshMessage && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                proxyRefreshMessage.success
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              {proxyRefreshMessage.success ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              )}
              <span>{proxyRefreshMessage.text}</span>
            </div>
          )}

          {/* Rotation & Retry Options */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-gray-700 font-medium mb-1">الگوریتم چرخش IP</label>
              <select
                value={formData.proxy_rotation_strategy || 'ROUND_ROBIN'}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    proxy_rotation_strategy: e.target.value as ProxyRotationStrategy
                  })
                }
                className="w-full px-3 py-1.5 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 text-xs"
              >
                <option value="ROUND_ROBIN">چرخشی نوبتی (هر بار یک IP جدید)</option>
                <option value="RANDOM">تصادفی (انتخاب رندوم در هر درخواست)</option>
              </select>
            </div>

            <div>
              <label className="block text-gray-700 font-medium mb-1">تعداد پروکسی قابل تلاش در هر صفحه</label>
              <input
                type="number"
                min="1"
                max="10"
                value={formData.proxy_max_retries || 4}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    proxy_max_retries: Math.min(10, Math.max(1, parseInt(e.target.value, 10) || 4))
                  })
                }
                className="w-full px-3 py-1.5 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono"
              />
              <p className="text-[10px] text-gray-400 mt-1">در صورت قطعی یک پروکسی، خودکار روی IP بعدی می‌رود</p>
            </div>

            <div className="flex flex-col justify-center gap-2 pt-3 sm:pt-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.proxy_fallback_direct ?? true}
                  onChange={(e) => setFormData({ ...formData, proxy_fallback_direct: e.target.checked })}
                  className="rounded text-slate-900 focus:ring-0"
                />
                <span className="text-gray-700 font-medium">بازگشت به اتصال مستقیم اگر پروکسی‌ها خطا دادند</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.proxy_verify_before_use ?? true}
                  onChange={(e) => setFormData({ ...formData, proxy_verify_before_use: e.target.checked })}
                  className="rounded text-slate-900 focus:ring-0"
                />
                <span className="text-gray-700 font-medium">تست سریع سلامت پروکسی‌های رایگان قبل از استفاده</span>
              </label>
            </div>
          </div>

          {/* Built-in Free Public Proxy Providers */}
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 cursor-pointer font-bold text-gray-800">
                <input
                  type="checkbox"
                  checked={formData.proxy_auto_fetch_enabled ?? true}
                  onChange={(e) => setFormData({ ...formData, proxy_auto_fetch_enabled: e.target.checked })}
                  className="rounded text-slate-900 focus:ring-0"
                />
                <span>دریافت خودکار از منابع لیست پروکسی رایگان (Free Public Proxy Lists)</span>
              </label>
            </div>

            {(formData.proxy_auto_fetch_enabled ?? true) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(proxyStatus?.available_providers || [
                  {
                    id: 'proxyscrape_http',
                    name: 'ProxyScrape (HTTP / HTTPS)',
                    description: 'لیست رایگان بروزرسانی‌شده هر ۵ دقیقه با پشتیبانی SSL',
                    protocol: 'http',
                    website: 'https://proxyscrape.com/free-proxy-list',
                    last_fetched: null,
                    last_error: null
                  },
                  {
                    id: 'geonode_http',
                    name: 'GeoNode Free Proxy API',
                    description: 'API رایگان GeoNode (HTTP / HTTPS / SOCKS5)',
                    protocol: 'mixed',
                    website: 'https://geonode.com/free-proxy-list',
                    last_fetched: null,
                    last_error: null
                  },
                  {
                    id: 'speedx_http',
                    name: 'TheSpeedX/PROXY-List (GitHub HTTP)',
                    description: 'مخزن عمومی و محبوب گیت‌هاب شامل پروکسی‌های HTTP',
                    protocol: 'http',
                    website: 'https://github.com/TheSpeedX/PROXY-List',
                    last_fetched: null,
                    last_error: null
                  },
                  {
                    id: 'proxyscrape_socks5',
                    name: 'ProxyScrape (SOCKS5)',
                    description: 'لیست رایگان پروکسی‌های SOCKS5',
                    protocol: 'socks5',
                    website: 'https://proxyscrape.com/free-proxy-list',
                    last_fetched: null,
                    last_error: null
                  }
                ]).map((provider) => {
                  const checked = (formData.proxy_providers || DEFAULT_PROXY_PROVIDERS).includes(provider.id);
                  return (
                    <div
                      key={provider.id}
                      className={`p-3 rounded-lg border transition-colors ${
                        checked ? 'bg-slate-50/90 border-slate-300' : 'bg-white border-gray-200 opacity-75'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <label className="flex items-start gap-2 cursor-pointer flex-1">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleProxyProvider(provider.id)}
                            className="rounded text-slate-900 focus:ring-0 mt-0.5"
                          />
                          <div>
                            <div className="font-bold text-gray-800">{provider.name}</div>
                            <div className="text-[11px] text-gray-500 mt-0.5">{provider.description}</div>
                            {provider.last_fetched !== null && (
                              <div className="text-[10px] text-emerald-700 font-mono mt-1">
                                آخرین دریافت: {provider.last_fetched} پروکسی
                              </div>
                            )}
                            {provider.last_error && (
                              <div className="text-[10px] text-rose-600 mt-1">خطا: {provider.last_error}</div>
                            )}
                          </div>
                        </label>
                        <a
                          href={provider.website}
                          target="_blank"
                          rel="noreferrer"
                          className="text-gray-400 hover:text-slate-700 p-1"
                          title="مشاهده وبسایت منبع لیست پروکسی"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Custom / Private Proxy List */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div>
              <label className="block text-gray-700 font-semibold mb-1">
                لیست پروکسی دستی / اختصاصی (اولویت اول - هر خط یک پروکسی)
              </label>
              <textarea
                rows={4}
                value={formData.proxy_custom_list || ''}
                onChange={(e) => setFormData({ ...formData, proxy_custom_list: e.target.value })}
                placeholder={'http://1.2.3.4:8080\nhttp://user:pass@5.6.7.8:3128\nsocks5://9.10.11.12:1080\n13.14.15.16:8080'}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono text-[11px] dir-ltr text-left"
              />
              <p className="text-[10px] text-gray-500 mt-1 leading-relaxed">
                پروکسی‌های دستی (مثلاً پروکسی با IP ایران) همیشه در اولویت اول نسبت به پروکسی‌های رایگان قرار می‌گیرند. فرمت‌های <code>ip:port</code>، <code>http://user:pass@ip:port</code>، <code>socks5://...</code> و <code>ip:port:user:pass</code> پشتیبانی می‌شوند.
              </p>
            </div>

            <div>
              <label className="block text-gray-700 font-semibold mb-1">
                لینک‌های اضافه دریافت لیست پروکسی (اختیاری - هر خط یک URL)
              </label>
              <textarea
                rows={4}
                value={formData.proxy_custom_feed_urls || ''}
                onChange={(e) => setFormData({ ...formData, proxy_custom_feed_urls: e.target.value })}
                placeholder={'https://example.com/my-proxies.txt'}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono text-[11px] dir-ltr text-left"
              />
              <p className="text-[10px] text-gray-500 mt-1 leading-relaxed">
                اگر سرویس پروکسی شما یک لینک متنی (TXT) از لیست IP:Port ارائه می‌دهد، آدرس آن را اینجا وارد کنید تا خودکار بروزرسانی شود.
              </p>
            </div>
          </div>

          {/* Live Proxy URL Tester */}
          <div className="p-3.5 bg-gray-50 rounded-lg border border-gray-200 space-y-2.5">
            <div className="flex items-center gap-1.5 font-bold text-gray-800 text-xs">
              <Server className="w-3.5 h-3.5 text-slate-700" />
              <span>تست زنده باز کردن صفحه با پروکسی چرخشی</span>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={proxyTestUrl}
                onChange={(e) => setProxyTestUrl(e.target.value)}
                placeholder="https://ahanmelal.com/steel-sheet/steel-black-sheet-price"
                className="flex-1 px-3 py-1.5 bg-white border border-gray-300 rounded focus:outline-none focus:border-slate-800 font-mono text-[11px] dir-ltr text-left"
              />
              <button
                type="button"
                onClick={handleTestProxyUrl}
                disabled={isTestingProxy || !proxyTestUrl.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded text-xs font-semibold disabled:opacity-50 whitespace-nowrap"
              >
                {isTestingProxy ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>در حال تست...</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    <span>تست با پروکسی</span>
                  </>
                )}
              </button>
            </div>

            {proxyTestResult && (
              <div
                className={`p-2.5 rounded border text-[11px] flex items-start gap-2 ${
                  proxyTestResult.success
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                {proxyTestResult.success ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                )}
                <div className="space-y-0.5">
                  <div className="font-semibold">{proxyTestResult.message}</div>
                  {proxyTestResult.title && (
                    <div className="text-[10px] opacity-80">عنوان / پیش‌نمایش صفحه: {proxyTestResult.title}</div>
                  )}
                </div>
              </div>
            )}

            {proxyStatus && proxyStatus.sample_proxies.length > 0 && (
              <div className="pt-2">
                <div className="text-[11px] font-semibold text-gray-600 mb-1.5">
                  نمونه پروکسی‌های آماده در استخر ({proxyStatus.sample_proxies.length} مورد اول):
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {proxyStatus.sample_proxies.map((p, idx) => (
                    <span
                      key={`${p.server}-${idx}`}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono dir-ltr ${
                        p.verified
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-white text-gray-600 border-gray-200'
                      }`}
                    >
                      <span>{p.server}</span>
                      {p.latency_ms ? <span className="text-emerald-600">({p.latency_ms}ms)</span> : null}
                      {p.country ? <span className="text-gray-400">[{p.country}]</span> : null}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="p-3 bg-amber-50/70 rounded-lg border border-amber-200 text-[11px] text-amber-900 leading-relaxed">
            💡 <strong>نکته مهم درباره سایت‌های ایرانی (مثل آهن ملل):</strong> بسیاری از سایت‌های داخلی ترافیک سرورهای خارج از کشور را محدود یا کند می‌کنند و پروکسی‌های رایگان عمومی ممکن است پایداری بالایی نداشته باشند. سیستم به‌طور خودکار پروکسی‌های رایگان سالم را تست و چرخش می‌دهد، اما برای پایداری ۱۰۰٪ روی سایت‌های داخلی توصیه می‌شود در کادر «پروکسی دستی» یک یا چند پروکسی با IP ایران قرار دهید.
          </div>
        </div>

        {/* WordPress Sync Configuration (Requirement #28, #29) */}
        <div className="bg-white p-6 rounded-lg border border-gray-200 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-gray-100 pb-3">
            <div className="flex items-center gap-2">
              <Key className="w-4 h-4 text-slate-800" />
              <div>
                <h3 className="font-bold text-gray-900 text-sm">اتصال به وبسایت اصلی وردپرس (ووکامرس)</h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  کلیه متغیرهای اتصال به سایت مقصد از طریق این پنل مدیریت شده و در پایگاه‌داده نگهداری می‌شوند
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleTestWpConnection}
              disabled={isTestingWp}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 rounded-md text-xs font-semibold transition-colors disabled:opacity-50"
            >
              {isTestingWp ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-600" />
                  <span>در حال تست اتصال...</span>
                </>
              ) : (
                <>
                  <Wifi className="w-3.5 h-3.5 text-blue-600" />
                  <span>تست ارتباط آنلاین با وردپرس</span>
                </>
              )}
            </button>
          </div>

          {wpTestResult && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-start gap-2.5 animate-in fade-in duration-150 ${
                wpTestResult.success
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              {wpTestResult.success ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                <div className="font-bold">
                  {wpTestResult.success ? 'اتصال موفقیت‌آمیز است' : 'خطا در برقراری ارتباط با وردپرس'}
                </div>
                <div className="text-[11px] leading-relaxed">
                  {wpTestResult.message}
                </div>
                {wpTestResult.site_name && (
                  <div className="text-[10px] text-emerald-700 font-medium">
                    نام سایت: {wpTestResult.site_name} | ووکامرس:{' '}
                    {wpTestResult.woocommerce_active ? 'فعال ✅' : 'غیرفعال ⚠️'}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label className="block text-gray-700 font-medium mb-1">
                آدرس کامل سایت وردپرس (WordPress Base URL) <span className="text-rose-500">*</span>
              </label>
              <input
                type="url"
                required
                value={formData.wordpress_url}
                onChange={(e) => setFormData({ ...formData, wordpress_url: e.target.value })}
                placeholder="https://example.com"
                className="w-full px-3 py-1.5 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 dir-ltr text-right font-mono"
              />
              <p className="text-[11px] text-gray-400 mt-1">
                آدرس دامنه سایت شما بدون اسلش انتهایی (مثال: <code>https://my-shop.ir</code>)
              </p>
            </div>

            <div>
              <label className="block text-gray-700 font-medium mb-1">
                توکن احراز هویت اختصاصی افزونه (API Secret Token) <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  type={showToken ? 'text' : 'password'}
                  required
                  value={formData.wordpress_api_token}
                  onChange={(e) => setFormData({ ...formData, wordpress_api_token: e.target.value })}
                  placeholder="کلید احراز هویت تعریف شده در افزونه price-system-sync.php"
                  className="w-full pl-10 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 dir-ltr text-right font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowToken(!showToken)}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1"
                  title={showToken ? 'مخفی‌سازی توکن' : 'نمایش توکن'}
                >
                  {showToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <p className="text-[11px] text-gray-400 mt-1">
                این کلید امنیتی در هدر <code>Authorization: Bearer</code> جهت احراز هویت درخواست‌های امن ارسال می‌گردد.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div>
                <label className="block text-gray-700 font-medium mb-1">
                  مهلت زمان پاسخگویی وردپرس (Timeout - ثانیه)
                </label>
                <input
                  type="number"
                  min="5"
                  max="120"
                  value={formData.wordpress_timeout_sec || 15}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      wordpress_timeout_sec: parseInt(e.target.value, 10) || 15
                    })
                  }
                  className="w-full px-3 py-1.5 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono"
                />
                <p className="text-[10px] text-gray-400 mt-1">پیش‌فرض: ۱۵ ثانیه</p>
              </div>

              <div>
                <label className="block text-gray-700 font-medium mb-1">
                  وضعیت موجودی انبار در ووکامرس پس از بروزرسانی قیمت
                </label>
                <select
                  value={formData.wordpress_stock_status || 'keep_current'}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      wordpress_stock_status: e.target.value as any
                    })
                  }
                  className="w-full px-3 py-1.5 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 text-xs"
                >
                  <option value="keep_current">حفظ وضعیت فعلی موجودی کالا در سایت مقصد</option>
                  <option value="instock">تنظیم وضعیت روی موجود در انبار (In Stock)</option>
                </select>
                <p className="text-[10px] text-gray-400 mt-1">مدیریت خودکار وضعیت انبار ووکامرس</p>
              </div>
            </div>

            {/* Batching & Anti-Overload Settings (Automated Chunking) */}
            <div className="p-3.5 bg-slate-50/80 rounded-lg border border-slate-200 space-y-3">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-slate-700" />
                <span className="font-bold text-gray-800 text-xs">
                  تنظیمات ارسال چندتایی و ضد فشار روی سرور (Batch Sync & Anti-Overload)
                </span>
                <span className="text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-medium">
                  محافظت از منابع سرور وردپرس
                </span>
              </div>
              <p className="text-[11px] text-gray-600 leading-relaxed">
                هنگامی که تعداد زیادی محصول، جدول یا کارخانه در سامانه ثبت شده باشد، ارسال یکجای تمام اقلام ممکن است باعث افت سرعت، اشغال پردازنده و حافظه رم وردپرس، یا خطای قطعی ارتباط (Gateway Timeout) گردد. سامانه به صورت خودکار داده‌ها را در بسته‌های چندتایی با مکث زمانی معین ارسال می‌کند تا هیچ فشاری به هیچ‌یک از سرورها وارد نشود.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div>
                  <label className="block text-gray-700 font-medium mb-1">
                    تعداد اقلام در هر بسته (Batch Size)
                  </label>
                  <input
                    type="number"
                    min="5"
                    max="200"
                    value={formData.sync_batch_size || 25}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        sync_batch_size: Math.max(1, parseInt(e.target.value, 10) || 25)
                      })
                    }
                    className="w-full px-3 py-1.5 bg-white border border-gray-300 rounded focus:outline-none focus:border-slate-800 font-mono text-xs"
                  />
                  <p className="text-[10px] text-gray-400 mt-1">
                    پیش‌فرض: ۲۵ قلم در هر بسته (پیشنهادی: بین ۱۵ تا ۵۰)
                  </p>
                </div>

                <div>
                  <label className="block text-gray-700 font-medium mb-1">
                    فاصله زمانی مکث بین ارسال هر بسته (Throttle Delay - میلی‌ثانیه)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="5000"
                    step="50"
                    value={formData.sync_batch_delay_ms ?? 250}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        sync_batch_delay_ms: Math.max(0, parseInt(e.target.value, 10) || 0)
                      })
                    }
                    className="w-full px-3 py-1.5 bg-white border border-gray-300 rounded focus:outline-none focus:border-slate-800 font-mono text-xs"
                  />
                  <p className="text-[10px] text-gray-400 mt-1">
                    پیش‌فرض: ۲۵۰ میلی‌ثانیه مکث جهت تنفس وب‌سرور و دیتابیس MySQL وردپرس
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.wordpress_auto_publish ?? true}
                  onChange={(e) =>
                    setFormData({ ...formData, wordpress_auto_publish: e.target.checked })
                  }
                  className="rounded text-slate-900 focus:ring-0"
                />
                <span className="text-gray-700 font-medium">
                  انتشار خودکار قیمت‌های نهایی به سایت ووکامرس بلافاصله پس از محاسبه روزانه
                </span>
              </label>
            </div>

            <div className="p-3.5 bg-blue-50/70 rounded-lg border border-blue-200 text-xs text-blue-900 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <span className="font-bold flex items-center gap-1.5 text-blue-950">
                  <Download className="w-4 h-4 text-blue-600" />
                  دانلود افزونه اختصاصی وردپرس (نسخه جدید با ثبت خودکار در charting_price)
                </span>
                <p className="text-[11px] text-blue-700 leading-relaxed">
                  فایل افزونه <code>price-system-sync.php</code> اکنون شامل متد و ثبت مستقیم در جدول و ساختار <code>charting_price</code> است تا قیمت‌های ارسالی بلافاصله در نمودار تغییرات قیمت نمایش داده شوند.
                </p>
              </div>
              <a
                href="/api/wordpress-plugin/download"
                download="price-system-sync.php"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded text-xs transition-colors shadow-xs whitespace-nowrap self-end sm:self-auto"
              >
                <Download className="w-3.5 h-3.5" />
                <span>دانلود فایل افزونه</span>
              </a>
            </div>

            <div className="p-3 bg-gray-50 rounded-lg border border-gray-200 text-[11px] text-gray-600 leading-relaxed">
              💡 <strong>راهنما:</strong> فایل افزونه اختصاصی وردپرس در مسیر <code>wordpress-plugin/price-system-sync.php</code> قرار دارد. کافیست آن را در پوشه افزونه‌های هاست خود جایگزین کرده و همان توکنی که در افزونه وارد کرده‌اید را در کادر بالا درج کنید.
            </div>
          </div>
        </div>

        {/* Submit */}
        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={isSaving}
            className="px-6 py-2.5 font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md transition-colors shadow-xs flex items-center gap-2 text-xs"
          >
            {isSaving ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>در حال ذخیره‌سازی...</span>
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5" />
                <span>ذخیره کلیه تنظیمات</span>
              </>
            )}
          </button>
        </div>
      </form>

      {/* Panel Security & Password Management Section */}
      <div className="bg-white p-6 rounded-lg border border-gray-200 shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-slate-800" />
            <div>
              <h3 className="font-bold text-gray-900 text-sm">امنیت و رمز عبور ورود به پنل</h3>
              <p className="text-xs text-gray-500 mt-0.5">
                تغییر رمز عبور جهت جلوگیری از دسترسی‌های غیرمجاز به سامانه
              </p>
            </div>
          </div>

          {passwordSuccess && (
            <span className="inline-flex items-center gap-1 px-3 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md text-xs font-semibold">
              <Check className="w-3.5 h-3.5" />
              {passwordSuccess}
            </span>
          )}
        </div>

        {passwordError && (
          <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-md text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{passwordError}</span>
          </div>
        )}

        <form onSubmit={handlePasswordChange} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-gray-700 font-medium mb-1">
                رمز عبور فعلی <span className="text-rose-500">*</span>
              </label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="رمز عبور فعلی..."
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono"
              />
            </div>

            <div>
              <label className="block text-gray-700 font-medium mb-1">
                رمز عبور جدید <span className="text-rose-500">*</span>
              </label>
              <input
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="حداقل ۴ کاراکتر..."
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono"
              />
            </div>

            <div>
              <label className="block text-gray-700 font-medium mb-1">
                تکرار رمز عبور جدید <span className="text-rose-500">*</span>
              </label>
              <input
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="تکرار رمز عبور جدید..."
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded focus:bg-white focus:outline-none focus:border-slate-800 font-mono"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="text-[11px] text-gray-400">
              💡 رمز عبور پیش‌فرض سامانه <code className="font-mono font-bold text-gray-600 bg-gray-100 px-1 py-0.5 rounded">admin123</code> می‌باشد.
            </span>

            <button
              type="submit"
              disabled={passwordLoading}
              className="px-4 py-2 font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md transition-colors shadow-xs flex items-center gap-1.5 text-xs"
            >
              {passwordLoading ? (
                <>
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  <span>در حال تغییر رمز...</span>
                </>
              ) : (
                <>
                  <Key className="w-3.5 h-3.5" />
                  <span>بروزرسانی رمز عبور</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
