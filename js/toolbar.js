'use strict';
/* Zoom, grid toggle, Clear all, random hands, hand notation, and PNG export. */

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

/* ================= Grid, clear, undo buttons ================= */
function applyGrid() { boardEl.classList.toggle('show-grid', gridToggle.checked); }
gridToggle.addEventListener('change', () => { applyGrid(); save(); });

document.getElementById('clearBtn').addEventListener('click', () => {
  finishTextEdit();
  if (boardIsEmpty()) return;
  if (!confirm('Remove everything from the board? (You can undo this with Ctrl+Z.)')) return;
  tiles = []; strokes = []; texts = [];
  selected.clear();
  commit();
});

/* ================= Dark mode ================= */
// The page theme is set before first paint by a small script in index.html; this keeps the toggle in step.
const darkToggle = document.getElementById('darkToggle');
darkToggle.checked = document.body.classList.contains('dark');
darkToggle.addEventListener('change', () => {
  document.body.classList.toggle('dark', darkToggle.checked);
  try { localStorage.setItem(THEME_KEY, darkToggle.checked ? 'dark' : 'light'); } catch (e) { /* ignore */ }
});
// Until the user picks a theme, follow changes to the system setting.
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => {
  let saved = null;
  try { saved = localStorage.getItem(THEME_KEY); } catch (err) { /* ignore */ }
  if (saved) return;
  document.body.classList.toggle('dark', e.matches);
  darkToggle.checked = e.matches;
});

/* ================= Background colour ================= */
// null = transparent: the board shows plain white and exports have no background.
const bgInput = document.getElementById('bgColor');
const bgSwatch = document.getElementById('bgSwatch');
const bgNoneBtn = document.getElementById('bgNone');

function applyBackground() {
  surfaceEl.style.backgroundColor = bgColor || '';
  bgSwatch.classList.toggle('transparent', !bgColor);
  bgSwatch.style.setProperty('--bg', bgColor || 'transparent');
  if (bgColor) bgInput.value = bgColor;
  bgNoneBtn.classList.toggle('active', !bgColor);
}

bgInput.addEventListener('input', () => { bgColor = bgInput.value; applyBackground(); });
bgInput.addEventListener('change', () => { bgColor = bgInput.value; applyBackground(); save(); });
bgNoneBtn.addEventListener('click', () => { bgColor = null; applyBackground(); save(); });

/* ================= Named saves ================= */
// Boards saved under a name in this browser, picked from a dropdown. Loading replaces the board and can be undone.
const savedSelect = document.getElementById('savedSelect');
const deleteSaveBtn = document.getElementById('deleteSaveBtn');

function readSaves() {
  try {
    const data = JSON.parse(localStorage.getItem(SAVES_KEY) || '{}');
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch (e) { return {}; }
}

function writeSaves(saves) {
  try { localStorage.setItem(SAVES_KEY, JSON.stringify(saves)); return true; }
  catch (e) { alert('Could not save: browser storage is full or unavailable.'); return false; }
}

function refreshSaves(current = savedSelect.value) {
  const names = Object.keys(readSaves()).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  savedSelect.length = 1;                      // keep the placeholder option
  for (const name of names) savedSelect.add(new Option(name, name));
  savedSelect.value = names.includes(current) ? current : '';
  deleteSaveBtn.disabled = !savedSelect.value;
}

document.getElementById('saveBtn').addEventListener('click', () => {
  finishTextEdit();
  const input = prompt('Name this board:', savedSelect.value || handNotation() || '');
  const name = input && input.trim();
  if (!name) return;
  const saves = readSaves();
  if (saves[name] && !confirm(`Replace the saved board "${name}"?`)) return;
  saves[name] = { tiles, strokes, texts, bgColor, savedAt: Date.now() };
  if (writeSaves(saves)) refreshSaves(name);
});

savedSelect.addEventListener('change', () => {
  const name = savedSelect.value;
  deleteSaveBtn.disabled = !name;
  if (!name) return;
  const data = readSaves()[name];
  if (!data) { refreshSaves(''); return; }
  finishTextEdit();
  ({ tiles, strokes, texts } = parseBoard(data));
  bgColor = typeof data.bgColor === 'string' && /^#[0-9a-f]{6}$/i.test(data.bgColor) ? data.bgColor : null;
  applyBackground();
  selected.clear();
  commit();
  boardEl.scrollLeft = 0;
  boardEl.scrollTop = 0;
  savedSelect.blur();                          // so keyboard shortcuts go back to the board
});

deleteSaveBtn.addEventListener('click', () => {
  const name = savedSelect.value;
  if (!name || !confirm(`Delete the saved board "${name}"? This can't be undone.`)) return;
  const saves = readSaves();
  delete saves[name];
  if (writeSaves(saves)) refreshSaves('');
});

refreshSaves();

document.getElementById('undoBtn').addEventListener('click', undo);
document.getElementById('redoBtn').addEventListener('click', redo);

/* ================= Hand notation ================= */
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
  // Plain tile backs have no face, so they're left out of the notation.
  for (const t of tilesInReadingOrder().filter(t => t.id !== BACK_ID).slice(0, limit)) {
    const [n, s] = [t.id[0], t.id[1]];
    if (s !== suit && run) { out += run + suit; run = ''; }
    suit = s;
    run += n;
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

function dealRandomHand(withDraw) {
  finishTextEdit();
  if (!boardIsEmpty() && snapshot() !== lastGenerated &&
      !confirm('Replace everything on the board with a random hand? (You can undo this with Ctrl+Z.)')) return;
  const wall = shuffle(buildWall());
  const hand = wall.slice(0, 13).sort((a, b) => tileSortKey(a) - tileSortKey(b));
  const x0 = AUTO_MARGIN, y0 = AUTO_MARGIN;
  tiles = hand.map((id, i) => ({ uid: nextUid++, id, x: x0 + i * TILE_W, y: y0, rot: 0, flipped: false }));
  if (withDraw) {
    // The drawn tile sits one grid space (12px) to the right of the hand.
    tiles.push({ uid: nextUid++, id: wall[13], x: x0 + 13 * TILE_W + 12, y: y0, rot: 0, flipped: false });
  }
  strokes = [];
  texts = [];
  selected.clear();
  commit();
  lastGenerated = snapshot();
  boardEl.scrollLeft = 0;
  boardEl.scrollTop = 0;
}

document.getElementById('randomHandBtn').addEventListener('click', () => dealRandomHand(false));
document.getElementById('randomDrawBtn').addEventListener('click', () => dealRandomHand(true));

/* ================= Export PNG ================= */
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

// Draw the whole board (tiles, then strokes, then text) onto a canvas, cropped to the content.
async function renderBoardImage(scale = 2) {
  const PAD = 12;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const { kind, item } of allItems()) {
    const b = boundsOf(kind, item);
    minX = Math.min(minX, b.x); minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w); maxY = Math.max(maxY, b.y + b.h);
  }
  const w = maxX - minX + PAD * 2, h = maxY - minY + PAD * 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  const ctx = canvas.getContext('2d');
  if (bgColor) {                      // otherwise the PNG keeps a transparent background
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.scale(scale, scale);
  ctx.translate(PAD - minX, PAD - minY);
  ctx.imageSmoothingQuality = 'high';

  for (const t of tiles) {
    const img = await loadImage(t.flipped ? BACK_IMG : imgSrc(t.id));
    ctx.save();
    ctx.translate(t.x + boxW(t) / 2, t.y + boxH(t) / 2);
    ctx.rotate(-Math.PI / 2 * t.rot);
    ctx.drawImage(img, -TILE_W / 2, -TILE_H / 2, TILE_W, TILE_H);
    ctx.restore();
  }

  for (const s of strokes) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width;
    if (s.tool === 'hl') {
      ctx.globalAlpha = HIGHLIGHT_OPACITY;
      ctx.globalCompositeOperation = 'multiply';
    }
    ctx.stroke(new Path2D(strokePath(s.points)));
    ctx.restore();
  }

  ctx.textBaseline = 'top';
  for (const t of texts) {
    ctx.font = textFont(t.size);
    ctx.fillStyle = t.color;
    const lineH = t.size * TEXT_LINE_HEIGHT;
    // Center each line within its line box, like CSS line-height does.
    const offset = (lineH - t.size) / 2;
    t.text.split('\n').forEach((line, i) => {
      ctx.fillText(line, t.x + TEXT_PAD, t.y + TEXT_PAD + i * lineH + offset);
    });
  }
  return canvas;
}

document.getElementById('exportBtn').addEventListener('click', async () => {
  finishTextEdit();
  if (boardIsEmpty()) { alert('The board is empty.'); return; }
  try {
    const canvas = await renderBoardImage();
    const notation = handNotation();
    const a = document.createElement('a');
    a.download = notation ? `mahjong-hand-${notation}.png` : 'mahjong-hand.png';
    a.href = canvas.toDataURL('image/png');
    a.click();
  } catch (err) {
    alert('Export failed. Open the page through a local web server (not as a file:// page).\n\n' + err.message);
  }
});
