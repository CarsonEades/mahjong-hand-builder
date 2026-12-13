'use strict';
/* Pen, highlighter, eraser, and text labels. */

/* ================= Pen / highlighter ================= */
function startStroke(e, which) {
  const settings = toolSettings[which];
  const stroke = {
    uid: nextUid++, tool: which, color: settings.color,
    width: SIZES[which][settings.size], points: [],
  };
  const minDist = 1.5 / zoom;               // skip points closer than ~1.5 screen px
  const addPoint = ev => {
    const p = toSurface(ev.clientX, ev.clientY);
    const last = stroke.points[stroke.points.length - 1];
    if (last && Math.hypot(p.x - last[0], p.y - last[1]) < minDist) return false;
    stroke.points.push([Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10]);
    return true;
  };
  addPoint(e);
  strokes.push(stroke);
  selected.clear();
  render();
  const g = elements.get(stroke.uid);

  trackPointer(ev => {
    // Use coalesced events for smoother lines on fast moves.
    const samples = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev];
    let changed = false;
    for (const s of (samples.length ? samples : [ev])) changed = addPoint(s) || changed;
    if (changed) applyStrokeStyle(g, stroke);
  }, () => {
    commit();
  });
}

/* ================= Eraser ================= */
function distToSegment(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function strokeHit(s, x, y, radius) {
  const r = radius + s.width / 2;
  const b = strokeBounds(s);
  if (x < b.x - radius || x > b.x + b.w + radius || y < b.y - radius || y > b.y + b.h + radius) return false;
  const pts = s.points;
  if (pts.length === 1) return Math.hypot(x - pts[0][0], y - pts[0][1]) <= r;
  for (let i = 1; i < pts.length; i++) if (distToSegment(x, y, pts[i - 1], pts[i]) <= r) return true;
  return false;
}

function textHit(t, x, y, radius) {
  const b = textBounds(t);
  return x >= b.x - radius && x <= b.x + b.w + radius && y >= b.y - radius && y <= b.y + b.h + radius;
}

// Erase strokes and text labels touched at a surface point. Returns true if anything was removed.
function eraseAt(x, y) {
  const radius = ERASER_RADIUS / zoom;
  const before = strokes.length + texts.length;
  strokes = strokes.filter(s => !strokeHit(s, x, y, radius));
  texts = texts.filter(t => !textHit(t, x, y, radius));
  return strokes.length + texts.length !== before;
}

function startErase(e) {
  let last = toSurface(e.clientX, e.clientY);
  selected.clear();
  if (eraseAt(last.x, last.y)) render();
  trackPointer(ev => {
    const p = toSurface(ev.clientX, ev.clientY);
    // Sample along the movement so fast drags don't skip over thin strokes.
    const steps = Math.max(1, Math.ceil(Math.hypot(p.x - last.x, p.y - last.y) / (3 / zoom)));
    let changed = false;
    for (let i = 1; i <= steps; i++) {
      changed = eraseAt(last.x + (p.x - last.x) * i / steps, last.y + (p.y - last.y) * i / steps) || changed;
    }
    last = p;
    if (changed) render();
  }, () => commit());
}

/* ================= Text labels ================= */
let editingUid = null;        // uid of the text label being edited, or null
let editingIsNew = false;

function startNewText(e) {
  const p = toSurface(e.clientX, e.clientY);
  const s = toolSettings.text;
  const size = SIZES.text[s.size];
  // Put the click point roughly at the middle of the first line.
  const t = {
    uid: nextUid++, x: Math.max(0, snap(p.x - TEXT_PAD)),
    y: Math.max(0, snap(p.y - size * TEXT_LINE_HEIGHT / 2 - TEXT_PAD)),
    text: '', color: s.color, size,
  };
  texts.push(t);
  selected.clear();
  render();
  beginTextEdit(t, true);
}

function beginTextEdit(t, isNew = false) {
  finishTextEdit();
  const el = elements.get(t.uid);
  if (!el) return;
  editingUid = t.uid;
  editingIsNew = isNew;
  selected.clear();
  render();
  el.classList.add('editing');
  el.style.width = '';
  el.style.height = '';
  try { el.contentEditable = 'plaintext-only'; } catch (err) { el.contentEditable = 'true'; }
  if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
  el.focus();
  // Select existing text so typing replaces it; new labels just get a caret.
  const range = document.createRange();
  range.selectNodeContents(el);
  if (isNew) range.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

function endEditingElement() {
  const el = elements.get(editingUid);
  if (el) {
    el.contentEditable = 'false';
    el.classList.remove('editing');
    el.blur();
  }
  window.getSelection().removeAllRanges();
  return el;
}

// Finish editing: save the typed text, or remove the label if it's empty.
function finishTextEdit() {
  if (editingUid === null) return;
  const uid = editingUid;
  const el = endEditingElement();
  editingUid = null;
  const t = textByUid(uid);
  if (!t) { render(); return; }
  const value = el ? el.innerText.replace(/\r/g, '').replace(/\n+$/, '') : t.text;
  if (!value.trim()) texts = texts.filter(x => x.uid !== uid);
  else t.text = value;
  commit();
}

// Abandon the edit (used when the label is being deleted anyway).
function cancelTextEdit() {
  if (editingUid === null) return;
  endEditingElement();
  const uid = editingUid;
  editingUid = null;
  if (editingIsNew) texts = texts.filter(x => x.uid !== uid);
}

textLayerEl.addEventListener('keydown', e => {
  if (editingUid === null) return;
  if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Escape') {
    e.preventDefault();
    finishTextEdit();
  }
  e.stopPropagation();          // keep board shortcuts (Delete, V/P/H/E/T, Ctrl+Z) out of typing
});
textLayerEl.addEventListener('focusout', () => {
  // Defer so a click that moved focus elsewhere is processed first.
  setTimeout(() => {
    const el = elements.get(editingUid);
    if (editingUid !== null && el && document.activeElement !== el) finishTextEdit();
  }, 0);
});
