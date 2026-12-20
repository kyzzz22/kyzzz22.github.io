'use strict';

const assert = require('assert');
const {
  BUILT_IN_ANCHORS,
  QUICK_PICK_TERMS,
  createBuiltInLexicon,
  parseNRCVAD,
  lookupTerm,
  prefixSearch,
  findKNearest,
  compareWords,
  blendWords,
  computeHistograms,
  computePercentiles,
  sampleCloudIndices,
  countMatchingTerms
} = require('./main.js');

function approxEqual(actual, expected, eps, label) {
  const tol = typeof eps === 'number' ? eps : 1e-5;
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${label || 'value'}: expected ${expected} (±${tol}), got ${actual}`
  );
}

// 1. Verify exports & built-in illustrative anchors
assert.strictEqual(typeof parseNRCVAD, 'function', 'parseNRCVAD must be exported');
assert.strictEqual(typeof prefixSearch, 'function', 'prefixSearch must be exported');
assert.strictEqual(typeof findKNearest, 'function', 'findKNearest must be exported');
assert.strictEqual(typeof compareWords, 'function', 'compareWords must be exported');
assert.strictEqual(typeof blendWords, 'function', 'blendWords must be exported');
assert.strictEqual(BUILT_IN_ANCHORS.length, 12, 'Expected 12 built-in illustrative anchors');
assert.strictEqual(QUICK_PICK_TERMS.length, 16, 'Expected 16 quick-pick emotion terms');

const builtIn = createBuiltInLexicon();
assert.strictEqual(builtIn.size, 12, 'Built-in lexicon size mismatch');
assert.strictEqual(builtIn.meta.isBuiltIn, true, 'Built-in flag must be true');

// 2. Test v2.1 parser on a SYNTHETIC TSV string (NOT real NRC data)
// Includes UTF-8 BOM, CRLF line endings, header, multi-word terms, duplicate, blank & malformed lines.
const syntheticV2 = [
  '\uFEFFterm\tvalence\tarousal\tdominance',
  'joy\t0.900\t0.600\t0.700',
  'joyful\t0.850\t0.550\t0.650',
  'joyous celebration\t0.880\t0.720\t0.600',
  'anger\t-0.800\t0.850\t0.500',
  'fear\t-0.850\t0.750\t-0.750',
  'sadness\t-0.750\t-0.450\t-0.550',
  'calm\t0.450\t-0.800\t0.350',
  'neutral stone\t0.000\t0.000\t0.000',
  'cold feet\t-0.400\t0.450\t-0.500',
  '',
  '# comment line should be ignored',
  'malformed_row\tnot_a_number\t0.1\t0.2',
  'out_of_range\t3.5\t0.0\t0.0',
  'joy\t0.100\t0.100\t0.100' // duplicate lowercase should be ignored (keep first)
].join('\r\n');

const lexV2 = parseNRCVAD(syntheticV2, { fileName: 'synthetic-v2.1.txt' });
assert.strictEqual(lexV2.meta.valid, true, 'v2.1 parse should be valid');
assert.strictEqual(lexV2.meta.isBuiltIn, false, 'Parsed lexicon must not be marked built-in');
assert.strictEqual(lexV2.meta.version, 'v2.1', 'Should detect v2.1 [-1, 1] scale');
assert.strictEqual(lexV2.meta.rescaled, false, 'v2.1 should not be rescaled');
assert.strictEqual(lexV2.size, 9, 'Should parse 9 unique valid terms');
assert.strictEqual(lexV2.meta.skippedRows, 2, 'Should count 2 malformed/out-of-range rows');

const joyV2 = lookupTerm(lexV2, 'JOY');
assert.ok(joyV2, 'Case-insensitive lookupTerm should find joy');
approxEqual(joyV2.v, 0.9, 1e-5, 'joy valence (keep first duplicate)');
approxEqual(joyV2.a, 0.6, 1e-5, 'joy arousal');
approxEqual(joyV2.d, 0.7, 1e-5, 'joy dominance');

const mwe = lookupTerm(lexV2, 'cold feet');
assert.ok(mwe, 'Multi-word term should parse cleanly with tabs');
approxEqual(mwe.v, -0.4, 1e-5, 'cold feet valence');

// 3. Test v1 (0..1 scale) auto-detection and linear rescaling to [-1, 1]
const syntheticV1 = [
  'Word\tValence\tArousal\tDominance',
  'alpha\t1.000\t0.500\t0.000',
  'beta\t0.750\t0.250\t0.800',
  'gamma\t0.000\t1.000\t0.500'
].join('\n');

const lexV1 = parseNRCVAD(syntheticV1, { fileName: 'synthetic-v1.txt' });
assert.strictEqual(lexV1.meta.valid, true, 'v1 parse should be valid');
assert.strictEqual(lexV1.meta.version, 'v1', 'Should detect v1 [0, 1] scale');
assert.strictEqual(lexV1.meta.rescaled, true, 'v1 should set rescaled=true');
assert.strictEqual(lexV1.size, 3, 'Should parse 3 v1 rows');

const alpha = lookupTerm(lexV1, 'alpha');
approxEqual(alpha.v, 1.0, 1e-5, 'v1 alpha V=1.0 -> +1.0');
approxEqual(alpha.a, 0.0, 1e-5, 'v1 alpha A=0.5 -> 0.0');
approxEqual(alpha.d, -1.0, 1e-5, 'v1 alpha D=0.0 -> -1.0');

const beta = lookupTerm(lexV1, 'beta');
approxEqual(beta.v, 0.5, 1e-5, 'v1 beta V=0.75 -> +0.5');
approxEqual(beta.a, -0.5, 1e-5, 'v1 beta A=0.25 -> -0.5');
approxEqual(beta.d, 0.6, 1e-5, 'v1 beta D=0.80 -> +0.6');

// Also test headerless v1 file
const headerlessV1 = 'one\t0.5\t0.5\t0.5\ntwo\t1.0\t0.0\t1.0\n';
const lexV1NoHead = parseNRCVAD(headerlessV1);
assert.strictEqual(lexV1NoHead.size, 2, 'Headerless v1 should parse both rows');
assert.strictEqual(lexV1NoHead.meta.rescaled, true, 'Headerless v1 should rescale');
approxEqual(lookupTerm(lexV1NoHead, 'one').v, 0.0, 1e-5, 'Headerless v1 rescale');

// Invalid / empty input returns valid=false, size=0
const invalidLex = parseNRCVAD('just garbage text without numbers\nstill invalid');
assert.strictEqual(invalidLex.meta.valid, false, 'Invalid file should return valid=false');
assert.strictEqual(invalidLex.size, 0, 'Invalid file should have size 0');

// 4. Test prefixSearch (sorted binary search)
const joyPrefix = prefixSearch(lexV2, 'joy', 10);
assert.deepStrictEqual(
  joyPrefix.map((x) => x.term),
  ['joy', 'joyful', 'joyous celebration'],
  'Prefix search for "joy" should return sorted prefix matches'
);

const limitedPrefix = prefixSearch(lexV2, 'JOY', 2);
assert.strictEqual(limitedPrefix.length, 2, 'Prefix search must respect limit');
assert.strictEqual(limitedPrefix[0].term, 'joy', 'Exact match should appear first');

assert.deepStrictEqual(prefixSearch(lexV2, 'zzz', 5), [], 'Non-matching prefix should return []');
assert.deepStrictEqual(prefixSearch(lexV2, '   ', 5), [], 'Empty query should return []');

// 5. Test findKNearest (3D Euclidean) + quadrant & dominance filters
const nearJoy = findKNearest(lexV2, { v: 0.9, a: 0.6, d: 0.7 }, 3);
assert.strictEqual(nearJoy.length, 3, 'kNN should return k=3 neighbors');
assert.strictEqual(nearJoy[0].term, 'joy', 'Nearest word to joy coords must be joy');
approxEqual(nearJoy[0].dist, 0.0, 1e-5, 'Exact point distance must be 0');
assert.ok(nearJoy[0].dist <= nearJoy[1].dist && nearJoy[1].dist <= nearJoy[2].dist, 'kNN must be sorted ascending by distance');
assert.strictEqual(nearJoy[1].term, 'joyful', '2nd nearest to joy should be joyful');

// Verify exact 3D Euclidean math vs brute force
const expectedJoyJoyfulDist = Math.hypot(0.9 - 0.85, 0.6 - 0.55, 0.7 - 0.65);
approxEqual(nearJoy[1].dist, expectedJoyJoyfulDist, 1e-5, '3D Euclidean distance accuracy');

// Quadrant filter Q2 (-V, +A): anger (-0.8, 0.85, 0.5), fear (-0.85, 0.75, -0.75), cold feet (-0.4, 0.45, -0.5)
const q2Only = findKNearest(lexV2, { v: -0.5, a: 0.5, d: 0.0 }, 10, { quadrant: 'q2' });
assert.strictEqual(q2Only.length, 3, 'Q2 filter should return 3 matching terms');
for (const item of q2Only) {
  assert.ok(item.v < 0 && item.a >= 0, `Q2 item ${item.term} must have v < 0 and a >= 0`);
}

// Combined Quadrant Q2 + High Dominance (> 0.33): only anger qualifies
const q2HighD = findKNearest(lexV2, { v: -0.5, a: 0.5, d: 0.0 }, 10, { quadrant: 'q2', domRange: 'high' });
assert.strictEqual(q2HighD.length, 1, 'Q2 + High D filter should return only anger');
assert.strictEqual(q2HighD[0].term, 'anger');
assert.strictEqual(countMatchingTerms(lexV2, { quadrant: 'q2', domRange: 'high' }), 1);

// 6. Test compareWords
const angerV2 = lookupTerm(lexV2, 'anger');
const cmp = compareWords(joyV2, angerV2);
assert.ok(cmp, 'compareWords should return comparison object');
approxEqual(cmp.dv, -1.7, 1e-5, 'compare dv');
approxEqual(cmp.da, 0.25, 1e-5, 'compare da');
approxEqual(cmp.dd, -0.2, 1e-5, 'compare dd');
approxEqual(cmp.dist, Math.hypot(-1.7, 0.25, -0.2), 1e-5, 'compare 3D Euclidean distance');
approxEqual(cmp.midpoint.v, 0.05, 1e-5, 'compare midpoint v');

// 7. Test blendWords (2-word equal, 2-word weighted, 3-word weighted)
const sadV2 = lookupTerm(lexV2, 'sadness');
const calmV2 = lookupTerm(lexV2, 'calm');

const blend2 = blendWords([
  { term: joyV2.term, v: joyV2.v, a: joyV2.a, d: joyV2.d, weight: 50 },
  { term: sadV2.term, v: sadV2.v, a: sadV2.a, d: sadV2.d, weight: 50 }
]);
assert.ok(blend2, '2-word blend must succeed');
approxEqual(blend2.v, (0.9 + -0.75) / 2, 1e-5, '2-word blend V');
approxEqual(blend2.a, (0.6 + -0.45) / 2, 1e-5, '2-word blend A');
approxEqual(blend2.d, (0.7 + -0.55) / 2, 1e-5, '2-word blend D');

const blend3 = blendWords([
  { term: joyV2.term, v: joyV2.v, a: joyV2.a, d: joyV2.d, weight: 60 },
  { term: calmV2.term, v: calmV2.v, a: calmV2.a, d: calmV2.d, weight: 30 },
  { term: sadV2.term, v: sadV2.v, a: sadV2.a, d: sadV2.d, weight: 10 }
]);
assert.ok(blend3, '3-word blend must succeed');
approxEqual(blend3.v, 0.6 * 0.9 + 0.3 * 0.45 + 0.1 * -0.75, 1e-5, '3-word weighted blend V');
approxEqual(blend3.a, 0.6 * 0.6 + 0.3 * -0.8 + 0.1 * -0.45, 1e-5, '3-word weighted blend A');
approxEqual(blend3.d, 0.6 * 0.7 + 0.3 * 0.35 + 0.1 * -0.55, 1e-5, '3-word weighted blend D');

// Zero-weight entries are ignored cleanly
assert.strictEqual(
  blendWords([{ term: 'x', v: 0, a: 0, d: 0, weight: 0 }]),
  null,
  'Zero total weight blend should return null'
);

// Nearest to 50/50 joy+sadness (0.075, 0.075, 0.075) should be neutral stone (0, 0, 0)
const nearBlend = findKNearest(lexV2, blend2, 1);
assert.strictEqual(nearBlend[0].term, 'neutral stone', 'Nearest to 50/50 joy+sadness should be neutral stone');

// 8. Test histograms, percentiles & deterministic cloud sampling
const hist = computeHistograms(lexV2, 20);
let sumV = 0;
let sumA = 0;
let sumD = 0;
for (let i = 0; i < hist.binCount; i++) {
  sumV += hist.v[i];
  sumA += hist.a[i];
  sumD += hist.d[i];
}
assert.strictEqual(sumV, lexV2.size, 'Valence histogram counts must sum to lexicon size');
assert.strictEqual(sumA, lexV2.size, 'Arousal histogram counts must sum to lexicon size');
assert.strictEqual(sumD, lexV2.size, 'Dominance histogram counts must sum to lexicon size');

const pctJoy = computePercentiles(lexV2, joyV2);
const pctFear = computePercentiles(lexV2, lookupTerm(lexV2, 'fear'));
assert.ok(pctJoy.vPct > 90, `joy V percentile should be highest (>90), got ${pctJoy.vPct}`);
assert.ok(pctFear.vPct < 10, `fear V percentile should be lowest (<10), got ${pctFear.vPct}`);

const s1 = sampleCloudIndices(lexV2, 5, 123);
const s2 = sampleCloudIndices(lexV2, 5, 123);
assert.strictEqual(s1.length, 5, 'Cloud sampling must cap at maxPoints');
assert.deepStrictEqual(Array.from(s1), Array.from(s2), 'Cloud sampling must be deterministic for fixed seed');

console.log('Verified: parseNRCVAD (v2.1 + v1 rescaling + headerless + malformed handling), prefixSearch, findKNearest (+ filters), compareWords, blendWords, histograms/percentiles, cloud sampling.');
console.log('PASS: VAD Explorer unit self-test succeeded.');
