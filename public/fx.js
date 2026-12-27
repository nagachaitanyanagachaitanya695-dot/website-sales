'use strict';
// Small motion helpers. If one fails, or the person prefers reduced motion, the app still works.
const fx = (() => {
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Turn a 3D object with a finger. It settles back to its resting angle.
  function turntable(box, obj, { ry = -22, rx = 6 } = {}) {
    let x = rx; let y = ry; let lx = 0; let ly = 0; let held = false;
    const paint = () => { obj.style.transform = `rotateX(${x}deg) rotateY(${y}deg)`; };
    box.addEventListener('pointerdown', (e) => { held = true; lx = e.clientX; ly = e.clientY; obj.classList.add('held'); box.setPointerCapture(e.pointerId); });
    box.addEventListener('pointermove', (e) => {
      if (!held) return;
      y = Math.max(-60, Math.min(60, y + (e.clientX - lx) * 0.4)); x = Math.max(-20, Math.min(25, x - (e.clientY - ly) * 0.2));
      lx = e.clientX; ly = e.clientY; paint();
    });
    const up = () => { held = false; obj.classList.remove('held'); x = rx; y = ry; paint(); };
    box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
    paint();
  }

  // Celebration when a shop says yes.
  function confetti() {
    if (reduced()) return;
    const cv = document.createElement('canvas'); cv.className = 'confetti';
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; document.body.append(cv);
    const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
    const colors = ['#ffc420', '#1b3fd6', '#0c8f5b', '#d92b3a', '#ffffff'];
    const parts = Array.from({ length: 120 }, () => ({
      x: innerWidth / 2, y: innerHeight * 0.4, vx: (Math.random() - 0.5) * 14, vy: -Math.random() * 14 - 5,
      s: 6 + Math.random() * 6, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: colors[(Math.random() * colors.length) | 0],
    }));
    const t0 = performance.now();
    const frame = (now) => {
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      for (const p of parts) {
        p.vy += 0.45; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
      }
      if (now - t0 < 2200) requestAnimationFrame(frame); else cv.remove();
    };
    requestAnimationFrame(frame);
  }
  return { reduced, turntable, confetti };
})();
