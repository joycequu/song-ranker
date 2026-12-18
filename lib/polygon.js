// The rating polygon: one corner per axis (whole numbers 1-5), drawn into an <svg> and dragged with the pointer.
// Used by the rankings page (song popup) and the ranking panel on the player pages; each styles the classes
// ring / spoke / shape / dot / val itself.
(function (root) {
  const RADIUS = 95, MIN = 1, MAX = 5;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const angle = (i, n) => -Math.PI / 2 + (2 * Math.PI * i) / n;
  const point = (i, n, v) => [Math.cos(angle(i, n)) * RADIUS * v / MAX, Math.sin(angle(i, n)) * RADIUS * v / MAX];

  // values: { axisId: 1-5 }. rated=false draws it dashed ("drag a corner to rate").
  function draw(svg, axes, values, rated, opts = {}) {                // opts.static: no dots (a read-only picture)
    const n = axes.length, f = (x) => x.toFixed(1);
    const poly = (val) => axes.map((a, i) => point(i, n, typeof val === 'function' ? val(a) : val).map(f).join(',')).join(' ');
    const rings = [1, 2, 3, 4, 5].map((r) => `<polygon class="ring" points="${poly(r)}"/>`).join('');
    const spokes = axes.map((a, i) => { const [x, y] = point(i, n, MAX); return `<line class="spoke" x1="0" y1="0" x2="${f(x)}" y2="${f(y)}"/>`; }).join('');
    const dots = opts.static ? '' : axes.map((a, i) => { const [x, y] = point(i, n, values[a.id]); return `<circle class="dot" cx="${f(x)}" cy="${f(y)}" r="6"/><circle class="hit" data-ax="${i}" cx="${f(x)}" cy="${f(y)}" r="14" fill="transparent" style="cursor:grab"/>`; }).join('');   // hit: a larger invisible target around each dot
    // Corner labels are just the axis names; a number shows above the corner only while it is being dragged.
    const act = svg.__active >= 0 ? svg.__active : -1;       // the corner being dragged shows its number, nothing else does
    const bubble = act >= 0 ? (() => {                       // just inside the corner, so it never covers the axis name
      const v = values[axes[act].id], [x, y] = point(act, n, v), ux = Math.cos(angle(act, n)), uy = Math.sin(angle(act, n));
      return `<text class="val" x="${f(x - ux * 15)}" y="${f(y - uy * 15 + 5)}" text-anchor="middle" font-size="14">${v}</text>`;
    })() : '';
    const labels = axes.map((a, i) => {
      const [x, y] = point(i, n, MAX), ux = Math.cos(angle(i, n)), uy = Math.sin(angle(i, n));
      const anchor = Math.abs(ux) < 0.3 ? 'middle' : ux > 0 ? 'start' : 'end';
      return `<text x="${f(x + ux * 12)}" y="${f(y + uy * 12 + (uy < -0.3 ? -2 : 4))}" text-anchor="${anchor}" font-size="11">${esc(a.name)}</text>`;
    }).join('');
    const cs = axes.map((a, i) => point(i, n, MAX)), xs = cs.map((c) => c[0]), ys = cs.map((c) => c[1]);   // fit the view to the shape and its labels
    const x0 = Math.min(...xs) - 80, x1 = Math.max(...xs) + 80, y0 = Math.min(...ys) - 28, y1 = Math.max(...ys) + 26;
    svg.setAttribute('viewBox', `${x0} ${y0} ${x1 - x0} ${y1 - y0}`);
    svg.classList.toggle('unrated', !rated);
    svg.innerHTML = rings + spokes + `<polygon class="shape" points="${poly((a) => values[a.id])}"/>` + dots + bubble + labels;
  }

  // Pointer handling: press a corner dot and drag it along its axis; it snaps to the nearest whole number 1-5. Pressing elsewhere does nothing.
  // getAxes() gives the current axes; onSet(axisIndex, value) is called for every change.
  function attach(svg, getAxes, onSet, redraw) {
    let drag = -1, grab = 0;
    svg.__active = -1;
    const toLocal = (e) => new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    const set = (e) => {
      const n = getAxes().length, p = toLocal(e), ux = Math.cos(angle(drag, n)), uy = Math.sin(angle(drag, n));
      onSet(drag, Math.max(MIN, Math.min(MAX, Math.round(((p.x * ux + p.y * uy - grab) / RADIUS) * MAX))));   // grab: where on the dot you pressed
    };
    svg.addEventListener('pointerdown', (e) => {
      const dot = e.target.closest && e.target.closest('[data-ax]');
      if (!dot) return;                                       // only the dots move
      drag = Number(dot.dataset.ax);
      const n = getAxes().length, ux = Math.cos(angle(drag, n)), uy = Math.sin(angle(drag, n)), p = toLocal(e);
      grab = (p.x - Number(dot.getAttribute('cx'))) * ux + (p.y - Number(dot.getAttribute('cy'))) * uy;   // pressing off-centre doesn't move it
      try { svg.setPointerCapture(e.pointerId); } catch (err) { /* no capture: moves still arrive over the svg */ }
      svg.__active = drag; e.preventDefault(); if (redraw) redraw();
    });
    svg.addEventListener('pointermove', (e) => { if (drag >= 0) set(e); });
    const end = () => { if (drag < 0) return; drag = -1; svg.__active = -1; if (redraw) redraw(); };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
  }

  const api = { draw, attach, RADIUS, MIN, MAX };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SongPolygon = api;
})(typeof self !== 'undefined' ? self : this);
