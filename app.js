'use strict';

/* ================= Config ================= */
const TILE_W = 48;           // displayed tile width (px)
const TILE_H = 78;           // displayed tile height (px)
const SNAP = 6;              // snap unit (px). TILE_W, TILE_H and their difference are all multiples of this,
                             // so upright and sideways tiles line up flush in a row.
const DRAG_THRESHOLD = 4;    // px of movement before a press becomes a drag
const IMG_DIR = 'Tile Images/';
const BACK_IMG = IMG_DIR + 'tileback.png';
const STORAGE_KEY = 'mahjong-hand-builder-v1';
const ZOOM_MIN = 0.5, ZOOM_MAX = 3, ZOOM_STEP = 1.25;
const MIN_CANVAS_W = 2400, MIN_CANVAS_H = 1600;   // logical canvas size before it grows to fit tiles

const SUITS = ['m', 'p', 's'];
// Bank layout per suit: 3x3 of 1-9 with the red five (0) beside the top row.
const SUIT_LAYOUT = [['1', '2', '3', '0'], ['4', '5', '6', null], ['7', '8', '9', null]];
const HONOR_LAYOUT = [['1z', '2z', '3z', '4z'], ['5z', '6z', '7z', null]];

/* ================= State ================= */
// Each tile: { uid, id, x, y, rot (0-3, each step 90° CCW), flipped }
let tiles = [];
let selected = new Set();     // uids
let nextUid = 1;
let zoom = 1;

const bankEl = document.getElementById('bank');
const boardEl = document.getElementById('board');
const surfaceEl = document.getElementById('surface');
const scalerEl = document.getElementById('scaler');
const gridToggle = document.getElementById('gridToggle');
const elements = new Map();   // uid -> DOM element

const imgSrc = id => IMG_DIR + id + '.png';
const snap = v => Math.round(v / SNAP) * SNAP;
const isSideways = t => t.rot % 2 === 1;
const boxW = t => (isSideways(t) ? TILE_H : TILE_W);
const boxH = t => (isSideways(t) ? TILE_W : TILE_H);

/* ================= Persistence ================= */
function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ tiles, grid: gridToggle.checked, zoom }));
  } catch (e) { /* storage unavailable: ignore */ }
}

function load() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!data) return;
    if (Array.isArray(data.tiles)) {
      tiles = data.tiles.map(t => ({
        uid: nextUid++, id: String(t.id), x: +t.x || 0, y: +t.y || 0,
        rot: ((+t.rot || 0) % 4 + 4) % 4, flipped: !!t.flipped,
      }));
    }
    if (typeof data.grid === 'boolean') gridToggle.checked = data.grid;
    if (typeof data.zoom === 'number') zoom = clampZoom(data.zoom);
  } catch (e) { /* corrupt data: start fresh */ }
}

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
  for (const [uid, el] of elements) {
    if (!alive.has(uid)) { el.remove(); elements.delete(uid); }
  }
  for (const uid of selected) if (!alive.has(uid)) selected.delete(uid);
  sizeSurface();
}

// Let the surface grow past the viewport so tiles placed far out can be scrolled to.
function sizeSurface() {
  let maxX = 0, maxY = 0;
  for (const t of tiles) {
    maxX = Math.max(maxX, t.x + boxW(t));
    maxY = Math.max(maxY, t.y + boxH(t));
  }
  // Logical size: a roomy minimum canvas (so there's always space to pan when zoomed),
  // grown to fit content plus margin, and at least enough to fill the visible board.
  const w = Math.max(MIN_CANVAS_W, maxX + 400, boardEl.clientWidth / zoom);
  const h = Math.max(MIN_CANVAS_H, maxY + 400, boardEl.clientHeight / zoom);
  surfaceEl.style.width = w + 'px';
  surfaceEl.style.height = h + 'px';
  surfaceEl.style.transform = `scale(${zoom})`;
  scalerEl.style.width = w * zoom + 'px';
  scalerEl.style.height = h * zoom + 'px';
}

function commit() { render(); save(); }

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
          cell.title = id;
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

/* ================= Geometry helpers ================= */
// Convert client coords to surface coords (accounts for board scroll and zoom).
function toSurface(clientX, clientY) {
  const r = surfaceEl.getBoundingClientRect();
  return { x: (clientX - r.left) / zoom, y: (clientY - r.top) / zoom };
}
function pointIn(el, clientX, clientY) {
  const r = el.getBoundingClientRect();
  return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
}
const tileByUid = uid => tiles.find(t => t.uid === uid);

/* ================= Interaction: drag from bank ================= */
function startBankDrag(e, id) {
  const cell = e.currentTarget;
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

  const move = ev => {
    if (!dragging) {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD) return;
      dragging = true;
      document.body.appendChild(ghost);
    }
    place(ev);
  };
  const up = ev => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    ghost.remove();
    if (ev.type !== 'pointerup') return;
    if (!dragging) { autoPlace(id); return; }      // plain click: place at next free spot
    if (pointIn(boardEl, ev.clientX, ev.clientY)) {
      const p = dropPos(ev);
      tiles.push({ uid: nextUid++, id, x: p.x, y: p.y, rot: 0, flipped: false });
      selected.clear();
      commit();
    }
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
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
  startBankDrag({ currentTarget: cell, clientX: e.clientX, clientY: e.clientY }, cell.dataset.id);
});

/* ================= Interaction: board tiles ================= */
function bringToFront(uids) {
  const moving = tiles.filter(t => uids.has(t.uid));
  tiles = tiles.filter(t => !uids.has(t.uid)).concat(moving);
}

function deleteTiles(uids) {
  tiles = tiles.filter(t => !uids.has(t.uid));
  for (const u of uids) selected.delete(u);
  commit();
}

function rotateTile(t) {
  // Keep the bottom-left corner fixed so a tile rotated in a row stays on the row's baseline.
  const bottom = t.y + boxH(t);
  t.rot = (t.rot + 1) % 4;
  t.y = Math.max(0, bottom - boxH(t));
}

function startTileDrag(e, tile) {
  const startX = e.clientX, startY = e.clientY;
  const shift = e.shiftKey;
  let dragging = false;

  // A selected tile drags the whole selection; an unselected one drags alone.
  const group = selected.has(tile.uid) ? new Set(selected) : new Set([tile.uid]);
  const origins = new Map();
  for (const u of group) { const t = tileByUid(u); origins.set(u, { x: t.x, y: t.y }); }
  // Allowed delta so no tile in the group goes into negative coordinates.
  let minDx = -Infinity, minDy = -Infinity;
  for (const o of origins.values()) { minDx = Math.max(minDx, -o.x); minDy = Math.max(minDy, -o.y); }

  const move = ev => {
    const dx = (ev.clientX - startX) / zoom, dy = (ev.clientY - startY) / zoom;
    if (!dragging) {
      if (Math.hypot(dx, dy) * zoom < DRAG_THRESHOLD) return;
      dragging = true;
      bringToFront(group);
      render();
      for (const u of group) elements.get(u).classList.add('dragging');
    }
    const sdx = Math.max(minDx, snap(dx)), sdy = Math.max(minDy, snap(dy));
    for (const u of group) {
      const t = tileByUid(u), o = origins.get(u);
      t.x = o.x + sdx; t.y = o.y + sdy;
      const el = elements.get(u);
      el.style.left = t.x + 'px';
      el.style.top = t.y + 'px';
    }
    bankEl.classList.toggle('drop-delete', pointIn(bankEl, ev.clientX, ev.clientY));
  };

  const up = ev => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    bankEl.classList.remove('drop-delete');
    for (const u of group) elements.get(u)?.classList.remove('dragging');

    if (!dragging) {
      // Plain click on a tile.
      if (shift) {
        if (selected.has(tile.uid)) selected.delete(tile.uid); else selected.add(tile.uid);
      } else if (!selected.has(tile.uid)) {
        selected.clear();
      }
      render();
      return;
    }
    if (ev.type === 'pointerup' && pointIn(bankEl, ev.clientX, ev.clientY)) {
      deleteTiles(group);
      return;
    }
    commit();
  };

  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

/* ================= Interaction: marquee selection ================= */
function startMarquee(e) {
  const start = toSurface(e.clientX, e.clientY);
  const additive = e.shiftKey;
  const base = additive ? new Set(selected) : new Set();
  let box = null;

  const move = ev => {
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
    for (const t of tiles) {
      if (t.x < x2 && t.x + boxW(t) > x1 && t.y < y2 && t.y + boxH(t) > y1) selected.add(t.uid);
    }
    for (const t of tiles) elements.get(t.uid).classList.toggle('selected', selected.has(t.uid));
  };

  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    if (box) box.remove();
    else if (!additive) selected.clear();   // plain click on empty space deselects
    render();
  };

  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

/* ================= Board event wiring ================= */
// Stop middle-click autoscroll on the board.
boardEl.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });

boardEl.addEventListener('pointerdown', e => {
  const el = e.target.closest('.tile');
  const tile = el && tileByUid(+el.dataset.uid);

  if (e.button === 1) {                       // middle click: delete (autoscroll is blocked in the mousedown handler)
    // Middle-clicking a selected tile deletes the whole selection; otherwise just that tile.
    if (tile) deleteTiles(selected.has(tile.uid) ? new Set(selected) : new Set([tile.uid]));
    return;
  }
  if (e.button === 2) {                       // right button: drag to pan, click to rotate
    startPanOrRotate(e, tile);
    return;
  }
  if (e.button !== 0) return;
  e.preventDefault();
  if (tile) startTileDrag(e, tile);
  else if (!e.target.closest('#marquee')) startMarquee(e);
});

// Right button held and dragged pans the board (anywhere, even over tiles).
// A right click without movement rotates the tile under it 90° counter-clockwise.
function startPanOrRotate(e, tile) {
  const startX = e.clientX, startY = e.clientY;
  const startLeft = boardEl.scrollLeft, startTop = boardEl.scrollTop;
  let panning = false;

  const move = ev => {
    const dx = ev.clientX - startX, dy = ev.clientY - startY;
    if (!panning) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      panning = true;
      boardEl.classList.add('panning');
    }
    boardEl.scrollLeft = startLeft - dx;
    boardEl.scrollTop = startTop - dy;
  };
  const up = ev => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    boardEl.classList.remove('panning');
    if (!panning && tile && ev.type === 'pointerup') {
      rotateTile(tile);
      commit();
    }
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

// Never show the browser's context menu on the board; rotate is handled on pointerup above.
boardEl.addEventListener('contextmenu', e => e.preventDefault());

// Double click: flip face/back.
boardEl.addEventListener('dblclick', e => {
  const el = e.target.closest('.tile');
  const tile = el && tileByUid(+el.dataset.uid);
  if (!tile) return;
  tile.flipped = !tile.flipped;
  commit();
});

// Middle-click on some browsers fires auxclick (e.g. paste on Linux): suppress it.
boardEl.addEventListener('auxclick', e => { if (e.button === 1) e.preventDefault(); });

// Delete / Backspace removes the selection; Escape deselects.
window.addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('input, textarea')) return;
  if ((e.key === 'Delete' || e.key === 'Backspace') && selected.size) {
    e.preventDefault();
    deleteTiles(new Set(selected));
  } else if (e.key === 'Escape' && selected.size) {
    selected.clear();
    render();
  }
});

/* ================= Zoom ================= */
function clampZoom(z) { return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)); }
const zoomResetBtn = document.getElementById('zoomReset');

// Set zoom, keeping the surface point under (clientX, clientY) fixed on screen.
function setZoom(z, clientX, clientY) {
  z = clampZoom(Math.round(z * 100) / 100);
  if (z === zoom) return;
  const br = boardEl.getBoundingClientRect();
  if (clientX === undefined) { clientX = br.left + boardEl.clientWidth / 2; clientY = br.top + boardEl.clientHeight / 2; }
  const anchor = toSurface(clientX, clientY);
  zoom = z;
  sizeSurface();
  boardEl.scrollLeft = anchor.x * zoom - (clientX - br.left);
  boardEl.scrollTop = anchor.y * zoom - (clientY - br.top);
  zoomResetBtn.textContent = Math.round(zoom * 100) + '%';
  save();
}

document.getElementById('zoomIn').addEventListener('click', () => setZoom(zoom * ZOOM_STEP));
document.getElementById('zoomOut').addEventListener('click', () => setZoom(zoom / ZOOM_STEP));
zoomResetBtn.addEventListener('click', () => setZoom(1));

// Ctrl/Cmd + wheel (and trackpad pinch) zooms around the cursor instead of zooming the page.
boardEl.addEventListener('wheel', e => {
  if (!e.ctrlKey && !e.metaKey) return;
  e.preventDefault();
  setZoom(zoom * Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
}, { passive: false });

window.addEventListener('resize', sizeSurface);

/* ================= Toolbar ================= */
function applyGrid() { boardEl.classList.toggle('show-grid', gridToggle.checked); }
gridToggle.addEventListener('change', () => { applyGrid(); save(); });

document.getElementById('clearBtn').addEventListener('click', () => {
  if (!tiles.length) return;
  if (!confirm('Remove all tiles from the board?')) return;
  tiles = [];
  selected.clear();
  commit();
});

// Tiles in reading order: rows top to bottom, left to right within a row.
// A tile joins the current row if it overlaps that row vertically (so sideways tiles stay in their row).
function tilesInReadingOrder() {
  const byTop = [...tiles].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows = [];
  for (const t of byTop) {
    const row = rows[rows.length - 1];
    if (row && t.y < row.bottom) {
      row.tiles.push(t);
      row.bottom = Math.max(row.bottom, t.y + boxH(t));
    } else {
      rows.push({ bottom: t.y + boxH(t), tiles: [t] });
    }
  }
  return rows.flatMap(r => r.tiles.sort((a, b) => a.x - b.x));
}

// Standard shorthand for up to the first 14 tiles, e.g. "123m406p11z".
// Consecutive tiles of the same suit share one suit letter; face-down tiles count as their face.
function handNotation(limit = 14) {
  let out = '', run = '', suit = '';
  for (const t of tilesInReadingOrder().slice(0, limit)) {
    const [num, s] = [t.id[0], t.id[1]];
    if (s !== suit && run) { out += run + suit; run = ''; }
    suit = s;
    run += num;
  }
  return out + (run ? run + suit : '');
}

/* ================= Random hands ================= */
// A full 136-tile set: 4 of each tile, with one of each suit's four 5s being the red five (0).
function buildWall() {
  const wall = [];
  for (const s of SUITS) {
    for (let n = 1; n <= 9; n++) {
      for (let k = 0; k < 4; k++) wall.push((n === 5 && k === 0 ? '0' : String(n)) + s);
    }
  }
  for (let n = 1; n <= 7; n++) for (let k = 0; k < 4; k++) wall.push(n + 'z');
  return wall;
}

function shuffle(arr) {
  const rand = new Uint32Array(arr.length);
  crypto.getRandomValues(rand);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rand[i] % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Sort key: suit order m, p, s, z; red five sits with the fives (just after the plain ones).
const SUIT_ORDER = { m: 0, p: 1, s: 2, z: 3 };
const tileSortKey = id => SUIT_ORDER[id[1]] * 100 + (id[0] === '0' ? 5.5 : +id[0]);

let lastGenerated = null;   // board snapshot right after the last generate, to skip the confirm
const boardSnapshot = () => JSON.stringify(tiles.map(t => [t.id, t.x, t.y, t.rot, t.flipped]));

function dealRandomHand(withDraw) {
  if (tiles.length && boardSnapshot() !== lastGenerated &&
      !confirm('Replace the tiles on the board with a random hand?')) return;
  const wall = shuffle(buildWall());
  const hand = wall.slice(0, 13).sort((a, b) => tileSortKey(a) - tileSortKey(b));
  const x0 = AUTO_MARGIN, y0 = AUTO_MARGIN;
  tiles = hand.map((id, i) => ({ uid: nextUid++, id, x: x0 + i * TILE_W, y: y0, rot: 0, flipped: false }));
  if (withDraw) {
    // The drawn tile sits one grid space (12px) to the right of the hand.
    tiles.push({ uid: nextUid++, id: wall[13], x: x0 + 13 * TILE_W + 12, y: y0, rot: 0, flipped: false });
  }
  selected.clear();
  commit();
  lastGenerated = boardSnapshot();
  boardEl.scrollLeft = 0;
  boardEl.scrollTop = 0;
}

document.getElementById('randomHandBtn').addEventListener('click', () => dealRandomHand(false));
document.getElementById('randomDrawBtn').addEventListener('click', () => dealRandomHand(true));

const imageCache = new Map();
function loadImage(src) {
  if (!imageCache.has(src)) {
    imageCache.set(src, new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Failed to load ' + src));
      img.src = src;
    }));
  }
  return imageCache.get(src);
}

document.getElementById('exportBtn').addEventListener('click', async () => {
  if (!tiles.length) { alert('The board is empty.'); return; }
  const PAD = 12, SCALE = 2;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const t of tiles) {
    minX = Math.min(minX, t.x); minY = Math.min(minY, t.y);
    maxX = Math.max(maxX, t.x + boxW(t)); maxY = Math.max(maxY, t.y + boxH(t));
  }
  const w = maxX - minX + PAD * 2, h = maxY - minY + PAD * 2;
  const canvas = document.createElement('canvas');
  canvas.width = w * SCALE;
  canvas.height = h * SCALE;
  const ctx = canvas.getContext('2d');
  ctx.scale(SCALE, SCALE);
  ctx.imageSmoothingQuality = 'high';
  try {
    for (const t of tiles) {
      const img = await loadImage(t.flipped ? BACK_IMG : imgSrc(t.id));
      const cx = t.x - minX + PAD + boxW(t) / 2;
      const cy = t.y - minY + PAD + boxH(t) / 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-Math.PI / 2 * t.rot);
      ctx.drawImage(img, -TILE_W / 2, -TILE_H / 2, TILE_W, TILE_H);
      ctx.restore();
    }
    const a = document.createElement('a');
    a.download = `mahjong-hand-${handNotation()}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
  } catch (err) {
    alert('Export failed. Open the page through a local web server (not as a file:// page).\n\n' + err.message);
  }
});

/* ================= Init ================= */
buildBank();
load();
applyGrid();
zoomResetBtn.textContent = Math.round(zoom * 100) + '%';
render();
