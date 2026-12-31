// Headless screenshot helper.
// usage: node tools/shot.cjs <url> <out.png> [width] [height] [waitMs] [jsToEval]
const { chromium } = require('playwright');
(async () => {
const [url, out, w = '1280', h = '720', wait = '4000', js = ''] = process.argv.slice(2);
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});
// TOUCH=1 emulates a touch device (mobile layout / on-screen controls)
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1, hasTouch: !!process.env.TOUCH, isMobile: !!process.env.TOUCH });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction('window.__ready === true', null, { timeout: 180000 }).catch(() => logs.push('[shot] __ready timeout'));
if (js) await page.evaluate(js).catch((e) => logs.push('[eval] ' + e.message));
await page.waitForTimeout(+wait);
await page.waitForFunction('window.__done !== false', null, { timeout: 240000 }).catch(() => logs.push('[shot] __done timeout'));
const stats = await page.evaluate('window.__stats ? JSON.stringify(window.__stats()) : ""').catch(() => '');
await page.screenshot({ path: out, timeout: 240000 });
await browser.close();
if (stats) console.log('stats', stats);
console.log(logs.slice(0, 30).join('\n') || 'no console errors');
})();
