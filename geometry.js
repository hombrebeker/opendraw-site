// Geometry is computed in pixels so that rotating in a wide frame preserves angles.
export const center = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
export const radians = (angle) => ((angle || 0) * Math.PI) / 180;

export function rotate(p, pivot, angle) {
  if (!angle) return p;
  const a = radians(angle),
    c = Math.cos(a),
    s = Math.sin(a);
  const x = p.x - pivot.x,
    y = p.y - pivot.y;
  return { x: pivot.x + x * c - y * s, y: pivot.y + x * s + y * c };
}

export function rotatedBounds(b, angle, pivot = center(b)) {
  if (!angle) return b;
  const a = radians(angle),
    c = Math.abs(Math.cos(a)),
    s = Math.abs(Math.sin(a));
  const w = b.w * c + b.h * s,
    h = b.w * s + b.h * c;
  const p = rotate(center(b), pivot, angle);
  return { x: p.x - w / 2, y: p.y - h / 2, w, h };
}

export function project(p, b) {
  return { x: b.x + p.x * b.w, y: b.y + p.y * b.h };
}

export function mapAnchors(anchors, fn) {
  return anchors.map((a) => ({ ...fn(a), in: fn(a.in), out: fn(a.out) }));
}
export function penContours(o) {
  return [o.anchors, ...(o.subpaths || [])];
}

function* segments(anchors, closed) {
  for (let i = 1; i < anchors.length + Number(closed); i++) {
    const a = anchors[i - 1],
      b = anchors[i % anchors.length];
    yield [a, a.out, b.in, b];
  }
}
export function penPath(anchors, closed = false) {
  if (!anchors.length) return '';
  let d = `M${anchors[0].x} ${anchors[0].y}`;
  for (const [, a, b, p] of segments(anchors, closed)) d += ` C${a.x} ${a.y} ${b.x} ${b.y} ${p.x} ${p.y}`;
  return closed ? d + ' Z' : d;
}

function cubic([a, b, c, d], t) {
  const u = 1 - t;
  const at = (k) => u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k];
  return { x: at('x'), y: at('y') };
}
// Roots of the first derivative split a cubic into monotone spans.
function extrema([a, b, c, d]) {
  const ts = [];
  for (const k of ['x', 'y']) {
    const A = -a[k] + 3 * b[k] - 3 * c[k] + d[k];
    const B = 2 * (a[k] - 2 * b[k] + c[k]);
    const C = b[k] - a[k];
    if (Math.abs(A) < 1e-10) {
      if (B) ts.push(-C / B);
    } else {
      const root = Math.sqrt(B * B - 4 * A * C);
      ts.push((-B + root) / (2 * A), (-B - root) / (2 * A));
    }
  }
  return ts.filter((t) => t > 0 && t < 1);
}

// Fit to the visible curve, including extrema between anchors. Control points
// can lie outside this box. Re-centering a rotated path keeps other anchors fixed.
export function penGeometry(anchors, closed, frame, rotation = 0, pivot, subpaths = []) {
  const contours = [anchors, ...subpaths];
  const points = contours.flat();
  for (const contour of contours) {
    for (const curve of segments(contour, closed))
      for (const t of extrema(curve)) points.push(cubic(curve, t));
  }
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  const w = Math.max(1, Math.max(...xs) - x),
    h = Math.max(1, Math.max(...ys) - y);
  const mid = rotate(center({ x, y, w, h }), pivot, rotation);
  const local = (path) => mapAnchors(path, (p) => ({ x: (p.x - x) / w, y: (p.y - y) / h }));
  return {
    x: (mid.x - w / 2 - frame.x) / frame.w,
    y: (mid.y - h / 2 - frame.y) / frame.h,
    w: w / frame.w,
    h: h / frame.h,
    closed,
    anchors: local(anchors),
    ...(subpaths.length ? { subpaths: subpaths.map(local) } : {}),
  };
}

export function overlaps(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function lineHits(a, b, frame) {
  let enter = 0,
    exit = 1;
  for (const [p, d, max] of [
    [a.x, b.x - a.x, frame.w],
    [a.y, b.y - a.y, frame.h],
  ]) {
    if (!d) {
      if (p < 0 || p > max) return false;
    } else {
      const t = -p / d,
        s = (max - p) / d;
      enter = Math.max(enter, Math.min(t, s));
      exit = Math.min(exit, Math.max(t, s));
    }
  }
  return enter <= exit;
}

function penHits(contours, closed, frame) {
  // Test the actual curve at the four frame edges. Count crossings of a
  // horizontal ray from (0,0) for a closed shape that encloses the frame.
  let inside = false;
  for (const anchors of contours)
    for (const curve of segments(anchors, closed)) {
      const ts = [0, ...extrema(curve).sort((a, b) => a - b), 1];
      let a = curve[0];
      for (let i = 1; i < ts.length; i++) {
        const b = cubic(curve, ts[i]);
        if (a.x >= 0 && a.x <= frame.w && a.y >= 0 && a.y <= frame.h) return true;
        for (const [key, edge, other, limit] of [
          ['x', 0, 'y', frame.h],
          ['x', frame.w, 'y', frame.h],
          ['y', 0, 'x', frame.w],
          ['y', frame.h, 'x', frame.w],
        ]) {
          const above = (point) => point[key] > edge;
          if (above(a) === above(b)) continue;
          let lo = ts[i - 1],
            hi = ts[i];
          for (let j = 0; j < 36; j++) {
            const mid = (lo + hi) / 2;
            if (above(cubic(curve, mid)) === above(a)) lo = mid;
            else hi = mid;
          }
          const value = cubic(curve, (lo + hi) / 2)[other];
          if (value >= 0 && value <= limit) return true;
          if (closed && key === 'y' && edge === 0 && value > 0) inside = !inside;
        }
        a = b;
      }
    }
  return inside;
}

// Existing image cards and text-only Mods share placement and editing.
export const isMod = (o) => o?.type === 'mod' || Boolean(o?.file);

// Exclude the card's caption and connection dot from its footprint.
export function footprint(o) {
  return isMod(o) || o.type === 'point' ? { x: o.x - o.w / 2, y: o.y - o.h / 2, w: o.w, h: o.h } : o;
}
export function pixelBox(o, frame) {
  const b = footprint(o);
  return { ...project(b, frame), w: b.w * frame.w, h: b.h * frame.h };
}

// A canvas has one shared set of objects. The editor works in fractions of
// the focused frame, while frame origins live in canvas pixels at all times.
export function frameBox(scene, view, frame) {
  if (scene === frame) return { ...view };
  const scale = view.w / scene.width;
  return {
    x: view.x + (frame.left - scene.left) * scale,
    y: view.y + (frame.top - scene.top) * scale,
    w: frame.width * scale,
    h: frame.height * scale,
    z: view.z,
  };
}

// Keep the original anchor convention (centers for photos and lights) when
// projecting into another frame or into a selection rectangle.
export function intersectsRect(o, view, rect) {
  const relative = {
    ...o,
    x: (view.x - rect.x + o.x * view.w) / rect.w,
    y: (view.y - rect.y + o.y * view.h) / rect.h,
    w: (o.w * view.w) / rect.w,
    h: (o.h * view.h) / rect.h,
  };
  return inFrame(relative, { width: rect.w, height: rect.h });
}

// A drag onto the canvas records an explicit null, even if part of the
// object still overlaps a frame. New drawings have no assignment yet.
export function objectFrame(scene, node) {
  if (node.ownerFrame === null) return null;
  const view = { x: 0, y: 0, w: scene.width, h: scene.height };
  const hits = (frame, item = node) =>
    frame === scene ? inFrame(item, scene) : intersectsRect(item, view, frameBox(scene, view, frame));
  const owner =
    node.ownerFrame &&
    (node.ownerFrame === scene.frameId ? scene : scene.others?.find((f) => f.frameId === node.ownerFrame));
  if (owner) {
    if (hits(owner)) return owner;
    // When dragging a group from inside, an entire child can be past the
    // edge. Keep it clipped while a sibling still intersects the same frame.
    const group = node.groups?.at(-1);
    if (
      group &&
      [...scene.items, ...scene.photos].some(
        (other) =>
          other !== node &&
          other.ownerFrame === owner.frameId &&
          other.groups?.at(-1) === group &&
          hits(owner, other)
      )
    )
      return owner;
  }
  if (owner !== scene && hits(scene)) return scene;
  return scene.others?.find((f) => f !== owner && hits(f)) || null;
}

export function inFrame(o, { width = 1, height = 1 } = {}) {
  if (o.type === 'point' && (!o.w || !o.h)) return o.x >= 0 && o.x <= 1 && o.y >= 0 && o.y <= 1;
  const frame = { x: 0, y: 0, w: width, h: height };
  const b = pixelBox(o, frame),
    pivot = center(b);
  if (!overlaps(rotatedBounds(b, o.rotation), frame)) return false;
  const toFrame = (p) => rotate(project(p, b), pivot, o.rotation);
  if (o.type === 'pen')
    return penHits(
      penContours(o).map((path) => mapAnchors(path, toFrame)),
      o.closed,
      frame
    );
  if (o.type === 'pencil') {
    const pts = o.points.map(([x, y]) => toFrame({ x, y }));
    return pts.some((p, i) => i && lineHits(pts[i - 1], p, frame));
  }
  if (o.type === 'ellipse' || o.type === 'point') {
    if (pivot.x >= 0 && pivot.x <= width && pivot.y >= 0 && pivot.y <= height) return true;
    // In ellipse-local coordinates, test the nearest point on each edge against a unit circle.
    const corners = [
      [0, 0],
      [width, 0],
      [width, height],
      [0, height],
    ].map(([x, y]) => {
      const p = rotate({ x, y }, pivot, -o.rotation);
      return { x: (2 * (p.x - pivot.x)) / b.w, y: (2 * (p.y - pivot.y)) / b.h };
    });
    return corners.some((a, i) => {
      const next = corners[(i + 1) % 4],
        dx = next.x - a.x,
        dy = next.y - a.y;
      const t = Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / (dx * dx + dy * dy)));
      return Math.hypot(a.x + t * dx, a.y + t * dy) < 1;
    });
  }
  // The two frame axes were checked above. Test the two object axes too.
  return !o.rotation || overlaps(b, rotatedBounds(frame, -o.rotation, pivot));
}
