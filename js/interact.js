'use strict';
/* Board mouse/keyboard handling: tool modes, selecting and moving items, marquee, panning. */

/* ================= Tools ================= */
const TOOL_KEYS = { v: 'select', p: 'pen', h: 'hl', e: 'eraser', t: 'text' };

function setTool(name) {
  finishTextEdit();
  tool = name;
  for (const b of document.querySelectorAll('[data-tool]')) b.classList.toggle('active', b.dataset.tool === name);
  boardEl.dataset.tool = name;
  if (name !== 'select' && selected.size) { selected.clear(); render(); }
  updateToolOptions();
}

// Strokes and text labels the colour/size pickers act on in Select mode:
// the label being edited, or else the selected strokes and labels (tiles are ignored).
function styleTargets() {
  if (editingUid !== null) {
    const t = textByUid(editingUid);
    return t ? [{ kind: 'text', item: t }] : [];
  }
  if (tool !== 'select') return [];
  return [...selected].map(itemByUid).filter(m => m && m.kind !== 'tile');
}

// Size step (0-2) of a stroke or label, or -1 if it doesn't match one of the presets.
const sizeIndexOf = ({ kind, item }) =>
  kind === 'text' ? SIZES.text.indexOf(item.size) : SIZES[item.tool].indexOf(item.width);

// The pickers show for the drawing tools (their settings for the next stroke/label),
// and in Select mode whenever strokes or labels are selected (their current colour and size).
function updateToolOptions() {
  const opts = document.getElementById('toolOptions');
  if (!opts) return;
  let color = null, size = null;
  const targets = styleTargets();
  if (tool === 'select' || editingUid !== null && !toolSettings[tool]) {
    if (!targets.length) { opts.hidden = true; return; }
    // Highlight a colour/size only when every target shares it.
    const colors = new Set(targets.map(m => m.item.color));
    const sizes = new Set(targets.map(sizeIndexOf));
    color = colors.size === 1 ? [...colors][0] : null;
    size = sizes.size === 1 ? [...sizes][0] : null;
  } else {
    const s = toolSettings[tool];
    if (!s) { opts.hidden = true; return; }
    color = s.color;
    size = s.size;
  }
  opts.hidden = false;
  for (const b of opts.querySelectorAll('[data-color]')) b.classList.toggle('active', b.dataset.color === color);
  for (const b of opts.querySelectorAll('[data-size]')) b.classList.toggle('active', +b.dataset.size === size);
}

function applyStyleToTargets(targets, { color, size }) {
  for (const { kind, item } of targets) {
    if (color !== undefined) item.color = color;
    if (size !== undefined) {
      if (kind === 'text') item.size = SIZES.text[size];
      else item.width = SIZES[item.tool][size];
    }
  }
}

function pickStyle(change) {
  const targets = styleTargets();
  if (toolSettings[tool] && tool !== 'select') {
    // Drawing tool: remember the choice for the next stroke/label.
    if (change.color !== undefined) toolSettings[tool].color = change.color;
    if (change.size !== undefined) toolSettings[tool].size = change.size;
  }
  if (targets.length) {
    applyStyleToTargets(targets, change);
    // A label being edited is committed when editing finishes; a selection changes now (one undo step).
    if (editingUid !== null) render(); else commit();
  }
  updateToolOptions();
  save();
}

function buildToolOptions() {
  const colorsEl = document.getElementById('colorSwatches');
  for (const c of COLORS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.dataset.color = c;
    b.style.setProperty('--swatch', c);
    b.title = 'Colour';
    b.addEventListener('click', () => pickStyle({ color: c }));
    colorsEl.appendChild(b);
  }
  for (const b of document.querySelectorAll('[data-size]')) {
    b.addEventListener('click', () => pickStyle({ size: +b.dataset.size }));
  }
  for (const b of document.querySelectorAll('[data-tool]')) b.addEventListener('click', () => setTool(b.dataset.tool));
  // Keep focus (and an open text edit) when clicking colour/size buttons.
  document.getElementById('toolOptions').addEventListener('pointerdown', e => e.preventDefault());
}

/* ================= Select mode: dragging items ================= */
function startItemDrag(e, uid) {
  const startX = e.clientX, startY = e.clientY;
  const shift = e.shiftKey;
  let dragging = false;

  // A selected item drags the whole selection; an unselected one drags alone.
  const group = selected.has(uid) ? new Set(selected) : new Set([uid]);
  const members = [...group].map(u => itemByUid(u)).filter(Boolean);
  const origins = new Map(members.map(({ item }) =>
    [item.uid, item.points ? { points: item.points.map(p => [...p]) } : { x: item.x, y: item.y }]));
  // Tiles keep snapping, so when tiles are involved the whole group moves in snap steps.
  const hasTile = members.some(m => m.kind === 'tile');
  // Don't let anything move past the top/left edge.
  let minDx = -Infinity, minDy = -Infinity;
  for (const { kind, item } of members) {
    const b = boundsOf(kind, item);
    minDx = Math.max(minDx, -Math.max(0, b.x));
    minDy = Math.max(minDy, -Math.max(0, b.y));
  }

  trackPointer(ev => {
    const dx = (ev.clientX - startX) / zoom, dy = (ev.clientY - startY) / zoom;
    if (!dragging) {
      if (Math.hypot(dx, dy) * zoom < DRAG_THRESHOLD) return;
      dragging = true;
      bringToFront(group);
      render();
      for (const u of group) elements.get(u)?.classList.add('dragging');
    }
    const mx = Math.max(minDx, hasTile ? snap(dx) : dx);
    const my = Math.max(minDy, hasTile ? snap(dy) : dy);
    for (const { kind, item } of members) {
      const o = origins.get(item.uid);
      if (kind === 'stroke') {
        // Cheap live preview; points are updated on release.
        elements.get(item.uid).setAttribute('transform', `translate(${mx} ${my})`);
        item.__dx = mx; item.__dy = my;
      } else {
        moveItem(kind, item, o, mx, my);
        const el = elements.get(item.uid);
        el.style.left = item.x + 'px';
        el.style.top = item.y + 'px';
      }
    }
    bankEl.classList.toggle('drop-delete', pointIn(bankEl, ev.clientX, ev.clientY));
  }, ev => {
    bankEl.classList.remove('drop-delete');
    for (const u of group) elements.get(u)?.classList.remove('dragging');
    for (const { kind, item } of members) {
      if (kind === 'stroke' && item.__dx !== undefined) {
        moveItem(kind, item, origins.get(item.uid), item.__dx, item.__dy);
        delete item.__dx; delete item.__dy;
      }
    }

    if (!dragging) {
      // Plain click selects just this item; Shift-click adds it to or removes it from the selection.
      if (shift) {
        if (selected.has(uid)) selected.delete(uid); else selected.add(uid);
      } else {
        selected = new Set([uid]);
      }
      render();
      return;
    }
    if (ev.type === 'pointerup' && pointIn(bankEl, ev.clientX, ev.clientY)) {
      deleteItems(group);
      return;
    }
    commit();
  });
}

/* ================= Select mode: marquee ================= */
function startMarquee(e) {
  const start = toSurface(e.clientX, e.clientY);
  const additive = e.shiftKey;
  const base = additive ? new Set(selected) : new Set();
  let box = null;

  trackPointer(ev => {
    const p = toSurface(ev.clientX, ev.clientY);
    if (!box) {
      if (Math.hypot(p.x - start.x, p.y - start.y) * zoom < DRAG_THRESHOLD) return;
      box = document.createElement('div');
      box.id = 'marquee';
      surfaceEl.appendChild(box);
    }
    const x1 = Math.min(start.x, p.x), y1 = Math.min(start.y, p.y);
    const x2 = Math.max(start.x, p.x), y2 = Math.max(start.y, p.y);
    Object.assign(box.style, { left: x1 + 'px', top: y1 + 'px', width: (x2 - x1) + 'px', height: (y2 - y1) + 'px' });
    selected = new Set(base);
    for (const { kind, item } of allItems()) {
      const b = boundsOf(kind, item);
      if (b.x < x2 && b.x + b.w > x1 && b.y < y2 && b.y + b.h > y1) selected.add(item.uid);
    }
    render();
  }, () => {
    if (box) box.remove();
    else if (!additive) selected.clear();   // plain click on empty space deselects
    render();
  });
}

/* ================= Right button: pan, or rotate a tile ================= */
// Held and dragged pans the board (anywhere, in any tool). A click without movement rotates the tile under it.
function startPanOrRotate(e, tile) {
  const startX = e.clientX, startY = e.clientY;
  const startLeft = boardEl.scrollLeft, startTop = boardEl.scrollTop;
  let panning = false;

  trackPointer(ev => {
    const dx = ev.clientX - startX, dy = ev.clientY - startY;
    if (!panning) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      panning = true;
      boardEl.classList.add('panning');
    }
    boardEl.scrollLeft = startLeft - dx;
    boardEl.scrollTop = startTop - dy;
  }, ev => {
    boardEl.classList.remove('panning');
    if (!panning && tile && ev.type === 'pointerup') {
      rotateTile(tile);
      commit();
    }
  });
}

/* ================= Board event wiring ================= */
// Which board item (if any) a DOM event target belongs to.
function itemFromTarget(target) {
  const el = target.closest && target.closest('.tile, .stroke, .text-item');
  if (!el) return null;
  return itemByUid(+el.dataset.uid);
}

// Stop middle-click autoscroll on the board.
boardEl.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });

boardEl.addEventListener('pointerdown', e => {
  const hit = itemFromTarget(e.target);

  // Clicks inside the label being edited belong to the text box.
  if (editingUid !== null && hit && hit.item.uid === editingUid) return;

  if (e.button === 1) {                       // middle click: delete (any tool)
    if (hit) {
      const uid = hit.item.uid;
      deleteItems(selected.has(uid) ? new Set(selected) : new Set([uid]));
    }
    return;
  }
  if (e.button === 2) {                       // right button: drag to pan, click to rotate a tile
    startPanOrRotate(e, hit && hit.kind === 'tile' ? hit.item : null);
    return;
  }
  if (e.button !== 0) return;
  e.preventDefault();

  // Clicking away from a label being edited just finishes the edit.
  if (editingUid !== null) { finishTextEdit(); return; }

  switch (tool) {
    case 'pen':
    case 'hl':
      startStroke(e, tool);
      break;
    case 'eraser':
      startErase(e);
      break;
    case 'text':
      if (hit && hit.kind === 'text') beginTextEdit(hit.item);
      else startNewText(e);
      break;
    default:
      if (hit) startItemDrag(e, hit.item.uid);
      else if (!e.target.closest('#marquee')) startMarquee(e);
  }
});

// Never show the browser's context menu on the board; rotate is handled on pointerup above.
boardEl.addEventListener('contextmenu', e => e.preventDefault());

// Double click (select tool): flip a tile, or edit a text label.
boardEl.addEventListener('dblclick', e => {
  if (tool !== 'select') return;
  const hit = itemFromTarget(e.target);
  if (!hit) return;
  if (hit.kind === 'tile') {
    if (hit.item.id === BACK_ID) return;     // a plain back has no face to flip to
    hit.item.flipped = !hit.item.flipped;
    commit();
  } else if (hit.kind === 'text') {
    beginTextEdit(hit.item);
  }
});

// Middle-click on some browsers fires auxclick (e.g. paste on Linux): suppress it.
boardEl.addEventListener('auxclick', e => { if (e.button === 1) e.preventDefault(); });

/* ================= Keyboard ================= */
window.addEventListener('keydown', e => {
  if (editingUid !== null) return;
  if (e.target.closest && e.target.closest('input, textarea, [contenteditable="true"], [contenteditable="plaintext-only"]')) return;
  const key = e.key.toLowerCase();
  const mod = e.ctrlKey || e.metaKey;

  if (mod && key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
  if (mod && (key === 'y' || (key === 'z' && e.shiftKey))) { e.preventDefault(); redo(); return; }
  if (mod || e.altKey) return;

  if ((e.key === 'Delete' || e.key === 'Backspace') && selected.size) {
    e.preventDefault();
    deleteItems(new Set(selected));
  } else if (e.key === 'Escape') {
    if (tool !== 'select') setTool('select');
    else if (selected.size) { selected.clear(); render(); }
  } else if (TOOL_KEYS[key]) {
    setTool(TOOL_KEYS[key]);
  }
});
