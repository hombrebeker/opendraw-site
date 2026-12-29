import { expandGroups, regroup } from './selection.js?v=c1af43f5bfa6';
import { packGroup } from './layer-tree.js?v=c1af43f5bfa6';
import {
  center,
  objectFrame,
  overlaps,
  penContours,
  pixelBox,
  project,
  rotate,
  rotatedBounds,
} from '../geometry.js?v=c1af43f5bfa6';
import { groupOf, isLight } from '../scene.js?v=c1af43f5bfa6';

// The tolerance is in screen pixels, approximately one rendered stroke.
// Sampling affects only contact tests. The actual Bézier paths never change.
const stroke = 1.7;
const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
function distanceToSegment(p, a, b) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return (p.x - a.x - t * dx) ** 2 + (p.y - a.y - t * dy) ** 2;
}

function flatten(points, a, b, c, d, depth = 0) {
  if (depth >= 9 || (distanceToSegment(b, a, d) < 0.04 && distanceToSegment(c, a, d) < 0.04)) {
    points.push(d);
    return;
  }
  const ab = midpoint(a, b),
    bc = midpoint(b, c),
    cd = midpoint(c, d);
  const left = midpoint(ab, bc),
    right = midpoint(bc, cd),
    mid = midpoint(left, right);
  flatten(points, a, ab, left, mid, depth + 1);
  flatten(points, mid, right, cd, d, depth + 1);
}

function outline(o, b) {
  const pivot = center(b);
  const point = (p) => rotate(project(p, b), pivot, o.rotation);
  const closed = o.type === 'pen' ? o.closed : o.type !== 'pencil' || o.points.length > 2;
  let paths;
  if (o.type === 'pen') {
    paths = penContours(o).map((path) => {
      const points = [point(path[0])];
      for (let i = 1; i < path.length + Number(closed); i++) {
        const a = path[i - 1],
          z = path[i % path.length];
        flatten(points, points.at(-1), point(a.out), point(z.in), point(z));
      }
      return points;
    });
  } else {
    let coords;
    if (o.type === 'ellipse') {
      const n = Math.max(16, Math.min(512, 4 * Math.ceil(Math.sqrt(Math.max(b.w, b.h)))));
      coords = Array.from({ length: n }, (_, i) => {
        const angle = (i * Math.PI * 2) / n;
        return [0.5 + 0.5 * Math.cos(angle), 0.5 + 0.5 * Math.sin(angle)];
      });
    } else
      coords =
        o.type === 'box'
          ? [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 1],
            ]
          : o.points;
    const points = coords.map(([x, y]) => point({ x, y }));
    if (closed) points.push(points[0]);
    paths = [points];
  }
  const edges = [];
  for (const path of paths) for (let i = 1; i < path.length; i++) edges.push([path[i - 1], path[i]]);
  return { closed, paths, edges };
}

function contains(shape, p) {
  if (!shape.closed) return false;
  let inside = false;
  // Even-odd fill preserves holes in previously saved compound paths.
  for (const [a, b] of shape.edges)
    if (a.y > p.y !== b.y > p.y && p.x < a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y)) inside = !inside;
  return inside;
}
const side = (a, b, p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
function touches(a, b) {
  if (a.paths.some((path) => contains(b, path[0])) || b.paths.some((path) => contains(a, path[0])))
    return true;
  for (const [p, q] of a.edges)
    for (const [r, s] of b.edges) {
      if (
        Math.max(p.x, q.x) + stroke < Math.min(r.x, s.x) ||
        Math.max(r.x, s.x) + stroke < Math.min(p.x, q.x) ||
        Math.max(p.y, q.y) + stroke < Math.min(r.y, s.y) ||
        Math.max(r.y, s.y) + stroke < Math.min(p.y, q.y)
      )
        continue;
      if (side(p, q, r) * side(p, q, s) < 0 && side(r, s, p) * side(r, s, q) < 0) return true;
      if (
        Math.min(
          distanceToSegment(p, r, s),
          distanceToSegment(q, r, s),
          distanceToSegment(r, p, q),
          distanceToSegment(s, p, q)
        ) <=
        stroke * stroke
      )
        return true;
    }
  return false;
}

const drawing = (o) => o.type !== 'point' && !isLight(o);
export function groupDrawing(scene, drawn, view = { x: 0, y: 0, w: scene.width, h: scene.height }) {
  if (!drawing(drawn) || groupOf(drawn)) return null;
  const box = pixelBox(drawn, view),
    bounds = rotatedBounds(box, drawn.rotation);
  const search = {
    x: bounds.x - stroke,
    y: bounds.y - stroke,
    w: bounds.w + 2 * stroke,
    h: bounds.h + 2 * stroke,
  };
  const owner = objectFrame(scene, drawn);
  let shape;
  const hits = scene.items.filter((o) => {
    if (o === drawn || !drawing(o)) return false;
    const b = pixelBox(o, view);
    if (!overlaps(search, rotatedBounds(b, o.rotation))) return false;
    if (objectFrame(scene, o) !== owner) return false;
    shape ??= outline(drawn, box);
    return touches(shape, outline(o, b));
  });
  if (!hits.length) return null;

  // Reuse shared groups so their tags and reference assignments grow with
  // the drawing. A bridge between multiple groups preserves both as children.
  const shared = hits[0].groups?.filter((id) => hits.every((o) => o.groups?.includes(id)));
  if (shared?.length) drawn.groups = shared;
  else regroup([...expandGroups(scene, hits), drawn]);
  packGroup(scene, groupOf(drawn), drawn);
  return drawn;
}
