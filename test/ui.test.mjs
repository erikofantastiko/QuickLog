// QuickLog — browser regression tests (Playwright + headless Chromium, no npm deps in the repo).
//
// WHAT: drives the real index.html/app.js through a local static server and checks the sizer
// end to end: cross-rate sizing (Kraken ticker MOCKED via page.route — deterministic, no
// network), fallback when Kraken fails, manual rate, R targets, the hidden-by-default 2-stop
// plan, the MT5 check, persistence across reload, and that "Copy for Sheet" stays
// byte-identical to the pre-change output.
//
// Needs Playwright importable (`npm i -g playwright` or local). Chromium: PLAYWRIGHT_BROWSERS_PATH
// or a normal Playwright install. Missing Playwright is a FAILURE (exit 1), never a silent pass.
//
// Run: node test/ui.test.mjs   (exit 0 = all pass, exit 1 = any fail)

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, normalize, extname } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

function loadPlaywright() {
  try { return require('playwright'); } catch { /* fall through to global */ }
  try { return require(join(execSync('npm root -g').toString().trim(), 'playwright')); } catch { return null; }
}
const pw = loadPlaywright();
if (!pw) {
  console.error('FAIL: playwright not found — install with `npm i -g playwright` (then `npx playwright install chromium`).');
  process.exit(1);
}

/* ---------- static server over the repo root ---------- */

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = normalize(join(ROOT, p));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

/* ---------- assertion harness (same shape as sizing.test.mjs) ---------- */

let pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) pass++;
  else { fail++; process.exitCode = 1; console.error('FAIL: ' + msg); }
}
function eq(actual, expected, msg) { ok(actual === expected, msg + ` (got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)})`); }

/* ---------- browser + Kraken mock ---------- */

const browser = await pw.chromium.launch();
// Kraken behaviour per test: { EUR: 1.17, GBP: 1.30 } → ticker answers; 'fail' → HTTP 500.
let kraken = {};
let krakenCalls = [];

async function newPage() {
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  await ctx.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(BASE)) return route.continue();
    if (url.startsWith('https://api.kraken.com/0/public/Ticker')) {
      const pair = new URL(url).searchParams.get('pair') || '';
      krakenCalls.push(pair);
      if (kraken === 'fail') return route.fulfill({ status: 500, body: 'down' });
      const base = pair.slice(0, 3), v = kraken[base];
      if (v == null) return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ error: ['EQuery:Unknown asset pair'] }) });
      const key = 'Z' + base + 'ZUSD';
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ error: [], result: { [key]: { c: [String(v), '1.0'] } } }) });
    }
    return route.abort(); // TradingView, fonts, anything external: off for determinism
  });
  // Capture "Copy for Sheet" text instead of touching the real clipboard.
  await ctx.addInitScript(() => {
    window.__copied = null;
    Object.defineProperty(navigator, 'clipboard', { configurable: true,
      value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } } });
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => ok(false, 'page error: ' + e.message));
  return { ctx, page };
}

const vol = (page) => page.locator('.sz-vol').textContent().catch(() => null);
const szText = (page) => page.locator('#szOut').innerText();

async function setSizer(page, { inst, risk = '1.00', entry, sl, tp = '' }) {
  await page.selectOption('#brk', 'ftmo');
  await page.selectOption('#inst', inst);
  await page.selectOption('#accPreset', '100000');
  await page.selectOption('#szRisk', risk);
  await page.fill('#szEntry', entry);
  await page.fill('#szSL', sl);
  await page.fill('#szTP', tp);
}

// Captured from main (before this change) with the exact inputs + pinned clock of test 5.
const SHEET_BASELINE = '\t16/10/2026 10:30\tEURUSD\t\t1.08500\t\t1.08300\t1.08900\t5\t0.25%\t\t\t\t\t\t\tLong\tLondon\t\tAsia Range – clean retest\t\t\t';

/* =================== TESTS =================== */

// 1. GBP/JPY with GBPUSD 1.30 from Kraken ⇒ 1.50 lots (old approximation: 1.95).
{
  kraken = { EUR: 1.17, GBP: 1.30 }; krakenCalls = [];
  const { ctx, page } = await newPage();
  await page.goto(BASE);
  await setSizer(page, { inst: 'GBP/JPY', entry: '195.00', sl: '194.00' });
  await page.waitForFunction(() => document.getElementById('fxRate').value !== '');
  ok(krakenCalls.includes('GBPUSD'), 'GBP/JPY fetches GBPUSD from Kraken');
  eq(await page.inputValue('#fxRate'), '1.3', 'fxRate field shows Kraken GBPUSD');
  ok(await page.isVisible('#fxRateWrap'), 'rate field visible for a cross');
  eq(await page.textContent('#fxRateLabel'), 'GBP→USD rate', 'rate label names GBP→USD');
  eq(await page.inputValue('#cv'), '666.66666667', 'GBP/JPY cv = 100000/195 × 1.30 (full precision)');
  eq(await vol(page), '1.50', 'GBP/JPY sizes to 1.50 lots');
  ok((await page.textContent('#fxRateHint')).includes('Kraken'), 'rate hint names Kraken as source');

  // 1b. Switching to EUR/JPY must use EURUSD, never the GBP rate.
  await page.selectOption('#inst', 'EUR/JPY');
  await page.fill('#szEntry', '170.00'); await page.fill('#szSL', '169.00');
  await page.waitForFunction(() => document.getElementById('fxRate').value === '1.17');
  eq(await page.inputValue('#cv'), '688.23529412', 'EUR/JPY cv = 100000/170 × 1.17');
  eq(await vol(page), '1.45', 'EUR/JPY sizes to 1.45 lots');

  // 1c. Non-cross pairs hide the rate field and keep their cv rule.
  await page.selectOption('#inst', 'USD/JPY');
  await page.fill('#szEntry', '150.000'); await page.fill('#szSL', '149.000');
  ok(!(await page.isVisible('#fxRateWrap')), 'rate field hidden for USD/JPY');
  eq(await page.inputValue('#cv'), '666.66666667', 'USD/JPY cv = 100000/150 (full precision)');
  eq(await vol(page), '1.50', 'USD/JPY 150→149, 1 % ⇒ 1.50 lots (was 1.49 with cv rounded to 666.67)');
  await page.selectOption('#inst', 'EUR/USD');
  ok(!(await page.isVisible('#fxRateWrap')), 'rate field hidden for EUR/USD');
  eq(await page.inputValue('#cv'), '100000', 'EUR/USD cv static 100000');
  await ctx.close();
}

// 2. Kraken down ⇒ no size (never the over-sizing approximation), clear message; manual rate fixes it.
{
  kraken = 'fail'; krakenCalls = [];
  const { ctx, page } = await newPage();
  await page.goto(BASE);
  await setSizer(page, { inst: 'GBP/JPY', entry: '195.00', sl: '194.00' });
  await page.waitForFunction(() => /unavailable/.test(document.getElementById('fxRateHint').textContent));
  eq(await page.inputValue('#cv'), '', 'Kraken down ⇒ cv empty');
  eq(await page.locator('.sz-vol').count(), 0, 'Kraken down ⇒ no lot size shown');
  ok((await szText(page)).includes('GBP→USD rate'), 'Kraken down ⇒ message asks for the GBP→USD rate');
  await page.fill('#fxRate', '1.30');
  eq(await vol(page), '1.50', 'manual GBPUSD 1.30 ⇒ 1.50 lots');
  ok((await page.textContent('#fxRateHint')).includes('manual'), 'hint marks the rate as manual');

  // 2b. Persistence: reload keeps the manual rate (and does not re-fetch over it).
  krakenCalls = [];
  await page.reload();
  eq(await page.inputValue('#fxRate'), '1.30', 'manual rate survives reload');
  eq(await vol(page), '1.50', 'size survives reload');
  ok(!krakenCalls.includes('GBPUSD'), 'manual rate is not overwritten by a re-fetch');
  await ctx.close();
}

// 3. R targets visible by default; 2-stop hidden by default, toggles, persists.
{
  kraken = {};
  const { ctx, page } = await newPage();
  await page.goto(BASE);
  await setSizer(page, { inst: 'EUR/USD', entry: '1.08500', sl: '1.08300' });
  eq(await vol(page), '5.00', 'EUR/USD 1.08500/1.08300, 1 % ⇒ 5.00 lots');
  ok(await page.isVisible('#szRTargets'), 'R targets shown by default');
  const rows = await page.locator('#szRTargets tbody tr').allInnerTexts();
  eq(rows.length, 5, 'five R target rows');
  ok(rows[0].includes('1.08700') && rows[0].includes('+$1,000'), '1R long ⇒ 1.08700, +$1,000');
  ok(rows[4].includes('1.10500') && rows[4].includes('+$10,000'), '10R long ⇒ 1.10500, +$10,000');
  eq(await page.locator('#szTwoStop').count(), 0, '2-stop plan off by default');
  ok(await page.isVisible('#stopSingle') && await page.isVisible('#stopTwo'), 'Stops switch (Single | 2-Stop) is visible');
  eq(await page.getAttribute('#stopSingle', 'aria-pressed'), 'true', 'Single stop is the default');

  await page.click('#stopTwo');
  ok(await page.isVisible('#szTwoStop'), '2-Stop switch turns the plan on');
  eq(await page.getAttribute('#stopTwo', 'aria-pressed'), 'true', '2-Stop button shows as active');
  const ts = await page.locator('#szTwoStop tbody tr').allInnerTexts();
  ok(ts[0].includes('1.08400') && ts[0].includes('2.50') && ts[0].includes('$250'), 'stop 1: 1.08400, 2.50 lots, −$250');
  ok(ts[1].includes('1.08300') && ts[1].includes('2.50') && ts[1].includes('$500'), 'stop 2: 1.08300, 2.50 lots, −$500');
  ok(ts[2].includes('$750') && ts[2].includes('0.75R'), 'total −$750 = 0.75R');
  eq(await vol(page), '5.00', 'turning the 2-stop plan on does not change the size');

  await page.reload();
  ok(await page.isVisible('#szTwoStop'), '2-Stop on survives reload');
  eq(await page.getAttribute('#stopTwo', 'aria-pressed'), 'true', '2-Stop button still active after reload');
  await page.click('#stopSingle');
  eq(await page.locator('#szTwoStop').count(), 0, 'Single stop switch turns the plan off');
  await page.click('[data-act="rtargets"]');
  await page.reload();
  eq(await page.locator('#szTwoStop').count(), 0, '2-Stop off survives reload');
  eq(await page.getAttribute('#stopSingle', 'aria-pressed'), 'true', 'Single stop still active after reload');
  eq(await page.locator('#szRTargets').count(), 0, 'R targets collapsed state survives reload');

  // 3a. Switch works both ways repeatedly.
  await page.click('#stopTwo'); await page.click('#stopSingle'); await page.click('#stopTwo');
  ok(await page.isVisible('#szTwoStop'), 'toggle on/off/on ends on');
  await page.click('#stopSingle');

  // 3b. Short: targets below entry.
  await page.click('[data-act="rtargets"]');
  await setSizer(page, { inst: 'EUR/USD', entry: '1.08500', sl: '1.08700' });
  const sr = await page.locator('#szRTargets tbody tr').allInnerTexts();
  ok(sr[1].includes('1.08100'), '2R short ⇒ 1.08100 (below entry)');
  await ctx.close();
}

// 4. MT5 check: match ⇒ verified (persisted, shown in hint); mismatch ⇒ warning + "Use MT5 value".
{
  kraken = {};
  const { ctx, page } = await newPage();
  await page.goto(BASE);
  await setSizer(page, { inst: 'EUR/USD', entry: '1.08500', sl: '1.08300' });
  ok((await page.textContent('#mt5Badge')).includes('MT5 verified 2026-10-16'), 'EUR/USD verified from the preset (real MT5 screenshot)');

  await page.selectOption('#inst', 'US100 (NDX)');
  ok((await page.textContent('#mt5Badge')).includes('MT5 verified 2026-10-16'), 'US100 verified from the preset');

  // Local check path on an instrument not verified in code (GBP/USD, FX lot 100 000).
  await page.selectOption('#inst', 'GBP/USD');
  await page.fill('#szEntry', '1.30000'); await page.fill('#szSL', '1.29800');
  ok(!(await page.textContent('#mt5Badge')).includes('MT5 verified'), 'GBP/USD not verified before the check');
  ok(!(await page.isVisible('#mt5Wrap')), 'MT5 check collapsed by default');
  await page.click('#mt5Toggle');
  await page.fill('#mt5Cs', '100 000 GBP');
  await page.fill('#mt5Ccy', 'usd');
  eq(await page.inputValue('#mt5Ccy'), 'USD', 'profit currency is upper-cased');
  ok((await page.textContent('#mt5Out')).includes('Matches MT5'), 'GBP/USD contract size 100 000 / USD ⇒ matches');
  ok((await page.textContent('#mt5Badge')).includes('MT5 verified'), 'GBP/USD hint shows MT5 verified');
  await page.reload();
  ok((await page.textContent('#mt5Badge')).includes('MT5 verified'), 'verified mark survives reload');

  // Stale inputs must not verify the next instrument.
  await page.click('#mt5Toggle');
  await page.fill('#mt5Cs', '1');
  await page.selectOption('#inst', 'AUD/USD');
  eq(await page.inputValue('#mt5Cs'), '', 'instrument change clears MT5 contract size');
  ok(!(await page.textContent('#mt5Badge')).includes('MT5 verified'), 'AUD/USD not verified by stale inputs');

  // Mismatch path: XAU preset 100 oz, MT5 says 10.
  await page.selectOption('#inst', 'XAU/USD');
  await page.fill('#mt5Cs', '10');
  ok(!(await page.textContent('#mt5Out')).includes('MT5 10'), 'mismatch not shown while still typing');
  await page.waitForFunction(() => document.getElementById('mt5Out').textContent.includes('MT5 10'));
  const out = await page.textContent('#mt5Out');
  ok(out.includes('MT5 10') && out.includes('QuickLog 100'), 'XAU contract size mismatch is spelled out');
  await page.click('#mt5Use');
  eq(await page.inputValue('#cv'), '10', '"Use MT5 value" writes cv 10');
  ok((await page.textContent('#mt5Out')).includes('manual override'), 'confirms cv is now a manual override');

  // FX: wrong profit currency is flagged, no cv button (cv is derived for FX).
  await page.selectOption('#inst', 'USD/JPY');
  await page.fill('#mt5Cs', '100000');
  await page.fill('#mt5Ccy', 'USD');
  await page.locator('#mt5Ccy').blur();
  const fx = await page.textContent('#mt5Out');
  ok(fx.includes('Profit currency') && fx.includes('QuickLog JPY'), 'USD/JPY profit currency mismatch flagged');
  eq(await page.locator('#mt5Use').count(), 0, 'no "Use MT5 value" for FX pairs');
  await ctx.close();
}

// 4b. ETH/USD: cv 10 (FTMO contract size), max-volume warning above 5 lots.
{
  kraken = {};
  const { ctx, page } = await newPage();
  await page.goto(BASE);
  await setSizer(page, { inst: 'ETH/USD', entry: '2450', sl: '2400' });
  eq(await page.inputValue('#cv'), '10', 'ETH/USD cv field = 10');
  eq(await vol(page), '2.00', 'ETH/USD 2450→2400, 1 % ⇒ 2.00 lots');
  ok(!(await szText(page)).includes('max volume'), 'no max-volume warning at 2.00 lots');
  await page.fill('#szSL', '2440');
  eq(await vol(page), '10.00', 'ETH/USD 10-point stop ⇒ 10.00 lots');
  ok((await szText(page)).includes('Above MT5 max volume (5'), 'warns above MT5 max 5 lots');
  await ctx.close();
}

// 5. "Copy for Sheet" stays byte-identical to the pre-change output (baseline captured on main
//    with the same inputs and the clock pinned).
{
  kraken = {};
  const { ctx, page } = await newPage();
  await page.clock.setFixedTime(new Date('2026-10-16T10:30:00'));
  await page.goto(BASE);
  await page.click('#tab-log');
  await page.fill('#ast', 'EURUSD');
  await page.fill('#ent', '1.08500');
  await page.fill('#slo', '1.08300');
  await page.fill('#tpr', '1.08900');
  await page.fill('#vol', '5');
  await page.fill('#nte', 'clean retest');
  await page.click('#cpb');
  await page.waitForFunction(() => window.__copied !== null);
  const copied = await page.evaluate(() => window.__copied);
  const cols = copied.split('\t');
  eq(cols.length, 23, 'live sheet row has 23 columns');
  for (const L of ['M', 'N', 'O', 'P']) eq(cols[L.charCodeAt(0) - 65], '', `formula column ${L} stays empty`);
  eq(copied, SHEET_BASELINE, 'Copy for Sheet output byte-identical to baseline');
  await ctx.close();
}

// 6. UI language: everything the user sees is English. Scans visible text, placeholders,
//    labels and the trade-card preview on both tabs (MT5 check open, a result filled in),
//    plus every non-comment string literal in app.js (toasts, warnings, dialogs).
{
  const GERMAN = /[äöüÄÖÜß]|\b(Ergebnis|Emotionen|Alles|Bild|kopiert|Metalle|leere|Felder|einfügen|Kontraktgröße)\b/;
  kraken = { EUR: 1.17 };
  const { ctx, page } = await newPage();
  await page.goto(BASE);
  await setSizer(page, { inst: 'EUR/JPY', entry: '170.00', sl: '169.00' });
  await page.click('#stopTwo');
  await page.click('#mt5Toggle');
  const uiText = async () => page.evaluate(() => {
    const parts = [document.title, document.body.innerText];
    document.querySelectorAll('[placeholder],[aria-label],[title]').forEach((e) =>
      parts.push(e.getAttribute('placeholder') || '', e.getAttribute('aria-label') || '', e.getAttribute('title') || ''));
    document.querySelectorAll('option').forEach((o) => parts.push(o.textContent));
    return parts.join('\n');
  });
  let txt = await uiText();
  let hit = txt.match(GERMAN);
  ok(!hit, 'Position Sizer UI is English' + (hit ? ` (found "${hit[0]}")` : ''));
  await page.click('#tab-log');
  await page.fill('#ast', 'EURUSD');
  await page.fill('#exi', '1.09');
  await page.selectOption('#res', 'Win');
  txt = await uiText();
  hit = txt.match(GERMAN);
  ok(!hit, 'Trade Log UI incl. card preview is English' + (hit ? ` (found "${hit[0]}")` : ''));
  ok((await page.textContent('#prv')).includes('Result'), 'trade card labels the result cell "Result"');
  eq(await page.textContent('label[for="res"]'), 'Result', 'Log label "Result"');
  eq(await page.textContent('label[for="emo"]'), 'Emotions', 'Log label "Emotions"');
  await ctx.close();

  const src = (await readFile(join(ROOT, 'app.js'), 'utf8'))
    .replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/^\s*\/\/.*$/, '').replace(/\s\/\/.*$/, '')).join('\n');
  const lits = src.match(/'(?:[^'\\\n]|\\.)*'/g) || [];
  const bad = lits.filter((l) => GERMAN.test(l));
  eq(bad.length, 0, 'no German string literals in app.js' + (bad.length ? ` (${bad.slice(0, 3).join(', ')})` : ''));
}

// 7. Partial split: default on, two order lines with own Copy buttons, total unchanged,
//    too-small warning, toggle persists, Send to Trade Log = total volume + management text.
{
  kraken = {};
  const { ctx, page } = await newPage();
  await page.goto(BASE);
  await setSizer(page, { inst: 'EUR/USD', risk: '0.25', entry: '1.085', sl: '1.082', tp: '1.095' });
  eq(await page.getAttribute('#splitTwo', 'aria-pressed'), 'true', 'Split for partials is on by default');
  eq(await page.inputValue('#szSplitPct'), '50', 'Split % defaults to 50');
  eq(await vol(page), '0.83', 'total stays 0.83 with the split on');
  const ord = await page.locator('#szSplit .sz-ord').evaluateAll((els) => els.map((e) => e.dataset.line));
  eq(ord.length, 2, 'two order lines');
  eq(ord[0], 'Order 1 · BUY 0.42 lots · Entry 1.08500 · SL 1.08200 · TP 1.09100', 'order 1: 0.42, TP1 at 2R, 5 digits');
  eq(ord[1], 'Order 2 · BUY 0.41 lots · Entry 1.08500 · SL 1.08200 · TP 1.09500', 'order 2: 0.41, TP2 = target');
  eq(await page.locator('#szSplit [data-act="copyorder"]').count(), 2, 'one Copy button per order');
  await page.locator('#szSplit [data-act="copyorder"]').nth(1).click();
  eq(await page.evaluate(() => window.__copied), ord[1], 'Copy on order 2 copies exactly its line');

  // Short + JPY digits.
  await setSizer(page, { inst: 'USD/JPY', risk: '0.25', entry: '150', sl: '151', tp: '146' });
  const jp = await page.locator('#szSplit .sz-ord').evaluateAll((els) => els.map((e) => e.dataset.line));
  ok(jp[0].includes('SELL') && jp[0].includes('TP 148.000') && jp[0].includes('SL 151.000'), 'short TP1 = 148.000 (3 digits)');

  // Too small: 2 × min lot not reached.
  await setSizer(page, { inst: 'US100 (NDX)', risk: '0.25', entry: '20150', sl: '17650', tp: '' });
  await page.selectOption('#accPreset', '10000');
  eq(await vol(page), '0.01', 'US100 10k, 0.25 %, 2500-pt stop ⇒ 0.01 lots');
  ok(await page.isVisible('#szSplitWarn'), 'split-not-possible warning shown');
  ok((await page.textContent('#szSplitWarn')).includes('one order without partials'), 'warning text');
  eq(await page.locator('#szSplit .sz-ord').count(), 1, 'only one order line when the split is not possible');

  // Toggle off + persistence.
  await setSizer(page, { inst: 'EUR/USD', risk: '0.25', entry: '1.085', sl: '1.082', tp: '1.095' });
  await page.click('#splitOne');
  eq(await page.locator('#szSplit').count(), 0, 'One order hides the split');
  ok(!(await page.isVisible('#szSplitPct')), 'Split % hidden when off');
  await page.reload();
  eq(await page.locator('#szSplit').count(), 0, 'split off survives reload');
  await page.click('#splitTwo');
  await page.fill('#szSplitPct', '60');
  await page.reload();
  eq(await page.inputValue('#szSplitPct'), '60', 'Split % survives reload');
  const s60 = await page.locator('#szSplit .sz-ord').evaluateAll((els) => els.map((e) => e.dataset.line));
  ok(s60[0].includes(' 0.50 lots') && s60[1].includes(' 0.33 lots'), '60 % of 0.83 ⇒ 0.50 / 0.33 (remainder on order 1)');

  // Partial at (R): 1.5R moves TP1, persists, and lands in the management text.
  eq(await page.inputValue('#szSplitR'), '2', 'Partial at (R) defaults to 2');
  await page.fill('#szSplitR', '1.5');
  const r15 = await page.locator('#szSplit .sz-ord').evaluateAll((els) => els.map((e) => e.dataset.line));
  ok(r15[0].endsWith('TP 1.08950'), 'partial at 1.5R ⇒ TP1 1.08950');
  ok((await szText(page)).includes('TP1 AT 1.5R') || (await szText(page)).toLowerCase().includes('tp1 at 1.5r'), 'order 1 labelled TP1 at 1.5R');
  await page.reload();
  eq(await page.inputValue('#szSplitR'), '1.5', 'Partial at (R) survives reload');
  await page.fill('#szSplitR', '0');
  ok((await page.textContent('#szSplitWarn')).includes('Partial at R must be above 0'), 'R 0 ⇒ warning');
  await page.fill('#szSplitR', '2');

  // Send to Trade Log.
  await page.fill('#szSplitPct', '50');
  await page.click('#toLogBtn');
  eq(await page.inputValue('#vol'), '0.83', 'Trade Log gets the total volume');
  eq(await page.inputValue('#mgmt'), 'Split 50/50: TP1 2R, TP2 target, BE at 1R', 'Trade Management prefilled');
  await ctx.close();
}

/* =================== SUMMARY =================== */

await browser.close();
server.close();
const total = pass + fail;
if (fail === 0) console.log(`PASS ${pass}/${total}`);
else console.log(`FAIL ${pass}/${total} passed (${fail} failed)`);
