(function () {
  'use strict';

  /* ========================================================================
     0. Pure VAD Lexicon Engine (Browser + Node testable)
     Supports real NRC-VAD Lexicon v2.1 ([-1, 1] TSV) and v1 ([0, 1] auto-
     rescaled to [-1, 1]) loaded locally in the browser, plus small built-in
     illustrative anchors prior to file load.
     ======================================================================== */

  // Approximate illustrative V, A, D anchors in [-1, 1] (NOT real NRC data)
  const BUILT_IN_ANCHORS = [
    { term: 'joy',         v:  0.84, a:  0.52, d:  0.58 },
    { term: 'excitement',  v:  0.74, a:  0.86, d:  0.52 },
    { term: 'awe',         v:  0.46, a:  0.64, d: -0.34 },
    { term: 'pride',       v:  0.66, a:  0.20, d:  0.82 },
    { term: 'relief',      v:  0.56, a: -0.28, d:  0.32 },
    { term: 'contentment', v:  0.76, a: -0.48, d:  0.46 },
    { term: 'calm',        v:  0.42, a: -0.76, d:  0.30 },
    { term: 'boredom',     v: -0.44, a: -0.76, d: -0.24 },
    { term: 'sadness',     v: -0.78, a: -0.46, d: -0.60 },
    { term: 'anxiety',     v: -0.54, a:  0.52, d: -0.54 },
    { term: 'fear',        v: -0.84, a:  0.72, d: -0.74 },
    { term: 'anger',       v: -0.72, a:  0.84, d:  0.52 }
  ];

  // Common emotion terms for the quick-pick "Index of terms" strip
  const QUICK_PICK_TERMS = [
    'joy',
    'anger',
    'fear',
    'sadness',
    'calm',
    'bored',
    'excited',
    'relieved',
    'content',
    'anxious',
    'love',
    'disgust',
    'surprise',
    'pride',
    'shame',
    'loneliness'
  ];

  function clampNum(val, min, max) {
    return val < min ? min : val > max ? max : val;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function sampleCloudIndices(lexicon, maxPoints, seed) {
    const n = lexicon ? lexicon.size : 0;
    const cap = typeof maxPoints === 'number' && maxPoints > 0 ? Math.floor(maxPoints) : 3000;
    if (n <= 0) return new Int32Array(0);
    if (n <= cap) {
      const all = new Int32Array(n);
      for (let i = 0; i < n; i++) all[i] = i;
      return all;
    }

    // Deterministic Algorithm R reservoir sampling (O(N) time, O(cap) memory)
    const rng = mulberry32(typeof seed === 'number' ? seed : 42);
    const out = new Int32Array(cap);
    for (let i = 0; i < cap; i++) out[i] = i;
    for (let i = cap; i < n; i++) {
      const j = Math.floor(rng() * (i + 1));
      if (j < cap) out[j] = i;
    }
    return out;
  }

  function computeHistograms(lexicon, binCount) {
    const bins = typeof binCount === 'number' && binCount >= 4 ? Math.floor(binCount) : 24;
    const hv = new Uint32Array(bins);
    const ha = new Uint32Array(bins);
    const hd = new Uint32Array(bins);
    const n = lexicon ? lexicon.size : 0;

    if (n > 0) {
      const vs = lexicon.v;
      const as = lexicon.a;
      const ds = lexicon.d;
      const scale = bins / 2;
      for (let i = 0; i < n; i++) {
        const bv = Math.min(bins - 1, Math.max(0, Math.floor((vs[i] + 1) * scale)));
        const ba = Math.min(bins - 1, Math.max(0, Math.floor((as[i] + 1) * scale)));
        const bd = Math.min(bins - 1, Math.max(0, Math.floor((ds[i] + 1) * scale)));
        hv[bv] += 1;
        ha[ba] += 1;
        hd[bd] += 1;
      }
    }

    let maxV = 0;
    let maxA = 0;
    let maxD = 0;
    for (let b = 0; b < bins; b++) {
      if (hv[b] > maxV) maxV = hv[b];
      if (ha[b] > maxA) maxA = ha[b];
      if (hd[b] > maxD) maxD = hd[b];
    }

    return {
      binCount: bins,
      v: hv,
      a: ha,
      d: hd,
      maxV: maxV,
      maxA: maxA,
      maxD: maxD,
      total: n
    };
  }

  function lowerBoundFloat(arr, target) {
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (arr[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function upperBoundFloat(arr, target) {
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (arr[mid] <= target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function percentileInSorted(sortedArr, val) {
    const n = sortedArr.length;
    if (!n) return 0;
    const lo = lowerBoundFloat(sortedArr, val);
    const hi = upperBoundFloat(sortedArr, val);
    const rank = lo + 0.5 * (hi - lo);
    return clampNum((rank / n) * 100, 0, 100);
  }

  function computePercentiles(lexicon, point) {
    if (!lexicon || !lexicon.size || !point) {
      return { vPct: 0, aPct: 0, dPct: 0 };
    }
    return {
      vPct: percentileInSorted(lexicon.sortedV, point.v),
      aPct: percentileInSorted(lexicon.sortedA, point.a),
      dPct: percentileInSorted(lexicon.sortedD, point.d)
    };
  }

  function buildLexicon(rows, meta) {
    const list = Array.isArray(rows) ? rows : [];
    const seen = new Set();
    const deduped = [];

    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (!r || typeof r.term !== 'string') continue;
      const term = r.term.trim();
      if (!term) continue;
      const lower = term.toLowerCase();
      if (seen.has(lower)) continue;
      if (!Number.isFinite(r.v) || !Number.isFinite(r.a) || !Number.isFinite(r.d)) continue;
      seen.add(lower);
      deduped.push({
        term: term,
        lower: lower,
        v: clampNum(r.v, -1, 1),
        a: clampNum(r.a, -1, 1),
        d: clampNum(r.d, -1, 1)
      });
    }

    // Strict code-point sort matching JS `<` / `>` for fast binary search
    deduped.sort(function (x, y) {
      return x.lower < y.lower ? -1 : x.lower > y.lower ? 1 : 0;
    });

    const n = deduped.length;
    const terms = new Array(n);
    const termsLower = new Array(n);
    const v = new Float32Array(n);
    const a = new Float32Array(n);
    const d = new Float32Array(n);
    const termIndex = new Map();

    for (let i = 0; i < n; i++) {
      const item = deduped[i];
      terms[i] = item.term;
      termsLower[i] = item.lower;
      v[i] = item.v;
      a[i] = item.a;
      d[i] = item.d;
      termIndex.set(item.lower, i);
    }

    const sortedV = new Float32Array(v);
    const sortedA = new Float32Array(a);
    const sortedD = new Float32Array(d);
    sortedV.sort();
    sortedA.sort();
    sortedD.sort();

    const lex = {
      size: n,
      terms: terms,
      termsLower: termsLower,
      v: v,
      a: a,
      d: d,
      termIndex: termIndex,
      sortedV: sortedV,
      sortedA: sortedA,
      sortedD: sortedD,
      histograms: null,
      cloudIndices: null,
      meta: Object.assign(
        {
          isBuiltIn: false,
          valid: n > 0,
          version: 'v2.1',
          scale: '-1-1',
          rescaled: false,
          fileName: '',
          skippedRows: 0
        },
        meta || {}
      )
    };

    lex.histograms = computeHistograms(lex, 24);
    lex.cloudIndices = sampleCloudIndices(lex, 3000, 42);
    return lex;
  }

  function createBuiltInLexicon() {
    return buildLexicon(BUILT_IN_ANCHORS, {
      isBuiltIn: true,
      valid: true,
      version: 'illustrative',
      scale: '-1-1',
      rescaled: false,
      fileName: '',
      skippedRows: 0
    });
  }

  function parseNRCVAD(text, options) {
    const opts = options || {};
    const fileName = typeof opts.fileName === 'string' ? opts.fileName : '';
    if (typeof text !== 'string' || !text.trim()) {
      return buildLexicon([], {
        isBuiltIn: false,
        valid: false,
        version: 'unknown',
        scale: '-1-1',
        rescaled: false,
        fileName: fileName,
        skippedRows: 0
      });
    }

    const cleaned = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
    const lines = cleaned.split(/\r?\n/);
    const parsedRows = [];
    let minVal = Infinity;
    let maxVal = -Infinity;
    let skippedRows = 0;
    let sawFirstNonEmpty = false;

    const wsFallbackRe = /^(.+?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)$/;

    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i].trim();
      if (!rawLine || rawLine.charCodeAt(0) === 35 /* '#' */) continue;

      let term = '';
      let vNum = NaN;
      let aNum = NaN;
      let dNum = NaN;

      const tabIdx = rawLine.indexOf('\t');
      if (tabIdx !== -1) {
        const parts = rawLine.split('\t');
        if (parts.length >= 4) {
          term = parts[0].trim();
          vNum = Number(parts[1].trim());
          aNum = Number(parts[2].trim());
          dNum = Number(parts[3].trim());
        }
      } else {
        const m = wsFallbackRe.exec(rawLine);
        if (m) {
          term = m[1].trim();
          vNum = Number(m[2]);
          aNum = Number(m[3]);
          dNum = Number(m[4]);
        }
      }

      const isHeader =
        !sawFirstNonEmpty &&
        (!Number.isFinite(vNum) || !Number.isFinite(aNum) || !Number.isFinite(dNum));
      sawFirstNonEmpty = true;

      if (isHeader) {
        continue;
      }

      if (
        !term ||
        !Number.isFinite(vNum) ||
        !Number.isFinite(aNum) ||
        !Number.isFinite(dNum) ||
        vNum < -1.05 ||
        vNum > 1.05 ||
        aNum < -1.05 ||
        aNum > 1.05 ||
        dNum < -1.05 ||
        dNum > 1.05
      ) {
        skippedRows += 1;
        continue;
      }

      if (vNum < minVal) minVal = vNum;
      if (aNum < minVal) minVal = aNum;
      if (dNum < minVal) minVal = dNum;
      if (vNum > maxVal) maxVal = vNum;
      if (aNum > maxVal) maxVal = aNum;
      if (dNum > maxVal) maxVal = dNum;

      parsedRows.push({ term: term, v: vNum, a: aNum, d: dNum });
    }

    if (!parsedRows.length) {
      return buildLexicon([], {
        isBuiltIn: false,
        valid: false,
        version: 'unknown',
        scale: '-1-1',
        rescaled: false,
        fileName: fileName,
        skippedRows: skippedRows
      });
    }

    // Auto-detect NRC-VAD v1 (0..1 scale) and rescale linearly to [-1, 1]
    const isV1 = minVal >= 0 && maxVal <= 1.0001;
    if (isV1) {
      for (let i = 0; i < parsedRows.length; i++) {
        parsedRows[i].v = clampNum(parsedRows[i].v * 2 - 1, -1, 1);
        parsedRows[i].a = clampNum(parsedRows[i].a * 2 - 1, -1, 1);
        parsedRows[i].d = clampNum(parsedRows[i].d * 2 - 1, -1, 1);
      }
    }

    return buildLexicon(parsedRows, {
      isBuiltIn: false,
      valid: true,
      version: isV1 ? 'v1' : 'v2.1',
      scale: isV1 ? '0-1' : '-1-1',
      rescaled: isV1,
      fileName: fileName,
      skippedRows: skippedRows
    });
  }

  function lookupTerm(lexicon, query) {
    if (!lexicon || !lexicon.size || typeof query !== 'string') return null;
    const key = query.trim().toLowerCase();
    if (!key) return null;
    const idx = lexicon.termIndex.get(key);
    if (typeof idx !== 'number') return null;
    return {
      index: idx,
      term: lexicon.terms[idx],
      v: lexicon.v[idx],
      a: lexicon.a[idx],
      d: lexicon.d[idx]
    };
  }

  function prefixSearch(lexicon, query, limit) {
    const cap = typeof limit === 'number' && limit > 0 ? Math.floor(limit) : 12;
    if (!lexicon || !lexicon.size || typeof query !== 'string') return [];
    const q = query.trim().toLowerCase();
    if (!q) return [];

    const arr = lexicon.termsLower;
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (arr[mid] < q) lo = mid + 1;
      else hi = mid;
    }

    const out = [];
    for (let i = lo; i < arr.length && out.length < cap; i++) {
      if (!arr[i].startsWith(q)) break;
      out.push({
        index: i,
        term: lexicon.terms[i],
        v: lexicon.v[i],
        a: lexicon.a[i],
        d: lexicon.d[i]
      });
    }
    return out;
  }

  function getDominanceBounds(filter) {
    if (!filter) return { min: -1, max: 1 };
    if (typeof filter.domMin === 'number' || typeof filter.domMax === 'number') {
      return {
        min: typeof filter.domMin === 'number' ? filter.domMin : -1,
        max: typeof filter.domMax === 'number' ? filter.domMax : 1
      };
    }
    if (filter.domRange === 'low') return { min: -1, max: -0.33 };
    if (filter.domRange === 'mid') return { min: -0.33, max: 0.33 };
    if (filter.domRange === 'high') return { min: 0.33, max: 1 };
    return { min: -1, max: 1 };
  }

  function matchesFilter(v, a, d, filter) {
    if (!filter) return true;
    const q = filter.quadrant || 'all';
    if (q === 'q1' && !(v >= 0 && a >= 0)) return false;
    if (q === 'q2' && !(v < 0 && a >= 0)) return false;
    if (q === 'q3' && !(v < 0 && a < 0)) return false;
    if (q === 'q4' && !(v >= 0 && a < 0)) return false;

    const bounds = getDominanceBounds(filter);
    if (filter.domRange === 'low') {
      if (!(d < bounds.max)) return false;
    } else if (filter.domRange === 'high') {
      if (!(d > bounds.min)) return false;
    } else if (d < bounds.min || d > bounds.max) {
      return false;
    }
    return true;
  }

  function countMatchingTerms(lexicon, filter) {
    if (!lexicon || !lexicon.size) return 0;
    const noQuad = !filter || !filter.quadrant || filter.quadrant === 'all';
    const noDom =
      !filter ||
      ((!filter.domRange || filter.domRange === 'all') &&
        typeof filter.domMin !== 'number' &&
        typeof filter.domMax !== 'number');
    if (noQuad && noDom) return lexicon.size;

    const vs = lexicon.v;
    const as = lexicon.a;
    const ds = lexicon.d;
    let count = 0;
    for (let i = 0; i < lexicon.size; i++) {
      if (matchesFilter(vs[i], as[i], ds[i], filter)) count += 1;
    }
    return count;
  }

  function findKNearest(lexicon, target, k, filter) {
    if (!lexicon || !lexicon.size || !target) return [];
    const cap = Math.max(1, Math.min(100, Math.floor(typeof k === 'number' ? k : 8)));
    const tv = Number(target.v) || 0;
    const ta = Number(target.a) || 0;
    const td = Number(target.d) || 0;

    const hasFilter = Boolean(
      filter &&
        ((filter.quadrant && filter.quadrant !== 'all') ||
          (filter.domRange && filter.domRange !== 'all') ||
          typeof filter.domMin === 'number' ||
          typeof filter.domMax === 'number')
    );

    const excludeSet =
      filter && filter.excludeTerms
        ? filter.excludeTerms instanceof Set
          ? filter.excludeTerms
          : new Set(filter.excludeTerms.map(function (s) { return String(s).toLowerCase(); }))
        : null;

    const bestIdx = new Int32Array(cap);
    const bestDistSq = new Float64Array(cap);
    let filled = 0;
    let worstDistSq = Infinity;

    const vs = lexicon.v;
    const as = lexicon.a;
    const ds = lexicon.d;
    const lowers = lexicon.termsLower;
    const n = lexicon.size;

    for (let i = 0; i < n; i++) {
      const vi = vs[i];
      const ai = as[i];
      const di = ds[i];

      if (hasFilter && !matchesFilter(vi, ai, di, filter)) continue;
      if (excludeSet && excludeSet.has(lowers[i])) continue;

      const dv = vi - tv;
      const da = ai - ta;
      const dd = di - td;
      const distSq = dv * dv + da * da + dd * dd;

      if (filled < cap) {
        let pos = filled;
        while (pos > 0 && bestDistSq[pos - 1] > distSq) {
          bestDistSq[pos] = bestDistSq[pos - 1];
          bestIdx[pos] = bestIdx[pos - 1];
          pos -= 1;
        }
        bestDistSq[pos] = distSq;
        bestIdx[pos] = i;
        filled += 1;
        if (filled === cap) {
          worstDistSq = bestDistSq[cap - 1];
        }
      } else if (distSq < worstDistSq) {
        let pos = cap - 1;
        while (pos > 0 && bestDistSq[pos - 1] > distSq) {
          bestDistSq[pos] = bestDistSq[pos - 1];
          bestIdx[pos] = bestIdx[pos - 1];
          pos -= 1;
        }
        bestDistSq[pos] = distSq;
        bestIdx[pos] = i;
        worstDistSq = bestDistSq[cap - 1];
      }
    }

    const out = new Array(filled);
    for (let i = 0; i < filled; i++) {
      const idx = bestIdx[i];
      out[i] = {
        index: idx,
        term: lexicon.terms[idx],
        v: vs[idx],
        a: as[idx],
        d: ds[idx],
        dist: Math.sqrt(bestDistSq[i])
      };
    }
    return out;
  }

  function compareWords(wordA, wordB) {
    if (
      !wordA ||
      !wordB ||
      !Number.isFinite(wordA.v) ||
      !Number.isFinite(wordA.a) ||
      !Number.isFinite(wordA.d) ||
      !Number.isFinite(wordB.v) ||
      !Number.isFinite(wordB.a) ||
      !Number.isFinite(wordB.d)
    ) {
      return null;
    }

    const dv = wordB.v - wordA.v;
    const da = wordB.a - wordA.a;
    const dd = wordB.d - wordA.d;
    const dist = Math.hypot(dv, da, dd);

    return {
      a: wordA,
      b: wordB,
      dv: dv,
      da: da,
      dd: dd,
      dist: dist,
      midpoint: {
        v: (wordA.v + wordB.v) / 2,
        a: (wordA.a + wordB.a) / 2,
        d: (wordA.d + wordB.d) / 2
      }
    };
  }

  function blendWords(items) {
    if (!Array.isArray(items) || !items.length) return null;
    const valid = [];
    let totalWeight = 0;

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it) continue;
      const w = Number(it.weight);
      if (
        !Number.isFinite(w) ||
        w <= 0 ||
        !Number.isFinite(it.v) ||
        !Number.isFinite(it.a) ||
        !Number.isFinite(it.d)
      ) {
        continue;
      }
      valid.push({
        term: it.term || '',
        index: typeof it.index === 'number' ? it.index : -1,
        v: it.v,
        a: it.a,
        d: it.d,
        weight: w
      });
      totalWeight += w;
    }

    if (!valid.length || totalWeight <= 0) return null;

    let v = 0;
    let a = 0;
    let d = 0;
    const normalizedWeights = new Array(valid.length);

    for (let i = 0; i < valid.length; i++) {
      const nw = valid[i].weight / totalWeight;
      normalizedWeights[i] = nw;
      v += valid[i].v * nw;
      a += valid[i].a * nw;
      d += valid[i].d * nw;
    }

    return {
      v: clampNum(v, -1, 1),
      a: clampNum(a, -1, 1),
      d: clampNum(d, -1, 1),
      totalWeight: totalWeight,
      normalizedWeights: normalizedWeights,
      sources: valid
    };
  }

  /* ========================================================================
     1. Trilingual Dictionary (Default: EN; supports EN / 日本語 / 中文)
     Pure data declared before Node exports so test-i18n.js can inspect it.
     ======================================================================== */

  const SUPPORTED_LANGS = ['en', 'ja', 'zh'];
  const DEFAULT_LANG = 'en';
  const LANG_STORAGE_KEY = 'ky_site_lang';
  const HTML_LANG_MAP = {
    en: 'en',
    ja: 'ja',
    zh: 'zh-CN'
  };

  const I18N = {
    en: {
      page_title: 'ky — amor fati | Emotion & Physiology Research',
      vad_page_title: 'VAD Explorer — ky',
      vad_back_home: '← Back to Naiwa Verse',
      vad_only_title: 'VAD Emotion Universe',
      vad_only_lead:
        'Explore Valence × Arousal × Dominance in 3D locally in your browser — search nearest neighbors, compare word distances, and blend emotions.',
      meta_description:
        'ky — Researching whether physiological signals (heart rate, skin conductance, EEG) reflect emotion or the stimulus itself, alongside open-source research data tools.',

      skip_link: 'Skip to main content',
      nav_about: 'About',
      nav_research: 'Research',
      nav_projects: 'Projects',
      nav_lab: 'Interactive Lab',
      mobile_lang_label: 'Language',

      aria_brand_home: 'ky home',
      aria_primary_nav: 'Primary navigation',
      aria_github_profile: 'GitHub profile kyzzz22',
      aria_footer_github: 'GitHub profile kyzzz22 (opens in a new tab)',
      aria_lang_switch: 'Language switch',
      aria_nav_toggle: 'Toggle navigation menu',
      aria_hero_telemetry: 'Research domain illustration',
      aria_scroll_about: 'Scroll to About section',
      aria_pipeline_stages: 'Research data pipeline stages',
      aria_vad_dropzone: 'Load NRC-VAD lexicon locally',
      aria_vad_file_input: 'Choose NRC-VAD lexicon file',
      aria_vad_search: 'Search English lexicon terms',
      aria_vad_suggestions: 'Search suggestions',
      aria_vad_quick_chips: 'Common emotion terms index',
      aria_vad_quad_filter: 'Quadrant filter',
      aria_vad_dom_filter: 'Dominance range filter',
      aria_vad_drag_mode: 'Canvas pointer mode',
      aria_vad_camera_controls: '3D view and zoom controls',
      aria_vad_zoom_out: 'Zoom out',
      aria_vad_zoom_in: 'Zoom in',
      aria_vad_view_reset: 'Reset 3D view',
      aria_vad_canvas:
        'Interactive 3D Valence, Arousal, and Dominance scatter plot. Drag to rotate, drag probe orb or click to probe, scroll to zoom, or use arrow keys.',
      aria_vad_hist_v: 'Valence distribution histogram',
      aria_vad_hist_a: 'Arousal distribution histogram',
      aria_vad_hist_d: 'Dominance distribution histogram',
      aria_vad_mode_tabs: 'VAD Explorer modes',
      aria_vad_coords: 'Current VAD coordinates',
      aria_vad_swap: 'Swap Word A and Word B',
      aria_vad_cmp_presets: 'Sample word pairs',
      aria_vad_blend_wt1: 'Weight for word 1',
      aria_vad_blend_wt2: 'Weight for word 2',
      aria_vad_blend_wt3: 'Weight for word 3',
      aria_vad_blend_clear3: 'Clear word 3',
      aria_vad_blend_presets: 'Sample emotion blends',
      aria_vad_blend_coords: 'Blended VAD coordinates',
      aria_recovery_canvas: 'Simulated physiological exponential recovery curve after a stimulus',
      aria_signal_type: 'Physiological signal type',

      hero_eyebrow: 'Researcher · Emotion & physiology',
      hero_tagline: 'Does the body read emotion — or just the movie?',
      hero_summary:
        'In public emotional-film datasets, a classifier (an algorithm that predicts categories from signals) that seems to read emotion from <strong>heart rate</strong>, <strong>skin conductance</strong>, and <strong>EEG</strong> is often just recognizing which film clip was playing. My research builds a careful procedure to separate stimulus information from emotion information — alongside open-source tools for research data workflows.',
      hero_cta_research: 'Read the Research',
      hero_scope_title: 'signal.scope // preview',
      hero_sim_badge: 'Simulation — not real data',

      metric_k_split: 'CONTROL',
      metric_v_split: 'Clip Held-Out',
      metric_k_space: 'MODEL',
      metric_k_stack: 'STACK',
      metric_v_stack: 'Design → Viz',
      field_hint: 'Field: hover to repel · hold click to attract',

      about_index: '01 // ABOUT',
      about_title: 'Research & Engineering Focus',
      about_lead: 'Bridging affective psychology, biosignal measurement, and reproducible software infrastructure.',
      about_c1_badge: 'Focus',
      about_c1_title: 'Researcher',
      about_c1_desc:
        'Focused on empirical study design and quantitative modeling of human affective states.',
      about_c2_badge: 'Affect × Biosignals',
      about_c2_title: 'Emotion & Physiology Research',
      about_c2_desc:
        'Investigating how emotion words, subjective ratings, and physiological signals relate — covering <strong>VAD semantic spaces</strong>, <strong>HR/SCL recovery trajectories</strong>, and cross-dataset evaluation.',
      about_c3_badge: 'End-to-End',
      about_c3_title: 'Research Data Platforms',
      about_c3_desc: 'Designing and building reliable research data tooling across the complete experimental lifecycle:',
      pipe_1: 'Design',
      pipe_2: 'Collection',
      pipe_3: 'Storage',
      pipe_4: 'Analysis',
      pipe_5: 'Visualization',

      res_index: '02 // RESEARCH',
      res_title: 'What I Research',
      res_lead: 'Current answer first, then the reasoning chain — in plain language.',
      res_q_kicker: 'HEADLINE QUESTION',
      res_conclusion_first: 'Answer First',
      res_headline_q:
        'Can physiological signals (heart rate, skin conductance, EEG) tell what emotion a person feels — or do they only tell what they were looking at?',
      res_jargon_gloss:
        '<strong>Plain terms:</strong> classifier = an algorithm that predicts a category from input signals; skin conductance (SCL) = tiny shifts in sweat-driven skin conductivity; EEG = scalp brainwave recordings; chance level = no better than random guessing.',
      res_answer_label: 'Plain-language answer so far',
      res_answer_body:
        'In public datasets (DEAP, DREAMER, AMIGOS, ECSMP and others), a classifier that seems to read emotion from the body is mostly reading the <strong>stimulus</strong> (the film clip) — when the same clips and people are handled carefully, emotion-specific signal falls to chance level. So the contribution is a careful procedure to separate "stimulus information" from "emotion information", plus an honest map of what public data can and cannot say.',
      res_jump_vad: 'Explore emotion words in the interactive VAD Explorer below',

      res_lines_kicker: 'THREE RESEARCH LINES',
      res_lines_title: 'Three Angles on the Problem',
      lbl_question: 'Question',
      lbl_how: 'How',
      lbl_status: 'Current progress',

      res_l1_title: 'Words vs. experience',
      res_l1_q:
        'Do the Valence (pleasantness), Arousal (activation), and Dominance (sense of control) coordinates of emotion words in the NRC-VAD lexicon match how people rate what they felt after watching films?',
      res_l1_how: 'Compare NRC-VAD emotion-word coordinates with how people rate what they felt after watching films across datasets.',
      res_l1_status:
        'Valence and Arousal match strongly across datasets; Dominance is unstable — in one dataset it behaves like arousal, suggesting people interpret the "dominance" scale differently.',

      res_l2_title: 'Recovery after a stimulus',
      res_l2_q: 'After a scary clip, how do heart rate (HR) and skin conductance (SCL) return to baseline, and is that recovery a stable personal trait?',
      res_l2_how: 'Examine post-stimulus HR and SCL time courses against personal baselines, looking at reaction size and recovery speed.',
      res_l2_status: 'Reaction size is repeatable within a person; recovery speed is not (so far).',

      res_l3_title: 'A model of physiology & emotion',
      res_l3_q: 'Is there any structure in the body signals that survives across people, stimuli, and datasets?',
      res_l3_how: 'Test across four datasets under stricter controls (handling the same clips and people carefully) whether any signal structure survives.',
      res_l3_status:
        'For valence and arousal, results sit at chance level across four datasets; positive findings shrink or vanish under stricter controls, and negative results are reported as results.',

      res_tl_kicker: 'THE REASONING CHAIN',
      res_tl_title: 'How the question changed',
      res_tl_1: 'Started with in-car environment &amp; comfort — too broad, <strong>so</strong> narrowed to the meaning of emotion words vs. experience.',
      res_tl_2: 'Static ratings were weak, <strong>so</strong> turned to time courses and personal baselines.',
      res_tl_3: 'Moved to a physiology-model line.',
      res_tl_4: 'Tested whether the signal reflects emotion or the film.',
      res_tl_5: 'Found the signal is mostly the film, <strong>so</strong> the claim became a separation procedure.',
      res_tl_note: 'Dropped branches are kept on record.',

      res_princ_kicker: 'PRINCIPLES',
      res_princ_title: 'How the Work Is Checked',
      res_princ_1: '<strong>Pre-register the test before looking</strong>: lock in split rules and criteria before inspecting outcomes.',
      res_princ_2: '<strong>Report null results</strong>: chance-level outcomes are reported as findings, not hidden away.',
      res_princ_3: '<strong>Every claim traceable to a source file</strong>: each claim can be traced back to a source file.',

      res_status_pill: 'WORK IN PROGRESS',
      res_status_title: 'Current Status',
      res_status_body: 'Research in progress. Results shown are work in progress, not peer-reviewed.',

      proj_index: '03 // PROJECTS',
      proj_title: 'Selected Open-Source Work',
      proj_lead: 'Systems for physiological data management, local-first experimentation, image tooling, and visual accessibility.',
      proj_1_desc:
        'Research data platform uniting <strong>VictoriaMetrics</strong>, <strong>MongoDB</strong>, and <strong>PostgreSQL</strong> behind a unified LAN web UI for high-frequency biosignals, experiment metadata, and structured datasets.',
      proj_2_desc:
        'Local-first visual experiment workflow system built for behavioral & physiological research — authoring, orchestrating, and inspecting structured multi-stage protocols offline.',
      proj_3_desc:
        'Photo-to-woodcut image processing app supporting independent black and color plates, automatic person color protection, and interactive manual region editing.',
      proj_4_desc:
        'Chrome extension for color vision deficiency applying real-time CSS color-matrix filters across web pages with smoothly adjustable correction intensity.',

      lab_index: '04 // INTERACTIVE LAB',
      lab_title: 'Interactive Lab',
      lab_lead:
        'Explore dimensional affect locally with the NRC-VAD Explorer, and inspect idealized post-stimulus HR/SCL recovery curves.',
      sim_badge: 'Simulation — illustrative, not study data',

      vad_kicker: 'LAB 01 · AFFECTIVE LEXICON',
      vad_title: 'VAD Explorer',
      vad_badge_illustrative: 'Illustrative — not NRC data',
      vad_badge_loaded_v2: 'NRC-VAD v2.1 loaded · {n} terms',
      vad_badge_loaded_v1: 'NRC-VAD v1 (rescaled) loaded · {n} terms',
      vad_subtitle:
        'Explore Valence × Arousal × Dominance in 3D. Load the NRC-VAD Lexicon v2.1 locally in your browser to search ~55k English terms, inspect nearest neighbors, compare words, and blend emotions.',
      vad_load_btn: 'Load NRC-VAD file',
      vad_reset_lex: 'Use illustrative anchors',
      vad_download_link: 'Download NRC-VAD Lexicon ↗',
      vad_drop_hint: 'Or drag & drop NRC-VAD-Lexicon-v2.1.txt here (v1 0–1 files auto-rescaled to [-1, 1]).',
      vad_local_note: 'Processed 100% locally in your browser — nothing is uploaded.',
      vad_status_illustrative: '{n} illustrative anchors active',
      vad_status_loaded_v2: 'NRC-VAD v2.1 · {n} terms loaded (local)',
      vad_status_loaded_v1: 'NRC-VAD v1 (0–1 → [-1, 1]) · {n} terms loaded (local)',
      vad_status_error: 'Could not parse valid VAD rows from "{name}". Expected tab-separated term, valence, arousal, dominance.',
      vad_live_loaded: 'Loaded {n} terms locally from {name}.',
      vad_live_reset: 'Switched back to {n} built-in illustrative anchors.',

      vad_search_label: 'Search English terms',
      vad_search_placeholder: 'Search English terms (prefix autocomplete)...',
      vad_pin_btn: 'Pin label',
      vad_pinned_label: 'Highlighted',
      vad_clear_pins: 'Clear',
      vad_index_label: 'Index of terms',
      vad_chip_need_lex: 'Load NRC-VAD lexicon to explore "{term}"',
      vad_unpin_aria: 'Remove highlight for {term}',

      vad_filter_quad_lbl: 'Quadrant',
      vad_filter_all: 'All',
      vad_filter_q1: '+V +A',
      vad_filter_q2: '−V +A',
      vad_filter_q3: '−V −A',
      vad_filter_q4: '+V −A',
      vad_filter_dom_lbl: 'Dominance',
      vad_dom_all: 'All D',
      vad_dom_low: 'Low D',
      vad_dom_mid: 'Mid D',
      vad_dom_high: 'High D',
      vad_filter_count_fmt: '{shown} / {total}',

      vad_drag_orbit: 'Rotate 3D',
      vad_drag_probe: 'Drag Probe',
      vad_view_front: 'V×A',
      vad_view_iso: '3D',
      vad_view_top: 'V×D',
      vad_cloud_all: '{n} points',
      vad_cloud_sampled: '{shown} sampled of {total}',
      vad_canvas_hint: 'Drag to rotate 3D · Drag orb or click to probe V×A · Scroll to zoom · Arrow / [ ] / Q E keys',

      vad_hist_title: 'Lexicon Distributions & Percentiles',
      vad_axis_v_short: 'Valence (V)',
      vad_axis_a_short: 'Arousal (A)',
      vad_axis_d_short: 'Dominance (D)',
      vad_pct_fmt: '{val} · {pct}%ile',
      vad_probe_label: 'Probe',
      vad_blend_point_label: 'Blend',

      vad_mode_probe: 'Probe & kNN',
      vad_mode_compare: 'Compare',
      vad_mode_blend: 'Blend',
      vad_nearest_kicker: 'NEAREST WORD',
      vad_dom_label: 'Dominance (D)',
      vad_dom_min: '-1.0 Submissive (small, dim)',
      vad_dom_max: '+1.0 Dominant (large, bright)',
      vad_k_label: 'Nearest neighbors (k)',
      vad_neighbors_title: 'Nearest Words (3D Euclidean)',
      vad_no_matches: 'No terms match the current filter.',
      vad_ac_no_match: 'No matching terms',

      vad_cmp_word_a: 'Word A',
      vad_cmp_word_b: 'Word B',
      vad_cmp_placeholder_a: 'Type word A...',
      vad_cmp_placeholder_b: 'Type word B...',
      vad_cmp_dist_kicker: '3D EUCLIDEAN DISTANCE',
      vad_cmp_deltas_title: 'Per-Axis Differences (B − A)',
      vad_cmp_missing: 'Choose two terms from the active lexicon.',

      vad_blend_w1: 'Word 1',
      vad_blend_w2: 'Word 2',
      vad_blend_w3: 'Word 3 (optional)',
      vad_blend_placeholder: 'Type term...',
      vad_blend_placeholder_opt: 'Optional 3rd term...',
      vad_blend_kicker: 'BLENDED VAD POINT',
      vad_blend_neighbors_title: 'Nearest Words to Blend',
      vad_blend_missing: 'Enter 2–3 valid lexicon terms with positive weights.',

      vad_axis_v: 'VALENCE (V)',
      vad_axis_a: 'AROUSAL (A)',
      vad_axis_d: 'DOMINANCE (D)',
      vad_quad_tl: 'HIGH AROUSAL · UNPLEASANT',
      vad_quad_tr: 'HIGH AROUSAL · PLEASANT',
      vad_quad_bl: 'LOW AROUSAL · UNPLEASANT',
      vad_quad_br: 'LOW AROUSAL · PLEASANT',

      vad_em_joy: 'joy',
      vad_em_excitement: 'excitement',
      vad_em_awe: 'awe',
      vad_em_pride: 'pride',
      vad_em_relief: 'relief',
      vad_em_contentment: 'contentment',
      vad_em_calm: 'calm',
      vad_em_boredom: 'boredom',
      vad_em_sadness: 'sadness',
      vad_em_anxiety: 'anxiety',
      vad_em_fear: 'fear',
      vad_em_anger: 'anger',

      vad_attribution_html:
        'Uses the <strong>NRC VAD Lexicon v2.1</strong>, created by Saif M. Mohammad at the National Research Council Canada (<a href="https://arxiv.org/abs/2503.23547" target="_blank" rel="noopener noreferrer">arXiv:2503.23547</a>; v1: <a href="https://aclanthology.org/P18-1017/" target="_blank" rel="noopener noreferrer">ACL 2018 P18-1017</a>). Lexicon files are not bundled or redistributed here (non-commercial research &amp; education terms apply) — download directly from the <a href="https://saifmohammad.com/WebPages/nrc-vad.html" target="_blank" rel="noopener noreferrer">official NRC-VAD page</a>.',
      vad_lang_note_html:
        'Loaded lexicon entries stay in English; NRC also offers translated versions on the <a href="https://saifmohammad.com/WebPages/nrc-vad.html" target="_blank" rel="noopener noreferrer">official NRC-VAD page</a>.',

      rec_kicker: 'LAB 02 · RECOVERY MODEL',
      rec_title: 'HR / SCL Recovery Curve',
      rec_subtitle:
        'Exponential recovery <code class="inline-formula">y(t) = B + A·e<sup>−t/τ</sup></code> following a stimulus at <code class="inline-formula">t = 0</code>.',
      rec_canvas_hint: 'Hover along the curve to inspect instantaneous recovery',
      rec_t90_kicker: 'TIME TO 90% RECOVERY',
      rec_t90_sub: 'within 0.1·A of baseline',
      rec_baseline_lbl: 'Baseline (B)',
      rec_amp_lbl: 'Peak Amplitude (A)',
      rec_tau_lbl: 'Recovery Time Constant (τ)',
      rec_stat_peak: 'Peak (B + A)',
      rec_stat_target: '90% Target (B + 0.1A)',
      rec_stat_t50: 'Half-life t₅₀ = τ·ln(2)',
      rec_x_axis: 'TIME AFTER STIMULUS (s)',
      rec_stim_peak: 'Stimulus peak',
      rec_pre_stim: 'Pre-stimulus baseline',
      rec_pct_suffix: '% recovered',
      rec_line_90: '90% rec. (B + 0.10A)',
      rec_line_base: 'Baseline B',
      rec_y_hr: 'HR (bpm)',
      rec_y_scl: 'SCL (µS)',

      typing_phrases: [
        'separating stimulus fingerprints from emotion signals',
        'testing whether classifiers read emotion — or just the clip',
        'emotion words vs. lived experience · physiological recovery',
        'research data tools: design → collection → storage → analysis → viz'
      ],
      typing_fallback: 'testing whether body signals read emotion — or just the movie'
    },

    ja: {
      page_title: 'ky — amor fati | 感情と生理信号の研究',
      vad_page_title: 'VAD 感情語エクスプローラー — ky',
      vad_back_home: '← 奶蛙宇宙へ戻る',
      vad_only_title: 'VAD 感情語の宇宙',
      vad_only_lead:
        '快-不快（Valence）・覚醒度（Arousal）・支配性（Dominance）の 3 次元空間をブラウザ内で探索し、近傍語・語間距離・感情ブレンドを確認できます。',
      meta_description:
        'ky — 心拍・皮膚コンダクタンス・脳波などの生理信号が感情を反映しているのか、それとも刺激そのものを反映しているのかを検証し、オープンソースの研究データツールを開発しています。',

      skip_link: 'メインコンテンツへ移動',
      nav_about: '概要',
      nav_research: '研究',
      nav_projects: 'プロジェクト',
      nav_lab: '体験ラボ',
      mobile_lang_label: '言語',

      aria_brand_home: 'ky ホーム',
      aria_primary_nav: 'メインナビゲーション',
      aria_github_profile: 'GitHub プロフィール kyzzz22',
      aria_footer_github: 'GitHub プロフィール kyzzz22（新しいタブで開きます）',
      aria_lang_switch: '言語切替',
      aria_nav_toggle: 'ナビゲーションメニューを開閉',
      aria_hero_telemetry: '研究領域の波形イメージパネル',
      aria_scroll_about: '概要セクションへスクロール',
      aria_pipeline_stages: '研究データ基盤の工程',
      aria_vad_dropzone: 'NRC-VAD 辞書をブラウザ上でローカル読み込み',
      aria_vad_file_input: 'NRC-VAD 辞書ファイルを選択',
      aria_vad_search: '英語の辞書エントリを検索',
      aria_vad_suggestions: '検索候補',
      aria_vad_quick_chips: '代表的な感情語インデックス',
      aria_vad_quad_filter: '象限フィルタ',
      aria_vad_dom_filter: '支配性（D）レンジフィルタ',
      aria_vad_drag_mode: 'キャンバスのドラッグ操作モード',
      aria_vad_camera_controls: '3D 視点とズームの操作',
      aria_vad_zoom_out: '縮小',
      aria_vad_zoom_in: '拡大',
      aria_vad_view_reset: '3D 視点をリセット',
      aria_vad_canvas:
        '操作可能な 3D 感情価・覚醒度・支配性（VAD）散布図。ドラッグで回転、光点のドラッグまたはクリックで探索、ホイールで拡大縮小、矢印キーで移動できます。',
      aria_vad_hist_v: '感情価（Valence）の分布ヒストグラム',
      aria_vad_hist_a: '覚醒度（Arousal）の分布ヒストグラム',
      aria_vad_hist_d: '支配性（Dominance）の分布ヒストグラム',
      aria_vad_mode_tabs: 'VAD Explorer の操作モード',
      aria_vad_coords: '現在の VAD 座標',
      aria_vad_swap: '語 A と語 B を入れ替える',
      aria_vad_cmp_presets: '比較ペアの例',
      aria_vad_blend_wt1: '語 1 の重み',
      aria_vad_blend_wt2: '語 2 の重み',
      aria_vad_blend_wt3: '語 3 の重み',
      aria_vad_blend_clear3: '語 3 をクリア',
      aria_vad_blend_presets: '感情ブレンドの例',
      aria_vad_blend_coords: 'ブレンド後の VAD 座標',
      aria_recovery_canvas: '刺激後の生理信号の指数回復シミュレーション曲線',
      aria_signal_type: '生理信号の種類',

      hero_eyebrow: '研究者 · 感情と生理信号',
      hero_tagline: '体の信号が読んでいるのは感情か、それとも見ている映像か？',
      hero_summary:
        '公開されている感情映像データセットでは、<strong>心拍(HR)</strong>・<strong>皮膚コンダクタンス(SCL)</strong>・<strong>脳波(EEG)</strong>から「感情を読み取れている」ように見える分類器（信号から自動でラベルを予測するアルゴリズム）の多くが、実際には再生中の映像そのものを識別しているだけなのです。私の研究では、「刺激の情報」と「感情の情報」を切り分けて確かめる検証手順を整えるとともに、実験全体を支えるオープンソースの研究データツールを開発しています。',
      hero_cta_research: '研究内容を見る',
      hero_scope_title: 'signal.scope // 波形イメージ',
      hero_sim_badge: 'シミュレーション · 研究データではありません',

      metric_k_split: 'CONTROL',
      metric_v_split: '映像単位で除外',
      metric_k_space: 'MODEL',
      metric_k_stack: 'STACK',
      metric_v_stack: '設計 → 可視化',
      field_hint: '背景粒子：ホバーで反発 · 長押しで吸引',

      about_index: '01 // 概要',
      about_title: '研究とエンジニアリングの軸',
      about_lead: '感情心理学・生理信号計測・再現可能な研究ソフトウェア基盤をつなぎます。',
      about_c1_badge: '研究スタンス',
      about_c1_title: '研究者',
      about_c1_desc: '実証的な実験設計と、人の感情状態の定量的なモデリングに取り組んでいます。',
      about_c2_badge: '感情 × 生理信号',
      about_c2_title: '感情と生理信号の研究',
      about_c2_desc:
        '感情語の意味、主観評定、生理信号の関係を調べています。<strong>VAD（感情価・覚醒度・支配性）3次元空間</strong>、<strong>心拍(HR)・皮膚コンダクタンス(SCL)の回復曲線</strong>、複数データセットをまたぐ検証が中心です。',
      about_c3_badge: '一貫設計',
      about_c3_title: '研究データ基盤',
      about_c3_desc: '実験のライフサイクル全体を支える、信頼性の高い研究データ基盤を設計・実装しています：',
      pipe_1: '設計',
      pipe_2: '計測',
      pipe_3: '保存',
      pipe_4: '解析',
      pipe_5: '可視化',

      res_index: '02 // 研究',
      res_title: '何を研究しているのか？',
      res_lead: 'まず現時点の結論から述べ、そのあとで理由と検証の流れを平易に説明します。',
      res_q_kicker: '中心となる問い',
      res_conclusion_first: '結論から先に',
      res_headline_q:
        '心拍(HR)・皮膚コンダクタンス(SCL)・脳波(EEG)といった生理信号は、その人が感じている感情を当てているのでしょうか。それとも、ただ「何を見ていたか」を当てているだけなのでしょうか？',
      res_jargon_gloss:
        '<strong>用語の補足：</strong>分類器とは、入力信号からカテゴリを自動判定するアルゴリズムのことです。皮膚コンダクタンス(SCL)は微細な発汗による皮膚の電気伝導度の変化、脳波(EEG)は頭皮から記録する脳の電気活動、偶然水準(chance level)は当てずっぽうと同等の成績を指します。',
      res_answer_label: '現時点での率直な答え',
      res_answer_body:
        '複数の公開データセット（DEAP・DREAMER・AMIGOS・ECSMP など）を調べると、体の信号から「感情を読み取れている」ように見える分類器の多くは、実際には<strong>刺激</strong>（どの映像が流れていたか）を読み取っています。同じ映像や同じ参加者が訓練データとテストデータにまたがらないよう厳密に扱うと、感情固有の信号は偶然水準(chance level)まで落ちます。そのため本研究の貢献は、「刺激の情報」と「感情の情報」を丁寧に分離する検証手順と、公開データから何が言えて何が言えないのかを正直に示した地図をつくることにあります。',
      res_jump_vad: '下の体験ラボ「VAD Explorer」で感情語の3次元空間を探索する',

      res_lines_kicker: '3つの研究ライン',
      res_lines_title: 'この問いを解く3つの切り口',
      lbl_question: '問い',
      lbl_how: '進め方',
      lbl_status: '現在の進捗',

      res_l1_title: 'ことばの意味 vs. 実際の体験',
      res_l1_q:
        '感情語辞書（NRC-VAD：人が評定した3次元座標——感情価(Valence：快・不快)、覚醒度(Arousal：興奮の度合い)、支配性(Dominance：コントロール感)）における語の位置は、映像を見たあとに参加者が答える主観的な感情評定と一致するでしょうか？',
      res_l1_how: 'NRC-VAD の感情語座標と、映像視聴後に参加者が報告した感情評定を複数データセットで比較します。',
      res_l1_status:
        '感情価(Valence)と覚醒度(Arousal)はデータセットをまたいで強く一致しました。一方、支配性(Dominance)は不安定で、あるデータセットでは覚醒度のように振る舞っており、「支配性」尺度の解釈が人によって揺れている可能性が示唆されます。',

      res_l2_title: '刺激のあとの生理回復',
      res_l2_q:
        '怖い映像を見たあと、心拍(HR)と皮膚コンダクタンス(SCL)はどのように安静時のベースラインへ戻るのでしょうか。また、その回復の速さは個人ごとに安定した特性でしょうか？',
      res_l2_how: '個人のベースラインと時間経過を合わせて分析し、刺激後の心拍(HR)と皮膚コンダクタンス(SCL)の反応の大きさおよび回復速度を調べます。',
      res_l2_status:
        '刺激に対する反応の大きさは同一人物内で再現性が見られました。一方、回復の速さについては、現時点では安定した個人特性としては確認されていません。',

      res_l3_title: '生理信号と感情のモデル',
      res_l3_q: '異なる参加者・異なる刺激映像・異なるデータセットをまたいでも残る感情の構造は、体の信号の中に存在するのでしょうか？',
      res_l3_how: '4つのデータセットに対し、同じ映像や同じ参加者を厳密に分離する統制条件のもとで、安定した信号構造が残るかを検証します。',
      res_l3_status:
        '感情価(Valence)と覚醒度(Arousal)について、4つのデータセットいずれでも成績は偶然水準(chance level)にとどまりました。統制を厳しくすると陽性の所見は縮小または消失しており、陰性結果もそのまま研究成果として報告しています。',

      res_tl_kicker: 'ここに至るまでの思考の筋道',
      res_tl_title: '問いはどのように変化したか',
      res_tl_1: '「車内環境と快適性」から出発しました——範囲が広すぎた<strong>ため</strong>、感情語の意味と実際の体験の比較へと絞り込みました。',
      res_tl_2: '静的な評定だけでは信号が弱かった<strong>ため</strong>、時間経過と個人ベースラインの分析へ軸足を移しました。',
      res_tl_3: '生理信号と感情のモデル化を扱う研究ラインへ合流しました。',
      res_tl_4: '体の信号が反映しているのは「感情」なのか、それとも「映像（刺激）」なのかを検証しました。',
      res_tl_5: '信号の大半が映像そのものに由来すると分かった<strong>ため</strong>、研究の主張を「刺激と感情を切り分ける検証手順の確立」へと定めました。',
      res_tl_note: '途中で見送った分岐も記録として残しています。',

      res_princ_kicker: '検証の原則',
      res_princ_title: '結果の確かめ方（3つの約束）',
      res_princ_1: '<strong>データを見る前に検証手順を事前登録します</strong>：結果を確認する前に分割ルールと判定基準を固定し、都合のよい結果だけを拾いません。',
      res_princ_2: '<strong>陰性結果もそのまま報告します</strong>：偶然水準(chance level)にとどまった結果も重要な知見として隠さずに提示します。',
      res_princ_3: '<strong>すべての主張をソースファイルに紐づけます</strong>：記載したすべての内容について、根拠となる元のファイルまでたどれる状態を保ちます。',

      res_status_pill: '進行中の研究',
      res_status_title: '現在のステータス',
      res_status_body: '現在進行中の研究です。ここに掲載している内容は中間的な進捗であり、査読を経たものではありません。',

      proj_index: '03 // プロジェクト',
      proj_title: 'オープンソースのソフトウェアとツール',
      proj_lead: '生理データ管理、オフライン優先の実験ワークフロー、画像処理、視覚アクセシビリティのためのツール群です。',
      proj_1_desc:
        '研究データ基盤：<strong>VictoriaMetrics</strong>・<strong>MongoDB</strong>・<strong>PostgreSQL</strong> をローカルネットワーク上の Web UI の背後に統合し、高サンプリングレートの生理信号、実験メタデータ、構造化データセットを一元管理します。',
      proj_2_desc:
        '行動・生理実験向けのローカル優先ビジュアル実験オーケストレーションツールです。完全オフライン環境で多段階の実験プロトコルを作成・実行・確認できます。',
      proj_3_desc:
        '写真から多色版画用の版を生成する画像処理ツールです。独立した黒版・色版の出力、人物色の自動保護、対話的な手動領域補正に対応しています。',
      proj_4_desc:
        '色覚特性のある方向けの Chrome 拡張機能です。リアルタイムの CSS カラーマトリクスフィルタにより、Web ページ全体の色補正強度を滑らかに調整できます。',

      lab_index: '04 // 体験ラボ',
      lab_title: '体験ラボ',
      lab_lead:
        'NRC-VAD 辞書をローカル読み込みして感情語の3次元空間を探索する VAD Explorer と、刺激後の心拍・皮膚コンダクタンス回復曲線シミュレーターを試せます。',
      sim_badge: 'シミュレーション — 原理説明用であり、実研究データではありません',

      vad_kicker: 'ラボ 01 · 感情語辞書エクスプローラー',
      vad_title: 'VAD Explorer',
      vad_badge_illustrative: 'イメージ用アンカー — NRC データではありません',
      vad_badge_loaded_v2: 'NRC-VAD v2.1 読込済 · {n} 語',
      vad_badge_loaded_v1: 'NRC-VAD v1（変換済）読込済 · {n} 語',
      vad_subtitle:
        '感情価(V) × 覚醒度(A) × 支配性(D) の3次元空間を探索できます。NRC-VAD Lexicon v2.1 をブラウザ上にローカル読み込みすると、約55,000語を対象に検索・近傍探索・2語比較・感情ブレンド・分布確認をリアルタイムに計算します。',
      vad_load_btn: 'NRC-VAD ファイルを読み込む',
      vad_reset_lex: 'イメージ用アンカーに戻す',
      vad_download_link: 'NRC-VAD 辞書を入手 ↗',
      vad_drop_hint: 'または NRC-VAD-Lexicon-v2.1.txt をここにドラッグ＆ドロップ（v1 の 0–1 尺度も [-1, 1] へ自動変換）。',
      vad_local_note: 'ブラウザ内で100%ローカル処理されます（外部送信・アップロードなし）。',
      vad_status_illustrative: '内蔵イメージ用アンカー {n} 語を表示中',
      vad_status_loaded_v2: 'NRC-VAD v2.1 · {n} 語をローカル読込済',
      vad_status_loaded_v1: 'NRC-VAD v1（0–1 → [-1, 1]）· {n} 語をローカル読込済',
      vad_status_error: '「{name}」から有効な VAD 行を読み込めませんでした（タブ区切りの term / valence / arousal / dominance 形式が必要です）。',
      vad_live_loaded: '{name} から {n} 語をローカルに読み込みました。',
      vad_live_reset: '内蔵のイメージ用アンカー {n} 語に戻しました。',

      vad_search_label: '英語の語を検索',
      vad_search_placeholder: '英語の語を前方一致で検索...',
      vad_pin_btn: 'ラベル固定',
      vad_pinned_label: 'ハイライト中',
      vad_clear_pins: 'クリア',
      vad_index_label: '代表的な感情語',
      vad_chip_need_lex: '「{term}」を調べるには NRC-VAD 辞書を読み込んでください',
      vad_unpin_aria: '{term} のハイライトを解除',

      vad_filter_quad_lbl: '象限',
      vad_filter_all: 'すべて',
      vad_filter_q1: '+V +A',
      vad_filter_q2: '−V +A',
      vad_filter_q3: '−V −A',
      vad_filter_q4: '+V −A',
      vad_filter_dom_lbl: '支配性',
      vad_dom_all: '全範囲',
      vad_dom_low: '低 D',
      vad_dom_mid: '中 D',
      vad_dom_high: '高 D',
      vad_filter_count_fmt: '{shown} / {total}',

      vad_drag_orbit: '3D 回転',
      vad_drag_probe: 'プローブ移動',
      vad_view_front: 'V×A',
      vad_view_iso: '3D',
      vad_view_top: 'V×D',
      vad_cloud_all: '{n} 点表示',
      vad_cloud_sampled: '{total} 語中 {shown} 点をサンプル表示',
      vad_canvas_hint: 'ドラッグで 3D 回転 · 光点ドラッグまたはクリックで V×A 探索 · ホイールで拡大縮小 · 矢印 / [ ] / Q E キー対応',

      vad_hist_title: '辞書全体の分布と選択語のパーセンタイル',
      vad_axis_v_short: '感情価 (V)',
      vad_axis_a_short: '覚醒度 (A)',
      vad_axis_d_short: '支配性 (D)',
      vad_pct_fmt: '{val} · {pct}%点',
      vad_probe_label: 'プローブ',
      vad_blend_point_label: 'ブレンド',

      vad_mode_probe: '探索・近傍',
      vad_mode_compare: '2語比較',
      vad_mode_blend: '感情ブレンド',
      vad_nearest_kicker: '最も近い語',
      vad_dom_label: '支配性 Dominance (D)',
      vad_dom_min: '-1.0 受動的・従属（小さく暗く）',
      vad_dom_max: '+1.0 主導的・支配（大きく明るく）',
      vad_k_label: '近傍語の数 (k)',
      vad_neighbors_title: '近傍語（3次元ユークリッド距離）',
      vad_no_matches: '現在のフィルタに一致する語がありません。',
      vad_ac_no_match: '一致する語が見つかりません',

      vad_cmp_word_a: '語 A',
      vad_cmp_word_b: '語 B',
      vad_cmp_placeholder_a: '語 A を入力...',
      vad_cmp_placeholder_b: '語 B を入力...',
      vad_cmp_dist_kicker: '3次元ユークリッド距離',
      vad_cmp_deltas_title: '軸ごとの差分 (B − A)',
      vad_cmp_missing: '読み込み済み辞書に含まれる2語を入力してください。',

      vad_blend_w1: '語 1',
      vad_blend_w2: '語 2',
      vad_blend_w3: '語 3（任意）',
      vad_blend_placeholder: '語を入力...',
      vad_blend_placeholder_opt: '3語目（任意）...',
      vad_blend_kicker: 'ブレンドされた VAD 座標',
      vad_blend_neighbors_title: 'ブレンド点に近い語',
      vad_blend_missing: '正の重みを持つ2〜3語を辞書から選んでください。',

      vad_axis_v: '感情価 (V)',
      vad_axis_a: '覚醒度 (A)',
      vad_axis_d: '支配性 (D)',
      vad_quad_tl: '高覚醒 · 不快',
      vad_quad_tr: '高覚醒 · 快',
      vad_quad_bl: '低覚醒 · 不快',
      vad_quad_br: '低覚醒 · 快',

      vad_em_joy: '喜び',
      vad_em_excitement: '興奮',
      vad_em_awe: '畏敬',
      vad_em_pride: '誇り',
      vad_em_relief: '安堵',
      vad_em_contentment: '満足',
      vad_em_calm: '穏やか',
      vad_em_boredom: '退屈',
      vad_em_sadness: '悲しみ',
      vad_em_anxiety: '不安',
      vad_em_fear: '恐れ',
      vad_em_anger: '怒り',

      vad_attribution_html:
        'カナダ国立研究評議会（NRC Canada）の Saif M. Mohammad 氏による <strong>NRC VAD Lexicon v2.1</strong>（<a href="https://arxiv.org/abs/2503.23547" target="_blank" rel="noopener noreferrer">arXiv:2503.23547</a>、v1: <a href="https://aclanthology.org/P18-1017/" target="_blank" rel="noopener noreferrer">ACL 2018 P18-1017</a>）に対応しています。利用規約（再配布不可・非商用研究/教育目的）に基づき、辞書ファイル本体は本サイトに同梱していません。<a href="https://saifmohammad.com/WebPages/nrc-vad.html" target="_blank" rel="noopener noreferrer">NRC-VAD 公式ページ</a>より直接ダウンロードして読み込んでください。',
      vad_lang_note_html:
        '読み込んだ辞書の語彙は英語のまま表示されます（日本語訳付き表示は内蔵のイメージ用アンカーのみ）。NRC 公式では多言語翻訳版も提供されています（<a href="https://saifmohammad.com/WebPages/nrc-vad.html" target="_blank" rel="noopener noreferrer">NRC-VAD 公式ページ</a>）。',

      rec_kicker: 'ラボ 02 · 生理回復モデル',
      rec_title: '心拍 / 皮膚コンダクタンス回復曲線',
      rec_subtitle:
        '時刻 <code class="inline-formula">t = 0</code> で刺激が生じたあと、理想的な指数モデル <code class="inline-formula">y(t) = B + A·e<sup>−t/τ</sup></code> に従って生理指標がベースラインへ戻る様子を示します。',
      rec_canvas_hint: '曲線にカーソルを合わせると、任意時刻の回復率を確認できます',
      rec_t90_kicker: '90% 回復までの時間',
      rec_t90_sub: 'ベースラインから 0.1·A 以内に戻る時間',
      rec_baseline_lbl: '安静時ベースライン Baseline (B)',
      rec_amp_lbl: '反応ピーク振幅 Amplitude (A)',
      rec_tau_lbl: '回復時定数 (τ)',
      rec_stat_peak: 'ピーク値 (B + A)',
      rec_stat_target: '90% 目標値 (B + 0.1A)',
      rec_stat_t50: '半減期 t₅₀ = τ·ln(2)',
      rec_x_axis: '刺激後の経過時間 (s)',
      rec_stim_peak: '刺激ピーク',
      rec_pre_stim: '刺激前ベースライン',
      rec_pct_suffix: '% 回復',
      rec_line_90: '90% 回復 (B + 0.10A)',
      rec_line_base: 'ベースライン B',
      rec_y_hr: '心拍 HR (bpm)',
      rec_y_scl: '皮膚コンダクタンス SCL (µS)',

      typing_phrases: [
        '「刺激の情報」と「感情の情報」を切り分けて検証する',
        '公開データでは、分類器は映像そのものを読んでいることが多い',
        '感情語の意味 vs. 実際の体験 · 刺激後の生理回復',
        '研究データ基盤：設計 → 計測 → 保存 → 解析 → 可視化'
      ],
      typing_fallback: '生理信号が感情を映すのか、刺激そのものを映すのかを検証します'
    },

    zh: {
      page_title: 'ky — amor fati | 情绪与生理信号研究',
      vad_page_title: 'VAD 情绪词宇宙 — ky',
      vad_back_home: '← 回到奶蛙宇宙',
      vad_only_title: '情绪词宇宙',
      vad_only_lead:
        '在本地浏览器中三维探索 NRC-VAD 情绪词空间（愉悦度 × 唤醒度 × 掌控感），支持近邻检索、词距对比与情绪混合。',
      meta_description:
        'ky — 研究心率、皮肤电导与脑电等生理信号究竟反映情绪还是刺激本身，并构建开源科研数据工具。',

      skip_link: '跳至主要内容',
      nav_about: '关于',
      nav_research: '研究',
      nav_projects: '项目',
      nav_lab: '互动实验',
      mobile_lang_label: '语言',

      aria_brand_home: 'ky 首页',
      aria_primary_nav: '主导航',
      aria_github_profile: 'GitHub 主页 kyzzz22',
      aria_footer_github: 'GitHub 主页 kyzzz22（在新标签页中打开）',
      aria_lang_switch: '切换语言',
      aria_nav_toggle: '展开或收起导航菜单',
      aria_hero_telemetry: '研究领域示意面板',
      aria_scroll_about: '滚动至关于部分',
      aria_pipeline_stages: '科研数据流程阶段',
      aria_vad_dropzone: '在本地浏览器中加载 NRC-VAD 词典',
      aria_vad_file_input: '选择 NRC-VAD 词典文件',
      aria_vad_search: '搜索英文词典词条',
      aria_vad_suggestions: '搜索自动补全建议',
      aria_vad_quick_chips: '常见情绪词索引',
      aria_vad_quad_filter: '象限筛选',
      aria_vad_dom_filter: '支配度区间筛选',
      aria_vad_drag_mode: '画布拖拽交互模式',
      aria_vad_camera_controls: '三维视角与缩放控制',
      aria_vad_zoom_out: '缩小',
      aria_vad_zoom_in: '放大',
      aria_vad_view_reset: '重置三维视角',
      aria_vad_canvas:
        '可交互三维愉悦度、唤醒度与支配度（VAD）散点图：可拖拽旋转、拖动或点击探针探索、滚轮缩放，也支持方向键操作。',
      aria_vad_hist_v: '愉悦度（Valence）分布直方图',
      aria_vad_hist_a: '唤醒度（Arousal）分布直方图',
      aria_vad_hist_d: '支配度（Dominance）分布直方图',
      aria_vad_mode_tabs: 'VAD Explorer 操作模式',
      aria_vad_coords: '当前 VAD 坐标',
      aria_vad_swap: '交换词语 A 与词语 B',
      aria_vad_cmp_presets: '示例词语对比',
      aria_vad_blend_wt1: '词语 1 权重',
      aria_vad_blend_wt2: '词语 2 权重',
      aria_vad_blend_wt3: '词语 3 权重',
      aria_vad_blend_clear3: '清空词语 3',
      aria_vad_blend_presets: '示例情绪混合',
      aria_vad_blend_coords: '混合后的 VAD 坐标',
      aria_recovery_canvas: '刺激后生理信号指数恢复模拟曲线图',
      aria_signal_type: '生理信号类型',

      hero_eyebrow: '研究者 · 情绪与生理信号',
      hero_tagline: '身体信号读到的是情绪，还是正在看的电影？',
      hero_summary:
        '在公开的情绪影片数据集里，看似能从<strong>心率</strong>、<strong>皮肤电导</strong>和<strong>脑电</strong>“读出情绪”的分类器（根据信号自动分类的算法），往往只是认出了正在播放的是哪段影片。我的研究聚焦于建立把“刺激信息”与“情绪信息”拆分开的检验流程，并开发支撑实验全流程的开源数据工具。',
      hero_cta_research: '了解这项研究',
      hero_scope_title: 'signal.scope // 波形示意',
      hero_sim_badge: '模拟示意 · 非研究数据',

      metric_k_split: 'CONTROL',
      metric_v_split: '整段影片留出',
      metric_k_space: 'MODEL',
      metric_k_stack: 'STACK',
      metric_v_stack: '设计 → 可视化',
      field_hint: '背景粒子：悬停推开 · 按住吸引',

      about_index: '01 // 关于',
      about_title: '研究与工程方向',
      about_lead: '连接情感心理学、生理信号测量与可复现的科研软件工具。',
      about_c1_badge: '研究方向',
      about_c1_title: '研究者',
      about_c1_desc: '关注实证实验设计与人类情绪状态的定量建模。',
      about_c2_badge: '情绪 × 生理信号',
      about_c2_title: '情绪与生理信号研究',
      about_c2_desc:
        '研究情绪词语义、主观情绪评分与生理信号之间的关系，涵盖 <strong>VAD 情绪三维模型</strong>、<strong>心率/皮肤电导恢复曲线</strong>及跨数据集的生理情绪检验。',
      about_c3_badge: '全流程',
      about_c3_title: '科研数据平台',
      about_c3_desc: '设计与构建覆盖完整实验生命周期的可靠科研数据基础设施：',
      pipe_1: '设计',
      pipe_2: '采集',
      pipe_3: '存储',
      pipe_4: '分析',
      pipe_5: '可视化',

      res_index: '02 // 研究',
      res_title: '我在研究什么？',
      res_lead: '先说目前现状，再展开原因——尽量用大白话讲清楚。',
      res_q_kicker: '核心问题',
      res_conclusion_first: '先看现状',
      res_headline_q:
        '生理信号（心率、皮肤电导、脑电）究竟能判断一个人感受到什么情绪，还是只能判断他当时正在看什么？',
      res_jargon_gloss:
        '<strong>术语说明：</strong>分类器（classifier）指根据输入信号自动判断类别的算法；皮肤电导（SCL）指微弱出汗引起的皮肤导电变化；脑电（EEG）指在头皮记录到的脑电波；随机猜测水平（chance level）指表现与盲猜无异。',
      res_answer_label: '目前的直白回答',
      res_answer_body:
        '在多个公开数据集（DEAP、DREAMER、AMIGOS、ECSMP 等）中，一个看似能从身体信号“读出情绪”的分类器，其实大多是在读取<strong>刺激本身</strong>（正在播放的是哪段影片）——一旦妥善隔离同一段影片和同一个人，真正属于情绪的信号就会跌回随机猜测水平。因此，这项研究的贡献是一套把“刺激信息”与“情绪信息”严谨分离的检验流程，外加一张诚实标出公开数据能说什么、不能说什么的地图。',
      res_jump_vad: '去下方互动实验的 VAD Explorer 探索三维情绪词空间',

      res_lines_kicker: '三条并进线索',
      res_lines_title: '拆解这个问题的三个角度',
      lbl_question: '问题',
      lbl_how: '做法',
      lbl_status: '目前进展',

      res_l1_title: '词义 vs. 真实体验',
      res_l1_q:
        '情绪词典（NRC-VAD，人工评出的三维词义坐标：愉悦度 Valence、唤醒度 Arousal、支配度 Dominance）里的词坐标，与人们看完影片后对自身感受的打分一致吗？',
      res_l1_how: '跨数据集比对 NRC-VAD 情绪词三维坐标与人们看完影片后的感受评分。',
      res_l1_status:
        '愉悦度与唤醒度跨数据集高度吻合；支配度不稳定——在其中一个数据集里表现得像唤醒度，提示人们对“支配度”量表的理解可能并不一致。',

      res_l2_title: '刺激后的生理恢复',
      res_l2_q: '看完一段吓人的影片后，心率（HR）和皮肤电导（SCL）如何回落回静息基线？这种恢复快慢是不是稳定的个人特征？',
      res_l2_how: '结合时间变化过程与个人基线，观察刺激后心率与皮肤电导的反应幅度及回落速度。',
      res_l2_status: '一个人受刺激时的反应幅度可以稳定重复，但恢复速度目前并未表现出稳定的个人特征。',

      res_l3_title: '生理与情绪模型',
      res_l3_q: '身体信号中，是否存在任何能跨不同人、不同刺激影片和不同数据集稳定存活下来的情绪结构？',
      res_l3_how: '在四个数据集上采用更严格的控制（妥善处理同一影片与同一人），检验身体信号中是否存在稳定结构。',
      res_l3_status:
        '就愉悦度与唤醒度而言，四个数据集的结果均处于随机猜测水平；更严格控制下阳性发现会缩小或消失，阴性结果同样作为研究结果报告。',

      res_tl_kicker: '为什么会走到这里',
      res_tl_title: '研究问题是如何演变的',
      res_tl_1: '从“车内环境与舒适度”出发——<strong>因为</strong>范围过于宽泛，<strong>所以</strong>收窄到情绪词词义与真实体验的对比。',
      res_tl_2: '<strong>因为</strong>静态评分信号偏弱，<strong>所以</strong>转向时间变化过程与个人基线。',
      res_tl_3: '加入实验室的“生理与情绪模型”研究主线。',
      res_tl_4: '检验身体信号反映的究竟是“情绪”还是“影片”。',
      res_tl_5: '<strong>因为</strong>发现信号主要来自影片本身，<strong>所以</strong>研究主张转为建立一套分离流程。',
      res_tl_note: '被放弃的分支同样保留在案。',

      res_princ_kicker: '研究底线',
      res_princ_title: '三条工作原则',
      res_princ_1: '<strong>先预注册检验，再看数据</strong>：看结果之前先定死拆分规则与判断标准，不事后挑好结果。',
      res_princ_2: '<strong>如实报告阴性结果</strong>：表现落回随机猜测水平同样是有价值的研究发现，不隐藏。',
      res_princ_3: '<strong>每条陈述可追溯到源文件</strong>：每一项说法都有对应的源文件作为依据。',

      res_status_pill: '研究进行中',
      res_status_title: '当前状态说明',
      res_status_body: '研究进行中。此处展示的均为阶段性研究进展，尚未经过同行评审。',

      proj_index: '03 // 项目',
      proj_title: '开源软件与工具',
      proj_lead: '覆盖生理数据管理、离线优先实验流程、图像分层处理与视觉无障碍的开源项目。',
      proj_1_desc:
        '科研数据平台：将 <strong>VictoriaMetrics</strong>、<strong>MongoDB</strong> 与 <strong>PostgreSQL</strong> 统一在局域网 Web 界面背后，管理高频生理信号、实验元数据与结构化数据集。',
      proj_2_desc: '面向行为与生理研究的本地优先可视化实验编排系统——在完全离线环境下编写、调度并检查多阶段实验协议。',
      proj_3_desc: '照片转分色版画图像处理工具，支持独立黑版与色版生成、人物色彩自动保护以及交互式手动区域修补。',
      proj_4_desc: '面向色觉障碍用户的 Chrome 浏览器扩展，通过实时 CSS 色彩矩阵滤镜平滑调节网页色彩补偿强度。',

      lab_index: '04 // 互动实验',
      lab_title: '互动实验',
      lab_lead: '在本地浏览器中探索 NRC-VAD 三维情绪词空间，并查看刺激后心率/皮肤电导的理想指数恢复曲线。',
      sim_badge: '模拟演示 — 仅供原理说明，非研究数据',

      vad_kicker: '实验 01 · 情感词典浏览器',
      vad_title: 'VAD Explorer',
      vad_badge_illustrative: '示意锚点 — 非 NRC 词典数据',
      vad_badge_loaded_v2: '已加载 NRC-VAD v2.1 · {n} 词条',
      vad_badge_loaded_v1: '已加载 NRC-VAD v1（已重标定）· {n} 词条',
      vad_subtitle:
        '在三维空间中探索愉悦度(V) × 唤醒度(A) × 支配度(D)。在本地浏览器加载 NRC-VAD Lexicon v2.1 后，即可对约 5.5 万条英文词条实时执行前缀检索、3D 近邻查询、双词对比、情绪混合与分布百分位分析。',
      vad_load_btn: '加载 NRC-VAD 文件',
      vad_reset_lex: '恢复示意锚点',
      vad_download_link: '前往官网下载 NRC-VAD ↗',
      vad_drop_hint: '或直接将 NRC-VAD-Lexicon-v2.1.txt 拖放到此处（亦自动识别 v1 的 0–1 量表并换算至 [-1, 1]）。',
      vad_local_note: '100% 在本地浏览器内解析处理——不上传任何文件。',
      vad_status_illustrative: '当前使用 {n} 个内置示意锚点',
      vad_status_loaded_v2: 'NRC-VAD v2.1 · 本地已加载 {n} 词条',
      vad_status_loaded_v1: 'NRC-VAD v1（0–1 → [-1, 1]）· 本地已加载 {n} 词条',
      vad_status_error: '未能从“{name}”解析出有效的 VAD 数据行（需要制表符分隔的 term、valence、arousal、dominance）。',
      vad_live_loaded: '已从本地文件 {name} 加载 {n} 条词条。',
      vad_live_reset: '已切换回 {n} 个内置示意锚点。',

      vad_search_label: '搜索英文词条',
      vad_search_placeholder: '输入英文前缀搜索词条（自动补全）...',
      vad_pin_btn: '固定标签',
      vad_pinned_label: '已高亮',
      vad_clear_pins: '清除',
      vad_index_label: '常见情绪词索引',
      vad_chip_need_lex: '加载 NRC-VAD 词典后即可查看“{term}”',
      vad_unpin_aria: '取消高亮 {term}',

      vad_filter_quad_lbl: '象限',
      vad_filter_all: '全部',
      vad_filter_q1: '+V +A',
      vad_filter_q2: '−V +A',
      vad_filter_q3: '−V −A',
      vad_filter_q4: '+V −A',
      vad_filter_dom_lbl: '支配度',
      vad_dom_all: '全部 D',
      vad_dom_low: '低 D',
      vad_dom_mid: '中 D',
      vad_dom_high: '高 D',
      vad_filter_count_fmt: '{shown} / {total}',

      vad_drag_orbit: '3D 旋转',
      vad_drag_probe: '拖动探针',
      vad_view_front: 'V×A',
      vad_view_iso: '3D',
      vad_view_top: 'V×D',
      vad_cloud_all: '显示 {n} 点',
      vad_cloud_sampled: '从 {total} 词中抽样显示 {shown} 点',
      vad_canvas_hint: '拖拽旋转三维视图 · 拖动光点或点击探测 V×A · 滚轮缩放 · 支持方向键 / [ ] / Q E',

      vad_hist_title: '词典整体分布与所选词百分位',
      vad_axis_v_short: '愉悦度 (V)',
      vad_axis_a_short: '唤醒度 (A)',
      vad_axis_d_short: '支配度 (D)',
      vad_pct_fmt: '{val} · {pct}分位',
      vad_probe_label: '探针',
      vad_blend_point_label: '混合点',

      vad_mode_probe: '探针与近邻',
      vad_mode_compare: '双词对比',
      vad_mode_blend: '情绪混合',
      vad_nearest_kicker: '最近词条',
      vad_dom_label: '支配度 Dominance (D)',
      vad_dom_min: '-1.0 受控 / 无力（小而暗）',
      vad_dom_max: '+1.0 掌控 / 主导（大而亮）',
      vad_k_label: '近邻数量 (k)',
      vad_neighbors_title: '三维最近词条（欧氏距离）',
      vad_no_matches: '当前筛选条件下没有匹配的词条。',
      vad_ac_no_match: '没有匹配的词条',

      vad_cmp_word_a: '词语 A',
      vad_cmp_word_b: '词语 B',
      vad_cmp_placeholder_a: '输入词语 A...',
      vad_cmp_placeholder_b: '输入词语 B...',
      vad_cmp_dist_kicker: '三维欧氏距离',
      vad_cmp_deltas_title: '各轴差值 (B − A)',
      vad_cmp_missing: '请从当前词典中选择两个词条。',

      vad_blend_w1: '词语 1',
      vad_blend_w2: '词语 2',
      vad_blend_w3: '词语 3（可选）',
      vad_blend_placeholder: '输入词条...',
      vad_blend_placeholder_opt: '可选第 3 个词条...',
      vad_blend_kicker: '混合后的 VAD 坐标',
      vad_blend_neighbors_title: '距混合点最近的词条',
      vad_blend_missing: '请选择 2–3 个有效词条并赋予正权重。',

      vad_axis_v: '愉悦度 (V)',
      vad_axis_a: '唤醒度 (A)',
      vad_axis_d: '支配度 (D)',
      vad_quad_tl: '高唤醒 · 不愉悦',
      vad_quad_tr: '高唤醒 · 愉悦',
      vad_quad_bl: '低唤醒 · 不愉悦',
      vad_quad_br: '低唤醒 · 愉悦',

      vad_em_joy: '喜悦',
      vad_em_excitement: '兴奋',
      vad_em_awe: '敬畏',
      vad_em_pride: '自豪',
      vad_em_relief: '宽慰',
      vad_em_contentment: '满足',
      vad_em_calm: '平静',
      vad_em_boredom: '无聊',
      vad_em_sadness: '悲伤',
      vad_em_anxiety: '焦虑',
      vad_em_fear: '恐惧',
      vad_em_anger: '愤怒',

      vad_attribution_html:
        '本工具使用加拿大国家研究委员会（NRC Canada）Saif M. Mohammad 创建的 <strong>NRC VAD Lexicon v2.1</strong>（<a href="https://arxiv.org/abs/2503.23547" target="_blank" rel="noopener noreferrer">arXiv:2503.23547</a>；v1：<a href="https://aclanthology.org/P18-1017/" target="_blank" rel="noopener noreferrer">ACL 2018 P18-1017</a>）。遵循 NRC 许可条款（禁止再分发、仅限非商业科研与教育用途），本仓库不打包或分发词典数据——请直接前往 <a href="https://saifmohammad.com/WebPages/nrc-vad.html" target="_blank" rel="noopener noreferrer">NRC-VAD 官方页面</a>下载后在本地加载。',
      vad_lang_note_html:
        '已加载词典的词条本身保持英文显示（仅内置示意锚点附带中文释义）；NRC 官方亦提供多语言翻译版本，详见 <a href="https://saifmohammad.com/WebPages/nrc-vad.html" target="_blank" rel="noopener noreferrer">NRC-VAD 官方页面</a>。',

      rec_kicker: '实验 02 · 生理恢复模型',
      rec_title: '心率 / 皮肤电导恢复曲线',
      rec_subtitle:
        '刺激发生在 <code class="inline-formula">t = 0</code> 后，以理想指数模型 <code class="inline-formula">y(t) = B + A·e<sup>−t/τ</sup></code> 示意生理指标回落到基线的过程。',
      rec_canvas_hint: '沿曲线悬停查看任意时刻的恢复比例',
      rec_t90_kicker: '恢复至 90% 所需时间',
      rec_t90_sub: '回落至距基线 0.1·A 以内',
      rec_baseline_lbl: '静息基线 Baseline (B)',
      rec_amp_lbl: '反应峰值幅度 Amplitude (A)',
      rec_tau_lbl: '恢复时间常数 (τ)',
      rec_stat_peak: '峰值 (B + A)',
      rec_stat_target: '90% 目标 (B + 0.1A)',
      rec_stat_t50: '半衰期 t₅₀ = τ·ln(2)',
      rec_x_axis: '刺激后经过时间 (s)',
      rec_stim_peak: '刺激峰值',
      rec_pre_stim: '刺激前静息基线',
      rec_pct_suffix: '% 已恢复',
      rec_line_90: '90% 恢复 (B + 0.10A)',
      rec_line_base: '静息基线 B',
      rec_y_hr: '心率 HR (bpm)',
      rec_y_scl: '皮肤电导 SCL (µS)',

      typing_phrases: [
        '把“刺激信息”与“情绪信息”拆开检验',
        '公开数据集里，分类器往往读到的是影片本身',
        '情绪词义 vs. 真实体验 · 刺激后生理恢复',
        '科研数据工具：设计 → 采集 → 存储 → 分析 → 可视化'
      ],
      typing_fallback: '检验生理信号究竟反映情绪，还是刺激本身'
    }
  };

  // Export pure VAD engine & i18n dictionaries for Node self-testing
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      BUILT_IN_ANCHORS: BUILT_IN_ANCHORS,
      QUICK_PICK_TERMS: QUICK_PICK_TERMS,
      createBuiltInLexicon: createBuiltInLexicon,
      buildLexicon: buildLexicon,
      parseNRCVAD: parseNRCVAD,
      lookupTerm: lookupTerm,
      prefixSearch: prefixSearch,
      matchesFilter: matchesFilter,
      countMatchingTerms: countMatchingTerms,
      findKNearest: findKNearest,
      compareWords: compareWords,
      blendWords: blendWords,
      computeHistograms: computeHistograms,
      computePercentiles: computePercentiles,
      sampleCloudIndices: sampleCloudIndices,
      I18N: I18N,
      SUPPORTED_LANGS: SUPPORTED_LANGS,
      DEFAULT_LANG: DEFAULT_LANG,
      HTML_LANG_MAP: HTML_LANG_MAP
    };
  }

  // Stop here when imported in Node without a browser DOM
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  /* ========================================================================
     Language Controller (Default: EN; persists explicit choice in localStorage)
     ======================================================================== */

  let currentLang = DEFAULT_LANG;
  const langListeners = [];

  function normalizeLang(lang) {
    return SUPPORTED_LANGS.indexOf(lang) !== -1 ? lang : DEFAULT_LANG;
  }

  function getStoredLang() {
    try {
      const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
      if (saved && SUPPORTED_LANGS.indexOf(saved) !== -1) {
        return saved;
      }
    } catch (_) {
      // Ignore storage access errors (e.g. private browsing or restricted file://)
    }
    if (document.body && document.body.classList.contains('vad-only')) {
      return 'zh';
    }
    return DEFAULT_LANG;
  }

  function saveStoredLang(lang) {
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch (_) {
      // Ignore storage write errors
    }
  }

  function t(key) {
    const dict = I18N[currentLang] || I18N[DEFAULT_LANG];
    if (Object.prototype.hasOwnProperty.call(dict, key)) return dict[key];
    return Object.prototype.hasOwnProperty.call(I18N[DEFAULT_LANG], key)
      ? I18N[DEFAULT_LANG][key]
      : key;
  }

  function onLangChange(fn) {
    langListeners.push(fn);
  }

  function canvasFont(weight, sizePx) {
    const family =
      currentLang === 'zh'
        ? '"JetBrains Mono", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", "Noto Sans JP", "Hiragino Sans", "Yu Gothic", ui-monospace, sans-serif'
        : '"JetBrains Mono", "Noto Sans JP", "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "PingFang SC", "Noto Sans SC", ui-monospace, sans-serif';
    return weight + ' ' + sizePx + ' ' + family;
  }

  function applyLanguage(lang, persist) {
    currentLang = normalizeLang(lang);
    if (persist) {
      saveStoredLang(currentLang);
    }
    document.documentElement.lang = HTML_LANG_MAP[currentLang] || 'en';

    const dict = I18N[currentLang];
    const isVadOnly = Boolean(document.body && document.body.classList.contains('vad-only'));
    if (isVadOnly) {
      document.title = t('vad_page_title');
      const vadBack = document.getElementById('vad-back-link');
      if (vadBack) vadBack.textContent = t('vad_back_home');
      const vadOnlyTitle = document.getElementById('vad-only-title');
      if (vadOnlyTitle) vadOnlyTitle.textContent = t('vad_only_title');
      const vadOnlyLead = document.getElementById('vad-only-lead');
      if (vadOnlyLead) vadOnlyLead.textContent = t('vad_only_lead');
    } else if (Object.prototype.hasOwnProperty.call(dict, 'page_title')) {
      document.title = dict.page_title;
    }
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc && Object.prototype.hasOwnProperty.call(dict, 'meta_description')) {
      metaDesc.setAttribute('content', dict.meta_description);
    }

    const textEls = document.querySelectorAll('[data-i18n]');
    for (let i = 0; i < textEls.length; i++) {
      const key = textEls[i].getAttribute('data-i18n');
      if (key && Object.prototype.hasOwnProperty.call(dict, key)) {
        textEls[i].textContent = dict[key];
      }
    }

    const htmlEls = document.querySelectorAll('[data-i18n-html]');
    for (let i = 0; i < htmlEls.length; i++) {
      const key = htmlEls[i].getAttribute('data-i18n-html');
      if (key && Object.prototype.hasOwnProperty.call(dict, key)) {
        htmlEls[i].innerHTML = dict[key];
      }
    }

    const ariaEls = document.querySelectorAll('[data-i18n-aria]');
    for (let i = 0; i < ariaEls.length; i++) {
      const key = ariaEls[i].getAttribute('data-i18n-aria');
      if (key && Object.prototype.hasOwnProperty.call(dict, key)) {
        ariaEls[i].setAttribute('aria-label', dict[key]);
      }
    }

    const phEls = document.querySelectorAll('[data-i18n-placeholder]');
    for (let i = 0; i < phEls.length; i++) {
      const key = phEls[i].getAttribute('data-i18n-placeholder');
      if (key && Object.prototype.hasOwnProperty.call(dict, key)) {
        phEls[i].setAttribute('placeholder', dict[key]);
      }
    }

    const langBtns = document.querySelectorAll('.lang-btn[data-lang]');
    for (let i = 0; i < langBtns.length; i++) {
      const active = langBtns[i].getAttribute('data-lang') === currentLang;
      langBtns[i].classList.toggle('is-active', active);
      langBtns[i].setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    for (let i = 0; i < langListeners.length; i++) {
      langListeners[i](currentLang);
    }
  }

  function initLanguageToggle() {
    const groups = Array.from(document.querySelectorAll('.lang-toggle'));
    groups.forEach(function (group) {
      const btns = Array.from(group.querySelectorAll('.lang-btn[data-lang]'));
      btns.forEach(function (btn, idx) {
        btn.addEventListener('click', function () {
          const nextLang = btn.getAttribute('data-lang');
          if (nextLang && nextLang !== currentLang) {
            applyLanguage(nextLang, true);
          }
        });

        btn.addEventListener('keydown', function (e) {
          let nextIdx = -1;
          if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
            nextIdx = (idx + 1) % btns.length;
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
            nextIdx = (idx - 1 + btns.length) % btns.length;
          } else if (e.key === 'Home') {
            nextIdx = 0;
          } else if (e.key === 'End') {
            nextIdx = btns.length - 1;
          }

          if (nextIdx !== -1) {
            e.preventDefault();
            btns[nextIdx].focus();
          }
        });
      });
    });
  }

  /* ========================================================================
     Shared Preferences & Utilities
     ======================================================================== */

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointerQuery = window.matchMedia('(pointer: fine)');

  let reducedMotion = reducedMotionQuery.matches;
  const motionListeners = [];

  function onMotionChange(fn) {
    motionListeners.push(fn);
  }

  function handleMotionQueryChange(e) {
    reducedMotion = e.matches;
    for (let i = 0; i < motionListeners.length; i++) {
      motionListeners[i](reducedMotion);
    }
  }

  if (typeof reducedMotionQuery.addEventListener === 'function') {
    reducedMotionQuery.addEventListener('change', handleMotionQueryChange);
  } else if (typeof reducedMotionQuery.addListener === 'function') {
    reducedMotionQuery.addListener(handleMotionQueryChange);
  }

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function lerp(a, b, tVal) {
    return a + (b - a) * tVal;
  }

  function formatSigned(val, digits) {
    const d = typeof digits === 'number' ? digits : 2;
    const rounded = Number(val.toFixed(d));
    const fixed = Math.abs(rounded).toFixed(d);
    if (rounded > 0) return '+' + fixed;
    if (rounded < 0) return '-' + fixed;
    return '0.' + '0'.repeat(d);
  }

  function formatInt(n) {
    return Number(n).toLocaleString('en-US');
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function syncRangeTrack(input) {
    if (!input) return;
    const min = parseFloat(input.min);
    const max = parseFloat(input.max);
    const val = parseFloat(input.value);
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    input.style.setProperty('--pct', clamp(pct, 0, 100).toFixed(2) + '%');
  }

  function setupCanvas(canvas) {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    const backingW = Math.round(width * dpr);
    const backingH = Math.round(height * dpr);

    if (canvas.width !== backingW || canvas.height !== backingH) {
      canvas.width = backingW;
      canvas.height = backingH;
    }

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    return { ctx: ctx, width: width, height: height };
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  /* ========================================================================
     2. Navigation, Smooth Scroll, Mobile Drawer & Scrollspy
     ======================================================================== */

  function initNavigation() {
    const header = document.getElementById('site-header');
    const progressBar = document.getElementById('scroll-progress');
    const navToggle = document.getElementById('nav-toggle');
    const mobileNav = document.getElementById('mobile-nav');
    const navLinks = Array.from(document.querySelectorAll('.nav-link[data-section]'));
    const sections = navLinks
      .map(function (link) {
        return document.getElementById(link.getAttribute('data-section'));
      })
      .filter(Boolean);

    function setMobileOpen(isOpen) {
      if (!navToggle || !mobileNav) return;
      navToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      mobileNav.hidden = !isOpen;
    }

    if (navToggle && mobileNav) {
      navToggle.addEventListener('click', function () {
        const expanded = navToggle.getAttribute('aria-expanded') === 'true';
        setMobileOpen(!expanded);
      });

      mobileNav.addEventListener('click', function (e) {
        if (e.target.closest('a')) {
          setMobileOpen(false);
        }
      });

      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
          setMobileOpen(false);
        }
      });

      window.addEventListener('resize', function () {
        if (window.innerWidth > 920) {
          setMobileOpen(false);
        }
      });
    }

    document.addEventListener('click', function (e) {
      const anchor = e.target.closest('a[href^="#"]');
      if (!anchor) return;
      const hash = anchor.getAttribute('href');
      if (!hash || hash === '#') return;
      const target = document.querySelector(hash);
      if (!target) return;

      e.preventDefault();
      target.scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'start'
      });

      if (anchor.classList.contains('skip-link') || target.hasAttribute('tabindex')) {
        if (!target.hasAttribute('tabindex')) {
          target.setAttribute('tabindex', '-1');
        }
        try {
          target.focus({ preventScroll: true });
        } catch (_) {
          target.focus();
        }
      }

      if (window.history && typeof window.history.replaceState === 'function') {
        try {
          window.history.replaceState(null, '', hash);
        } catch (_) {
          // Ignore file:// history restrictions if any
        }
      }
    });

    let scrollRaf = 0;

    function updateScrollUI() {
      scrollRaf = 0;
      const scrollY = window.scrollY || window.pageYOffset || 0;
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      const progress = docHeight > 0 ? clamp(scrollY / docHeight, 0, 1) : 0;

      if (progressBar) {
        progressBar.style.transform = 'scaleX(' + progress.toFixed(4) + ')';
      }

      if (header) {
        header.classList.toggle('is-scrolled', scrollY > 18);
      }

      if (sections.length) {
        let activeId = '';
        const triggerOffset = 150;
        const nearBottom = docHeight > 0 && scrollY >= docHeight - 40;

        if (nearBottom) {
          activeId = sections[sections.length - 1].id;
        } else {
          for (let i = 0; i < sections.length; i++) {
            const rect = sections[i].getBoundingClientRect();
            if (rect.top <= triggerOffset) {
              activeId = sections[i].id;
            }
          }
        }

        for (let j = 0; j < navLinks.length; j++) {
          const isMatch = navLinks[j].getAttribute('data-section') === activeId;
          navLinks[j].classList.toggle('is-active', isMatch);
        }
      }
    }

    window.addEventListener(
      'scroll',
      function () {
        if (!scrollRaf) {
          scrollRaf = window.requestAnimationFrame(updateScrollUI);
        }
      },
      { passive: true }
    );

    window.addEventListener('resize', updateScrollUI, { passive: true });
    updateScrollUI();
  }

  /* ========================================================================
     3. Scroll-Reveal Animations
     ======================================================================== */

  function initScrollReveal() {
    const items = Array.from(document.querySelectorAll('.reveal'));
    if (!items.length) return;

    if (reducedMotion || typeof IntersectionObserver !== 'function') {
      items.forEach(function (el) {
        el.classList.add('is-visible');
      });
      return;
    }

    document.documentElement.classList.add('js-reveal-ready');

    const observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      {
        threshold: 0.08,
        rootMargin: '0px 0px -30px 0px'
      }
    );

    items.forEach(function (el) {
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.92) {
        el.classList.add('is-visible');
      } else {
        observer.observe(el);
      }
    });

    onMotionChange(function (isReduced) {
      if (isReduced) {
        observer.disconnect();
        document.documentElement.classList.remove('js-reveal-ready');
        items.forEach(function (el) {
          el.classList.add('is-visible');
        });
      }
    });
  }

  /* ========================================================================
     4. Multilingual Hero Typing Effect
     ======================================================================== */

  function initTypingEffect() {
    const target = document.getElementById('typing-text');
    if (!target) return;

    let timerId = 0;
    let phraseIdx = 0;
    let charIdx = 0;
    let isDeleting = false;

    function getPhrases() {
      return t('typing_phrases');
    }

    function stopTyping() {
      if (timerId) {
        window.clearTimeout(timerId);
        timerId = 0;
      }
      target.textContent = t('typing_fallback');
    }

    function tick() {
      if (reducedMotion) {
        stopTyping();
        return;
      }

      const phrases = getPhrases();
      const current = phrases[phraseIdx % phrases.length];
      if (!isDeleting) {
        charIdx += 1;
        target.textContent = current.slice(0, charIdx);
        if (charIdx >= current.length) {
          isDeleting = true;
          timerId = window.setTimeout(tick, 2200);
          return;
        }
        const typeDelay =
          currentLang === 'zh'
            ? 68 + Math.random() * 28
            : currentLang === 'ja'
              ? 56 + Math.random() * 24
              : 42 + Math.random() * 22;
        timerId = window.setTimeout(tick, typeDelay);
      } else {
        charIdx -= 1;
        target.textContent = current.slice(0, charIdx);
        if (charIdx <= 0) {
          isDeleting = false;
          phraseIdx = (phraseIdx + 1) % phrases.length;
          timerId = window.setTimeout(tick, 340);
          return;
        }
        timerId = window.setTimeout(tick, 24);
      }
    }

    function startTyping() {
      if (reducedMotion) {
        stopTyping();
        return;
      }
      if (timerId) window.clearTimeout(timerId);
      phraseIdx = 0;
      charIdx = 0;
      isDeleting = false;
      target.textContent = '';
      timerId = window.setTimeout(tick, 320);
    }

    startTyping();

    onMotionChange(function (isReduced) {
      if (isReduced) stopTyping();
      else startTyping();
    });

    onLangChange(function () {
      startTyping();
    });
  }

  /* ========================================================================
     5. Custom Cursor Glow
     ======================================================================== */

  function initCursorGlow() {
    const glow = document.getElementById('cursor-glow');
    if (!glow || !finePointerQuery.matches) return;

    let rafId = 0;
    let visible = false;
    let targetX = -999;
    let targetY = -999;
    let curX = -999;
    let curY = -999;

    function renderGlow() {
      rafId = 0;
      if (reducedMotion || !visible) return;

      curX = lerp(curX, targetX, 0.16);
      curY = lerp(curY, targetY, 0.16);
      glow.style.transform = 'translate3d(' + curX.toFixed(1) + 'px, ' + curY.toFixed(1) + 'px, 0)';

      if (Math.hypot(targetX - curX, targetY - curY) > 0.35) {
        rafId = window.requestAnimationFrame(renderGlow);
      }
    }

    window.addEventListener(
      'pointermove',
      function (e) {
        if (reducedMotion || e.pointerType !== 'mouse') return;
        targetX = e.clientX;
        targetY = e.clientY;

        if (!visible) {
          curX = targetX;
          curY = targetY;
          visible = true;
          glow.classList.add('is-active');
        }

        const interactive = Boolean(
          e.target && e.target.closest('a, button, input, canvas, .tilt-card')
        );
        glow.classList.toggle('is-interactive', interactive);

        if (!rafId) {
          rafId = window.requestAnimationFrame(renderGlow);
        }
      },
      { passive: true }
    );

    document.addEventListener('mouseleave', function () {
      visible = false;
      glow.classList.remove('is-active', 'is-interactive');
    });

    onMotionChange(function (isReduced) {
      if (isReduced) {
        visible = false;
        glow.classList.remove('is-active', 'is-interactive');
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      }
    });
  }

  /* ========================================================================
     6. Background Interactive Particle Field (Connect + Repel/Attract)
     ======================================================================== */

  function initParticleBackground() {
    const canvas = document.getElementById('bg-particles');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let particles = [];
    let rafId = 0;

    const pointer = {
      x: -9999,
      y: -9999,
      active: false,
      attracting: false
    };

    function createParticles() {
      const area = width * height;
      const count = clamp(Math.floor(area / 17000), 34, 92);
      particles = [];

      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 0.16 + Math.random() * 0.34;
        particles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          baseVx: Math.cos(angle) * speed,
          baseVy: Math.sin(angle) * speed,
          r: 1.15 + Math.random() * 1.45,
          isTeal: Math.random() < 0.28,
          alpha: 0.35 + Math.random() * 0.45
        });
      }
    }

    function resize() {
      const dims = setupCanvas(canvas);
      width = dims.width;
      height = dims.height;
      createParticles();
      drawFrame(true);
    }

    function drawFrame(isStatic) {
      ctx.clearRect(0, 0, width, height);

      const linkDist = width < 640 ? 105 : 138;
      const linkDistSq = linkDist * linkDist;
      const mouseLinkDist = 175;
      const repelRadius = 128;
      const attractBandOuter = 230;

      if (!isStatic) {
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];

          if (pointer.active) {
            const dx = p.x - pointer.x;
            const dy = p.y - pointer.y;
            const dist = Math.hypot(dx, dy);

            if (dist > 0.001) {
              const nx = dx / dist;
              const ny = dy / dist;

              if (pointer.attracting && dist < 260) {
                const pull = (1 - dist / 260) * 0.24;
                if (dist > 28) {
                  p.vx -= nx * pull;
                  p.vy -= ny * pull;
                } else {
                  p.vx += nx * 0.14;
                  p.vy += ny * 0.14;
                }
              } else if (dist < repelRadius) {
                const push = Math.pow(1 - dist / repelRadius, 1.5) * 0.42;
                p.vx += nx * push;
                p.vy += ny * push;
              } else if (dist < attractBandOuter) {
                const band = 1 - Math.abs(dist - 178) / 52;
                if (band > 0) {
                  p.vx -= nx * band * 0.032;
                  p.vy -= ny * band * 0.032;
                }
              }
            }
          }

          p.vx = lerp(p.vx, p.baseVx, 0.025);
          p.vy = lerp(p.vy, p.baseVy, 0.025);

          const spd = Math.hypot(p.vx, p.vy);
          if (spd > 3.2) {
            p.vx = (p.vx / spd) * 3.2;
            p.vy = (p.vy / spd) * 3.2;
          }

          p.x += p.vx;
          p.y += p.vy;

          const pad = 24;
          if (p.x < -pad) p.x = width + pad;
          else if (p.x > width + pad) p.x = -pad;
          if (p.y < -pad) p.y = height + pad;
          else if (p.y > height + pad) p.y = -pad;
        }
      }

      ctx.lineWidth = 0.85;
      for (let i = 0; i < particles.length; i++) {
        const a = particles[i];
        for (let j = i + 1; j < particles.length; j++) {
          const b = particles[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < linkDistSq) {
            const alpha = (1 - Math.sqrt(distSq) / linkDist) * 0.22;
            ctx.strokeStyle = 'rgba(126, 231, 255, ' + alpha.toFixed(3) + ')';
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }

      if (!isStatic && pointer.active) {
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          const dist = Math.hypot(p.x - pointer.x, p.y - pointer.y);
          if (dist < mouseLinkDist) {
            const alpha = (1 - dist / mouseLinkDist) * (pointer.attracting ? 0.5 : 0.34);
            ctx.strokeStyle = pointer.attracting
              ? 'rgba(69, 227, 196, ' + alpha.toFixed(3) + ')'
              : 'rgba(126, 231, 255, ' + alpha.toFixed(3) + ')';
            ctx.lineWidth = pointer.attracting ? 1.15 : 0.9;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(pointer.x, pointer.y);
            ctx.stroke();
          }
        }
      }

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        ctx.fillStyle = p.isTeal
          ? 'rgba(69, 227, 196, ' + p.alpha.toFixed(2) + ')'
          : 'rgba(126, 231, 255, ' + p.alpha.toFixed(2) + ')';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function loop() {
      rafId = 0;
      if (reducedMotion || document.hidden) return;
      drawFrame(false);
      rafId = window.requestAnimationFrame(loop);
    }

    function start() {
      if (reducedMotion) {
        drawFrame(true);
        return;
      }
      if (!rafId && !document.hidden) {
        rafId = window.requestAnimationFrame(loop);
      }
    }

    function stop() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    window.addEventListener(
      'pointermove',
      function (e) {
        if (e.pointerType !== 'mouse') return;
        pointer.x = e.clientX;
        pointer.y = e.clientY;
        pointer.active = true;
      },
      { passive: true }
    );

    window.addEventListener(
      'pointerdown',
      function (e) {
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        if (e.target && e.target.closest('canvas, input, button, a')) return;
        pointer.attracting = true;
      },
      { passive: true }
    );

    window.addEventListener(
      'pointerup',
      function () {
        pointer.attracting = false;
      },
      { passive: true }
    );

    document.addEventListener('mouseleave', function () {
      pointer.active = false;
      pointer.attracting = false;
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stop();
      else start();
    });

    let resizeTimer = 0;
    window.addEventListener('resize', function () {
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(resize, 120);
    });

    onMotionChange(function (isReduced) {
      if (isReduced) {
        stop();
        drawFrame(true);
      } else {
        start();
      }
    });

    resize();
    start();
  }

  /* ========================================================================
     7. Hero Ambient Multi-Channel Scope Canvas
     ======================================================================== */

  function initHeroScope() {
    const canvas = document.getElementById('hero-wave-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let phase = 0;
    let rafId = 0;
    let inView = true;

    function ecgSample(tVal) {
      const u = ((tVal % 1) + 1) % 1;
      const p = 0.14 * Math.exp(-Math.pow((u - 0.16) / 0.038, 2));
      const q = -0.18 * Math.exp(-Math.pow((u - 0.28) / 0.014, 2));
      const r = 1.0 * Math.exp(-Math.pow((u - 0.31) / 0.015, 2));
      const s = -0.32 * Math.exp(-Math.pow((u - 0.345) / 0.016, 2));
      const tw = 0.28 * Math.exp(-Math.pow((u - 0.54) / 0.065, 2));
      return p + q + r + s + tw;
    }

    function draw() {
      if (!width || !height) return;
      ctx.clearRect(0, 0, width, height);

      ctx.strokeStyle = 'rgba(126, 231, 255, 0.07)';
      ctx.lineWidth = 1;
      const cols = 8;
      const rows = 4;
      for (let i = 1; i < cols; i++) {
        const x = (width / cols) * i;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      for (let j = 1; j < rows; j++) {
        const y = (height / rows) * j;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      ctx.beginPath();
      const eegBase = height * 0.82;
      for (let x = 0; x <= width; x += 2) {
        const u = x / width;
        const y =
          eegBase +
          Math.sin(u * 26 + phase * 3.1) * 4.5 +
          Math.sin(u * 47 - phase * 1.9) * 2.2;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(155, 183, 204, 0.32)';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      ctx.beginPath();
      const sclBase = height * 0.62;
      for (let x = 0; x <= width; x += 2) {
        const u = x / width;
        const wave =
          Math.sin(u * 5.2 - phase * 0.75) * 7 +
          Math.cos(u * 2.4 + phase * 0.35) * 4;
        const y = sclBase - wave;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(69, 227, 196, 0.72)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const hrBase = height * 0.42;
      const hrAmp = height * 0.24;
      ctx.beginPath();
      for (let x = 0; x <= width; x += 1.5) {
        const tv = (x / width) * 3.1 - phase * 0.42;
        const y = hrBase - ecgSample(tv) * hrAmp;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(126, 231, 255, 0.22)';
      ctx.lineWidth = 5;
      ctx.stroke();

      ctx.strokeStyle = '#7EE7FF';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    function resize() {
      const dims = setupCanvas(canvas);
      width = dims.width;
      height = dims.height;
      draw();
    }

    function loop() {
      rafId = 0;
      if (reducedMotion || document.hidden || !inView) return;
      phase += 0.018;
      draw();
      rafId = window.requestAnimationFrame(loop);
    }

    function start() {
      if (reducedMotion) {
        draw();
        return;
      }
      if (!rafId && !document.hidden && inView) {
        rafId = window.requestAnimationFrame(loop);
      }
    }

    function stop() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(resize).observe(canvas);
    } else {
      window.addEventListener('resize', resize);
    }

    if (typeof IntersectionObserver === 'function') {
      new IntersectionObserver(function (entries) {
        inView = entries[0] ? entries[0].isIntersecting : true;
        if (inView) start();
        else stop();
      }).observe(canvas);
    }

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stop();
      else start();
    });

    onMotionChange(function (isReduced) {
      if (isReduced) {
        stop();
        draw();
      } else {
        start();
      }
    });

    resize();
    start();
  }

  /* ========================================================================
     8. 3D Tilt Hover on Project Cards
     ======================================================================== */

  function initTiltCards() {
    const cards = Array.from(document.querySelectorAll('.tilt-card'));
    if (!cards.length || !finePointerQuery.matches) return;

    const maxTilt = 7.5;

    cards.forEach(function (card) {
      card.addEventListener('pointerenter', function (e) {
        if (reducedMotion || e.pointerType !== 'mouse') return;
        card.classList.add('is-tilting');
      });

      card.addEventListener('pointermove', function (e) {
        if (reducedMotion || e.pointerType !== 'mouse') return;
        const rect = card.getBoundingClientRect();
        if (!rect.width || !rect.height) return;

        const px = (e.clientX - rect.left) / rect.width;
        const py = (e.clientY - rect.top) / rect.height;
        const rx = (0.5 - py) * maxTilt * 2;
        const ry = (px - 0.5) * maxTilt * 2;

        card.style.setProperty('--mx', (px * 100).toFixed(1) + '%');
        card.style.setProperty('--my', (py * 100).toFixed(1) + '%');
        card.style.transform =
          'perspective(950px) rotateX(' +
          rx.toFixed(2) +
          'deg) rotateY(' +
          ry.toFixed(2) +
          'deg) translateY(-4px)';
      });

      function resetCard() {
        card.classList.remove('is-tilting');
        card.style.transform = '';
      }

      card.addEventListener('pointerleave', resetCard);
      card.addEventListener('blur', resetCard);
    });

    onMotionChange(function (isReduced) {
      if (isReduced) {
        cards.forEach(function (card) {
          card.classList.remove('is-tilting');
          card.style.transform = '';
        });
      }
    });
  }

  /* ========================================================================
     9. Lab 01: VAD Explorer (Local NRC-VAD v2.1/v1 + 3D Scatter + Analytics)
     ======================================================================== */

  function initVADExplorer() {
    const canvas = document.getElementById('vad-canvas');
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Loader & status elements
    const dropzone = document.getElementById('vad-dropzone');
    const fileInput = document.getElementById('vad-file-input');
    const loadBtn = document.getElementById('vad-load-btn');
    const resetLexBtn = document.getElementById('vad-reset-lex-btn');
    const dataBadgeEl = document.getElementById('vad-data-badge');
    const loadStatusEl = document.getElementById('vad-load-status');
    const liveStatusEl = document.getElementById('vad-live-status');

    // Search, pins, quick chips, filters
    const searchInput = document.getElementById('vad-search-input');
    const searchListbox = document.getElementById('vad-search-listbox');
    const pinBtn = document.getElementById('vad-pin-btn');
    const pinnedWrap = document.getElementById('vad-pinned-wrap');
    const pinnedListEl = document.getElementById('vad-pinned-list');
    const clearPinsBtn = document.getElementById('vad-clear-pins-btn');
    const quickChipBtns = Array.from(document.querySelectorAll('#vad-quick-chips .vad-chip[data-term]'));
    const quadFilterBtns = Array.from(document.querySelectorAll('.filter-chip[data-quad]'));
    const domFilterBtns = Array.from(document.querySelectorAll('.filter-chip[data-dom-range]'));
    const filterCountEl = document.getElementById('vad-filter-count');

    // Canvas view controls
    const dragModeBtns = Array.from(document.querySelectorAll('.tool-btn[data-drag-mode]'));
    const viewPresetBtns = Array.from(document.querySelectorAll('.tool-btn[data-view]'));
    const zoomInBtn = document.getElementById('vad-zoom-in');
    const zoomOutBtn = document.getElementById('vad-zoom-out');
    const viewResetBtn = document.getElementById('vad-view-reset');
    const cloudMetaEl = document.getElementById('vad-cloud-meta');

    // Histograms
    const histTargetEl = document.getElementById('vad-hist-target');
    const pctVEl = document.getElementById('vad-pct-v');
    const pctAEl = document.getElementById('vad-pct-a');
    const pctDEl = document.getElementById('vad-pct-d');
    const histCanvases = {
      v: document.getElementById('vad-hist-v'),
      a: document.getElementById('vad-hist-a'),
      d: document.getElementById('vad-hist-d')
    };

    // Explorer mode tabs
    const modeTabs = Array.from(document.querySelectorAll('.vad-mode-tab[data-vad-mode]'));

    // Probe pane controls
    const domSlider = document.getElementById('vad-dominance');
    const domOutput = document.getElementById('vad-dom-output');
    const kSlider = document.getElementById('vad-k-slider');
    const kOutput = document.getElementById('vad-k-output');
    const nearestWordEl = document.getElementById('vad-nearest-word');
    const nearestDistEl = document.getElementById('vad-nearest-dist');
    const valVEl = document.getElementById('vad-val-v');
    const valAEl = document.getElementById('vad-val-a');
    const valDEl = document.getElementById('vad-val-d');
    const neighborsListEl = document.getElementById('vad-neighbors-list');

    // Compare pane controls
    const cmpAInput = document.getElementById('vad-cmp-a');
    const cmpAList = document.getElementById('vad-cmp-a-list');
    const cmpBInput = document.getElementById('vad-cmp-b');
    const cmpBList = document.getElementById('vad-cmp-b-list');
    const cmpSwapBtn = document.getElementById('vad-cmp-swap');
    const cmpPresetBtns = Array.from(document.querySelectorAll('#vad-cmp-presets .preset-btn[data-pair]'));
    const cmpPairLabelEl = document.getElementById('vad-cmp-pair-label');
    const cmpDistEl = document.getElementById('vad-cmp-dist');
    const cmpCoordsPairEl = document.getElementById('vad-cmp-coords-pair');
    const cmpDeltaRowsEl = document.getElementById('vad-cmp-delta-rows');

    // Blend pane controls
    const blendInputs = [
      document.getElementById('vad-blend-w1'),
      document.getElementById('vad-blend-w2'),
      document.getElementById('vad-blend-w3')
    ];
    const blendLists = [
      document.getElementById('vad-blend-w1-list'),
      document.getElementById('vad-blend-w2-list'),
      document.getElementById('vad-blend-w3-list')
    ];
    const blendSliders = [
      document.getElementById('vad-blend-wt1'),
      document.getElementById('vad-blend-wt2'),
      document.getElementById('vad-blend-wt3')
    ];
    const blendPcts = [
      document.getElementById('vad-blend-pct1'),
      document.getElementById('vad-blend-pct2'),
      document.getElementById('vad-blend-pct3')
    ];
    const blendClear3Btn = document.getElementById('vad-blend-clear3');
    const blendPresetBtns = Array.from(document.querySelectorAll('#vad-blend-presets .preset-btn[data-blend]'));
    const blendTopWordEl = document.getElementById('vad-blend-top-word');
    const blendTopDistEl = document.getElementById('vad-blend-top-dist');
    const blendVEl = document.getElementById('vad-blend-v');
    const blendAEl = document.getElementById('vad-blend-a');
    const blendDEl = document.getElementById('vad-blend-d');
    const blendNeighborsListEl = document.getElementById('vad-blend-neighbors-list');

    let lexicon = createBuiltInLexicon();

    const state = {
      mode: 'probe', // 'probe' | 'compare' | 'blend'
      dragMode: 'orbit', // 'orbit' | 'probe'
      v: 0.84,
      a: 0.52,
      d: 0.58,
      k: kSlider ? parseInt(kSlider.value, 10) || 8 : 8,
      selectedWord: null,
      pinnedTerms: [], // array of lowercase terms
      quadrant: 'all',
      domRange: 'all',
      yaw: 0.34,
      pitch: 0.22,
      zoom: 1.0,
      activeViewPreset: 'iso',
      compareA: 'joy',
      compareB: 'sadness',
      blendTerms: ['joy', 'sadness', ''],
      blendWeights: [50, 50, 0],
      lastErrorFile: ''
    };

    // Pre-allocated typed buffers for up to 3000 cloud points (zero GC per frame)
    const MAX_CLOUD = 3000;
    const bufScreenX = new Float32Array(MAX_CLOUD);
    const bufScreenY = new Float32Array(MAX_CLOUD);
    const bufDepth = new Float32Array(MAX_CLOUD);
    const bufRadius = new Float32Array(MAX_CLOUD);
    const bufBucket = new Uint8Array(MAX_CLOUD);
    const bufMatch = new Uint8Array(MAX_CLOUD);
    const cloudBucketCounts = new Int32Array(16);

    // Precomputed bucket styles: 4 depth layers x 4 quadrants (Q1 cyan, Q2 coral, Q3 periwinkle, Q4 teal)
    const QUAD_RGB = [
      '126, 231, 255', // 0: Q1 (+V, +A)
      '255, 123, 147', // 1: Q2 (-V, +A)
      '142, 168, 224', // 2: Q3 (-V, -A)
      '69, 227, 196'   // 3: Q4 (+V, -A)
    ];
    const DEPTH_ALPHA = [0.24, 0.42, 0.62, 0.84];

    let width = 0;
    let height = 0;
    let renderRaf = 0;
    let animRaf = 0;
    let animTarget = null;
    let lastNeighbors = [];
    let lastBlendNeighbors = [];
    let lastBlendResult = null;
    let lastCompareResult = null;
    let clickablePoints = []; // [{ x, y, item }] for canvas hit-testing

    // Initialize default selected word to joy
    state.selectedWord = lookupTerm(lexicon, 'joy');

    function isBuiltInMode() {
      return Boolean(lexicon && lexicon.meta && lexicon.meta.isBuiltIn);
    }

    // Per brief B.4: English term with optional JA/ZH gloss ONLY for built-in illustrative anchors
    function formatTermDisplay(term) {
      if (!term) return '';
      if (isBuiltInMode() && currentLang !== 'en') {
        const key = 'vad_em_' + term.toLowerCase();
        const dict = I18N[currentLang];
        if (dict && Object.prototype.hasOwnProperty.call(dict, key)) {
          return term + ' (' + dict[key] + ')';
        }
      }
      return term;
    }

    function getActiveFilter() {
      return {
        quadrant: state.quadrant,
        domRange: state.domRange
      };
    }

    function announce(msg) {
      if (liveStatusEl && msg) {
        liveStatusEl.textContent = msg;
      }
    }

    /* ---------------- 3D Math & Projection ---------------- */

    const CAM_DIST = 3.8;

    function getSceneGeom() {
      const cx = width * 0.5;
      const cy = height * 0.52;
      const baseScale = Math.min(width, height) * 0.365 * state.zoom;
      const cosY = Math.cos(state.yaw);
      const sinY = Math.sin(state.yaw);
      const cosP = Math.cos(state.pitch);
      const sinP = Math.sin(state.pitch);
      return {
        cx: cx,
        cy: cy,
        scale: baseScale,
        cosY: cosY,
        sinY: sinY,
        cosP: cosP,
        sinP: sinP
      };
    }

    function project3D(v, a, d, g) {
      const x1 = v * g.cosY + d * g.sinY;
      const z1 = -v * g.sinY + d * g.cosY;
      const y2 = a * g.cosP - z1 * g.sinP;
      const z2 = a * g.sinP + z1 * g.cosP;
      const persp = CAM_DIST / (CAM_DIST - z2);
      return {
        x: g.cx + x1 * persp * g.scale,
        y: g.cy - y2 * persp * g.scale,
        z: z2,
        persp: persp
      };
    }

    // Exact inverse projection from screen (sx, sy) onto plane D = dVal
    function unprojectToVAPlane(sx, sy, dVal, g) {
      const u = (sx - g.cx) / g.scale;
      const w = (g.cy - sy) / g.scale;
      const C = CAM_DIST;
      const cY = g.cosY;
      const sY = g.sinY;
      const cP = g.cosP;
      const sP = g.sinP;

      const m11 = C * cY - u * sY * cP;
      const m12 = u * sP;
      const b1 = u * C - (C * sY + u * cY * cP) * dVal;

      const m21 = C * sY * sP - w * sY * cP;
      const m22 = C * cP + w * sP;
      const b2 = w * C - (-C * cY * sP + w * cY * cP) * dVal;

      const det = m11 * m22 - m12 * m21;
      if (Math.abs(det) < 1e-4) return null;

      const v = (b1 * m22 - m12 * b2) / det;
      const a = (m11 * b2 - b1 * m21) / det;
      return {
        v: clamp(v, -1, 1),
        a: clamp(a, -1, 1)
      };
    }

    /* ---------------- Provenance Badge, Status & Chips ---------------- */

    function updateLexiconBadges() {
      const meta = lexicon.meta;
      const nStr = formatInt(lexicon.size);

      if (dataBadgeEl) {
        dataBadgeEl.classList.toggle('is-loaded', !meta.isBuiltIn);
        if (meta.isBuiltIn) {
          dataBadgeEl.textContent = t('vad_badge_illustrative');
        } else if (meta.rescaled) {
          dataBadgeEl.textContent = t('vad_badge_loaded_v1').replace('{n}', nStr);
        } else {
          dataBadgeEl.textContent = t('vad_badge_loaded_v2').replace('{n}', nStr);
        }
      }

      if (loadStatusEl) {
        if (state.lastErrorFile) {
          loadStatusEl.classList.remove('is-loaded');
          loadStatusEl.classList.add('is-error');
          loadStatusEl.textContent = t('vad_status_error').replace('{name}', state.lastErrorFile);
        } else if (meta.isBuiltIn) {
          loadStatusEl.classList.remove('is-loaded', 'is-error');
          loadStatusEl.textContent = t('vad_status_illustrative').replace('{n}', nStr);
        } else {
          loadStatusEl.classList.remove('is-error');
          loadStatusEl.classList.add('is-loaded');
          const key = meta.rescaled ? 'vad_status_loaded_v1' : 'vad_status_loaded_v2';
          loadStatusEl.textContent = t(key).replace('{n}', nStr);
        }
      }

      if (resetLexBtn) {
        resetLexBtn.hidden = meta.isBuiltIn;
      }

      if (cloudMetaEl) {
        const shown = lexicon.cloudIndices.length;
        if (shown < lexicon.size) {
          cloudMetaEl.textContent = t('vad_cloud_sampled')
            .replace('{shown}', formatInt(shown))
            .replace('{total}', nStr);
        } else {
          cloudMetaEl.textContent = t('vad_cloud_all').replace('{n}', nStr);
        }
      }

      updateQuickChips();
      updateFilterCount();
    }

    function updateQuickChips() {
      const selectedLower = state.selectedWord ? state.selectedWord.term.toLowerCase() : '';
      for (let i = 0; i < quickChipBtns.length; i++) {
        const btn = quickChipBtns[i];
        const term = btn.getAttribute('data-term') || '';
        const lower = term.toLowerCase();
        const exists = lexicon.termIndex.has(lower);
        btn.disabled = !exists;
        btn.setAttribute('aria-disabled', exists ? 'false' : 'true');
        btn.classList.toggle('is-active', exists && lower === selectedLower);
        btn.textContent = exists ? formatTermDisplay(term) : term;
        if (!exists) {
          btn.title = t('vad_chip_need_lex').replace('{term}', term);
        } else {
          btn.removeAttribute('title');
        }
      }
    }

    function updateFilterCount() {
      if (!filterCountEl) return;
      const matching = countMatchingTerms(lexicon, getActiveFilter());
      filterCountEl.textContent = t('vad_filter_count_fmt')
        .replace('{shown}', formatInt(matching))
        .replace('{total}', formatInt(lexicon.size));
    }

    function renderPinnedBar() {
      if (!pinnedWrap || !pinnedListEl) return;
      if (!state.pinnedTerms.length) {
        pinnedWrap.hidden = true;
        pinnedListEl.innerHTML = '';
        return;
      }
      pinnedWrap.hidden = false;
      pinnedListEl.innerHTML = state.pinnedTerms
        .map(function (lower) {
          const item = lookupTerm(lexicon, lower);
          const label = item ? formatTermDisplay(item.term) : lower;
          const aria = t('vad_unpin_aria').replace('{term}', item ? item.term : lower);
          return (
            '<span class="vad-pin-chip">' +
            '<span>' + escapeHtml(label) + '</span>' +
            '<button type="button" data-unpin="' + escapeHtml(lower) + '" aria-label="' + escapeHtml(aria) + '">×</button>' +
            '</span>'
          );
        })
        .join('');
    }

    function togglePinTerm(term) {
      const item = lookupTerm(lexicon, term);
      if (!item) return;
      const lower = item.term.toLowerCase();
      const idx = state.pinnedTerms.indexOf(lower);
      if (idx === -1) {
        if (state.pinnedTerms.length >= 8) state.pinnedTerms.shift();
        state.pinnedTerms.push(lower);
      } else {
        state.pinnedTerms.splice(idx, 1);
      }
      renderPinnedBar();
      scheduleRender();
    }

    function ensurePinnedTerm(term) {
      const item = lookupTerm(lexicon, term);
      if (!item) return;
      const lower = item.term.toLowerCase();
      if (state.pinnedTerms.indexOf(lower) === -1) {
        if (state.pinnedTerms.length >= 8) state.pinnedTerms.shift();
        state.pinnedTerms.push(lower);
        renderPinnedBar();
      }
    }

    /* ---------------- Mode Compute & Readouts ---------------- */

    function focusWord(item, pinIt) {
      if (!item) return;
      state.selectedWord = item;
      if (searchInput) searchInput.value = item.term;
      if (pinIt) ensurePinnedTerm(item.term);
      if (state.mode !== 'probe') {
        selectExplorerMode('probe', false);
      }
      animateProbeTo(item.v, item.a, item.d);
      updateQuickChips();
    }

    function renderNeighborList(ulEl, list) {
      if (!ulEl) return;
      if (!list || !list.length) {
        ulEl.innerHTML = '<li class="neighbor-empty">' + escapeHtml(t('vad_no_matches')) + '</li>';
        return;
      }
      ulEl.innerHTML = list
        .map(function (item) {
          const sim = clamp((1 - item.dist / 2.2) * 100, 4, 100);
          const disp = formatTermDisplay(item.term);
          return (
            '<li class="neighbor-item" data-pick-term="' +
            escapeHtml(item.term) +
            '" title="V ' +
            formatSigned(item.v, 2) +
            ', A ' +
            formatSigned(item.a, 2) +
            ', D ' +
            formatSigned(item.d, 2) +
            '">' +
            '<span class="neighbor-name">' +
            escapeHtml(disp) +
            '</span>' +
            '<span class="neighbor-bar-track"><span class="neighbor-bar-fill" style="width:' +
            sim.toFixed(1) +
            '%"></span></span>' +
            '<span class="neighbor-dist">d=' +
            item.dist.toFixed(3) +
            '</span>' +
            '</li>'
          );
        })
        .join('');
    }

    function updateProbeReadouts() {
      const filter = getActiveFilter();
      lastNeighbors = findKNearest(lexicon, { v: state.v, a: state.a, d: state.d }, state.k, filter);
      const top = lastNeighbors[0] || null;

      if (nearestWordEl) {
        nearestWordEl.textContent = top ? formatTermDisplay(top.term) : '—';
      }
      if (nearestDistEl) {
        nearestDistEl.textContent = top ? 'd = ' + top.dist.toFixed(3) : 'd = —';
      }
      if (valVEl) valVEl.textContent = formatSigned(state.v, 2);
      if (valAEl) valAEl.textContent = formatSigned(state.a, 2);
      if (valDEl) valDEl.textContent = formatSigned(state.d, 2);
      if (domOutput) domOutput.textContent = formatSigned(state.d, 2);
      if (domSlider) {
        domSlider.value = state.d.toFixed(2);
        syncRangeTrack(domSlider);
      }
      if (kOutput) kOutput.textContent = String(state.k);
      if (kSlider) {
        kSlider.value = String(state.k);
        syncRangeTrack(kSlider);
      }

      renderNeighborList(neighborsListEl, lastNeighbors);
    }

    function updateCompareReadouts() {
      const wordA = lookupTerm(lexicon, state.compareA);
      const wordB = lookupTerm(lexicon, state.compareB);
      lastCompareResult = wordA && wordB ? compareWords(wordA, wordB) : null;

      if (!lastCompareResult) {
        if (cmpPairLabelEl) cmpPairLabelEl.textContent = '—';
        if (cmpDistEl) cmpDistEl.textContent = '—';
        if (cmpCoordsPairEl) {
          cmpCoordsPairEl.innerHTML = '<span class="neighbor-empty">' + escapeHtml(t('vad_cmp_missing')) + '</span>';
        }
        if (cmpDeltaRowsEl) cmpDeltaRowsEl.innerHTML = '';
        return;
      }

      const r = lastCompareResult;
      const labelA = formatTermDisplay(r.a.term);
      const labelB = formatTermDisplay(r.b.term);

      if (cmpPairLabelEl) cmpPairLabelEl.textContent = labelA + ' → ' + labelB;
      if (cmpDistEl) cmpDistEl.textContent = 'd = ' + r.dist.toFixed(3);
      if (cmpCoordsPairEl) {
        cmpCoordsPairEl.innerHTML =
          '<div class="vad-cmp-point-line"><span class="vad-dot-tag is-a">' +
          escapeHtml(labelA) +
          '</span><span>(' +
          formatSigned(r.a.v, 2) +
          ', ' +
          formatSigned(r.a.a, 2) +
          ', ' +
          formatSigned(r.a.d, 2) +
          ')</span></div>' +
          '<div class="vad-cmp-point-line"><span class="vad-dot-tag is-b">' +
          escapeHtml(labelB) +
          '</span><span>(' +
          formatSigned(r.b.v, 2) +
          ', ' +
          formatSigned(r.b.a, 2) +
          ', ' +
          formatSigned(r.b.d, 2) +
          ')</span></div>';
      }

      if (cmpDeltaRowsEl) {
        const axes = [
          { name: 'ΔV', val: r.dv },
          { name: 'ΔA', val: r.da },
          { name: 'ΔD', val: r.dd }
        ];
        cmpDeltaRowsEl.innerHTML = axes
          .map(function (ax) {
            const pct = clamp((Math.abs(ax.val) / 2) * 50, 1, 50);
            const left = ax.val >= 0 ? 50 : 50 - pct;
            const cls = ax.val >= 0 ? 'is-pos' : 'is-neg';
            return (
              '<div class="vad-delta-row">' +
              '<span class="vad-delta-name">' + ax.name + '</span>' +
              '<span class="vad-delta-track"><span class="vad-delta-fill ' +
              cls +
              '" style="left:' +
              left.toFixed(1) +
              '%;width:' +
              pct.toFixed(1) +
              '%"></span></span>' +
              '<span class="vad-delta-val">' + formatSigned(ax.val, 3) + '</span>' +
              '</div>'
            );
          })
          .join('');
      }
    }

    function updateBlendReadouts() {
      const slots = [];
      let totalActiveWeight = 0;

      for (let i = 0; i < 3; i++) {
        const wSlider = blendSliders[i];
        const wt = state.blendWeights[i];
        if (wSlider) {
          wSlider.value = String(wt);
          syncRangeTrack(wSlider);
        }
        const item = lookupTerm(lexicon, state.blendTerms[i]);
        if (item && wt > 0) {
          slots.push({
            slotIndex: i,
            index: item.index,
            term: item.term,
            v: item.v,
            a: item.a,
            d: item.d,
            weight: wt
          });
          totalActiveWeight += wt;
        }
      }

      // Show normalized percentage per slot
      for (let i = 0; i < 3; i++) {
        if (!blendPcts[i]) continue;
        const found = slots.find(function (s) { return s.slotIndex === i; });
        if (found && totalActiveWeight > 0) {
          blendPcts[i].textContent = Math.round((found.weight / totalActiveWeight) * 100) + '%';
        } else {
          blendPcts[i].textContent = '0%';
        }
      }

      if (slots.length < 2) {
        lastBlendResult = null;
        lastBlendNeighbors = [];
        if (blendTopWordEl) blendTopWordEl.textContent = '—';
        if (blendTopDistEl) blendTopDistEl.textContent = 'd = —';
        if (blendVEl) blendVEl.textContent = '0.00';
        if (blendAEl) blendAEl.textContent = '0.00';
        if (blendDEl) blendDEl.textContent = '0.00';
        if (blendNeighborsListEl) {
          blendNeighborsListEl.innerHTML =
            '<li class="neighbor-empty">' + escapeHtml(t('vad_blend_missing')) + '</li>';
        }
        return;
      }

      lastBlendResult = blendWords(slots);
      const exclude = new Set(slots.map(function (s) { return s.term.toLowerCase(); }));
      const filter = Object.assign({}, getActiveFilter(), { excludeTerms: exclude });
      lastBlendNeighbors = findKNearest(lexicon, lastBlendResult, state.k, filter);

      const top = lastBlendNeighbors[0] || null;
      if (blendTopWordEl) blendTopWordEl.textContent = top ? formatTermDisplay(top.term) : '—';
      if (blendTopDistEl) blendTopDistEl.textContent = top ? 'd = ' + top.dist.toFixed(3) : 'd = —';
      if (blendVEl) blendVEl.textContent = formatSigned(lastBlendResult.v, 2);
      if (blendAEl) blendAEl.textContent = formatSigned(lastBlendResult.a, 2);
      if (blendDEl) blendDEl.textContent = formatSigned(lastBlendResult.d, 2);

      renderNeighborList(blendNeighborsListEl, lastBlendNeighbors);
    }

    /* ---------------- Histograms & Percentiles ---------------- */

    function getHistogramFocus() {
      if (state.mode === 'compare' && lastCompareResult) {
        return {
          label: formatTermDisplay(lastCompareResult.a.term) + ' / ' + formatTermDisplay(lastCompareResult.b.term),
          primary: lastCompareResult.a,
          secondary: lastCompareResult.b
        };
      }
      if (state.mode === 'blend' && lastBlendResult) {
        return {
          label: t('vad_blend_point_label'),
          primary: lastBlendResult,
          secondary: null
        };
      }
      if (state.selectedWord) {
        return {
          label: formatTermDisplay(state.selectedWord.term),
          primary: state.selectedWord,
          secondary: null
        };
      }
      return {
        label: t('vad_probe_label'),
        primary: { v: state.v, a: state.a, d: state.d },
        secondary: null
      };
    }

    const histDims = { v: null, a: null, d: null };

    function resizeHistograms() {
      if (histCanvases.v) histDims.v = setupCanvas(histCanvases.v);
      if (histCanvases.a) histDims.a = setupCanvas(histCanvases.a);
      if (histCanvases.d) histDims.d = setupCanvas(histCanvases.d);
    }

    function drawSingleHistogram(axisKey, counts, maxCount, primaryVal, secondaryVal, rgbColor) {
      const canvasEl = histCanvases[axisKey];
      if (!canvasEl) return;
      let dims = histDims[axisKey];
      if (!dims || dims.width < 10 || dims.height < 10) {
        dims = setupCanvas(canvasEl);
        histDims[axisKey] = dims;
      }
      const hCtx = dims.ctx;
      const w = dims.width;
      const h = dims.height;
      if (!hCtx || w < 10 || h < 10) return;

      hCtx.clearRect(0, 0, w, h);

      const padTop = 6;
      const padBottom = 12;
      const plotH = Math.max(4, h - padTop - padBottom);
      const bins = counts.length;
      const barW = w / bins;

      // Baseline axis
      hCtx.strokeStyle = 'rgba(126, 231, 255, 0.16)';
      hCtx.lineWidth = 1;
      hCtx.beginPath();
      hCtx.moveTo(0, padTop + plotH + 0.5);
      hCtx.lineTo(w, padTop + plotH + 0.5);
      hCtx.stroke();

      // Zero tick
      const zeroX = w * 0.5;
      hCtx.strokeStyle = 'rgba(155, 183, 204, 0.2)';
      hCtx.beginPath();
      hCtx.moveTo(zeroX, padTop);
      hCtx.lineTo(zeroX, padTop + plotH);
      hCtx.stroke();

      // Bars
      if (maxCount > 0) {
        hCtx.fillStyle = 'rgba(' + rgbColor + ', 0.42)';
        for (let b = 0; b < bins; b++) {
          const cnt = counts[b];
          if (!cnt) continue;
          const bh = Math.max(1.5, (cnt / maxCount) * plotH);
          hCtx.fillRect(b * barW + 0.6, padTop + plotH - bh, Math.max(1, barW - 1.2), bh);
        }
      }

      // Secondary marker (e.g., Compare Word B)
      if (typeof secondaryVal === 'number' && Number.isFinite(secondaryVal)) {
        const sx = clamp(((secondaryVal + 1) / 2) * w, 1.5, w - 1.5);
        hCtx.strokeStyle = '#FFBD73';
        hCtx.lineWidth = 1.6;
        hCtx.beginPath();
        hCtx.moveTo(sx, padTop - 2);
        hCtx.lineTo(sx, padTop + plotH);
        hCtx.stroke();
      }

      // Primary marker
      if (typeof primaryVal === 'number' && Number.isFinite(primaryVal)) {
        const px = clamp(((primaryVal + 1) / 2) * w, 1.5, w - 1.5);
        hCtx.strokeStyle = '#ffffff';
        hCtx.lineWidth = 2;
        hCtx.beginPath();
        hCtx.moveTo(px, padTop - 3);
        hCtx.lineTo(px, padTop + plotH);
        hCtx.stroke();

        hCtx.fillStyle = 'rgb(' + rgbColor + ')';
        hCtx.beginPath();
        hCtx.arc(px, padTop, 3, 0, Math.PI * 2);
        hCtx.fill();
      }

      // Tiny -1 / 0 / +1 labels
      hCtx.font = canvasFont(400, '8.5px');
      hCtx.fillStyle = 'rgba(155, 183, 204, 0.6)';
      hCtx.textAlign = 'left';
      hCtx.fillText('-1', 1, h - 1);
      hCtx.textAlign = 'center';
      hCtx.fillText('0', zeroX, h - 1);
      hCtx.textAlign = 'right';
      hCtx.fillText('+1', w - 1, h - 1);
    }

    function renderHistograms() {
      const focus = getHistogramFocus();
      const pcts = computePercentiles(lexicon, focus.primary);
      const hist = lexicon.histograms;

      if (histTargetEl) histTargetEl.textContent = focus.label;
      if (pctVEl) {
        pctVEl.textContent = t('vad_pct_fmt')
          .replace('{val}', formatSigned(focus.primary.v, 2))
          .replace('{pct}', String(Math.round(pcts.vPct)));
      }
      if (pctAEl) {
        pctAEl.textContent = t('vad_pct_fmt')
          .replace('{val}', formatSigned(focus.primary.a, 2))
          .replace('{pct}', String(Math.round(pcts.aPct)));
      }
      if (pctDEl) {
        pctDEl.textContent = t('vad_pct_fmt')
          .replace('{val}', formatSigned(focus.primary.d, 2))
          .replace('{pct}', String(Math.round(pcts.dPct)));
      }

      drawSingleHistogram(
        'v',
        hist.v,
        hist.maxV,
        focus.primary.v,
        focus.secondary ? focus.secondary.v : null,
        '126, 231, 255'
      );
      drawSingleHistogram(
        'a',
        hist.a,
        hist.maxA,
        focus.primary.a,
        focus.secondary ? focus.secondary.a : null,
        '69, 227, 196'
      );
      drawSingleHistogram(
        'd',
        hist.d,
        hist.maxD,
        focus.primary.d,
        focus.secondary ? focus.secondary.d : null,
        '255, 189, 115'
      );
    }

    /* ---------------- 3D Scatter Canvas Rendering ---------------- */

    const CUBE_VERTS = [
      [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
      [-1, -1,  1], [1, -1,  1], [1, 1,  1], [-1, 1,  1]
    ];
    const CUBE_EDGES = [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7]
    ];

    function drawArrow3D(p0, p1, color, lineWidth) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();

      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const len = Math.hypot(dx, dy);
      if (len > 10) {
        const ux = dx / len;
        const uy = dy / len;
        const head = 8;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p1.x - ux * head - uy * 4.2, p1.y - uy * head + ux * 4.2);
        ctx.lineTo(p1.x - ux * head + uy * 4.2, p1.y - uy * head - ux * 4.2);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    function drawLabelPill(text, px, py, borderColor, textColor, placedRects, forceDraw) {
      ctx.font = canvasFont(600, '10.5px');
      const tw = ctx.measureText(text).width;
      const pillW = tw + 12;
      const pillH = 20;
      let lx = px + 9;
      let ly = py - pillH / 2;

      if (lx + pillW > width - 8) {
        lx = px - 9 - pillW;
      }
      lx = clamp(lx, 6, width - pillW - 6);
      ly = clamp(ly, 6, height - pillH - 6);

      if (!forceDraw && placedRects) {
        for (let i = 0; i < placedRects.length; i++) {
          const r = placedRects[i];
          if (lx < r.x + r.w + 3 && lx + pillW + 3 > r.x && ly < r.y + r.h + 2 && ly + pillH + 2 > r.y) {
            return false;
          }
        }
      }

      if (placedRects) {
        placedRects.push({ x: lx, y: ly, w: pillW, h: pillH });
      }

      drawRoundedRect(ctx, lx, ly, pillW, pillH, 6);
      ctx.fillStyle = 'rgba(4, 13, 25, 0.88)';
      ctx.fill();
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = textColor;
      ctx.textAlign = 'left';
      ctx.fillText(text, lx + 6, ly + 13.5);
      return true;
    }

    function draw3DScatter() {
      if (!width || !height || width < 10 || height < 10) return;

      const g = getSceneGeom();
      const filter = getActiveFilter();
      const hasFilter = filter.quadrant !== 'all' || filter.domRange !== 'all';

      ctx.clearRect(0, 0, width, height);
      clickablePoints = [];

      // Subtle space vignette
      const bgGrad = ctx.createRadialGradient(g.cx, g.cy, 20, g.cx, g.cy, Math.max(width, height) * 0.65);
      bgGrad.addColorStop(0, 'rgba(13, 38, 62, 0.25)');
      bgGrad.addColorStop(1, 'rgba(3, 10, 20, 0)');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Quadrant hint labels in corners when nearly front-facing
      if (Math.abs(state.yaw) < 0.25 && Math.abs(state.pitch) < 0.25) {
        const compact = width < 440;
        ctx.font = canvasFont(400, compact ? '8.5px' : '9px');
        ctx.fillStyle = 'rgba(155, 183, 204, 0.34)';
        ctx.textAlign = 'left';
        ctx.fillText(compact ? '+A · −V' : t('vad_quad_tl'), 10, 18);
        ctx.textAlign = 'right';
        ctx.fillText(compact ? '+A · +V' : t('vad_quad_tr'), width - 10, 18);
        ctx.textAlign = 'left';
        ctx.fillText(compact ? '−A · −V' : t('vad_quad_bl'), 10, height - 10);
        ctx.textAlign = 'right';
        ctx.fillText(compact ? '−A · +V' : t('vad_quad_br'), width - 10, height - 10);
      }

      // Project cube corners
      const cubeProj = new Array(8);
      for (let i = 0; i < 8; i++) {
        const cv = CUBE_VERTS[i];
        cubeProj[i] = project3D(cv[0], cv[1], cv[2], g);
      }

      // Draw 3D bounding cube edges
      for (let i = 0; i < CUBE_EDGES.length; i++) {
        const p0 = cubeProj[CUBE_EDGES[i][0]];
        const p1 = cubeProj[CUBE_EDGES[i][1]];
        const avgZ = (p0.z + p1.z) * 0.5;
        const alpha = avgZ > 0 ? 0.24 : 0.1;
        ctx.strokeStyle = 'rgba(126, 231, 255, ' + alpha.toFixed(2) + ')';
        ctx.lineWidth = avgZ > 0 ? 1.05 : 0.85;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }

      // Draw subtle D = state.d slice plane frame in Probe mode
      if (state.mode === 'probe') {
        const s0 = project3D(-1, -1, state.d, g);
        const s1 = project3D(1, -1, state.d, g);
        const s2 = project3D(1, 1, state.d, g);
        const s3 = project3D(-1, 1, state.d, g);

        ctx.save();
        ctx.fillStyle = 'rgba(126, 231, 255, 0.032)';
        ctx.beginPath();
        ctx.moveTo(s0.x, s0.y);
        ctx.lineTo(s1.x, s1.y);
        ctx.lineTo(s2.x, s2.y);
        ctx.lineTo(s3.x, s3.y);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(126, 231, 255, 0.22)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.stroke();
        ctx.restore();
      }

      // Draw central 3D V / A / D axes
      const origin = project3D(0, 0, 0, g);
      const axVNeg = project3D(-1.08, 0, 0, g);
      const axVPos = project3D(1.08, 0, 0, g);
      const axANeg = project3D(0, -1.08, 0, g);
      const axAPos = project3D(0, 1.08, 0, g);
      const axDNeg = project3D(0, 0, -1.08, g);
      const axDPos = project3D(0, 0, 1.08, g);

      ctx.lineWidth = 1.1;
      ctx.strokeStyle = 'rgba(126, 231, 255, 0.36)';
      ctx.beginPath();
      ctx.moveTo(axVNeg.x, axVNeg.y);
      ctx.lineTo(axVPos.x, axVPos.y);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(69, 227, 196, 0.36)';
      ctx.beginPath();
      ctx.moveTo(axANeg.x, axANeg.y);
      ctx.lineTo(axAPos.x, axAPos.y);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 189, 115, 0.38)';
      ctx.beginPath();
      ctx.moveTo(axDNeg.x, axDNeg.y);
      ctx.lineTo(axDPos.x, axDPos.y);
      ctx.stroke();

      // Axis end labels
      ctx.font = canvasFont(600, '10px');
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(126, 231, 255, 0.9)';
      ctx.fillText('+V', clamp(axVPos.x, 16, width - 16), clamp(axVPos.y - 4, 14, height - 6));
      ctx.fillStyle = 'rgba(126, 231, 255, 0.55)';
      ctx.fillText('−V', clamp(axVNeg.x, 16, width - 16), clamp(axVNeg.y - 4, 14, height - 6));

      ctx.fillStyle = 'rgba(69, 227, 196, 0.9)';
      ctx.fillText('+A', clamp(axAPos.x, 16, width - 16), clamp(axAPos.y - 5, 14, height - 6));
      ctx.fillStyle = 'rgba(69, 227, 196, 0.55)';
      ctx.fillText('−A', clamp(axANeg.x, 16, width - 16), clamp(axANeg.y + 11, 14, height - 6));

      if (Math.abs(state.yaw) > 0.08 || Math.abs(state.pitch) > 0.08) {
        ctx.fillStyle = 'rgba(255, 189, 115, 0.92)';
        ctx.fillText('+D', clamp(axDPos.x, 16, width - 16), clamp(axDPos.y - 4, 14, height - 6));
        ctx.fillStyle = 'rgba(255, 189, 115, 0.55)';
        ctx.fillText('−D', clamp(axDNeg.x, 16, width - 16), clamp(axDNeg.y + 10, 14, height - 6));
      }

      // Render sampled cloud (~3000 points max) with Dominance -> depth / size / brightness
      const indices = lexicon.cloudIndices;
      const m = Math.min(indices.length, MAX_CLOUD);
      const vs = lexicon.v;
      const as = lexicon.a;
      const ds = lexicon.d;
      const smallSet = m <= 80;

      cloudBucketCounts.fill(0);
      let unmatchedCount = 0;

      for (let i = 0; i < m; i++) {
        const idx = indices[i];
        const v = vs[idx];
        const a = as[idx];
        const d = ds[idx];

        const x1 = v * g.cosY + d * g.sinY;
        const z1 = -v * g.sinY + d * g.cosY;
        const y2 = a * g.cosP - z1 * g.sinP;
        const z2 = a * g.sinP + z1 * g.cosP;
        const persp = CAM_DIST / (CAM_DIST - z2);

        const sx = g.cx + x1 * persp * g.scale;
        const sy = g.cy - y2 * persp * g.scale;
        bufScreenX[i] = sx;
        bufScreenY[i] = sy;
        bufDepth[i] = z2;

        // Dominance controls size & brightness along with 3D perspective depth
        const dNorm = (d + 1) * 0.5;
        const baseR = smallSet ? 3.2 + dNorm * 3.0 : 1.15 + dNorm * 2.15;
        bufRadius[i] = baseR * Math.min(1.45, Math.max(0.65, persp));

        const matched = !hasFilter || matchesFilter(v, a, d, filter);
        bufMatch[i] = matched ? 1 : 0;

        if (!matched) {
          unmatchedCount += 1;
        } else {
          const quad = v >= 0 ? (a >= 0 ? 0 : 3) : (a >= 0 ? 1 : 2);
          // Combine dominance and screen depth for brightness band (0..3)
          const brightMix = clamp(dNorm * 0.65 + ((z2 + 1.5) / 3) * 0.35, 0, 0.999);
          const layer = Math.min(3, Math.floor(brightMix * 4));
          const bId = layer * 4 + quad;
          bufBucket[i] = bId;
          cloudBucketCounts[bId] += 1;
        }

        if (smallSet) {
          clickablePoints.push({
            x: sx,
            y: sy,
            item: { index: idx, term: lexicon.terms[idx], v: v, a: a, d: d }
          });
        }
      }

      // Draw filtered-out background ghost points first
      if (unmatchedCount > 0) {
        ctx.fillStyle = 'rgba(130, 160, 185, 0.055)';
        if (smallSet) {
          ctx.beginPath();
          for (let i = 0; i < m; i++) {
            if (bufMatch[i] === 0) {
              const r = Math.max(1, bufRadius[i] * 0.72);
              const x = bufScreenX[i];
              const y = bufScreenY[i];
              ctx.moveTo(x + r, y);
              ctx.arc(x, y, r, 0, Math.PI * 2);
            }
          }
          ctx.fill();
        } else {
          for (let i = 0; i < m; i++) {
            if (bufMatch[i] === 0) {
              const r = Math.max(1, bufRadius[i] * 0.72);
              ctx.fillRect(bufScreenX[i] - r, bufScreenY[i] - r, r * 2, r * 2);
            }
          }
        }
      }

      // Draw matching cloud points in 16 color/depth layers (back-to-front by layer 0..3)
      for (let layer = 0; layer < 4; layer++) {
        for (let quad = 0; quad < 4; quad++) {
          const bId = layer * 4 + quad;
          if (!cloudBucketCounts[bId]) continue;
          const alpha = smallSet ? Math.min(0.95, DEPTH_ALPHA[layer] + 0.16) : DEPTH_ALPHA[layer];
          ctx.fillStyle = 'rgba(' + QUAD_RGB[quad] + ', ' + alpha.toFixed(2) + ')';
          if (smallSet) {
            ctx.beginPath();
            for (let i = 0; i < m; i++) {
              if (bufMatch[i] === 1 && bufBucket[i] === bId) {
                const r = bufRadius[i];
                const x = bufScreenX[i];
                const y = bufScreenY[i];
                ctx.moveTo(x + r, y);
                ctx.arc(x, y, r, 0, Math.PI * 2);
              }
            }
            ctx.fill();
          } else {
            for (let i = 0; i < m; i++) {
              if (bufMatch[i] === 1 && bufBucket[i] === bId) {
                const r = bufRadius[i];
                const d2 = r * 2;
                ctx.fillRect(bufScreenX[i] - r, bufScreenY[i] - r, d2, d2);
              }
            }
          }
        }
      }

      const placedLabels = [];

      // Mode-specific 3D overlays
      if (state.mode === 'probe') {
        const probeP = project3D(state.v, state.a, state.d, g);

        // Connectors from probe to top-3 nearest words
        const topConn = Math.min(3, lastNeighbors.length);
        for (let i = topConn - 1; i >= 0; i--) {
          const nb = lastNeighbors[i];
          const np = project3D(nb.v, nb.a, nb.d, g);
          const isFirst = i === 0;
          ctx.save();
          ctx.strokeStyle = isFirst ? 'rgba(126, 231, 255, 0.8)' : 'rgba(155, 214, 236, 0.28)';
          ctx.lineWidth = isFirst ? 1.7 : 1.05;
          ctx.setLineDash(isFirst ? [5, 4] : [3, 5]);
          ctx.beginPath();
          ctx.moveTo(probeP.x, probeP.y);
          ctx.lineTo(np.x, np.y);
          ctx.stroke();
          ctx.restore();
        }

        // Probe orb (Dominance controls size & brightness)
        const dNorm = (state.d + 1) * 0.5;
        const coreR = (6 + dNorm * 10) * Math.min(1.25, Math.max(0.75, probeP.persp));
        const haloR = coreR * 2.7;
        const light = Math.round(48 + dNorm * 42);
        const haloAlpha = 0.22 + dNorm * 0.42;

        const haloGrad = ctx.createRadialGradient(probeP.x, probeP.y, coreR * 0.2, probeP.x, probeP.y, haloR);
        haloGrad.addColorStop(0, 'rgba(126, 231, 255, ' + haloAlpha.toFixed(2) + ')');
        haloGrad.addColorStop(0.55, 'rgba(69, 227, 196, ' + (haloAlpha * 0.35).toFixed(2) + ')');
        haloGrad.addColorStop(1, 'rgba(126, 231, 255, 0)');
        ctx.fillStyle = haloGrad;
        ctx.beginPath();
        ctx.arc(probeP.x, probeP.y, haloR, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(236, 246, 255, ' + (0.45 + dNorm * 0.45).toFixed(2) + ')';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(probeP.x, probeP.y, coreR + 3, 0, Math.PI * 2);
        ctx.stroke();

        const orbGrad = ctx.createRadialGradient(
          probeP.x - coreR * 0.28,
          probeP.y - coreR * 0.28,
          1,
          probeP.x,
          probeP.y,
          coreR
        );
        orbGrad.addColorStop(0, 'hsl(190, 100%, ' + Math.min(98, light + 14) + '%)');
        orbGrad.addColorStop(0.65, 'hsl(192, 96%, ' + light + '%)');
        orbGrad.addColorStop(1, 'hsl(196, 85%, ' + Math.max(30, light - 18) + '%)');
        ctx.fillStyle = orbGrad;
        ctx.beginPath();
        ctx.arc(probeP.x, probeP.y, coreR, 0, Math.PI * 2);
        ctx.fill();

        // Highlight top-3 neighbors on canvas
        for (let i = 0; i < topConn; i++) {
          const nb = lastNeighbors[i];
          const np = project3D(nb.v, nb.a, nb.d, g);
          clickablePoints.push({ x: np.x, y: np.y, item: nb });
          ctx.fillStyle = i === 0 ? '#7EE7FF' : 'rgba(182, 236, 255, 0.9)';
          ctx.beginPath();
          ctx.arc(np.x, np.y, i === 0 ? 5.2 : 3.8, 0, Math.PI * 2);
          ctx.fill();
          drawLabelPill(
            formatTermDisplay(nb.term),
            np.x,
            np.y,
            i === 0 ? 'rgba(126, 231, 255, 0.72)' : 'rgba(126, 231, 255, 0.34)',
            i === 0 ? '#FFFFFF' : '#CFE9FA',
            placedLabels,
            i === 0
          );
        }
      } else if (state.mode === 'compare' && lastCompareResult) {
        const r = lastCompareResult;
        const pA = project3D(r.a.v, r.a.a, r.a.d, g);
        const pB = project3D(r.b.v, r.b.a, r.b.d, g);
        const pMid = project3D(r.midpoint.v, r.midpoint.a, r.midpoint.d, g);

        // Vector glow + arrow A -> B
        ctx.strokeStyle = 'rgba(255, 189, 115, 0.25)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(pA.x, pA.y);
        ctx.lineTo(pB.x, pB.y);
        ctx.stroke();
        drawArrow3D(pA, pB, '#FFBD73', 2.2);

        // Point A (cyan)
        ctx.fillStyle = 'rgba(126, 231, 255, 0.24)';
        ctx.beginPath();
        ctx.arc(pA.x, pA.y, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#7EE7FF';
        ctx.beginPath();
        ctx.arc(pA.x, pA.y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Point B (amber)
        ctx.fillStyle = 'rgba(255, 189, 115, 0.24)';
        ctx.beginPath();
        ctx.arc(pB.x, pB.y, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFBD73';
        ctx.beginPath();
        ctx.arc(pB.x, pB.y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        clickablePoints.push({ x: pA.x, y: pA.y, item: r.a });
        clickablePoints.push({ x: pB.x, y: pB.y, item: r.b });

        drawLabelPill('A · ' + formatTermDisplay(r.a.term), pA.x, pA.y, 'rgba(126, 231, 255, 0.8)', '#7EE7FF', placedLabels, true);
        drawLabelPill('B · ' + formatTermDisplay(r.b.term), pB.x, pB.y, 'rgba(255, 189, 115, 0.8)', '#FFBD73', placedLabels, true);
        drawLabelPill('d = ' + r.dist.toFixed(3), pMid.x, pMid.y, 'rgba(236, 246, 255, 0.45)', '#ECF6FF', placedLabels, true);
      } else if (state.mode === 'blend' && lastBlendResult) {
        const bRes = lastBlendResult;
        const pBlend = project3D(bRes.v, bRes.a, bRes.d, g);
        const srcColors = ['#7EE7FF', '#FFBD73', '#FF7B93'];

        // Lines from source words to blended centroid
        for (let i = 0; i < bRes.sources.length; i++) {
          const src = bRes.sources[i];
          const ps = project3D(src.v, src.a, src.d, g);
          ctx.save();
          ctx.strokeStyle = srcColors[i % srcColors.length];
          ctx.globalAlpha = 0.68;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(ps.x, ps.y);
          ctx.lineTo(pBlend.x, pBlend.y);
          ctx.stroke();
          ctx.restore();

          ctx.fillStyle = srcColors[i % srcColors.length];
          ctx.beginPath();
          ctx.arc(ps.x, ps.y, 5.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.2;
          ctx.stroke();

          clickablePoints.push({ x: ps.x, y: ps.y, item: src });
          const wtPct = Math.round(bRes.normalizedWeights[i] * 100);
          drawLabelPill(
            formatTermDisplay(src.term) + ' ' + wtPct + '%',
            ps.x,
            ps.y,
            srcColors[i % srcColors.length],
            '#ECF6FF',
            placedLabels,
            true
          );
        }

        // Dashed connectors from blended centroid to top-3 nearest words
        const topB = Math.min(3, lastBlendNeighbors.length);
        for (let i = 0; i < topB; i++) {
          const nb = lastBlendNeighbors[i];
          const np = project3D(nb.v, nb.a, nb.d, g);
          ctx.save();
          ctx.strokeStyle = i === 0 ? 'rgba(69, 227, 196, 0.8)' : 'rgba(69, 227, 196, 0.34)';
          ctx.lineWidth = i === 0 ? 1.5 : 1;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(pBlend.x, pBlend.y);
          ctx.lineTo(np.x, np.y);
          ctx.stroke();
          ctx.restore();

          ctx.fillStyle = '#45E3C4';
          ctx.beginPath();
          ctx.arc(np.x, np.y, i === 0 ? 4.8 : 3.6, 0, Math.PI * 2);
          ctx.fill();
          clickablePoints.push({ x: np.x, y: np.y, item: nb });
          drawLabelPill(
            formatTermDisplay(nb.term),
            np.x,
            np.y,
            'rgba(69, 227, 196, 0.65)',
            '#D4FFF5',
            placedLabels,
            i === 0
          );
        }

        // Blended centroid diamond marker
        ctx.fillStyle = 'rgba(69, 227, 196, 0.25)';
        ctx.beginPath();
        ctx.arc(pBlend.x, pBlend.y, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.translate(pBlend.x, pBlend.y);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#45E3C4';
        ctx.fillRect(-6, -6, 12, 12);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(-6, -6, 12, 12);
        ctx.restore();

        drawLabelPill(t('vad_blend_point_label'), pBlend.x, pBlend.y, '#45E3C4', '#45E3C4', placedLabels, true);
      }

      // Highlighted / Pinned searched words (always drawn prominently with labels)
      for (let i = 0; i < state.pinnedTerms.length; i++) {
        const item = lookupTerm(lexicon, state.pinnedTerms[i]);
        if (!item) continue;
        const p = project3D(item.v, item.a, item.d, g);
        clickablePoints.push({ x: p.x, y: p.y, item: item });

        ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 10, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#7EE7FF';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        drawLabelPill(formatTermDisplay(item.term), p.x, p.y, 'rgba(255, 255, 255, 0.65)', '#FFFFFF', placedLabels, true);
      }

      // When using the 12 built-in illustrative anchors, label all remaining anchors cleanly
      if (smallSet) {
        for (let i = 0; i < m; i++) {
          const idx = indices[i];
          const term = lexicon.terms[idx];
          const sx = bufScreenX[i];
          const sy = bufScreenY[i];
          drawLabelPill(
            formatTermDisplay(term),
            sx,
            sy,
            'rgba(126, 231, 255, 0.22)',
            'rgba(210, 234, 248, 0.85)',
            placedLabels,
            false
          );
        }
      }

      if (origin.persp > 0) {
        ctx.fillStyle = 'rgba(126, 231, 255, 0.35)';
        ctx.beginPath();
        ctx.arc(origin.x, origin.y, 2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Subtle localized 3-axis legend along bottom center
      const axisItems = [
        { color: '#7EE7FF', label: t('vad_axis_v') },
        { color: '#45E3C4', label: t('vad_axis_a') },
        { color: '#FFBD73', label: t('vad_axis_d') }
      ];
      ctx.font = canvasFont(500, width < 440 ? '8.5px' : '9.5px');
      const gap = 14;
      let totalLegW = 0;
      const itemWidths = [];
      for (let i = 0; i < axisItems.length; i++) {
        const wItem = 10 + ctx.measureText(axisItems[i].label).width;
        itemWidths.push(wItem);
        totalLegW += wItem + (i > 0 ? gap : 0);
      }
      if (totalLegW < width - 20) {
        let lx = (width - totalLegW) * 0.5;
        const ly = height - 10;
        ctx.textAlign = 'left';
        for (let i = 0; i < axisItems.length; i++) {
          ctx.fillStyle = axisItems[i].color;
          ctx.beginPath();
          ctx.arc(lx + 3, ly - 3, 2.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(186, 214, 232, 0.72)';
          ctx.fillText(axisItems[i].label, lx + 9, ly);
          lx += itemWidths[i] + gap;
        }
      }
    }

    let pendingFull = false;

    function renderAll() {
      renderRaf = 0;
      pendingFull = false;
      if (state.mode === 'probe') {
        updateProbeReadouts();
      } else if (state.mode === 'compare') {
        updateCompareReadouts();
      } else if (state.mode === 'blend') {
        updateBlendReadouts();
      }
      draw3DScatter();
      renderHistograms();
    }

    function flushScheduledRender() {
      renderRaf = 0;
      if (pendingFull) {
        renderAll();
      } else {
        draw3DScatter();
      }
    }

    function scheduleRender() {
      pendingFull = true;
      if (!renderRaf) {
        renderRaf = window.requestAnimationFrame(flushScheduledRender);
      }
    }

    function scheduleCanvasRender() {
      if (!renderRaf) {
        renderRaf = window.requestAnimationFrame(flushScheduledRender);
      }
    }

    function stopAnimation() {
      if (animRaf) {
        window.cancelAnimationFrame(animRaf);
        animRaf = 0;
      }
      animTarget = null;
    }

    function animateProbeTo(tv, ta, td) {
      if (reducedMotion) {
        state.v = tv;
        state.a = ta;
        state.d = td;
        renderAll();
        return;
      }
      renderHistograms();
      animTarget = { v: tv, a: ta, d: td };
      if (!animRaf) {
        const step = function () {
          animRaf = 0;
          if (!animTarget) return;
          state.v = lerp(state.v, animTarget.v, 0.24);
          state.a = lerp(state.a, animTarget.a, 0.24);
          state.d = lerp(state.d, animTarget.d, 0.24);

          if (Math.hypot(animTarget.v - state.v, animTarget.a - state.a, animTarget.d - state.d) < 0.004) {
            state.v = animTarget.v;
            state.a = animTarget.a;
            state.d = animTarget.d;
            animTarget = null;
            renderAll();
          } else {
            renderAll();
            animRaf = window.requestAnimationFrame(step);
          }
        };
        animRaf = window.requestAnimationFrame(step);
      }
    }

    /* ---------------- Autocomplete Combobox Helper ---------------- */

    function attachAutocomplete(inputEl, listEl, onSelect, onLiveInput) {
      if (!inputEl || !listEl) return;
      let results = [];
      let activeIdx = -1;

      function closeList() {
        listEl.hidden = true;
        inputEl.setAttribute('aria-expanded', 'false');
        inputEl.removeAttribute('aria-activedescendant');
        activeIdx = -1;
      }

      function renderList() {
        const q = inputEl.value.trim();
        if (!q) {
          closeList();
          return;
        }
        results = prefixSearch(lexicon, q, 12);
        activeIdx = results.length ? 0 : -1;

        if (!results.length) {
          listEl.innerHTML = '<li class="vad-ac-empty">' + escapeHtml(t('vad_ac_no_match')) + '</li>';
        } else {
          listEl.innerHTML = results
            .map(function (item, idx) {
              const optId = listEl.id + '-opt-' + idx;
              const isAct = idx === activeIdx;
              return (
                '<li id="' +
                optId +
                '" role="option" aria-selected="' +
                (isAct ? 'true' : 'false') +
                '" class="vad-ac-item' +
                (isAct ? ' is-active' : '') +
                '" data-ac-idx="' +
                idx +
                '">' +
                '<span>' +
                escapeHtml(formatTermDisplay(item.term)) +
                '</span>' +
                '<span class="vad-ac-coords">(' +
                formatSigned(item.v, 2) +
                ', ' +
                formatSigned(item.a, 2) +
                ', ' +
                formatSigned(item.d, 2) +
                ')</span>' +
                '</li>'
              );
            })
            .join('');
        }

        listEl.hidden = false;
        inputEl.setAttribute('aria-expanded', 'true');
        if (activeIdx >= 0) {
          inputEl.setAttribute('aria-activedescendant', listEl.id + '-opt-' + activeIdx);
        } else {
          inputEl.removeAttribute('aria-activedescendant');
        }
      }

      function highlightIndex(nextIdx) {
        if (!results.length) return;
        activeIdx = ((nextIdx % results.length) + results.length) % results.length;
        const items = listEl.querySelectorAll('.vad-ac-item');
        for (let i = 0; i < items.length; i++) {
          const isAct = i === activeIdx;
          items[i].classList.toggle('is-active', isAct);
          items[i].setAttribute('aria-selected', isAct ? 'true' : 'false');
          if (isAct) {
            inputEl.setAttribute('aria-activedescendant', items[i].id);
            if (typeof items[i].scrollIntoView === 'function') {
              items[i].scrollIntoView({ block: 'nearest' });
            }
          }
        }
      }

      function commitIndex(idx) {
        const chosen = results[idx];
        if (!chosen) return;
        inputEl.value = chosen.term;
        closeList();
        onSelect(chosen);
      }

      inputEl.addEventListener('input', function () {
        renderList();
        if (typeof onLiveInput === 'function') {
          onLiveInput(inputEl.value);
        }
      });

      inputEl.addEventListener('focus', function () {
        if (inputEl.value.trim()) renderList();
      });

      inputEl.addEventListener('blur', function () {
        window.setTimeout(closeList, 130);
      });

      inputEl.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (listEl.hidden) renderList();
          else highlightIndex(activeIdx + 1);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (!listEl.hidden) highlightIndex(activeIdx - 1);
        } else if (e.key === 'Enter') {
          if (!listEl.hidden && activeIdx >= 0 && results[activeIdx]) {
            e.preventDefault();
            commitIndex(activeIdx);
          } else {
            const exact = lookupTerm(lexicon, inputEl.value);
            if (exact) {
              e.preventDefault();
              closeList();
              onSelect(exact);
            }
          }
        } else if (e.key === 'Escape') {
          closeList();
        }
      });

      listEl.addEventListener('mousedown', function (e) {
        const li = e.target.closest('.vad-ac-item[data-ac-idx]');
        if (!li) return;
        e.preventDefault();
        const idx = parseInt(li.getAttribute('data-ac-idx'), 10);
        if (Number.isFinite(idx)) commitIndex(idx);
      });
    }

    /* ---------------- Local File Loading (FileReader) ---------------- */

    function loadLexiconFile(file) {
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function () {
        const text = typeof reader.result === 'string' ? reader.result : '';
        const parsed = parseNRCVAD(text, { fileName: file.name });

        if (!parsed || !parsed.meta.valid || !parsed.size) {
          state.lastErrorFile = file.name;
          updateLexiconBadges();
          announce(t('vad_status_error').replace('{name}', file.name));
          return;
        }

        state.lastErrorFile = '';
        lexicon = parsed;

        // Retain only pinned terms that exist in the loaded lexicon
        state.pinnedTerms = state.pinnedTerms.filter(function (lower) {
          return lexicon.termIndex.has(lower);
        });
        renderPinnedBar();

        // Pick sensible defaults if current compare/blend words aren't present
        function pickFallbackTerm(preferred, fallbackIdx) {
          const hit = lookupTerm(lexicon, preferred);
          if (hit) return hit.term;
          const idx = clamp(fallbackIdx, 0, Math.max(0, lexicon.size - 1));
          return lexicon.terms[idx] || '';
        }

        state.compareA = pickFallbackTerm(state.compareA || 'joy', 0);
        state.compareB = pickFallbackTerm(state.compareB || 'sadness', Math.max(0, lexicon.size - 1));
        if (cmpAInput) cmpAInput.value = state.compareA;
        if (cmpBInput) cmpBInput.value = state.compareB;

        state.blendTerms[0] = pickFallbackTerm(state.blendTerms[0] || 'joy', 0);
        state.blendTerms[1] = pickFallbackTerm(state.blendTerms[1] || 'sadness', Math.max(0, lexicon.size - 1));
        if (state.blendTerms[2] && !lexicon.termIndex.has(state.blendTerms[2].toLowerCase())) {
          state.blendTerms[2] = '';
          state.blendWeights[2] = 0;
        }
        for (let i = 0; i < 3; i++) {
          if (blendInputs[i]) blendInputs[i].value = state.blendTerms[i];
        }

        const joyOrFirst = lookupTerm(lexicon, 'joy') || lookupTerm(lexicon, lexicon.terms[0]);
        if (joyOrFirst) {
          state.selectedWord = joyOrFirst;
          state.v = joyOrFirst.v;
          state.a = joyOrFirst.a;
          state.d = joyOrFirst.d;
          if (searchInput) searchInput.value = joyOrFirst.term;
        }

        updateLexiconBadges();
        renderAll();
        announce(
          t('vad_live_loaded')
            .replace('{n}', formatInt(lexicon.size))
            .replace('{name}', file.name)
        );
      };
      reader.readAsText(file, 'utf-8');
    }

    if (loadBtn && fileInput) {
      loadBtn.addEventListener('click', function () {
        fileInput.click();
      });

      fileInput.addEventListener('change', function () {
        if (fileInput.files && fileInput.files[0]) {
          loadLexiconFile(fileInput.files[0]);
        }
      });
    }

    if (dropzone) {
      let dragDepth = 0;
      dropzone.addEventListener('dragenter', function (e) {
        e.preventDefault();
        dragDepth += 1;
        dropzone.classList.add('is-dragover');
      });
      dropzone.addEventListener('dragover', function (e) {
        e.preventDefault();
      });
      dropzone.addEventListener('dragleave', function () {
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) dropzone.classList.remove('is-dragover');
      });
      dropzone.addEventListener('drop', function (e) {
        e.preventDefault();
        dragDepth = 0;
        dropzone.classList.remove('is-dragover');
        const files = e.dataTransfer && e.dataTransfer.files;
        if (files && files[0]) {
          loadLexiconFile(files[0]);
        }
      });
    }

    if (resetLexBtn) {
      resetLexBtn.addEventListener('click', function () {
        state.lastErrorFile = '';
        lexicon = createBuiltInLexicon();
        if (fileInput) fileInput.value = '';
        state.pinnedTerms = [];
        renderPinnedBar();
        state.compareA = 'joy';
        state.compareB = 'sadness';
        if (cmpAInput) cmpAInput.value = 'joy';
        if (cmpBInput) cmpBInput.value = 'sadness';
        state.blendTerms = ['joy', 'sadness', ''];
        state.blendWeights = [50, 50, 0];
        for (let i = 0; i < 3; i++) {
          if (blendInputs[i]) blendInputs[i].value = state.blendTerms[i];
        }
        const joy = lookupTerm(lexicon, 'joy');
        if (joy) {
          state.selectedWord = joy;
          state.v = joy.v;
          state.a = joy.a;
          state.d = joy.d;
          if (searchInput) searchInput.value = '';
        }
        updateLexiconBadges();
        renderAll();
        announce(t('vad_live_reset').replace('{n}', String(lexicon.size)));
      });
    }

    /* ---------------- Wire Search, Chips, Filters, View Controls ---------------- */

    attachAutocomplete(
      searchInput,
      searchListbox,
      function (chosen) {
        focusWord(chosen, true);
      },
      null
    );

    if (pinBtn) {
      pinBtn.addEventListener('click', function () {
        const candidate =
          (searchInput && lookupTerm(lexicon, searchInput.value)) ||
          state.selectedWord ||
          lastNeighbors[0];
        if (candidate) togglePinTerm(candidate.term);
      });
    }

    if (pinnedListEl) {
      pinnedListEl.addEventListener('click', function (e) {
        const btn = e.target.closest('button[data-unpin]');
        if (!btn) return;
        const lower = btn.getAttribute('data-unpin');
        const idx = state.pinnedTerms.indexOf(lower);
        if (idx !== -1) {
          state.pinnedTerms.splice(idx, 1);
          renderPinnedBar();
          scheduleRender();
        }
      });
    }

    if (clearPinsBtn) {
      clearPinsBtn.addEventListener('click', function () {
        state.pinnedTerms = [];
        renderPinnedBar();
        scheduleRender();
      });
    }

    quickChipBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.disabled) return;
        const term = btn.getAttribute('data-term');
        const item = lookupTerm(lexicon, term);
        if (item) focusWord(item, true);
      });
    });

    quadFilterBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const q = btn.getAttribute('data-quad') || 'all';
        state.quadrant = q;
        quadFilterBtns.forEach(function (b) {
          const active = b.getAttribute('data-quad') === q;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        updateFilterCount();
        renderAll();
      });
    });

    domFilterBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const dr = btn.getAttribute('data-dom-range') || 'all';
        state.domRange = dr;
        domFilterBtns.forEach(function (b) {
          const active = b.getAttribute('data-dom-range') === dr;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        updateFilterCount();
        renderAll();
      });
    });

    function setDragMode(mode) {
      state.dragMode = mode === 'probe' ? 'probe' : 'orbit';
      dragModeBtns.forEach(function (btn) {
        const active = btn.getAttribute('data-drag-mode') === state.dragMode;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    }

    dragModeBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        setDragMode(btn.getAttribute('data-drag-mode'));
      });
    });

    function setCameraView(preset) {
      state.activeViewPreset = preset;
      if (preset === 'front') {
        state.yaw = 0;
        state.pitch = 0;
      } else if (preset === 'top') {
        state.yaw = 0;
        state.pitch = 1.42;
      } else {
        state.yaw = 0.34;
        state.pitch = 0.22;
      }
      viewPresetBtns.forEach(function (btn) {
        btn.classList.toggle('is-active', btn.getAttribute('data-view') === preset);
      });
      scheduleCanvasRender();
    }

    viewPresetBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        setCameraView(btn.getAttribute('data-view') || 'iso');
      });
    });

    if (zoomInBtn) {
      zoomInBtn.addEventListener('click', function () {
        state.zoom = clamp(state.zoom * 1.18, 0.55, 3.2);
        scheduleCanvasRender();
      });
    }
    if (zoomOutBtn) {
      zoomOutBtn.addEventListener('click', function () {
        state.zoom = clamp(state.zoom / 1.18, 0.55, 3.2);
        scheduleCanvasRender();
      });
    }
    if (viewResetBtn) {
      viewResetBtn.addEventListener('click', function () {
        state.zoom = 1.0;
        setCameraView('iso');
      });
    }

    /* ---------------- Mode Tabs (Probe / Compare / Blend) ---------------- */

    function selectExplorerMode(modeName, shouldFocus) {
      state.mode = modeName;
      modeTabs.forEach(function (btn) {
        const active = btn.getAttribute('data-vad-mode') === modeName;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
        btn.setAttribute('tabindex', active ? '0' : '-1');
        const panelId = btn.getAttribute('aria-controls');
        const panel = panelId ? document.getElementById(panelId) : null;
        if (panel) panel.hidden = !active;
        if (active && shouldFocus) btn.focus();
      });
      renderAll();
    }

    modeTabs.forEach(function (btn, idx) {
      btn.addEventListener('click', function () {
        const m = btn.getAttribute('data-vad-mode');
        if (m) selectExplorerMode(m, false);
      });
      btn.addEventListener('keydown', function (e) {
        let nextIdx = -1;
        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % modeTabs.length;
        else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + modeTabs.length) % modeTabs.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = modeTabs.length - 1;
        if (nextIdx !== -1) {
          e.preventDefault();
          const nextM = modeTabs[nextIdx].getAttribute('data-vad-mode');
          if (nextM) selectExplorerMode(nextM, true);
        }
      });
    });

    /* ---------------- Probe, Compare & Blend Controls ---------------- */

    if (domSlider) {
      domSlider.addEventListener('input', function () {
        stopAnimation();
        state.d = parseFloat(domSlider.value);
        state.selectedWord = null;
        updateQuickChips();
        scheduleRender();
      });
    }

    if (kSlider) {
      kSlider.addEventListener('input', function () {
        state.k = parseInt(kSlider.value, 10) || 8;
        scheduleRender();
      });
    }

    function bindNeighborPick(ulEl) {
      if (!ulEl) return;
      ulEl.addEventListener('click', function (e) {
        const li = e.target.closest('.neighbor-item[data-pick-term]');
        if (!li) return;
        const item = lookupTerm(lexicon, li.getAttribute('data-pick-term'));
        if (item) focusWord(item, false);
      });
    }
    bindNeighborPick(neighborsListEl);
    bindNeighborPick(blendNeighborsListEl);

    // Compare controls
    attachAutocomplete(
      cmpAInput,
      cmpAList,
      function (chosen) {
        state.compareA = chosen.term;
        renderAll();
      },
      function (val) {
        state.compareA = val;
        if (lookupTerm(lexicon, val)) renderAll();
      }
    );

    attachAutocomplete(
      cmpBInput,
      cmpBList,
      function (chosen) {
        state.compareB = chosen.term;
        renderAll();
      },
      function (val) {
        state.compareB = val;
        if (lookupTerm(lexicon, val)) renderAll();
      }
    );

    if (cmpSwapBtn) {
      cmpSwapBtn.addEventListener('click', function () {
        const tmp = state.compareA;
        state.compareA = state.compareB;
        state.compareB = tmp;
        if (cmpAInput) cmpAInput.value = state.compareA;
        if (cmpBInput) cmpBInput.value = state.compareB;
        renderAll();
      });
    }

    cmpPresetBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const pair = (btn.getAttribute('data-pair') || '').split('|');
        if (pair.length === 2) {
          state.compareA = pair[0];
          state.compareB = pair[1];
          if (cmpAInput) cmpAInput.value = pair[0];
          if (cmpBInput) cmpBInput.value = pair[1];
          renderAll();
        }
      });
    });

    // Blend controls
    for (let i = 0; i < 3; i++) {
      (function (slotIdx) {
        attachAutocomplete(
          blendInputs[slotIdx],
          blendLists[slotIdx],
          function (chosen) {
            state.blendTerms[slotIdx] = chosen.term;
            if (slotIdx === 2 && state.blendWeights[2] === 0) {
              state.blendWeights[2] = 35;
            }
            renderAll();
          },
          function (val) {
            state.blendTerms[slotIdx] = val;
            if (slotIdx === 2 && val.trim() && state.blendWeights[2] === 0 && lookupTerm(lexicon, val)) {
              state.blendWeights[2] = 35;
            }
            renderAll();
          }
        );

        if (blendSliders[slotIdx]) {
          blendSliders[slotIdx].addEventListener('input', function () {
            state.blendWeights[slotIdx] = parseInt(blendSliders[slotIdx].value, 10) || 0;
            scheduleRender();
          });
        }
      })(i);
    }

    if (blendClear3Btn) {
      blendClear3Btn.addEventListener('click', function () {
        state.blendTerms[2] = '';
        state.blendWeights[2] = 0;
        if (blendInputs[2]) blendInputs[2].value = '';
        renderAll();
      });
    }

    blendPresetBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const spec = (btn.getAttribute('data-blend') || '').split('|');
        state.blendTerms = ['', '', ''];
        state.blendWeights = [0, 0, 0];
        for (let i = 0; i < Math.min(3, spec.length); i++) {
          const parts = spec[i].split(':');
          state.blendTerms[i] = parts[0] || '';
          state.blendWeights[i] = parseInt(parts[1], 10) || 50;
        }
        for (let i = 0; i < 3; i++) {
          if (blendInputs[i]) blendInputs[i].value = state.blendTerms[i];
        }
        renderAll();
      });
    });

    /* ---------------- 3D Canvas Pointer, Wheel & Keyboard ---------------- */

    const pointerState = {
      active: false,
      pointerId: null,
      kind: 'orbit', // 'orbit' | 'probe'
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      moved: false
    };

    function getCanvasPt(e) {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    function moveProbeToScreen(pt) {
      const g = getSceneGeom();
      const va = unprojectToVAPlane(pt.x, pt.y, state.d, g);
      if (!va) return;
      state.v = va.v;
      state.a = va.a;
      state.selectedWord = null;
      updateQuickChips();
      scheduleRender();
    }

    canvas.addEventListener('pointerdown', function (e) {
      stopAnimation();
      const pt = getCanvasPt(e);
      const g = getSceneGeom();

      let kind = state.dragMode;
      if (e.shiftKey) {
        kind = kind === 'orbit' ? 'probe' : 'orbit';
      }

      // Grabbing directly on the probe orb always drags the probe
      if (state.mode === 'probe') {
        const probeP = project3D(state.v, state.a, state.d, g);
        if (Math.hypot(pt.x - probeP.x, pt.y - probeP.y) <= 24) {
          kind = 'probe';
        }
      }

      pointerState.active = true;
      pointerState.pointerId = e.pointerId;
      pointerState.kind = kind;
      pointerState.startX = pt.x;
      pointerState.startY = pt.y;
      pointerState.lastX = pt.x;
      pointerState.lastY = pt.y;
      pointerState.moved = false;

      canvas.classList.add('is-dragging');
      if (typeof canvas.setPointerCapture === 'function') {
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch (_) {
          // Ignore if unsupported
        }
      }

      if (kind === 'probe' && state.mode === 'probe') {
        moveProbeToScreen(pt);
      }
    });

    canvas.addEventListener('pointermove', function (e) {
      if (!pointerState.active) return;
      const pt = getCanvasPt(e);
      const dx = pt.x - pointerState.lastX;
      const dy = pt.y - pointerState.lastY;
      if (Math.hypot(pt.x - pointerState.startX, pt.y - pointerState.startY) > 4) {
        pointerState.moved = true;
      }
      pointerState.lastX = pt.x;
      pointerState.lastY = pt.y;

      if (pointerState.kind === 'probe' && state.mode === 'probe') {
        moveProbeToScreen(pt);
      } else {
        state.yaw += dx * 0.0085;
        state.pitch = clamp(state.pitch + dy * 0.0085, -1.45, 1.45);
        viewPresetBtns.forEach(function (btn) {
          btn.classList.remove('is-active');
        });
        scheduleCanvasRender();
      }
    });

    function endCanvasDrag(e) {
      if (!pointerState.active) return;
      const wasMoved = pointerState.moved;
      const pid = pointerState.pointerId;
      pointerState.active = false;
      pointerState.pointerId = null;
      canvas.classList.remove('is-dragging');

      if (pid !== null && typeof canvas.releasePointerCapture === 'function') {
        try {
          canvas.releasePointerCapture(pid);
        } catch (_) {
          // Ignore
        }
      }

      // Click (minimal drag): pick a highlighted point or move probe in V-A plane
      if (!wasMoved && e && e.type === 'pointerup') {
        const pt = getCanvasPt(e);
        let picked = null;
        let bestD = 18;
        for (let i = 0; i < clickablePoints.length; i++) {
          const cp = clickablePoints[i];
          const dist = Math.hypot(pt.x - cp.x, pt.y - cp.y);
          if (dist < bestD) {
            bestD = dist;
            picked = cp.item;
          }
        }
        if (picked) {
          focusWord(picked, false);
        } else if (state.mode === 'probe') {
          moveProbeToScreen(pt);
        }
      }
    }

    canvas.addEventListener('pointerup', endCanvasDrag);
    canvas.addEventListener('pointercancel', endCanvasDrag);

    canvas.addEventListener(
      'wheel',
      function (e) {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.09 : 0.92;
        state.zoom = clamp(state.zoom * factor, 0.55, 3.2);
        scheduleCanvasRender();
      },
      { passive: false }
    );

    canvas.addEventListener('keydown', function (e) {
      const step = e.shiftKey ? 0.02 : 0.06;
      let handled = true;
      if (e.key === 'ArrowRight') {
        state.v = clamp(state.v + step, -1, 1);
        state.selectedWord = null;
      } else if (e.key === 'ArrowLeft') {
        state.v = clamp(state.v - step, -1, 1);
        state.selectedWord = null;
      } else if (e.key === 'ArrowUp') {
        state.a = clamp(state.a + step, -1, 1);
        state.selectedWord = null;
      } else if (e.key === 'ArrowDown') {
        state.a = clamp(state.a - step, -1, 1);
        state.selectedWord = null;
      } else if (e.key === ']') {
        state.d = clamp(state.d + step, -1, 1);
        state.selectedWord = null;
      } else if (e.key === '[') {
        state.d = clamp(state.d - step, -1, 1);
        state.selectedWord = null;
      } else if (e.key === 'q' || e.key === 'Q') {
        state.yaw -= 0.14;
      } else if (e.key === 'e' || e.key === 'E') {
        state.yaw += 0.14;
      } else if (e.key === '+' || e.key === '=') {
        state.zoom = clamp(state.zoom * 1.14, 0.55, 3.2);
      } else if (e.key === '-' || e.key === '_') {
        state.zoom = clamp(state.zoom / 1.14, 0.55, 3.2);
      } else if (e.key === '0' || e.key === 'r' || e.key === 'R') {
        state.zoom = 1.0;
        setCameraView('iso');
        e.preventDefault();
        return;
      } else {
        handled = false;
      }

      if (handled) {
        stopAnimation();
        e.preventDefault();
        updateQuickChips();
        renderAll();
      }
    });

    function resize() {
      const dims = setupCanvas(canvas);
      width = dims.width;
      height = dims.height;
      resizeHistograms();
      renderAll();
    }

    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(resize).observe(canvas);
    } else {
      window.addEventListener('resize', resize);
    }

    onLangChange(function () {
      updateLexiconBadges();
      renderPinnedBar();
      renderAll();
    });

    updateLexiconBadges();
    renderPinnedBar();
    resize();
    return { resize: resize, render: renderAll };
  }

  /* ========================================================================
     10. Lab 02: Simulated HR / SCL Recovery Curve
     ======================================================================== */

  function initRecoveryDemo() {
    const canvas = document.getElementById('recovery-canvas');
    const modeButtons = Array.from(document.querySelectorAll('.mode-btn[data-signal]'));
    const baselineSlider = document.getElementById('rec-baseline');
    const amplitudeSlider = document.getElementById('rec-amplitude');
    const tauSlider = document.getElementById('rec-tau');

    const baselineOut = document.getElementById('rec-baseline-out');
    const amplitudeOut = document.getElementById('rec-amplitude-out');
    const tauOut = document.getElementById('rec-tau-out');
    const t90El = document.getElementById('rec-t90-value');
    const formulaLineEl = document.getElementById('rec-formula-line');
    const peakOut = document.getElementById('rec-peak-out');
    const targetOut = document.getElementById('rec-target-out');
    const t50Out = document.getElementById('rec-t50-out');

    if (!canvas || !baselineSlider || !amplitudeSlider || !tauSlider) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const presets = {
      hr: {
        unit: 'bpm',
        yAxisKey: 'rec_y_hr',
        yAxisCompact: 'HR (bpm)',
        decimals: 1,
        baseline: { min: 50, max: 100, step: 0.5, val: 68 },
        amplitude: { min: 5, max: 45, step: 0.5, val: 22 },
        tau: { min: 2, max: 30, step: 0.5, val: 8 }
      },
      scl: {
        unit: 'µS',
        yAxisKey: 'rec_y_scl',
        yAxisCompact: 'SCL (µS)',
        decimals: 2,
        baseline: { min: 1.0, max: 15.0, step: 0.1, val: 4.0 },
        amplitude: { min: 0.5, max: 8.0, step: 0.1, val: 3.0 },
        tau: { min: 2, max: 30, step: 0.5, val: 12 }
      }
    };

    const state = {
      mode: 'hr',
      baseline: 68,
      amplitude: 22,
      tau: 8,
      hoverT: null
    };

    let width = 0;
    let height = 0;

    function configureSlider(el, cfg) {
      el.min = String(cfg.min);
      el.max = String(cfg.max);
      el.step = String(cfg.step);
      el.value = String(cfg.val);
      syncRangeTrack(el);
    }

    function applyMode(mode) {
      const cfg = presets[mode];
      if (!cfg) return;
      state.mode = mode;
      state.baseline = cfg.baseline.val;
      state.amplitude = cfg.amplitude.val;
      state.tau = cfg.tau.val;
      state.hoverT = null;

      configureSlider(baselineSlider, cfg.baseline);
      configureSlider(amplitudeSlider, cfg.amplitude);
      configureSlider(tauSlider, cfg.tau);

      modeButtons.forEach(function (btn) {
        const active = btn.getAttribute('data-signal') === mode;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });

      render();
    }

    function getMetrics() {
      const B = state.baseline;
      const A = state.amplitude;
      const tau = state.tau;
      const t90 = tau * Math.LN10;
      const t50 = tau * Math.LN2;
      const peak = B + A;
      const y90 = B + 0.1 * A;
      return { B: B, A: A, tau: tau, t90: t90, t50: t50, peak: peak, y90: y90 };
    }

    function getPlotFrame(m) {
      const padLeft = width < 430 ? 48 : 58;
      const padRight = 22;
      const padTop = 26;
      const padBottom = 40;
      const w = Math.max(10, width - padLeft - padRight);
      const h = Math.max(10, height - padTop - padBottom);

      const tMax = Math.max(25, Math.ceil((m.t90 * 1.38) / 5) * 5);
      const tPre = Math.max(3, Math.round(tMax * 0.12));
      const tMin = -tPre;

      const yMin = Math.max(0, m.B - m.A * 0.24);
      const yMax = m.peak + m.A * 0.18;

      return {
        left: padLeft,
        right: width - padRight,
        top: padTop,
        bottom: height - padBottom,
        w: w,
        h: h,
        tMin: tMin,
        tMax: tMax,
        yMin: yMin,
        yMax: yMax
      };
    }

    function evalCurve(tVal, m) {
      if (tVal < 0) return m.B;
      return m.B + m.A * Math.exp(-tVal / m.tau);
    }

    function tToX(tVal, f) {
      return f.left + ((tVal - f.tMin) / (f.tMax - f.tMin)) * f.w;
    }

    function yToPx(y, f) {
      return f.bottom - ((y - f.yMin) / (f.yMax - f.yMin)) * f.h;
    }

    function updateReadouts(m) {
      const cfg = presets[state.mode];
      const dec = cfg.decimals;
      const unit = cfg.unit;

      if (baselineOut) baselineOut.textContent = m.B.toFixed(dec) + ' ' + unit;
      if (amplitudeOut) amplitudeOut.textContent = '+' + m.A.toFixed(dec) + ' ' + unit;
      if (tauOut) tauOut.textContent = m.tau.toFixed(1) + ' s';

      if (t90El) t90El.textContent = m.t90.toFixed(2) + ' s';
      if (formulaLineEl) {
        formulaLineEl.textContent =
          't₉₀ = τ · ln(10) = ' + m.tau.toFixed(1) + ' × ' + Math.LN10.toFixed(4) + ' = ' + m.t90.toFixed(2) + ' s';
      }

      if (peakOut) peakOut.textContent = m.peak.toFixed(dec) + ' ' + unit;
      if (targetOut) targetOut.textContent = m.y90.toFixed(dec) + ' ' + unit;
      if (t50Out) t50Out.textContent = m.t50.toFixed(2) + ' s';

      syncRangeTrack(baselineSlider);
      syncRangeTrack(amplitudeSlider);
      syncRangeTrack(tauSlider);
    }

    function chooseTimeStep(tMax) {
      if (tMax <= 30) return 5;
      if (tMax <= 60) return 10;
      return 20;
    }

    function render() {
      const m = getMetrics();
      updateReadouts(m);
      if (!width || !height || width < 10 || height < 10) return;

      const cfg = presets[state.mode];
      const f = getPlotFrame(m);

      ctx.clearRect(0, 0, width, height);

      const xZero = tToX(0, f);
      ctx.fillStyle = 'rgba(102, 132, 156, 0.075)';
      ctx.fillRect(f.left, f.top, xZero - f.left, f.h);

      const yTickCount = 4;
      ctx.font = canvasFont(400, '10px');
      for (let i = 0; i <= yTickCount; i++) {
        const frac = i / yTickCount;
        const yVal = f.yMin + frac * (f.yMax - f.yMin);
        const py = yToPx(yVal, f);

        ctx.strokeStyle = 'rgba(126, 231, 255, 0.09)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(f.left, py);
        ctx.lineTo(f.right, py);
        ctx.stroke();

        ctx.fillStyle = 'rgba(155, 183, 204, 0.72)';
        ctx.textAlign = 'right';
        ctx.fillText(yVal.toFixed(cfg.decimals === 2 ? 1 : 0), f.left - 8, py + 3.5);
      }

      const tStep = chooseTimeStep(f.tMax);
      for (let tv = 0; tv <= f.tMax; tv += tStep) {
        const px = tToX(tv, f);
        ctx.strokeStyle = tv === 0 ? 'rgba(255, 189, 115, 0.45)' : 'rgba(126, 231, 255, 0.09)';
        ctx.lineWidth = tv === 0 ? 1.2 : 1;
        ctx.save();
        if (tv === 0) ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(px, f.top);
        ctx.lineTo(px, f.bottom);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = tv === 0 ? '#FFBD73' : 'rgba(155, 183, 204, 0.72)';
        ctx.textAlign = 'center';
        ctx.fillText(tv + 's', px, f.bottom + 16);
      }

      ctx.strokeStyle = 'rgba(126, 231, 255, 0.2)';
      ctx.lineWidth = 1;
      ctx.strokeRect(f.left, f.top, f.w, f.h);

      ctx.font = canvasFont(500, '10.5px');
      ctx.fillStyle = 'rgba(126, 231, 255, 0.84)';
      ctx.textAlign = 'center';
      ctx.fillText(t('rec_x_axis'), f.left + f.w / 2, f.bottom + 32);

      const fullYAxisLabel = t(cfg.yAxisKey);
      const yAxisLabel = ctx.measureText(fullYAxisLabel).width <= f.h - 8 ? fullYAxisLabel : cfg.yAxisCompact;
      ctx.save();
      ctx.translate(14, f.top + f.h / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillText(yAxisLabel, 0, 0);
      ctx.restore();

      const yBasePx = yToPx(m.B, f);
      ctx.save();
      ctx.strokeStyle = 'rgba(155, 183, 204, 0.48)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(f.left, yBasePx);
      ctx.lineTo(f.right, yBasePx);
      ctx.stroke();
      ctx.restore();

      const y90Px = yToPx(m.y90, f);
      ctx.save();
      ctx.strokeStyle = 'rgba(69, 227, 196, 0.52)';
      ctx.lineWidth = 1.15;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(xZero, y90Px);
      ctx.lineTo(f.right, y90Px);
      ctx.stroke();
      ctx.restore();

      ctx.font = canvasFont(400, '9.5px');
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(69, 227, 196, 0.85)';
      ctx.fillText(t('rec_line_90'), f.right - 6, y90Px - 5);
      ctx.fillStyle = 'rgba(155, 183, 204, 0.72)';
      ctx.fillText(t('rec_line_base'), f.right - 6, Math.min(f.bottom - 5, yBasePx + 12));

      const steps = 140;
      const fillGrad = ctx.createLinearGradient(0, yToPx(m.peak, f), 0, yBasePx);
      fillGrad.addColorStop(0, 'rgba(126, 231, 255, 0.28)');
      fillGrad.addColorStop(0.65, 'rgba(69, 227, 196, 0.08)');
      fillGrad.addColorStop(1, 'rgba(126, 231, 255, 0)');

      ctx.beginPath();
      ctx.moveTo(xZero, yBasePx);
      for (let i = 0; i <= steps; i++) {
        const tv = (i / steps) * f.tMax;
        ctx.lineTo(tToX(tv, f), yToPx(evalCurve(tv, m), f));
      }
      ctx.lineTo(f.right, yBasePx);
      ctx.closePath();
      ctx.fillStyle = fillGrad;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(f.left, yBasePx);
      ctx.lineTo(xZero, yBasePx);
      ctx.lineTo(xZero, yToPx(m.peak, f));
      for (let i = 1; i <= steps; i++) {
        const tv = (i / steps) * f.tMax;
        ctx.lineTo(tToX(tv, f), yToPx(evalCurve(tv, m), f));
      }

      ctx.strokeStyle = 'rgba(126, 231, 255, 0.24)';
      ctx.lineWidth = 6;
      ctx.lineJoin = 'round';
      ctx.stroke();

      ctx.strokeStyle = '#7EE7FF';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      const peakPy = yToPx(m.peak, f);
      ctx.fillStyle = '#FFBD73';
      ctx.beginPath();
      ctx.arc(xZero, peakPy, 4.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = canvasFont(500, '9.5px');
      ctx.textAlign = 'left';
      ctx.fillStyle = '#FFBD73';
      ctx.fillText(t('rec_stim_peak'), xZero + 8, Math.max(f.top + 12, peakPy + 3));

      const x90 = tToX(m.t90, f);
      ctx.save();
      ctx.strokeStyle = 'rgba(69, 227, 196, 0.78)';
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(x90, f.bottom);
      ctx.lineTo(x90, y90Px);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = 'rgba(69, 227, 196, 0.26)';
      ctx.beginPath();
      ctx.arc(x90, y90Px, 11, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#45E3C4';
      ctx.beginPath();
      ctx.arc(x90, y90Px, 4.8, 0, Math.PI * 2);
      ctx.fill();

      const t90Badge = 't₉₀ = ' + m.t90.toFixed(2) + 's';
      ctx.font = canvasFont(600, '10.5px');
      const badgeW = ctx.measureText(t90Badge).width + 14;
      const badgeH = 22;
      const badgeX = clamp(x90 - badgeW / 2, f.left + 4, f.right - badgeW - 4);
      const badgeY = Math.max(f.top + 6, y90Px - 34);

      drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 6);
      ctx.fillStyle = 'rgba(4, 15, 28, 0.92)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(69, 227, 196, 0.65)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#45E3C4';
      ctx.textAlign = 'center';
      ctx.fillText(t90Badge, badgeX + badgeW / 2, badgeY + 14.5);

      if (state.hoverT !== null) {
        const ht = clamp(state.hoverT, f.tMin, f.tMax);
        const hx = tToX(ht, f);
        const hyVal = evalCurve(ht, m);
        const hy = yToPx(hyVal, f);
        const pctRec = ht < 0 ? 0 : (1 - Math.exp(-ht / m.tau)) * 100;

        ctx.strokeStyle = 'rgba(236, 246, 255, 0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx, f.top);
        ctx.lineTo(hx, f.bottom);
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(hx, hy, 4.2, 0, Math.PI * 2);
        ctx.fill();

        const tipLine1 = 't = ' + ht.toFixed(1) + 's · ' + hyVal.toFixed(cfg.decimals) + ' ' + cfg.unit;
        const tipLine2 = ht < 0 ? t('rec_pre_stim') : pctRec.toFixed(1) + t('rec_pct_suffix');
        ctx.font = canvasFont(500, '10px');
        const tipW = Math.max(ctx.measureText(tipLine1).width, ctx.measureText(tipLine2).width) + 16;
        const tipH = 36;
        let tipX = hx + 12;
        if (tipX + tipW > f.right - 4) {
          tipX = hx - tipW - 12;
        }
        tipX = clamp(tipX, f.left + 4, f.right - tipW - 4);
        const tipY = clamp(hy - tipH - 10, f.top + 4, f.bottom - tipH - 4);

        drawRoundedRect(ctx, tipX, tipY, tipW, tipH, 7);
        ctx.fillStyle = 'rgba(4, 13, 25, 0.94)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(126, 231, 255, 0.45)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.fillStyle = '#ECF6FF';
        ctx.fillText(tipLine1, tipX + 8, tipY + 14);
        ctx.fillStyle = '#7EE7FF';
        ctx.fillText(tipLine2, tipX + 8, tipY + 28);
      }
    }

    function onSliderInput() {
      state.baseline = parseFloat(baselineSlider.value);
      state.amplitude = parseFloat(amplitudeSlider.value);
      state.tau = parseFloat(tauSlider.value);
      render();
    }

    baselineSlider.addEventListener('input', onSliderInput);
    amplitudeSlider.addEventListener('input', onSliderInput);
    tauSlider.addEventListener('input', onSliderInput);

    modeButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const nextMode = btn.getAttribute('data-signal');
        if (nextMode && nextMode !== state.mode) {
          applyMode(nextMode);
        }
      });
    });

    canvas.addEventListener('pointermove', function (e) {
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const m = getMetrics();
      const f = getPlotFrame(m);
      if (px >= f.left && px <= f.right && py >= f.top && py <= f.bottom) {
        state.hoverT = f.tMin + ((px - f.left) / f.w) * (f.tMax - f.tMin);
      } else {
        state.hoverT = null;
      }
      render();
    });

    canvas.addEventListener('pointerleave', function () {
      if (state.hoverT !== null) {
        state.hoverT = null;
        render();
      }
    });

    function resize() {
      const dims = setupCanvas(canvas);
      width = dims.width;
      height = dims.height;
      render();
    }

    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(resize).observe(canvas);
    } else {
      window.addEventListener('resize', resize);
    }

    onLangChange(function () {
      render();
    });

    applyMode('hr');
    resize();
    return { resize: resize, render: render };
  }

  /* ========================================================================
     Bootstrap
     ======================================================================== */

  function bootstrap() {
    initLanguageToggle();
    initNavigation();
    initScrollReveal();
    initTypingEffect();
    initCursorGlow();
    initParticleBackground();
    initHeroScope();
    initTiltCards();

    const vadCtrl = initVADExplorer();
    const recCtrl = initRecoveryDemo();

    applyLanguage(getStoredLang(), false);

    if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
      document.fonts.ready.then(function () {
        if (vadCtrl && typeof vadCtrl.render === 'function') vadCtrl.render();
        if (recCtrl && typeof recCtrl.render === 'function') recCtrl.render();
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})();
