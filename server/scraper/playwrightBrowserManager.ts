// Shared Playwright Headless Browser Manager (with per-context Proxy Rotation support)
import { chromium, Browser, BrowserContext, BrowserContextOptions } from 'playwright';
import { getRotatingUserAgent } from './proxyManager';

let directBrowserInstance: Browser | null = null;
let directLaunchPromise: Promise<Browser> | null = null;

let proxiedBrowserInstance: Browser | null = null;
let proxiedLaunchPromise: Promise<Browser> | null = null;

async function launchChromiumBrowser(usePerContextProxy: boolean): Promise<Browser> {
  const launchArgs = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--disable-extensions',
    '--disable-blink-features=AutomationControlled'
  ];
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;
  const launchOptions: any = {
    headless: true,
    args: launchArgs,
    executablePath
  };

  if (usePerContextProxy) {
    // Enables per-context proxy overrides across Linux, macOS, and Windows
    launchOptions.proxy = { server: 'http://per-context' };
  }

  const clearRefs = () => {
    if (usePerContextProxy) {
      proxiedBrowserInstance = null;
      proxiedLaunchPromise = null;
    } else {
      directBrowserInstance = null;
      directLaunchPromise = null;
    }
  };

  try {
    const browser = await chromium.launch(launchOptions);
    browser.on('disconnected', () => {
      console.warn(`Playwright ${usePerContextProxy ? 'proxied' : 'direct'} browser disconnected; clearing instance`);
      clearRefs();
    });
    return browser;
  } catch (err: any) {
    const errMsg = err?.message || '';
    const isMissingExecutable =
      errMsg.includes("Executable doesn't exist") ||
      errMsg.includes('Please run the following command') ||
      errMsg.includes('playwright install');

    if (isMissingExecutable) {
      console.warn('Playwright Chromium executable not found. Attempting non-blocking installation...');
      try {
        const { spawn } = await import('child_process');
        await new Promise<void>((resolve, reject) => {
          const child = spawn('npx', ['playwright', 'install', 'chromium'], {
            stdio: 'inherit',
            shell: false
          });
          child.on('error', reject);
          child.on('close', (code) => {
            if (code === 0) resolve();
            else reject(new Error(`playwright install exited with code ${code}`));
          });
        });
        console.log('Playwright Chromium installed successfully. Retrying browser launch...');

        const browser = await chromium.launch(launchOptions);
        browser.on('disconnected', () => {
          console.warn(`Playwright ${usePerContextProxy ? 'proxied' : 'direct'} browser disconnected; clearing instance`);
          clearRefs();
        });
        return browser;
      } catch (installErr: any) {
        console.error('Failed to auto-install Playwright Chromium:', installErr);
      }
    }

    console.error('Failed to launch Playwright Chromium browser:', err);
    clearRefs();
    throw err;
  }
}

export async function getPlaywrightBrowser(usePerContextProxy: boolean = false): Promise<Browser> {
  if (usePerContextProxy) {
    if (proxiedBrowserInstance && proxiedBrowserInstance.isConnected()) {
      return proxiedBrowserInstance;
    }
    if (proxiedLaunchPromise) {
      return proxiedLaunchPromise;
    }
    proxiedLaunchPromise = launchChromiumBrowser(true).then((b) => {
      proxiedBrowserInstance = b;
      return b;
    });
    return proxiedLaunchPromise;
  }

  if (directBrowserInstance && directBrowserInstance.isConnected()) {
    return directBrowserInstance;
  }
  if (directLaunchPromise) {
    return directLaunchPromise;
  }
  directLaunchPromise = launchChromiumBrowser(false).then((b) => {
    directBrowserInstance = b;
    return b;
  });
  return directLaunchPromise;
}

export async function createPlaywrightContext(options?: BrowserContextOptions): Promise<BrowserContext> {
  const hasProxy = Boolean(options?.proxy);
  const browser = await getPlaywrightBrowser(hasProxy);
  const context = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    locale: 'fa-IR',
    timezoneId: 'Asia/Tehran',
    userAgent: options?.userAgent || getRotatingUserAgent(),
    extraHTTPHeaders: {
      'Accept-Language': 'fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7',
      ...(options?.extraHTTPHeaders || {})
    },
    ...options
  });

  // Reduce automated browser fingerprint signals
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
  });

  return context;
}

export async function closePlaywrightBrowser(): Promise<void> {
  const tasks: Promise<void>[] = [];
  if (directBrowserInstance) {
    tasks.push(
      directBrowserInstance.close().catch(() => {}).finally(() => {
        directBrowserInstance = null;
        directLaunchPromise = null;
      })
    );
  }
  if (proxiedBrowserInstance) {
    tasks.push(
      proxiedBrowserInstance.close().catch(() => {}).finally(() => {
        proxiedBrowserInstance = null;
        proxiedLaunchPromise = null;
      })
    );
  }
  await Promise.all(tasks);
}

// Clean shutdown hook
process.on('beforeExit', () => {
  if (directBrowserInstance) {
    directBrowserInstance.close().catch(() => {});
  }
  if (proxiedBrowserInstance) {
    proxiedBrowserInstance.close().catch(() => {});
  }
});
