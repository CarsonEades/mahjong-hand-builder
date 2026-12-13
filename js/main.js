'use strict';
/* Start-up. */
buildBank();
buildToolOptions();
load();
applyGrid();
applyBackground();
zoomResetBtn.textContent = Math.round(zoom * 100) + '%';
render();
recordHistory();          // the loaded board is the first undo state
setTool('select');
