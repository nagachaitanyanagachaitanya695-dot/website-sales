'use strict';
// Motion & 3D layer. Pure CSS 3D + small JS: no libraries, light on budget phones.
// Everything here is decoration — if it fails or the user prefers reduced motion, the app still works.
const fx = (() => {
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // 3D tilt + moving glare under the finger/mouse.
  function tilt(el) {
    if (el.dataset.fxTilt || reduced()) return;
    el.dataset.fxTilt = '1';
    const glare = document.createElement('span'); glare.className = 'glare'; el.append(glare);
    const max = 8;
    const move = (x, y) => {
      const r = el.getBoundingClientRect();
      const px = (x - r.left) / r.width; const py = (y - r.top) / r.height;
      el.style.setProperty('--rx', `${(0.5 - py) * max}deg`);
      el.style.setProperty('--ry', `${(px - 0.5) * max}deg`);
      el.style.setProperty('--gx', `${px * 100}%`); el.style.setProperty('--gy', `${py * 100}%`);
      el.classList.add('tilting');
    };
    const reset = () => { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); el.classList.remove('tilting'); };
    el.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') move(e.clientX, e.clientY); });
    el.addEventListener('pointerleave', reset);
    el.addEventListener('touchstart', (e) => move(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
    el.addEventListener('touchend', reset);
  }

  function ripple(btn) {
    if (btn.dataset.fxRipple) return;
    btn.dataset.fxRipple = '1';
    btn.addEventListener('pointerdown', (e) => {
      if (reduced()) return;
      const r = btn.getBoundingClientRect(); const d = Math.max(r.width, r.height) * 2;
      const dot = document.createElement('span'); dot.className = 'ripple';
      dot.style.width = dot.style.height = `${d}px`;
      dot.style.left = `${e.clientX - r.left - d / 2}px`; dot.style.top = `${e.clientY - r.top - d / 2}px`;
      btn.append(dot); setTimeout(() => dot.remove(), 600);
    });
  }

  // Count numbers up from 0 (keeps ₹ formatting).
  function countUp(el) {
    if (el.dataset.fxCount || reduced()) return;
    const text = el.textContent; const m = text.match(/^(\D*)([\d,]+)(\D*)$/);
    if (!m) return;
    el.dataset.fxCount = '1';
    const target = Number(m[2].replace(/,/g, '')); if (!target) return;
    const fmt = (n) => m[1] + Math.round(n).toLocaleString('en-IN') + m[3];
    const t0 = performance.now(); const dur = 900;
    const step = (t) => { const k = Math.min(1, (t - t0) / dur); el.textContent = fmt(target * (1 - (1 - k) ** 3)); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  // Staggered entrance for cards.
  function stagger(root) {
    let i = 0;
    for (const el of root.querySelectorAll('.card, .stat, fieldset')) {
      if (el.dataset.fxIn) continue;
      el.dataset.fxIn = '1';
      el.style.setProperty('--i', String(Math.min(i++, 12)));
      el.classList.add('rise');
    }
  }

  function enhance(root) {
    try {
      stagger(root);
      root.querySelectorAll('.tilt').forEach(tilt);
      root.querySelectorAll('button, .btn').forEach(ripple);
      root.querySelectorAll('.stat strong, .count').forEach(countUp);
    } catch (e) { console.warn('fx', e); }
  }

  // Draggable 3D cube. faces: [[emoji, title, subtitle] × 6]
  function cube(faces) {
    const names = ['front', 'right', 'back', 'left', 'top', 'bottom'];
    const box = document.createElement('div'); box.className = 'cube-scene';
    const c = document.createElement('div'); c.className = 'cube';
    faces.slice(0, 6).forEach(([icon, title, sub], i) => {
      const f = document.createElement('div'); f.className = `face ${names[i]}`;
      const a = document.createElement('div'); a.className = 'face-icon'; a.textContent = icon;
      const b = document.createElement('strong'); b.textContent = title;
      const d = document.createElement('span'); d.textContent = sub;
      f.append(a, b, d); c.append(f);
    });
    box.append(c);
    let rx = -18; let ry = 30; let vx = 0; let vy = reduced() ? 0 : 0.25; let dragging = false; let lx = 0; let ly = 0; let raf;
    const paint = () => { c.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg)`; };
    const loop = () => {
      if (!box.isConnected && raf) { cancelAnimationFrame(raf); return; }
      if (!dragging) { ry += vy; rx += vx; vx *= 0.95; vy = vy * 0.98 + (reduced() ? 0 : 0.25) * 0.02; rx += (-18 - rx) * 0.01; }
      paint(); raf = requestAnimationFrame(loop);
    };
    box.addEventListener('pointerdown', (e) => { dragging = true; lx = e.clientX; ly = e.clientY; box.setPointerCapture(e.pointerId); });
    box.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - lx; const dy = e.clientY - ly; lx = e.clientX; ly = e.clientY;
      ry += dx * 0.5; rx -= dy * 0.5; vy = dx * 0.5; vx = -dy * 0.5; paint();
    });
    const up = () => { dragging = false; };
    box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
    // Phones: tilt the device to peek around the cube.
    window.addEventListener('deviceorientation', (e) => {
      if (dragging || e.gamma == null || reduced()) return;
      rx += ((-18 - (e.beta - 45) * 0.3) - rx) * 0.05;
    });
    paint(); requestAnimationFrame(loop);
    return box;
  }

  // Celebration when a shop says yes.
  function confetti() {
    if (reduced()) return;
    const cv = document.createElement('canvas'); cv.className = 'confetti';
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; document.body.append(cv);
    const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
    const colors = ['#e2552b', '#ffb020', '#1f8a4c', '#2b6de2', '#ffffff', '#ff7ab6'];
    const parts = Array.from({ length: 140 }, () => ({
      x: innerWidth / 2, y: innerHeight * 0.55, vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 16 - 6,
      s: 5 + Math.random() * 6, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: colors[(Math.random() * colors.length) | 0],
    }));
    const t0 = performance.now();
    const frame = (t) => {
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      for (const p of parts) {
        p.vy += 0.45; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
      }
      if (t - t0 < 2200) requestAnimationFrame(frame); else cv.remove();
    };
    requestAnimationFrame(frame);
  }

  return { enhance, tilt, cube, confetti, countUp, reduced };
})();
