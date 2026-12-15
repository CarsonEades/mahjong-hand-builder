# Mahjong Hand Builder

A small web page for laying out riichi mahjong hands by hand. Drag tiles from the bank on the left onto a grid canvas, arrange them however you like, and annotate them with freehand drawing and text.

**Live site:** https://carsoneades.github.io/mahjong-hand-builder/

## Controls

| Action | Result |
|---|---|
| Drag from bank to canvas | Place a tile (unlimited copies); the bank also has a plain tile back, after the red dragon |
| Click a bank tile | Place it in the next free spot from the top left |
| Drag an item | Move it (tiles snap to the grid) |
| Drag on empty canvas | Box-select; drag any selected item to move the group |
| Click an item | Select it (just that item) |
| Click empty canvas / Esc | Deselect |
| Shift-click | Add/remove an item from the selection |
| Double-click | Flip a tile face-down / face-up, or edit a text label |
| Right-click | Rotate a tile 90° counter-clockwise |
| Right-click + drag | Pan around the canvas (any tool) |
| Middle-click | Delete the item (or the whole selection if it's selected) |
| Drag items onto the bank / Delete key | Delete them |
| Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z) | Undo / redo |
| Ctrl + scroll, or − / + buttons | Zoom |

### Tools

| Tool | Key | Use |
|---|---|---|
| Select | V | Select, move and delete items (the default) |
| Pen | P | Freehand drawing |
| Highlighter | H | Wide, see-through strokes for marking tiles |
| Eraser | E | Drag over strokes and text labels to remove them |
| Text | T | Click to add a label; Enter finishes, Shift+Enter adds a line |

Pen, Highlighter and Text each remember their own colour and size (S / M / L). In Select mode, selecting strokes or text labels shows the same colour and size pickers, which restyle everything selected. Esc returns to Select.

The toolbar also has a grid toggle, a **Dark mode** toggle (follows your system setting until you choose; tiles and exports are unaffected), a **Background** colour picker (transparent by default; **None** switches back to transparent, and the colour is used in exports too), **Clear all**, **Undo / Redo**, **Export PNG** (named after the hand, e.g. `mahjong-hand-123m406p789s11555z.png`, and including drawings and text), and **Random hand** / **Random hand + draw**, which deal a sorted 13-tile hand (plus a drawn 14th tile set one grid space apart) from a full 136-tile set. The layout autosaves in your browser.

**Save as…** stores the current board (tiles, drawings, labels and background) under a name in this browser; pick a name from the **Saved boards** dropdown to load it (Ctrl+Z undoes a load), or **Delete** to remove it.

## Running locally

It's plain HTML/CSS/JS with no build step; the scripts live in `js/`. Serve the folder with any static server (Export PNG needs one rather than `file://`):

```
python -m http.server 8000
```

Then open http://localhost:8000.
