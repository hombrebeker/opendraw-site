import { connectable, groupMembers, groupOf, isLight, palette, setLayerOrder, stackedNodes } from '../scene.js?v=c1af43f5bfa6';
import { layerTree, packGroup, selectedLayers, siblings } from './layer-tree.js?v=c1af43f5bfa6';
import {
  center,
  frameBox,
  isMod,
  objectFrame,
  intersectsRect,
  pixelBox,
  rotate,
  rotatedBounds,
} from '../geometry.js?v=c1af43f5bfa6';

const all = (s) => [...s.items, ...s.photos];
export function expandGroups(scene, nodes) {
  const groups = new Set(nodes.map(groupOf).filter(Boolean));
  const chosen = new Set(nodes);
  return all(scene).filter((o) => chosen.has(o) || groups.has(groupOf(o)));
}

export function oneGroup(nodes) {
  const id = groupOf(nodes[0]);
  return !!id && nodes.every((o) => groupOf(o) === id);
}
export function regroup(nodes, ungroup) {
  if (nodes.length < 2 || (ungroup ? !nodes.some(groupOf) : oneGroup(nodes))) return false;
  const id = crypto.randomUUID();
  for (const o of nodes) {
    if (ungroup) {
      o.groups?.pop();
      if (!o.groups?.length) delete o.groups;
    } else o.groups = [...(o.groups || []), id];
  }
  return true;
}

// A Layers selection may be inside another group. Edit only the selected
// branch and leave the outer tags and reference targets intact.
export function groupSelection(scene, nodes, ungroup, focus) {
  if (nodes.length < 2) return false;
  const rows = selectedLayers(layerTree(scene), nodes, focus);
  if (ungroup) {
    const groups = new Set(rows.filter((r) => r.children).map((r) => r.id));
    if (!groups.size) return false;
    for (const o of nodes) if (o.groups) o.groups = o.groups.filter((id) => !groups.has(id));
    pruneGroups(scene);
    return true;
  }
  if (rows.length < 2 || !siblings(rows)) return false;
  const id = crypto.randomUUID();
  const depth = rows[0].depth;
  for (const o of nodes) {
    o.groups ??= [];
    o.groups.splice(o.groups.length - depth, 0, id);
  }
  packGroup(scene, groupOf(nodes[0]));
  return true;
}

// Ungrouping or deleting the last members removes the target. Leave the
// photo on the board without silently redirecting it to another subject.
export function pruneGroups(scene) {
  const nodes = all(scene);
  const groups = groupMembers(nodes);
  const targets = new Set(['frame', ...nodes.map((o) => o.id)]);
  for (const [id, members] of groups) if (members.length >= 2) targets.add(id);
  for (const o of nodes) {
    if (o.groups) {
      o.groups = o.groups.filter((id) => targets.has(id));
      if (!o.groups.length) delete o.groups;
    }
    if (o.target && !targets.has(o.target)) o.target = o.anchor = null;
  }
  scene.groupTags = scene.groupTags.filter((g) => targets.has(g.id));
  if (scene.layerOrder) setLayerOrder(scene, stackedNodes(scene));
}

// Assign fresh IDs to copied objects and groups. Internal arrows stay within
// the copy, while external references keep pointing at the original target.
export function cloneNodes(scene, nodes, tags = scene.groupTags || []) {
  const photos = nodes.filter(isMod).length;
  if (scene.photos.length + photos > 32 || scene.items.length + nodes.length - photos > 100) return null;
  const ids = new Map(nodes.map((o) => [o.id, crypto.randomUUID()]));
  const groups = new Map();
  // A photo can precede the members of its target in the clipboard.
  for (const [id, members] of groupMembers(nodes)) {
    if (members.length >= 2) groups.set(id, crypto.randomUUID());
  }
  const copiedTags = tags.filter((t) => groups.has(t.id));
  if ((scene.groupTags?.length || 0) + copiedTags.length > 132) return null;
  const original = stackedNodes(scene);
  const existing = new Set([...original.map((o) => o.id), ...groupMembers(original).keys()]);
  const copies = nodes.map((o) => {
    const n = structuredClone(o);
    delete n.layerIndex;
    n.id = ids.get(o.id);
    if (n.groups) {
      n.groups = n.groups.map((id) => groups.get(id)).filter(Boolean);
      if (!n.groups.length) delete n.groups;
    }
    if (ids.has(n.target)) n.target = ids.get(n.target);
    else if (groups.has(n.target)) n.target = groups.get(n.target);
    else if (n.target && n.target !== 'frame' && !existing.has(n.target)) n.target = n.anchor = null;
    if (n.target === 'frame' && scene.frameId && !scene.others.some((f) => f.frameId === n.targetFrame))
      n.targetFrame = scene.frameId;
    if (isMod(n)) n.ink = scene.photos.length % palette.length;
    (isMod(n) ? scene.photos : scene.items).push(n);
    return n;
  });
  for (const tag of copiedTags) {
    scene.groupTags.push({ ...tag, id: groups.get(tag.id) });
  }
  // Preserve paint order even when Shift-click selected the parts out of
  // order. Keep the returned array aligned with the input for drag origins.
  const rank = new Map(original.map((o, i) => [ids.get(o.id), i]));
  const ordered = copies.slice().sort((a, b) => rank.get(a.id) - rank.get(b.id));
  setLayerOrder(scene, [...original, ...ordered]);
  return copies;
}

// Cards are always visible. A wire belongs to the two ends it connects,
// including any member selected within the target group.
export function visibleConnections(scene, selection = [], frameSelected = false, linking = null) {
  const selected = new Set(selection.flatMap((node) => [node.id, ...(node.groups || [])]));
  const lines = new Set();
  for (const source of all(scene)) {
    if (source.id === linking) {
      lines.add(source.id);
      continue;
    }
    if (!source.target) continue;
    const targetSelected =
      source.target === 'frame'
        ? frameSelected && (!source.targetFrame || source.targetFrame === scene.frameId)
        : selected.has(source.target);
    if (targetSelected || selected.has(source.id)) lines.add(source.id);
  }
  return lines;
}

export function marquee(a, b) {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.max(1, Math.abs(a.x - b.x)),
    h: Math.max(1, Math.abs(a.y - b.y)),
  };
}

function intersection(a, b) {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.w, b.x + b.w) - x;
  const h = Math.min(a.y + a.h, b.y + b.h) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

function hitRect(o, view, rect) {
  if (o.type !== 'point') return intersectsRect(o, view, rect);
  const b = pixelBox(o, view);
  const radius = isLight(o) ? Math.max(13, b.w / 2) : 7;
  const c = center(b);
  return (
    Math.hypot(
      Math.max(rect.x - c.x, 0, c.x - rect.x - rect.w),
      Math.max(rect.y - c.y, 0, c.y - rect.y - rect.h)
    ) <= radius
  );
}

export function hitNodes(scene, view, rect) {
  // Only the part of a marquee on the object's own paper can pick it up.
  const hits = all(scene).filter((o) => {
    const frame = objectFrame(scene, o);
    const region = frame ? intersection(frameBox(scene, view, frame), rect) : rect;
    return region && hitRect(o, view, region);
  });
  return expandGroups(scene, hits);
}

export function memberBox(o, f) {
  const b = pixelBox(o, f);
  if (o.type !== 'point') return b;
  const r = isLight(o) ? Math.max(14, b.w / 2) : 7;
  const c = center(b);
  return { x: c.x - r, y: c.y - r, w: r * 2, h: r * 2 };
}
export function selectionBox(nodes, f) {
  const boxes = nodes.map((o) => rotatedBounds(memberBox(o, f), o.rotation));
  const x = Math.min(...boxes.map((b) => b.x)),
    y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
    h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
  };
}

export function groupLabel(scene, groups, id, names = layerTree(scene).names) {
  const index = [...groups.keys()].indexOf(id) + 1;
  return `Group ${index} · ${names.get(id) || groups.get(id).length + ' objects'}`;
}

// A direct hit wins over an unrelated group's empty space. In a gap shared
// by several groups, prefer the smallest visible outer group.
export function connectionTarget(scene, source, hitId, point, view, individual = false) {
  const nodes = all(scene);
  const groups = groupMembers(nodes);
  const hit = nodes.find((o) => o.id === hitId);
  let target = hitId;
  if (isMod(source) && !individual) {
    if (hit) {
      const group = groupOf(hit);
      if (group && !source.groups?.includes(group)) target = group;
    } else {
      let area = Infinity;
      for (const [id, members] of groups) {
        if (groupOf(members[0]) !== id || source.groups?.includes(id)) continue;
        const here = members.filter((o) => {
          const owner = objectFrame(scene, o);
          if (!owner) return true;
          const b = frameBox(scene, view, owner);
          return point.x >= b.x && point.x <= b.x + b.w && point.y >= b.y && point.y <= b.y + b.h;
        });
        if (!here.length) continue;
        const { x, y, w, h } = selectionBox(here, view);
        if (point.x < x || point.x > x + w || point.y < y || point.y > y + h || w * h >= area) continue;
        target = id;
        area = w * h;
      }
    }
  }
  if (
    !target &&
    point.x >= view.x &&
    point.x <= view.x + view.w &&
    point.y >= view.y &&
    point.y <= view.y + view.h
  )
    target = 'frame';
  return target && connectable(nodes, source.id, target, groups) ? target : null;
}

export const normalizeAngle = (angle, snap) => {
  const step = snap ? 15 : 0.1;
  const rounded = Math.round(angle / step) * step;
  return Number((((rounded + 900) % 360) - 180).toFixed(1));
};
const angle = (p, c) => (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI;

// Project the pointer displacement onto the original diagonal in screen
// pixels. Using one scale for both axes also works on non-square frames.
const scaleDelta = ({ w, h }, dx, dy) => (dx * w + dy * h) / (w * w + h * h);

export function resizeObject(o, { start, origin, box, grip, pivot }, p, view, shift) {
  const local = rotate({ x: p.x - start.x, y: p.y - start.y }, { x: 0, y: 0 }, -origin.rotation);
  const sx = grip.endsWith('w') ? -1 : 1;
  const sy = grip.startsWith('n') ? -1 : 1;
  const dx = sx * local.x,
    dy = sy * local.y;
  if (o.type === 'point' && isLight(o)) {
    const diameter = Math.max(2, box.w + dx + dy);
    o.w = diameter / view.w;
    o.h = diameter / view.h;
    return;
  }
  if (isMod(o)) {
    // Reference cards already scale proportionally around their centers.
    o.w = Math.max(42 / view.w, origin.w * (1 + 2 * scaleDelta(box, dx, dy)));
    o.h = (o.w * origin.h) / origin.w;
    return;
  }
  let w = Math.max(box.w + dx, 2);
  let h = Math.max(box.h + dy, 2);
  if (shift && box.w && box.h) {
    const scale = Math.max(2 / Math.max(box.w, box.h), 1 + scaleDelta(box, dx, dy));
    w = box.w * scale;
    h = box.h * scale;
  }
  // Move the center by half the size change to keep the far corner fixed.
  const c = rotate(
    { x: pivot.x + (sx * (w - box.w)) / 2, y: pivot.y + (sy * (h - box.h)) / 2 },
    pivot,
    origin.rotation
  );
  o.w = w / view.w;
  o.h = h / view.h;
  o.x = (c.x - view.x - w / 2) / view.w;
  o.y = (c.y - view.y - h / 2) / view.h;
}

// Keep one pivot for a whole gesture. Scale uniformly to preserve rotated
// objects and photos without introducing skew.
export function transformSelection(d, p, view, shift) {
  const { start, box, mode, grip } = d;
  const pivot = center(box);
  let scale = 1,
    rotation = 0;
  if (mode === 'rotate') rotation = normalizeAngle(angle(p, pivot) - angle(start, pivot), shift);
  if (mode === 'resize') {
    const sx = grip.endsWith('e') ? 1 : -1,
      sy = grip.startsWith('s') ? 1 : -1;
    pivot.x -= (sx * box.w) / 2;
    pivot.y -= (sy * box.h) / 2;
    scale = Math.max(0.01, 1 + scaleDelta(box, (p.x - start.x) * sx, (p.y - start.y) * sy));
  }
  d.rotation = rotation;
  d.nodes.forEach((o, i) => {
    const original = d.origins[i];
    if (mode === 'move') {
      o.x = original.x + (p.x - start.x) / view.w;
      o.y = original.y + (p.y - start.y) / view.h;
      return;
    }
    const c = rotate(center(pixelBox(original, view)), pivot, rotation);
    o.w = original.w * scale;
    o.h = original.h * scale;
    o.x =
      (pivot.x + (c.x - pivot.x) * scale - view.x) / view.w - (isMod(o) || o.type === 'point' ? 0 : o.w / 2);
    o.y =
      (pivot.y + (c.y - pivot.y) * scale - view.y) / view.h - (isMod(o) || o.type === 'point' ? 0 : o.h / 2);
    if (o.type !== 'point') o.rotation = normalizeAngle((original.rotation || 0) + rotation, false);
  });
}
