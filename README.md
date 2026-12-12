# Mahjong Hand Builder

A small web page for laying out riichi mahjong hands by hand. Drag tiles from the bank on the left onto a grid canvas and arrange them however you like.

**Live site:** https://carsoneades.github.io/mahjong-hand-builder/

## Controls

| Action | Result |
|---|---|
| Drag from bank to canvas | Place a tile (unlimited copies) |
| Drag a tile | Move it (snaps to the grid) |
| Drag on empty canvas | Box-select tiles; drag any selected tile to move the group |
| Click empty canvas / Esc | Deselect |
| Shift-click | Add/remove a tile from the selection |
| Double-click | Flip the tile face-down / face-up |
| Right-click | Rotate 90° counter-clockwise |
| Right-click + drag | Pan around the canvas |
| Middle-click | Delete the tile (or the whole selection if it's selected) |
| Drag tiles onto the bank / Delete key | Delete them |
| Ctrl + scroll, or − / + buttons | Zoom |

The toolbar also has a grid toggle, **Clear all**, **Export PNG** (named after the hand, e.g. `mahjong-hand-123m406p789s11555z.png`), and **Random hand** / **Random hand + draw**, which deal a sorted 13-tile hand (plus a drawn 14th tile set one grid space apart) from a full 136-tile set. The layout autosaves in your browser.

## Running locally

It's plain HTML/CSS/JS with no build step. Serve the folder with any static server (Export PNG needs one rather than `file://`):

```
python -m http.server 8000
```

Then open http://localhost:8000.
