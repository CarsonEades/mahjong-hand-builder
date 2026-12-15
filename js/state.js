'use strict';
/* Persistence, undo/redo history, and rendering of every board item. */

/* ================= Persistence ================= */
function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      tiles, strokes, texts, grid: gridToggle.checked, zoom, toolSettings, bgColor,
    }));
  } catch (e) { /* storage unavailable: ignore */ }
}

const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);

// Validate saved board items and give each a fresh uid. Used by autosave and named saves.
function parseBoard(data) {
  const out = { tiles: [], strokes: [], texts: [] };
  if (Array.isArray(data.tiles)) {
    out.tiles = data.tiles.map(t => ({
      uid: nextUid++, id: String(t.id), x: num(t.x), y: num(t.y),
      rot: ((num(t.rot) % 4) + 4) % 4, flipped: !!t.flipped,
    }));
  }
  if (Array.isArray(data.strokes)) {
    out.strokes = data.strokes
      .filter(s => Array.isArray(s.points) && s.points.length)
      .map(s => ({
        uid: nextUid++, tool: s.tool === 'hl' ? 'hl' : 'pen', color: String(s.color || COLORS[0]),
        width: num(s.width, 4), points: s.points.map(p => [num(p[0]), num(p[1])]),
      }));
  }
  if (Array.isArray(data.texts)) {
    out.texts = data.texts
      .filter(t => typeof t.text === 'string' && t.text.length)
      .map(t => ({
        uid: nextUid++, x: num(t.x), y: num(t.y), text: t.text,
        color: String(t.color || COLORS[0]), size: num(t.size, 24),
      }));
  }
  return out;
}

function load() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!data) return;
    ({ tiles, strokes, texts } = parseBoard(data));
    if (typeof data.grid === 'boolean') gridToggle.checked = data.grid;
    if (typeof data.zoom === 'number') zoom = clampZoom(data.zoom);
    if (typeof data.bgColor === 'string' && /^#[0-9a-f]{6}$/i.test(data.bgColor)) bgColor = data.bgColor;
    if (data.toolSettings) {
      for (const k of Object.keys(toolSettings)) {
        const s = data.toolSettings[k];
        if (!s) continue;
        if (COLORS.includes(s.color)) toolSettings[k].color = s.color;
        if ([0, 1, 2].includes(s.size)) toolSettings[k].size = s.size;
      }
    }
  } catch (e) { /* corrupt data: start fresh */ }
}

/* ================= Undo / redo ================= */
// Every committed change pushes a snapshot of the board items. Zoom, grid and tool choice aren't included.
let undoStack = [];
let undoIndex = -1;
const snapshot = () => JSON.stringify({ tiles, strokes, texts });

function recordHistory() {
  const snap = snapshot();
  if (undoStack[undoIndex] === snap) return;
  undoStack = undoStack.slice(0, undoIndex + 1);
  undoStack.push(snap);
  if (undoStack.length > HISTORY_LIMIT + 1) undoStack.shift();
  undoIndex = undoStack.length - 1;
}

function restore(snap) {
  const data = JSON.parse(snap);
  tiles = data.tiles; strokes = data.strokes; texts = data.texts;
  render();
  save();
}

function undo() {
  if (undoIndex <= 0) return;
  finishTextEdit();
  undoIndex--;
  restore(undoStack[undoIndex]);
}

function redo() {
  if (undoIndex >= undoStack.length - 1) return;
  finishTextEdit();
  undoIndex++;
  restore(undoStack[undoIndex]);
}

// Apply a finished change: redraw, record an undo step, and autosave.
function commit() { render(); recordHistory(); save(); }

/* ================= Rendering ================= */
function applyTileStyle(el, t, zIndex) {
  const w = boxW(t), h = boxH(t);
  el.style.left = t.x + 'px';
  el.style.top = t.y + 'px';
  el.style.width = w + 'px';
  el.style.height = h + 'px';
  el.style.zIndex = zIndex;
  const img = el.firstChild;
  const src = t.flipped ? BACK_IMG : imgSrc(t.id);
  if (img.getAttribute('src') !== src) img.setAttribute('src', src);
  // Center the upright image in the (possibly swapped) box, then rotate CCW.
  img.style.left = (w - TILE_W) / 2 + 'px';
  img.style.top = (h - TILE_H) / 2 + 'px';
  img.style.transform = `rotate(${-90 * t.rot}deg)`;
  el.classList.toggle('selected', selected.has(t.uid));
}

// Smooth SVG path through the points (quadratic curves through midpoints).
function strokePath(points) {
  const f = n => Math.round(n * 10) / 10;
  if (points.length === 1) {
    const [x, y] = points[0];
    return `M${f(x)} ${f(y)} l0.01 0`;          // a dot (round caps make it visible)
  }
  let d = `M${f(points[0][0])} ${f(points[0][1])}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const mx = (x + points[i + 1][0]) / 2, my = (y + points[i + 1][1]) / 2;
    d += ` Q${f(x)} ${f(y)} ${f(mx)} ${f(my)}`;
  }
  const last = points[points.length - 1];
  return d + ` L${f(last[0])} ${f(last[1])}`;
}

function makeStrokeEl(s) {
  const g = document.createElementNS(SVG_NS, 'g');
  g.dataset.uid = s.uid;
  g.classList.add('stroke');
  const sel = document.createElementNS(SVG_NS, 'rect');
  sel.classList.add('sel-box');
  const vis = document.createElementNS(SVG_NS, 'path');
  vis.classList.add('stroke-vis');
  const hit = document.createElementNS(SVG_NS, 'path');
  hit.classList.add('stroke-hit');
  g.append(sel, vis, hit);
  return g;
}

function applyStrokeStyle(g, s) {
  const d = strokePath(s.points);
  const [sel, vis, hit] = g.children;
  vis.setAttribute('d', d);
  vis.setAttribute('stroke', s.color);
  vis.setAttribute('stroke-width', s.width);
  vis.setAttribute('stroke-opacity', s.tool === 'hl' ? HIGHLIGHT_OPACITY : 1);
  g.classList.toggle('highlight', s.tool === 'hl');
  hit.setAttribute('d', d);
  hit.setAttribute('stroke-width', Math.max(s.width + 8, 14));
  g.removeAttribute('transform');
  g.classList.toggle('selected', selected.has(s.uid));
  // Red box shown around a stroke while it is selected or being dragged.
  const b = strokeBounds(s);
  sel.setAttribute('x', b.x - 3); sel.setAttribute('y', b.y - 3);
  sel.setAttribute('width', b.w + 6); sel.setAttribute('height', b.h + 6);
}

function applyTextStyle(el, t) {
  el.style.left = t.x + 'px';
  el.style.top = t.y + 'px';
  el.style.color = t.color;
  el.style.font = textFont(t.size);
  el.style.lineHeight = TEXT_LINE_HEIGHT;
  el.style.padding = TEXT_PAD + 'px';
  if (editingUid !== t.uid) {
    if (el.textContent !== t.text) el.textContent = t.text;
    const b = textBounds(t);
    el.style.width = b.w + 'px';
    el.style.height = b.h + 'px';
  }
  el.classList.toggle('selected', selected.has(t.uid));
}

function render() {
  const alive = new Set();

  tiles.forEach((t, i) => {
    alive.add(t.uid);
    let el = elements.get(t.uid);
    if (!el) {
      el = document.createElement('div');
      el.className = 'tile';
      el.dataset.uid = t.uid;
      const img = document.createElement('img');
      img.alt = t.id;
      img.draggable = false;
      el.appendChild(img);
      surfaceEl.appendChild(el);
      elements.set(t.uid, el);
    }
    applyTileStyle(el, t, i + 1);
  });

  strokes.forEach(s => {
    alive.add(s.uid);
    let g = elements.get(s.uid);
    if (!g) { g = makeStrokeEl(s); elements.set(s.uid, g); }
    inkEl.appendChild(g);              // re-append keeps SVG paint order = array order
    applyStrokeStyle(g, s);
  });

  texts.forEach(t => {
    alive.add(t.uid);
    let el = elements.get(t.uid);
    if (!el) {
      el = document.createElement('div');
      el.className = 'text-item';
      el.dataset.uid = t.uid;
      el.spellcheck = false;
      textLayerEl.appendChild(el);
      elements.set(t.uid, el);
    }
    applyTextStyle(el, t);
  });

  for (const [uid, el] of elements) {
    if (!alive.has(uid)) { el.remove(); elements.delete(uid); }
  }
  for (const uid of selected) if (!alive.has(uid)) selected.delete(uid);
  sizeSurface();
  updateToolOptions();      // the colour/size pickers follow the selection in Select mode
}

// Let the surface grow past the viewport so items placed far out can be scrolled to.
function sizeSurface() {
  let maxX = 0, maxY = 0;
  for (const { kind, item } of allItems()) {
    const b = boundsOf(kind, item);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  // Logical size: a roomy minimum canvas (so there's always space to pan when zoomed),
  // grown to fit content plus margin, and at least enough to fill the visible board.
  const w = Math.max(MIN_CANVAS_W, maxX + 400, boardEl.clientWidth / zoom);
  const h = Math.max(MIN_CANVAS_H, maxY + 400, boardEl.clientHeight / zoom);
  surfaceEl.style.width = w + 'px';
  surfaceEl.style.height = h + 'px';
  surfaceEl.style.transform = `scale(${zoom})`;
  inkEl.setAttribute('width', w);
  inkEl.setAttribute('height', h);
  scalerEl.style.width = w * zoom + 'px';
  scalerEl.style.height = h * zoom + 'px';
}
