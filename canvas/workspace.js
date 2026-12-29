import {
  activeScene,
  blank,
  imageName,
  insideFrame,
  reframe,
  stationaryNodes,
  validateScene,
} from '../scene.js?v=c1af43f5bfa6';
import { frameBox, objectFrame, isMod } from '../geometry.js?v=c1af43f5bfa6';
import { cloneNodes, pruneGroups } from './selection.js?v=c1af43f5bfa6';

export { frameBox };

export const numbered = (what, n) => what + ' ' + String(n).padStart(2, '0');
export const frames = (scene) => [scene, ...(scene.others || [])];
export const findFrame = (scene, id) => frames(scene).find((f) => f.frameId === id);

// The selected tab is a view preference, separate from undo and the render job.
// Frames with a result default to Render unless the user returned to Drawing.
export function setFrameTab(canvas, id, tab) {
  const drawing = new Set(canvas.drawingFrames);
  if (tab === 'drawing') drawing.add(id);
  else drawing.delete(id);
  canvas.drawingFrames = [...drawing];
}

function frameInfo({
  frameId,
  left,
  top,
  name,
  width,
  height,
  ratio,
  prompt,
  imageType,
  imageIdea,
  base,
  latest,
}) {
  return { frameId, left, top, name, width, height, ratio, prompt, imageType, imageIdea, base, latest };
}

export function createCanvas(name, data = {}) {
  const scene = {
    ...blank(),
    ...data.scene,
    frameId: crypto.randomUUID(),
    left: 0,
    top: 0,
    latest: data.latest || null,
    others: [],
  };
  for (const o of [...scene.items, ...scene.photos]) if (o.target === 'frame') o.targetFrame = scene.frameId;
  for (const photo of scene.photos) delete photo.referenceOnly;
  for (const pin of scene.comments) if (pin.surface === 'render') pin.renderFrame = scene.frameId;
  return {
    id: data.workspaceId || crypto.randomUUID(),
    name,
    scene,
    pos: data.pos,
    penPoints: data.penPoints,
  };
}

export function addFrame(scene, left, top) {
  let n = frames(scene).length + 1;
  while (frames(scene).some((f) => f.name === numbered('Frame', n))) n++;
  const frame = frameInfo({
    ...blank(),
    frameId: crypto.randomUUID(),
    left,
    top,
    name: numbered('Frame', n),
    width: scene.width,
    height: scene.height,
    ratio: scene.ratio,
    latest: null,
  });
  scene.others.push(frame);
  return frame;
}

// Resolve new drawings and changes to frame geometry. A canvas drop stays
// explicit so edits, focus changes and reloads cannot snap it back.
export function assignFrameOwners(scene) {
  if (!scene.frameId) return;
  for (const o of [...scene.items, ...scene.photos]) {
    if (o.ownerFrame === null) continue;
    const owner = objectFrame(scene, o);
    if (owner) o.ownerFrame = owner.frameId;
    else delete o.ownerFrame;
  }
}

export function focusFrame(scene, view, id) {
  const index = scene.others.findIndex((f) => f.frameId === id);
  if (index < 0) return view;
  assignFrameOwners(scene);
  const next = scene.others[index];
  const box = frameBox(scene, view, next);
  const old = frameInfo(scene);
  // reframe reads the previous dimensions and transforms each node in place.
  reframe(scene, { ...scene }, next.width, next.height, next.left - old.left, next.top - old.top);
  scene.others[index] = old;
  Object.assign(scene, next);
  return box;
}

// Start a duplicate on top of its source. The existing frame drag moves
// only the new nodes, holding the originals in place in world coordinates.
export function duplicateFrame(scene, fixed = stationaryNodes(scene)) {
  const stationary = new Set(fixed.map((entry) => entry.node));
  const originals = [...scene.items, ...scene.photos];
  const contents = originals.filter((o) => !stationary.has(o));
  const members = new Set(contents.map((o) => o.id));
  const pins = scene.comments.filter((pin) =>
    pin.surface === 'frame'
      ? insideFrame(pin)
      : pin.surface === 'render'
        ? pin.renderFrame === scene.frameId
        : members.has(pin.surface)
  );
  if (scene.comments.length + pins.length > 100) return null;
  const held = [...originals, ...scene.comments.filter((pin) => pin.surface === 'frame')].map((node) => ({
    node,
    x: node.x,
    y: node.y,
  }));
  const copies = cloneNodes(scene, contents);
  if (!copies) return null;
  const ids = new Map(contents.map((node, i) => [node.id, copies[i].id]));
  assignFrameOwners(scene);
  const source = frameInfo(scene);
  const taken = new Set(frames(scene).map((f) => f.name));
  let n = 2;
  if (/^Frame \d+$/.test(source.name)) {
    while (taken.has(numbered('Frame', n))) n++;
    scene.name = numbered('Frame', n);
  } else {
    const stem = source.name.replace(/ copy( \d+)?$/, '').slice(0, 68);
    scene.name = stem + ' copy';
    while (taken.has(scene.name)) scene.name = stem + ' copy ' + n++;
  }
  scene.others.push(source);
  scene.frameId = crypto.randomUUID();
  scene.latest = scene.base = null;
  for (const [i, o] of copies.entries()) {
    if (o.ownerFrame === source.frameId) o.ownerFrame = scene.frameId;
    if (isMod(o)) o.ink = contents[i].ink;
    if (o.target === 'frame') o.targetFrame = scene.frameId;
  }
  for (const pin of pins) {
    // Render pixels stay with the source. Keep their corrections on the
    // same location of the new drawing until it has a result of its own.
    const copy = { ...pin, id: crypto.randomUUID(), surface: ids.get(pin.surface) || 'frame' };
    delete copy.renderFrame;
    scene.comments.push(copy);
  }
  return held;
}

export function removeFrame(scene, view) {
  if (!scene.others.length) return view;
  const id = scene.frameId;
  for (const o of [...scene.items, ...scene.photos]) {
    if (o.target === 'frame' && o.targetFrame === id) {
      o.target = o.anchor = null;
      delete o.targetFrame;
    }
  }
  detachOutput(scene, scene);
  const next = focusFrame(scene, view, scene.others[0].frameId);
  scene.others = scene.others.filter((f) => f.frameId !== id);
  assignFrameOwners(scene);
  return next;
}

export function detachOutput(scene, frame) {
  frame.latest = frame.base = null;
  for (const pin of scene.comments) {
    if (pin.surface !== 'render' || pin.renderFrame !== frame.frameId) continue;
    pin.surface = 'frame';
    pin.x = (frame.left - scene.left + pin.x * frame.width) / scene.width;
    pin.y = (frame.top - scene.top + pin.y * frame.height) / scene.height;
    delete pin.renderFrame;
  }
}

// Keep unrelated frames, links and notes out of both the submitted job and
// the scene saved alongside its render. Partial groups can lose their last peer.
export function frameJob(scene) {
  const job = structuredClone(activeScene(scene));
  for (const o of [...job.items, ...job.photos]) {
    if (o.target === 'frame' && o.targetFrame && o.targetFrame !== scene.frameId) o.target = o.anchor = null;
  }
  pruneGroups(job);
  for (const p of job.photos) {
    const owner = objectFrame(scene, p);
    if (p.target && owner && owner !== scene) p.referenceOnly = true;
  }
  return validateScene(job);
}

function check(ok) {
  if (!ok) throw new Error('Invalid canvas data.');
}
const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(id);
const finite = (n) => Number.isFinite(n) && Math.abs(n) <= 1e10;

function readCanvas(canvas) {
  const { id, name, scene, pos, penPoints } = canvas;
  check(validId(id) && typeof name === 'string' && name.trim() && name.length <= 80);
  check(Array.isArray(scene.others));
  const ids = new Set();
  const readFrame = (data) => {
    const { frameId, left, top, latest } = data;
    check(validId(frameId) && !ids.has(frameId) && finite(left) && finite(top));
    ids.add(frameId);
    check(latest === null || (typeof latest === 'string' && imageName.test(latest)));
    const meta = validateScene({ ...blank(), ...frameInfo(data) }, true);
    return frameInfo({ ...meta, frameId, left, top, latest, prompt: data.prompt });
  };
  const clean = { ...validateScene(scene, true), ...readFrame(scene), others: scene.others.map(readFrame) };
  for (const key of ['items', 'photos']) {
    const original = new Map(scene[key].map((o) => [o.id, o]));
    clean[key].forEach((o) => {
      const owner = original.get(o.id).ownerFrame;
      if (ids.has(owner)) o.ownerFrame = owner;
      if (o.target !== 'frame') return;
      const target = original.get(o.id).targetFrame;
      check(ids.has(target));
      o.targetFrame = target;
    });
  }
  assignFrameOwners(clean);
  clean.comments.forEach((pin, i) => {
    if (pin.surface !== 'render') return;
    const target = scene.comments[i].renderFrame;
    check(ids.has(target));
    pin.renderFrame = target;
  });
  const result = { id, name: name.trim(), scene: clean };
  if (Array.isArray(canvas.drawingFrames))
    result.drawingFrames = [...new Set(canvas.drawingFrames.filter((id) => ids.has(id)))];
  if (
    pos?.version === 2 &&
    finite(pos.width) &&
    finite(pos.height) &&
    ['x', 'y', 'w', 'h', 'z'].every((k) => finite(pos.view?.[k]))
  ) {
    const { x, y, w, h, z } = pos.view;
    result.pos = { version: 2, width: pos.width, height: pos.height, view: { x, y, w, h, z } };
    if (finite(pos.layerInset)) result.pos.layerInset = pos.layerInset;
  }
  if (
    Array.isArray(penPoints) &&
    penPoints.length &&
    penPoints.length <= 512 &&
    penPoints.every((p) => [p, p?.in, p?.out].every((h) => finite(h?.x) && finite(h?.y)))
  ) {
    const point = ({ x, y }) => ({ x, y });
    result.penPoints = penPoints.map((p) => ({ ...point(p), in: point(p.in), out: point(p.out) }));
  }
  return result;
}

// Both the local server and editor read the same versioned, validated format.
// Deleting a file in Home also closes its tab. Keep a valid editor target
// behind Home without opening closed files or creating an unwanted blank one.
export function removeCanvas(workspace, id) {
  if (workspace.pending?.canvasId === id) return null;
  const canvases = workspace.canvases.filter(c => c.id !== id);
  if (canvases.length === workspace.canvases.length) return null;
  const open = (workspace.ui?.open || []).filter(tab => tab !== id);
  const current = workspace.current === id
    ? open.at(-1) ?? canvases.at(-1)?.id ?? null
    : workspace.current;
  return {...workspace, canvases, current, ui: {...workspace.ui, home:true, open}};
}

export function readWorkspace(data) {
  check(data?.version === 2 && Array.isArray(data.canvases));
  const canvases = data.canvases.map(readCanvas);
  const ids = new Set(canvases.map((c) => c.id));
  const empty = !canvases.length && data.current === null && !data.pending &&
    data.ui?.home === true && Array.isArray(data.ui.open) && !data.ui.open.length;
  check(empty || (ids.has(data.current) && ids.size === canvases.length));
  let pending = null;
  if (data.pending) {
    const { canvasId, frameId, previous } = data.pending;
    check(validId(canvasId) && validId(frameId) && (!previous || imageName.test(previous)));
    pending = { canvasId, frameId, previous };
  }
  const workspace = { version: 2, canvases, current: data.current, pending };
  // Invalid or stale view preferences should never prevent restoring artwork.
  if (data.ui && Array.isArray(data.ui.open)) {
    const open = [...new Set(data.ui.open.filter(id=>ids.has(id)))];
    const home = data.ui.home === true;
    if (!home && !open.includes(data.current)) open.push(data.current);
    workspace.ui = {open,home,dark:data.ui.dark===true};
    if (data.ui.layersCollapsed === true) workspace.ui.layersCollapsed = true;
    if (validId(data.ui.dismissedDraft)) workspace.ui.dismissedDraft = data.ui.dismissedDraft;
  }
  return workspace;
}
