// Proxy Pool, Free Public Proxy List Fetcher, Health Verification & IP Rotation Manager
import { fetch as undiciFetch, ProxyAgent, Socks5ProxyAgent, Dispatcher } from 'undici';
import { db } from '../db/database';
import { Site, ProxyRotationStrategy } from '../../src/types';

export type ProxyProtocol = 'http:' | 'https:' | 'socks4:' | 'socks5:';

export interface ParsedProxy {
  key: string; // protocol//host:port
  server: string; // e.g. http://1.2.3.4:8080
  fullUrl: string; // includes credentials if provided
  protocol: ProxyProtocol;
  host: string;
  port: number;
  username?: string;
  password?: string;
  source: 'manual' | string;
  country?: string;
  verified: boolean;
  latencyMs?: number;
  lastCheckedAt?: string;
  successCount: number;
  failureCount: number;
  consecutiveFailures: number;
  cooldownUntil?: number;
}

export interface ProxyProviderDefinition {
  id: string;
  name: string;
  description: string;
  url: string;
  protocol: 'http' | 'socks5' | 'mixed';
  format: 'text' | 'geonode_json';
  website: string;
}

export const BUILTIN_PROXY_PROVIDERS: ProxyProviderDefinition[] = [
  {
    id: 'proxyscrape_http',
    name: 'ProxyScrape (HTTP / HTTPS)',
    description: 'لیست رایگان و بروزرسانی‌شده هر ۵ دقیقه از پروکسی‌های HTTP با پشتیبانی SSL',
    url: 'https://api.proxyscrape.com/v2/?request=displayproxies&protocol=http&timeout=7000&country=all&ssl=yes&anonymity=all',
    protocol: 'http',
    format: 'text',
    website: 'https://proxyscrape.com/free-proxy-list'
  },
  {
    id: 'geonode_http',
    name: 'GeoNode Free Proxy API',
    description: 'API رایگان GeoNode مرتب‌شده بر اساس آخرین بررسی سالم‌بودن (HTTP / HTTPS / SOCKS5)',
    url: 'https://proxylist.geonode.com/api/proxy-list?limit=60&page=1&sort_by=lastChecked&sort_type=desc&protocols=http%2Chttps%2Csocks5',
    protocol: 'mixed',
    format: 'geonode_json',
    website: 'https://geonode.com/free-proxy-list'
  },
  {
    id: 'speedx_http',
    name: 'TheSpeedX/PROXY-List (GitHub HTTP)',
    description: 'مخزن عمومی و محبوب گیت‌هاب شامل هزاران پروکسی HTTP رایگان',
    url: 'https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/http.txt',
    protocol: 'http',
    format: 'text',
    website: 'https://github.com/TheSpeedX/PROXY-List'
  },
  {
    id: 'proxyscrape_socks5',
    name: 'ProxyScrape (SOCKS5)',
    description: 'لیست رایگان پروکسی‌های SOCKS5 از ProxyScrape',
    url: 'https://api.proxyscrape.com/v2/?request=displayproxies&protocol=socks5&timeout=7000&country=all',
    protocol: 'socks5',
    format: 'text',
    website: 'https://proxyscrape.com/free-proxy-list'
  },
  {
    id: 'monosans_http',
    name: 'Monosans Free Proxy List (GitHub)',
    description: 'پروکسی‌های بررسی‌شده خودکار گیت‌هاب (HTTP)',
    url: 'https://raw.githubusercontent.com/monosans/proxy-list/main/proxies/http.txt',
    protocol: 'http',
    format: 'text',
    website: 'https://github.com/monosans/proxy-list'
  },
  {
    id: 'clarketm_http',
    name: 'ClarkeTM Proxy List (GitHub)',
    description: 'لیست متنی روزانه پروکسی‌های عمومی گیت‌هاب',
    url: 'https://raw.githubusercontent.com/clarketm/proxy-list/master/proxy-list-raw.txt',
    protocol: 'http',
    format: 'text',
    website: 'https://github.com/clarketm/proxy-list'
  }
];

export const ROTATING_USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36'
];

let uaCursor = 0;
export function getRotatingUserAgent(): string {
  const ua = ROTATING_USER_AGENTS[uaCursor % ROTATING_USER_AGENTS.length];
  uaCursor = (uaCursor + 1) % ROTATING_USER_AGENTS.length;
  return ua;
}

const ALLOWED_PROXY_PROTOCOLS = new Set<ProxyProtocol>(['http:', 'https:', 'socks4:', 'socks5:']);

/**
 * Blocks loopback, private RFC1918, link-local, and cloud metadata hostnames/IPs
 */
export function isDisallowedHost(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80:') ||
    host.startsWith('::ffff:127.') ||
    host.startsWith('::ffff:10.') ||
    host.startsWith('::ffff:169.254.') ||
    host.startsWith('::ffff:192.168.')
  ) {
    return true;
  }

  // IPv4 numeric check
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b, c, d] = ipv4Match.slice(1).map((n) => parseInt(n, 10));
    if ([a, b, c, d].some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  }

  return false;
}

/**
 * Validates that a target URL is public HTTP/HTTPS (not loopback/private/metadata)
 */
export function validatePublicUrl(rawUrl: string): URL {
  const trimmed = String(rawUrl || '').trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('آدرس URL نامعتبر است.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('فقط پروتکل‌های http و https مجاز هستند.');
  }
  if (isDisallowedHost(parsed.hostname)) {
    throw new Error('آدرس‌های داخلی یا محلی مجاز نیستند.');
  }
  return parsed;
}

/**
 * Parses a proxy string into a strictly validated ParsedProxy.
 * Supports:
 * - http://ip:port
 * - https://ip:port
 * - socks5://ip:port or socks4://ip:port
 * - http://user:pass@ip:port
 * - ip:port (defaults to http://)
 * - ip:port:user:pass (defaults to http://user:pass@ip:port)
 */
export function parseProxyEntry(
  rawInput: string,
  source: 'manual' | string = 'manual',
  defaultProtocol: 'http' | 'socks5' = 'http',
  country?: string
): ParsedProxy | null {
  const line = String(rawInput || '').trim();
  if (!line || line.startsWith('#') || line.startsWith('//')) return null;

  let candidate = line.split(/\s+/)[0].trim();
  if (!candidate) return null;

  // Handle ip:port:user:pass format when no scheme is present
  if (!candidate.includes('://')) {
    const parts = candidate.split(':');
    if (parts.length === 4 && /^\d+$/.test(parts[1])) {
      const [h, p, u, pw] = parts;
      candidate = `${defaultProtocol}://${encodeURIComponent(u)}:${encodeURIComponent(pw)}@${h}:${p}`;
    } else {
      candidate = `${defaultProtocol}://${candidate}`;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  const protocol = parsed.protocol.toLowerCase() as ProxyProtocol;
  if (!ALLOWED_PROXY_PROTOCOLS.has(protocol)) return null;

  const host = parsed.hostname;
  if (!host || isDisallowedHost(host)) return null;

  const port = parsed.port ? parseInt(parsed.port, 10) : protocol === 'https:' ? 443 : protocol === 'http:' ? 80 : 0;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;

  const username = parsed.username ? decodeURIComponent(parsed.username) : undefined;
  const password = parsed.password ? decodeURIComponent(parsed.password) : undefined;
  const server = `${protocol}//${host}:${port}`;
  const fullUrl =
    username !== undefined
      ? `${protocol}//${encodeURIComponent(username)}:${encodeURIComponent(password || '')}@${host}:${port}`
      : server;

  return {
    key: server,
    server,
    fullUrl,
    protocol,
    host,
    port,
    username,
    password,
    source,
    country,
    verified: source === 'manual',
    successCount: 0,
    failureCount: 0,
    consecutiveFailures: 0
  };
}

/**
 * Masks credentials in proxy URL so passwords never leak into logs or API responses
 */
export function maskProxyUrl(proxy: ParsedProxy | string): string {
  if (typeof proxy === 'string') {
    return proxy.replace(/([a-z0-9]+:\/\/)([^:@\s]+):([^@\s]+)@/i, '$1***@');
  }
  return proxy.username ? `${proxy.protocol}//***@${proxy.host}:${proxy.port}` : proxy.server;
}

export function toPlaywrightProxy(proxy: ParsedProxy): {
  server: string;
  username?: string;
  password?: string;
} {
  return {
    server: proxy.server,
    ...(proxy.username ? { username: proxy.username } : {}),
    ...(proxy.password ? { password: proxy.password } : {})
  };
}

function createUndiciDispatcher(proxy: ParsedProxy, connectTimeoutMs: number): Dispatcher {
  if (proxy.protocol === 'socks5:') {
    return new Socks5ProxyAgent({
      uri: proxy.fullUrl,
      connectTimeout: connectTimeoutMs
    } as any);
  }
  if (proxy.protocol === 'socks4:') {
    throw new Error('پروتکل SOCKS4 در حالت FETCH پشتیبانی نمی‌شود؛ از HTTP/HTTPS یا SOCKS5 یا روش Playwright استفاده کنید.');
  }
  return new ProxyAgent({
    uri: proxy.fullUrl,
    requestTls: { rejectUnauthorized: true },
    connectTimeout: connectTimeoutMs
  });
}

/**
 * Fetches a URL directly through a specific proxy using undici ProxyAgent / Socks5ProxyAgent
 */
export async function fetchHtmlViaProxy(
  url: string,
  timeoutMs: number,
  proxy: ParsedProxy
): Promise<{ status: number; statusText: string; text: string }> {
  const connectTimeout = Math.min(timeoutMs, 12000);
  const dispatcher = createUndiciDispatcher(proxy, connectTimeout);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await undiciFetch(url, {
      dispatcher,
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': getRotatingUserAgent(),
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7',
        'Cache-Control': 'no-cache'
      }
    });

    const text = await response.text();
    return {
      status: response.status,
      statusText: response.statusText,
      text
    };
  } finally {
    clearTimeout(timer);
    await (dispatcher as any).close?.().catch(() => {});
  }
}

class ProxyPoolManager {
  private manualProxies: ParsedProxy[] = [];
  private autoProxies: ParsedProxy[] = [];
  private lastCustomRaw: string = '';
  private lastRefreshedAt: number = 0;
  private refreshPromise: Promise<any> | null = null;
  private roundRobinCursor: number = 0;
  private providerStats: Record<string, { fetched: number; error?: string }> = {};

  private readonly AUTO_REFRESH_TTL_MS = 20 * 60 * 1000; // 20 minutes
  private readonly COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes on failure

  public syncManualProxiesFromSettings(): void {
    const settings = db.getSchema().global_settings;
    const raw = String(settings?.proxy_custom_list || '');
    if (raw === this.lastCustomRaw) return;

    this.lastCustomRaw = raw;
    const seen = new Set<string>();
    const parsed: ParsedProxy[] = [];

    for (const line of raw.split(/\r?\n/)) {
      const entry = parseProxyEntry(line, 'manual');
      if (entry && !seen.has(entry.key)) {
        seen.add(entry.key);
        parsed.push(entry);
      }
    }

    this.manualProxies = parsed;
  }

  public shouldUseProxyForSite(site?: Partial<Site> | null): boolean {
    if (site?.proxy_mode === 'NEVER') return false;
    if (site?.proxy_mode === 'ALWAYS') return true;
    const settings = db.getSchema().global_settings;
    return Boolean(settings?.proxy_enabled);
  }

  public getProxySettings() {
    const settings = db.getSchema().global_settings;
    const activeProviders =
      Array.isArray(settings?.proxy_providers) && settings.proxy_providers.length > 0
        ? settings.proxy_providers
        : ['proxyscrape_http', 'geonode_http', 'speedx_http', 'proxyscrape_socks5'];

    return {
      enabled: Boolean(settings?.proxy_enabled),
      rotationStrategy: (settings?.proxy_rotation_strategy === 'RANDOM' ? 'RANDOM' : 'ROUND_ROBIN') as ProxyRotationStrategy,
      autoFetchEnabled: settings?.proxy_auto_fetch_enabled !== false,
      providers: activeProviders,
      customFeedUrls: String(settings?.proxy_custom_feed_urls || ''),
      maxRetries: Math.min(10, Math.max(1, Number(settings?.proxy_max_retries) || 4)),
      fallbackDirect: settings?.proxy_fallback_direct !== false,
      verifyBeforeUse: settings?.proxy_verify_before_use !== false
    };
  }

  private async fetchFromProvider(provider: ProxyProviderDefinition): Promise<ParsedProxy[]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(provider.url, {
        signal: controller.signal,
        headers: { 'User-Agent': getRotatingUserAgent() }
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const body = await res.text();
      const results: ParsedProxy[] = [];

      if (provider.format === 'geonode_json') {
        const json = JSON.parse(body);
        const rows = Array.isArray(json?.data) ? json.data : [];
        for (const row of rows) {
          const ip = row?.ip;
          const port = row?.port;
          const protos: string[] = Array.isArray(row?.protocols) ? row.protocols : ['http'];
          const proto = protos.includes('https')
            ? 'https'
            : protos.includes('http')
            ? 'http'
            : protos.includes('socks5')
            ? 'socks5'
            : 'http';
          if (ip && port) {
            const p = parseProxyEntry(`${proto}://${ip}:${port}`, provider.id, 'http', row?.country);
            if (p) results.push(p);
          }
        }
      } else {
        const defaultProto = provider.protocol === 'socks5' ? 'socks5' : 'http';
        for (const line of body.split(/\r?\n/)) {
          const p = parseProxyEntry(line, provider.id, defaultProto);
          if (p) results.push(p);
        }
      }

      return results;
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchFromCustomFeedUrl(rawUrl: string): Promise<ParsedProxy[]> {
    const validated = validatePublicUrl(rawUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(validated.toString(), {
        signal: controller.signal,
        headers: { 'User-Agent': getRotatingUserAgent() }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const list: ParsedProxy[] = [];
      for (const line of text.split(/\r?\n/)) {
        const p = parseProxyEntry(line, `custom:${validated.hostname}`);
        if (p) list.push(p);
      }
      return list;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Fast probe to verify a proxy can tunnel HTTPS traffic cleanly
   */
  public async verifyProxy(proxy: ParsedProxy, timeoutMs: number = 4000): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
    const start = Date.now();
    // Skip socks4 in undici probe (still usable by Playwright)
    if (proxy.protocol === 'socks4:') {
      return { ok: false, latencyMs: 0, error: 'SOCKS4 probe skipped' };
    }
    try {
      const res = await fetchHtmlViaProxy('https://api.ipify.org?format=json', timeoutMs, proxy);
      const latencyMs = Date.now() - start;
      if (res.status >= 200 && res.status < 400 && res.text.includes('ip')) {
        proxy.verified = true;
        proxy.latencyMs = latencyMs;
        proxy.lastCheckedAt = new Date().toISOString();
        proxy.consecutiveFailures = 0;
        proxy.cooldownUntil = undefined;
        return { ok: true, latencyMs };
      }
      return { ok: false, latencyMs, error: `HTTP ${res.status}` };
    } catch (err: any) {
      return { ok: false, latencyMs: Date.now() - start, error: err?.message || 'probe failed' };
    }
  }

  /**
   * Refreshes the free proxy pool from enabled public providers and verifies a healthy batch concurrently
   */
  public async refreshFreeProxies(options?: {
    force?: boolean;
    verify?: boolean;
    maxCandidatesToProbe?: number;
    targetVerifiedCount?: number;
  }): Promise<{
    success: boolean;
    fetched_count: number;
    verified_count: number;
    manual_count: number;
    provider_stats: Record<string, { fetched: number; error?: string }>;
    sample_proxies: Array<{ server: string; protocol: string; source: string; verified: boolean; latency_ms?: number; country?: string }>;
    message: string;
  }> {
    this.syncManualProxiesFromSettings();
    const cfg = this.getProxySettings();

    if (!options?.force && this.refreshPromise) {
      return this.refreshPromise;
    }

    const doRefresh = async () => {
      const stats: Record<string, { fetched: number; error?: string }> = {};
      const dedup = new Map<string, ParsedProxy>();

      if (cfg.autoFetchEnabled) {
        const selectedProviders = BUILTIN_PROXY_PROVIDERS.filter((p) => cfg.providers.includes(p.id));
        const providerPromises = selectedProviders.map(async (provider) => {
          try {
            const list = await this.fetchFromProvider(provider);
            stats[provider.id] = { fetched: list.length };
            // Take up to 120 shuffled entries per provider so one huge GitHub list doesn't dominate
            const shuffled = list.sort(() => Math.random() - 0.5).slice(0, 120);
            for (const entry of shuffled) {
              if (!dedup.has(entry.key)) {
                dedup.set(entry.key, entry);
              }
            }
          } catch (err: any) {
            stats[provider.id] = { fetched: 0, error: err?.message || 'خطا در دریافت' };
          }
        });

        // Also fetch from any optional user-configured public feed URLs
        const customFeedLines = cfg.customFeedUrls
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);

        const customPromises = customFeedLines.map(async (feedUrl, idx) => {
          const statKey = `custom_feed_${idx + 1}`;
          try {
            const list = await this.fetchFromCustomFeedUrl(feedUrl);
            stats[statKey] = { fetched: list.length };
            for (const entry of list.slice(0, 120)) {
              if (!dedup.has(entry.key)) {
                dedup.set(entry.key, entry);
              }
            }
          } catch (err: any) {
            stats[statKey] = { fetched: 0, error: err?.message || 'خطا در دریافت' };
          }
        });

        await Promise.allSettled([...providerPromises, ...customPromises]);
      }

      const candidates = Array.from(dedup.values()).sort(() => Math.random() - 0.5);
      const shouldVerify = options?.verify !== undefined ? options.verify : cfg.verifyBeforeUse;

      let finalAutoPool: ParsedProxy[] = [];
      let verifiedCount = 0;

      if (shouldVerify && candidates.length > 0) {
        const maxProbe = Math.min(candidates.length, options?.maxCandidatesToProbe || 60);
        const targetVerified = options?.targetVerifiedCount || 15;
        const probePool = candidates.slice(0, maxProbe);
        const verified: ParsedProxy[] = [];

        // Concurrent worker pool of 15 for fast verification (~4-8 seconds total)
        let idx = 0;
        const concurrency = 15;
        const workers = Array.from({ length: Math.min(concurrency, probePool.length) }, async () => {
          while (idx < probePool.length && verified.length < targetVerified) {
            const current = probePool[idx++];
            const check = await this.verifyProxy(current, 3500);
            if (check.ok) {
              verified.push(current);
            }
          }
        });
        await Promise.all(workers);

        verified.sort((a, b) => (a.latencyMs || 99999) - (b.latencyMs || 99999));
        verifiedCount = verified.length;

        // Keep verified proxies first, plus a small unverified reserve in case all verified ones drop
        const verifiedKeys = new Set(verified.map((v) => v.key));
        const reserve = candidates.filter((c) => !verifiedKeys.has(c.key)).slice(0, 40);
        finalAutoPool = [...verified, ...reserve];
      } else {
        finalAutoPool = candidates.slice(0, 150);
      }

      this.autoProxies = finalAutoPool;
      this.providerStats = stats;
      this.lastRefreshedAt = Date.now();

      const totalFetched = Object.values(stats).reduce((sum, s) => sum + s.fetched, 0);
      db.log(
        'INFO',
        `بروزرسانی استخر پروکسی انجام شد: ${totalFetched} پروکسی دریافت شد، ${verifiedCount} پروکسی رایگان تاییدشده و ${this.manualProxies.length} پروکسی دستی آماده است.`,
        { totalFetched, verifiedCount, manualCount: this.manualProxies.length }
      );

      return {
        success: verifiedCount > 0 || this.manualProxies.length > 0 || finalAutoPool.length > 0,
        fetched_count: totalFetched,
        verified_count: verifiedCount,
        manual_count: this.manualProxies.length,
        provider_stats: stats,
        sample_proxies: this.getMaskedSampleProxies(20),
        message:
          verifiedCount > 0
            ? `${verifiedCount} پروکسی رایگان سالم (از مجموع ${totalFetched} پروکسی دریافتی) تایید و به استخر چرخش IP اضافه شد.`
            : this.manualProxies.length > 0
            ? `${this.manualProxies.length} پروکسی دستی فعال است (از لیست‌های رایگان فعلاً پروکسی سالم تایید نشد).`
            : totalFetched > 0
            ? `${totalFetched} پروکسی رایگان دریافت شد اما هیچ‌کدام در تست سریع HTTPS پاسخ ندادند؛ پروکسی‌های رزرو برای تلاش چرخشی ذخیره شدند.`
            : 'هیچ پروکسی از منابع انتخاب‌شده دریافت نشد.'
      };
    };

    this.refreshPromise = doRefresh().finally(() => {
      this.refreshPromise = null;
    });
    return this.refreshPromise;
  }

  /**
   * Acquires up to `count` distinct rotating proxies for a single page load attempt.
   * Manual proxies come first; then verified auto proxies; then unverified reserve proxies.
   */
  public async acquireProxiesForAttempt(
    count: number = 4,
    options?: { allowSocks4?: boolean }
  ): Promise<ParsedProxy[]> {
    this.syncManualProxiesFromSettings();
    const cfg = this.getProxySettings();

    // Auto-refresh free pool if needed (when auto-fetch enabled and pool is empty or stale)
    const now = Date.now();
    const isPoolStale = now - this.lastRefreshedAt > this.AUTO_REFRESH_TTL_MS;
    const hasHealthyAuto = this.autoProxies.some(
      (p) => p.verified && (!p.cooldownUntil || p.cooldownUntil <= now)
    );

    if (cfg.autoFetchEnabled && (this.autoProxies.length === 0 || (isPoolStale && !hasHealthyAuto))) {
      try {
        await this.refreshFreeProxies({ verify: cfg.verifyBeforeUse });
      } catch (err) {
        console.warn('[ProxyManager] Auto-refresh failed:', err);
      }
    }

    const filterEligible = (list: ParsedProxy[]) =>
      list.filter((p) => {
        if (!options?.allowSocks4 && p.protocol === 'socks4:') return false;
        if (p.cooldownUntil && p.cooldownUntil > now) return false;
        return true;
      });

    const manualEligible = filterEligible(this.manualProxies);
    const verifiedAutoEligible = filterEligible(this.autoProxies.filter((p) => p.verified));
    const reserveAutoEligible = filterEligible(this.autoProxies.filter((p) => !p.verified));

    // If everything is on cooldown, reset cooldowns on manual + verified so we can still retry
    const activeTiers = [manualEligible, verifiedAutoEligible, reserveAutoEligible];
    const selected: ParsedProxy[] = [];
    const usedKeys = new Set<string>();

    for (const tier of activeTiers) {
      if (selected.length >= count) break;
      if (tier.length === 0) continue;

      if (cfg.rotationStrategy === 'RANDOM') {
        const shuffled = [...tier].sort(() => Math.random() - 0.5);
        for (const p of shuffled) {
          if (selected.length >= count) break;
          if (!usedKeys.has(p.key)) {
            usedKeys.add(p.key);
            selected.push(p);
          }
        }
      } else {
        // ROUND_ROBIN: advance cursor globally so consecutive requests get different IPs
        const startOffset = this.roundRobinCursor % tier.length;
        this.roundRobinCursor = (this.roundRobinCursor + 1) % 1000000;
        for (let i = 0; i < tier.length && selected.length < count; i++) {
          const p = tier[(startOffset + i) % tier.length];
          if (!usedKeys.has(p.key)) {
            usedKeys.add(p.key);
            selected.push(p);
          }
        }
      }
    }

    return selected;
  }

  public markProxySuccess(proxy: ParsedProxy, latencyMs?: number): void {
    proxy.successCount += 1;
    proxy.consecutiveFailures = 0;
    proxy.cooldownUntil = undefined;
    proxy.verified = true;
    if (latencyMs !== undefined) proxy.latencyMs = latencyMs;
    proxy.lastCheckedAt = new Date().toISOString();
  }

  public markProxyFailed(proxy: ParsedProxy): void {
    proxy.failureCount += 1;
    proxy.consecutiveFailures += 1;
    proxy.lastCheckedAt = new Date().toISOString();
    proxy.cooldownUntil = Date.now() + this.COOLDOWN_MS * Math.min(proxy.consecutiveFailures, 4);

    // Demote/evict dead free proxies after 3 consecutive failures
    if (proxy.source !== 'manual' && proxy.consecutiveFailures >= 3) {
      this.autoProxies = this.autoProxies.filter((p) => p.key !== proxy.key);
    }
  }

  public getMaskedSampleProxies(limit: number = 20) {
    this.syncManualProxiesFromSettings();
    const now = Date.now();
    const combined = [...this.manualProxies, ...this.autoProxies];
    return combined.slice(0, limit).map((p) => ({
      server: maskProxyUrl(p),
      protocol: p.protocol.replace(':', '').toUpperCase(),
      source: p.source,
      verified: p.verified,
      latency_ms: p.latencyMs,
      country: p.country,
      success_count: p.successCount,
      failure_count: p.failureCount,
      on_cooldown: Boolean(p.cooldownUntil && p.cooldownUntil > now)
    }));
  }

  public getStatusSummary() {
    this.syncManualProxiesFromSettings();
    const cfg = this.getProxySettings();
    const now = Date.now();
    const all = [...this.manualProxies, ...this.autoProxies];
    const verified = all.filter((p) => p.verified);
    const healthy = all.filter((p) => !p.cooldownUntil || p.cooldownUntil <= now);
    const onCooldown = all.length - healthy.length;

    return {
      enabled: cfg.enabled,
      rotation_strategy: cfg.rotationStrategy,
      auto_fetch_enabled: cfg.autoFetchEnabled,
      providers: cfg.providers,
      max_retries: cfg.maxRetries,
      fallback_direct: cfg.fallbackDirect,
      available_providers: BUILTIN_PROXY_PROVIDERS.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        protocol: p.protocol,
        website: p.website,
        last_fetched: this.providerStats[p.id]?.fetched ?? null,
        last_error: this.providerStats[p.id]?.error ?? null
      })),
      pool_summary: {
        total: all.length,
        manual: this.manualProxies.length,
        auto: this.autoProxies.length,
        verified: verified.length,
        healthy: healthy.length,
        on_cooldown: onCooldown,
        last_refreshed_at: this.lastRefreshedAt ? new Date(this.lastRefreshedAt).toISOString() : null
      },
      sample_proxies: this.getMaskedSampleProxies(20)
    };
  }
}

export const proxyManager = new ProxyPoolManager();
