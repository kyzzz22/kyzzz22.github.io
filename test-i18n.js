'use strict';

const fs = require('fs');
const path = require('path');
const { I18N, DEFAULT_LANG, HTML_LANG_MAP } = require('./main.js');

function fail(message) {
  console.error('FAIL:', message);
  process.exit(1);
}

const LOCALES = ['en', 'ja', 'zh'];

if (!I18N || typeof I18N !== 'object') {
  fail('I18N dictionary is not exported from main.js');
}

for (const loc of LOCALES) {
  if (!I18N[loc] || typeof I18N[loc] !== 'object') {
    fail(`Missing locale dictionary: ${loc}`);
  }
}

// 1. Verify default language & html lang mapping
if (DEFAULT_LANG !== 'en') {
  fail(`Expected DEFAULT_LANG to be "en", got "${DEFAULT_LANG}"`);
}
const expectedHtmlLang = { en: 'en', ja: 'ja', zh: 'zh-CN' };
for (const loc of LOCALES) {
  if (!HTML_LANG_MAP || HTML_LANG_MAP[loc] !== expectedHtmlLang[loc]) {
    fail(`Expected HTML_LANG_MAP.${loc} === "${expectedHtmlLang[loc]}", got "${HTML_LANG_MAP && HTML_LANG_MAP[loc]}"`);
  }
}

// 2. Verify identical key sets across en, ja, zh
const baseKeys = Object.keys(I18N.en).sort();
if (baseKeys.length === 0) {
  fail('I18N.en has no keys');
}

for (const loc of LOCALES) {
  const keys = Object.keys(I18N[loc]).sort();
  const baseSet = new Set(baseKeys);
  const locSet = new Set(keys);

  const missing = baseKeys.filter((k) => !locSet.has(k));
  const extra = keys.filter((k) => !baseSet.has(k));

  if (missing.length > 0) {
    fail(`Locale "${loc}" is missing ${missing.length} key(s): ${missing.join(', ')}`);
  }
  if (extra.length > 0) {
    fail(`Locale "${loc}" has ${extra.length} extra key(s): ${extra.join(', ')}`);
  }
}

// 3. Verify no empty values, matching types, and matching interpolation placeholders
function extractPlaceholders(str) {
  const matches = str.match(/\{[a-zA-Z0-9_]+\}/g) || [];
  return Array.from(new Set(matches)).sort();
}

for (const key of baseKeys) {
  const enVal = I18N.en[key];
  const enIsArr = Array.isArray(enVal);

  for (const loc of LOCALES) {
    const val = I18N[loc][key];
    if (enIsArr) {
      if (!Array.isArray(val) || val.length === 0) {
        fail(`Locale "${loc}" key "${key}" must be a non-empty array`);
      }
      for (let i = 0; i < val.length; i++) {
        if (typeof val[i] !== 'string' || val[i].trim().length === 0) {
          fail(`Locale "${loc}" key "${key}[${i}]" is empty or non-string`);
        }
      }
    } else {
      if (typeof val !== 'string' || val.trim().length === 0) {
        fail(`Locale "${loc}" key "${key}" is empty or non-string`);
      }
      const enPh = extractPlaceholders(enVal);
      const locPh = extractPlaceholders(val);
      if (enPh.join(',') !== locPh.join(',')) {
        fail(
          `Placeholder mismatch for "${key}" in "${loc}": expected [${enPh.join(', ')}], got [${locPh.join(', ')}]`
        );
      }
    }
  }
}

// 4. Verify all 12 VAD emotion words exist in all locales
const requiredEmotions = [
  'joy',
  'excitement',
  'awe',
  'pride',
  'relief',
  'contentment',
  'calm',
  'boredom',
  'sadness',
  'anxiety',
  'fear',
  'anger'
];
for (const em of requiredEmotions) {
  const k = `vad_em_${em}`;
  for (const loc of LOCALES) {
    if (!Object.prototype.hasOwnProperty.call(I18N[loc], k)) {
      fail(`Missing VAD emotion key "${k}" in "${loc}"`);
    }
  }
}

// 5. Verify every data-i18n, data-i18n-html, and data-i18n-aria key in index.html exists in all three
const htmlPath = path.join(__dirname, 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');

if (!/<html\s+lang="en">/i.test(html)) {
  fail('index.html must start with <html lang="en">');
}
if (!/Noto\+Sans\+JP/.test(html)) {
  fail('index.html must load Noto Sans JP from Google Fonts');
}

const attrRegex = /\b(data-i18n|data-i18n-html|data-i18n-aria)="([^"]+)"/g;
const htmlKeys = {
  'data-i18n': new Set(),
  'data-i18n-html': new Set(),
  'data-i18n-aria': new Set()
};

let match;
while ((match = attrRegex.exec(html)) !== null) {
  const attr = match[1];
  const key = match[2];
  htmlKeys[attr].add(key);

  for (const loc of LOCALES) {
    if (!Object.prototype.hasOwnProperty.call(I18N[loc], key)) {
      fail(`index.html attribute ${attr}="${key}" is missing from locale "${loc}"`);
    }
  }
}

// Verify 3-way language switcher exists in both header and mobile menu
const langToggleMatches = html.match(/class="lang-toggle\b[^"]*"/g) || [];
if (langToggleMatches.length < 2) {
  fail(`Expected at least 2 .lang-toggle controls (header + mobile menu), found ${langToggleMatches.length}`);
}
for (const loc of LOCALES) {
  const btnMatches = html.match(new RegExp(`data-lang="${loc}"`, 'g')) || [];
  if (btnMatches.length < 2) {
    fail(`Expected at least 2 data-lang="${loc}" buttons (header + mobile menu), found ${btnMatches.length}`);
  }
}

// Verify index.html fallback copy contains no leftover CJK text outside the switcher labels (日本語 / 中文)
const htmlWithoutLangButtons = html
  .replace(/data-lang="ja"[^>]*>日本語<\/button>/g, '')
  .replace(/data-lang="zh"[^>]*>中文<\/button>/g, '');
const leftoverCjk = htmlWithoutLangButtons.match(/[\u3040-\u30ff\u4e00-\u9fff]+/g);
if (leftoverCjk) {
  fail(`index.html contains non-English fallback CJK text: ${leftoverCjk.slice(0, 5).join(', ')}`);
}

// Verify no navigator.language detection in main.js
const mainJsSrc = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
if (/navigator\.language/.test(mainJsSrc)) {
  fail('main.js must not detect navigator.language (default must be EN on first load)');
}

console.log(`Checked locales: ${LOCALES.join(', ')} (${baseKeys.length} keys each, identical sets, no empty values).`);
console.log(
  `Verified index.html attributes: data-i18n=${htmlKeys['data-i18n'].size}, data-i18n-html=${htmlKeys['data-i18n-html'].size}, data-i18n-aria=${htmlKeys['data-i18n-aria'].size}.`
);
console.log(`Verified ${requiredEmotions.length} VAD emotion translations, English HTML fallback, Noto Sans JP font link, and 3-way switchers.`);
console.log('PASS: i18n self-test succeeded.');
