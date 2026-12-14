(function () {
  'use strict';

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

  function lerp(a, b, t) {
    return a + (b - a) * t;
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
    return { ctx, width, height };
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
     1. Navigation, Smooth Scroll, Mobile Drawer & Scrollspy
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
        if (window.innerWidth > 760) {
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
     2. Scroll-Reveal Animations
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
        threshold: 0.1,
        rootMargin: '0px 0px -36px 0px'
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
     3. Hero Typing Effect
     ======================================================================== */

  function initTypingEffect() {
    const target = document.getElementById('typing-text');
    if (!target) return;

    const phrases = [
      'semantic evaluation of emotion',
      'subjective experience × physiological signals',
      'VAD spaces · HR/SCL recovery · EEG hyperscanning',
      'research data platforms: design → storage → viz'
    ];
    const staticFallback = 'semantic evaluation of emotion & physiological signals';

    let timerId = 0;
    let phraseIdx = 0;
    let charIdx = 0;
    let isDeleting = false;

    function stopTyping() {
      if (timerId) {
        window.clearTimeout(timerId);
        timerId = 0;
      }
      target.textContent = staticFallback;
    }

    function tick() {
      if (reducedMotion) {
        stopTyping();
        return;
      }

      const current = phrases[phraseIdx];
      if (!isDeleting) {
        charIdx += 1;
        target.textContent = current.slice(0, charIdx);
        if (charIdx >= current.length) {
          isDeleting = true;
          timerId = window.setTimeout(tick, 2200);
          return;
        }
        timerId = window.setTimeout(tick, 44 + Math.random() * 24);
      } else {
        charIdx -= 1;
        target.textContent = current.slice(0, charIdx);
        if (charIdx <= 0) {
          isDeleting = false;
          phraseIdx = (phraseIdx + 1) % phrases.length;
          timerId = window.setTimeout(tick, 340);
          return;
        }
        timerId = window.setTimeout(tick, 22);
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
      timerId = window.setTimeout(tick, 380);
    }

    startTyping();

    onMotionChange(function (isReduced) {
      if (isReduced) {
        stopTyping();
      } else {
        startTyping();
      }
    });
  }

  /* ========================================================================
     4. Custom Cursor Glow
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
     5. Background Interactive Particle Field (Connect + Repel/Attract)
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

      // Update positions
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
                // Active click-hold attraction with soft inner orbit cushion
                const pull = (1 - dist / 260) * 0.24;
                if (dist > 28) {
                  p.vx -= nx * pull;
                  p.vy -= ny * pull;
                } else {
                  p.vx += nx * 0.14;
                  p.vy += ny * 0.14;
                }
              } else if (dist < repelRadius) {
                // Near-field smooth cursor repulsion
                const push = Math.pow(1 - dist / repelRadius, 1.5) * 0.42;
                p.vx += nx * push;
                p.vy += ny * push;
              } else if (dist < attractBandOuter) {
                // Gentle outer-ring cursor attraction creating a subtle halo
                const band = 1 - Math.abs(dist - 178) / 52;
                if (band > 0) {
                  p.vx -= nx * band * 0.032;
                  p.vy -= ny * band * 0.032;
                }
              }
            }
          }

          // Gently relax toward baseline drift velocity
          p.vx = lerp(p.vx, p.baseVx, 0.025);
          p.vy = lerp(p.vy, p.baseVy, 0.025);

          // Speed cap
          const spd = Math.hypot(p.vx, p.vy);
          if (spd > 3.2) {
            p.vx = (p.vx / spd) * 3.2;
            p.vy = (p.vy / spd) * 3.2;
          }

          p.x += p.vx;
          p.y += p.vy;

          // Seamless edge wraparound
          const pad = 24;
          if (p.x < -pad) p.x = width + pad;
          else if (p.x > width + pad) p.x = -pad;
          if (p.y < -pad) p.y = height + pad;
          else if (p.y > height + pad) p.y = -pad;
        }
      }

      // Draw inter-particle connections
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

      // Draw cursor connections when active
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

      // Draw particle nodes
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
      if (document.hidden) {
        stop();
      } else {
        start();
      }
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
     6. Hero Ambient Multi-Channel Scope Canvas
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

    function ecgSample(t) {
      // Stylized repeating P-QRS-T cardiac cycle over [0, 1)
      const u = ((t % 1) + 1) % 1;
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

      // Subtle scope grid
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

      // Channel 3: subtle EEG alpha ribbon (bottom band)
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

      // Channel 2: smooth SCL phasic envelope (middle band)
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

      // Channel 1: HR / ECG trace (upper band)
      const hrBase = height * 0.42;
      const hrAmp = height * 0.24;
      ctx.beginPath();
      for (let x = 0; x <= width; x += 1.5) {
        const t = (x / width) * 3.1 - phase * 0.42;
        const y = hrBase - ecgSample(t) * hrAmp;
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
     7. 3D Tilt Hover on Project Cards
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
     8. Interactive Demo 1: Emotion in VAD Space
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

    if (!canvas || !domSlider) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Emotion lexicon with plausible V, A, D coordinates in [-1, 1]
    // Includes all 10 spec emotions plus pride & awe to highlight Dominance separation
    const emotions = [
      { word: 'joy',         v:  0.84, a:  0.52, d:  0.58, ox:  0, oy: -14, align: 'center' },
      { word: 'excitement',  v:  0.74, a:  0.86, d:  0.52, ox: -8, oy: -12, align: 'right'  },
      { word: 'awe',         v:  0.46, a:  0.64, d: -0.34, ox:  0, oy: -14, align: 'center' },
      { word: 'pride',       v:  0.66, a:  0.20, d:  0.82, ox: 10, oy:   4, align: 'left'   },
      { word: 'relief',      v:  0.56, a: -0.28, d:  0.32, ox: -8, oy: -11, align: 'right'  },
      { word: 'contentment', v:  0.76, a: -0.48, d:  0.46, ox:  0, oy:  17, align: 'center' },
      { word: 'calm',        v:  0.42, a: -0.76, d:  0.30, ox:  0, oy:  17, align: 'center' },
      { word: 'boredom',     v: -0.44, a: -0.76, d: -0.24, ox:  0, oy:  17, align: 'center' },
      { word: 'sadness',     v: -0.78, a: -0.46, d: -0.60, ox:  0, oy:  17, align: 'center' },
      { word: 'anxiety',     v: -0.54, a:  0.52, d: -0.54, ox: 10, oy:  13, align: 'left'   },
      { word: 'fear',        v: -0.84, a:  0.72, d: -0.74, ox:  0, oy:  18, align: 'center' },
      { word: 'anger',       v: -0.72, a:  0.84, d:  0.52, ox: 10, oy: -10, align: 'left'   }
    ];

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
          return {
            emotion: em,
            dist: dist
          };
        })
        .sort(function (a, b) {
          return a.dist - b.dist;
        });
    }

    function updateReadouts(ranked) {
      const top = ranked[0];
      if (nearestWordEl) nearestWordEl.textContent = top.emotion.word;
      if (nearestDistEl) nearestDistEl.textContent = 'd = ' + top.dist.toFixed(2);
      if (valVEl) valVEl.textContent = formatSigned(state.v, 2);
      if (valAEl) valAEl.textContent = formatSigned(state.a, 2);
      if (valDEl) valDEl.textContent = formatSigned(state.d, 2);
      if (domOutput) domOutput.textContent = formatSigned(state.d, 2);

      domSlider.value = state.d.toFixed(2);
      syncRangeTrack(domSlider);

      presetButtons.forEach(function (btn) {
        btn.classList.toggle('is-active', btn.getAttribute('data-emotion') === top.emotion.word);
      });

      if (neighborsListEl) {
        const html = ranked
          .slice(0, 4)
          .map(function (item) {
            const sim = clamp((1 - item.dist / 2.2) * 100, 4, 100);
            return (
              '<li class="neighbor-item">' +
              '<span class="neighbor-name">' + item.emotion.word + '</span>' +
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
      if (!width || !height) return;

      const bounds = getPlotBounds();
      const ranked = computeRankedEmotions();
      const top = ranked[0];
      const top3Words = {};
      for (let i = 0; i < 3; i++) {
        top3Words[ranked[i].emotion.word] = i;
      }

      updateReadouts(ranked);

      ctx.clearRect(0, 0, width, height);

      // Subtle quadrant atmospheric washes
      const midX = bounds.left + bounds.w / 2;
      const midY = bounds.top + bounds.h / 2;

      // Q1 (+V, +A): bright cyan/emerald tint
      ctx.fillStyle = 'rgba(126, 231, 255, 0.045)';
      ctx.fillRect(midX, bounds.top, bounds.w / 2, bounds.h / 2);

      // Q4 (+V, -A): calm teal tint
      ctx.fillStyle = 'rgba(69, 227, 196, 0.038)';
      ctx.fillRect(midX, midY, bounds.w / 2, bounds.h / 2);

      // Q2 (-V, +A): subtle warm rose/amber tension tint
      ctx.fillStyle = 'rgba(255, 123, 147, 0.042)';
      ctx.fillRect(bounds.left, bounds.top, bounds.w / 2, bounds.h / 2);

      // Q3 (-V, -A): muted deep indigo tint
      ctx.fillStyle = 'rgba(102, 132, 156, 0.04)';
      ctx.fillRect(bounds.left, midY, bounds.w / 2, bounds.h / 2);

      // Grid lines at -1, -0.5, 0, +0.5, +1
      const ticks = [-1, -0.5, 0, 0.5, 1];
      for (let i = 0; i < ticks.length; i++) {
        const t = ticks[i];
        const ptH = vaToCanvas(t, 0, bounds);
        const ptV = vaToCanvas(0, t, bounds);
        const isZero = t === 0;

        ctx.strokeStyle = isZero ? 'rgba(126, 231, 255, 0.34)' : 'rgba(126, 231, 255, 0.1)';
        ctx.lineWidth = isZero ? 1.25 : 1;

        // Vertical line
        ctx.beginPath();
        ctx.moveTo(ptH.x, bounds.top);
        ctx.lineTo(ptH.x, bounds.bottom);
        ctx.stroke();

        // Horizontal line
        ctx.beginPath();
        ctx.moveTo(bounds.left, ptV.y);
        ctx.lineTo(bounds.right, ptV.y);
        ctx.stroke();
      }

      // Outer border of plot area
      ctx.strokeStyle = 'rgba(126, 231, 255, 0.2)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bounds.left, bounds.top, bounds.w, bounds.h);

      // Axis titles & tick markers
      ctx.font = '500 10.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = 'rgba(155, 183, 204, 0.72)';

      // Valence axis labels (bottom)
      ctx.textAlign = 'left';
      ctx.fillText('−1.0', bounds.left, bounds.bottom + 16);
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(126, 231, 255, 0.85)';
      ctx.fillText('VALENCE (V)', midX, bounds.bottom + 26);
      ctx.fillStyle = 'rgba(155, 183, 204, 0.72)';
      ctx.textAlign = 'right';
      ctx.fillText('+1.0', bounds.right, bounds.bottom + 16);

      // Arousal axis labels (left / top)
      ctx.textAlign = 'right';
      ctx.fillText('+1', bounds.left - 8, bounds.top + 8);
      ctx.fillText('0', bounds.left - 8, midY + 4);
      ctx.fillText('−1', bounds.left - 8, bounds.bottom);

      ctx.save();
      ctx.translate(14, midY);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(126, 231, 255, 0.85)';
      ctx.fillText('AROUSAL (A)', 0, 0);
      ctx.restore();

      // Subtle quadrant corner hints (compact labels on narrow viewports)
      const compact = width < 440;
      ctx.font = '400 ' + (compact ? '8.5px' : '9.5px') + ' "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = 'rgba(155, 183, 204, 0.36)';
      ctx.textAlign = 'left';
      ctx.fillText(compact ? '+A · −V' : 'HIGH AROUSAL · UNPLEASANT', bounds.left + 8, bounds.top + 14);
      ctx.textAlign = 'right';
      ctx.fillText(compact ? '+A · +V' : 'HIGH AROUSAL · PLEASANT', bounds.right - 8, bounds.top + 14);
      ctx.textAlign = 'left';
      ctx.fillText(compact ? '−A · −V' : 'LOW AROUSAL · UNPLEASANT', bounds.left + 8, bounds.bottom - 8);
      ctx.textAlign = 'right';
      ctx.fillText(compact ? '−A · +V' : 'LOW AROUSAL · PLEASANT', bounds.right - 8, bounds.bottom - 8);

      // Draggable probe position
      const probe = vaToCanvas(state.v, state.a, bounds);

      // Draw proximity links to top-3 nearest emotions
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

      // Draw emotion anchor dots & labels
      for (let i = 0; i < emotions.length; i++) {
        const em = emotions[i];
        const pt = vaToCanvas(em.v, em.a, bounds);
        const rank = top3Words[em.word];
        const isNearest = rank === 0;
        const isTop3 = typeof rank === 'number';

        // Reflect 3rd dimension (Dominance match) via anchor brightness & radius
        const domMatch = clamp(1 - Math.abs(state.d - em.d) / 2, 0, 1);
        const dotR = (isNearest ? 5.8 : 3.2 + domMatch * 2.2);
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

        // Anchor label
        ctx.font = (isNearest ? '600 ' : '400 ') + (compact ? '10px' : '11.5px') + ' "JetBrains Mono", ui-monospace, monospace';
        const labelAlpha = isNearest ? 1 : isTop3 ? 0.88 : 0.45 + domMatch * 0.36;
        ctx.fillStyle = isNearest
          ? '#ECF6FF'
          : 'rgba(184, 214, 234, ' + labelAlpha.toFixed(2) + ')';

        let lx = pt.x + em.ox;
        let ly = pt.y + em.oy;
        ctx.textAlign = em.align;

        // Keep labels comfortably inside plot frame
        if (em.align === 'center') {
          lx = clamp(lx, bounds.left + 32, bounds.right - 32);
        } else if (em.align === 'left') {
          lx = Math.min(lx, bounds.right - 54);
        } else if (em.align === 'right') {
          lx = Math.max(lx, bounds.left + 54);
        }
        ly = clamp(ly, bounds.top + 14, bounds.bottom - 10);

        ctx.fillText(em.word, lx, ly);
      }

      // Draw draggable probe point (size & brightness driven by Dominance D in [-1, 1])
      const dNorm = (state.d + 1) / 2; // 0..1
      const coreRadius = 6.5 + dNorm * 13.5; // 6.5px -> 20px
      const haloRadius = 18 + dNorm * 38;
      const lightness = Math.round(46 + dNorm * 44); // 46% -> 90%
      const haloAlpha = 0.2 + dNorm * 0.46;

      // Ambient dominance halo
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

      // Subtle crosshair ring
      ctx.strokeStyle = 'rgba(236, 246, 255, ' + (0.38 + dNorm * 0.5).toFixed(2) + ')';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(probe.x, probe.y, coreRadius + 3.5, 0, Math.PI * 2);
      ctx.stroke();

      // Core orb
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

      // Live floating pill label beside the draggable probe
      const pillText = top.emotion.word + '  (' + formatSigned(state.v, 2) + ', ' + formatSigned(state.a, 2) + ')';
      ctx.font = '600 11px "JetBrains Mono", ui-monospace, monospace';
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
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
      };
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

      // Check if user clicked directly on an emotion anchor (outside the probe)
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

    // Keyboard navigation on focused canvas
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

    // Dominance slider
    domSlider.addEventListener('input', function () {
      stopAnimation();
      state.d = parseFloat(domSlider.value);
      render();
    });

    // Preset chips
    presetButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        const name = btn.getAttribute('data-emotion');
        const found = emotions.find(function (item) {
          return item.word === name;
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

    resize();
  }

  /* ========================================================================
     9. Interactive Demo 2: Simulated HR / SCL Exponential Recovery Curve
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

    if (!canvas || !baselineSlider || !amplitudeSlider || !tauSlider) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const presets = {
      hr: {
        unit: 'bpm',
        yAxisLabel: 'HR (bpm)',
        decimals: 1,
        baseline: { min: 50, max: 100, step: 0.5, val: 68 },
        amplitude: { min: 5, max: 45, step: 0.5, val: 22 },
        tau: { min: 2, max: 30, step: 0.5, val: 8 }
      },
      scl: {
        unit: 'µS',
        yAxisLabel: 'SCL (µS)',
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
      // Exponential recovery: y(t) = B + A * exp(-t / tau)
      // Recovery to within 10% of peak amplitude: A * exp(-t90 / tau) = 0.10 * A => t90 = tau * ln(10)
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

    function evalCurve(t, m) {
      if (t < 0) return m.B;
      return m.B + m.A * Math.exp(-t / m.tau);
    }

    function tToX(t, f) {
      return f.left + ((t - f.tMin) / (f.tMax - f.tMin)) * f.w;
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
      if (!width || !height) return;

      const cfg = presets[state.mode];
      const f = getPlotFrame(m);

      ctx.clearRect(0, 0, width, height);

      // Pre-stimulus shaded zone (t < 0)
      const xZero = tToX(0, f);
      ctx.fillStyle = 'rgba(102, 132, 156, 0.075)';
      ctx.fillRect(f.left, f.top, xZero - f.left, f.h);

      // Horizontal grid & Y ticks
      const yTickCount = 4;
      ctx.font = '400 10px "JetBrains Mono", ui-monospace, monospace';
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

      // Vertical grid & X ticks
      const tStep = chooseTimeStep(f.tMax);
      for (let t = 0; t <= f.tMax; t += tStep) {
        const px = tToX(t, f);
        ctx.strokeStyle = t === 0 ? 'rgba(255, 189, 115, 0.45)' : 'rgba(126, 231, 255, 0.09)';
        ctx.lineWidth = t === 0 ? 1.2 : 1;
        ctx.save();
        if (t === 0) ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(px, f.top);
        ctx.lineTo(px, f.bottom);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = t === 0 ? '#FFBD73' : 'rgba(155, 183, 204, 0.72)';
        ctx.textAlign = 'center';
        ctx.fillText(t + 's', px, f.bottom + 16);
      }

      // Frame border
      ctx.strokeStyle = 'rgba(126, 231, 255, 0.2)';
      ctx.lineWidth = 1;
      ctx.strokeRect(f.left, f.top, f.w, f.h);

      // Axis labels
      ctx.font = '500 10.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillStyle = 'rgba(126, 231, 255, 0.84)';
      ctx.textAlign = 'center';
      ctx.fillText('TIME AFTER STIMULUS (s)', f.left + f.w / 2, f.bottom + 32);

      ctx.save();
      ctx.translate(14, f.top + f.h / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillText(cfg.yAxisLabel, 0, 0);
      ctx.restore();

      // Baseline reference line y = B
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

      // 90% recovery threshold line y = B + 0.10*A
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

      // Small inline annotations for baseline & 90% target
      ctx.font = '400 9.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(69, 227, 196, 0.85)';
      ctx.fillText('90% rec. (B + 0.10A)', f.right - 6, y90Px - 5);
      ctx.fillStyle = 'rgba(155, 183, 204, 0.72)';
      ctx.fillText('Baseline B', f.right - 6, Math.min(f.bottom - 5, yBasePx + 12));

      // Shaded area under exponential recovery curve down to baseline B
      const steps = 140;
      const fillGrad = ctx.createLinearGradient(0, yToPx(m.peak, f), 0, yBasePx);
      fillGrad.addColorStop(0, 'rgba(126, 231, 255, 0.28)');
      fillGrad.addColorStop(0.65, 'rgba(69, 227, 196, 0.08)');
      fillGrad.addColorStop(1, 'rgba(126, 231, 255, 0)');

      ctx.beginPath();
      ctx.moveTo(xZero, yBasePx);
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * f.tMax;
        const px = tToX(t, f);
        const py = yToPx(evalCurve(t, m), f);
        ctx.lineTo(px, py);
      }
      ctx.lineTo(f.right, yBasePx);
      ctx.closePath();
      ctx.fillStyle = fillGrad;
      ctx.fill();

      // Draw pre-stimulus flat baseline segment + onset rise + recovery curve
      ctx.beginPath();
      ctx.moveTo(f.left, yBasePx);
      ctx.lineTo(xZero, yBasePx);
      ctx.lineTo(xZero, yToPx(m.peak, f));
      for (let i = 1; i <= steps; i++) {
        const t = (i / steps) * f.tMax;
        ctx.lineTo(tToX(t, f), yToPx(evalCurve(t, m), f));
      }

      // Soft outer glow stroke
      ctx.strokeStyle = 'rgba(126, 231, 255, 0.24)';
      ctx.lineWidth = 6;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Crisp primary signal curve
      ctx.strokeStyle = '#7EE7FF';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Stimulus peak dot & label
      const peakPy = yToPx(m.peak, f);
      ctx.fillStyle = '#FFBD73';
      ctx.beginPath();
      ctx.arc(xZero, peakPy, 4.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.font = '500 9.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#FFBD73';
      ctx.fillText('Stimulus peak', xZero + 8, Math.max(f.top + 12, peakPy + 3));

      // t90 vertical marker & highlighted point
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

      // Glowing t90 target dot
      ctx.fillStyle = 'rgba(69, 227, 196, 0.26)';
      ctx.beginPath();
      ctx.arc(x90, y90Px, 11, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#45E3C4';
      ctx.beginPath();
      ctx.arc(x90, y90Px, 4.8, 0, Math.PI * 2);
      ctx.fill();

      // t90 callout badge
      const t90Badge = 't₉₀ = ' + m.t90.toFixed(2) + 's';
      ctx.font = '600 10.5px "JetBrains Mono", ui-monospace, monospace';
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

      // Interactive hover crosshair inspection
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
        const tipLine2 = ht < 0 ? 'Pre-stimulus baseline' : pctRec.toFixed(1) + '% recovered';
        ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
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

    applyMode('hr');
    resize();
  }

  /* ========================================================================
     Bootstrap
     ======================================================================== */

  function bootstrap() {
    initNavigation();
    initScrollReveal();
    initTypingEffect();
    initCursorGlow();
    initParticleBackground();
    initHeroScope();
    initTiltCards();
    initVADDemo();
    initRecoveryDemo();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})();
