(() => {
  if (document.querySelector('.ambient-canvas')) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'ambient-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.classList.add('ambient-enabled');
  document.body.prepend(canvas);

  const context = canvas.getContext('2d', { alpha: true });
  if (!context) return;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let width = 0, height = 0, frame = 0, lastFrame = 0, points = [], pointer = { x: -1000, y: -1000 };
  const random = (min, max) => min + Math.random() * (max - min);
  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.35);
    width = window.innerWidth; height = window.innerHeight;
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`; canvas.style.height = `${height}px`;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.min(34, Math.max(15, Math.round(width / 42)));
    points = Array.from({ length: count }, () => ({ x: random(0, width), y: random(0, height), vx: random(-.11, .11), vy: random(-.09, .09), r: random(1, 2.1), phase: random(0, Math.PI * 2) }));
    draw(0);
  };
  const draw = (time) => {
    context.clearRect(0, 0, width, height);
    const maxLink = Math.min(150, Math.max(95, width / 8));
    for (let i = 0; i < points.length; i++) {
      const point = points[i];
      if (!reducedMotion.matches && !document.documentElement.classList.contains('reduce-motion')) {
        const dx = point.x - pointer.x, dy = point.y - pointer.y, distance = Math.hypot(dx, dy);
        if (distance < 150 && distance > 0) { point.vx += dx / distance * .00045; point.vy += dy / distance * .00045; }
        point.x += point.vx; point.y += point.vy;
        point.vx = Math.max(-.14, Math.min(.14, point.vx * .998));
        point.vy = Math.max(-.12, Math.min(.12, point.vy * .998));
        if (point.x < -12 || point.x > width + 12) point.vx *= -1;
        if (point.y < -12 || point.y > height + 12) point.vy *= -1;
      }
      const pulse = .68 + Math.sin(time * .00045 + point.phase) * .15;
      context.beginPath(); context.arc(point.x, point.y, point.r, 0, Math.PI * 2);
      context.fillStyle = `rgba(255, 139, 101, ${pulse})`; context.fill();
      for (let j = i + 1; j < points.length; j++) {
        const other = points[j], distance = Math.hypot(point.x - other.x, point.y - other.y);
        if (distance < maxLink) {
          context.beginPath(); context.moveTo(point.x, point.y); context.lineTo(other.x, other.y);
          context.strokeStyle = `rgba(255, 128, 91, ${(1 - distance / maxLink) * .11})`;
          context.lineWidth = 1; context.stroke();
        }
      }
    }
  };
  const animate = (time) => {
    if (document.hidden || reducedMotion.matches || document.documentElement.classList.contains('reduce-motion')) { frame = 0; draw(time); return; }
    if (time - lastFrame > 32) { draw(time); lastFrame = time; }
    frame = window.requestAnimationFrame(animate);
  };
  const start = () => { if (!frame && !document.hidden) frame = window.requestAnimationFrame(animate); };
  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('pointermove', (event) => { pointer = { x: event.clientX, y: event.clientY }; }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(frame); frame = 0; } else start(); });
  reducedMotion.addEventListener?.('change', () => { if (reducedMotion.matches) { cancelAnimationFrame(frame); frame = 0; draw(performance.now()); } else start(); });
  new MutationObserver(() => {
    if (document.documentElement.classList.contains('reduce-motion')) { cancelAnimationFrame(frame); frame = 0; draw(performance.now()); }
    else start();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  resize(); start();
})();





