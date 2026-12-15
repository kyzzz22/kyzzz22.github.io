(function () {
  'use strict';

  /* ========================================================================
     0. Pure Simulation Engine (Browser + Node testable)
     Simulated clips x subjects dataset where each clip has a stimulus-driven
     physiological pattern and the emotion label has ZERO true effect beyond
     the clip. Trains an honest L2-regularized logistic regression classifier
     and compares random trial splits (leaky) vs whole-clip-held-out splits.
     ======================================================================== */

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

  function randn(rng) {
    let u = 0;
    let v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  }

  function shuffleArray(items, rng) {
    const arr = items.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function fitAndEvalLogistic(trainX, trainY, testX, testY, numFeatures) {
    const nTr = trainX.length;
    const nTe = testX.length;
    if (!nTr || !nTe) {
      return { accuracy: 0.5, predictions: [] };
    }

    // Standardize strictly using training-set statistics (zero preprocessing leakage)
    const mean = new Float64Array(numFeatures);
    const std = new Float64Array(numFeatures);

    for (let i = 0; i < nTr; i++) {
      const x = trainX[i];
      for (let j = 0; j < numFeatures; j++) {
        mean[j] += x[j];
      }
    }
    for (let j = 0; j < numFeatures; j++) {
      mean[j] /= nTr;
    }

    for (let i = 0; i < nTr; i++) {
      const x = trainX[i];
      for (let j = 0; j < numFeatures; j++) {
        const diff = x[j] - mean[j];
        std[j] += diff * diff;
      }
    }
    for (let j = 0; j < numFeatures; j++) {
      const s = Math.sqrt(std[j] / nTr);
      std[j] = s > 1e-6 ? s : 1.0;
    }

    const normTrain = new Array(nTr);
    for (let i = 0; i < nTr; i++) {
      const src = trainX[i];
      const dst = new Float64Array(numFeatures);
      for (let j = 0; j < numFeatures; j++) {
        dst[j] = (src[j] - mean[j]) / std[j];
      }
      normTrain[i] = dst;
    }

    // Batch gradient descent for L2-regularized logistic regression
    const w = new Float64Array(numFeatures);
    const grad = new Float64Array(numFeatures);
    let b = 0;
    const lr = 0.5;
    const lambda = 0.1;
    const steps = 45;

    for (let step = 0; step < steps; step++) {
      grad.fill(0);
      let gb = 0;
      for (let i = 0; i < nTr; i++) {
        const x = normTrain[i];
        let z = b;
        for (let j = 0; j < numFeatures; j++) {
          z += w[j] * x[j];
        }
        const zClamped = z < -30 ? -30 : z > 30 ? 30 : z;
        const p = 1 / (1 + Math.exp(-zClamped));
        const err = p - trainY[i];
        gb += err;
        for (let j = 0; j < numFeatures; j++) {
          grad[j] += err * x[j];
        }
      }
      b -= lr * (gb / nTr);
      for (let j = 0; j < numFeatures; j++) {
        w[j] -= lr * (grad[j] / nTr + lambda * w[j]);
      }
    }

    // Evaluate on test set
    let correct = 0;
    const predictions = new Array(nTe);
    for (let i = 0; i < nTe; i++) {
      const x = testX[i];
      let z = b;
      for (let j = 0; j < numFeatures; j++) {
        z += w[j] * ((x[j] - mean[j]) / std[j]);
      }
      const pred = z >= 0 ? 1 : 0;
      predictions[i] = pred;
      if (pred === testY[i]) correct++;
    }

    return {
      accuracy: correct / nTe,
      predictions: predictions
    };
  }

  function runLeakageSimulation(options) {
    const opts = options || {};
    const rawClips = typeof opts.numClips === 'number' ? Math.round(opts.numClips) : 12;
    const numClips = Math.max(4, rawClips % 2 === 0 ? rawClips : rawClips + 1);
    const numSubjects = typeof opts.numSubjects === 'number' ? Math.max(4, Math.round(opts.numSubjects)) : 10;
    const numFeatures = typeof opts.numFeatures === 'number' ? Math.max(4, Math.round(opts.numFeatures)) : 18;
    const noiseLevel = typeof opts.noiseLevel === 'number' ? Math.max(0.05, opts.noiseLevel) : 0.8;
    const numRuns = typeof opts.numRuns === 'number' ? Math.max(4, Math.round(opts.numRuns)) : 20;
    const seed = typeof opts.seed === 'number' ? opts.seed : 101;

    const rng = mulberry32(seed);
    const halfClips = numClips / 2;
    const nFolds = Math.min(4, halfClips);

    const leakyRuns = new Array(numRuns);
    const heldOutRuns = new Array(numRuns);
    let sampleGrid = null;

    for (let r = 0; r < numRuns; r++) {
      // Each clip gets an independent stimulus-driven physiological pattern.
      // Crucially, the emotion label y_c has ZERO true effect on clipSig[c].
      const clipSig = new Array(numClips);
      for (let c = 0; c < numClips; c++) {
        const vec = new Float64Array(numFeatures);
        for (let j = 0; j < numFeatures; j++) {
          vec[j] = randn(rng);
        }
        clipSig[c] = vec;
      }

      // Small personal resting offset per subject
      const subjBias = new Array(numSubjects);
      for (let u = 0; u < numSubjects; u++) {
        const vec = new Float64Array(numFeatures);
        for (let j = 0; j < numFeatures; j++) {
          vec[j] = randn(rng) * 0.25;
        }
        subjBias[u] = vec;
      }

      const trials = [];
      for (let c = 0; c < numClips; c++) {
        const label = c < halfClips ? 0 : 1;
        for (let u = 0; u < numSubjects; u++) {
          const x = new Float64Array(numFeatures);
          for (let j = 0; j < numFeatures; j++) {
            x[j] = clipSig[c][j] + subjBias[u][j] + randn(rng) * noiseLevel;
          }
          trials.push({
            id: c * numSubjects + u,
            clip: c,
            subject: u,
            label: label,
            x: x
          });
        }
      }

      // --- Split 1: Random trial split (leaky: same clips appear in train & test) ---
      const class0Trials = shuffleArray(
        trials.filter(function (tr) { return tr.label === 0; }),
        rng
      );
      const class1Trials = shuffleArray(
        trials.filter(function (tr) { return tr.label === 1; }),
        rng
      );

      let leakyFoldSum = 0;
      let sampleLeakyMap = null;

      for (let f = 0; f < nFolds; f++) {
        const trainTr = [];
        const testTr = [];
        for (let i = 0; i < class0Trials.length; i++) {
          if (i % nFolds === f) testTr.push(class0Trials[i]);
          else trainTr.push(class0Trials[i]);
        }
        for (let i = 0; i < class1Trials.length; i++) {
          if (i % nFolds === f) testTr.push(class1Trials[i]);
          else trainTr.push(class1Trials[i]);
        }

        const evalRes = fitAndEvalLogistic(
          trainTr.map(function (tr) { return tr.x; }),
          trainTr.map(function (tr) { return tr.label; }),
          testTr.map(function (tr) { return tr.x; }),
          testTr.map(function (tr) { return tr.label; }),
          numFeatures
        );
        leakyFoldSum += evalRes.accuracy;

        if (r === 0 && f === 0) {
          sampleLeakyMap = {};
          for (let k = 0; k < testTr.length; k++) {
            sampleLeakyMap[testTr[k].id] = evalRes.predictions[k] === testTr[k].label;
          }
        }
      }
      leakyRuns[r] = leakyFoldSum / nFolds;

      // --- Split 2: Whole clips held out (clean: zero clip overlap) ---
      const clips0 = [];
      const clips1 = [];
      for (let c = 0; c < halfClips; c++) {
        clips0.push(c);
        clips1.push(c + halfClips);
      }
      const shuf0 = shuffleArray(clips0, rng);
      const shuf1 = shuffleArray(clips1, rng);

      let heldFoldSum = 0;
      let sampleHeldMap = null;
      let sampleHeldClips = null;

      for (let f = 0; f < nFolds; f++) {
        const heldSet = {};
        for (let i = 0; i < shuf0.length; i++) {
          if (i % nFolds === f) heldSet[shuf0[i]] = true;
        }
        for (let i = 0; i < shuf1.length; i++) {
          if (i % nFolds === f) heldSet[shuf1[i]] = true;
        }

        const trainTr = [];
        const testTr = [];
        for (let i = 0; i < trials.length; i++) {
          if (heldSet[trials[i].clip]) testTr.push(trials[i]);
          else trainTr.push(trials[i]);
        }

        const evalRes = fitAndEvalLogistic(
          trainTr.map(function (tr) { return tr.x; }),
          trainTr.map(function (tr) { return tr.label; }),
          testTr.map(function (tr) { return tr.x; }),
          testTr.map(function (tr) { return tr.label; }),
          numFeatures
        );
        heldFoldSum += evalRes.accuracy;

        if (r === 0 && f === 0) {
          sampleHeldMap = {};
          sampleHeldClips = heldSet;
          for (let k = 0; k < testTr.length; k++) {
            sampleHeldMap[testTr[k].id] = evalRes.predictions[k] === testTr[k].label;
          }
        }
      }
      heldOutRuns[r] = heldFoldSum / nFolds;

      if (r === 0) {
        sampleGrid = {
          numClips: numClips,
          numSubjects: numSubjects,
          heldClips: sampleHeldClips,
          cells: trials.map(function (tr) {
            const inLeaky = Object.prototype.hasOwnProperty.call(sampleLeakyMap, tr.id);
            const inHeld = Object.prototype.hasOwnProperty.call(sampleHeldMap, tr.id);
            return {
              clip: tr.clip,
              subject: tr.subject,
              label: tr.label,
              inTestLeaky: inLeaky,
              correctLeaky: inLeaky ? sampleLeakyMap[tr.id] : null,
              inTestHeldOut: inHeld,
              correctHeldOut: inHeld ? sampleHeldMap[tr.id] : null
            };
          })
        };
      }
    }

    let sumL = 0;
    let sumH = 0;
    for (let i = 0; i < numRuns; i++) {
      sumL += leakyRuns[i];
      sumH += heldOutRuns[i];
    }

    return {
      numClips: numClips,
      numSubjects: numSubjects,
      numFeatures: numFeatures,
      noiseLevel: noiseLevel,
      numRuns: numRuns,
      chance: 0.5,
      leakyMean: sumL / numRuns,
      heldOutMean: sumH / numRuns,
      leakyRuns: leakyRuns,
      heldOutRuns: heldOutRuns,
      sampleGrid: sampleGrid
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
      aria_leakage_canvas: 'Simulated clips by subjects train and test split matrix',
      aria_split_mode: 'Train and test split mode',
      aria_toys_tablist: 'Additional interactive toys',
      aria_vad_canvas: 'Interactive 2D Valence by Arousal emotion space. Drag with pointer or use arrow keys to move the point.',
      aria_vad_coords: 'Current VAD coordinates',
      aria_emotion_presets: 'Emotion presets',
      aria_recovery_canvas: 'Simulated physiological exponential recovery curve after a stimulus',
      aria_signal_type: 'Physiological signal type',

      hero_eyebrow: 'Researcher · Emotion & physiology',
      hero_tagline: 'Does the body read emotion — or just the movie?',
      hero_summary:
        'In public emotional-film datasets, a classifier (an algorithm that predicts categories from signals) that seems to read emotion from <strong>heart rate</strong>, <strong>skin conductance</strong>, and <strong>EEG</strong> is often just recognizing which film clip was playing. My research builds a careful procedure to separate stimulus information from emotion information — alongside open-source tools for research data workflows.',
      hero_cta_research: 'Read the Research',
      hero_cta_lab: 'Try the Leakage Demo',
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
      res_jump_demo: 'See why in the live "classifier can fool you" simulation below',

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
      lab_title: 'Interactive Principle Simulations',
      lab_lead:
        'Two browser simulations: first watch a real classifier get fooled by clip leakage, then explore dimensional affect and recovery curves in the sandbox.',
      sim_badge: 'Simulation — illustrative, not study data',

      demoA_kicker: 'DEMO 01 · CORE MECHANISM',
      demoA_title: 'Why a classifier can fool you',
      demoA_subtitle:
        'Simulated <code>clips × subjects</code> trials where each clip has a stimulus-driven signal pattern, while the emotion label has <strong>no true effect</strong> beyond the clip. A real logistic classifier runs live and averages across repeated runs.',
      demoA_bars_title: 'Live Simulated Accuracy vs. Chance Line (50%)',
      demoA_chance_lbl: '50% chance',
      demoA_opt_leaky: 'Random trials (leaky)',
      demoA_opt_heldout: 'Whole clips held out',
      demoA_matrix_hint: 'Each row is a clip, each column is a simulated subject; toggle the split on the right to see where test trials land',
      demoA_split_label: 'Split train/test',
      demoA_btn_leaky: 'Random trials (leaky)',
      demoA_btn_heldout: 'Whole clips held out',
      demoA_clips_lbl: 'Number of clips',
      demoA_clips_min: '6 clips (easier to memorize)',
      demoA_clips_max: '24 clips',
      demoA_noise_lbl: 'Noise level (σ)',
      demoA_noise_min: '0.2 clean signal',
      demoA_noise_max: '2.5 heavy noise',
      demoA_rerun: 'Re-sample & recompute',
      demoA_method_note: 'Computed live: L2-regularized logistic regression · 18 simulated features · 10 subjects per clip · true emotion effect = 0',

      demoA_runs_fmt: 'avg of {n} runs',
      demoA_kicker_leaky: 'ACTIVE VIEW · RANDOM TRIALS (LEAKY)',
      demoA_kicker_heldout: 'ACTIVE VIEW · WHOLE CLIPS HELD OUT',
      demoA_explain_leaky:
        "Train and test share the same clips — so the classifier memorizes each clip's signal fingerprint and scores well above chance without reading emotion at all.",
      demoA_explain_heldout:
        'Test clips are completely unseen during training — the clip-fingerprint shortcut breaks down, and accuracy drops back near chance because the emotion label carries no true signal.',
      demoA_canvas_title_leaky: 'One fold: test trials scattered inside already-seen clip rows (leaky)',
      demoA_canvas_title_heldout: 'One fold: entire clip rows held out for testing (no clip overlap)',
      demoA_matrix_result_leaky:
        'Sample fold text summary ({clips} clips × {subjects} subjects): test trials scattered across all {seen} seen clips — {ok}/{total} correct ({pct}%).',
      demoA_matrix_result_heldout:
        'Sample fold text summary ({clips} clips × {subjects} subjects): {held} unseen clips held out — {ok}/{total} correct ({pct}%).',
      demoA_live_fmt:
        'Simulation updated ({runs}-run average): random trials (leaky) {leaky}%, whole clips held out {heldout}% (50% chance). {explain}',
      demoA_leg_train: 'Train',
      demoA_leg_ok: 'Test: correct',
      demoA_leg_err: 'Test: wrong',
      demoA_axis_clips: 'CLIPS (rows)',
      demoA_axis_subjects: 'SUBJECTS (cols)',

      demoB_kicker: 'DEMO 02 · CONCEPTUAL SANDBOX',
      demoB_title: 'More toys',
      toy_tab_vad: 'Emotion in VAD Space',
      toy_tab_recovery: 'HR / SCL Recovery Curve',

      vad_subtitle:
        'Drag the point across Valence × Arousal, and slide Dominance to adjust point size, brightness, and 3D semantic proximity.',
      vad_approx_note:
        'Note: word coordinates shown here are approximate illustrations for intuition only — see the NRC-VAD lexicon for real human-rated norms.',
      vad_canvas_hint: 'Drag point · Click any word · Arrow keys supported',
      vad_nearest_kicker: 'NEAREST EMOTION',
      vad_dom_label: 'Dominance (D)',
      vad_dom_min: '-1.0 Submissive (small, dim)',
      vad_dom_max: '+1.0 Dominant (large, bright)',
      vad_neighbors_title: 'Closest Semantic Anchors (3D Euclidean)',
      vad_axis_v: 'VALENCE (V)',
      vad_axis_a: 'AROUSAL (A)',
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
      aria_leakage_canvas: '模擬映像と被験者の訓練・テスト分割マトリクス図',
      aria_split_mode: '訓練・テストデータの分割方法',
      aria_toys_tablist: 'その他の体験デモのタブ',
      aria_vad_canvas: '操作可能な2次元の感情価・覚醒度空間。点をドラッグするか矢印キーで移動できます',
      aria_vad_coords: '現在の VAD 座標',
      aria_emotion_presets: '感情語のプリセット',
      aria_recovery_canvas: '刺激後の生理信号の指数回復シミュレーション曲線',
      aria_signal_type: '生理信号の種類',

      hero_eyebrow: '研究者 · 感情と生理信号',
      hero_tagline: '体の信号が読んでいるのは感情か、それとも見ている映像か？',
      hero_summary:
        '公開されている感情映像データセットでは、<strong>心拍(HR)</strong>・<strong>皮膚コンダクタンス(SCL)</strong>・<strong>脳波(EEG)</strong>から「感情を読み取れている」ように見える分類器（信号から自動でラベルを予測するアルゴリズム）の多くが、実際には再生中の映像そのものを識別しているだけなのです。私の研究では、「刺激の情報」と「感情の情報」を切り分けて確かめる検証手順を整えるとともに、実験全体を支えるオープンソースの研究データツールを開発しています。',
      hero_cta_research: '研究内容を見る',
      hero_cta_lab: 'リークの模擬実験を試す',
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
      res_jump_demo: '下の体験デモで「なぜ分類器にだまされるのか」を実際に確認する',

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
      lab_title: '原理を確かめるインタラクティブ模擬実験',
      lab_lead:
        'ブラウザ上でリアルタイムに動く2つの模擬デモです。まず実際の分類器を使って「刺激のリーク(leakage)」が評価をどう歪めるかを確かめ、次に感情空間と生理回復の概念サンドボックスを試せます。',
      sim_badge: 'シミュレーション — 原理説明用であり、実研究データではありません',

      demoA_kicker: 'デモ 01 · 中心メカニズム',
      demoA_title: 'なぜ分類器にだまされるのか',
      demoA_subtitle:
        '<code>映像 × 被験者</code> の模擬試行を生成します。各映像には固有の刺激由来パターンがありますが、感情ラベル自体には<strong>真の効果が一切ありません</strong>。ブラウザ内で実際のロジスティック回帰分類器を学習し、複数回平均の正答率を表示します。',
      demoA_bars_title: 'リアルタイム模擬正答率 vs. 偶然水準(chance level) 50%',
      demoA_chance_lbl: '50% 偶然水準',
      demoA_opt_leaky: '試行をランダム分割（リークあり）',
      demoA_opt_heldout: '映像ごと除外（リークなし）',
      demoA_matrix_hint: '各行が1本の映像、各列が模擬被験者です。右側の分割方法を切り替えて、テスト試行の配置を見比べてみてください',
      demoA_split_label: '訓練 / テストの分割方法',
      demoA_btn_leaky: '試行をランダム分割（リーク）',
      demoA_btn_heldout: '映像ごと除外',
      demoA_clips_lbl: '模擬映像の本数',
      demoA_clips_min: '6本（丸暗記しやすい）',
      demoA_clips_max: '24本',
      demoA_noise_lbl: '信号ノイズの強さ (σ)',
      demoA_noise_min: '0.2 低ノイズ',
      demoA_noise_max: '2.5 高ノイズ',
      demoA_rerun: '再サンプリングして再計算',
      demoA_method_note: 'リアルタイム計算：L2 正則化ロジスティック回帰 · 模擬生理特徴量 18 次元 · 映像あたり模擬被験者 10 名 · 真の感情効果 = 0',

      demoA_runs_fmt: '{n} 回実行の平均',
      demoA_kicker_leaky: '表示中 · ランダム分割（リークあり）',
      demoA_kicker_heldout: '表示中 · 映像ごと除外（リークなし）',
      demoA_explain_leaky:
        '訓練データとテストデータに同じ映像が混ざっています（リーク）。分類器は感情を理解していなくても、各映像に固有の生理パターンを丸暗記するだけで偶然水準を大きく上回る正答率を出せてしまいます。',
      demoA_explain_heldout:
        'テストに使う映像は学習時に一度も登場しません。映像ごとの「指紋」を覚える近道が使えなくなり、感情ラベルに真の信号がないため、正答率はすぐに偶然水準(50%)付近へ戻ります。',
      demoA_canvas_title_leaky: '1フォールドの例：テスト試行が学習済みの映像行に散らばる（リークあり）',
      demoA_canvas_title_heldout: '1フォールドの例：映像の行ごとテストに除外（重複なし）',
      demoA_matrix_result_leaky:
        '1フォールドの要約（映像 {clips} 本 × 被験者 {subjects} 名）：学習済みの全 {seen} 本の映像にテスト試行が分散し、{ok}/{total} 正解（{pct}%）でした。',
      demoA_matrix_result_heldout:
        '1フォールドの要約（映像 {clips} 本 × 被験者 {subjects} 名）：未学習の映像 {held} 本を行ごと除外してテストし、{ok}/{total} 正解（{pct}%）でした。',
      demoA_live_fmt:
        'シミュレーションを更新しました（{runs} 回平均）：ランダム分割（リークあり）{leaky}%、映像ごと除外（リークなし）{heldout}%（偶然水準 50%）。{explain}',
      demoA_leg_train: '訓練試行',
      demoA_leg_ok: 'テスト：正解',
      demoA_leg_err: 'テスト：不正解',
      demoA_axis_clips: '映像 (行)',
      demoA_axis_subjects: '模擬被験者 (列)',

      demoB_kicker: 'デモ 02 · 概念サンドボックス',
      demoB_title: 'その他の体験デモ',
      toy_tab_vad: 'VAD 感情空間',
      toy_tab_recovery: '心拍 / 皮膚コンダクタンス回復曲線',

      vad_subtitle:
        '感情価(Valence) × 覚醒度(Arousal) の平面上で点をドラッグし、スライダーで支配性(Dominance)を動かすと、点の大きさ・明るさと3次元空間で近い感情語がリアルタイムに変化します。',
      vad_approx_note:
        '注記：ここに表示される感情語の座標は直感的な理解のための近似イメージです。実際の人手評定値については NRC-VAD 辞書をご参照ください。',
      vad_canvas_hint: '点をドラッグ · 感情語をクリック · 矢印キーでも微調整できます',
      vad_nearest_kicker: '最も近い感情語',
      vad_dom_label: '支配性 Dominance (D)',
      vad_dom_min: '-1.0 受動的・従属（小さく暗く）',
      vad_dom_max: '+1.0 主導的・支配（大きく明るく）',
      vad_neighbors_title: '近い意味アンカー（3次元ユークリッド距離）',
      vad_axis_v: '感情価 (V)',
      vad_axis_a: '覚醒度 (A)',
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
      aria_leakage_canvas: '模拟影片与被试的训练集及测试集划分矩阵图',
      aria_split_mode: '训练集与测试集划分方式',
      aria_toys_tablist: '更多互动小实验标签页',
      aria_vad_canvas: '可交互二维愉悦度与唤醒度情绪空间：可拖动光点或使用方向键移动',
      aria_vad_coords: '当前 VAD 坐标',
      aria_emotion_presets: '预设情绪词',
      aria_recovery_canvas: '刺激后生理信号指数恢复模拟曲线图',
      aria_signal_type: '生理信号类型',

      hero_eyebrow: '研究者 · 情绪与生理信号',
      hero_tagline: '身体信号读到的是情绪，还是正在看的电影？',
      hero_summary:
        '在公开的情绪影片数据集里，看似能从<strong>心率</strong>、<strong>皮肤电导</strong>和<strong>脑电</strong>“读出情绪”的分类器（根据信号自动分类的算法），往往只是认出了正在播放的是哪段影片。我的研究聚焦于建立把“刺激信息”与“情绪信息”拆分开的检验流程，并开发支撑实验全流程的开源数据工具。',
      hero_cta_research: '了解这项研究',
      hero_cta_lab: '试玩泄漏模拟',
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
      res_jump_demo: '去下方互动实验亲眼看“分类器为什么会骗过你”',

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
      lab_title: '互动原理模拟',
      lab_lead: '两个浏览器实时模拟演示：先用真实分类器看清“刺激泄漏”如何骗过评估，再在辅助沙盒中体验情绪维度与生理恢复曲线。',
      sim_badge: '模拟演示 — 仅供原理说明，非研究数据',

      demoA_kicker: '演示 01 · 核心机制',
      demoA_title: '为什么分类器会骗过你',
      demoA_subtitle:
        '模拟 <code>影片 × 被试</code> 试次：每段影片有独特的刺激信号模式，但情绪标签本身<strong>没有任何额外真实效应</strong>。浏览器实时训练逻辑回归分类器并经多轮平均。',
      demoA_bars_title: '实时模拟准确率 vs. 随机猜测线（50%）',
      demoA_chance_lbl: '50% 随机猜测',
      demoA_opt_leaky: '随机拆分试次（存在泄漏）',
      demoA_opt_heldout: '整段影片留出（无泄漏）',
      demoA_matrix_hint: '每一行是一段影片，每一列是一名模拟被试；切换右侧划分方式，观察测试集落在哪里',
      demoA_split_label: '训练 / 测试集划分方式',
      demoA_btn_leaky: '随机拆分试次（泄漏）',
      demoA_btn_heldout: '整段影片留出',
      demoA_clips_lbl: '模拟影片数量',
      demoA_clips_min: '6 段（更容易死记）',
      demoA_clips_max: '24 段',
      demoA_noise_lbl: '信号噪声强度 (σ)',
      demoA_noise_min: '0.2 干净信号',
      demoA_noise_max: '2.5 强噪声',
      demoA_rerun: '重新随机抽样并计算',
      demoA_method_note: '真实计算：L2 正则逻辑回归 · 18 维模拟生理特征 · 每段影片 10 名模拟被试 · 真实情绪效应 = 0',

      demoA_runs_fmt: '{n} 轮重复平均',
      demoA_kicker_leaky: '当前视图 · 随机拆分（存在泄漏）',
      demoA_kicker_heldout: '当前视图 · 整段影片留出（无泄漏）',
      demoA_explain_leaky:
        '训练集和测试集共享了同一批影片——分类器只需记住每段影片的生理“指纹”，根本不用读懂情绪，就能考出远高于随机猜测的分数。',
      demoA_explain_heldout:
        '测试影片在训练阶段从未出现过——记住影片“指纹”的捷径失效了；因为情绪标签本身没有真实信号，准确率立刻跌回随机猜测水平附近。',
      demoA_canvas_title_leaky: '单折划分示意：测试试次散布在每一段已见影片中（泄漏）',
      demoA_canvas_title_heldout: '单折划分示意：整行影片完全留出作测试（无泄漏）',
      demoA_matrix_result_leaky:
        '单折文本结果（{clips} 段影片 × {subjects} 名被试）：测试试次散布在全部 {seen} 段已见影片中，猜对 {ok}/{total}（{pct}%）。',
      demoA_matrix_result_heldout:
        '单折文本结果（{clips} 段影片 × {subjects} 名被试）：整段留出 {held} 段未见影片作测试，猜对 {ok}/{total}（{pct}%）。',
      demoA_live_fmt:
        '模拟已更新：{runs} 轮平均准确率——随机拆分（泄漏）{leaky}%，整段影片留出（无泄漏）{heldout}%（随机猜测 50%）。{explain}',
      demoA_leg_train: '训练试次',
      demoA_leg_ok: '测试：猜对',
      demoA_leg_err: '测试：猜错',
      demoA_axis_clips: '影片 (行)',
      demoA_axis_subjects: '模拟被试 (列)',

      demoB_kicker: '演示 02 · 概念沙盒',
      demoB_title: '更多互动小实验',
      toy_tab_vad: 'VAD 情绪空间',
      toy_tab_recovery: '心率 / 皮肤电导恢复曲线',

      vad_subtitle:
        '在愉悦度（Valence）× 唤醒度（Arousal）平面拖动光点，并通过滑块调节支配度（Dominance），观察光点大小、亮度与三维语义近邻的变化。',
      vad_approx_note: '说明：此处情绪词坐标仅为便于直觉理解的近似示意，真实人工评分常模请查阅 NRC-VAD 词典。',
      vad_canvas_hint: '拖动光点 · 点击任意情绪词 · 支持方向键微调',
      vad_nearest_kicker: '最近的情绪词',
      vad_dom_label: '支配度 Dominance (D)',
      vad_dom_min: '-1.0 受控 / 无力（小而暗）',
      vad_dom_max: '+1.0 掌控 / 主导（大而亮）',
      vad_neighbors_title: '最近语义锚点（三维欧氏距离）',
      vad_axis_v: '愉悦度 (V)',
      vad_axis_a: '唤醒度 (A)',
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

  // Export pure simulation functions & i18n dictionaries for Node self-testing
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      runLeakageSimulation: runLeakageSimulation,
      fitAndEvalLogistic: fitAndEvalLogistic,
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
    if (Object.prototype.hasOwnProperty.call(dict, 'page_title')) {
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

  function wrapCanvasText(ctx, text, maxWidth) {
    if (!text) return [''];
    if (ctx.measureText(text).width <= maxWidth) return [text];

    const tokens =
      text.match(/[^\s\u3000-\u9fff\uff00-\uffef]+|[（【「『]?[\u3000-\u9fff\uff00-\uffef][ー・：，。、）】」』！？]*|\s+/g) || [text];
    const lines = [];
    let current = '';

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (!current && /^\s+$/.test(tok)) continue;

      const candidate = current + tok;
      if (ctx.measureText(candidate.trimEnd()).width <= maxWidth) {
        current = candidate;
      } else if (!current) {
        let chunk = '';
        for (let c = 0; c < tok.length; c++) {
          if (chunk && ctx.measureText(chunk + tok[c]).width > maxWidth) {
            lines.push(chunk);
            chunk = tok[c];
          } else {
            chunk += tok[c];
          }
        }
        current = chunk;
      } else {
        lines.push(current.trimEnd());
        current = /^\s+$/.test(tok) ? '' : tok;
      }
    }

    if (current.trimEnd()) {
      lines.push(current.trimEnd());
    }
    return lines.length ? lines : [text];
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

    // Smooth scrolling for same-page anchor links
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

      // Channel 3: EEG ribbon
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

      // Channel 2: SCL envelope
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

      // Channel 1: HR / ECG trace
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
     9. Interactive Demo A: "Why a classifier can fool you"
     ======================================================================== */

  function initLeakageDemo() {
    const canvas = document.getElementById('leakage-canvas');
    const clipsSlider = document.getElementById('leak-clips');
    const noiseSlider = document.getElementById('leak-noise');
    const clipsOut = document.getElementById('leak-clips-out');
    const noiseOut = document.getElementById('leak-noise-out');
    const rerunBtn = document.getElementById('leak-rerun-btn');
    const splitBtns = Array.from(document.querySelectorAll('.split-switch .mode-btn[data-split]'));

    const accLeakyEl = document.getElementById('leak-acc-leaky');
    const accHeldEl = document.getElementById('leak-acc-heldout');
    const barLeakyEl = document.getElementById('leak-bar-leaky');
    const barHeldEl = document.getElementById('leak-bar-heldout');
    const dotsLeakyEl = document.getElementById('leak-dots-leaky');
    const dotsHeldEl = document.getElementById('leak-dots-heldout');
    const rowLeakyEl = document.getElementById('leak-row-leaky');
    const rowHeldEl = document.getElementById('leak-row-heldout');
    const runsMetaEl = document.getElementById('leak-runs-meta');

    const explainCard = document.getElementById('leak-explain-card');
    const activeKickerEl = document.getElementById('leak-active-kicker');
    const activeDeltaEl = document.getElementById('leak-active-delta');
    const explainTextEl = document.getElementById('leak-explain-text');
    const matrixResultEl = document.getElementById('leak-matrix-result');
    const liveStatusEl = document.getElementById('leak-live-status');

    if (!canvas || !clipsSlider || !noiseSlider) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const state = {
      numClips: parseInt(clipsSlider.value, 10) || 12,
      noiseLevel: parseFloat(noiseSlider.value) || 0.8,
      splitMode: 'leaky', // 'leaky' | 'heldout'
      seed: 101,
      result: null
    };

    let width = 0;
    let height = 0;
    let computeRaf = 0;
    let announceTimer = 0;

    function randomSeed() {
      if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
        const buf = new Uint32Array(1);
        window.crypto.getRandomValues(buf);
        return buf[0] || 1;
      }
      return (((Math.random() * 0xffffffff) >>> 0) ^ (Date.now() >>> 0)) || 1;
    }

    function announceStatus(immediate) {
      if (!liveStatusEl || !state.result) return;
      if (announceTimer) {
        window.clearTimeout(announceTimer);
        announceTimer = 0;
      }

      const emit = function () {
        announceTimer = 0;
        const res = state.result;
        if (!res) return;
        const isLeaky = state.splitMode === 'leaky';
        const explain = isLeaky ? t('demoA_explain_leaky') : t('demoA_explain_heldout');
        liveStatusEl.textContent = t('demoA_live_fmt')
          .replace('{runs}', String(res.numRuns))
          .replace('{leaky}', (res.leakyMean * 100).toFixed(1))
          .replace('{heldout}', (res.heldOutMean * 100).toFixed(1))
          .replace('{explain}', explain);
      };

      if (immediate) {
        emit();
      } else {
        announceTimer = window.setTimeout(emit, 320);
      }
    }

    function updateMatrixTextResult() {
      if (!matrixResultEl || !state.result || !state.result.sampleGrid) return;
      const grid = state.result.sampleGrid;
      const isLeaky = state.splitMode === 'leaky';
      let total = 0;
      let ok = 0;
      const seenClips = {};

      for (let i = 0; i < grid.cells.length; i++) {
        const cell = grid.cells[i];
        const inTest = isLeaky ? cell.inTestLeaky : cell.inTestHeldOut;
        if (inTest) {
          total += 1;
          if (isLeaky ? cell.correctLeaky : cell.correctHeldOut) ok += 1;
          seenClips[cell.clip] = true;
        }
      }

      const pct = total > 0 ? ((ok / total) * 100).toFixed(1) : '0.0';
      const heldCount = grid.heldClips ? Object.keys(grid.heldClips).length : 0;
      const seenCount = Object.keys(seenClips).length;
      const tpl = isLeaky ? t('demoA_matrix_result_leaky') : t('demoA_matrix_result_heldout');

      matrixResultEl.textContent = tpl
        .replace('{clips}', String(grid.numClips))
        .replace('{subjects}', String(grid.numSubjects))
        .replace('{seen}', String(seenCount))
        .replace('{held}', String(heldCount))
        .replace('{ok}', String(ok))
        .replace('{total}', String(total))
        .replace('{pct}', pct);
    }

    function renderRunDots(container, runs) {
      if (!container || !runs) return;
      const html = runs
        .map(function (acc) {
          const pct = clamp(acc * 100, 1.5, 98.5).toFixed(1);
          return '<span class="acc-dot" style="left:' + pct + '%"></span>';
        })
        .join('');
      container.innerHTML = html;
    }

    function updateUI() {
      const res = state.result;
      if (!res) return;

      if (clipsOut) clipsOut.textContent = String(state.numClips);
      if (noiseOut) noiseOut.textContent = state.noiseLevel.toFixed(2);
      syncRangeTrack(clipsSlider);
      syncRangeTrack(noiseSlider);

      const leakyPct = res.leakyMean * 100;
      const heldPct = res.heldOutMean * 100;

      if (accLeakyEl) accLeakyEl.textContent = leakyPct.toFixed(1) + '%';
      if (accHeldEl) accHeldEl.textContent = heldPct.toFixed(1) + '%';
      if (barLeakyEl) barLeakyEl.style.width = clamp(leakyPct, 2, 100).toFixed(1) + '%';
      if (barHeldEl) barHeldEl.style.width = clamp(heldPct, 2, 100).toFixed(1) + '%';

      renderRunDots(dotsLeakyEl, res.leakyRuns);
      renderRunDots(dotsHeldEl, res.heldOutRuns);

      if (runsMetaEl) {
        runsMetaEl.textContent = t('demoA_runs_fmt').replace('{n}', String(res.numRuns));
      }

      const isLeaky = state.splitMode === 'leaky';
      if (rowLeakyEl) rowLeakyEl.classList.toggle('is-highlighted', isLeaky);
      if (rowHeldEl) rowHeldEl.classList.toggle('is-highlighted', !isLeaky);

      if (explainCard) {
        explainCard.classList.toggle('is-leaky', isLeaky);
        explainCard.classList.toggle('is-heldout', !isLeaky);
      }
      if (activeKickerEl) {
        activeKickerEl.textContent = isLeaky ? t('demoA_kicker_leaky') : t('demoA_kicker_heldout');
      }
      if (activeDeltaEl) {
        const activePct = isLeaky ? leakyPct : heldPct;
        const delta = activePct - 50;
        activeDeltaEl.textContent = formatSigned(delta, 1) + '% vs 50%';
      }
      if (explainTextEl) {
        explainTextEl.textContent = isLeaky ? t('demoA_explain_leaky') : t('demoA_explain_heldout');
      }

      splitBtns.forEach(function (btn) {
        const active = btn.getAttribute('data-split') === state.splitMode;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });

      updateMatrixTextResult();
      drawMatrix();
    }

    function drawMatrix() {
      if (!width || !height || !state.result || !state.result.sampleGrid) return;

      const grid = state.result.sampleGrid;
      const isLeaky = state.splitMode === 'leaky';
      const numClips = grid.numClips;
      const numSubjects = grid.numSubjects;

      ctx.clearRect(0, 0, width, height);

      const compact = width < 430;
      const padLeft = compact ? 34 : 54;
      const padRight = 14;
      const headerX = compact ? 14 : padLeft;
      const maxHeaderW = Math.max(80, width - headerX - padRight);

      // Top title inside canvas (wrapped cleanly for narrow viewports)
      ctx.font = canvasFont(600, compact ? '10px' : '11px');
      ctx.fillStyle = isLeaky ? '#FF7B93' : '#45E3C4';
      ctx.textAlign = 'left';
      const titleText = isLeaky ? t('demoA_canvas_title_leaky') : t('demoA_canvas_title_heldout');
      const titleLines = wrapCanvasText(ctx, titleText, maxHeaderW);
      const titleLineH = compact ? 13 : 14;
      const titleStartY = 16;
      for (let i = 0; i < titleLines.length; i++) {
        ctx.fillText(titleLines[i], headerX, titleStartY + i * titleLineH);
      }

      // Compact legend row (wraps cleanly if narrow)
      let legY = titleStartY + (titleLines.length - 1) * titleLineH + 15;
      const legItems = [
        { color: 'rgba(126, 231, 255, 0.16)', stroke: 'rgba(126, 231, 255, 0.32)', label: t('demoA_leg_train') },
        { color: 'rgba(69, 227, 196, 0.88)', stroke: '#45E3C4', label: t('demoA_leg_ok') },
        { color: 'rgba(255, 123, 147, 0.85)', stroke: '#FF7B93', label: t('demoA_leg_err') }
      ];
      ctx.font = canvasFont(400, '10px');
      let lx = headerX;
      for (let i = 0; i < legItems.length; i++) {
        const item = legItems[i];
        const itemW = ctx.measureText(item.label).width + 24;
        if (i > 0 && lx + itemW > width - padRight) {
          lx = headerX;
          legY += 14;
        }
        ctx.fillStyle = item.color;
        ctx.fillRect(lx, legY - 7, 9, 9);
        ctx.strokeStyle = item.stroke;
        ctx.lineWidth = 1;
        ctx.strokeRect(lx, legY - 7, 9, 9);
        ctx.fillStyle = 'rgba(186, 214, 232, 0.86)';
        ctx.fillText(item.label, lx + 13, legY + 1);
        lx += itemW + 2;
      }

      const padTop = Math.max(44, legY + 12);
      const padBottom = 26;
      const plotW = Math.max(20, width - padLeft - padRight);
      const plotH = Math.max(20, height - padTop - padBottom);

      // Compute grid cell geometry
      const gapX = numSubjects > 10 ? 3 : 4;
      const gapY = numClips >= 20 ? 2 : 3;
      const cellW = (plotW - gapX * (numSubjects - 1)) / numSubjects;
      const cellH = (plotH - gapY * (numClips - 1)) / numClips;

      // Left class-label bar indicator (half clips Label A, half Label B)
      const halfClips = numClips / 2;
      const midRowY = padTop + halfClips * (cellH + gapY) - gapY / 2;

      ctx.strokeStyle = 'rgba(126, 231, 255, 0.22)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(padLeft - 8, midRowY);
      ctx.lineTo(padLeft + plotW, midRowY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw clip rows & trial cells
      for (let c = 0; c < numClips; c++) {
        const ry = padTop + c * (cellH + gapY);

        // Clip class tag dot on left margin
        ctx.fillStyle = c < halfClips ? 'rgba(126, 231, 255, 0.72)' : 'rgba(255, 189, 115, 0.78)';
        ctx.fillRect(padLeft - 9, ry + 1, 4, Math.max(2, cellH - 2));

        // Subtle row label (sparse if many clips)
        if (!compact && (numClips <= 14 || c % 2 === 0)) {
          ctx.font = canvasFont(400, '9px');
          ctx.fillStyle = 'rgba(155, 183, 204, 0.65)';
          ctx.textAlign = 'right';
          ctx.fillText('C' + (c + 1), padLeft - 14, ry + cellH * 0.72);
        }

        // Highlight entire held-out clip rows when in held-out mode
        if (!isLeaky && grid.heldClips && grid.heldClips[c]) {
          drawRoundedRect(ctx, padLeft - 3, ry - 1.5, plotW + 6, cellH + 3, 4);
          ctx.strokeStyle = 'rgba(69, 227, 196, 0.55)';
          ctx.lineWidth = 1.1;
          ctx.stroke();
        }
      }

      for (let i = 0; i < grid.cells.length; i++) {
        const cell = grid.cells[i];
        const x = padLeft + cell.subject * (cellW + gapX);
        const y = padTop + cell.clip * (cellH + gapY);
        const isTest = isLeaky ? cell.inTestLeaky : cell.inTestHeldOut;
        const isCorrect = isLeaky ? cell.correctLeaky : cell.correctHeldOut;

        const r = Math.min(3.5, cellH * 0.25);
        drawRoundedRect(ctx, x, y, cellW, cellH, r);

        if (!isTest) {
          ctx.fillStyle = 'rgba(126, 231, 255, 0.13)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(126, 231, 255, 0.2)';
          ctx.lineWidth = 0.8;
          ctx.stroke();
        } else if (isCorrect) {
          ctx.fillStyle = 'rgba(69, 227, 196, 0.84)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(236, 246, 255, 0.65)';
          ctx.lineWidth = 0.9;
          ctx.stroke();
        } else {
          ctx.fillStyle = 'rgba(255, 123, 147, 0.84)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(255, 220, 228, 0.65)';
          ctx.lineWidth = 0.9;
          ctx.stroke();
        }
      }

      // Axis labels
      ctx.font = canvasFont(500, '9.5px');
      ctx.fillStyle = 'rgba(155, 183, 204, 0.78)';
      ctx.textAlign = 'center';
      ctx.fillText(t('demoA_axis_subjects'), padLeft + plotW / 2, height - 8);

      ctx.save();
      ctx.translate(12, padTop + plotH / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(t('demoA_axis_clips'), 0, 0);
      ctx.restore();
    }

    function recompute() {
      if (computeRaf) {
        window.cancelAnimationFrame(computeRaf);
        computeRaf = 0;
      }
      state.result = runLeakageSimulation({
        numClips: state.numClips,
        noiseLevel: state.noiseLevel,
        numSubjects: 10,
        numFeatures: 18,
        numRuns: 20,
        seed: state.seed
      });
      updateUI();
    }

    function scheduleRecompute() {
      if (!computeRaf) {
        computeRaf = window.requestAnimationFrame(recompute);
      }
    }

    clipsSlider.addEventListener('input', function () {
      state.numClips = parseInt(clipsSlider.value, 10) || 12;
      if (clipsOut) clipsOut.textContent = String(state.numClips);
      syncRangeTrack(clipsSlider);
      scheduleRecompute();
    });

    clipsSlider.addEventListener('change', function () {
      state.numClips = parseInt(clipsSlider.value, 10) || 12;
      recompute();
      announceStatus(false);
    });

    noiseSlider.addEventListener('input', function () {
      state.noiseLevel = parseFloat(noiseSlider.value) || 0.8;
      if (noiseOut) noiseOut.textContent = state.noiseLevel.toFixed(2);
      syncRangeTrack(noiseSlider);
      scheduleRecompute();
    });

    noiseSlider.addEventListener('change', function () {
      state.noiseLevel = parseFloat(noiseSlider.value) || 0.8;
      recompute();
      announceStatus(false);
    });

    splitBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const mode = btn.getAttribute('data-split');
        if (mode && mode !== state.splitMode) {
          state.splitMode = mode;
          updateUI();
          announceStatus(true);
        }
      });
    });

    if (rerunBtn) {
      rerunBtn.addEventListener('click', function () {
        let nextSeed = randomSeed();
        if (nextSeed === state.seed) {
          nextSeed = (nextSeed + 1) >>> 0;
        }
        state.seed = nextSeed;
        recompute();
        announceStatus(true);
      });
    }

    function resize() {
      const dims = setupCanvas(canvas);
      width = dims.width;
      height = dims.height;
      drawMatrix();
    }

    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(resize).observe(canvas);
    } else {
      window.addEventListener('resize', resize);
    }

    onLangChange(function () {
      updateUI();
      if (liveStatusEl && liveStatusEl.textContent) {
        announceStatus(true);
      }
    });

    recompute();
    resize();
    return { resize: resize, render: drawMatrix };
  }

  /* ========================================================================
     10. Interactive Demo B — Tab 1: Emotion in VAD Space (illustrative)
     ======================================================================== */

  function initVADDemo() {
    const canvas = document.getElementById('vad-canvas');
    const domSlider = document.getElementById('vad-dominance');
    const domOutput = document.getElementById('vad-dom-output');
    const nearestWordEl = document.getElementById('vad-nearest-word');
    const nearestDistEl = document.getElementById('vad-nearest-dist');
    const valVEl = document.getElementById('vad-val-v');
    const valAEl = document.getElementById('vad-val-a');
    const valDEl = document.getElementById('vad-val-d');
    const neighborsListEl = document.getElementById('vad-neighbors-list');
    const presetButtons = Array.from(document.querySelectorAll('.preset-btn[data-emotion]'));

    if (!canvas || !domSlider) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Approximate illustrative V, A, D coordinates in [-1, 1] (see NRC-VAD lexicon for real norms)
    const emotions = [
      { id: 'joy',         v:  0.84, a:  0.52, d:  0.58, ox:  0, oy: -14, align: 'center' },
      { id: 'excitement',  v:  0.74, a:  0.86, d:  0.52, ox: -8, oy: -12, align: 'right'  },
      { id: 'awe',         v:  0.46, a:  0.64, d: -0.34, ox:  0, oy: -14, align: 'center' },
      { id: 'pride',       v:  0.66, a:  0.20, d:  0.82, ox: 10, oy:   4, align: 'left'   },
      { id: 'relief',      v:  0.56, a: -0.28, d:  0.32, ox: -8, oy: -11, align: 'right'  },
      { id: 'contentment', v:  0.76, a: -0.48, d:  0.46, ox:  0, oy:  17, align: 'center' },
      { id: 'calm',        v:  0.42, a: -0.76, d:  0.30, ox:  0, oy:  17, align: 'center' },
      { id: 'boredom',     v: -0.44, a: -0.76, d: -0.24, ox:  0, oy:  17, align: 'center' },
      { id: 'sadness',     v: -0.78, a: -0.46, d: -0.60, ox:  0, oy:  17, align: 'center' },
      { id: 'anxiety',     v: -0.54, a:  0.52, d: -0.54, ox: 10, oy:  13, align: 'left'   },
      { id: 'fear',        v: -0.84, a:  0.72, d: -0.74, ox:  0, oy:  18, align: 'center' },
      { id: 'anger',       v: -0.72, a:  0.84, d:  0.52, ox: 10, oy: -10, align: 'left'   }
    ];

    function emotionLabel(em) {
      return t('vad_em_' + em.id);
    }

    const state = {
      v: 0.65,
      a: 0.45,
      d: 0.50,
      dragging: false,
      pointerId: null
    };

    let width = 0;
    let height = 0;
    let animTarget = null;
    let animRaf = 0;

    function getPlotBounds() {
      const padLeft = width < 400 ? 34 : 44;
      const padRight = width < 400 ? 22 : 30;
      const padTop = 30;
      const padBottom = 38;
      return {
        left: padLeft,
        right: width - padRight,
        top: padTop,
        bottom: height - padBottom,
        w: Math.max(10, width - padLeft - padRight),
        h: Math.max(10, height - padTop - padBottom)
      };
    }

    function vaToCanvas(v, a, bounds) {
      const x = bounds.left + ((v + 1) / 2) * bounds.w;
      const y = bounds.top + ((1 - a) / 2) * bounds.h;
      return { x: x, y: y };
    }

    function canvasToVA(cx, cy, bounds) {
      const v = clamp(((cx - bounds.left) / bounds.w) * 2 - 1, -1, 1);
      const a = clamp(1 - ((cy - bounds.top) / bounds.h) * 2, -1, 1);
      return { v: v, a: a };
    }

    function computeRankedEmotions() {
      return emotions
        .map(function (em) {
          const dist = Math.hypot(state.v - em.v, state.a - em.a, state.d - em.d);
          return { emotion: em, dist: dist };
        })
        .sort(function (a, b) {
          return a.dist - b.dist;
        });
    }

    function updateReadouts(ranked) {
      const top = ranked[0];
      if (nearestWordEl) nearestWordEl.textContent = emotionLabel(top.emotion);
      if (nearestDistEl) nearestDistEl.textContent = 'd = ' + top.dist.toFixed(2);
      if (valVEl) valVEl.textContent = formatSigned(state.v, 2);
      if (valAEl) valAEl.textContent = formatSigned(state.a, 2);
      if (valDEl) valDEl.textContent = formatSigned(state.d, 2);
      if (domOutput) domOutput.textContent = formatSigned(state.d, 2);

      domSlider.value = state.d.toFixed(2);
      syncRangeTrack(domSlider);

      presetButtons.forEach(function (btn) {
        btn.classList.toggle('is-active', btn.getAttribute('data-emotion') === top.emotion.id);
      });

      if (neighborsListEl) {
        const html = ranked
          .slice(0, 4)
          .map(function (item) {
            const sim = clamp((1 - item.dist / 2.2) * 100, 4, 100);
            return (
              '<li class="neighbor-item">' +
              '<span class="neighbor-name">' + emotionLabel(item.emotion) + '</span>' +
              '<span class="neighbor-bar-track"><span class="neighbor-bar-fill" style="width:' +
              sim.toFixed(1) +
              '%"></span></span>' +
              '<span class="neighbor-dist">d=' + item.dist.toFixed(2) + '</span>' +
              '</li>'
            );
          })
          .join('');
        neighborsListEl.innerHTML = html;
      }
    }

    function render() {
      const ranked = computeRankedEmotions();
      updateReadouts(ranked);
      if (!width || !height || width < 10 || height < 10) return;

      const bounds = getPlotBounds();
      const top = ranked[0];
      const top3Ids = {};
      for (let i = 0; i < 3; i++) {
        top3Ids[ranked[i].emotion.id] = i;
      }

      ctx.clearRect(0, 0, width, height);

      const midX = bounds.left + bounds.w / 2;
      const midY = bounds.top + bounds.h / 2;

      ctx.fillStyle = 'rgba(126, 231, 255, 0.045)';
      ctx.fillRect(midX, bounds.top, bounds.w / 2, bounds.h / 2);
      ctx.fillStyle = 'rgba(69, 227, 196, 0.038)';
      ctx.fillRect(midX, midY, bounds.w / 2, bounds.h / 2);
      ctx.fillStyle = 'rgba(255, 123, 147, 0.042)';
      ctx.fillRect(bounds.left, bounds.top, bounds.w / 2, bounds.h / 2);
      ctx.fillStyle = 'rgba(102, 132, 156, 0.04)';
      ctx.fillRect(bounds.left, midY, bounds.w / 2, bounds.h / 2);

      const ticks = [-1, -0.5, 0, 0.5, 1];
      for (let i = 0; i < ticks.length; i++) {
        const tv = ticks[i];
        const ptH = vaToCanvas(tv, 0, bounds);
        const ptV = vaToCanvas(0, tv, bounds);
        const isZero = tv === 0;

        ctx.strokeStyle = isZero ? 'rgba(126, 231, 255, 0.34)' : 'rgba(126, 231, 255, 0.1)';
        ctx.lineWidth = isZero ? 1.25 : 1;

        ctx.beginPath();
        ctx.moveTo(ptH.x, bounds.top);
        ctx.lineTo(ptH.x, bounds.bottom);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(bounds.left, ptV.y);
        ctx.lineTo(bounds.right, ptV.y);
        ctx.stroke();
      }

      ctx.strokeStyle = 'rgba(126, 231, 255, 0.2)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bounds.left, bounds.top, bounds.w, bounds.h);

      ctx.font = canvasFont(500, '10.5px');
      ctx.fillStyle = 'rgba(155, 183, 204, 0.72)';

      ctx.textAlign = 'left';
      ctx.fillText('−1.0', bounds.left, bounds.bottom + 16);
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(126, 231, 255, 0.85)';
      ctx.fillText(t('vad_axis_v'), midX, bounds.bottom + 26);
      ctx.fillStyle = 'rgba(155, 183, 204, 0.72)';
      ctx.textAlign = 'right';
      ctx.fillText('+1.0', bounds.right, bounds.bottom + 16);

      ctx.textAlign = 'right';
      ctx.fillText('+1', bounds.left - 8, bounds.top + 8);
      ctx.fillText('0', bounds.left - 8, midY + 4);
      ctx.fillText('−1', bounds.left - 8, bounds.bottom);

      ctx.save();
      ctx.translate(14, midY);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(126, 231, 255, 0.85)';
      ctx.fillText(t('vad_axis_a'), 0, 0);
      ctx.restore();

      const compact = width < 440;
      ctx.font = canvasFont(400, compact ? '8.5px' : '9.5px');
      ctx.fillStyle = 'rgba(155, 183, 204, 0.36)';
      ctx.textAlign = 'left';
      ctx.fillText(compact ? '+A · −V' : t('vad_quad_tl'), bounds.left + 8, bounds.top + 14);
      ctx.textAlign = 'right';
      ctx.fillText(compact ? '+A · +V' : t('vad_quad_tr'), bounds.right - 8, bounds.top + 14);
      ctx.textAlign = 'left';
      ctx.fillText(compact ? '−A · −V' : t('vad_quad_bl'), bounds.left + 8, bounds.bottom - 8);
      ctx.textAlign = 'right';
      ctx.fillText(compact ? '−A · +V' : t('vad_quad_br'), bounds.right - 8, bounds.bottom - 8);

      const probe = vaToCanvas(state.v, state.a, bounds);

      for (let i = 2; i >= 0; i--) {
        const item = ranked[i];
        const ep = vaToCanvas(item.emotion.v, item.emotion.a, bounds);
        const isFirst = i === 0;
        const alpha = isFirst ? 0.78 : i === 1 ? 0.32 : 0.16;

        ctx.save();
        ctx.strokeStyle = isFirst
          ? 'rgba(126, 231, 255, ' + alpha + ')'
          : 'rgba(155, 214, 236, ' + alpha + ')';
        ctx.lineWidth = isFirst ? 1.8 : 1.1;
        ctx.setLineDash(isFirst ? [5, 4] : [3, 5]);
        ctx.beginPath();
        ctx.moveTo(probe.x, probe.y);
        ctx.lineTo(ep.x, ep.y);
        ctx.stroke();
        ctx.restore();
      }

      for (let i = 0; i < emotions.length; i++) {
        const em = emotions[i];
        const pt = vaToCanvas(em.v, em.a, bounds);
        const rank = top3Ids[em.id];
        const isNearest = rank === 0;
        const isTop3 = typeof rank === 'number';
        const label = emotionLabel(em);

        const domMatch = clamp(1 - Math.abs(state.d - em.d) / 2, 0, 1);
        const dotR = isNearest ? 5.8 : 3.2 + domMatch * 2.2;
        const dotAlpha = isNearest ? 1 : 0.34 + domMatch * 0.52;

        if (isNearest) {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, dotR + 6, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(126, 231, 255, 0.2)';
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(pt.x, pt.y, dotR, 0, Math.PI * 2);
        ctx.fillStyle = isNearest
          ? '#7EE7FF'
          : 'rgba(182, 236, 255, ' + dotAlpha.toFixed(2) + ')';
        ctx.fill();

        ctx.font = canvasFont(isNearest ? 600 : 400, compact ? '10px' : '11.5px');
        const labelAlpha = isNearest ? 1 : isTop3 ? 0.88 : 0.45 + domMatch * 0.36;
        ctx.fillStyle = isNearest
          ? '#ECF6FF'
          : 'rgba(184, 214, 234, ' + labelAlpha.toFixed(2) + ')';

        let lx = pt.x + em.ox;
        let ly = pt.y + em.oy;
        const labelW = ctx.measureText(label).width;
        ctx.textAlign = em.align;

        if (em.align === 'center') {
          lx = clamp(lx, bounds.left + labelW / 2 + 6, bounds.right - labelW / 2 - 6);
        } else if (em.align === 'left') {
          lx = Math.min(lx, bounds.right - labelW - 6);
        } else if (em.align === 'right') {
          lx = Math.max(lx, bounds.left + labelW + 6);
        }
        ly = clamp(ly, bounds.top + 14, bounds.bottom - 10);

        ctx.fillText(label, lx, ly);
      }

      const dNorm = (state.d + 1) / 2;
      const coreRadius = 6.5 + dNorm * 13.5;
      const haloRadius = 18 + dNorm * 38;
      const lightness = Math.round(46 + dNorm * 44);
      const haloAlpha = 0.2 + dNorm * 0.46;

      const haloGrad = ctx.createRadialGradient(
        probe.x,
        probe.y,
        coreRadius * 0.3,
        probe.x,
        probe.y,
        haloRadius
      );
      haloGrad.addColorStop(0, 'rgba(126, 231, 255, ' + haloAlpha.toFixed(2) + ')');
      haloGrad.addColorStop(0.55, 'rgba(69, 227, 196, ' + (haloAlpha * 0.36).toFixed(2) + ')');
      haloGrad.addColorStop(1, 'rgba(126, 231, 255, 0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(probe.x, probe.y, haloRadius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(236, 246, 255, ' + (0.38 + dNorm * 0.5).toFixed(2) + ')';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(probe.x, probe.y, coreRadius + 3.5, 0, Math.PI * 2);
      ctx.stroke();

      const orbGrad = ctx.createRadialGradient(
        probe.x - coreRadius * 0.28,
        probe.y - coreRadius * 0.28,
        1,
        probe.x,
        probe.y,
        coreRadius
      );
      orbGrad.addColorStop(0, 'hsl(190, 100%, ' + Math.min(98, lightness + 14) + '%)');
      orbGrad.addColorStop(0.65, 'hsl(192, 96%, ' + lightness + '%)');
      orbGrad.addColorStop(1, 'hsl(196, 85%, ' + Math.max(28, lightness - 20) + '%)');

      ctx.fillStyle = orbGrad;
      ctx.beginPath();
      ctx.arc(probe.x, probe.y, coreRadius, 0, Math.PI * 2);
      ctx.fill();

      const pillText = emotionLabel(top.emotion) + '  (' + formatSigned(state.v, 2) + ', ' + formatSigned(state.a, 2) + ')';
      ctx.font = canvasFont(600, '11px');
      const textW = ctx.measureText(pillText).width;
      const pillW = textW + 18;
      const pillH = 24;
      let pillX = probe.x + coreRadius + 12;
      let pillY = probe.y - pillH / 2;

      if (pillX + pillW > bounds.right - 4) {
        pillX = probe.x - coreRadius - 12 - pillW;
      }
      pillX = clamp(pillX, bounds.left + 4, bounds.right - pillW - 4);
      pillY = clamp(pillY, bounds.top + 4, bounds.bottom - pillH - 4);

      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 7);
      ctx.fillStyle = 'rgba(4, 13, 25, 0.9)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(126, 231, 255, 0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#ECF6FF';
      ctx.textAlign = 'left';
      ctx.fillText(pillText, pillX + 9, pillY + 15.5);
    }

    function stopAnimation() {
      if (animRaf) {
        window.cancelAnimationFrame(animRaf);
        animRaf = 0;
      }
      animTarget = null;
    }

    function animateTo(targetV, targetA, targetD) {
      if (reducedMotion) {
        state.v = targetV;
        state.a = targetA;
        state.d = targetD;
        render();
        return;
      }
      animTarget = { v: targetV, a: targetA, d: targetD };
      if (!animRaf) {
        const step = function () {
          animRaf = 0;
          if (!animTarget) return;
          state.v = lerp(state.v, animTarget.v, 0.22);
          state.a = lerp(state.a, animTarget.a, 0.22);
          state.d = lerp(state.d, animTarget.d, 0.22);

          const rem = Math.hypot(
            animTarget.v - state.v,
            animTarget.a - state.a,
            animTarget.d - state.d
          );
          if (rem < 0.004) {
            state.v = animTarget.v;
            state.a = animTarget.a;
            state.d = animTarget.d;
            animTarget = null;
            render();
          } else {
            render();
            animRaf = window.requestAnimationFrame(step);
          }
        };
        animRaf = window.requestAnimationFrame(step);
      }
    }

    function getCanvasPoint(e) {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    function updateFromPointer(e) {
      const pt = getCanvasPoint(e);
      const bounds = getPlotBounds();
      const va = canvasToVA(pt.x, pt.y, bounds);
      state.v = va.v;
      state.a = va.a;
      render();
    }

    canvas.addEventListener('pointerdown', function (e) {
      stopAnimation();
      const pt = getCanvasPoint(e);
      const bounds = getPlotBounds();
      const probe = vaToCanvas(state.v, state.a, bounds);
      const probeDist = Math.hypot(pt.x - probe.x, pt.y - probe.y);

      if (probeDist > 26) {
        let clickedEmotion = null;
        let minD = 18;
        for (let i = 0; i < emotions.length; i++) {
          const ep = vaToCanvas(emotions[i].v, emotions[i].a, bounds);
          const dist = Math.hypot(pt.x - ep.x, pt.y - ep.y);
          if (dist < minD) {
            minD = dist;
            clickedEmotion = emotions[i];
          }
        }
        if (clickedEmotion) {
          animateTo(clickedEmotion.v, clickedEmotion.a, clickedEmotion.d);
          return;
        }
      }

      state.dragging = true;
      state.pointerId = e.pointerId;
      canvas.classList.add('is-dragging');
      if (typeof canvas.setPointerCapture === 'function') {
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch (_) {
          // Ignore if unsupported
        }
      }
      updateFromPointer(e);
    });

    canvas.addEventListener('pointermove', function (e) {
      if (!state.dragging) return;
      updateFromPointer(e);
    });

    function endDrag(e) {
      if (!state.dragging) return;
      state.dragging = false;
      canvas.classList.remove('is-dragging');
      if (state.pointerId !== null && typeof canvas.releasePointerCapture === 'function') {
        try {
          canvas.releasePointerCapture(state.pointerId);
        } catch (_) {
          // Ignore
        }
      }
      state.pointerId = null;
      if (e && e.type === 'pointerup') {
        updateFromPointer(e);
      }
    }

    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);

    canvas.addEventListener('keydown', function (e) {
      const step = e.shiftKey ? 0.02 : 0.06;
      let handled = true;
      if (e.key === 'ArrowRight') state.v = clamp(state.v + step, -1, 1);
      else if (e.key === 'ArrowLeft') state.v = clamp(state.v - step, -1, 1);
      else if (e.key === 'ArrowUp') state.a = clamp(state.a + step, -1, 1);
      else if (e.key === 'ArrowDown') state.a = clamp(state.a - step, -1, 1);
      else if (e.key === '+' || e.key === '=' || e.key === ']') state.d = clamp(state.d + step, -1, 1);
      else if (e.key === '-' || e.key === '_' || e.key === '[') state.d = clamp(state.d - step, -1, 1);
      else handled = false;

      if (handled) {
        stopAnimation();
        e.preventDefault();
        render();
      }
    });

    domSlider.addEventListener('input', function () {
      stopAnimation();
      state.d = parseFloat(domSlider.value);
      render();
    });

    presetButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const name = btn.getAttribute('data-emotion');
        const found = emotions.find(function (item) {
          return item.id === name;
        });
        if (found) {
          animateTo(found.v, found.a, found.d);
        }
      });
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

    resize();
    return { resize: resize, render: render };
  }

  /* ========================================================================
     11. Interactive Demo B — Tab 2: Simulated HR / SCL Recovery Curve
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
     12. Demo B Tab Switcher ("More toys")
     ======================================================================== */

  function initToyTabs(controllers) {
    const tabs = Array.from(document.querySelectorAll('.toy-tab[data-toy-tab]'));
    if (!tabs.length) return;

    function selectTab(tabName, shouldFocus) {
      tabs.forEach(function (btn) {
        const active = btn.getAttribute('data-toy-tab') === tabName;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
        btn.setAttribute('tabindex', active ? '0' : '-1');
        const panelId = btn.getAttribute('aria-controls');
        const panel = panelId ? document.getElementById(panelId) : null;
        if (panel) {
          panel.hidden = !active;
        }
        if (active && shouldFocus) {
          btn.focus();
        }
      });

      // Re-measure & redraw the newly visible canvas on next frame
      const ctrl = controllers[tabName];
      if (ctrl && typeof ctrl.resize === 'function') {
        window.requestAnimationFrame(function () {
          ctrl.resize();
        });
      }
    }

    tabs.forEach(function (btn, idx) {
      btn.addEventListener('click', function () {
        const name = btn.getAttribute('data-toy-tab');
        if (name) selectTab(name, false);
      });

      btn.addEventListener('keydown', function (e) {
        let nextIdx = -1;
        if (e.key === 'ArrowRight') {
          nextIdx = (idx + 1) % tabs.length;
        } else if (e.key === 'ArrowLeft') {
          nextIdx = (idx - 1 + tabs.length) % tabs.length;
        } else if (e.key === 'Home') {
          nextIdx = 0;
        } else if (e.key === 'End') {
          nextIdx = tabs.length - 1;
        }

        if (nextIdx !== -1) {
          e.preventDefault();
          const nextName = tabs[nextIdx].getAttribute('data-toy-tab');
          if (nextName) selectTab(nextName, true);
        }
      });
    });

    // Ensure initial roving tabindex matches initial active tab
    const initialActive = tabs.find(function (btn) {
      return btn.getAttribute('aria-selected') === 'true';
    }) || tabs[0];
    if (initialActive) {
      const initialName = initialActive.getAttribute('data-toy-tab');
      if (initialName) selectTab(initialName, false);
    }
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
    const leakCtrl = initLeakageDemo();

    const vadCtrl = initVADDemo();
    const recCtrl = initRecoveryDemo();
    initToyTabs({
      vad: vadCtrl,
      recovery: recCtrl
    });

    applyLanguage(getStoredLang(), false);

    if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
      document.fonts.ready.then(function () {
        if (leakCtrl && typeof leakCtrl.render === 'function') leakCtrl.render();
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
