import {
  addFrame,
  assignFrameOwners,
  createCanvas,
  detachOutput,
  findFrame,
  focusFrame,
  frameBox,
  frameJob,
  frames,
  numbered,
  readWorkspace,
  removeCanvas,
  removeFrame,
  setFrameTab,
} from './workspace.js?v=c1af43f5bfa6';
import { cloneNodes, groupLabel, pruneGroups } from './selection.js?v=c1af43f5bfa6';
import { createLayers } from './layers.js?v=c1af43f5bfa6';
import { imageTitle, indexLayers } from './layer-tree.js?v=c1af43f5bfa6';
import { createLibrary } from './library.js?v=c1af43f5bfa6';
import { createInspector } from './inspector.js?v=c1af43f5bfa6';
import { Board, applyTag, escapeText, layoutPNG, photoUrl } from './board.js?v=c1af43f5bfa6';
import {
  aspect,
  clamp,
  connectable,
  groupMembers,
  groupOf,
  stackedNodes,
  tagsForNodes,
  isLight,
  isMod,
  imageTypes,
  setLightSize,
  activeScene,
  reframe,
  ratios,
  palette,
  roles,
  validateScene,
} from '../scene.js?v=c1af43f5bfa6';

const $ = (s) => document.querySelector(s);
const icon = (name) => `<svg aria-hidden="true"><use href="#${name}"/></svg>`;
const panel = $('#panel'),
  historyPanel = $('#historyPanel');

let state = { images: [], ready: false, phase: '', active: null };
let saved = '',
  pending = null,
  busy = true,
  loaded = false;
let toastTimer,
  pollTimer,
  importing = 0;
let canvases = [],
  current,
  legacyDraftId,
  scene = createCanvas('Canvas 01').scene;
let past = [],
  future = [];
const histories = new Map();
let prefs = {open:[],home:false,dark:false};
const board = new Board($('#drawing'), scene, {
  change: commit,
  saveDraft: persist,
  edit: openPanel,
  comment: commentPanel,
  positionComment,
  rename: renameFrame,
  duplicate: cloneObject,
  close,
  message,
  hint,
  penUI,
  isRendering,
  isDrawing: (frame) => current?.drawingFrames?.includes(frame.frameId),
  revealDrawing: (id) => setFrameTab(current, id, 'drawing'),
  controls,
  layerInset: () => sidebar.inset(),
  peek: showLinkedPhotos,
  inspect: () => layers.get(scene.frameId).inspect.click(),
  focusChanged,
  viewChanged,
});
const sidebar = createLayers($('#layersPanel'), board, {
  select: selectLayers, selectFrame, commit, photoUrl, viewChanged, preferences: () => prefs,
});
const inspectSelection = createInspector($('#inspector'), board, commit, (id) => sidebar.names.get(id));
const layers = new Map();
function selectFrame(id) {
  if (board.drag || !current) return;
  useTool('select');
  board.activate(id);
  board.selected = 'frame';
  board.draw();
}
function selectLayers(nodes, group) {
  if (board.drag || !current) return;
  if (board.tool !== 'select' || board.link || board.editPath) useTool('select');
  close();
  const owners = new Set(nodes.map((o) => o.ownerFrame).filter(Boolean));
  if (owners.size === 1) board.activate([...owners][0]);
  let revealed = false;
  for (const id of owners) if (board.outputs.has(id)) {
    setFrameTab(current, id, 'drawing');
    revealed = true;
  }
  board.selectNodes(nodes, group);
  board.tagFocus = board.selected;
  board.draw();
  if (revealed) persist(false);
}
function createLayer(id) {
  const fragment = $('#frameTemplate').content.cloneNode(true);
  const ui = Object.fromEntries(
    [
      'frameControls',
      'imageType',
      'settings',
      'frameName',
      'dock',
      'generate',
      'frameTabs',
      'inspect',
      'download',
      'deleteRender',
      'base',
    ].map((name) => [name, fragment.querySelector('.' + name)])
  );
  const activate = () => board.activate(id);
  const tabs = ui.frameTabs.querySelectorAll('[role=tab]');
  for (const tab of tabs) {
    tab.id = tab.dataset.tab + '-' + id;
    tab.setAttribute('aria-controls', 'paper-' + id);
    tab.onclick = () => {
      if (board.drag) return;
      activate();
      if (tab.getAttribute('aria-selected') === 'true') return;
      close();
      board.cancel();
      board.selectNodes([]);
      setFrameTab(current, id, tab.dataset.tab);
      board.draw();
      persist(false);
    };
  }
  ui.frameTabs.onkeydown = (event) => {
    if (event.key === ' ') return event.stopPropagation();
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[1] :
      event.target === tabs[0] ? tabs[1] : tabs[0];
    next.click();
    next.focus({ preventScroll: true });
  };
  const input = ui.frameName;
  input.onblur = () => {
    const name = input.value.trim();
    input.hidden = true;
    const frame = findFrame(scene, id);
    if (frame && name && name !== frame.name) {
      frame.name = name;
      commit();
    }
  };
  input.onkeydown = (e) => {
    e.stopPropagation();
    if (!e.isComposing && (e.key === 'Escape' || e.key === 'Enter')) {
      e.preventDefault();
      if (e.key === 'Escape') input.value = '';
      input.blur();
      board.svg.focus({ preventScroll: true });
    }
  };
  ui.settings.onclick = () => {
    activate();
    openSettings();
  };
  ui.imageType.onclick = () => {
    if (board.drag) return;
    activate();
    chooseImageType(ui.imageType);
  };
  ui.dock.onsubmit = (e) => {
    e.preventDefault();
    if (!board.drag) {
      activate();
      exportDrawing();
    }
  };
  ui.inspect.onclick = () => {
    activate();
    exampleDialog.showModal();
  };
  layers.set(id, ui);
  $('#frameLayers').append(fragment);
  return ui;
}
function setBox(el, b) {
  el.style.transform = `translate(${b.x}px,${b.y}px)`;
  el.style.width = b.w + 'px';
  el.style.height = b.h + 'px';
}
function isRendering(){return false}
function setButtons(ui){
  ui.generate.disabled=busy||!loaded||importing>0;
}
function controls(layout) {
  sidebar.refresh();
  inspectSelection();
  const ids = new Set(layout.map((e) => e.frame.frameId));
  for (const [id, ui] of layers)
    if (!ids.has(id)) {
      ui.cloud?.dispose();
      ui.frameControls.remove();
      layers.delete(id);
    }
  for (const { frame, box, hasRender, showRender } of layout) {
    const ui = layers.get(frame.frameId) || createLayer(frame.frameId);
    const { frameControls, settings, generate, frameTabs, base } = ui;
    setBox(frameControls, box);
    frameControls.classList.toggle('current', frame === scene);
    frameTabs.hidden = !hasRender;
    frameTabs.setAttribute('aria-label', frame.name + ' view');
    for (const tab of frameTabs.children) {
      const selected = tab.dataset.tab === (showRender ? 'render' : 'drawing');
      tab.setAttribute('aria-selected', selected);
      tab.tabIndex = selected ? 0 : -1;
    }
    ui.inspect.hidden = !showRender || !frame.latest;
    // A Mod just below the paper can overlap the fixed-size controls after a fit.
    let space = box.w;
    const bottom = box.y + box.h;
    for (const b of board.freeBounds) {
      if (b.y >= bottom + 64 || b.y + b.h <= bottom + 12 || b.x >= box.x + box.w) continue;
      space = Math.min(space, box.x + box.w - b.x - b.w - 16);
    }
    base.hidden = true;
    frameControls.classList.toggle('shortBase', space < 408);
    if (!base.hidden) space -= space < 408 ? 46 : 136;
    frameControls.classList.toggle('narrow', space < 261);
    frameControls.classList.toggle('tight', space < 212);
    frameControls.classList.toggle('mini', space < 176);
    frameControls.classList.toggle('micro', space < 100);
    settings.querySelector('span').textContent = `${frame.width} × ${frame.height}`;
    settings.classList.toggle('hasNotes', Boolean(frame.prompt.trim()));
    const suffix = layout.length > 1 ? ' · ' + frame.name : '';
    const type = frame.imageType || 'Photo';
    ui.imageType.querySelector('span').textContent = type;
    ui.imageType.querySelector('use').setAttribute('href', '#' + typeIcon[type]);
    ui.imageType.setAttribute('aria-label', 'Image type · ' + type + suffix);
    ui.imageType.title = type === 'Other' && frame.imageIdea ? frame.imageIdea : 'Image type · ' + type;
    settings.setAttribute('aria-label', 'Frame settings' + suffix);
    generate.setAttribute('aria-label', 'Export PNG' + suffix);
    setButtons(ui, frame);
  }
}
function showLinkedPhotos(photos) {
  const strip = $('#linkedPhotos');
  strip.hidden = !photos.length;
  if (!photos.length) {
    strip.replaceChildren();
    return;
  }
  const ids = photos.map((p) => [p.id, p.file, p.role, p.roleDetail].join('|'));
  if (strip.childElementCount === ids.length && ids.every((id, i) => strip.children[i].dataset.key === id))
    return;
  strip.replaceChildren();
  photos.forEach((p, i) => {
    const button = document.createElement('button');
    button.dataset.key = ids[i];
    button.title = 'Edit Mod ' + (scene.photos.indexOf(p) + 1) + ' · Shift + 1 to fit';
    button.setAttribute('aria-label', button.title);
    if (p.file) {
      const img = document.createElement('img');
      img.src = photoUrl(p.file);
      img.alt = '';
      img.style.borderColor = palette[p.ink];
      button.append(img);
    } else {
      button.innerHTML = icon('mod');
      button.querySelector('svg').style.color = palette[p.ink];
    }
    button.append(p.roleDetail?.trim().slice(0, 25) || (p.file ? p.role : 'Mod'));
    button.onclick = () => {
      const rect = button.getBoundingClientRect();
      openPanel(p.id, { x: rect.left, y: rect.top - 248 });
    };
    strip.append(button);
  });
}
function renameFrame() {
  const field = layers.get(scene.frameId).frameName;
  field.value = scene.name;
  field.hidden = false;
  field.focus({ preventScroll: true });
  field.select();
}
$('#groupAction').onclick = () => board.setGroup(!!board.selectedGroup);
function editGroup() {
  const nodes = board.selection;
  const group = board.selectedGroup;
  if (!group) return;
  const rect = $('#groupTag').getBoundingClientRect();
  openPanel(
    group,
    { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
    false,
    nodes
  );
}
$('#groupTag').onclick = editGroup;

let movingRender = false;
const newestRender = () => state.images.findLast((image) => !image.deleted);
const isDeleted = (file) => state.images.some((image) => image.file === file && image.deleted);
function detachDeletedRender() {
  for (const canvas of canvases) {
    for (const frame of frames(canvas.scene)) {
      if (frame.base && isDeleted(frame.base)) frame.base = null;
      if (frame.latest && isDeleted(frame.latest)) detachOutput(canvas.scene, frame);
    }
  }
}
function renderName(file) {
  return numbered('Render', state.images.findIndex((i) => i.file === file) + 1);
}
function message(text, ms = 4700) {
  clearTimeout(toastTimer);
  $('#toast').textContent = text;
  $('#toast').hidden = !text;
  if (text) toastTimer = setTimeout(() => ($('#toast').hidden = true), ms);
}
function hint(text) {
  $('#hint').textContent = text;
  $('#hint').hidden = !text;
}
function penUI(drawing, editing, count, redo) {
  const help = $('#penHelp');
  help.hidden = !(drawing || editing) || board.outputs.has(scene.frameId);
  if (!help.hidden) {
    const tip = editing
      ? 'Drag points or handles · Option-drag to bend'
      : count >= 3
        ? 'Tap the first point to close the path'
        : count === 2
          ? 'Keep drawing or finish the path'
          : 'Click for points · Drag for curves';
    if (help.firstElementChild.textContent !== tip) help.firstElementChild.textContent = tip;
    $('#finishPen').disabled = drawing && count < 2;
    const v = board.view;
    const offset = v.x + v.w - board.svg.clientWidth / 2;
    const bottom = board.svg.clientHeight - v.y - v.h;
    help.classList.toggle('raised', offset > -160 && offset < 320 && bottom > 90 && bottom < 196);
  }
  $('#back').disabled = movingRender || !(count || past.length);
  $('#forward').disabled = movingRender || !(redo || (!count && future.length));
}
function finishPath() {
  if (board.tool === 'pen' || board.editPath) board.finishPen();
}
$('#finishPen').onclick = finishPath;
function close() {
  $('.imageType[aria-expanded="true"]')?.setAttribute('aria-expanded', 'false');
  panel.hidden = historyPanel.hidden = true;
  if (board.commentDraft) {
    board.commentDraft = null;
    board.draw();
  }
}
function useTool(name) {
  board.choose(name);
  if (name === 'comment') hint('Tap to comment · Drag a pin to move it');
}
function refresh() {
  $('#new').disabled = $('#addFrame').disabled = !loaded;

  const count = scene.comments.filter((c) => !c.resolved).length;
  $('#commentCount').hidden = !count;
  $('#commentCount').textContent = count;
  $('[data-tool=comment]').title = `Comment (C)${count ? ' · ' + count + ' open' : ''}`;

  penUI(board.tool === 'pen', Boolean(board.editPath), board.penPoints.length, board.penRedo.length);
  for (const frame of frames(scene)) {
    const ui = layers.get(frame.frameId);
    if (ui) setButtons(ui, frame);
  }
  $('#phase').textContent = state.active ? state.phase : importing ? 'Adding photos…' : '';
}
function snapshot() {
  return JSON.stringify(scene);
}
function viewport() {
  return {
    version: 2,
    width: board.svg.clientWidth,
    height: board.svg.clientHeight,
    layerInset: sidebar.inset(),
    view: { ...board.view },
  };
}
function restoreView(pos) {
  if (pos?.version !== 2 || pos.width !== board.svg.clientWidth || pos?.height !== board.svg.clientHeight ||
      (pos.layerInset || 0) !== sidebar.inset())
    return;
  if (!['x', 'y', 'w', 'h', 'z'].every((k) => Number.isFinite(pos.view?.[k]))) return;
  if (
    pos.view.w <= 0 ||
    pos.view.h <= 0 ||
    pos.view.z <= 0 ||
    Math.abs(pos.view.w / pos.view.h - scene.width / scene.height) > 0.00001
  )
    return;
  board.view = { ...pos.view };
  board.draw();
}
const saveInfo = $('#saveState');
function saveStatus(status){
  saveInfo.dataset.state=status;
  saveInfo.textContent=status==='saved'?'Saved here':status==='conflict'?'Another tab':'Unsaved';
  saveInfo.title=status==='saved'?'Saved in this browser':status==='conflict'?'Another tab edited this canvas. Export changes before reloading.':'Browser storage is unavailable or full. Export a PNG before leaving.';
}
const disk=autosave(saveStatus);
const account={visible:()=>!!document.querySelector('dialog[open]')};
function rememberView() {
  if (!current) return;
  current.pos = viewport();
  current.penPoints = board.penPoints.length ? structuredClone(board.penPoints) : undefined;
}
function workspaceState() {
  return { version: 2, canvases, current: current?.id ?? null, pending, ui:prefs };
}
function persist(changed = true, id = current?.id) {
  if (!loaded) return;
  if (!board.drag) rememberView();
  disk.save(workspaceState(), changed ? id : null);
}
let viewTimer;
function viewChanged() {
  clearTimeout(viewTimer);
  viewTimer = setTimeout(() => {
    viewTimer = null;
    if (!board.drag) persist(false);
  }, 180);
}
function focusChanged() {
  saved = snapshot();
  refresh();
  viewChanged();
}
function commit(group = false, originalView = null) {
  assignFrameOwners(scene);
  indexLayers(scene);
  // Keep pasted or moved objects visible when they land on another frame.
  for (const node of board.selection)
    if (board.outputs.has(node.ownerFrame)) setFrameTab(current, node.ownerFrame, 'drawing');
  const next = snapshot();
  if (next !== saved || originalView) {
    if (saved && !group) {
      past.push({ saved, pos: { ...viewport(), view: originalView || { ...board.view } } });
      if (past.length > 70) past.shift();
    }
    future.length = 0;
    saved = next;
    persist();
  }
  refresh();
  board.draw();
}

function openCanvas(canvas = null) {
  close();
  board.cancel();
  board.penPoints = [];
  board.penRedo = [];
  board.editPath = null;
  board.tool = 'select';
  board.selected = null;
  board.last = null;
  current = canvas;
  if (canvas && !prefs.home && !prefs.open.includes(canvas.id)) prefs.open.push(canvas.id);
  scene = board.scene = current?.scene ?? createCanvas(nextName()).scene;
  if (current && !histories.has(current.id)) histories.set(current.id, { past: [], future: [] });
  ({ past, future } = histories.get(current?.id) ?? { past: [], future: [] });
  detachDeletedRender();
  assignFrameOwners(scene);
  indexLayers(scene);
  saved = snapshot();
  sidebar.syncVisibility();
  board.fit();
  restoreView(current?.pos);
  if (current?.penPoints?.length) {
    board.penPoints = structuredClone(current.penPoints);
    board.tool = 'pen';
    board.draw();
  }
  refresh();
  updateTabs();
}
function history(from, to) {
  if (movingRender || !from.length) return;
  to.push({ saved, pos: viewport() });
  const { saved: previous, pos } = from.pop();
  const tool = board.tool;
  current.scene = JSON.parse(previous);
  current.pos = pos;
  current.penPoints = undefined;
  openCanvas(current);
  if (['pencil', 'pen', 'box', 'ellipse', 'light'].includes(tool)) useTool(tool);
  persist();
}
function switchCanvas(canvas, adding = false) {
  if (!loaded || board.drag || !canvas || (canvas === current && !prefs.home)) return;
  if (importing || movingRender) return message('Finishing the image update. Try again in a moment.');
  rememberView();
  if (adding) canvases.push(canvas);
  prefs.home=false;
  openCanvas(canvas);
  persist(adding);
}
function nextName() {
  let n = canvases.length + 1;
  while (canvases.some((c) => c.name === numbered('Canvas', n))) n++;
  return numbered('Canvas', n);
}
const tabs = $('#tabs');
const picker = $('#allCanvases select');
picker.onchange = () => {
  switchCanvas(canvases.find((c) => c.id === picker.value));
  picker.value = current.id;
};
function fitTabs() {
  const overflow = $('#allCanvases');
  const width = tabs.clientWidth + (overflow.hidden ? 0 : overflow.offsetWidth + 3);
  overflow.hidden = tabs.scrollWidth <= width || !prefs.open.length;
  const active = tabs.querySelector('input,[aria-selected=true]');
  active?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
new ResizeObserver(fitTabs).observe($('.canvases'));

const home = $('#canvasHome'), homeTab = $('#homeTab'), theme = $('#theme');
const showFiles = createLibrary(home, switchCanvas, () => $('#new').click(), deleteCanvas);
function deleteCanvas(canvas) {
  if (!prefs.home || !canvases.includes(canvas)) return false;
  const next = removeCanvas(workspaceState(), canvas.id);
  if (!next) {
    message('Wait for this canvas to finish generating before deleting it.');
    return false;
  }
  canvases = next.canvases;
  prefs = next.ui;
  if (legacyDraftId === canvas.id) prefs.dismissedDraft = canvas.id;
  histories.delete(canvas.id);
  if (current === canvas) openCanvas(canvases.find(c => c.id === next.current));
  else updateTabs();
  persist(true, canvas.id);
  disk.flush();
  return true;
}
function applyTheme() {
  document.documentElement.classList.toggle('dark',prefs.dark);
  theme.setAttribute('aria-checked',String(prefs.dark));
  theme.title=prefs.dark ? 'Switch to light mode' : 'Switch to dark mode';
}
theme.onclick=()=>{
  if (!loaded || board.drag) return;
  prefs.dark=!prefs.dark;
  applyTheme();
  persist(false);
};
function openHome(){
  if (!loaded || board.drag || importing || movingRender || prefs.home) return;
  close();
  rememberView();
  board.space=false;
  prefs.home=true;
  updateTabs();
  persist(false);
}
homeTab.onclick=openHome;
function closeTab(canvas) {
  if (board.drag || importing || movingRender) return;
  const i=prefs.open.indexOf(canvas.id);
  if(i<0)return;
  prefs.open.splice(i,1);
  if(!prefs.home && canvas===current) {
    if(!prefs.open.length)return openHome();
    const next=prefs.open[Math.min(prefs.open.length-1,i)];
    return switchCanvas(canvases.find(c=>c.id===next));
  }
  updateTabs();
  persist(false);
}
function updateTabs() {
  document.title=(prefs.home?'Home':current.name)+' · OpenDraw';
  applyTheme();
  const entering=home.hidden && prefs.home;
  document.body.classList.toggle('atHome',prefs.home);
  home.hidden=!prefs.home;
  homeTab.setAttribute('aria-selected',String(prefs.home));
  homeTab.tabIndex=prefs.home ? 0 : -1;
  if (prefs.home) showFiles(canvases,prefs.open,entering);
  else $('#canvasGrid').replaceChildren();
  const open=prefs.open.map(id=>canvases.find(c=>c.id===id)).filter(Boolean);
  while(tabs.children.length>open.length) tabs.lastElementChild.remove();
  for (const [index,canvas] of open.entries()) {
    let slot=tabs.children[index];
    if(!slot) {
      slot=document.createElement('div');
      slot.className='canvasTab';
      tabs.append(slot);
    }
    let tab=slot.querySelector('[role=tab]');
    if(!tab || tab.dataset.canvas!==canvas.id){
      slot.innerHTML='<button role="tab"><span></span></button><button class="closeTab">'+icon('close')+'</button>';
      tab=slot.firstElementChild;
      tab.dataset.canvas=canvas.id;
      tab.onclick=()=>switchCanvas(canvas);
      tab.ondblclick=()=>renameCanvas(canvas);
      tab.onkeydown=e=>{
        if(e.key==='F2'||e.key==='Enter'&&canvas===current&&!prefs.home) {
          e.preventDefault();
          renameCanvas(canvas);
        }
      };
      slot.lastElementChild.onclick=()=>closeTab(canvas);
    }
    const active=!prefs.home && canvas===current;
    tab.setAttribute('aria-selected',String(active));
    tab.tabIndex=active ? 0 : -1;
    tab.title=canvas.name+' · Double-click to rename';
    tab.firstChild.textContent=canvas.name;
    const dismiss=slot.lastElementChild;
    dismiss.title='Close tab · Your canvas stays in Home';
    dismiss.setAttribute('aria-label','Close '+canvas.name);
    dismiss.tabIndex=active?0:-1;
  }
  picker.replaceChildren(...canvases.map(c=>new Option(c.name,c.id,false,c===current && !prefs.home)));
  if(prefs.home)picker.selectedIndex=-1;
  fitTabs();
}
$('.canvases').addEventListener('keydown',e=>{
  if (!e.target.matches('[role=tab]') || !['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
  e.preventDefault();
  const list=[homeTab,...tabs.querySelectorAll('[role=tab]')];
  const next=e.key==='Home'?0:e.key==='End'?list.length-1:
    (list.indexOf(e.target)+(e.key==='ArrowLeft'?-1:1)+list.length)%list.length;
  list[next].click();
  list[next].focus();
});
function renameCanvas(canvas) {
  if (canvas !== current || tabs.querySelector('input')) return;
  const field = document.createElement('input');
  field.maxLength = 80;
  field.value = canvas.name;
  field.setAttribute('aria-label', 'Canvas name');
  const tab = tabs.querySelector('[aria-selected=true]');
  if (!tab) return;
  field.onblur = () => {
    const name = field.value.trim();
    if (name && name !== canvas.name) {
      canvas.name = name;
      persist();
    }
    updateTabs();
  };
  field.onkeydown = (e) => {
    e.stopPropagation();
    if (e.isComposing || !['Enter', 'Escape'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'Escape') field.value = '';
    field.blur();
    board.svg.focus({ preventScroll: true });
  };
  tab.replaceWith(field);
  fitTabs();
  field.focus();
  field.select();
}
tabs.onwheel = (e) => {
  if (!e.deltaY || tabs.scrollWidth <= tabs.clientWidth) return;
  e.preventDefault();
  tabs.scrollLeft += e.deltaY;
};
$('#new').onclick = () => switchCanvas(createCanvas(nextName()), true);
$('#addFrame').onclick = () => {
  if (board.drag || !loaded) return;
  finishPath();
  board.choose('select');
  const old = { ...board.view };
  const scale = old.w / scene.width;
  const boxes = frames(scene).map((frame) => frameBox(scene, old, frame));
  const right = Math.max(...[...boxes, ...board.freeBounds].map((b) => b.x + b.w));
  const left = scene.left + (right - old.x) / scale + Math.max(scene.width * 0.14, 56 / scale);
  const frame = addFrame(scene, left, scene.top);
  board.view = focusFrame(scene, old, frame.frameId);
  board.selected = 'frame';
  board.fit();
  commit(false, old);
};
function dropFrame() {
  if (!scene.others.length) return message('Keep one frame on the canvas.');
  if (pending?.canvasId === current.id && pending.frameId === scene.frameId)
    return message('Wait for this frame to finish generating.');
  const old = { ...board.view };
  board.view = removeFrame(scene, old);
  board.selected = null;
  commit(false, old);
  message('Frame removed. Its objects stay on the canvas. Undo to restore.', 3000);
}
window.addEventListener('pagehide', () => {
  if (loaded && !board.drag && viewTimer) {
    clearTimeout(viewTimer);
    persist(false);
  }
  disk.flush();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) disk.flush();
});
window.addEventListener('online', disk.flush);
async function exportDrawing(){
  if(board.drag||!loaded||importing)return;
  finishPath();close();
  try{
    const data=await layoutPNG(scene);
    if(!data)return message('Draw something inside this frame first.');
    const pixels=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
    const url=URL.createObjectURL(new Blob([pixels],{type:'image/png'}));
    const preview=$('#png');
    $('#saveFile').href=url;
    $('#png img').src=url;
    preview.onclose=()=>{ URL.revokeObjectURL(url); $('#png img').removeAttribute('src'); };
    preview.showModal();
  }catch{message('Could not export this frame. Try a smaller image.')}
}
function setDimensions(width, height) {
  const old = structuredClone(scene);
  const left = (old.width - width) / 2,
    top = (old.height - height) / 2;
  reframe(scene, old, width, height, left, top);
  scene.left += left;
  scene.top += top;
  close();
  board.selected = 'frame';
  commit();
  board.fit();
  persist();
}
function openSettings() {
  if (!panel.hidden && $('#frameSize')?.dataset.frame === scene.frameId) return close();
  close();
  board.choose('select');
  board.selected = 'frame';
  board.draw();
  const f = board.view;
  framePanel({ x: f.x + f.w + 9, y: f.y + 36 });
}
const typeIcon = { Photo: 'camera', Cartoon: 'cartoon', '3D render': 'cube', Other: 'pencil' };
function chooseImageType(trigger) {
  const expanded = trigger.getAttribute('aria-expanded') === 'true';
  close();
  if (expanded) return;
  trigger.setAttribute('aria-expanded', 'true');
  panel.innerHTML = `<div id="typeChooser">
    <div class="panelTitle"><strong>Image type</strong><button aria-label="Close">${icon('close')}</button></div>
    <div class="presets">${imageTypes.map((t) => `<button type="button" data-type="${t}" aria-pressed="${t === scene.imageType}">${icon(typeIcon[t])}${t}${icon('check')}</button>`).join('')}</div>
    <div class="customType" ${scene.imageType === 'Other' ? '' : 'hidden'}>
      <label class="fieldName" for="imageIdea">Describe your image type</label>
      <textarea id="imageIdea" maxlength="1000" rows="3" placeholder="Ink and watercolor on textured paper…">${escapeText(scene.imageIdea || '')}</textarea>
      <div class="panelActions"><button class="done">Done</button></div>
    </div></div>`;
  panel.setAttribute('aria-label', 'Image type');
  panel.hidden = false;
  const field = $('#imageIdea');
  const position = () => {
    const r = trigger.getBoundingClientRect();
    const w = panel.offsetWidth,
      h = panel.offsetHeight;
    panel.style.left = clamp(r.x + r.width / 2 - w / 2, 10, board.svg.clientWidth - w - 10) + 'px';
    const top = r.top - h - 9;
    panel.style.top = clamp(top >= 10 ? top : r.bottom + 9, 10, board.svg.clientHeight - h - 10) + 'px';
  };
  position();
  const done = () => {
    close();
    trigger.focus({ preventScroll: true });
  };
  $('#typeChooser .panelTitle button').onclick = done;
  $('#typeChooser .done').onclick = done;
  const choices = panel.querySelectorAll('[data-type]');
  for (const button of choices)
    button.onclick = () => {
      scene.imageType = button.dataset.type;
      commit();
      if (scene.imageType !== 'Other') return done();
      for (const b of choices) b.setAttribute('aria-pressed', b === button);
      $('.customType').hidden = false;
      position();
      field.focus({ preventScroll: true });
    };
  let typing = false;
  field.oninput = () => {
    scene.imageIdea = field.value;
    commit(typing);
    typing = true;
  };
  if (scene.imageType === 'Other') field.focus({ preventScroll: true });
  else panel.querySelector('[data-type][aria-pressed="true"]')?.focus({ preventScroll: true });
}
function framePanel(p) {
  panel.innerHTML = `<form id="frameSize"><div class="panelTitle"><strong>Frame settings</strong><button type="button" aria-label="Close">${icon('close')}</button></div>
    <label>Aspect ratio<select id="aspect" aria-label="Aspect ratio">
      ${ratios.map((r) => option(r, r, scene.ratio)).join('')}<option value="custom">Custom</option>
    </select></label>
    <div class="sizes"><label>W<input required aria-label="Width" type="number" min="1" max="16384" value="${scene.width}"></label>
    <button type="button" title="Swap width and height" aria-label="Swap dimensions">⇄</button>
    <label>H<input required aria-label="Height" type="number" min="1" max="16384" value="${scene.height}"></label></div>
    <label for="notes" class="fieldName">Scene direction <span>Optional</span></label>
    <textarea id="notes" maxlength="2000" rows="3" placeholder="Style, mood, setting…">${escapeText(scene.prompt)}</textarea>
    <div class="panelActions"><span>Pixels</span><button class="done">Apply</button></div></form>`;
  panel.hidden = false;
  $('#frameSize').dataset.frame = scene.frameId;
  panel.setAttribute('aria-label', 'Frame settings');
  placePanel(p);
  const [w, h] = panel.querySelectorAll('input');
  const ratio = $('#aspect');
  function syncRatio() {
    const current = ratios.find((r) => Math.abs(aspect(r) - w.valueAsNumber / h.valueAsNumber) < 0.00001);
    ratio.value = current || 'custom';
  }
  syncRatio();
  w.oninput = h.oninput = syncRatio;
  ratio.onchange = () => {
    if (ratio.value === 'custom') {
      w.select();
      return;
    }
    const [u, v] = ratio.value.split(':').map(Number);
    const k = Math.max(
      1,
      Math.round(Math.max(w.valueAsNumber || scene.width, h.valueAsNumber || scene.height) / Math.max(u, v))
    );
    w.value = k * u;
    h.value = k * v;
  };
  const notes = $('#notes');
  let typing = false;
  notes.oninput = () => {
    scene.prompt = notes.value;
    commit(typing);
    typing = true;
  };
  $('#frameSize .panelTitle button').onclick = close;
  $('.sizes button').onclick = () => {
    [h.value, w.value] = [w.value, h.value];
    syncRatio();
  };
  $('#frameSize').onsubmit = (e) => {
    e.preventDefault();
    const x = w.valueAsNumber,
      y = h.valueAsNumber;
    if (x * y > 64000000) return message('Keep the frame below 64 megapixels.');
    scene.prompt = $('#notes').value;
    if (x === scene.width && y === scene.height) {
      close();
      commit();
    } else setDimensions(x, y);
  };
}
$('#back').onclick = () => board.penStep() || history(past, future);
$('#forward').onclick = () => board.penStep(true) || history(future, past);
$('#in').onclick = () => board.zoom(1.2);
$('#out').onclick = () => board.zoom(1 / 1.2);
function fitCanvas() {
  board.fit();
  if (loaded && !board.drag) persist(false);
}
$('#fit').onclick = fitCanvas;
for (const button of document.querySelectorAll('[data-tool]'))
  button.onclick = () =>
    useTool(button.dataset.tool === 'comment' && board.tool === 'comment' ? 'select' : button.dataset.tool);

function remove(id) {
  board.editPath = null;
  const ids = new Set(Array.isArray(id) ? id : [id]);
  scene.comments = scene.comments.filter((c) => !ids.has(c.surface));
  scene.items = scene.items.filter((o) => !ids.has(o.id));
  scene.photos = scene.photos.filter((o) => !ids.has(o.id));
  pruneGroups(scene);
  board.selected = null;
  close();
  commit();
}
function cloneObject(o) {
  const result = cloneNodes(scene, [o]);
  if (!result) return message('No room for more objects on this board.');
  return result[0];
}
function duplicate(input, offset = 1, tags) {
  finishPath();
  const copies = cloneNodes(scene, Array.isArray(input) ? input : [input], tags);
  if (!copies) return message('No room for more objects on this board.');
  for (const o of copies) {
    o.x += (offset * 24) / board.view.w;
    o.y += (offset * 24) / board.view.h;
  }
  close();
  board.selectNodes(copies);
  commit();
}
let clipboard = null,
  pasteCount = 0;
const editing = (el) => el.closest('textarea,input,select,[contenteditable]');
function rememberCopy(nodes) {
  const chosen = new Set(nodes);
  clipboard = structuredClone({
    id: nodes.map((o) => o.id).join(','),
    nodes: stackedNodes(scene).filter((o) => chosen.has(o)),
    tags: tagsForNodes(scene.groupTags, nodes),
  });
  pasteCount = 0;
}
window.addEventListener('copy', (e) => {
  if (prefs.home) return;
  const nodes = board.selection;
  if (!nodes.length || editing(e.target) || board.drag) return;
  rememberCopy(nodes);
  e.preventDefault();
  e.clipboardData.setData('text/plain', 'OpenDraw object ' + clipboard.id);
  e.clipboardData.setData('application/x-visual-canvas', clipboard.id);
});

function placePanel(p) {
  const rect = $('main').getBoundingClientRect();
  const w = panel.offsetWidth,
    h = panel.offsetHeight;
  const left = p.x + w + 22 < rect.width ? p.x + 18 : p.x - w - 16;
  panel.style.left = clamp(left, 10, rect.width - w - 10) + 'px';
  panel.style.top = clamp(p.y - 30, 10, rect.height - h - 10) + 'px';
}
const option = (value, text, selected) =>
  `<option value="${escapeText(value)}" ${value === selected ? 'selected' : ''}>${escapeText(text)}</option>`;
function positionComment(pin) {
  const p = board.commentPoint(pin);
  placePanel({ x: p.x + (p.x + 36 > board.svg.clientWidth ? -14 : 14), y: p.y + (p.y < 36 ? 14 : -14) });
}
function commentPanel(pin) {
  const index = scene.comments.findIndex((c) => c.id === pin.id);
  const existing = index >= 0;
  if (!existing && scene.comments.length >= 100) return message('Remove a comment to make room for another.');
  const n = existing ? index + 1 : scene.comments.length + 1;
  board.commentDraft = pin;
  board.draw();
  const target = board.node(pin.surface);
  const title = pin.surface === 'render' ? 'Render' : isMod(target) ? 'Mod' : target?.tag || 'Frame';
  const draft = { ...pin, resolved: false };
  const included = activeScene({ ...scene, comments: [draft] }).comments.length > 0;
  const scope = pin.resolved
    ? 'Resolved · Excluded from generation'
    : !included
      ? 'Board only · Outside the frame'
      : pin.surface === 'render' && !scene.base
        ? 'Next generation · Image input is off'
        : title + ' · Next generation';
  panel.innerHTML = `<form id="commentForm">
    <div class="panelTitle"><strong><span class="pinCount">${n}</span> ${existing ? 'Comment' : 'New comment'}</strong><button type="button" data-close aria-label="Close">${icon('close')}</button></div>
    <textarea rows="3" maxlength="500" aria-label="Comment text" placeholder="What should change here?" required></textarea>
    <p class="commentScope"></p>
    <div class="panelActions">
    ${
      existing
        ? `<button type="button" data-delete aria-label="Delete comment" title="Delete comment">${icon('trash')}</button>
      <button type="button" data-resolve>${icon(pin.resolved ? 'undo' : 'check')}${pin.resolved ? 'Reopen' : 'Resolve'}</button>`
        : '<button type="button" data-close>Cancel</button>'
    }
    <button class="done">${existing ? 'Save' : 'Add comment'}</button></div>
  </form>`;
  const form = $('#commentForm'),
    field = form.querySelector('textarea');
  field.value = pin.text;
  form.querySelector('.commentScope').textContent = scope;
  panel.setAttribute('aria-label', existing ? 'Edit comment' : 'New comment');
  panel.hidden = false;
  positionComment(pin);
  for (const button of form.querySelectorAll('[data-close]')) button.onclick = close;
  const save = (resolved) => {
    const text = field.value.trim();
    if (!text) {
      field.focus();
      return;
    }
    const updated = { ...pin, text, resolved };
    if (existing) scene.comments[index] = updated;
    else scene.comments.push(updated);
    close();
    commit();
  };
  if (existing) {
    form.querySelector('[data-delete]').onclick = () => {
      scene.comments.splice(index, 1);
      close();
      commit();
    };
    form.querySelector('[data-resolve]').onclick = () => save(!pin.resolved);
  }
  field.oninput = () => {
    form.querySelector('.done').disabled = !field.value.trim();
    if (existing) form.querySelector('[data-resolve]').disabled = !field.value.trim();
  };
  field.oninput();
  form.onsubmit = (e) => {
    e.preventDefault();
    save(pin.resolved);
  };
  field.focus({ preventScroll: true });
  field.setSelectionRange(field.value.length, field.value.length);
}
function openPanel(id, p, retag = false, members = null) {
  const o = members ? scene.groupTags.find((t) => t.id === id) || { id, tag: '', note: '' } : board.node(id);
  if (!o) return;
  const mod = isMod(o);
  const tag = (!o.tag || retag) && !mod;
  const title = tag ? (members ? 'Tag group as' : 'Tag as') : mod ? 'Mod' : escapeText(o.tag);
  let body = '';
  if (tag) {
    body = `<div class="presets">${[
      ['Person', 'person'],
      ['Light', 'light'],
      ['Object', 'cube'],
      ['Background', 'photo'],
    ]
      .map(([name, glyph]) => `<button data-tag="${name}">${icon(glyph)}${name}</button>`)
      .join('')}</div>
      <form id="custom"><input aria-label="Custom tag" maxlength="64" placeholder="Type any tag…" required><button aria-label="Apply tag">${icon('plus')}</button></form>`;
  } else if (mod) {
    const nodes = [...scene.items, ...scene.photos];
    const groups = groupMembers(nodes);
    const canLink = (target) => connectable(nodes, id, target, groups);
    const choices = [
      ['', 'Not connected'],
      ...frames(scene).map((frame) => [
        'frame:' + frame.frameId,
        scene.others.length ? frame.name + ' · Whole frame' : 'Whole frame',
      ]),
    ];
    for (const group of groups.keys()) {
      if (canLink(group)) choices.push([group, groupLabel(scene, groups, group, sidebar.names)]);
    }
    scene.items.forEach((info, i) => {
      if (canLink(info.id)) choices.push([info.id, sidebar.names.get(info.id) + ' · ' + (i + 1)]);
    });
    scene.photos.forEach((info, i) => {
      if (canLink(info.id))
        choices.push([
          info.id,
          'Mod ' + (i + 1) + (info.roleDetail ? ' · ' + info.roleDetail.slice(0, 30) : ''),
        ]);
    });
    body = `<div id="modEditor" data-mod="${o.id}">
      <textarea id="roleDetail" aria-label="Mod direction" maxlength="500" rows="3" data-prop="roleDetail" placeholder="Describe the effect… e.g. a 35mm film camera with soft grain">${escapeText(o.roleDetail || '')}</textarea>
      <div class="modImageRow">
        <button id="modImageButton" type="button" aria-label="${o.file ? 'Replace image' : 'Add image'}">
          ${o.file ? `<img src="${photoUrl(o.file)}" alt="">` : icon('photo')}
          ${o.file ? 'Replace image' : 'Add image'}
        </button>
        ${o.file ? `<button id="clearModImage" type="button" title="Remove image" aria-label="Remove image">${icon('close')}</button>` : '<span>or drop here</span>'}
      </div>
      <input type="file" accept="image/*" id="modFile" hidden>
      ${o.file ? `<label>Use image for<select data-prop="role">${roles.map((r) => option(r, r, o.role)).join('')}</select></label>` : ''}
      <label>Connect to<select id="target">${choices.map(([k, v]) => option(k, v, o.target === 'frame' ? 'frame:' + o.targetFrame : o.target)).join('')}</select></label>
    </div>`;
  } else {
    if (isLight(o))
      body = `<label>Light color<input type="color" data-prop="color" value="${o.color}"></label>
      ${[
        ['power', 'Intensity'],
        ['softness', 'Softness'],
      ]
        .map(
          ([key, label]) =>
            `<label>${label}<input type="range" aria-label="${label}" min="0" max="100" data-prop="${key}" value="${o[key]}"><output>${o[key]}%</output></label>`
        )
        .join('')}`;
    if (isLight(o) && o.type === 'point') {
      const size = Math.max(1, Math.round((100 * o.w * scene.width) / Math.min(scene.width, scene.height)));
      body += `<label title="Diameter relative to the shorter side of the frame">Size<input aria-label="Light size" type="range" min="1" max="${Math.max(100, size)}" data-prop="size" value="${size}"><output>${size}%</output></label>`;
    }
    if (o.tag === 'Person')
      body = `<label>Facing<select data-prop="facing">${['', 'Camera', 'Away', 'Left', 'Right'].map((r) => option(r, r || 'Auto', o.facing)).join('')}</select></label>`;
    body += `<label for="tagDetails" class="fieldName">Description</label>
      <textarea id="tagDetails" maxlength="500" aria-label="Description" data-prop="note" rows="3" placeholder="${o.tag === 'Person' ? 'Outfit, pose, expression…' : isLight(o) ? 'Direction, shadows…' : 'Add details…'}">${escapeText(o.note)}</textarea>
      <button class="retag">Change tag</button>`;
  }
  panel.innerHTML = `<div class="panelTitle"><strong>${title}</strong><button aria-label="Close" data-close>${icon('close')}</button></div>${body}
    ${members && o.tag ? '<button id="removeGroupTag">Remove tag</button>' : ''}
    ${o.target && !mod ? '<button id="disconnect">Disconnect</button>' : ''}
    <div class="panelActions"><button aria-label="Duplicate" title="Duplicate" data-copy>${icon('duplicate')}</button><button aria-label="Delete" title="Delete" data-delete>${icon('trash')}</button><button data-close class="done">Done</button></div>`;
  panel.hidden = false;
  panel.setAttribute(
    'aria-label',
    members ? (tag ? 'Tag group' : 'Edit group tag') : tag ? 'Tag shape' : mod ? 'Edit Mod' : 'Edit tag'
  );
  if (mod) {
    panel.style.setProperty('--mod-ink', palette[o.ink]);
    const b = board.nodes.get(o.id);
    const right = b.x + b.w + 10;
    const anchor = right + panel.offsetWidth + 32 < board.svg.clientWidth ? right : b.x - 10;
    placePanel({ x: anchor, y: b.y + 24 });
    $('#modImageButton').onclick = () => $('#modFile').click();
    $('#modFile').onchange = (e) => importPhotos(e.target.files, null, o);
    if ($('#clearModImage')) $('#clearModImage').onclick = () => setModImage(o, null, 2.15);
    if (!o.file) {
      $('#roleDetail').focus({ preventScroll: true });
      const end = $('#roleDetail').value.length;
      $('#roleDetail').setSelectionRange(end, end);
    }
  } else placePanel(p);
  function assign(value) {
    if (!value.trim()) return;
    applyTag(o, value.trim(), scene);
    if (members) {
      if (!scene.groupTags.includes(o)) scene.groupTags.push(o);
    } else board.tagFocus = id;
    commit();
    openPanel(id, p, false, members);
    const details = $('#tagDetails');
    details.focus({ preventScroll: true });
    details.setSelectionRange(details.value.length, details.value.length);
  }
  for (const b of panel.querySelectorAll('[data-tag]')) b.onclick = () => assign(b.dataset.tag);
  if (tag)
    $('#custom').onsubmit = (e) => {
      e.preventDefault();
      assign($('#custom input').value);
    };
  if ($('.retag')) $('.retag').onclick = () => openPanel(id, p, true, members);
  if ($('#removeGroupTag'))
    $('#removeGroupTag').onclick = () => {
      scene.groupTags = scene.groupTags.filter((entry) => entry.id !== id);
      close();
      commit();
    };
  if ($('#target'))
    $('#target').onchange = (e) => {
      const [target, frame] = e.target.value.split(':');
      board.setTarget(o, target || null, null, frame);
      const role = panel.querySelector('[data-prop="role"]');
      if (role) role.value = o.role;
    };
  for (const field of panel.querySelectorAll('[data-prop]')) {
    let group = false;
    field.oninput = () => {
      const prop = field.dataset.prop;
      if (prop === 'size')
        setLightSize(o, scene, (Math.min(scene.width, scene.height) * Number(field.value)) / 100);
      else o[prop] = field.type === 'range' ? Number(field.value) : field.value;
      if (prop === 'role') {
        delete o.autoRole;
        if (o.role === 'Other') $('#roleDetail').focus({ preventScroll: true });
      }
      if (field.type === 'range') field.nextElementSibling.value = field.value + '%';
      commit(group);
      group = true;
    };
    field.onchange = () => (group = false);
  }
  if ($('#disconnect'))
    $('#disconnect').onclick = () => {
      o.target = null;
      o.anchor = null;
      close();
      commit();
    };
  panel.querySelector('[data-copy]').onclick = () => duplicate(members || o);
  panel.querySelector('[data-delete]').onclick = () =>
    remove(members ? members.map((member) => member.id) : id);
  for (const b of panel.querySelectorAll('[data-close]')) b.onclick = close;
}

function modDrop(e) {
  const p = board.xy(e);
  const hit = document.elementFromPoint(e.clientX, e.clientY);
  const editor = hit?.closest('#panel')?.querySelector('#modEditor');
  const node = board.node(editor?.dataset.mod || hit?.closest('[data-node]')?.dataset.node);
  const paper = board.frameAt(p, hit);
  const target = node && !isMod(node) ? groupOf(node) || node.id : 'frame';
  return {
    point: hit?.closest('[data-dimensions]') || board.outputs.has(paper?.frameId)
      ? null
      : { x: clamp(p.x, 65, board.svg.clientWidth - 65), y: clamp(p.y, 80, board.svg.clientHeight - 90) },
    target,
    frameId: (paper || scene).frameId,
    existing: isMod(node) ? node : null,
  };
}

function addCard(file = null, r = 2.15, drop = null, offset = 0, title = '') {
  finishPath();
  if (scene.photos.length >= 32) return message('This canvas already has 32 Mods.');
  const id = crypto.randomUUID();
  const f = board.view;
  const target = drop?.target || 'frame';
  const frameId = drop?.frameId || scene.frameId;
  const role = board.modRole(target);
  const cw = Math.min(clamp(f.w * 0.31, 172, 206), Math.max(72, 265 * r));
  const ch = cw / r;
  // Direct drops on a subject connect to it and park alongside the frame,
  // leaving the drawing visible. Empty-space drops stay under the pointer.
  let point = target === 'frame' && drop?.point;
  if (!point) {
    const left = Math.min(...frames(scene).map((frame) => frameBox(scene, f, frame).x));
    const x = left - cw / 2 - clamp(f.w * 0.08, 38, 86);
    const center = f.y + f.h / 2 - 15;
    const nearby = scene.photos
      .map((m) => board.nodes.get(m.id))
      .filter((b) => b && b.x < x + cw / 2 + 10 && b.x + b.w > x - cw / 2 - 10);
    let above = center,
      below = center;
    for (const b of nearby.sort((a, b) => b.y - a.y))
      if (b.y < above + ch / 2 + 50 && b.y + b.h + 50 > above - ch / 2) above = b.y - ch / 2 - 50;
    for (const b of nearby.reverse())
      if (b.y < below + ch / 2 + 50 && b.y + b.h + 50 > below - ch / 2) below = b.y + b.h + 50 + ch / 2;
    point = { x, y: center - above < below - center ? above : below };
  }
  const pos = board.rel(point, false);
  const card = {
    type: 'mod',
    id,
    file,
    ...(title ? { imageTitle: title } : {}),
    aspect: r,
    rotation: 0,
    w: cw / f.w,
    h: ch / f.h,
    x: pos.x + offset * 0.05,
    y: pos.y + offset * 0.075,
    target,
    ...(target === 'frame' ? { targetFrame: frameId } : {}),
    anchor: null,
    role,
    autoRole: true,
    roleDetail: '',
    ink: scene.photos.length % palette.length,
    ...(!board.frameAt(point) ? { ownerFrame: null } : {}),
  };
  scene.photos.push(card);
  board.selected = id;
  board.tool = 'select';
  close();
  commit();
  if (!drop?.point || target !== 'frame') fitCanvas();
  if (!file) openPanel(id, board.nodes.get(id));
  else
    message(
      'Mod connected to ' +
        (target === 'frame' ? findFrame(scene, frameId).name : 'the subject') +
        '. Drag its dot to reconnect.',
      3000
    );
}

function setModImage(mod, file, aspect, title = '') {
  if (!scene.photos.includes(mod)) return;
  const old = board.nodes.get(mod.id);
  const w = Math.min(old.w, Math.max(72, 265 * aspect));
  Object.assign(mod, { type: 'mod', file, aspect, w: w / board.view.w, h: w / aspect / board.view.h });
  if (title) mod.imageTitle = title;
  else delete mod.imageTitle;
  if (!mod.target && file) {
    mod.target = 'frame';
    mod.targetFrame = mod.ownerFrame || scene.frameId;
  }
  if (mod.autoRole || (mod.role === 'Other' && !mod.roleDetail?.trim())) mod.role = board.modRole(mod.target);
  board.selected = mod.id;
  commit();
  if (!panel.hidden && panel.querySelector('[data-mod]')?.dataset.mod === mod.id) openPanel(mod.id, board.nodes.get(mod.id));
}

async function importPhotos(files, drop = null, edit = null) {
  const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
  if (!list.length) return message('Drop an image file from your computer.');
  importing++;
  refresh();
  for (const [i, file] of list.entries()) {
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.91));
      const data = await importImage(blob);
      const aspect = canvas.width / canvas.height;
      const title = imageTitle(file.name);
      if (!i && edit) setModImage(edit, data.file, aspect, title);
      else addCard(data.file, aspect, edit ? null : drop, drop && !edit ? i : 0, title);
    } catch (err) {
      message('Could not add this image. ' + err.message);
    }
  }
  importing--;
  refresh();
}
// A click adds a Mod beside the frame. Dragging the tool chooses a location.
const modButton = $('#addMod'),
  ghost = $('#modGhost');
let modStart = null,
  draggedMod = false;
modButton.onpointerdown = (e) => {
  draggedMod = false;
  if (e.button !== 0 || !loaded || board.drag) return;
  modStart = { pointer: e.pointerId, x: e.clientX, y: e.clientY };
  modButton.setPointerCapture(e.pointerId);
};
modButton.onpointermove = (e) => {
  if (modStart?.pointer !== e.pointerId || Math.hypot(e.clientX - modStart.x, e.clientY - modStart.y) < 5)
    return;
  ghost.hidden = false;
  ghost.style.left = e.clientX + 'px';
  ghost.style.top = e.clientY + 'px';
};
function endModDrag() {
  ghost.hidden = true;
  modStart = null;
}
modButton.onpointercancel = endModDrag;
modButton.onpointerup = (e) => {
  if (modStart?.pointer !== e.pointerId) return;
  draggedMod = !ghost.hidden;
  endModDrag();
  if (draggedMod) {
    if (
      e.clientY > 0 &&
      e.clientX > 0 &&
      e.clientX < board.svg.clientWidth &&
      e.clientY < board.svg.clientHeight
    )
      addCard(null, 2.15, modDrop(e));
  }
};
modButton.onclick = (e) => {
  if (loaded && !board.drag && (!draggedMod || !e.detail)) addCard();
};
$('#files').onchange = (e) => {
  importPhotos(e.target.files);
  e.target.value = '';
};
window.addEventListener('paste', (e) => {
  if (prefs.home) return;
  if (!loaded) return;
  if (account.visible()) return;
  if (e.clipboardData.files.length) {
    e.preventDefault();
    const editor = !panel.hidden && $('#modEditor');
    importPhotos(e.clipboardData.files, null, editor ? board.node(editor.dataset.mod) : null);
    return;
  }
  if (editing(e.target) || !clipboard || board.drag) return;
  if (
    e.clipboardData.getData('application/x-visual-canvas') === clipboard.id ||
    e.clipboardData.getData('text/plain') === 'OpenDraw object ' + clipboard.id
  ) {
    e.preventDefault();
    duplicate(clipboard.nodes, ++pasteCount, clipboard.tags);
  }
});
window.addEventListener('dragover', (e) => {
  if (account.visible() || !e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();
  if (prefs.home) return;
  e.dataTransfer.dropEffect = 'copy';
  const editing = modDrop(e).existing;
  $('#dropLabel').textContent = editing
    ? editing.file
      ? 'Replace Mod image'
      : 'Add image to Mod'
    : 'Drop images to create Mods';
  $('#drop').hidden = false;
});
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) $('#drop').hidden = true;
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  $('#drop').hidden = true;
  if (!loaded) return;
  if(account.visible()) return;
  if (prefs.home) return;
  const drop = modDrop(e);
  importPhotos(e.dataTransfer.files, drop, drop.existing);
});

document.addEventListener(
  'pointerdown',
  (e) => {
    if (
      !panel.hidden &&
      $('#commentForm') &&
      e.target.closest('.generate') &&
      $('#commentForm textarea').value.trim()
    ) {
      $('#commentForm').requestSubmit();
    }
    if (!e.target.closest('#panel,#historyPanel,#versions,.settings,.imageType')) close();
  },
  true
);
document.addEventListener('keydown', (e) => {
  if (prefs.home || movingRender || e.defaultPrevented) return;
  if (e.target.closest('.canvases') && (editing(e.target) || ['Enter',' ','F2'].includes(e.key))) return;
  if (document.querySelector('dialog[open]') || !loaded || account.visible()) return;
  if (e.key === 'Escape') {
    if (modStart) {
      draggedMod = true;
      endModDrag();
    } else if (!panel.hidden || !historyPanel.hidden) close();
    else if (board.drag) board.cancel();
    else if (board.tool === 'pen' || board.editPath) useTool('select');
    else if (board.tool === 'comment') useTool('select');
    else useTool('select');
    return;
  }
  if (
    !panel.hidden &&
    $('#commentForm') &&
    e.key === 'Enter' &&
    !e.shiftKey &&
    !e.isComposing &&
    e.target.matches('textarea')
  ) {
    e.preventDefault();
    $('#commentForm').requestSubmit();
    return;
  }
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    if (!panel.hidden && $('#frameSize')) {
      $('#frameSize').requestSubmit();
      if (!panel.hidden) return;
    }
    exportDrawing();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    disk.flush();
    return;
  }
  if (editing(e.target) || board.drag) return;
  if ((board.tool === 'pen' || board.editPath) && e.key === 'Enter' && !e.target.closest('button')) {
    e.preventDefault();
    finishPath();
    return;
  }
  if (board.tool === 'pen' && ['Delete', 'Backspace'].includes(e.key)) {
    e.preventDefault();
    board.penStep();
    return;
  }
  const k = e.key.toLowerCase(),
    nodes = board.selection,
    selected = nodes.length === 1 ? nodes[0] : null;
  if (e.metaKey || e.ctrlKey) {
    if (k === 'z') {
      e.preventDefault();
      (e.shiftKey ? $('#forward') : $('#back')).click();
    }
    if (k === 'g') {
      e.preventDefault();
      if (nodes.length >= 2) board.setGroup(e.shiftKey);
      else message('Drag to select objects or Shift-click to add them.', 2400);
    }
    if (k === 'c' && nodes.length) rememberCopy(nodes);
    if (k === 'd' && nodes.length) {
      e.preventDefault();
      duplicate(nodes);
    }
    return;
  }
  if (e.code === 'Space') {
    if (e.target.closest('.download')) return;
    e.preventDefault();
    board.space = true;
    board.draw();
    return;
  }
  if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
    e.preventDefault();
    sidebar.step(e.code === 'BracketRight', e.shiftKey);
    return;
  }
  if (e.code === 'Digit1' && e.shiftKey) {
    fitCanvas();
    return;
  }
  const tool = {
    c: 'comment',
    p: 'pencil',
    b: 'pen',
    v: 'select',
    l: 'light',
    o: 'ellipse',
    r: 'box',
  }[k];
  if (tool) {
    useTool(tool === 'comment' && board.tool === 'comment' ? 'select' : tool);
    return;
  }
  if (k === 'f' && !e.repeat) $('#addFrame').click();
  if (k === 'm' && !e.repeat) {
    e.preventDefault();
    $('#addMod').click();
    return;
  }
  if (k === 'i') $('#files').click();
  if (board.selected === 'frame' && ['Backspace', 'Delete'].includes(e.key) && !e.repeat) {
    e.preventDefault();
    dropFrame();
    return;
  }
  if (k === '+' || k === '=') board.zoom(1.2);
  if (k === '-') board.zoom(1 / 1.2);
  if (!nodes.length) return;
  if (['Delete', 'Backspace'].includes(e.key)) {
    e.preventDefault();
    remove(nodes.map((o) => o.id));
  }
  if (nodes.length > 1 && e.key === 'Enter' && !e.target.closest('button')) editGroup();
  if (selected && e.key === 'Enter' && !e.target.closest('button'))
    selected.type === 'pen'
      ? board.editPen(selected.id)
      : openPanel(selected.id, board.nodes.get(selected.id));
  if (e.key.startsWith('Arrow')) {
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    const dx = (k === 'arrowleft' ? -1 : k === 'arrowright' ? 1 : 0) * step;
    const dy = (k === 'arrowup' ? -1 : k === 'arrowdown' ? 1 : 0) * step;
    for (const o of nodes) {
      o.x += dx / board.view.w;
      o.y += dy / board.view.h;
    }
    commit(e.repeat);
  }
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space') {
    board.space = false;
    if (board.drag?.type === 'pan') {
      board.drag = null;
      viewChanged();
    }
    board.draw();
  }
});
// Keep the sliding highlight aligned as the tool strip changes size.
for (const strip of document.querySelectorAll('#tools')) {
  const positionLens = () => {
    const current = strip.querySelector('[aria-pressed=true]');
    if (!current || !current.offsetWidth) return;
    strip.style.setProperty('--lens-x', current.offsetLeft + 'px');
    strip.style.setProperty('--lens-w', current.offsetWidth + 'px');
    strip.style.setProperty('--lens-h', current.offsetHeight + 'px');
  };
  new ResizeObserver(positionLens).observe(strip);
  new MutationObserver(positionLens).observe(strip, { subtree: true, attributeFilter: ['aria-pressed'] });
}
for (const pane of document.querySelectorAll('.glass,#panel,#historyPanel')) {
  pane.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse') return;
    pane.style.setProperty('--glint', event.clientX - pane.getBoundingClientRect().left + 'px');
  });
  pane.addEventListener('pointerleave', () => pane.style.removeProperty('--glint'));
}

import {autosave, example, exampleRender, importImage} from './local.js?v=c1af43f5bfa6';
const exampleDialog=$('#sample');
function sampleCanvas(){
  const canvas=createCanvas('Red Sail', {...example(),latest:exampleRender});
  setFrameTab(canvas,canvas.scene.frameId,'drawing');
  return canvas;
}
$('#see').onclick=()=>{
  const frame=frames(scene).find(f=>f.latest===exampleRender);
  if(!frame || board.outputs.has(frame.frameId))return exampleDialog.showModal();
  layers.get(frame.frameId).frameTabs.querySelector('[data-tab=render]').click();
};
exampleDialog.onclick=e=>{if(e.target===exampleDialog || e.target.closest('button'))exampleDialog.close()};
$('#help').onclick=()=>$('#guide').showModal();
$('#guide').onclick=e=>{if(e.target===$('#guide')||e.target.closest('button'))$('#guide').close()};
$('#freshSample').onclick=()=>{
  switchCanvas(sampleCanvas(),true);
  $('#guide').close();
};
async function startDemo(){
  let workspace;
  try{
    const stored=await disk.load();
    workspace=stored && readWorkspace(stored);
  }catch{
    message('Could not open the previous demo. Changes in this tab are temporary.',6800);
    disk.save=()=>saveStatus('error');
  }
  if(workspace?.ui)prefs=workspace.ui;
  if(workspace){
    canvases=workspace.canvases;
    // Older copies of the demo stored the sample sketch without its image.
    for(const canvas of canvases){
      if(canvas.drawingFrames)continue;
      const sail=canvas.scene.items.find(o=>o.id==='sail');
      const frame=sail && findFrame(canvas.scene,sail.ownerFrame);
      if(frame && !frame.latest){
        frame.latest=exampleRender;
        setFrameTab(canvas,frame.frameId,'drawing');
      }
    }
  }else canvases=[sampleCanvas()];
  loaded=true;busy=false;
  $('main').inert=false;
  openCanvas(canvases.find(c=>c.id===workspace?.current)||canvases[0]);
  if(!workspace)persist();else saveStatus('saved');
  if(!workspace&&innerWidth>=800) {
    board.selected='monet';board.draw();
  }
}
startDemo().catch(()=>message('The canvas could not start. Please reload the page.',8000));
$('#png').onclick=e=>{if(e.target===$('#png')||e.target.closest('button'))$('#png').close()}
