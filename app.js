(function(){
'use strict';

/* ============================================================
   QuickLog — Position Sizer + Trade Log
   Single-file app. Sections: Constants · State · Utils ·
   Sizer · Log card · Log actions · Chart · Persistence · Wiring
   ============================================================ */

var $ = function(id){ return document.getElementById(id); };

// Release version. Shown in the footer and passed to the service worker as
// './sw.js?v=…' — bumping it here is the ONE place that rolls the offline cache.
var APP_VERSION = '1.3.0';

/* ---------- Constants ---------- */

// Instrument presets per broker.
// cv = account-currency (ACCOUNT_CCY) value per 1.0 price move, per lot.
// For FX, base/quote drive the cv rule (see contractValueFor): quote===ACCOUNT_CCY → cv is
// the static notional (exact); otherwise cv = FX_LOT/entry — exact when base===ACCOUNT_CCY
// (USD is the base, e.g. USD/JPY, USD/CAD), a flagged cross-rate approximation otherwise.
// dp = price digits as MT5 quotes the symbol (FX 5, JPY 3, indices/XAU/BTC/ETH 2, XAG 3).
// ASSUMPTION (standard FTMO MT5 quoting, not screenshot-verified); display only, used for
// the partial-split prices. Presets without dp fall back to the decimals typed in Entry.
var PRESETS = {
  ftmo:[
    // mt5: FTMO MT5 screenshot 2026-10-16 — EURUSD Kontraktgröße 100 000 EUR, Profit USD, step 0.01, max 50.
    {s:'EUR/USD',dp:5,base:'EUR',quote:'USD',cv:100000,unit:'lots',step:0.01,hint:'1 lot = 100,000 units',max:50,band:[0.5,2],maxLev:100,tv:'OANDA:EURUSD',mt5:'2026-10-16'},
    {s:'GBP/USD',dp:5,base:'GBP',quote:'USD',cv:100000,unit:'lots',step:0.01,hint:'1 lot = 100,000 units',band:[0.6,2.5],maxLev:100,tv:'OANDA:GBPUSD'},
    {s:'USD/JPY',dp:3,base:'USD',quote:'JPY',cv:100000,unit:'lots',step:0.01,hint:'1 lot = 100,000 units (÷ JPY price)',band:[50,300],maxLev:100,tv:'OANDA:USDJPY'},
    {s:'EUR/JPY',dp:3,base:'EUR',quote:'JPY',cv:100000,unit:'lots',step:0.01,hint:'1 lot = 100,000 units (÷ JPY price)',band:[50,300],maxLev:100,tv:'OANDA:EURJPY'},
    {s:'GBP/JPY',dp:3,base:'GBP',quote:'JPY',cv:100000,unit:'lots',step:0.01,hint:'1 lot = 100,000 units (÷ JPY price)',band:[80,400],maxLev:100,tv:'OANDA:GBPJPY'},
    {s:'EUR/GBP',dp:5,base:'EUR',quote:'GBP',cv:100000,unit:'lots',step:0.01,hint:'1 lot = 100,000 units',band:[0.5,1.5],maxLev:100,tv:'OANDA:EURGBP'},
    {s:'AUD/USD',dp:5,base:'AUD',quote:'USD',cv:100000,unit:'lots',step:0.01,hint:'1 lot = 100,000 units',band:[0.3,1.5],maxLev:100,tv:'OANDA:AUDUSD'},
    {s:'USD/CAD',dp:5,base:'USD',quote:'CAD',cv:100000,unit:'lots',step:0.01,hint:'1 lot = 100,000 units (÷ CAD price)',band:[0.8,2],maxLev:100,tv:'OANDA:USDCAD'},
    // mt5: FTMO MT5 screenshot 2026-10-16 — US100.cash Kontraktgröße 1, Profit USD, step 0.01, commission 0.
    {s:'US100 (NDX)',dp:2,cv:1,unit:'lots',step:0.01,max:1000,hint:'$1 / point / lot',band:[2000,100000],maxLev:50,tv:'OANDA:NAS100USD',mt5:'2026-10-16'},
    // mt5: FTMO MT5 screenshot 2026-10-16 — US500.cash Kontraktgröße 1, Profit USD, step 0.01, max 1000.
    {s:'US500 (SPX)',dp:2,cv:1,unit:'lots',step:0.01,max:1000,hint:'$1 / point / lot',band:[1000,30000],maxLev:50,tv:'OANDA:SPX500USD',mt5:'2026-10-16'},
    // mt5: FTMO MT5 screenshot 2026-10-16 — XAUUSD Kontraktgröße 100, Profit USD.
    {s:'XAU/USD',dp:2,cv:100,unit:'lots',step:0.01,hint:'1 lot = 100 oz → $100 / $1 move',band:[500,20000],maxLev:50,tv:'OANDA:XAUUSD',mt5:'2026-10-16'},
    // mt5: FTMO MT5 screenshot 2026-10-16 — XAGUSD Kontraktgröße 5 000, Profit USD.
    {s:'XAG/USD',dp:3,cv:5000,unit:'lots',step:0.01,hint:'1 lot = 5000 oz → $5000 / $1 move',band:[5,500],maxLev:50,tv:'OANDA:XAGUSD',mt5:'2026-10-16'},
    // mt5: FTMO MT5 screenshot 2026-10-16 — Kontraktgröße 1 (1 lot = 1 BTC), Profit USD. Max volume not captured.
    {s:'BTC/USD',dp:2,cv:1,unit:'lots',step:0.01,hint:'1 lot = 1 BTC → $1 / $1 move',band:[1000,10000000],maxLev:3.3,tv:'BITSTAMP:BTCUSD',mt5:'2026-10-16'},
    // mt5: FTMO MT5 screenshot 2026-10-16 — Kontraktgröße 10 (NOT 1: 1 lot = 10 ETH), Profit USD, step 0.01,
    // max 5 lots, commission 0.0325 % per side. Was cv 1 before ⇒ sizes were 10× too large.
    {s:'ETH/USD',dp:2,cv:10,unit:'lots',step:0.01,max:5,hint:'1 lot = 10 ETH → $10 / $1 move',band:[100,100000],maxLev:3.3,tv:'BITSTAMP:ETHUSD',mt5:'2026-10-16'},
    {s:'Custom…',cv:'',unit:'lots',step:0.01,hint:'enter contract value manually',tv:''}
  ],
  breakout:[
    {s:'BTC',cv:1,unit:'coins',step:0.001,hint:'size in coins · Risk$ ÷ SL-dist',band:[1000,10000000],maxLev:10,tv:'KRAKEN:BTCUSD'},
    {s:'ETH',cv:1,unit:'coins',step:0.001,hint:'size in coins · Risk$ ÷ SL-dist',band:[100,100000],maxLev:5,tv:'KRAKEN:ETHUSD'},
    {s:'SOL',cv:1,unit:'coins',step:0.001,hint:'size in coins · Risk$ ÷ SL-dist',band:[1,5000],maxLev:5,tv:'KRAKEN:SOLUSD'},
    {s:'XRP',cv:1,unit:'coins',step:0.001,hint:'size in coins · Risk$ ÷ SL-dist',band:[0.05,100],maxLev:5,tv:'KRAKEN:XRPUSD'},
    {s:'ADA',cv:1,unit:'coins',step:0.001,hint:'size in coins · Risk$ ÷ SL-dist',band:[0.01,50],maxLev:5,tv:'KRAKEN:ADAUSD'},
    {s:'AVAX',cv:1,unit:'coins',step:0.001,hint:'size in coins · Risk$ ÷ SL-dist',band:[1,1000],maxLev:5,tv:'KRAKEN:AVAXUSD'},
    {s:'LINK',cv:1,unit:'coins',step:0.001,hint:'size in coins · Risk$ ÷ SL-dist',band:[0.5,1000],maxLev:5,tv:'KRAKEN:LINKUSD'},
    {s:'DOGE',cv:1,unit:'coins',step:0.001,hint:'size in coins · Risk$ ÷ SL-dist',band:[0.001,10],maxLev:5,tv:'KRAKEN:DOGEUSD'},
    {s:'Custom…',cv:1,unit:'coins',step:0.001,hint:'perp · size in coins',tv:''}
  ],
  custom:[{s:'Custom',cv:'',unit:'units',step:0.01,hint:'enter contract value manually',tv:''}]
};

// maxLev = broker's max account leverage for the instrument class (1:N), used
// only for the plausibility warning, never for the size itself. ASSUMPTION per
// web research 2026-10 (FTMO Standard account: FX 1:100, metals 1:50 since the
// Feb/May 2026 updates, indices 1:50, crypto 1:3.3 — Swing accounts are lower;
// Breakout: BTC 10x, ETH + listed alts 5x per program rules 29 Jul 2026).
// Verify in MT5 / broker terms; custom instruments have none (no check).

// FX standard lot notional — basis for entry-derived cv.
var FX_LOT = 100000;

// Account currency. cv must be expressed in this currency (see contractValueFor). Single
// point of change if the FTMO account is ever switched to a non-USD denomination.
var ACCOUNT_CCY = 'USD';

// Column order for the Google Sheet export. Must stay byte-identical to
// the downstream sheet layout — '' marks a column the sheet fills itself.
// M/N/O/P (live indices 12-15) are SHEET FORMULA columns — PnL (%), Risk/Reward,
// R Ergebnis, Kumulatives R. They must stay '' forever: pasting a static value
// there overwrites the formula. rr is deliberately NOT exported anymore.
var SHEET_COLUMNS = {
  // live A..W: [_, datetime, asset, screenshot, entry, exit, sl, tp, vol, risk, riskUsd, pnlUsd, =, =, =, =, dir, session, result, setup+note, management, emotions, feedback]
  live:      ['', 'dt', 'asset', 'screenshot', 'entry', 'exit', 'sl', 'tp', 'vol', 'risk', 'riskUsd', 'pnlUsd', '', '', '', '', 'dir', 'session', 'result', 'note', 'management', 'emotions', 'feedback'],
  // backtest = 5 prepended BT columns [btId, pool, date, _, _] + the 23 live columns, aligned 1:1.
  backtest:  ['btId', 'pool', 'date', '', '',
              '', 'dt', 'asset', 'screenshot', 'entry', 'exit', 'sl', 'tp', 'vol', 'risk', 'riskUsd', 'pnlUsd', '', '', '', '', 'dir', 'session', 'result', 'note', 'management', 'emotions', 'feedback']
};

var STORAGE_KEY = 'quicklog';

// Inputs/selects whose raw value is persisted verbatim.
var PERSISTED_FIELDS = [
  'brk','accPreset','accCustom','inst','szRisk','szRiskCustom','cv','szEntry','szSL','szTP','szSplitR','szSplitPct','feedInput',
  'btId','pl','ast','ses','rsk','rskCustom','ent','slo','tpr','vol','stp','nte',
  // Sheet extras (optional) — columns D/F/K/L/S/U/V/W.
  'shot','exi','rskUsd','pnl','res','mgmt','emo','fbk'
];

/* ---------- State ---------- */

var state = {
  direction:'Long',   // 'Long' | 'Short'
  mode:'live',        // 'live' | 'backtest'
  tab:'size',         // 'size' | 'log'
  chartOpen:false,
  extrasOpen:true,    // "Sheet extras (optional)" section in the Trade Log — open by default
  feedOverride:'',
  cvManual:false,     // true once the user types into the Contract Value field
  dirManual:false,    // true once the user clicks Long/Short; auto-detect from entry vs SL until then
  fxRates:{},         // cross-pair BASE→USD rates {EUR:{v,src:'kraken'|'manual',at}} — persisted
  fxStatus:{},        // per-base fetch status ('loading'|'error'|'') — session only
  verified:{},        // MT5 check results {'ftmo|US100 (NDX)':{cs,ccy,date}} — persisted
  splitOn:true,       // Partial split: two MT5 orders (TP1 at 2R, TP2 at target) — on by default
  twoStopOpen:false,  // Yolo 2-stop plan on/off (Stops: Single | 2-Stop switch) — off by default
  rTargetsOpen:true,  // R-target table (1/2/3/5/10R) in the sizer result
  chartInterval:'1h', // LWC timeframe ('15m'|'1h'|'4h'|'1d'); maps to Kraken minutes / TD strings
  lwc:null            // active Lightweight Charts crypto chart {chart,series,lines:[],resize} or null
};

/* ---------- Utils ---------- */

// Parse a user-typed number. Never guesses silently: anything it can't read
// unambiguously is NaN, which the callers treat as "no result" (no mis-sizing).
//   '.' or ',' as decimal; spaces/apostrophes as thousands, grouped by 3
//   ('1 234,5', "1'234.5"); anything else with a space ('20150 20100') → NaN.
//   Both '.' and ',' → the LAST one is the decimal, the other must group by 3
//   ('20,150.5', '1.234,5'). Several ',' only → thousands ('1,234,567').
//   A lone ',' + exactly 3 digits ('20,150', '1,085') is AMBIGUOUS (20150 or 20.15):
//   resolved by `band` [min,max] (the instrument's plausible price range) when
//   exactly one reading falls inside it, else NaN. Garbage ('1.2.3', '20abc') → NaN.
function parseNum(v, band){
  var s=String(v==null?'':v).trim();
  if(!s) return NaN;
  if(/[\s'\u00a0\u202f]/.test(s)){
    if(!/^[+-]?\d{1,3}([\s'\u00a0\u202f]\d{3})+([.,]\d+)?$/.test(s)) return NaN;
    s=s.replace(/[\s'\u00a0\u202f]/g,'');
  }
  var dot=s.lastIndexOf('.'), com=s.lastIndexOf(',');
  if(dot>=0 && com>=0){
    if(com>dot){ if(!/^[+-]?\d{1,3}(\.\d{3})+,\d+$/.test(s)) return NaN; s=s.replace(/\./g,'').replace(',','.'); }
    else       { if(!/^[+-]?\d{1,3}(,\d{3})+\.\d+$/.test(s)) return NaN; s=s.replace(/,/g,''); }
  } else if(com>=0){
    if(s.indexOf(',')!==com){ if(!/^[+-]?\d{1,3}(,\d{3})+$/.test(s)) return NaN; s=s.replace(/,/g,''); }
    else if(/^[+-]?[1-9]\d{0,2},\d{3}$/.test(s)){
      var asDec=Number(s.replace(',','.')), asThou=Number(s.replace(',',''));
      var inB=function(x){ return !!band && x>=band[0] && x<=band[1]; };
      if(inB(asDec)!==inB(asThou)) return inB(asDec)?asDec:asThou;
      return NaN;
    }
    else s=s.replace(',','.');
  }
  if(!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
  return Number(s);
}
function today(){ return new Date().toLocaleDateString('en-GB',{day:'2-digit',month:'2-digit',year:'numeric'}); }

// Escape free user text before it goes into innerHTML (Preview + PNG share cardHtml).
function esc(s){
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function fmtVol(v){
  if(v>=100) return v.toFixed(1);
  if(v>=1)   return v.toFixed(2);
  return v.toFixed(3);
}

function toast(msg){
  var t=$('tst'); t.textContent=msg; t.classList.add('vis');
  setTimeout(function(){ t.classList.remove('vis'); },2200);
}

function copyText(txt){
  if(navigator.clipboard&&navigator.clipboard.writeText){
    navigator.clipboard.writeText(txt).then(function(){toast('Copied ✓')}).catch(function(){legacyCopy(txt)});
  } else {
    legacyCopy(txt);
  }
}
function legacyCopy(txt){
  var a=document.createElement('textarea');
  a.value=txt; a.style.cssText='position:fixed;left:-9999px';
  document.body.appendChild(a); a.select();
  try{ document.execCommand('copy'); toast('Copied ✓'); }catch(e){ toast('Copy failed'); }
  document.body.removeChild(a);
}

function currentPreset(){
  var list=PRESETS[$('brk').value]||[];
  var name=$('inst').value;
  return list.find(function(x){return x.s===name;});
}

// Preset matching a Trade Log asset string ('EUR/USD', 'US100', 'BTC'), across
// all brokers — sendToLog writes the preset name upper-cased minus '(NDX)'.
function presetForAsset(asset){
  var a=String(asset||'').toUpperCase().replace(/\s*\(.*\)/,'').trim();
  if(!a) return null;
  var hit=null;
  Object.keys(PRESETS).forEach(function(k){
    PRESETS[k].forEach(function(p){
      if(!hit && p.band && p.s.toUpperCase().replace(/\s*\(.*\)/,'').trim()===a) hit=p;
    });
  });
  return hit;
}

// Plausible range per input, used ONLY to resolve an ambiguous '20,150'-style
// number (see parseNum). Sizer prices → current preset; Log prices → preset of
// the typed asset; account/risk → generic ranges; anything else → none (NaN).
function bandFor(id){
  if(id==='szEntry'||id==='szSL'||id==='szTP'){ var p=currentPreset(); return p&&p.band||null; }
  if(id==='ent'||id==='slo'||id==='tpr'||id==='exi'){ var q=presetForAsset($('ast').value); return q?q.band:null; }
  if(id==='accCustom') return [1000,1e9];
  if(id==='szRiskCustom'||id==='rskCustom') return [0.001,100];
  return null;
}
// Read an input by id through parseNum with its band.
function numOf(id){ return parseNum($(id).value, bandFor(id)); }

/* ---------- Sizer ---------- */

// Tradeable volume step for the current instrument (lots/coins).
// Per-preset assumption (floor-safe, correctable via preset edit). Fallback 0.01.
function stepFor(){
  var p=currentPreset();
  return (p && p.step>0) ? p.step : 0.01;
}
// Round the raw sizing volume DOWN to the tradeable step so risk never exceeds target.
// +1e-9 absorbs IEEE-754 floor error (e.g. 0.29/0.01 = 28.999…); too small to over-size.
function roundVol(v){ var st=stepFor(); return Math.floor(v/st + 1e-9)*st; }
// Decimal places of the current step, so the displayed/logged value isn't re-truncated.
function stepDecimals(){ var st=String(stepFor()); var i=st.indexOf('.'); return i<0?0:st.length-i-1; }

// Resolve the contract value (ACCOUNT_CCY value of a 1.0 price move per lot) for a preset
// given the current entry. P&L accrues in the quote currency, then converts to ACCOUNT_CCY:
//   quote === ACCOUNT_CCY → cv = static notional (exact; e.g. EUR/USD on a USD account).
//   base  === ACCOUNT_CCY → cv = FX_LOT / entry (exact; USD/JPY, USD/CAD).
//   cross (USD neither)   → cv = FX_LOT / entry × baseRate, baseRate = BASE→ACCOUNT_CCY
//                           (e.g. EURUSD for EUR/JPY and EUR/GBP, GBPUSD for GBP/JPY). Exact:
//                           quote→USD = baseUSD / (base/quote price). Without a valid baseRate
//                           the result is NaN → no size (FX_LOT/entry alone is in BASE currency
//                           and over-sizes by the baseUSD factor, ~17–30 %).
// Presets without a `quote` (indices/metals/crypto, all ACCOUNT_CCY-quoted) stay static.
function contractValueFor(preset, entryStr, baseRateStr){
  if(!preset) return NaN;
  if(preset.quote && preset.quote!==ACCOUNT_CCY){
    var e=parseNum(entryStr, preset.band);
    if(isNaN(e)||e<=0) return NaN;
    if(preset.base===ACCOUNT_CCY) return FX_LOT/e;
    var b=parseNum(baseRateStr);
    if(isNaN(b)||b<=0) return NaN;
    return FX_LOT/e*b;
  }
  return parseNum(preset.cv);
}

// Base currency of a true cross pair (USD neither base nor quote), else ''.
// Those pairs need a BASE→ACCOUNT_CCY rate for an exact cv.
function crossBase(preset){
  return (preset && preset.quote && preset.quote!==ACCOUNT_CCY && preset.base && preset.base!==ACCOUNT_CCY) ? preset.base : '';
}

// Current BASE→ACCOUNT_CCY rate string for a cross base ('' if unknown).
function fxRateFor(base){
  var r=base && state.fxRates[base];
  return r ? String(r.v) : '';
}

// Keep the Contract Value field + hint in sync with instrument & entry.
// Entry-derived pairs (quote ≠ ACCOUNT_CCY) auto-fill the field unless the user overrode it;
// true cross pairs additionally need the BASE→USD rate (#fxRate: Kraken auto or manual).
function syncContractValue(){
  var p=currentPreset();
  if(!p) return;
  var hintEl=$('cvHint'), cvEl=$('cv');
  var derives = !!(p.quote && p.quote!==ACCOUNT_CCY);
  var base    = crossBase(p);
  syncFxRateField(base);
  if(derives && !state.cvManual){
    var derived=contractValueFor(p,$('szEntry').value,fxRateFor(base));
    // Full precision (8 dp), not 2: calcSize reads this field, and a cv rounded UP
    // (666.67 for 666.666…) floors e.g. 1.50 lots to 1.49.
    cvEl.value=isNaN(derived)?'':String(+derived.toFixed(8));
    if(!base) hintEl.textContent='(= 100,000 ÷ entry — auto from entry price)';
    else if(fxRateFor(base)) hintEl.textContent='(= 100,000 ÷ entry × '+base+ACCOUNT_CCY+')';
    else hintEl.textContent='('+base+ACCOUNT_CCY+' rate needed for an exact size)';
  } else if(derives && state.cvManual){
    hintEl.textContent='(manual override — auto-derive off)';
  } else {
    hintEl.textContent='('+p.hint+')';
  }
  // Verified mark sits next to the MT5 check button (fixed-height row), not in the
  // label: appending it there wrapped the label and made everything below jump.
  var v=verifiedFor(p), badge=$('mt5Badge');
  if(badge) badge.textContent = (v && !state.cvManual) ? '✓ MT5 verified '+v.date : '';
}

// Show/fill the BASE→USD rate field for cross pairs; hidden otherwise.
function syncFxRateField(base){
  var wrap=$('fxRateWrap');
  if(!wrap) return;
  wrap.style.display=base?'block':'none';
  if(!base) return;
  $('fxRateLabel').textContent=base+'→'+ACCOUNT_CCY+' rate';
  var inp=$('fxRate');
  // Don't clobber what the user is typing right now.
  if(document.activeElement!==inp) inp.value=fxRateFor(base);
  var r=state.fxRates[base], st=state.fxStatus[base], src;
  if(st==='loading') src='fetching from Kraken…';
  else if(r && r.src==='manual') src='manual — clear the field to auto-fetch';
  else if(r) src='Kraken '+r.at+(st==='error'?' · refresh failed, last known value':'');
  else if(st==='error') src='Kraken unavailable — enter '+base+ACCOUNT_CCY+' manually (MT5 / TradingView)';
  else src='';
  $('fxRateHint').textContent=src?'('+src+')':'';
}

// Fetch BASE→USD from Kraken's public ticker (keyless; same host as the OHLC feed).
// Manual values are never overwritten. Fetched at most once per base per page load.
var fxFetched={};
function fetchFxRate(base){
  if(!base || fxFetched[base]) return;
  if(state.fxRates[base] && state.fxRates[base].src==='manual') return;
  fxFetched[base]=true;
  state.fxStatus[base]='loading';
  fetch('https://api.kraken.com/0/public/Ticker?pair='+base+ACCOUNT_CCY)
    .then(function(res){ if(!res.ok) throw new Error('http '+res.status); return res.json(); })
    .then(function(j){
      if(!j || (j.error && j.error.length) || !j.result) throw new Error('kraken error');
      var k=Object.keys(j.result)[0];
      var v=k && j.result[k].c ? parseFloat(j.result[k].c[0]) : NaN;
      if(isNaN(v)||v<=0) throw new Error('bad rate');
      // A manual entry made while the request was in flight wins.
      if(!(state.fxRates[base] && state.fxRates[base].src==='manual')){
        state.fxRates[base]={v:v, src:'kraken', at:new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})};
      }
      state.fxStatus[base]='';
    })
    .catch(function(){ state.fxStatus[base]='error'; })
    .then(function(){ update(); });
}

// User typed into the rate field: pin it as manual; clearing it reverts to auto-fetch.
function onFxRateInput(){
  var base=crossBase(currentPreset());
  if(!base) return;
  var v=$('fxRate').value.trim();
  if(v){ state.fxRates[base]={v:v, src:'manual'}; }
  else { delete state.fxRates[base]; fxFetched[base]=false; fetchFxRate(base); }
  update();
}

// Sizer risk %: 'custom' select value falls back to the free-text field,
// mirroring getAccount()'s preset/custom split.
function getSizerRisk(){
  if($('szRisk').value==='custom') return numOf('szRiskCustom');
  return parseFloat($('szRisk').value);
}

function calcSize(){
  var acc=getAccount(),
      risk=getSizerRisk(),
      e=numOf('szEntry'),
      s=numOf('szSL'),
      t=numOf('szTP'),
      cv=numOf('cv');
  if(isNaN(acc)||isNaN(risk)||isNaN(e)||isNaN(s)||isNaN(cv)||e===s||cv<=0) return null;
  var riskAmt=acc*(risk/100);
  var dist=Math.abs(e-s);
  var vol=riskAmt/(dist*cv);
  var rr=null, rewardAmt=null, tpWrongSide=false;
  // Direction is implicit: Entry>SL ⇒ Long, Entry<SL ⇒ Short.
  // A TP on the wrong side (e.g. Long with TP below entry) would otherwise
  // still show a plausible positive R:R via Math.abs — flag it instead.
  if(!isNaN(t)&&t!==e){
    tpWrongSide = Math.sign(e-s) !== Math.sign(t-e);
    if(!tpWrongSide){ rr=Math.abs(t-e)/dist; rewardAmt=riskAmt*rr; }
  }
  return {riskAmt:riskAmt,dist:dist,vol:vol,rr:rr,rewardAmt:rewardAmt,tpWrongSide:tpWrongSide};
}

// Sizer price levels outside the instrument's plausible band — catches a dot used
// as thousands separator ('20.150' on US100 = 20.15 → 1000× size) and other
// decimal slips. Returns display labels of the offending levels.
function outsideBand(levels, band){
  if(!band) return [];
  return levels.filter(function(l){ return !isNaN(l[1]) && (l[1]<band[0] || l[1]>band[1]); })
               .map(function(l){ return l[0]+' '+l[1]; });
}

// ACCOUNT_CCY at risk for a given (already step-rounded) volume: vol × dist × cv.
// After the floor in roundVol this is ≤ the target riskAmt.
function riskForVol(vol, dist, cv){ return vol*dist*cv; }

// Plausibility of a size, for warnings only (the size itself is untouched).
// notional = vol × cv × entry is the ACCOUNT_CCY exposure for every preset kind:
// quote=USD (cv=FX_LOT → lots×100k×price), derived cv (FX_LOT/entry → lots×100k; crosses ×BASE→USD),
// indices/metals/crypto (cv per point → lots×cv×price). lev = notional / account.
// tightSl: SL closer than 0.02 % of entry — typical of a mistyped level
// (1.0849 for 1.0800) that sizes 10× too large.
var TIGHT_SL_FRACTION = 0.0002;
function sizeChecks(vol, entry, dist, cv, account, maxLev){
  var lev = (account>0 && vol>0) ? (vol*cv*Math.abs(entry))/account : 0;
  return {
    lev: lev,
    levOver: !!(maxLev>0 && lev>maxLev),
    tightSl: !!(entry && dist/Math.abs(entry) < TIGHT_SL_FRACTION)
  };
}

function renderSize(){
  syncContractValue();
  var p=currentPreset();
  var unit=p?p.unit:'lots';
  var r=calcSize();
  var out=$('szOut');
  // Typed but unreadable/ambiguous numbers (parseNum → NaN) get named, so a
  // field never just silently drops out of the calculation.
  var bad=unreadableSizerFields();
  var badWarn = bad.length ? '<div class="sz-warn">Can\'t read '+bad.map(esc).join(', ')+' — ambiguous or invalid number. Use a dot for decimals, no thousands commas (e.g. 20150 or 20.15)</div>' : '';
  if(!r){
    var base=crossBase(p);
    var msg = (base && !state.cvManual && !fxRateFor(base) && !isNaN(numOf('szEntry')))
      ? 'Enter the '+base+'→'+ACCOUNT_CCY+' rate above — without it '+esc(p.s)+' would be over-sized'
      : 'Enter account, entry, stop &amp; contract value';
    out.innerHTML=badWarn||('<div style="color:var(--tx3);text-align:center;padding:8px">'+msg+'</div>');
    return;
  }
  // Floor the raw volume to the tradeable step before display/transfer; raw
  // sizing math (calcSize) stays untouched. rv==0 means vol < one step.
  var rv=roundVol(r.vol), st=stepFor();
  // Warnings, in precedence order: invalid size, then below-minimum size,
  // then wrong-side TP (no R:R shown), then advisory R:R<1. Wrong-side wins
  // over R:R<1 because rr is null when the TP sits on the wrong side.
  var warn = '';
  var oob=outsideBand([['Entry',numOf('szEntry')],['SL',numOf('szSL')],['TP',numOf('szTP')]], p&&p.band);
  if(oob.length) warn += '<div class="sz-warn">'+esc(oob.join(', '))+' outside the usual '+esc(p.s)+' range ('+p.band[0]+'–'+p.band[1]+') — check the decimal point</div>';
  if(r.vol<=0){
    warn += '<div class="sz-warn">Invalid size — check inputs</div>';
  } else if(rv<=0){
    warn += '<div class="sz-warn">Below minimum size (step '+st+') — increase risk or account</div>';
  } else if(p && p.max && rv>p.max+1e-9){
    warn += '<div class="sz-warn">Above MT5 max volume ('+p.max+' '+unit+' per order) — MT5 rejects this; reduce risk or split the order</div>';
  } else if(r.tpWrongSide){
    warn += '<div class="sz-warn">Take Profit on wrong side for this entry/stop — check direction</div>';
  } else if(r.rr!=null && r.rr<1){
    warn += '<div class="sz-warn soft">R:R below 1 — reward smaller than risk</div>';
  }
  // Plausibility (independent of the warnings above): leverage beyond the
  // broker max, or a suspiciously tight stop. Advisory — the size stays as is.
  if(rv>0){
    var chk=sizeChecks(rv, numOf('szEntry'), r.dist, numOf('cv'), getAccount(), p&&p.maxLev);
    if(chk.levOver) warn += '<div class="sz-warn">Needs ~1:'+Math.ceil(chk.lev)+' leverage — above broker max 1:'+p.maxLev+'. Check SL / size</div>';
    if(chk.tightSl) warn += '<div class="sz-warn">SL only '+(r.dist/Math.abs(numOf('szEntry'))*100).toFixed(3)+'% from entry — typo?</div>';
  }
  out.innerHTML=
    '<div class="sz-big"><div><span class="sz-vol">'+rv.toFixed(stepDecimals())+'</span><span class="sz-unit">'+unit+' · step '+st+'</span></div>'
    +(r.rr?'<div style="text-align:right"><div class="cpl">R:R</div><div class="cbv" style="color:var(--gn);font-size:22px">'+r.rr.toFixed(2)+'R</div></div>':'')+'</div>'
    +'<div class="sz-grid">'
    +'<div class="sz-cell"><div class="cpl">Risk</div><div class="cpv">$'+r.riskAmt.toFixed(0)+'</div></div>'
    +'<div class="sz-cell"><div class="cpl">SL Distance</div><div class="cpv">'+r.dist.toFixed(5).replace(/0+$/,'').replace(/\.$/,'')+'</div></div>'
    +'<div class="sz-cell"><div class="cpl">Reward</div><div class="cpv">'+(r.rewardAmt?'$'+r.rewardAmt.toFixed(0):'—')+'</div></div>'
    +'</div>'+badWarn+warn
    +(rv>0 ? splitHtml(r, rv)+sizerExtrasHtml(r, rv) : '');
}

// Sizer inputs that hold text but don't parse (parseNum → NaN), as display
// names with the raw value. Custom account/risk only count when selected.
function unreadableSizerFields(){
  var defs=[['szEntry','Entry'],['szSL','Stop Loss'],['szTP','Take Profit'],['cv','Contract Value']];
  if($('accPreset').value==='custom') defs.unshift(['accCustom','Account']);
  if($('szRisk').value==='custom') defs.unshift(['szRiskCustom','Risk %']);
  var out=[];
  defs.forEach(function(d){
    var raw=$(d[0]).value.trim();
    if(raw && isNaN(parseNum(raw, bandFor(d[0])))) out.push(d[1]+' "'+raw+'"');
  });
  return out;
}

/* ---------- Sizer extras: R targets + 2-stop plan (Yolo-style, display only) ---------- */

var R_MULTIPLES = [1,2,3,5,10];

// Decimal places to show prices with: as typed in Entry (min 2, max 6).
function priceDecimals(str){
  var t=String(str).replace(',','.').trim(), i=t.indexOf('.');
  var d = i<0 ? 0 : t.length-i-1;
  return Math.min(6, Math.max(2, d));
}

// Price + $ P&L at 1/2/3/5/10R for the ROUNDED volume. Direction from sign(entry − SL).
// price<=0 (deep short targets) is reported as null.
function rTargets(e, s, vol, cv){
  var dir = e>s ? 1 : -1, dist=Math.abs(e-s);
  return R_MULTIPLES.map(function(m){
    var px=e+dir*m*dist;
    return {m:m, price: px>0?px:null, gain: vol*dist*cv*m};
  });
}

// Yolo 2-stop system: half the position out at 0.5R, the rest at the full SL.
// Size is NOT scaled up (as in Yolo), so the full loss is ~0.75R of the target risk.
// Stop-1 volume is floored to the tradeable step; stop 2 carries the remainder.
function twoStopPlan(e, s, vol, cv){
  var dist=Math.abs(e-s), dir = e>s ? 1 : -1, st=stepFor();
  var v1=roundVol(vol/2);
  var v2=Math.round((vol-v1)/st)*st;
  var s1=e-dir*0.5*dist;
  var l1=v1*0.5*dist*cv, l2=v2*dist*cv, full=vol*dist*cv;
  return {s1:s1, v1:v1, loss1:l1, s2:s, v2:v2, loss2:l2, total:l1+l2, totalR: full>0 ? (l1+l2)/full : 0};
}

/* ---------- Partial split (two MT5 orders, same Entry/SL, different TP) ---------- */

// Order 1 takes its TP at the "Partial at" R multiple (default SPLIT_DEFAULT_R),
// order 2 at the entered Take Profit.
var SPLIT_DEFAULT_R = 2;
// Trade Management text the transfer writes; anything starting with the prefix
// counts as our own text and may be replaced/cleared on the next transfer.
var SPLIT_MGMT_PREFIX = 'Split ';

// Split an already step-floored total volume into two orders. Pure.
// Works in whole steps: n2 = floor(N × (100−pct)/100), n1 = N − n2, so the
// rounding remainder lands on order 1 and n1 + n2 = N exactly ⇒ the sum never
// exceeds the total. Minimum lot = one step (FTMO MT5: min volume = step 0.01).
//   ok:false, reason 'small' → total < 2 × min lot (or one leg would be 0)
//   ok:false, reason 'pct'   → split % not in (0, 100)
//   ok:false, reason 'r'     → partial R not above 0
// rMult = R multiple of order 1's TP (omitted → SPLIT_DEFAULT_R).
function splitPlan(e, s, vol, pct, step, rMult){
  var m = rMult==null ? SPLIT_DEFAULT_R : rMult;
  var dist=Math.abs(e-s), dir = e>s ? 1 : -1;
  var tp1 = m>0 ? e+dir*m*dist : NaN;
  var res={ok:false, reason:'', r:m, tp1: tp1>0 ? tp1 : null, v1:0, v2:0};
  if(!(m>0)){ res.reason='r'; return res; }
  if(!(pct>0 && pct<100)){ res.reason='pct'; return res; }
  var N=Math.round(vol/step+1e-9);
  if(N<2){ res.reason='small'; return res; }
  var n2=Math.floor(N*(100-pct)/100+1e-9), n1=N-n2;
  if(n1<1 || n2<1){ res.reason='small'; return res; }
  res.ok=true; res.v1=n1*step; res.v2=n2*step;
  return res;
}

// Price digits for the current instrument: preset dp, else as typed in Entry.
function priceDigits(){
  var p=currentPreset();
  return (p && p.dp>=0) ? p.dp : priceDecimals($('szEntry').value);
}

// "Partial at" R field; empty counts as the 2R default.
function splitR(){
  var raw=$('szSplitR').value.trim();
  return raw==='' ? SPLIT_DEFAULT_R : parseNum(raw);
}

// Split % field; empty counts as the 50 default.
function splitPct(){
  var raw=$('szSplitPct').value.trim();
  return raw==='' ? 50 : parseNum(raw);
}

// Trade Management text for the current sizer, or '' when no split applies.
function splitMgmtText(rv){
  if(!state.splitOn || !(rv>0)) return '';
  var pl=splitPlan(numOf('szEntry'), numOf('szSL'), rv, splitPct(), stepFor(), splitR());
  if(!pl.ok) return '';
  // Planned split as configured (50/50), not the step-rounded ratio (0.42/0.41 ≈ 51/49).
  var pct=splitPct(), a=+pct.toFixed(2), b=+(100-pct).toFixed(2);
  return SPLIT_MGMT_PREFIX+a+'/'+b+': TP1 '+(+pl.r.toFixed(2))+'R, TP2 target, BE at 1R';
}

// One copyable order line, e.g. "Order 1 · BUY 0.42 lots · Entry 1.08500 · SL 1.08200 · TP 1.09100".
function orderLine(label, side, vol, vd, unit, e, s, tp, pd){
  return label+' · '+side+' '+vol.toFixed(vd)+' '+unit+' · Entry '+e.toFixed(pd)+' · SL '+s.toFixed(pd)
    +' · TP '+(tp==null||isNaN(tp) ? '—' : tp.toFixed(pd));
}

function splitHtml(r, rv){
  if(!state.splitOn) return '';
  var p=currentPreset(), unit=p?p.unit:'lots';
  var e=numOf('szEntry'), s=numOf('szSL'), t=numOf('szTP');
  var pd=priceDigits(), vd=stepDecimals(), side = e>s ? 'BUY' : 'SELL';
  var pct=splitPct(), pl=splitPlan(e, s, rv, pct, stepFor(), splitR()), rs=isNaN(pl.r) ? '' : String(+pl.r.toFixed(2));
  var tp2 = (!isNaN(t) && !r.tpWrongSide && t!==e) ? t : NaN;
  // Soft hints go BELOW the order rows, so the rows don't jump when a hint appears.
  var orders=[], hint='', h='<div class="sz-x"><div class="sz-xt" style="cursor:default">Partial split</div>';
  if(pl.ok){
    orders.push({name:'Order 1', tag:'TP1 at '+rs+'R', vol:pl.v1, tp:pl.tp1});
    orders.push({name:'Order 2', tag:'TP2 at target', vol:pl.v2, tp:tp2});
    if(isNaN(tp2)) hint='<div class="sz-warn soft">No valid Take Profit — order 2 has no TP yet</div>';
    else if(r.rr!=null && r.rr<=pl.r) hint='<div class="sz-warn soft">Target is at or below '+rs+'R — TP1 sits beyond the final target</div>';
  } else {
    h+='<div class="sz-warn" id="szSplitWarn">'+(pl.reason==='r'
      ? 'Partial at R must be above 0 — one order without partials'
      : pl.reason==='pct'
      ? 'Partial size % must be between 1 and 99 — one order without partials'
      : 'Split not possible (needs at least 2 × min lot '+stepFor()+') — one order without partials')+'</div>';
    orders.push({name:'Order', tag:'no partials', vol:rv, tp:tp2});
  }
  function px(v){ return (v==null||isNaN(v)) ? '—' : v.toFixed(pd); }
  h+='<div id="szSplit">';
  orders.forEach(function(o, i){
    var line=orderLine(o.name, side, o.vol, vd, unit, e, s, o.tp, pd);
    h+='<div class="sz-ord" data-line="'+esc(line)+'">'
      +'<div class="sz-ord-h"><span class="sz-ord-t">'+esc(o.name)+' · '+side+' · '+esc(o.tag)+'</span>'
      +'<button class="bt sz-ord-c" type="button" data-act="copyorder" data-line="'+esc(line)+'" aria-label="Copy order '+(i+1)+'">Copy</button></div>'
      +'<div class="sz-ord-g">'
      +'<div><div class="cpl">'+esc(unit)+'</div><div class="cpv">'+o.vol.toFixed(vd)+'</div></div>'
      +'<div><div class="cpl">Entry</div><div class="cpv">'+px(e)+'</div></div>'
      +'<div><div class="cpl">SL</div><div class="cpv">'+px(s)+'</div></div>'
      +'<div><div class="cpl">TP</div><div class="cpv">'+px(o.tp)+'</div></div>'
      +'</div></div>';
  });
  return h+'</div>'+hint+'</div>';
}

// Split switch (One order | Split for partials). Persisted, default on.
function setSplitMode(on){
  state.splitOn=!!on;
  applySplitMode();
  update();
}
function applySplitMode(){
  var a=$('splitOne'), b=$('splitTwo'), w=$('splitPctWrap');
  if(!a||!b) return;
  a.className='mb'+(state.splitOn?'':' on'); a.setAttribute('aria-pressed', state.splitOn?'false':'true');
  b.className='mb'+(state.splitOn?' on':''); b.setAttribute('aria-pressed', state.splitOn?'true':'false');
  if(w) w.style.display=state.splitOn?'':'none';
}

function sizerExtrasHtml(r, rv){
  var e=numOf('szEntry'), s=numOf('szSL'), cv=numOf('cv');
  var pd=priceDecimals($('szEntry').value), vd=stepDecimals();
  function money(v){ return '$'+Math.round(v).toLocaleString('en-US'); }
  var h='<div class="sz-x">';
  h+='<button class="sz-xt" data-act="rtargets" aria-expanded="'+state.rTargetsOpen+'">R targets '+(state.rTargetsOpen?'▴':'▾')+'</button>';
  if(state.rTargetsOpen){
    h+='<table class="sz-tb" id="szRTargets"><thead><tr><th>R</th><th>Price</th><th>P&amp;L</th></tr></thead><tbody>';
    rTargets(e,s,rv,cv).forEach(function(t){
      h+='<tr><td>'+t.m+'R</td><td>'+(t.price==null?'—':t.price.toFixed(pd))+'</td><td class="pos">+'+money(t.gain)+'</td></tr>';
    });
    h+='</tbody></table>';
  }
  if(state.twoStopOpen){
    h+='<div class="sz-xt" style="cursor:default">2-Stop plan</div>';
    var t=twoStopPlan(e,s,rv,cv);
    if(t.v1<=0){
      h+='<div class="sz-note" id="szTwoStop">Position too small to split (step '+stepFor()+')</div>';
    } else {
      h+='<table class="sz-tb" id="szTwoStop"><thead><tr><th>Level</th><th>Price</th><th>Size</th><th>At stop</th></tr></thead><tbody>'
        +'<tr><td>Stop 1 · ½ at 0.5R</td><td>'+t.s1.toFixed(pd)+'</td><td>'+t.v1.toFixed(vd)+'</td><td class="neg">−'+money(t.loss1)+'</td></tr>'
        +'<tr><td>Stop 2 · rest</td><td>'+t.s2.toFixed(pd)+'</td><td>'+t.v2.toFixed(vd)+'</td><td class="neg">−'+money(t.loss2)+'</td></tr>'
        +'<tr class="sum"><td>Total risk</td><td></td><td>'+rv.toFixed(vd)+'</td><td class="neg">−'+money(t.total)+' ('+t.totalR.toFixed(2)+'R)</td></tr>'
        +'</tbody></table>';
    }
  }
  return h+'</div>';
}

// Stops switch (Single | 2-Stop): turns the 2-stop plan in the result on or off. Persisted.
function setStopMode(two){
  state.twoStopOpen=!!two;
  applyStopMode();
  update();
}
function applyStopMode(){
  var a=$('stopSingle'), b=$('stopTwo');
  if(!a||!b) return;
  a.className='mb'+(state.twoStopOpen?'':' on'); a.setAttribute('aria-pressed', state.twoStopOpen?'false':'true');
  b.className='mb'+(state.twoStopOpen?' on':''); b.setAttribute('aria-pressed', state.twoStopOpen?'true':'false');
}

function onSzOutClick(ev){
  var b=ev.target.closest ? ev.target.closest('[data-act]') : null;
  if(!b) return;
  var a=b.getAttribute('data-act');
  if(a==='copyorder'){ copyText(b.getAttribute('data-line')); return; }
  if(a==='rtargets') state.rTargetsOpen=!state.rTargetsOpen;
  else return;
  update();
}

/* ---------- MT5 check (Specification: Kontraktgröße / Profit-Währung / Volumenschritt) ---------- */

// Tolerant number parse for values copied from MT5 ("100 000 EUR", "0,01").
function parseSpecNum(v){
  var t=String(v).replace(/[^\d.,\-]/g,'').replace(',','.');
  return t ? parseFloat(t) : NaN;
}

// What QuickLog assumes for a preset, in MT5's terms: contract size (units per lot),
// profit currency, volume step. FX lots are FX_LOT units; everything else uses preset.cv
// (USD-quoted ⇒ cv == contract size).
function presetSpec(p){
  var fx=!!(p && p.quote);
  return { cs: fx ? FX_LOT : parseNum(p.cv), ccy: fx ? p.quote : ACCOUNT_CCY, step: p.step };
}

// Compare the MT5 Specification fields with the preset. Contract size is required;
// profit currency and volume step are checked when filled. ok ⇒ every given field matches.
function mt5SpecCheck(p, csStr, ccyStr, stepStr){
  var cs=parseSpecNum(csStr);
  if(!p || isNaN(cs) || cs<=0) return null;
  var exp=presetSpec(p), issues=[];
  if(isNaN(exp.cs) || Math.abs(cs-exp.cs)>1e-9*Math.max(1,exp.cs)) issues.push({field:'cs', mt5:cs, ql:exp.cs});
  var ccy=String(ccyStr||'').trim().toUpperCase();
  if(ccy && ccy!==exp.ccy) issues.push({field:'ccy', mt5:ccy, ql:exp.ccy});
  var st=parseSpecNum(stepStr);
  if(!isNaN(st) && st>0 && Math.abs(st-exp.step)>1e-12) issues.push({field:'step', mt5:st, ql:exp.step});
  return {cs:cs, ccy:ccy||exp.ccy, step:isNaN(st)?null:st, issues:issues, ok:issues.length===0};
}

function verifyKey(p){ return $('brk').value+'|'+p.s; }

// MT5 verification for a preset: checked into the code (preset.mt5 = date, from a real MT5
// screenshot) or done locally via the MT5 check. A stored check only counts while the preset
// still has the same contract size + profit currency.
function verifiedFor(p){
  if(!p) return null;
  if(p.mt5) return {date:p.mt5};
  var v=state.verified[verifyKey(p)], exp=presetSpec(p);
  return (v && v.cs===exp.cs && v.ccy===exp.ccy) ? v : null;
}

function toggleMt5(){
  var w=$('mt5Wrap'), open=w.style.display==='none';
  w.style.display=open?'block':'none';
  $('mt5Toggle').textContent=open?'MT5 check ▴':'MT5 check ▾';
  if(open) renderMt5();
}

var MT5_LABEL={cs:'Contract size', ccy:'Profit currency', step:'Volume step'};

// While typing, a half-entered value ('1', '10' for 100000) is a mismatch on every
// keystroke and the red box would pop in and out. A match shows at once; a
// mismatch only after a short pause (or when the field is left).
var MT5_MISMATCH_DELAY = 700, mt5Timer = null;
function onMt5Input(){
  clearTimeout(mt5Timer); mt5Timer=null;
  var c=mt5SpecCheck(currentPreset(),$('mt5Cs').value,$('mt5Ccy').value,$('mt5Step').value);
  if(!c || c.ok){ renderMt5(); return; }
  mt5Timer=setTimeout(function(){ mt5Timer=null; renderMt5(); }, MT5_MISMATCH_DELAY);
}
// Leaving a field flushes a pending mismatch. Only then: re-rendering an already
// shown result would swap out the "Use MT5 value" button under the user's tap.
function onMt5Change(){
  if(!mt5Timer) return;
  clearTimeout(mt5Timer); mt5Timer=null; renderMt5();
}

function renderMt5(){
  var out=$('mt5Out'), p=currentPreset();
  if(!out||!p) return;
  var c=mt5SpecCheck(p,$('mt5Cs').value,$('mt5Ccy').value,$('mt5Step').value);
  if(!c){ out.innerHTML='<div class="sz-note">MT5 → '+esc(p.s)+' → Specification: copy Contract size, Profit currency, Volume step.</div>'; return; }
  if(c.ok){
    var exp=presetSpec(p);
    state.verified[verifyKey(p)]={cs:exp.cs, ccy:exp.ccy, date:today()};
    saveState();
    syncContractValue();
    out.innerHTML='<div class="sz-ok">✓ Matches MT5 — '+esc(p.s)+' marked verified</div>';
    return;
  }
  var lines=c.issues.map(function(i){ return MT5_LABEL[i.field]+': MT5 '+esc(i.mt5)+' ≠ QuickLog '+esc(i.ql); }).join('<br>');
  // Only a contract-size mismatch on an ACCOUNT_CCY-profit, non-FX instrument maps 1:1 onto cv.
  var canUse = !p.quote && c.ccy===ACCOUNT_CCY && c.issues.every(function(i){ return i.field==='cs'; });
  out.innerHTML='<div class="sz-warn">'+lines
    +(canUse?'<br><button class="tf" id="mt5Use" style="margin-top:8px">Use MT5 value (cv = '+esc(c.cs)+')</button>':'<br>Fix the preset or override the contract value by hand.')
    +'</div>';
}

function useMt5Value(){
  var c=mt5SpecCheck(currentPreset(),$('mt5Cs').value,$('mt5Ccy').value,$('mt5Step').value);
  if(!c) return;
  $('cv').value=String(c.cs);
  state.cvManual=true;
  update();
  var o=$('mt5Out'); if(o) o.innerHTML='<div class="sz-ok">cv set to MT5 contract size '+esc(c.cs)+' (manual override)</div>';
}

function getAccount(){
  var v=$('accPreset').value;
  if(v==='custom') return numOf('accCustom')||0;
  return parseFloat(v);
}

// Log risk %: 'custom' select value falls back to the free-text field. Returns
// the bare value (no '%') — copyForSheet/cardHtml append the unit. The sheet
// column ORDER is unchanged; only the value source switches for custom.
// Empty/unreadable custom value → '' (empty cell / '—'), never 'NaN%'.
function getLogRisk(){
  if($('rsk').value==='custom'){ var v=numOf('rskCustom'); return isNaN(v)?'':v; }
  return $('rsk').value;
}

// Sheet column J: '0.25%', or an empty cell when the risk is unknown (never 'NaN%').
function sheetRisk(r){ return r===''?'':r+'%'; }

/* ---------- Log card (shared by live Preview + PNG export) ---------- */

// Read the Trade Log fields into a plain data object.
function readCard(){
  return {
    asset:   $('ast').value||'—',
    session: $('ses').value,
    setup:   $('stp').value,
    risk:    getLogRisk(),
    entry:   $('ent').value||'—',
    sl:      $('slo').value||'—',
    tp:      $('tpr').value||'—',
    note:    $('nte').value,
    rr:      logRR(),
    // Optional sheet extras — rendered on the card only when filled.
    exit:    $('exi').value,
    result:  $('res').value,
    riskUsd: $('rskUsd').value,
    isLong:  state.direction==='Long',
    date:    today()
  };
}

function logRR(){
  var e=numOf('ent'), s=numOf('slo'), t=numOf('tpr');
  if(isNaN(e)||isNaN(s)||isNaN(t)||s===e||t===e) return null;
  // Same rule as calcSize: a TP on the wrong side of entry (e.g. Long with TP
  // below entry) has no R:R — Math.abs alone would show a plausible positive one.
  if(Math.sign(e-s)!==Math.sign(t-e)) return null;
  return (Math.abs(t-e)/Math.abs(e-s)).toFixed(2);
}

// Inline-styled trade card (no CSS-var dependency) so the same markup
// renders identically in the live preview box and in the detached
// html2canvas node used for the PNG export.
function cardHtml(d){
  var rrColor = d.rr ? (d.isLong?'#3ecf8e':'#e5484d') : '#56565c';
  var badgeBg = d.isLong?'rgba(62,207,142,.12)':'rgba(229,72,77,.12)';
  var badgeFg = d.isLong?'#3ecf8e':'#e5484d';
  var badgeTx = d.isLong?'↑ Long':'↓ Short';
  function cell(label,val){
    return '<div style="background:#0c0c0e;border-radius:8px;padding:10px 12px"><div style="font-size:10px;text-transform:uppercase;letter-spacing:.6px;color:#56565c;margin-bottom:4px">'+label+'</div><div style="font-size:14px;font-weight:600;font-family:monospace;color:#e4e4e7">'+val+'</div></div>';
  }
  function big(label,val,color){
    return '<div style="background:#0c0c0e;border-radius:8px;padding:12px 14px"><div style="font-size:10px;text-transform:uppercase;letter-spacing:.6px;color:#56565c;margin-bottom:4px">'+label+'</div><div style="font-size:24px;font-weight:600;font-family:monospace;color:'+color+'">'+val+'</div></div>';
  }
  // Optional extras (Exit / Ergebnis / Risk $) — only the filled ones get a cell,
  // so an open trade keeps the card free of empty placeholders.
  var extras='';
  if(d.exit)    extras+=cell('Exit',esc(d.exit));
  if(d.result)  extras+=cell('Result',esc(d.result));
  if(d.riskUsd) extras+=cell('Risk $',esc(d.riskUsd));
  var extrasRow = extras ? '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-top:10px">'+extras+'</div>' : '';

  return '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:16px">'
    +'<div><div style="font-size:24px;font-weight:600;color:#e4e4e7">'+esc(d.asset)+'</div><div style="font-size:13px;color:#8a8a90;margin-top:4px">'+d.session+' · '+d.setup+'</div></div>'
    +'<div style="text-align:right"><span style="display:inline-block;padding:4px 12px;border-radius:10px;font-size:13px;font-weight:600;background:'+badgeBg+';color:'+badgeFg+'">'+badgeTx+'</span><div style="font-size:11px;color:#56565c;margin-top:6px">'+d.date+'</div></div></div>'
    +'<div style="height:1px;background:#2a2a2e;margin:14px 0"></div>'
    +'<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:10px">'+cell('Entry',esc(d.entry))+cell('Stop loss',esc(d.sl))+cell('Take profit',esc(d.tp))+'</div>'
    +'<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">'+big('R:R',d.rr?d.rr+'R':'—',rrColor)+big('Risk',d.risk===''?'—':d.risk+'%','#e4e4e7')+'</div>'
    +extrasRow
    +(d.note?'<div style="margin-top:12px;padding:10px 12px;background:#0c0c0e;border-radius:8px;font-size:13px;color:#8a8a90;font-style:italic">'+esc(d.note)+'</div>':'');
}

/* ---------- Sizer card (PNG export) ---------- */

// Read the Sizer fields + calcSize() result into a plain data object for the
// PNG card. Returns null when inputs are incomplete (calcSize null) so the
// export can bail with a hint instead of rendering an empty image.
function readSizer(){
  var r=calcSize();
  if(!r) return null;
  var p=currentPreset();
  var brkEl=$('brk'), brkLabel=(brkEl && brkEl.selectedIndex>=0) ? brkEl.options[brkEl.selectedIndex].text : brkEl.value;
  var e=numOf('szEntry'), s=numOf('szSL');
  return {
    instrument: $('inst').value||'—',
    broker:     brkLabel,
    account:    getAccount(),
    risk:       getSizerRisk(),
    entry:      $('szEntry').value||'—',
    sl:         $('szSL').value||'—',
    tp:         $('szTP').value||'—',
    vol:        roundVol(r.vol).toFixed(stepDecimals()),
    unit:       p?p.unit:'lots',
    rr:         r.rr,
    riskAmt:    r.riskAmt,
    isLong:     e>s,
    date:       today()
  };
}

// Inline-styled sizer card (no CSS-var dependency), same dark idiom as
// cardHtml, so it renders identically in the detached html2canvas node.
// Instrument/broker come from the preset selects → already safe; routed
// through esc() defensively in case a free-text value ever flows in.
function sizerCardHtml(d){
  var rrColor = d.rr!=null ? (d.isLong?'#3ecf8e':'#e5484d') : '#56565c';
  var badgeBg = d.isLong?'rgba(62,207,142,.12)':'rgba(229,72,77,.12)';
  var badgeFg = d.isLong?'#3ecf8e':'#e5484d';
  var badgeTx = d.isLong?'↑ Long':'↓ Short';
  function cell(label,val){
    return '<div style="background:#0c0c0e;border-radius:8px;padding:10px 12px"><div style="font-size:10px;text-transform:uppercase;letter-spacing:.6px;color:#56565c;margin-bottom:4px">'+label+'</div><div style="font-size:14px;font-weight:600;font-family:monospace;color:#e4e4e7">'+val+'</div></div>';
  }
  function big(label,val,color){
    return '<div style="background:#0c0c0e;border-radius:8px;padding:12px 14px"><div style="font-size:10px;text-transform:uppercase;letter-spacing:.6px;color:#56565c;margin-bottom:4px">'+label+'</div><div style="font-size:24px;font-weight:600;font-family:monospace;color:'+color+'">'+val+'</div></div>';
  }
  return '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:16px">'
    +'<div><div style="font-size:24px;font-weight:600;color:#e4e4e7">'+esc(d.instrument)+'</div><div style="font-size:13px;color:#8a8a90;margin-top:4px">'+esc(d.broker)+' · $'+d.account.toLocaleString('en-US')+' · '+d.risk+'%</div></div>'
    +'<div style="text-align:right"><span style="display:inline-block;padding:4px 12px;border-radius:10px;font-size:13px;font-weight:600;background:'+badgeBg+';color:'+badgeFg+'">'+badgeTx+'</span><div style="font-size:11px;color:#56565c;margin-top:6px">'+d.date+'</div></div></div>'
    +'<div style="background:#0c0c0e;border-radius:8px;padding:14px 16px;margin-bottom:14px"><div style="font-size:10px;text-transform:uppercase;letter-spacing:.6px;color:#56565c;margin-bottom:4px">Position size</div><div style="font-size:32px;font-weight:700;font-family:monospace;color:#e4e4e7">'+d.vol+'<span style="font-size:15px;font-weight:600;color:#8a8a90;margin-left:8px">'+d.unit+'</span></div></div>'
    +'<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:10px">'+cell('Entry',esc(d.entry))+cell('Stop loss',esc(d.sl))+cell('Take profit',esc(d.tp))+'</div>'
    +'<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">'+big('R:R',d.rr!=null?d.rr.toFixed(2)+'R':'—',rrColor)+big('Risk',' $'+d.riskAmt.toFixed(0),'#e4e4e7')+'</div>';
}

// Export the sizer result as a PNG via the shared exportNodePng helper.
// Bails with a hint toast when inputs are incomplete (no empty image).
function exportSizerPng(){
  var b=$('szExb');
  var d=readSizer();
  if(!d){ toast('Enter sizer inputs first'); return; }
  b.textContent='Rendering...'; b.style.pointerEvents='none';
  var tmp=document.createElement('div');
  tmp.style.cssText='position:absolute;left:-9999px;top:0;width:520px;padding:24px;background:#0c0c0e;border-radius:12px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Inter,sans-serif;color:#e4e4e7;font-size:15px;line-height:1.5';
  tmp.innerHTML='<div style="background:#151517;border:1px solid #2a2a2e;border-radius:12px;padding:20px">'+sizerCardHtml(d)+'</div>';
  exportNodePng(tmp, (d.instrument!=='—'?d.instrument:'sizer'), b, 'Copy Sizer PNG');
}

/* ---------- Log actions ---------- */

function copyForSheet(){
  var n=new Date();
  var datetime=n.toLocaleDateString('en-GB',{day:'2-digit',month:'2-digit',year:'numeric'})+' '+n.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
  var setup=$('stp').value, note=$('nte').value;
  // Optional extras stay verbatim: an empty field copies as an empty cell, so an
  // open trade pastes cleanly. No computed rr/R here — M/N/O/P are sheet formulas.
  var values={
    btId:       $('btId').value,
    pool:       $('pl').value,
    date:       today(),
    dt:         datetime,
    asset:      $('ast').value,
    screenshot: $('shot').value,
    entry:      $('ent').value,
    exit:       $('exi').value,
    sl:         $('slo').value,
    tp:         $('tpr').value,
    vol:        $('vol').value,
    risk:       sheetRisk(getLogRisk()),
    riskUsd:    $('rskUsd').value,
    pnlUsd:     $('pnl').value,
    dir:        state.direction,
    session:    $('ses').value,
    result:     $('res').value,
    note:       setup+(note?' – '+note:''),
    management: $('mgmt').value,
    emotions:   $('emo').value,
    feedback:   $('fbk').value
  };
  var cols=SHEET_COLUMNS[state.mode];
  var row=cols.map(function(key){ return key?(values[key]||''):''; });
  copyText(row.join('\t'));
}

// Shared html2canvas → clipboard-or-download core. Renders the detached node
// `tmp` (already styled by the caller), copies the PNG via ClipboardItem with
// the synchronous Promise pattern Safari needs, or downloads it as a fallback.
// `tmp` is removed on EVERY path; `btn` is restored to `btnLabel` + pointer
// events on every outcome. filenameBase gets the date + .png suffix appended.
// Behaviour (toasts, filename, clipboard/download split) is identical to the
// original inline exportPng body, so existing callers are unchanged.
function exportNodePng(tmp, filenameBase, btn, btnLabel){
  document.body.appendChild(tmp);

  function filename(){ return filenameBase.replace(/\//g,'-')+'_'+today().replace(/\//g,'-')+'.png'; }
  function restore(){ btn.textContent=btnLabel; btn.style.pointerEvents='auto'; }
  function downloadBlob(bl){ var url=URL.createObjectURL(bl); var l=document.createElement('a'); l.download=filename(); l.href=url; l.click(); URL.revokeObjectURL(url); restore(); toast('PNG saved ✓'); }

  var canClip=navigator.clipboard && window.ClipboardItem && window.isSecureContext;

  if(canClip){
    // Safari requires the ClipboardItem to be constructed synchronously in the
    // click handler with a Promise of the blob — do NOT await then write.
    var blobPromise=html2canvas(tmp,{backgroundColor:'#0c0c0e',scale:2,useCORS:true,logging:false})
      .then(function(c){ if(tmp.parentNode) document.body.removeChild(tmp); return new Promise(function(res){ c.toBlob(function(bl){res(bl);}, 'image/png'); }); });
    navigator.clipboard.write([new ClipboardItem({'image/png': blobPromise})])
      .then(function(){ restore(); toast('Image copied — paste into X ✓'); })
      .catch(function(){
        blobPromise.then(function(bl){ if(!bl){ restore(); toast('Copy failed'); return; } downloadBlob(bl); })
          .catch(function(e){ if(tmp.parentNode) document.body.removeChild(tmp); restore(); toast('Error: '+e.message); });
      });
  } else {
    html2canvas(tmp,{backgroundColor:'#0c0c0e',scale:2,useCORS:true,logging:false}).then(function(c){
      if(tmp.parentNode) document.body.removeChild(tmp);
      c.toBlob(function(bl){ if(!bl){ restore(); toast('Copy failed'); return; } downloadBlob(bl); }, 'image/png');
    }).catch(function(e){
      if(tmp.parentNode) document.body.removeChild(tmp); restore(); toast('Error: '+e.message);
    });
  }
}

function exportPng(){
  var b=$('exb');
  b.textContent='Rendering...'; b.style.pointerEvents='none';
  var tmp=document.createElement('div');
  tmp.style.cssText='position:absolute;left:-9999px;top:0;width:520px;padding:24px;background:#0c0c0e;border-radius:12px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Inter,sans-serif;color:#e4e4e7;font-size:15px;line-height:1.5';
  var d=readCard();
  tmp.innerHTML='<div style="background:#151517;border:1px solid #2a2a2e;border-radius:12px;padding:20px">'+cardHtml(d)+'</div>';
  exportNodePng(tmp, (d.asset!=='—'?d.asset:'trade'), b, 'PNG for X');
}

// Transfer the Sizer result into the Trade Log fields.
function sendToLog(){
  // Trade fields the transfer doesn't overwrite (note, sheet extras). Filled ones
  // belong to the previous trade — offer to clear them so they can't ride into
  // this trade's sheet row. Cancel keeps them (e.g. re-sizing the same trade).
  // Our own split text in Trade Management is not a leftover (it gets refreshed below).
  var leftovers=TRADE_FIELDS.filter(function(id){
    return TRANSFER_FIELDS.indexOf(id)<0 && $(id) && $(id).value!==''
      && !(id==='mgmt' && $(id).value.indexOf(SPLIT_MGMT_PREFIX)===0);
  });
  if(leftovers.length && window.confirm('The log still holds note / sheet extras from the previous trade. Clear them for this new trade?')){
    leftovers.forEach(function(id){ $(id).value=''; });
  }
  var r=calcSize();
  var instName=$('inst').value.replace(/\s*\(.*\)/,''); // strip "(NDX)"
  $('ast').value=instName.toUpperCase();
  $('ent').value=$('szEntry').value;
  $('slo').value=$('szSL').value;
  $('tpr').value=$('szTP').value;
  // Carry risk %, including a custom free-text value, into the log.
  $('rsk').value=$('szRisk').value;
  if($('szRisk').value==='custom') $('rskCustom').value=$('szRiskCustom').value;
  $('rskCustomWrap').style.display=$('rsk').value==='custom'?'block':'none';
  // Volume floored to the tradeable step, and the REAL risk of that volume
  // (≤ target) into Sheet column K. No result → clear both, so the previous
  // trade's numbers never ride along. Both stay editable.
  var rv = r ? roundVol(r.vol) : 0;
  $('vol').value    = r ? rv.toFixed(stepDecimals()) : '';
  $('rskUsd').value = (r && rv>0) ? riskForVol(rv, r.dist, numOf('cv')).toFixed(2) : '';
  // Partial split: total volume stays in the log (above); Trade Management gets the
  // split plan unless the user typed their own text there. Our own old text is
  // replaced, or cleared when no split applies to this trade.
  var mg=splitMgmtText(rv), cur=$('mgmt').value;
  var ours = cur.indexOf(SPLIT_MGMT_PREFIX)===0;
  if(mg){ if(cur==='' || ours) $('mgmt').value=mg; }
  else if(ours) $('mgmt').value='';
  // A transfer is a new trade: drop any Long/Short pin from the previous one and
  // derive the direction from the transferred Entry/SL (fields were set without
  // input events, so the auto-detect would otherwise never run).
  state.dirManual=false;
  maybeAutoDirection();
  setTab('log');
  update();
  toast('Sent to Trade Log ✓');
}

// Trade-specific Log fields. "New trade" clears exactly these, so last trade's
// exit/result/PnL/emotions can't silently ride into the next sheet row. Kept on
// purpose: mode, session, risk %, setup, backtest ID/pool (stable across trades).
var TRADE_FIELDS = ['ast','ent','slo','tpr','vol','nte','shot','exi','rskUsd','pnl','res','mgmt','emo','fbk'];
// The subset sendToLog writes itself (the rest are leftovers it offers to clear).
var TRANSFER_FIELDS = ['ast','ent','slo','tpr','vol','rskUsd'];

function newTrade(){
  if(!window.confirm('Clear this trade (asset, levels, volume, note and sheet extras)?')) return;
  TRADE_FIELDS.forEach(function(id){ var el=$(id); if(el) el.value=''; });
  state.dirManual=false;
  update();
  toast('Cleared — ready for the next trade');
}

/* ---------- View switching ---------- */

function setTab(t){
  state.tab=t;
  $('tab-size').className='mb'+(t==='size'?' on':'');
  $('tab-log').className='mb'+(t==='log'?' on':'');
  $('size-view').style.display=t==='size'?'block':'none';
  $('log-view').style.display=t==='log'?'block':'none';
  update();
}
function setMode(m){
  state.mode=m;
  $('bl').className='mb'+(m==='live'?' on':'');
  $('bb').className='mb'+(m==='backtest'?' on':'');
  $('btf').style.display=m==='backtest'?'block':'none';
  saveState();
}
function setDirection(d, manual){
  if(manual===true) state.dirManual=true;
  state.direction=d;
  $('blo').className='db'+(d==='Long'?' lo':'');
  $('bsh').className='db'+(d==='Short'?' so':'');
  update();
}

// Derive Long/Short from entry vs SL unless the user has pinned a choice.
// Entry > SL => Long, Entry < SL => Short. Entry == SL or invalid: leave as-is.
// Does NOT touch dirManual and does NOT call update() — the caller updates.
function maybeAutoDirection(){
  if(state.dirManual) return;
  var e=numOf('ent'), s=numOf('slo');
  if(isNaN(e)||isNaN(s)||e===s) return;
  var d=e>s?'Long':'Short';
  state.direction=d;
  $('blo').className='db'+(d==='Long'?' lo':'');
  $('bsh').className='db'+(d==='Short'?' so':'');
}

function fillInstruments(){
  var sel=$('inst');
  var keep=sel.value;
  sel.innerHTML='';
  (PRESETS[$('brk').value]||[]).forEach(function(p){
    var o=document.createElement('option'); o.textContent=p.s; sel.appendChild(o);
  });
  // preserve current selection if still valid (used on restore)
  if(keep && Array.prototype.some.call(sel.options,function(o){return o.value===keep;})) sel.value=keep;
}

function onBrokerChange(){
  fillInstruments();
  onInstrumentChange();
}
function onInstrumentChange(){
  state.cvManual=false;
  var p=currentPreset();
  // MT5 tick inputs belong to the previous instrument — never let them verify the new one.
  ['mt5Cs','mt5Ccy','mt5Step'].forEach(function(id){ var el=$(id); if(el) el.value=''; });
  var mo=$('mt5Out'); if(mo) mo.innerHTML='';
  fetchFxRate(crossBase(p));
  // Static cv only for non-derived pairs; entry-derived ones are filled by syncContractValue().
  if(p && !(p.quote && p.quote!==ACCOUNT_CCY)) $('cv').value=p.cv;
  if(state.chartOpen){
    state.feedOverride='';
    var fi=$('feedInput'); if(fi) fi.value=currentTV();
    renderChart();
  }
  update();
}
function onAccPresetChange(){
  $('accCustomWrap').style.display=$('accPreset').value==='custom'?'block':'none';
  update();
}
function onSzRiskChange(){
  $('szRiskCustomWrap').style.display=$('szRisk').value==='custom'?'block':'none';
  update();
}
function onRskChange(){
  $('rskCustomWrap').style.display=$('rsk').value==='custom'?'block':'none';
  update();
}

/* ---------- Main update ---------- */

function update(){
  if(state.tab==='size') renderSize();
  $('prv').innerHTML=cardHtml(readCard());
  // Crypto chart active → move the real price lines (and keep chips cleared);
  // otherwise refresh the TV-widget chips overlay.
  if(state.lwc){ updateCryptoLevels(); var lv=$('chartLevels'); if(lv) lv.innerHTML=''; }
  else renderChartLevels();
  saveState();
}

/* ---------- TradingView chart ---------- */

function currentTV(){
  var p=currentPreset();
  return p?p.tv:'';
}

// Map a preset symbol string to a Kraken OHLC pair, or null for non-crypto.
// Covers the Breakout coins (BTC, ETH, …) and the FTMO crypto CFDs (BTC/USD,
// ETH/USD). FX / indices / metals (EUR/USD, US100, XAU/USD) → null → the caller
// keeps the existing TradingView widget + chips path. Kraken's request pairs use
// XBT (not BTC) and XDG (not DOGE); the canonical key in the response can differ
// again (e.g. XXBTZUSD) — we read it back, never assume it.
var KRAKEN_PAIRS = {
  BTC:'XBTUSD', ETH:'ETHUSD', SOL:'SOLUSD', XRP:'XRPUSD',
  ADA:'ADAUSD', AVAX:'AVAXUSD', LINK:'LINKUSD', DOGE:'XDGUSD'
};
function cryptoKrakenPair(presetSymbol){
  if(!presetSymbol) return null;
  var s=String(presetSymbol).toUpperCase().trim();
  // Breakout presets are the bare coin ('BTC'); FTMO crypto is 'BTC/USD'.
  var base=s.indexOf('/')>=0 ? s.split('/')[0] : s;
  base=base.trim();
  return Object.prototype.hasOwnProperty.call(KRAKEN_PAIRS, base) ? KRAKEN_PAIRS[base] : null;
}

// Render Entry/SL/TP as colored chips overlaid on the sizer chart. The free
// TradingView widget can't draw real price lines, so this is a static overlay
// read off the sizer's szEntry/szSL/szTP fields. Only filled values get a chip;
// empty → clears the overlay. Values are esc()'d (free-text inputs). Cheap to
// call even when the chart is hidden.
function renderChartLevels(){
  var box=$('chartLevels'); if(!box) return;
  var defs=[
    {id:'szEntry',label:'E',cls:'lvl-e'},
    {id:'szSL',   label:'SL',cls:'lvl-sl'},
    {id:'szTP',   label:'TP',cls:'lvl-tp'}
  ];
  var html='';
  defs.forEach(function(d){
    var el=$(d.id); if(!el) return;
    var v=el.value.trim(); if(!v) return;
    html+='<span class="lvl '+d.cls+'">'+d.label+' '+esc(v)+'</span>';
  });
  box.innerHTML=html;
}

// Load tv.js; invoke cb(ok). Falls back on error or timeout.
function loadTVScript(cb){
  if(window.TradingView){ cb(true); return; }
  var done=false;
  function finish(ok){ if(!done){ done=true; cb(ok); } }
  var s=document.createElement('script');
  s.src='https://s3.tradingview.com/tv.js';
  var timer=setTimeout(function(){ finish(false); },6000);
  s.onload=function(){ clearTimeout(timer); finish(true); };
  s.onerror=function(){ clearTimeout(timer); finish(false); };
  document.body.appendChild(s);
}

// Show/hide the LWC timeframe button row and, when shown, mark the active
// button from state.chartInterval. The TV widget has its own timeframes, so the
// row is hidden on the widget path. Cheap; safe if #chartTf is absent.
function setChartTf(visible){
  var box=$('chartTf'); if(!box) return;
  box.style.display=visible?'flex':'none';
  if(!visible) return;
  var btns=box.querySelectorAll('.tf');
  for(var i=0;i<btns.length;i++){
    btns[i].className='tf'+(btns[i].getAttribute('data-tf')===state.chartInterval?' on':'');
  }
}

function renderChart(){
  // Dispatch, in priority order:
  //   a) Crypto with NO manual override → Lightweight Charts + Kraken candles.
  //   b) FX / metals with NO override AND a Twelve Data key → LWC + TD candles.
  //   c) Everything else (indices, FX-without-key, override, custom) →
  //      existing TradingView widget + chips path.
  // A manual feed override is a deliberate power-user choice → always TV widget.
  // The LWC timeframe row (#chartTf) shows only on the two LWC branches (a/b).
  var p=currentPreset();
  var krakenPair = state.feedOverride ? null : cryptoKrakenPair(p ? p.s : '');
  if(krakenPair){ setChartTf(true); renderCryptoChart(krakenPair); return; }

  var tdSym = state.feedOverride ? null : twelveDataSymbol(p ? p.s : '');
  if(tdSym && tdKey()){ setChartTf(true); destroyCryptoChart(); renderTwelveDataChart(tdSym); return; }

  // Non-crypto (or overridden): existing TradingView widget + chips path,
  // unchanged. Tear down any live crypto chart first so we don't leak/double.
  setChartTf(false);
  destroyCryptoChart();
  var sym=state.feedOverride||currentTV();
  var el=$('tvChart');
  el.style.display=''; el.style.flexDirection='';
  if(!sym){ el.innerHTML='<div style="color:var(--tx3);padding:24px;text-align:center;font-size:13px">No chart for custom symbol — enter levels manually</div>'; renderChartLevels(); return; }
  el.innerHTML='';
  loadTVScript(function(ok){
    if(ok && window.TradingView){
      el.style.display=''; el.style.flexDirection='';
      el.innerHTML='';
      new TradingView.widget({
        container_id:'tvChart',
        symbol:sym, interval:'60', timezone:'Europe/Vienna',
        theme:'dark', style:'1', locale:'en',
        toolbar_bg:'#0c0c0e', hide_side_toolbar:true,
        allow_symbol_change:true, autosize:true
      });
    } else {
      renderChartFallback(sym);
    }
  });
}

// tv.js blocked (CSP/network): use the embed iframe, which survives many
// setups that block third-party script injection — plus an external link
// as the ultimate fallback if the iframe itself is blank.
function renderChartFallback(sym){
  var el=$('tvChart');
  var embed='https://s.tradingview.com/widgetembed/?frameElementId=tvIframe&symbol='+encodeURIComponent(sym)
    +'&interval=60&theme=dark&style=1&timezone=Europe/Vienna&locale=en&toolbarbg=0c0c0e&hideideas=1&hidesidetoolbar=1';
  var link='https://www.tradingview.com/chart/?symbol='+encodeURIComponent(sym);
  el.style.display='flex'; el.style.flexDirection='column';
  el.innerHTML='<iframe src="'+embed+'" title="TradingView chart" style="flex:1;width:100%;border:0" loading="lazy"></iframe>'
    +'<a href="'+link+'" target="_blank" rel="noopener" style="display:block;padding:6px;text-align:center;font-size:12px;color:#8a8a90;background:#0c0c0e;text-decoration:none;border-top:1px solid #2a2a2e">Chart blocked here? Open on TradingView ↗</a>';
}

/* ---------- Crypto chart (Lightweight Charts + Kraken OHLC) ---------- */
// For crypto instruments we draw real candles with horizontal Entry/SL/TP
// price lines (createPriceLine) that move live as the levels are typed. The
// FX/indices/metals path above (TV widget + chips) is untouched.

// Load the vendored Lightweight Charts lib; cb(true) once window.LightweightCharts
// exists, cb(false) if both vendored file and CDN fail. Idempotent (single tag).
function loadLWC(cb){
  if(window.LightweightCharts){ cb(true); return; }
  var done=false;
  function finish(ok){ if(!done){ done=true; cb(ok); } }
  function inject(src, onFail){
    var s=document.createElement('script');
    s.src=src;
    s.onload=function(){ finish(!!window.LightweightCharts); };
    s.onerror=onFail;
    document.body.appendChild(s);
  }
  inject('./vendor/lightweight-charts.standalone.production.js', function(){
    // Vendored copy unreachable (e.g. opened from a path without it) → CDN.
    inject('https://unpkg.com/lightweight-charts@4.1.3/dist/lightweight-charts.standalone.production.js', function(){ finish(false); });
  });
}

// Tear down the active crypto chart and drop its refs. Safe to call when none
// is active. Removes the resize listener so closed charts don't keep resizing.
function destroyCryptoChart(){
  var l=state.lwc;
  if(!l) return;
  state.lwc=null;
  if(l.resize) try{ window.removeEventListener('resize', l.resize); }catch(e){}
  if(l.chart) try{ l.chart.remove(); }catch(e){}
}

// Which symbol the dispatch would currently bind to an LWC chart (Kraken crypto
// or — with a key — a Twelve Data FX/metal), or null. Used as the post-load
// staleness guard so a chart that finished loading after the instrument changed
// bails instead of drawing the wrong symbol. Mirrors renderChart's a/b branches.
function currentLWCSym(){
  if(state.feedOverride) return null;
  var p=currentPreset(), s=p?p.s:'';
  var kr=cryptoKrakenPair(s);
  if(kr) return kr;
  var td=twelveDataSymbol(s);
  if(td && tdKey()) return td;
  return null;
}

// Shared Lightweight Charts core. `displaySym` is the symbol this chart is bound
// to (Kraken request pair OR Twelve Data symbol) — used only for the staleness
// guard and fallback. `fetchFn()` returns Promise<Array<{time,open,high,low,close}>>
// (time in seconds, ascending). Builds the dark candlestick chart, draws the
// Entry/SL/TP price lines, and falls back to the TV widget + chips on ANY
// lib-load / fetch / shape failure so levels never vanish.
function renderLWCChart(displaySym, fetchFn){
  // Tear down a prior chart first (e.g. BTC→ETH or EURUSD switch) — no double chart.
  destroyCryptoChart();
  var el=$('tvChart');
  el.style.display=''; el.style.flexDirection='';
  el.innerHTML='<div style="color:var(--tx3);padding:24px;text-align:center;font-size:13px">Loading chart…</div>';
  // The LWC path uses real price lines, not the chips overlay.
  var lv=$('chartLevels'); if(lv) lv.innerHTML='';

  function fallback(){
    destroyCryptoChart();
    // Hand back to the TV widget using the preset's own tv symbol (does NOT
    // touch state.feedOverride — that stays a deliberate user choice).
    var tv=currentTV();
    if(tv){ var e2=$('tvChart'); e2.innerHTML=''; loadTVScript(function(ok){
      if(ok && window.TradingView){ e2.innerHTML=''; new TradingView.widget({
        container_id:'tvChart', symbol:tv, interval:'60', timezone:'Europe/Vienna',
        theme:'dark', style:'1', locale:'en', toolbar_bg:'#0c0c0e',
        hide_side_toolbar:true, allow_symbol_change:true, autosize:true });
      } else { renderChartFallback(tv); }
    }); } else { renderChartFallback(displaySym); }
    renderChartLevels();
  }

  loadLWC(function(ok){
    if(!ok || !window.LightweightCharts){ fallback(); return; }
    // Guard: instrument/chart may have changed while the lib loaded.
    if(!state.chartOpen || currentLWCSym()!==displaySym){ return; }
    el.innerHTML='';
    var w=el.clientWidth||el.offsetWidth||520;
    var chart, series;
    try{
      chart=window.LightweightCharts.createChart(el,{
        width:w, height:360,
        layout:{ background:{ color:'#0c0c0e' }, textColor:'#8a8a90' },
        grid:{ vertLines:{ color:'#1d1d20' }, horzLines:{ color:'#1d1d20' } },
        rightPriceScale:{ borderColor:'#2a2a2e' },
        timeScale:{ borderColor:'#2a2a2e' }
      });
      series=chart.addCandlestickSeries({
        upColor:'#3ecf8e', downColor:'#e5484d',
        borderUpColor:'#3ecf8e', borderDownColor:'#e5484d',
        wickUpColor:'#3ecf8e', wickDownColor:'#e5484d'
      });
    }catch(e){ fallback(); return; }

    function onResize(){ try{ chart.applyOptions({ width: el.clientWidth||w }); }catch(e){} }
    window.addEventListener('resize', onResize);
    state.lwc={ chart:chart, series:series, lines:[], resize:onResize, sym:displaySym };

    fetchFn()
      .then(function(data){
        // Stale guard: a newer chart may have replaced this one mid-fetch.
        if(!(state.lwc && state.lwc.chart===chart)) return;
        if(!data || !data.length){ fallback(); return; }
        series.setData(data);
        chart.timeScale().fitContent();
        applyCryptoLevels();
      })
      .catch(function(){ if(state.lwc && state.lwc.chart===chart) fallback(); });
  });
}

// Kraken OHLC `interval` is in MINUTES → map the UI timeframe to Kraken's
// candle granularity. tdFetch uses TD_INTERVAL (string codes) instead.
var KRAKEN_INTERVAL={'15m':15,'1h':60,'4h':240,'1d':1440};

// Fetch OHLC (timeframe from state.chartInterval) from Kraken for `sym`
// (request pair) and normalise to the LWC candle shape. Throws on HTTP error /
// Kraken error envelope / empty result so renderLWCChart falls back to the TV
// widget + chips.
function krakenFetch(sym){
  return fetch('https://api.kraken.com/0/public/OHLC?pair='+sym+'&interval='+(KRAKEN_INTERVAL[state.chartInterval]||60))
    .then(function(res){ if(!res.ok) throw new Error('HTTP '+res.status); return res.json(); })
    .then(function(json){
      // Kraken error envelope: { error:[...], result:{ <canonicalPair>:[[t,o,h,l,c,vwap,vol,cnt]...], last } }.
      if(json && json.error && json.error.length) throw new Error('kraken error');
      var result=json && json.result;
      if(!result) throw new Error('no result');
      // The canonical key (e.g. 'XXBTZUSD') is whatever Kraken returns — take
      // the first non-'last' key rather than guessing the normalised name.
      var keys=Object.keys(result).filter(function(k){ return k!=='last'; });
      var rows=keys.length ? result[keys[0]] : null;
      if(!rows || !rows.length) throw new Error('empty rows');
      // Kraken time is already seconds; o/h/l/c are strings → coerce with +.
      return rows.map(function(r){ return { time:r[0], open:+r[1], high:+r[2], low:+r[3], close:+r[4] }; });
    });
}

// Crypto chart = shared LWC core fed by Kraken. Behaviour is unchanged from the
// pre-refactor inline version.
function renderCryptoChart(sym){
  renderLWCChart(sym, function(){ return krakenFetch(sym); });
}

/* ---------- Twelve Data chart (FX + metals, real lines) ---------- */
// FX pairs + metals (XAU/XAG) get real candles + Entry/SL/TP lines via Twelve
// Data (free tier, user-supplied API key). Indices (US100/US500) have no TD
// free coverage → they stay on the TV widget. Crypto stays on Kraken.
//
// SECURITY: the API key lives ONLY in localStorage under its own key
// ('quicklog_td_key'). It is deliberately NOT in PERSISTED_FIELDS / the
// 'quicklog' blob, NOT in cardHtml / sizerCardHtml / PNG export / copyForSheet,
// and never logged. The only place it leaves the browser is the TD request URL.

var TD_KEY_STORAGE = 'quicklog_td_key';
function tdKey(){
  try{ return localStorage.getItem(TD_KEY_STORAGE)||''; }catch(e){ return ''; }
}
function setTdKey(v){
  try{ localStorage.setItem(TD_KEY_STORAGE, v||''); }catch(e){ /* storage unavailable — non-fatal */ }
}

// Map a sizer preset symbol to its Twelve Data symbol for FX + metals, else
// null. Crypto (BTC/USD, ETH/USD) → null (Kraken). Indices (US100/US500) →
// null (no TD free coverage → TV widget). Custom/empty → null.
var TWELVE_DATA_SYMBOLS = {
  'EUR/USD':'EUR/USD','GBP/USD':'GBP/USD','USD/JPY':'USD/JPY','EUR/GBP':'EUR/GBP',
  'AUD/USD':'AUD/USD','USD/CAD':'USD/CAD','EUR/JPY':'EUR/JPY','GBP/JPY':'GBP/JPY',
  'XAU/USD':'XAU/USD','XAG/USD':'XAG/USD'
};
function twelveDataSymbol(presetSymbol){
  if(!presetSymbol) return null;
  return Object.prototype.hasOwnProperty.call(TWELVE_DATA_SYMBOLS, presetSymbol)
    ? TWELVE_DATA_SYMBOLS[presetSymbol] : null;
}

// Twelve Data `interval` takes string codes ('15min','1h','4h','1day') → map
// the UI timeframe to them. krakenFetch uses KRAKEN_INTERVAL (minutes) instead.
var TD_INTERVAL={'15m':'15min','1h':'1h','4h':'4h','1d':'1day'};

// Fetch OHLC (timeframe from state.chartInterval) from Twelve Data for `sym`
// and normalise to the LWC candle shape (time in seconds, ascending). Throws on
// TD error status / missing values so renderLWCChart falls back to the TV
// widget + chips.
function tdFetch(sym){
  return fetch('https://api.twelvedata.com/time_series?symbol='+encodeURIComponent(sym)
      +'&interval='+(TD_INTERVAL[state.chartInterval]||'1h')+'&outputsize=300&apikey='+encodeURIComponent(tdKey()))
    .then(function(res){ return res.json(); })
    .then(function(json){
      // TD error envelope: { status:'error', code, message }. Free-tier limits /
      // bad key / unsupported symbol all surface here → fall back.
      if(!json || json.status==='error' || !Array.isArray(json.values)) throw new Error('td error');
      // values are NEWEST-first → map then sort ascending by time (LWC needs that).
      var data=json.values.map(function(v){
        // datetime is 'YYYY-MM-DD HH:MM:SS' in UTC.
        return {
          time:Math.floor(new Date(v.datetime.replace(' ','T')+'Z').getTime()/1000),
          open:+v.open, high:+v.high, low:+v.low, close:+v.close
        };
      });
      data.sort(function(a,b){ return a.time-b.time; });
      return data;
    });
}

// FX/metal chart = shared LWC core fed by Twelve Data.
function renderTwelveDataChart(sym){
  renderLWCChart(sym, function(){ return tdFetch(sym); });
}

// Read szEntry/szSL/szTP and draw a dashed price line per valid value. Line
// objects are tracked in state.lwc.lines so updateCryptoLevels can clear them.
function applyCryptoLevels(){
  var l=state.lwc; if(!l || !l.series) return;
  var defs=[
    { id:'szEntry', title:'ENTRY', color:'#e4e4e7' },
    { id:'szSL',    title:'SL',    color:'#e5484d' },
    { id:'szTP',    title:'TP',    color:'#3ecf8e' }
  ];
  defs.forEach(function(d){
    var el=$(d.id); if(!el) return;
    var v=numOf(d.id);
    if(isNaN(v)) return;
    try{
      var line=l.series.createPriceLine({
        price:v, color:d.color, lineWidth:1, lineStyle:2 /* dashed */,
        axisLabelVisible:true, title:d.title
      });
      l.lines.push(line);
    }catch(e){ /* line draw failed — non-fatal */ }
  });
}

// Redraw the level lines from the current inputs WITHOUT refetching candles.
// Called from update() so the lines track as Entry/SL/TP are typed.
function updateCryptoLevels(){
  var l=state.lwc; if(!l || !l.series) return;
  for(var i=0;i<l.lines.length;i++){ try{ l.series.removePriceLine(l.lines[i]); }catch(e){} }
  l.lines=[];
  applyCryptoLevels();
}

function applyFeed(){
  state.feedOverride=$('feedInput').value.trim().toUpperCase();
  renderChart();
  renderChartLevels();
}

// Switch the LWC chart timeframe. Updates state + the active button, persists,
// and — only when an LWC chart is live — re-dispatches renderChart so the chart
// is refetched at the new interval (destroyCryptoChart tears down the old one).
// On the TV-widget path there is no LWC chart, so nothing refetches.
function setChartInterval(tf){
  if(!KRAKEN_INTERVAL[tf]) return; // ignore unknown timeframe codes
  state.chartInterval=tf;
  var box=$('chartTf');
  if(box){
    var btns=box.querySelectorAll('.tf');
    for(var i=0;i<btns.length;i++){
      btns[i].className='tf'+(btns[i].getAttribute('data-tf')===tf?' on':'');
    }
  }
  saveState();
  if(state.lwc) renderChart();
}
function toggleChart(){
  state.chartOpen=!state.chartOpen;
  $('chartWrap').style.display=state.chartOpen?'block':'none';
  $('chartToggle').textContent=state.chartOpen?'Hide Chart ▴':'Show Chart ▾';
  if(state.chartOpen){
    var fi=$('feedInput'); if(fi && !fi.value) fi.value=currentTV();
    renderChart();
    if(!state.lwc) renderChartLevels();
  } else {
    destroyCryptoChart(); // closing the chart must not leak the LWC instance
  }
  saveState();
}

// "Sheet extras (optional)" section in the Trade Log. Pure disclosure — the
// fields keep their values (and keep exporting) whether the section is open.
function applyExtrasOpen(){
  var w=$('extrasWrap'), b=$('extrasToggle');
  if(w) w.style.display=state.extrasOpen?'block':'none';
  if(b){
    b.textContent=state.extrasOpen?'Sheet extras (optional) ▴':'Sheet extras (optional) ▾';
    b.setAttribute('aria-expanded', state.extrasOpen?'true':'false');
  }
}
function toggleExtras(){
  state.extrasOpen=!state.extrasOpen;
  applyExtrasOpen();
  saveState();
}

/* ---------- Persistence ---------- */

function saveState(){
  try{
    var fields={};
    PERSISTED_FIELDS.forEach(function(id){ var el=$(id); if(el) fields[id]=el.value; });
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      v:1, fields:fields,
      state:{
        direction:state.direction, mode:state.mode, tab:state.tab,
        chartOpen:state.chartOpen, extrasOpen:state.extrasOpen, feedOverride:state.feedOverride,
        cvManual:state.cvManual, dirManual:state.dirManual,
        chartInterval:state.chartInterval,
        fxRates:state.fxRates, verified:state.verified,
        twoStopOpen:state.twoStopOpen, rTargetsOpen:state.rTargetsOpen, splitOn:state.splitOn
      }
    }));
  }catch(e){ /* storage unavailable / quota — non-fatal */ }
}

// Returns true if persisted data was found and applied.
function loadState(){
  var raw;
  try{ raw=localStorage.getItem(STORAGE_KEY); }catch(e){ return false; }
  if(!raw) return false;
  var data;
  try{ data=JSON.parse(raw); }catch(e){ return false; }
  if(!data||!data.fields) return false;

  // 1) Broker first, then rebuild instrument options so the saved
  //    instrument value exists before we apply it.
  if(data.fields.brk!=null && $('brk')) $('brk').value=data.fields.brk;
  fillInstruments();

  // 2) Restore every remaining field verbatim.
  PERSISTED_FIELDS.forEach(function(id){
    if(id==='brk') return;
    var el=$(id);
    if(el && data.fields[id]!=null) el.value=data.fields[id];
  });

  // 3) Restore UI state.
  var s=data.state||{};
  if(s.cvManual!=null) state.cvManual=!!s.cvManual;
  if(s.fxRates && typeof s.fxRates==='object') state.fxRates=s.fxRates;
  if(s.verified && typeof s.verified==='object') state.verified=s.verified;
  if(s.twoStopOpen!=null) state.twoStopOpen=!!s.twoStopOpen;
  applyStopMode();
  if(s.splitOn!=null) state.splitOn=!!s.splitOn;
  applySplitMode();
  if(s.rTargetsOpen!=null) state.rTargetsOpen=!!s.rTargetsOpen;
  if(s.feedOverride!=null) state.feedOverride=s.feedOverride;
  // Restore the LWC timeframe BEFORE the chartOpen renderChart() below so the
  // first chart loads at the saved interval and the active .tf button matches.
  if(s.chartInterval) state.chartInterval=s.chartInterval;
  // Restore direction visually without pinning, then apply the saved pin flag
  // so dirManual ends up exactly as persisted.
  if(s.direction) setDirection(s.direction, false);
  state.dirManual = !!s.dirManual;
  if(s.mode) setMode(s.mode);
  if(s.tab) setTab(s.tab);
  $('accCustomWrap').style.display=$('accPreset').value==='custom'?'block':'none';
  $('szRiskCustomWrap').style.display=$('szRisk').value==='custom'?'block':'none';
  $('rskCustomWrap').style.display=$('rsk').value==='custom'?'block':'none';
  $('btf').style.display=state.mode==='backtest'?'block':'none';
  if(s.extrasOpen!=null) state.extrasOpen=!!s.extrasOpen;
  applyExtrasOpen();

  if(s.chartOpen){
    state.chartOpen=true;
    $('chartWrap').style.display='block';
    $('chartToggle').textContent='Hide Chart ▴';
    renderChart();
  }
  return true;
}

/* ---------- Wiring ---------- */

function on(id, evt, fn){ var el=$(id); if(el) el.addEventListener(evt, fn); }

function bind(){
  // tabs
  on('tab-size','click',function(){ setTab('size'); });
  on('tab-log','click',function(){ setTab('log'); });

  // sizer
  on('brk','change',onBrokerChange);
  on('accPreset','change',onAccPresetChange);
  on('accCustom','input',update);
  on('inst','change',onInstrumentChange);
  on('szRisk','change',onSzRiskChange);
  on('szRiskCustom','input',update);
  on('cv','input',function(){ state.cvManual=true; update(); });
  on('fxRate','input',onFxRateInput);
  on('szOut','click',onSzOutClick);
  on('stopSingle','click',function(){ setStopMode(false); });
  on('stopTwo','click',function(){ setStopMode(true); });
  on('splitOne','click',function(){ setSplitMode(false); });
  on('splitTwo','click',function(){ setSplitMode(true); });
  on('szSplitR','input',update);
  on('szSplitPct','input',update);
  on('mt5Toggle','click',toggleMt5);
  on('mt5Cs','input',onMt5Input);
  on('mt5Ccy','input',function(){ this.value=this.value.toUpperCase(); onMt5Input(); });
  on('mt5Step','input',onMt5Input);
  on('mt5Cs','change',onMt5Change);
  on('mt5Ccy','change',onMt5Change);
  on('mt5Step','change',onMt5Change);
  on('mt5Out','click',function(e){ if(e.target && e.target.id==='mt5Use') useMt5Value(); });
  on('szEntry','input',update);
  on('szSL','input',update);
  on('szTP','input',update);
  on('chartToggle','click',toggleChart);
  // LWC timeframe row: delegated click (no inline on*), reads data-tf.
  on('chartTf','click',function(e){
    var b=e.target.closest ? e.target.closest('.tf') : null;
    if(!b) return;
    var tf=b.getAttribute('data-tf');
    if(tf) setChartInterval(tf);
  });
  on('feedLoad','click',applyFeed);
  // Twelve Data key: localStorage-only (never in the 'quicklog' blob). Persist
  // on every keystroke, then re-render so the chart upgrades to real lines the
  // moment a valid key is present.
  on('tdKey','input',function(){ setTdKey(this.value.trim()); renderChart(); });
  on('toLogBtn','click',sendToLog);
  on('szExb','click',exportSizerPng);

  // log
  on('bl','click',function(){ setMode('live'); });
  on('bb','click',function(){ setMode('backtest'); });
  on('btId','input',update);
  on('pl','input',update);
  on('ast','input',function(){ this.value=this.value.toUpperCase(); state.dirManual=false; maybeAutoDirection(); update(); });
  on('blo','click',function(){ setDirection('Long', true); });
  on('bsh','click',function(){ setDirection('Short', true); });
  on('ses','change',update);
  on('rsk','change',onRskChange);
  on('rskCustom','input',update);
  on('ent','input',function(){ maybeAutoDirection(); update(); });
  on('slo','input',function(){ maybeAutoDirection(); update(); });
  on('tpr','input',update);
  on('vol','input',update);
  on('stp','change',update);
  on('nte','input',update);
  // sheet extras (optional) — only exit/res/rskUsd reach the card, but every
  // field must go through update() so saveState() persists it.
  on('extrasToggle','click',toggleExtras);
  on('shot','input',update);
  on('exi','input',update);
  on('res','change',update);
  on('rskUsd','input',update);
  on('pnl','input',update);
  on('mgmt','input',update);
  on('emo','input',update);
  on('fbk','input',update);
  on('cpb','click',copyForSheet);
  on('exb','click',exportPng);
  on('newTrade','click',newTrade);
}

/* ---------- Init ---------- */

function init(){
  bind();
  // Restore the Twelve Data key from its OWN localStorage key (never via the
  // 'quicklog' form-state blob). Field is type=password so it isn't shoulder-read.
  var tk=$('tdKey'); if(tk) tk.value=tdKey();
  var ver=$('appVer'); if(ver) ver.textContent='QuickLog v'+APP_VERSION;
  fillInstruments();
  // Seed the default instrument's contract value on a fresh load;
  // loadState() supplies it when prior inputs exist.
  if(!loadState()) onInstrumentChange();
  else fetchFxRate(crossBase(currentPreset())); // refresh the cross rate on restore
  update();
  registerServiceWorker();
}

// Register the service worker for offline app-shell caching. No-op under
// file:// (double-click local use) where SW registration is unavailable.
function registerServiceWorker(){
  if('serviceWorker' in navigator && location.protocol!=='file:'){
    navigator.serviceWorker.register('./sw.js?v='+encodeURIComponent(APP_VERSION)).catch(function(){});
  }
}

init();
})();
