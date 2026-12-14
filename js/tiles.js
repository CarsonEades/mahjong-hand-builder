'use strict';
/* Tile bank, placing tiles, and operations shared by all board items. */

/* ================= Bank ================= */
function buildBank() {
  const groups = SUITS.map(s => SUIT_LAYOUT.map(row => row.map(n => (n ? n + s : null))));
  groups.push(HONOR_LAYOUT);
  for (const layout of groups) {
    const g = document.createElement('div');
    g.className = 'bank-group';
    for (const row of layout) {
      for (const id of row) {
        const cell = document.createElement('div');
        if (id) {
          cell.className = 'bank-tile';
          cell.dataset.id = id;
          cell.title = id === BACK_ID ? 'Tile back' : id;
          const img = document.createElement('img');
          img.src = imgSrc(id);
          img.alt = id;
          img.draggable = false;
          cell.appendChild(img);
        }
        g.appendChild(cell);
      }
    }
    bankEl.appendChild(g);
  }
}

/* ================= Drag from bank ================= */
function startBankDrag(cell, e) {
  const id = cell.dataset.id;
  const cr = cell.getBoundingClientRect();
  const offX = e.clientX - cr.left, offY = e.clientY - cr.top;
  const ghost = document.createElement('div');
  ghost.className = 'ghost';
  const img = document.createElement('img');
  img.src = imgSrc(id);
  ghost.appendChild(img);
  ghost.style.transform = `scale(${zoom})`;
  // Keep the grab point under the cursor at the board's zoom level.
  const gx = offX * zoom, gy = offY * zoom;
  const startX = e.clientX, startY = e.clientY;
  let dragging = false;

  // Snapped surface position for the tile's top-left corner, given the pointer.
  const dropPos = ev => {
    const p = toSurface(ev.clientX - gx, ev.clientY - gy);
    return { x: Math.max(0, snap(p.x)), y: Math.max(0, snap(p.y)) };
  };
  const place = ev => {
    if (pointIn(boardEl, ev.clientX, ev.clientY)) {
      // Over the board: show the ghost exactly where the tile will land (snapped).
      const p = dropPos(ev);
      const r = surfaceEl.getBoundingClientRect();
      ghost.style.left = (r.left + p.x * zoom) + 'px';
      ghost.style.top = (r.top + p.y * zoom) + 'px';
    } else {
      ghost.style.left = (ev.clientX - gx) + 'px';
      ghost.style.top = (ev.clientY - gy) + 'px';
    }
  };

  trackPointer(ev => {
    if (!dragging) {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD) return;
      dragging = true;
      document.body.appendChild(ghost);
    }
    place(ev);
  }, ev => {
    ghost.remove();
    if (ev.type !== 'pointerup') return;
    if (!dragging) { autoPlace(id); return; }      // plain click: place at next free spot
    if (pointIn(boardEl, ev.clientX, ev.clientY)) {
      const p = dropPos(ev);
      tiles.push({ uid: nextUid++, id, x: p.x, y: p.y, rot: 0, flipped: false });
      selected.clear();
      commit();
    }
  });
}

// Clicking a bank tile places it at the top left of the board; if that spot is taken,
// it goes just right of whatever is there, wrapping to a new row at the visible edge.
const AUTO_MARGIN = 12;
const AUTO_ROW_GAP = 12;
function autoPlace(id) {
  const rightLimit = Math.max(AUTO_MARGIN + TILE_W, boardEl.clientWidth / zoom - AUTO_MARGIN);
  let x = AUTO_MARGIN, y = AUTO_MARGIN;
  for (let guard = 0; guard < 10000; guard++) {
    const hit = tiles.find(t =>
      t.x < x + TILE_W && t.x + boxW(t) > x && t.y < y + TILE_H && t.y + boxH(t) > y);
    if (!hit) break;
    x = Math.ceil((hit.x + boxW(hit)) / SNAP) * SNAP;
    if (x + TILE_W > rightLimit) { x = AUTO_MARGIN; y += TILE_H + AUTO_ROW_GAP; }
  }
  tiles.push({ uid: nextUid++, id, x, y, rot: 0, flipped: false });
  selected.clear();
  commit();
}

bankEl.addEventListener('pointerdown', e => {
  const cell = e.target.closest('.bank-tile');
  if (!cell || e.button !== 0) return;
  e.preventDefault();
  finishTextEdit();
  startBankDrag(cell, e);
});

/* ================= Item operations ================= */
// Move the given items to the end of their arrays so they paint on top.
function bringToFront(uids) {
  const front = arr => arr.filter(x => !uids.has(x.uid)).concat(arr.filter(x => uids.has(x.uid)));
  tiles = front(tiles);
  strokes = front(strokes);
  texts = front(texts);
}

function deleteItems(uids) {
  if (editingUid !== null && uids.has(editingUid)) cancelTextEdit();
  tiles = tiles.filter(t => !uids.has(t.uid));
  strokes = strokes.filter(s => !uids.has(s.uid));
  texts = texts.filter(t => !uids.has(t.uid));
  for (const u of uids) selected.delete(u);
  commit();
}

function rotateTile(t) {
  // Keep the bottom-left corner fixed so a tile rotated in a row stays on the row's baseline.
  const bottom = t.y + boxH(t);
  t.rot = (t.rot + 1) % 4;
  t.y = Math.max(0, bottom - boxH(t));
}

// Shift an item by (dx, dy) relative to a saved origin.
function moveItem(kind, item, origin, dx, dy) {
  if (kind === 'stroke') {
    item.points = origin.points.map(([x, y]) => [x + dx, y + dy]);
  } else {
    item.x = origin.x + dx;
    item.y = origin.y + dy;
  }
}
