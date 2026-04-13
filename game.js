const state = {
  game: null,
  rooms: new Map(),
  roomOrder: [],
  room: null,
  currentViewIndex: 0,
  inventory: new Set(),
  clues: new Set(),
  puzzleSolved: new Set(),
  flags: new Set(),
};

const els = {
  app: document.getElementById('app'),
  title: document.getElementById('game-title'),
  roomTitle: document.getElementById('room-title'),
  viewLabel: document.getElementById('view-label'),
  statusLabel: document.getElementById('status-label'),
  wallImage: document.getElementById('wall-image'),
  objectLayer: document.getElementById('object-layer'),
  inventoryList: document.getElementById('inventory-list'),
  clueList: document.getElementById('clue-list'),
  puzzlePanel: document.getElementById('puzzle-panel'),
  message: document.getElementById('message')
};

const WALL_ORDER = ['north', 'east', 'south', 'west'];

init().catch((err) => {
  console.error(err);
  setStatus('Failed to load game');
  showMessage('Could not load game files. Run this through a local server or GitHub Pages.');
});

async function init() {
  const game = await fetchJson('content/game.json');
  state.game = game;
  els.title.textContent = game.title || 'Escape Room';

  for (const roomPath of game.rooms) {
    const rawRoom = await fetchJson(roomPath);
    const room = normalizeRoom(rawRoom, roomPath);
    state.rooms.set(room.id, room);
    state.roomOrder.push(room.id);
  }

  const startRoom = state.rooms.get(game.startRoom) || state.rooms.get(state.roomOrder[0]);
  if (!startRoom) throw new Error('No rooms found.');

  bindEvents();
  loadRoom(startRoom.id);
  showMessage(game.startMessage || 'Explore the room.');
}

function bindEvents() {
  document.getElementById('look-left').addEventListener('click', () => rotateView(-1));
  document.getElementById('look-right').addEventListener('click', () => rotateView(1));
  document.getElementById('panel-left-hit').addEventListener('mouseenter', () => openPanel('left'));
  document.getElementById('panel-right-hit').addEventListener('mouseenter', () => openPanel('right'));
  document.getElementById('panel-left-hit').addEventListener('click', () => openPanel('left'));
  document.getElementById('panel-right-hit').addEventListener('click', () => openPanel('right'));
  document.getElementById('left-panel').addEventListener('mouseleave', () => closePanel('left'));
  document.getElementById('right-panel').addEventListener('mouseleave', () => closePanel('right'));
  document.querySelectorAll('.panel-close').forEach((btn) => {
    btn.addEventListener('click', () => closePanel(btn.dataset.close.replace('-panel', '')));
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') rotateView(-1);
    if (event.key === 'ArrowRight') rotateView(1);
  });
}

function loadRoom(roomId, preferredViewId = null) {
  const room = state.rooms.get(roomId);
  if (!room) {
    showMessage(`Missing room: ${roomId}`);
    return;
  }
  state.room = room;
  state.currentViewIndex = 0;
  if (preferredViewId) {
    const idx = room.views.findIndex((view) => view.id === preferredViewId);
    if (idx >= 0) state.currentViewIndex = idx;
  }
  els.roomTitle.textContent = room.name;
  els.puzzlePanel.className = 'puzzle-panel empty';
  els.puzzlePanel.textContent = 'Select something interactive.';
  render();
}

function rotateView(delta) {
  const views = state.room.views;
  state.currentViewIndex = (state.currentViewIndex + delta + views.length) % views.length;
  render();
}

function currentView() {
  return state.room.views[state.currentViewIndex];
}

function render() {
  const view = currentView();
  els.wallImage.src = resolvePath(view.image);
  els.wallImage.alt = `${state.room.name} - ${view.label}`;
  els.viewLabel.textContent = view.label;
  renderObjects(view.id);
  renderInventory();
  renderClues();
  renderPuzzlePanel();
  setStatus('Explore the room');
  els.app.classList.remove('loading');
}

function renderObjects(viewId) {
  els.objectLayer.innerHTML = '';
  const objects = state.room.objects.filter((obj) => obj.viewId === viewId && isVisible(obj));
  for (const obj of objects) {
    const btn = document.createElement('button');
    btn.className = 'scene-object';
    btn.setAttribute('aria-label', obj.label || obj.id);
    btn.style.left = `${obj.bounds.x}%`;
    btn.style.top = `${obj.bounds.y}%`;
    btn.style.width = `${obj.bounds.width}%`;
    btn.style.height = `${obj.bounds.height}%`;

    const img = document.createElement('img');
    img.src = resolvePath(resolveObjectAsset(obj));
    img.alt = obj.label || obj.id;
    btn.appendChild(img);
    btn.addEventListener('click', () => interact(obj));
    els.objectLayer.appendChild(btn);
  }
}

function resolveObjectAsset(obj) {
  if (!obj.assetStates) return obj.asset;
  if (obj.assetStates.open && obj.meta?.state?.open) return obj.assetStates.open;
  if (obj.assetStates.solved && isSolvedObject(obj)) return obj.assetStates.solved;
  if (obj.assetStates.locked && obj.meta?.state?.locked && !(obj.requires || []).every(checkCondition)) return obj.assetStates.locked;
  return obj.assetStates.default || obj.asset;
}

function isVisible(obj) {
  if (obj.once && wasUsed(obj.id)) return false;
  if (!obj.visibleIf || obj.visibleIf.length === 0) return true;
  return obj.visibleIf.every(checkCondition);
}

function interact(obj) {
  openPanel('right');

  if (obj.type === 'collectible') {
    if (state.inventory.has(obj.givesItem)) return showMessage('You already picked that up.');
    state.inventory.add(obj.givesItem);
    if (obj.revealClue) state.clues.add(obj.revealClue);
    state.flags.add(`used:${obj.id}`);
    setStatus('Item found');
    render();
    return showMessage(obj.successMessage || `You found ${obj.label || obj.givesItem}.`);
  }

  if (obj.type === 'puzzle') {
    const puzzle = state.room.puzzles.find((p) => p.id === obj.puzzleId);
    if (!puzzle) return showMessage('Missing puzzle configuration.');
    showPuzzle(puzzle, obj);
    return;
  }

  if (obj.type === 'transition') {
    if (obj.requires && !obj.requires.every(checkCondition)) {
      showMessage(obj.lockedMessage || 'It will not open yet.');
      render();
      return;
    }
    if (obj.revealClue) state.clues.add(obj.revealClue);
    if (obj.setFlag) state.flags.add(obj.setFlag);
    if (obj.meta?.state) {
      obj.meta.state.open = true;
      obj.meta.state.locked = false;
    }
    loadRoom(obj.targetRoom, obj.targetViewId || null);
    return showMessage(obj.successMessage || 'You step into the next room.');
  }

  if (obj.type === 'object') {
    if (obj.requires && !obj.requires.every(checkCondition)) {
      return showMessage(obj.lockedMessage || 'It will not open yet.');
    }
    if (obj.meta?.state) {
      obj.meta.state.open = true;
      obj.meta.state.locked = false;
    }
    if (obj.containsItem) state.inventory.add(obj.containsItem);
    if (obj.revealClue) state.clues.add(obj.revealClue);
    state.flags.add(`used:${obj.id}`);
    render();
    return showMessage(obj.successMessage || 'You opened it.');
  }

  showMessage('Nothing happens.');
}

function showPuzzle(puzzle, obj) {
  const needsItem = puzzle.requiresItem;
  const unlocked = !needsItem || state.inventory.has(needsItem);
  const solved = state.puzzleSolved.has(puzzle.id);

  els.puzzlePanel.classList.remove('empty');
  els.puzzlePanel.innerHTML = `
    <div class="puzzle-box">
      <h3>${escapeHtml(puzzle.title)}</h3>
      <p>${escapeHtml(unlocked ? puzzle.prompt : puzzle.lockedPrompt)}</p>
      <button id="solve-puzzle-btn" ${(!unlocked || solved) ? 'disabled' : ''}>
        ${solved ? 'Already solved' : escapeHtml(puzzle.buttonLabel)}
      </button>
    </div>
  `;

  const btn = document.getElementById('solve-puzzle-btn');
  if (btn && unlocked && !solved) {
    btn.addEventListener('click', () => {
      state.puzzleSolved.add(puzzle.id);
      state.flags.add(`used:${obj.id}`);
      if (obj.meta?.state) {
        obj.meta.state.open = true;
        obj.meta.state.locked = false;
      }
      if (puzzle.revealClue) state.clues.add(puzzle.revealClue);
      if (puzzle.setFlag) state.flags.add(puzzle.setFlag);
      if (obj.containsItem) state.inventory.add(obj.containsItem);
      setStatus('Puzzle solved');
      showMessage(puzzle.successMessage);
      render();
    });
  }
}

function isSolvedObject(obj) {
  if (obj.puzzleId) return state.puzzleSolved.has(obj.puzzleId);
  if (obj.requires && obj.requires.every(checkCondition)) return true;
  return wasUsed(obj.id);
}

function renderInventory() {
  const allItems = [];
  for (const room of state.rooms.values()) {
    if (Array.isArray(room.items)) allItems.push(...room.items);
  }
  if (state.inventory.size === 0) {
    els.inventoryList.className = 'chip-list empty';
    els.inventoryList.textContent = 'No items yet.';
    return;
  }
  els.inventoryList.className = 'chip-list';
  const items = allItems.filter((item) => state.inventory.has(item.id));
  els.inventoryList.innerHTML = items.map((item) => `<span class="chip">${escapeHtml(item.name)}</span>`).join('');
}

function renderClues() {
  const allClues = [];
  for (const room of state.rooms.values()) {
    if (Array.isArray(room.clues)) allClues.push(...room.clues);
  }
  const clues = allClues.filter((clue) => state.clues.has(clue.id));
  if (clues.length === 0) {
    els.clueList.className = 'card-list empty';
    els.clueList.textContent = 'No clues discovered.';
    return;
  }
  els.clueList.className = 'card-list';
  els.clueList.innerHTML = clues.map((clue) => `<div class="card"><strong>${escapeHtml(clue.title)}</strong><div>${escapeHtml(clue.text)}</div></div>`).join('');
}

function renderPuzzlePanel() {
  if (els.puzzlePanel.innerHTML.trim() !== '' && !els.puzzlePanel.classList.contains('empty')) return;
  els.puzzlePanel.className = 'puzzle-panel empty';
  els.puzzlePanel.textContent = 'Select something interactive.';
}

function wasUsed(id) {
  return state.flags.has(`used:${id}`);
}

function checkCondition(condition) {
  if (condition.startsWith('item:')) return state.inventory.has(condition.slice(5));
  if (condition.startsWith('solved:')) return state.puzzleSolved.has(condition.slice(7));
  if (condition.startsWith('flag:')) return state.flags.has(condition.slice(5));
  return false;
}

function resolvePath(path) {
  return path;
}

async function fetchJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Failed to load ${path}`);
  return response.json();
}

function openPanel(side) {
  document.getElementById(`${side}-panel`).classList.add('open');
}

function closePanel(side) {
  document.getElementById(`${side}-panel`).classList.remove('open');
}

function setStatus(text) {
  els.statusLabel.textContent = text;
}

let messageTimer;
function showMessage(text) {
  clearTimeout(messageTimer);
  els.message.textContent = text;
  els.message.classList.remove('hidden');
  messageTimer = setTimeout(() => els.message.classList.add('hidden'), 2600);
}

function normalizeRoom(rawRoom, roomPath) {
  const roomDir = roomPath.slice(0, roomPath.lastIndexOf('/'));
  const sourceViews = Array.isArray(rawRoom.views)
    ? rawRoom.views.map((v) => [v.id, v])
    : WALL_ORDER.filter((wall) => rawRoom.views?.[wall]).map((wall) => [wall, rawRoom.views[wall]]);

  const views = sourceViews.map(([wall, view]) => ({
    id: wall,
    label: capitalize(view.label || wall),
    image: buildImagePath(roomDir, 'images', view.backgroundName || view.image),
  }));

  const objects = [];
  const items = [];
  const clues = [];
  const puzzles = [];

  for (const [wall, view] of sourceViews) {
    for (const rawObj of view.objects || []) {
      const obj = normalizeObject(rawObj, wall, roomDir);
      objects.push(obj);

      if (obj.type === 'collectible' && obj.givesItem) {
        items.push({ id: obj.givesItem, name: obj.label || obj.givesItem });
      }

      if (rawObj.meta?.kind === 'note') {
        clues.push({
          id: rawObj.id,
          title: rawObj.meta.noteTitle || rawObj.label || 'Note',
          text: rawObj.meta.noteText || '',
        });
        obj.revealClue = rawObj.id;
      }

      if (rawObj.type === 'puzzle' || rawObj.puzzleId) {
        puzzles.push({
          id: rawObj.puzzleId || rawObj.id,
          title: rawObj.label || 'Puzzle',
          prompt: 'Solve this puzzle.',
          lockedPrompt: rawObj.requiresItem ? `You need ${rawObj.requiresItem} first.` : 'You cannot use this yet.',
          buttonLabel: 'Solve',
          successMessage: `${rawObj.label || 'Puzzle'} solved.`,
          requiresItem: rawObj.requiresItem || '',
          revealClue: rawObj.meta?.kind === 'note' ? rawObj.id : '',
          setFlag: '',
        });
      }
    }
  }

  return {
    id: rawRoom.id,
    name: rawRoom.name || rawRoom.id,
    views,
    objects,
    items,
    clues,
    puzzles,
  };
}

function normalizeObject(rawObj, wall, roomDir) {
  const meta = rawObj.meta || {};
  const kind = meta.kind || 'object';
  const stateMeta = meta.state || { locked: false, open: false };
  const stateAssets = meta.stateAssets || {};
  const objectType = mapObjectType(rawObj, kind);

  const requires = [];
  if (rawObj.requiresItem) requires.push(`item:${rawObj.requiresItem}`);
  if (meta.unlockWith) requires.push(`item:${meta.unlockWith}`);

  return {
    id: rawObj.id,
    label: rawObj.label || rawObj.id,
    type: objectType,
    viewId: wall,
    bounds: {
      x: Number(rawObj.x) || 0,
      y: Number(rawObj.y) || 0,
      width: Number(rawObj.width) || 15,
      height: Number(rawObj.height) || 15,
    },
    asset: buildImagePath(roomDir, 'objects', rawObj.assetName),
    assetStates: {
      default: buildImagePath(roomDir, 'objects', rawObj.assetName),
      open: buildImagePath(roomDir, 'objects', stateAssets.openAssetName),
      locked: buildImagePath(roomDir, 'objects', stateAssets.closedAssetName),
      solved: buildImagePath(roomDir, 'objects', stateAssets.openAssetName),
    },
    givesItem: rawObj.type === 'item' ? rawObj.id : '',
    puzzleId: rawObj.puzzleId || rawObj.id,
    targetRoom: rawObj.targetRoom || '',
    targetViewId: rawObj.targetViewId || '',
    revealClue: '',
    requires,
    containsItem: meta.containsItem || '',
    once: rawObj.type === 'item',
    visibleIf: [],
    successMessage: buildSuccessMessage(rawObj, kind),
    lockedMessage: buildLockedMessage(kind),
    setFlag: '',
    meta: { kind, state: { locked: !!stateMeta.locked, open: !!stateMeta.open } },
  };
}

function mapObjectType(rawObj, kind) {
  if (rawObj.type === 'item') return 'collectible';
  if (rawObj.type === 'puzzle') return 'puzzle';
  if (rawObj.type === 'transition' || kind === 'door') return 'transition';
  return 'object';
}

function buildImagePath(roomDir, bucket, filename) {
  if (!filename) return '';
  return `${roomDir}/${bucket}/${filename}`;
}

function buildSuccessMessage(rawObj, kind) {
  if (kind === 'key') return `You found ${rawObj.label || 'a key'}.`;
  if (kind === 'note') return `You picked up ${rawObj.label || 'a note'}.`;
  if (kind === 'door') return 'You step through the door.';
  if (kind === 'chest') return 'You open the chest.';
  return 'Done.';
}

function buildLockedMessage(kind) {
  if (kind === 'door') return 'The door is locked.';
  if (kind === 'chest') return 'The chest is locked.';
  return 'It will not open yet.';
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}
