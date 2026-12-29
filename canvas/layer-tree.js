import { groupMembers, isLight, isMod, setLayerOrder, stackedNodes } from '../scene.js?v=c1af43f5bfa6';
import { objectFrame } from '../geometry.js?v=c1af43f5bfa6';

// Labels are a view of the scene. Never write guesses back to generation tags.
function subject(text) {
  const line = text?.trim().split(/[\r\n]|[.!?](?:\s|$)/, 1)[0].replace(/\s+/g, ' ') || '';
  const name = line.replace(/^(a|an|the)\s+/i, '') || line;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

// Keep useful imported names local. Camera counters and generated IDs
// are less helpful than the reference role.
export function imageTitle(filename = '') {
  const name = filename.split(/[\\/]/).at(-1).replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
  if (!/\p{L}/u.test(name) || /^(?:image|img|photo|dsc|screenshot|untitled)(?:[\s\d].*)?$/i.test(name) ||
      /^[a-f\d ]{20,}$/i.test(name)) return '';
  return subject(name).slice(0, 80);
}

function taggedName(o) {
  const tag = o?.tag?.trim();
  if (tag && !/^(object|background|light)$/i.test(tag)) return tag;
  return subject(o?.note) || (tag && !/^object$/i.test(tag) ? tag : '');
}

// Use a color only when the artist has chosen one. Default guide blue
// doesn't tell us anything about the subject.
function colorName(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map((v) => parseInt(v, 16));
  const high = Math.max(r, g, b), low = Math.min(r, g, b), range = high - low;
  if (high < 35) return 'Black';
  if (low > 230) return 'White';
  if (range < 24) return 'Gray';
  const sector = high === r ? (g - b) / range : high === g ? 2 + (b - r) / range : 4 + (r - g) / range;
  const hue = (sector * 60 + 360) % 360;
  if (hue < 15 || hue >= 345) return high > 220 && low > 130 ? 'Pink' : 'Red';
  if (hue < 45) return high < 170 ? 'Brown' : 'Orange';
  if (hue < 70) return 'Yellow';
  if (hue < 160) return 'Green';
  if (hue < 195) return 'Teal';
  if (hue < 255) return 'Blue';
  return hue < 305 ? 'Purple' : 'Pink';
}

function strokeName(o, w, h) {
  const points = o.points;
  const [x, y] = points[0], [endX, endY] = points.at(-1);
  const dx = (endX - x) * w, dy = (endY - y) * h;
  const size = Math.hypot(w, h);
  if (Math.hypot(dx, dy) > size * 0.9 &&
      points.every(([a, b]) => Math.abs((a - x) * w * dy - (b - y) * h * dx) < size * size * 0.04))
    return 'Line';
  if (points.length >= 9 && Math.hypot(dx, dy) < size * 0.14 &&
      points.every(([a, b]) => Math.abs(Math.hypot(a - 0.5, b - 0.5) - 0.5) < 0.09))
    return Math.abs(w - h) < size * 0.1 ? 'Drawn circle' : 'Drawn ellipse';
  return 'Freehand drawing';
}

function shapeName(o, scene) {
  const w = o.w * scene.width, h = o.h * scene.height;
  const equal = Math.abs(w - h) < Math.max(w, h) * 0.04;
  if (o.type === 'box') {
    if (o.paint?.radius) return equal ? 'Rounded square' : 'Rounded rectangle';
    return equal ? 'Square' : 'Rectangle';
  }
  if (o.type === 'ellipse') return equal ? 'Circle' : 'Ellipse';
  if (o.type === 'point') return 'Point';
  if (o.type === 'pencil') return strokeName(o, w, h);
  const straight = o.anchors.every((p) => [p.in, p.out].every((q) => q.x === p.x && q.y === p.y));
  if (!o.closed) return straight ? (o.anchors.length === 2 ? 'Line' : 'Polyline') : 'Curve';
  if (o.subpaths?.length) return 'Compound path';
  return straight ? ['Triangle', 'Quadrilateral', 'Pentagon', 'Hexagon'][o.anchors.length - 3] || 'Polygon' : 'Closed curve';
}

export function objectName(o, scene) {
  if (isMod(o)) return subject(o.roleDetail) || o.imageTitle ||
    (o.file ? (o.role === 'Other' ? 'Image' : o.role) + ' reference' : 'Mod');
  const name = taggedName(o);
  if (name) return name;
  const shape = shapeName(o, scene);
  const paint = o.paint;
  const color = (paint?.fillOpacity !== 0 && paint?.fill) || (paint?.strokeWidth !== 0 && paint?.stroke);
  return color ? colorName(color) + ' ' + shape.toLowerCase() : shape;
}

function groupName(tag, children) {
  const name = taggedName(tag);
  if (name) return name;
  const subjects = children.filter((child) => child.named);
  const parts = subjects.length ? subjects : children;
  const labels = [...new Set(parts.map((child) => child.base.split(/\s+(?:with|at|in|on|from|under)\s+/i, 1)[0]))];
  if (labels.length === 1) return parts.length === 1 ? labels[0] : labels[0] + ' × ' + parts.length;
  // Keep the title steady when the members trade places.
  labels.sort();
  return labels.slice(0, 2).join(' & ') + (labels.length > 2 ? ' +' + (labels.length - 2) : '');
}

// The stack can change without changing which of two circles is Circle 1.
// Old drafts start in their saved order. Copies get a fresh position.
export function indexLayers(scene) {
  const nodes = stackedNodes(scene);
  let next = Math.max(0, ...nodes.map((o) => o.layerIndex || 0));
  for (const o of nodes) o.layerIndex ??= ++next;
}

// Rows run front to back. Member arrays run back to front, like the saved
// scene, so a selected group can be copied without reversing its children.
export function layerTree(scene) {
  const root = { children: [], depth: -1, names: new Map() };
  const groups = new Map();
  const tags = new Map(scene.groupTags.map((tag) => [tag.id, tag]));
  for (const o of stackedNodes(scene).reverse()) {
    let parent = root;
    for (let i = (o.groups?.length || 0) - 1; i >= 0; i--) {
      const id = o.groups[i];
      if (!groups.has(id)) {
        const group = { id, parent, depth: parent.depth + 1, children: [], nodes: [], icon: 'layerGroup' };
        groups.set(id, group);
        parent.children.push(group);
      }
      const group = groups.get(id);
      // Older drafts can contain a partially ungrouped branch. Never
      // duplicate its members or create a cycle in the displayed tree.
      if (group.parent !== parent) continue;
      group.nodes.unshift(o);
      parent = group;
    }
    parent.children.push({
      id: o.id, parent, depth: parent.depth + 1, nodes: [o], base: objectName(o, scene),
      named: !!(taggedName(o) || o.roleDetail?.trim() || o.imageTitle),
      icon: isMod(o) ? 'mod' : isLight(o) ? 'light' : o.type === 'point' ? 'ellipse' : o.type,
    });
  }
  function label(children) {
    const byName = new Map();
    for (const child of children) {
      if (child.children) {
        label(child.children);
        const tag = tags.get(child.id);
        child.base = groupName(tag, child.children);
        child.named = !!taggedName(tag) || child.children.some((c) => c.named);
      }
      if (!byName.has(child.base)) byName.set(child.base, []);
      byName.get(child.base).push(child);
    }
    for (const peers of byName.values()) {
      // Suffixes belong to identities, not positions in the stack.
      const first = (row) => Math.min(...row.nodes.map((o) => o.layerIndex || 0));
      peers.sort((a, b) => first(a) - first(b) || a.id.localeCompare(b.id));
      peers.forEach((row, i) => {
        row.name = row.base + (peers.length > 1 ? ' ' + (i + 1) : '');
        root.names.set(row.id, row.name);
      });
    }
  }
  label(root.children);
  return root;
}

// Frames organize the sidebar only. The saved stack and group depths used
// for grouping, copying and rendering still describe the artwork itself.
export function layersByFrame(scene) {
  const root = layerTree(scene);
  if (!scene.frameId) return root;
  // Focusing a frame swaps it into scene. Keep the list in canvas order.
  const frames = [scene, ...scene.others].sort((a, b) =>
    a.left - b.left || a.top - b.top || a.frameId.localeCompare(b.frameId));
  const containers = new Map(frames.map(({ frameId, name }) => [frameId, {
    id: 'frame:' + frameId, frameId, name, icon: 'frame', depth: 0, parent: root, children: [], nodes: [],
  }]));
  function indent(row) {
    row.depth++;
    row.children?.forEach(indent);
  }
  const owner = (o) => o.ownerFrame === undefined ? objectFrame(scene, o)?.frameId : o.ownerFrame;
  const loose = [];
  for (const row of root.children) {
    // A group spanning frames stays together at canvas level.
    const [first, ...rest] = row.nodes;
    const frame = containers.get(owner(first));
    if (!frame || rest.some((o) => owner(o) !== frame.frameId)) {
      loose.push(row);
      continue;
    }
    row.parent = frame;
    indent(row);
    frame.children.push(row);
    frame.nodes.push(...row.nodes);
  }
  root.children = [...containers.values(), ...loose];
  return root;
}

export function selectedLayers(root, selection, focus) {
  const ids = new Set(selection.map((o) => o.id));
  const rows = [];
  function visit(parent) {
    for (const row of parent.children) {
      if (row.frameId) visit(row);
      else if (row.children && focus && row.id !== focus && row.nodes.some((o) => o.groups.includes(focus))) visit(row);
      else if (row.nodes.every((o) => ids.has(o.id))) rows.push(row);
      else if (row.children) visit(row);
    }
  }
  if (ids.size) visit(root);
  return rows;
}

export function siblings(rows) {
  if (!rows.length || rows.some((row) => row.frameId || row.parent !== rows[0].parent)) return null;
  return rows[0].parent.children.filter((row) => !row.frameId);
}

export function selectedGroup(scene, selection, focus) {
  if (selection.length < 2 || !selection[0].groups) return null;
  const groups = groupMembers([...scene.items, ...scene.photos]);
  const exact = (id) => groups.get(id)?.length === selection.length && selection.every((o) => o.groups?.includes(id));
  return exact(focus) ? focus : selection[0].groups.findLast(exact);
}

function flatten(row) {
  return row.children ? row.children.flatMap(flatten) : row.nodes;
}

// Move only these siblings. The destination is a gap in the original list.
// Reorder the actual scene, never just the labels or the selection.
export function moveLayers(scene, rows, gap) {
  const list = siblings(rows);
  if (!list || !Number.isInteger(gap) || gap < 0 || gap > list.length) return false;
  const keep = (row) => !rows.includes(row);
  const next = [...list.slice(0, gap).filter(keep), ...list.filter((r) => !keep(r)), ...list.slice(gap).filter(keep)];
  if (list.every((row, i) => row === next[i])) return false;
  const stack = stackedNodes(scene);
  const members = new Set(list.flatMap((row) => row.nodes));
  const replacement = next.flatMap(flatten);
  // Child moves leave every unrelated stack position untouched.
  setLayerOrder(scene, stack.map((o) => members.has(o) ? replacement.pop() : o));
  return true;
}

// Keep the frontmost existing member's position. Drawing a detail in a
// background group must not raise the group over the foreground.
export function packGroup(scene, id, addition = null) {
  const stack = stackedNodes(scene);
  const root = layerTree(scene);
  const group = root.children.find((row) => row.id === id);
  if (!group) return;
  const member = (o) => group.nodes.includes(o);
  const front = stack.findLastIndex((o) => o !== addition && member(o));
  const rest = (o) => !member(o);
  const next = [...stack.slice(0, front).filter(rest), ...flatten(group).reverse(), ...stack.slice(front + 1).filter(rest)];
  if (stack.some((o, i) => o !== next[i])) setLayerOrder(scene, next);
}
