import { db } from '../db/database';
import {
  parseProxyEntry,
  validatePublicUrl,
  maskProxyUrl,
  isDisallowedHost,
  proxyManager
} from '../scraper/proxyManager';

let passed = 0;
let failed = 0;

function assert(condition: boolean, testName: string) {
  if (condition) {
    console.log(`  ✅ PASS: ${testName}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${testName}`);
    failed++;
  }
}

async function runProxyManagerTests() {
  console.log('--- Testing Proxy Manager, Validation & IP Rotation ---');

  // 1. Proxy parsing formats
  const p1 = parseProxyEntry('45.77.12.34:8080', 'manual');
  assert(p1 !== null && p1.server === 'http://45.77.12.34:8080', 'Parses bare ip:port as http://');

  const p2 = parseProxyEntry('socks5://89.38.99.10:1080', 'manual');
  assert(p2 !== null && p2.protocol === 'socks5:' && p2.port === 1080, 'Parses socks5:// proxy');

  const p3 = parseProxyEntry('45.77.12.35:3128:myuser:secretpass', 'manual');
  assert(
    p3 !== null && p3.username === 'myuser' && p3.password === 'secretpass' && p3.server === 'http://45.77.12.35:3128',
    'Parses ip:port:user:pass format'
  );

  // 2. Credential masking
  assert(
    p3 !== null && !maskProxyUrl(p3).includes('secretpass') && maskProxyUrl(p3) === 'http://***@45.77.12.35:3128',
    'maskProxyUrl hides proxy credentials'
  );

  // 3. Disallowed hosts & SSRF guards
  assert(isDisallowedHost('127.0.0.1') === true, 'Blocks loopback 127.0.0.1');
  assert(isDisallowedHost('localhost') === true, 'Blocks localhost');
  assert(isDisallowedHost('169.254.169.254') === true, 'Blocks link-local metadata IP');
  assert(isDisallowedHost('10.0.0.5') === true, 'Blocks RFC1918 10.x.x.x');
  assert(isDisallowedHost('192.168.1.10') === true, 'Blocks RFC1918 192.168.x.x');
  assert(isDisallowedHost('172.16.5.4') === true, 'Blocks RFC1918 172.16.x.x');
  assert(isDisallowedHost('8.8.8.8') === false, 'Allows public IP');

  assert(parseProxyEntry('http://127.0.0.1:8080') === null, 'Rejects loopback proxy entry');
  assert(parseProxyEntry('http://169.254.169.254:80') === null, 'Rejects cloud metadata proxy entry');
  assert(parseProxyEntry('file:///etc/passwd') === null, 'Rejects non-proxy protocol');

  let rejectedInternalUrl = false;
  try {
    validatePublicUrl('http://127.0.0.1:3000/api/settings');
  } catch {
    rejectedInternalUrl = true;
  }
  assert(rejectedInternalUrl, 'validatePublicUrl rejects loopback target URL');

  let acceptedPublicUrl = false;
  try {
    const u = validatePublicUrl('https://ahanmelal.com/steel-sheet/steel-black-sheet-price');
    acceptedPublicUrl = u.hostname === 'ahanmelal.com';
  } catch {
    acceptedPublicUrl = false;
  }
  assert(acceptedPublicUrl, 'validatePublicUrl accepts valid public HTTPS URL');

  // 4. Site proxy_mode precedence
  const schema = db.getSchema();
  schema.global_settings.proxy_enabled = false;
  assert(proxyManager.shouldUseProxyForSite({ proxy_mode: 'INHERIT' }) === false, 'INHERIT follows global false');
  assert(proxyManager.shouldUseProxyForSite({ proxy_mode: 'ALWAYS' }) === true, 'ALWAYS overrides global false');
  schema.global_settings.proxy_enabled = true;
  assert(proxyManager.shouldUseProxyForSite({ proxy_mode: 'INHERIT' }) === true, 'INHERIT follows global true');
  assert(proxyManager.shouldUseProxyForSite({ proxy_mode: 'NEVER' }) === false, 'NEVER overrides global true');

  // 5. Round-robin IP rotation across consecutive requests + cooldown on failure
  schema.global_settings.proxy_auto_fetch_enabled = false;
  schema.global_settings.proxy_rotation_strategy = 'ROUND_ROBIN';
  schema.global_settings.proxy_custom_list = [
    'http://45.77.10.1:8080',
    'http://45.77.10.2:8080',
    'http://45.77.10.3:8080'
  ].join('\n');
  proxyManager.syncManualProxiesFromSettings();

  const firstPick = await proxyManager.acquireProxiesForAttempt(1);
  const secondPick = await proxyManager.acquireProxiesForAttempt(1);
  const thirdPick = await proxyManager.acquireProxiesForAttempt(1);

  assert(
    firstPick[0]?.host !== secondPick[0]?.host && secondPick[0]?.host !== thirdPick[0]?.host,
    'ROUND_ROBIN rotates to a different proxy IP on each consecutive page load'
  );

  // Mark one proxy failed and ensure it is placed on cooldown and skipped
  proxyManager.markProxyFailed(firstPick[0]);
  const afterFail = await proxyManager.acquireProxiesForAttempt(3);
  assert(
    !afterFail.some((p) => p.key === firstPick[0].key) && afterFail.length === 2,
    'Failed proxy is placed on cooldown and skipped on subsequent attempts'
  );

  console.log(`\n🎉 Proxy Manager Tests: ${passed} Passed, ${failed} Failed\n`);
  if (failed > 0) throw new Error(`${failed} tests failed!`);
}

runProxyManagerTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
