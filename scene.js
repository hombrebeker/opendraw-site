import { inFrame, objectFrame, isMod, footprint, pixelBox, center, project, rotate } from './geometry.js?v=c1af43f5bfa6';
export { inFrame, footprint, isMod };

// Previously saved compound paths can have many more vertices than a new Pen path.
export const maxPathPoints = 4096;
export const ratios = ['3:2', '1:1', '2:3', '16:9', '4:5', '9:16'];
export const roles = ['Appearance', 'Style', 'Outfit', 'Pose', 'Lighting', 'Setting', 'Colors', 'Other'];
export const imageTypes = ['Photo', 'Cartoon', '3D render', 'Other'];

// A point light keeps its center when the emitter changes size. Its diameter
// is stored as fractions of both frame dimensions so reframing preserves it.
export function setLightSize(item, frame, diameter = Math.min(frame.width, frame.height) * 0.1) {
  item.w = diameter / frame.width;
  item.h = diameter / frame.height;
}
export const palette = ['#7751ec', '#057fb5', '#ef5835', '#0b9e81', '#cc388e', '#b47b00'];
export const imageName = /^\d{13}\.(png|jpg|webp)$/;
export const photoName = /^[a-f0-9-]{36}\.jpg$/;
export const isLight = (item) => item?.tag?.toLowerCase() === 'light';
// The SVG, image export and inspector all use frame pixels and percentages.
// Old canvases keep their defaults until a user changes an individual field.
export const paintLimits = {opacity:100,  fillOpacity:100,
  strokeWidth:512, strokeOpacity:100, radius:8192};
export function appearance(o) {
  const point = o.type === 'point';
  const color = isLight(o) ? o.color : '#4182ff';
  return {
    stroke:point ? '#ffffff' : color, strokeWidth:point ? 3 : 3.5, strokeOpacity:100,
    fill:color,  fillOpacity:point ? 100 : o.type === 'pen' && !o.closed ? 0 : 7,
    opacity:100, radius:0, ...o.paint
  };
}
export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const aspect = (ratio) => ratio.split(':').reduce((a, b) => Number(a) / Number(b));

export function blank() {
  return {
    name: 'Frame 01',
    prompt: '',
    imageType: 'Photo',
    imageIdea: '',
    ratio: '3:2',
    width: 1536,
    height: 1024,
    base: null,
    items: [],
    photos: [],
    groupTags: [],
    comments: [],
  };
}

export function ratioFor(w, h) {
  let a = w,
    b = h;
  while (b) [a, b] = [b, a % b];
  return w / a + ':' + h / a;
}

// Offsets are measured in the old frame's pixels. Keep world positions fixed.
export function reframe(scene, original, width, height, dx = 0, dy = 0) {
  scene.width = width;
  scene.height = height;
  scene.ratio = ratioFor(width, height);
  // Board notes use frame coordinates. Other pins are local to their own surface.
  scene.comments?.forEach((pin, i) => {
    if (pin.surface !== 'frame') return;
    const old = original.comments[i];
    pin.x = (old.x * original.width - dx) / width;
    pin.y = (old.y * original.height - dy) / height;
  });
  for (const key of ['items', 'photos'])
    scene[key].forEach((o, i) => {
      const old = original[key][i];
      o.x = (old.x * original.width - dx) / width;
      o.y = (old.y * original.height - dy) / height;
      o.w = (old.w * original.width) / width;
      o.h = (old.h * original.height) / height;
    });
}

export const insideFrame = ({ x, y }) => x >= 0 && x <= 1 && y >= 0 && y <= 1;

// Resolve a pin on a shape or photo to its current coordinates in the drawing.
export function commentPosition(scene, comment) {
  const { surface, x, y } = comment;
  if (surface === 'frame' || surface === 'render') return { x, y };
  const node = scene.items.find((o) => o.id === surface) || scene.photos.find((o) => o.id === surface);
  const b = pixelBox(node, { x: 0, y: 0, w: scene.width, h: scene.height });
  const p = rotate(project({ x, y }, b), center(b), node.rotation);
  return { x: p.x / scene.width, y: p.y / scene.height };
}

export function tagsForNodes(tags, nodes) {
  const ids = new Set(nodes.flatMap((node) => node.groups || []));
  return (tags || []).filter((tag) => ids.has(tag.id));
}

// Drawings and Mods have different storage and generation rules, but share
// one paint order. Old canvases paint the cards last. New nodes go on top.
export function stackedNodes(scene) {
  const nodes = [...scene.items, ...scene.photos];
  if (!scene.layerOrder) return nodes;
  const rank = new Map(scene.layerOrder.map((id, i) => [id, i]));
  return nodes.sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity));
}

export function setLayerOrder(scene, stack) {
  scene.items = stack.filter((o) => !isMod(o));
  scene.photos = stack.filter(isMod);
  // Only interleaved stacks need an extra field. Keep both arrays in paint
  // order for numbered guides, saved drafts and older readers.
  if (scene.items.some((o, i) => o !== stack[i])) scene.layerOrder = stack.map((o) => o.id);
  else delete scene.layerOrder;
}

// A group can be a reference target even when it has no tag. Include nested
// groups so an existing link survives grouping its target with other objects.
export function groupMembers(nodes) {
  const groups = new Map();
  for (const node of nodes) {
    for (const id of node.groups || []) {
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(node);
    }
  }
  return groups;
}

// A Mod is an instruction. Only pre-Mod photos can also be placed artwork.
export const placedInFrame = (o, scene) =>
  o.type !== 'mod' && !o.referenceOnly && objectFrame(scene, o) === scene && inFrame(o, scene);

// Membership depends on the owning frame and connection graph, never the viewport.
export function activeScene(scene, moveGroups = false) {
  const ids = new Set(['frame']);
  // Never let an overhang, group or connection pull a neighbour's artwork
  // into this frame. A linked reference follows its target independently of
  // where the card is parked on a multi-frame canvas.
  const all = [...scene.items, ...scene.photos].filter((o) => {
    // Mods take effect through their connection. Keep unfinished cards in
    // the workspace and in frame copies without including them in renders.
    if (o.type === 'mod') return moveGroups || Boolean(o.file || o.roleDetail?.trim());
    if (o.referenceOnly || (scene.others?.length && o.file && o.target)) return true;
    const owner = objectFrame(scene, o);
    if (owner === scene && inFrame(o, scene)) ids.add(o.id);
    return !owner || owner === scene;
  });
  const available = new Set(all.map((o) => o.id));
  const groups = groupMembers(all);
  // Only explicitly connected groups create links between their members.
  const links = all
    .filter((o) =>
      o.target === 'frame'
        ? !o.targetFrame || o.targetFrame === scene.frameId
        : available.has(o.target) || groups.has(o.target)
    )
    .map((o) => [o.id, ...(groups.get(o.target)?.map((member) => member.id) || [o.target])]);
  // Frame moves and copies keep the whole group, including references on
  // members beyond the crop. Generation includes only the connected guides.
  if (moveGroups) for (const members of groups.values()) links.push(members.map((o) => o.id));
  let count;
  do {
    count = ids.size;
    for (const link of links) {
      if (link.some((id) => ids.has(id))) for (const id of link) ids.add(id);
    }
  } while (count !== ids.size);
  return {
    ...scene,
    groupTags: tagsForNodes(
      scene.groupTags,
      all.filter((o) => ids.has(o.id))
    ),
    items: scene.items.filter((o) => ids.has(o.id)),
    photos: scene.photos.filter((o) => ids.has(o.id)),
    comments: (scene.comments || []).filter(
      (c) =>
        !c.resolved &&
        (c.surface === 'frame'
          ? insideFrame(c)
          : c.surface === 'render'
            ? !c.renderFrame || c.renderFrame === scene.frameId
            : ids.has(c.surface))
    ),
  };
}
// Keep the same group throughout a drag even when it passes over another photo.
export const groupOf = (node) => node?.groups?.at(-1);

export function stationaryNodes(scene) {
  const group = activeScene(scene, true);
  const moving = new Set([...group.items, ...group.photos]);
  const loose = (scene.comments || []).filter((c) => c.surface === 'frame' && !insideFrame(c));
  return [...scene.items, ...scene.photos, ...loose]
    .filter((o) => !moving.has(o))
    .map((node) => ({ node, x: node.x, y: node.y }));
}
export function offsetStationary(nodes, dx, dy) {
  for (const { node, x, y } of nodes) {
    node.x = x - dx;
    node.y = y - dy;
  }
}

export function connectable(nodes, source, destination, groups = groupMembers(nodes)) {
  // A group target branches to each member. Converging paths are valid, but
  // even one path back to the source would make the new connection cyclic.
  const seen = new Set();
  const pending = [destination];
  while (pending.length) {
    const id = pending.pop();
    if (id === source) return false;
    if (seen.has(id) || id === 'frame') continue;
    seen.add(id);
    if (groups.has(id)) {
      for (const member of groups.get(id)) pending.push(member.id);
    } else {
      const target = nodes.find((node) => node.id === id)?.target;
      if (target) pending.push(target);
    }
  }
  return true;
}

export function validateScene(raw, draft = false) {
  const check = (condition, message = 'Invalid scene data.') => {
    if (!condition) throw new Error(message);
  };
  const str = (s, max) => {
    check(typeof s === 'string' && s.length <= max);
    return s.trim();
  };
  const n = (v, min = 0, max = 1) => {
    check(Number.isFinite(v) && v >= min && v <= max);
    return v;
  };
  const pair = (v) => {
    check(Array.isArray(v) && v.length === 2);
    return [n(v[0]), n(v[1])];
  };
  const ids = new Set(['frame']);
  const id = (key) => {
    check(typeof key === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(key) && !ids.has(key));
    ids.add(key);
    return key;
  };
  check(raw && ((raw.width && raw.height) || ratios.includes(raw.ratio)));
  const width = n(raw.width ?? Math.round(aspect(raw.ratio) * 1024), 1, 16384);
  const height = n(raw.height ?? 1024, 1, 16384);
  check(Number.isInteger(width) && Number.isInteger(height), 'Enter whole pixels.');
  check(width * height <= 64000000, 'Keep the frame below 64 megapixels.');
  check(raw.base === null || (typeof raw.base === 'string' && imageName.test(raw.base)));
  check(Array.isArray(raw.items) && raw.items.length <= 100, 'Use up to 100 marks in a frame.');
  check(Array.isArray(raw.photos) && raw.photos.length <= 32, 'Use up to 32 Mods per canvas.');
  const readPaint = (o) => {
    if (o.paint === undefined) return {};
    check(o.paint && typeof o.paint === 'object' && !Array.isArray(o.paint));
    const paint = {};
    for (const key of ['stroke','fill']) {
      if (o.paint[key] === undefined) continue;
      check(typeof o.paint[key] === 'string' && /^#[a-f0-9]{6}$/i.test(o.paint[key]));
      paint[key] = o.paint[key];
    }
    for (const [key,max] of Object.entries(paintLimits))
      if (o.paint[key] !== undefined) paint[key] = n(o.paint[key],0,max);
    return Object.keys(paint).length ? {paint} : {};
  };
  const membership = (o) => {
    // A detached guide may overlap the paper and still be linked as a reference.
    const placement = o.ownerFrame === null ? { ownerFrame: null } : {};
    if (draft && Number.isSafeInteger(o.layerIndex) && o.layerIndex > 0 && o.layerIndex < 1e9)
      placement.layerIndex = o.layerIndex;
    if (o.groups === undefined) return placement;
    check(Array.isArray(o.groups) && o.groups.length <= 132 && new Set(o.groups).size === o.groups.length);
    check(o.groups.every((id) => typeof id === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(id)));
    return { ...placement, groups: [...o.groups] };
  };
  const readTag = (o) => {
    const item = { tag: str(o.tag, 64), note: str(o.note, 500) };
    if (isLight(item)) {
      check(typeof o.color === 'string' && /^#[0-9a-f]{6}$/i.test(o.color));
      Object.assign(item, { color: o.color, power: n(o.power, 0, 100), softness: n(o.softness, 0, 100) });
    }
    if (item.tag === 'Person' && o.facing) item.facing = str(o.facing, 40);
    return item;
  };
  const items = raw.items.map((o) => {
    check(o && ['box', 'ellipse', 'pencil', 'pen', 'point'].includes(o.type));
    const item = {
      id: id(o.id),
      ...membership(o),
      ...readPaint(o),
      type: o.type,
      rotation: o.type === 'point' ? 0 : n(o.rotation ?? 0, -180, 180),
      ...readTag(o),
      x: n(o.x, -1e6, 1e6),
      y: n(o.y, -1e6, 1e6),
      w: n(o.w, 0, 1e6),
      h: n(o.h, 0, 1e6),
      target: o.target ?? null,
      anchor: o.target === 'frame' && o.anchor ? pair(o.anchor) : null,
    };
    if (item.type === 'point' && isLight(item) && (!item.w || !item.h)) setLightSize(item, { width, height });
    if (o.type === 'pencil') {
      check(Array.isArray(o.points) && o.points.length >= 2 && o.points.length <= 1024);
      item.points = o.points.map(pair);
    }
    if (o.type === 'pen') {
      check(typeof o.closed === 'boolean');
      let remaining = maxPathPoints;
      const coord = (p) => ({ x: n(p?.x, -1e6, 1e6), y: n(p?.y, -1e6, 1e6) });
      const contour = (path) => {
        check(Array.isArray(path) && path.length >= 2 && path.length <= remaining);
        remaining -= path.length;
        return path.map((p) => ({ ...coord(p), in: coord(p.in), out: coord(p.out) }));
      };
      item.closed = o.closed;
      item.anchors = contour(o.anchors);
      if (o.subpaths !== undefined) {
        check(o.closed && Array.isArray(o.subpaths));
        item.subpaths = o.subpaths.map(contour);
      }
    }
    return item;
  });
  const photos = raw.photos.map((p) => {
    check(
      p &&
        ((p.type === 'mod' && p.file === null) ||
          (typeof p.file === 'string' && (photoName.test(p.file) || imageName.test(p.file))))
    );
    const direction = str(p.roleDetail ?? '', 500);
    check(roles.includes(p.role) && Number.isInteger(p.ink));
    return {
      id: id(p.id),
      ...membership(p),
      ...readPaint(p),
      ...(p.type === 'mod' ? { type: 'mod' } : {}),
      ...(p.type === 'mod' && p.autoRole === true ? { autoRole: true } : {}),
      ...(draft && p.file && typeof p.imageTitle === 'string' ? { imageTitle: p.imageTitle.slice(0, 80) } : {}),
      ...(!draft && p.target && p.referenceOnly === true ? { referenceOnly: true } : {}),
      file: p.file,
      rotation: n(p.rotation ?? 0, -180, 180),
      aspect: n(p.aspect, 0.001, 1000),
      ink: n(p.ink, 0, palette.length - 1),
      x: n(p.x, -1e6, 1e6),
      y: n(p.y, -1e6, 1e6),
      w: n(p.w ?? 0.24, 0.000001, 1e6),
      h: n(p.h ?? (0.24 * (width / height)) / p.aspect, 0.000001, 1e6),
      role: p.role,
      ...(direction || p.role === 'Other' ? { roleDetail: direction } : {}),
      target: p.target,
      anchor: p.target === 'frame' && p.anchor ? pair(p.anchor) : null,
    };
  });
  const all = [...items, ...photos];
  const groups = groupMembers(all);
  for (const [key, members] of groups) {
    check(!ids.has(key) && key !== 'render' && members.length >= 2, 'Invalid group.');
  }
  for (const p of all) {
    check(
      p.target === null ||
        ((ids.has(p.target) || (isMod(p) && groups.has(p.target))) &&
          connectable(all, p.id, p.target, groups)),
      'Invalid connection.'
    );
  }
  const tags = raw.groupTags ?? [];
  check(Array.isArray(tags) && tags.length <= 132);
  const tagIds = new Set();
  const groupTags = tags.map((entry) => {
    check(entry && !tagIds.has(entry.id) && groups.has(entry.id));
    tagIds.add(entry.id);
    const details = readTag(entry);
    check(details.tag);
    return { id: entry.id, ...details };
  });
  const pins = raw.comments ?? [];
  check(Array.isArray(pins) && pins.length <= 100, 'Use up to 100 comments per board.');
  const surfaces = new Set([...ids, 'render']);
  const comments = pins.map((pin) => {
    check(pin && surfaces.has(pin.surface) && typeof pin.resolved === 'boolean', 'Invalid comment target.');
    const text = str(pin.text, 500);
    check(text, 'Write a comment before saving.');
    const local = pin.surface !== 'frame';
    return {
      id: id(pin.id),
      surface: pin.surface,
      x: local ? n(pin.x) : n(pin.x, -1e6, 1e6),
      y: local ? n(pin.y) : n(pin.y, -1e6, 1e6),
      resolved: pin.resolved,
      text,
    };
  });
  const imageType = raw.imageType ?? 'Photo';
  check(imageTypes.includes(imageType), 'Choose an image type.');
  const scene = {
    imageType,
    imageIdea: imageType === 'Other' ? str(raw.imageIdea ?? '', 1000) : '',
    name: str(raw.name ?? 'Frame 01', 80) || 'Frame 01',
    prompt: str(raw.prompt, 2000),
    width,
    height,
    ratio: ratioFor(width, height),
    base: raw.base,
    items,
    photos,
    groupTags,
    comments,
  };
  if (Array.isArray(raw.layerOrder) && raw.layerOrder.length <= 132) {
    scene.layerOrder = raw.layerOrder;
    setLayerOrder(scene, stackedNodes(scene));
  }
  if (draft) return scene;
  const active = activeScene(scene);
  check(imageType !== 'Other' || scene.imageIdea, 'Describe your custom image type before generating.');
  check(
    !active.photos.some((p) => p.file && p.role === 'Other' && !p.roleDetail),
    'Describe how to use each Mod image set to Other.'
  );
  check(active.photos.filter((p) => p.file).length <= 8, 'Use up to 8 included photos per generation.');
  check(
    scene.prompt ||
      scene.imageIdea ||
      active.items.length ||
      active.photos.length ||
      active.comments.length ||
      scene.base,
    'Draw inside the frame, connect a Mod with text or an image, or pin a comment.'
  );
  return scene;
}

