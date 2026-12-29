import {
  aspect,
  appearance,
  clamp,
  groupMembers,
  isLight,
  isMod,
  setLightSize,
  groupOf,
  setLayerOrder,
  stackedNodes,
  palette,
  imageName,
  activeScene,
  commentPosition,
  placedInFrame,
  reframe,
  stationaryNodes,
  offsetStationary,
} from '../scene.js?v=c1af43f5bfa6';

import {
  center,
  radians,
  rotate,
  rotatedBounds,
  mapAnchors,
  project,
  pixelBox,
  objectFrame,
  penGeometry,
  penContours,
  penPath,
} from '../geometry.js?v=c1af43f5bfa6';
import { duplicateFrame, frames, frameBox, focusFrame, findFrame } from './workspace.js?v=c1af43f5bfa6';
import { groupDrawing } from './join.js?v=c1af43f5bfa6';
import { selectedGroup } from './layer-tree.js?v=c1af43f5bfa6';
import {
  cloneNodes,
  connectionTarget,
  expandGroups,
  groupLabel,
  hitNodes,
  marquee,
  memberBox,
  normalizeAngle,
  groupSelection,
  pruneGroups,
  resizeObject,
  selectionBox,
  transformSelection,
  visibleConnections,
} from './selection.js?v=c1af43f5bfa6';

const movingObjects = (d) => d.type === 'move' || (d.type === 'multi' && d.mode === 'move');
function restoreNode(o, origin) {
  if (origin.ownerFrame === undefined) delete o.ownerFrame;
  Object.assign(o, origin);
}

const unit = (v) => clamp(v, 0, 1);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const inside = (p, b) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
const box = (b) => `x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}"`;
const svgIcon = (name, x, y, size = 15) =>
  `<use href="#${name}" x="${x}" y="${y}" width="${size}" height="${size}" stroke="currentColor" stroke-width="2" fill="none"/>`;
export const escapeText = (s) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
import { photoUrl } from './local.js?v=c1af43f5bfa6';
export { photoUrl };
const blue = '#4182ff';
const linkHint = 'Drag to a subject, Mod, frame name or blank space in a frame';
const rewireHint = 'Drag to reconnect · Drop outside the frame to disconnect';
const defaults = () => ({ color: '#ffba46', power: 75, softness: 60 });
export function applyTag(item, tag, frame) {
  item.tag = tag;
  if (isLight(item) && !item.color) Object.assign(item, defaults());
  if (item.type === 'point') {
    if (isLight(item) && !item.w && frame) setLightSize(item, frame);
    if (!isLight(item)) item.w = item.h = 0;
  }
  if (tag !== 'Person') delete item.facing;
  if (!isLight(item)) {
    delete item.color;
    delete item.power;
    delete item.softness;
  }
}

function pencilPoints(item, b) {
  return item.points.map(([x, y]) => [b.x + x * b.w, b.y + y * b.h]);
}

const projectedContours = (o, b) => penContours(o).map((path) => mapAnchors(path, (p) => project(p, b)));
const pathData = (o, b) =>
  projectedContours(o, b)
    .map((points) => penPath(points, o.closed))
    .join(' ');
const turn = (o, b) => (o.rotation ? `transform="rotate(${o.rotation} ${center(b).x} ${center(b).y})"` : '');
const visualBounds = (o, b) => rotatedBounds(isMod(o) ? { ...b, h: b.h + 30 } : b, o.rotation, center(b));
const angleOf = (p, c) => (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI;

// Export only the artwork inside the frame.
export async function layoutPNG(scene) {
  scene = activeScene(scene);
  const visible = (o) => placedInFrame(o, scene);
  if (!scene.items.some(visible) && !scene.photos.some(visible)) return null;
  const canvas = document.createElement('canvas');
  const a = aspect(scene.ratio);
  const W = (canvas.width = Math.max(1, Math.round(1440 * Math.min(1, a))));
  const H = (canvas.height = Math.max(1, Math.round(1440 * Math.min(1, 1 / a))));
  const c = canvas.getContext('2d');
  c.fillStyle = '#fafafa';
  c.fillRect(0, 0, W, H);
  const frame = { x: 0, y: 0, w: W, h: H };
  const scale = W / scene.width;
  function beginNode(o) {
    const b = pixelBox(o, frame);
    const { x, y } = center(b);
    c.save();
    c.globalAlpha = appearance(o).opacity / 100;
    c.translate(x, y);
    c.rotate(radians(o.rotation));
    c.translate(-x, -y);
    return b;
  }
  for (const o of stackedNodes(scene).filter(visible)) {
    if (isMod(o)) {
      const img = new Image();
      img.src = photoUrl(o.file);
      await img.decode();
      const b = beginNode(o);
      if (o.paint?.radius) {
        c.beginPath();
        c.roundRect(b.x,b.y,b.w,b.h,o.paint.radius * scale);
        c.clip();
      }
      c.drawImage(img, b.x, b.y, b.w, b.h);
      c.restore();
      continue;
    }
    const b = beginNode(o);
    const { x, y } = center(b);
    const style = appearance(o);
    const shape = o.type === 'pen' ? new Path2D(pathData(o, b)) : new Path2D();
    if (o.type === 'ellipse') shape.ellipse(x, y, b.w / 2, b.h / 2, 0, 0, Math.PI * 2);
    if (o.type === 'box') shape.roundRect(b.x,b.y,b.w,b.h,style.radius*scale);
    if (o.type === 'pencil')
      pencilPoints(o,b).forEach(([u,v], index)=>index ? shape.lineTo(u,v) : shape.moveTo(u,v));
    if (o.type === 'point' && !isLight(o)) shape.arc(x,y,13*scale,0,Math.PI*2);
    c.lineJoin = c.lineCap = 'round';
    c.save();
    c.globalAlpha *= style.fillOpacity / 100;
    c.fillStyle = style.fill;
    c.fill(shape, o.type === 'pen' ? 'evenodd' : 'nonzero');
    c.restore();
    c.save();
    c.globalAlpha *= style.strokeOpacity / 100;
    c.strokeStyle = style.stroke;
    if (style.strokeWidth) {
      c.lineWidth = style.strokeWidth * scale;
      c.stroke(shape);
    }
    c.restore();
    c.strokeStyle = '#b77100';
    c.lineWidth = 4;
    if (isLight(o)) {
      const radius = o.type === 'point' ? Math.max(2, b.w / 2) : 14;
      c.beginPath();
      c.arc(x, y, radius, 0, Math.PI * 2);
      c.fillStyle = o.color;
      c.fill();
      for (let r = 0; r < Math.PI * 2; r += Math.PI / 4) {
        c.moveTo(x + (radius + 6) * Math.cos(r), y + (radius + 6) * Math.sin(r));
        c.lineTo(x + (radius + 18) * Math.cos(r), y + (radius + 18) * Math.sin(r));
      }
      c.stroke();
    }
    c.restore();
  }
  return canvas.toDataURL('image/png').split(',')[1];
}

function strokeToItem(type, pts, f) {
  const a = pts[0],
    b = pts.at(-1);
  const rect = type === 'pencil' ? pts : [a, b];
  const xs = rect.map((p) => p.x),
    ys = rect.map((p) => p.y);
  let x = Math.min(...xs),
    y = Math.min(...ys);
  let w = Math.max(...xs) - x,
    h = Math.max(...ys) - y;
  if (type === 'light') {
    const light = { type: 'point', x: a.x, y: a.y, w: 0, h: 0, rotation: 0, note: '' };
    const radius = Math.hypot(w * f.w, h * f.h);
    const frame = { width: f.w, height: f.h };
    if (radius >= 4) setLightSize(light, frame, radius * 2);
    applyTag(light, 'Light', frame);
    return light;
  }
  if (type === 'pencil' && Math.max(w * f.w, h * f.h) < 4) {
    type = 'point';
    x = b.x;
    y = b.y;
    w = h = 0;
  } else if (type !== 'pencil' && Math.max(w * f.w, h * f.h) < 4) {
    w = 0.16;
    h = 0.21;
    x -= w / 2;
    y -= h / 2;
  } else {
    w = Math.max(w, 3 / f.w);
    h = Math.max(h, 3 / f.h);
  }
  const item = { type, x, y, w, h, rotation: 0, tag: '', note: '' };
  if (type === 'pencil') item.points = pts.map((p) => [unit((p.x - x) / w), unit((p.y - y) / h)]);
  return item;
}

// Frame links follow the Mod, even for old files with an interior drop point.
// Leave room for rounded corners and aim straight into the chosen edge.
export function frameEndpoint(frame, source, cardWidth = 0) {
  const {x,y,w,h} = frame;
  const dx = source.x - (x + w/2), dy = source.y - (y + h/2);
  const margin = Math.min(w * .04, h * .075, 26) + 10;
  if (Math.abs(dx) - w/2 >= Math.abs(dy) - h/2) {
    const pad = Math.min(h/2, margin);
    return {x: dx < 0 ? x : x+w, y: clamp(source.y,y+pad,y+h-pad), vertical:false};
  }
  const pad = Math.min(w/2, margin);
  // Approach a horizontal edge from beside the card, clear of its caption.
  const reach = cardWidth ? cardWidth/2 + 26 : 0;
  const approach = source.x + (dx <= 0 ? reach : -reach);
  return {x: clamp(approach,x+pad,x+w-pad), y: dy < 0 ? y : y+h, vertical:true};
}

function arrow(from, to, color, side, over) {
  const dx = to.vertical ? 0 : (to.x < from.x ? -1 : 1);
  const dy = to.vertical ? (to.y < from.y ? -1 : 1) : 0;
  const bend = clamp(Math.abs(to.vertical ? to.y - from.y : to.x - from.x) * 0.45, 18, 168);
  const path = `M${from.x} ${from.y} C${from.x + bend * side} ${from.y},${to.x - bend * dx} ${to.y - bend * dy} ${to.x - 3 * dx} ${to.y - 3 * dy}`;
  return `<g pointer-events="none">
    <path d="${path}" stroke="white" stroke-opacity=".88" stroke-width="4.5" fill="none"/>
    <path d="${path}" stroke="${color}" stroke-width="${over ? 2.6 : 2}" fill="none"/>
    <path transform="translate(${to.x} ${to.y}) rotate(${dy ? 90 * dy : dx < 0 ? 180 : 0})" d="M-10 -5.5 0 0 -10 5.5" fill="${color}" stroke="${color}" stroke-width="1.8"/>
  </g>`;
}

// Keep the eight-pixel square for scaling. The area just outside it turns
// the object, and stays the same size at every zoom level.
function corners(o, b, color, selected = true) {
  if (!selected && (groupOf(o) || Math.max(b.w, b.h) < 40)) return '';
  return ['nw', 'ne', 'se', 'sw']
    .map((grip, i) => {
      const sx = grip[1] === 'e' ? 1 : -1,
        sy = grip[0] === 's' ? 1 : -1;
      const x = b.x + (sx > 0 ? b.w : 0),
        y = b.y + (sy > 0 ? b.h : 0);
      if (!selected)
        return `<g class="hoverCorner" transform="translate(${x} ${y})"><circle data-rotate="${grip}" r="11" fill="transparent"/><circle class="turnPoint" r="4" fill="${color}" stroke="white" stroke-width="1.3" pointer-events="none"/></g>`;
      const direction = ['nwse', 'ns', 'nesw', 'ew'][(i * 2 + Math.round((o.rotation || 0) / 45) + 8) % 4];
      return `<g transform="translate(${x} ${y})" class="corner">
      ${o.type === 'point' ? '' : `<circle data-rotate="${grip}" aria-label="Rotate" cx="${sx * 6}" cy="${sy * 6}" r="16" fill="transparent"/>`}
      <g data-grip="${grip}" class="scale-${direction}">
        <rect x="-7" y="-7" width="14" height="14" fill="transparent"/>
        <rect class="grip" x="-4" y="-4" width="8" height="8" rx="1.5" stroke="${color}" stroke-width="1.2" fill="white"/>
      </g></g>`;
    })
    .join('');
}

function penControls(anchors, draft, contour = 0) {
  const lines = [],
    handles = [],
    points = [];
  anchors.forEach((p, i) => {
    for (const side of ['in', 'out']) {
      const h = p[side];
      if (distance(h, p) < 2) continue;
      lines.push(
        `<path d="M${p.x} ${p.y} L${h.x} ${h.y}" stroke="${blue}" stroke-width="1.2" pointer-events="none"/>`
      );
      handles.push(
        `<g data-contour="${contour}" data-vertex="${i}" data-handle="${side}" transform="translate(${h.x} ${h.y})"><circle r="9" fill="transparent"/><circle r="4" stroke="white" stroke-width="1.4" fill="${blue}"/></g>`
      );
    }
    const closing = draft && !i && anchors.length >= 3;
    const last = draft && i === anchors.length - 1;
    points.push(`<g data-contour="${contour}" data-vertex="${i}" transform="translate(${p.x} ${p.y})" ${closing || (last && i) ? 'class="finishPoint"' : ''}>
      <circle r="10" fill="transparent"/>
      <rect x="-4" y="-4" width="8" height="8" rx="${closing ? 4 : 2}" stroke="${blue}" stroke-width="1.5" fill="${last ? blue : 'white'}"/></g>`);
  });
  return [...lines, ...handles, ...points].join('');
}

const clipId = (frame) => 'frame-interior-' + frame.frameId;

// The clip stays in canvas coordinates when artwork rotates. Editing handles
// use the same rotation but can still reach the full extent of the object.
function artwork(content, owner, transform = '', controls = '') {
  const layer = (body) => (transform && body ? `<g ${transform}>${body}</g>` : body);
  if (!owner) return layer(content + controls);
  return `<g clip-path="url(#${clipId(owner)})">${layer(content)}</g>${layer(controls)}`;
}

function cardMarkup(p, image, index, side, selected, hot, owner, scale, overlays) {
  const radius = p.paint?.radius == null ? 14 : p.paint.radius*scale;
  const b = { ...image, h: image.h + 30 };
  const ink = palette[p.ink];
  const x = b.x + (side === 1 ? b.w : 0),
    y = b.y + (b.h - 30) / 2;
  const border = hot || (selected ? ink : '#fff');
  const text = p.roleDetail?.trim() || '';
  const preview = p.file
    ? `<image preserveAspectRatio="xMidYMid slice" href="${photoUrl(p.file)}" ${box(image)}/>`
    : `<rect ${box(image)} fill="${ink}" fill-opacity=".045"/>
    <foreignObject ${box(image)} pointer-events="none">
      <div xmlns="http://www.w3.org/1999/xhtml" class="modCopy${text ? '' : ' empty'}">
        <span>${escapeText(text || 'Add a direction…')}</span>
      </div></foreignObject>`;
  const showDirection = p.file && text && b.w >= 111;
  const label =
    b.w < 81
      ? ''
      : b.w < 111
        ? 'Mod'
        : showDirection
          ? text
          : p.file && p.target && b.w > 142
            ? 'Mod · ' + p.role
            : 'Mod ' + (index + 1);
  const photo = `<g opacity="${appearance(p).opacity/100}"><defs><clipPath id="crop-${p.id}"><rect ${box(b)} rx="${radius}"/></clipPath></defs>
    <rect class="cardShadow" ${box(b)} rx="${radius}" stroke="${border}" stroke-width="${selected || hot ? 3 : 1}" fill="white"/>
    <g clip-path="url(#crop-${p.id})">${preview}</g>
    <rect ${box(b)} rx="${radius}" fill="transparent"/></g>`;
  const controls = `<g class="action" data-edit="${p.id}" color="${ink}" ${Math.abs(p.rotation) > 90 ? `transform="rotate(180 ${center(b).x} ${b.y + b.h - 15})"` : ''}>
      <rect x="${b.x}" y="${b.y + b.h - 31}" width="${b.w}" height="31" fill="${selected && owner ? 'white' : 'transparent'}" rx="8"/>
      ${b.w > 47 ? svgIcon(p.target ? 'link' : 'mod', b.x + 9, b.y + b.h - 22, 14) : ''}
      <title>Edit Mod${text ? ' · ' + escapeText(text) : ''}</title>
      <foreignObject x="${b.x + 28}" y="${b.y + b.h - 30}" width="${Math.max(0, b.w - 51)}" height="30" pointer-events="none">
        <div xmlns="http://www.w3.org/1999/xhtml" class="modLabel">${escapeText(label)}</div>
      </foreignObject>
      <g color="#727479">${svgIcon('chevron', b.x + b.w - 19, b.y + b.h - 21, 13)}</g>
    </g>
    ${corners(p, image, ink, selected)}
    <g class="port" data-port="${p.id}" role="button" aria-label="Connect Mod ${index + 1}">
      <title>Drag to a shape, light, group, Mod or frame</title>
      <circle cx="${x}" cy="${y}" r="17" fill="transparent"/>
      <circle class="portDot" cx="${x}" cy="${y}" r="8" fill="${ink}" stroke="white" stroke-width="2.5"/>
    </g>`;
  if (selected) overlays.push(`<g data-node="${p.id}" ${turn(p, image)}>${controls}</g>`);
  const body = artwork(selected ? photo : photo + controls, owner, turn(p, image));
  return `<g data-node="${p.id}" class="card node" aria-label="Mod ${index + 1}">${body}</g>`;
}

export function itemMarkup(o, b, sel, hot, editing, owner, scale=1, preview=false, overlays=null) {
  const { x, y } = center(b);
  const a = appearance(o);
  const color = hot || (isLight(o) ? o.color : blue);
  const hi = sel || hot;
  const attrs = `stroke="${hot || a.stroke}" stroke-width="${a.strokeWidth*scale}" stroke-opacity="${a.strokeOpacity/100}" stroke-linecap="round" stroke-linejoin="round" fill="${a.fill}" fill-opacity="${a.fillOpacity/100}"`;
  let shape = '', controls = '';
  if (o.type === 'box') shape = `<rect ${box(b)} rx="${a.radius*scale}" ${attrs}/>`;
  if (o.type === 'ellipse')
    shape = `<ellipse cx="${x}" cy="${y}" rx="${b.w / 2}" ry="${b.h / 2}" ${attrs}/>`;
  if (o.type === 'pencil' || o.type === 'pen') {
    const path = o.type === 'pen' ? `path d="${pathData(o,b)}" fill-rule="evenodd"`
      : `polyline points="${pencilPoints(o,b).join(' ')}"`;
    shape = `<${path} stroke="transparent" stroke-width="14" fill="none"/>
      <${path} ${attrs} ${a.fillOpacity ? '' : 'pointer-events="stroke"'}/>`;
  }
  if (o.type === 'point' && !isLight(o))
    shape = `<circle cx="${x}" cy="${y}" r="${Math.max(3,13*scale)}" ${attrs}/>`;
  if (isLight(o)) {
    const point = o.type === 'point';
    const radius = point ? b.w / 2 : Math.min(b.w, b.h) / 2;
    const glow = radius + (12 + radius * 0.7) * (1 + o.softness / 100);
    const core = clamp(radius, 10, 15);
    shape += `<g transform="translate(${x} ${y})" color="#392a10">
      <radialGradient id="halo-${o.id}"><stop stop-color="${o.color}" stop-opacity="${o.power * 0.008}"/><stop offset="1" stop-color="${o.color}" stop-opacity="0"/></radialGradient>
      <circle r="${glow}" fill="url(#halo-${o.id})" pointer-events="none"/>
      ${point ? `<circle r="${radius}" fill="${o.color}" fill-opacity=".12" stroke="${color}" stroke-opacity=".65" stroke-width="1.25"/>` : ''}
      <circle r="${core}" fill="${o.color}" stroke="${hot || 'white'}" stroke-width="${hi ? 2.4 : 1.8}"/>
      ${svgIcon('light', -core * 0.68, -core * 0.68, core * 1.36)}</g>`;
    if (sel && point) {
      const r = Math.max(14, radius);
      const gripBox = { x: x - r, y: y - r, w: 2 * r, h: 2 * r };
      controls +=
        `<rect ${box(gripBox)} stroke="${blue}" stroke-width="1" fill="none"/>` + corners(o, gripBox, blue);
    }
  }
  shape = `<g opacity="${a.opacity/100}">${shape}</g>`;
  if (preview) return artwork(shape,owner,turn(o,b));
  if (editing)
    controls += projectedContours(o, b)
      .map((points, i) => penControls(points, false, i))
      .join('');
  else if (sel && o.type !== 'point')
    controls += `<rect ${box(b)} stroke="${blue}" stroke-width="1" fill="none"/>` + corners(o, b, blue);
  else if (sel && !isLight(o))
    controls += `<circle cx="${x}" cy="${y}" r="${Math.max(6, 13*scale + 3)}" fill="none" stroke="${blue}"/>`;
  else if (o.type !== 'point' && o.id !== 'sketch') shape += corners(o, b, color, false);
  if (overlays && controls) {
    overlays.push(`<g data-node="${o.id}" ${turn(o, b)}>${controls}</g>`);
    controls = '';
  }
  return `<g class="node" data-node="${o.id}" aria-label="${escapeText(o.tag || o.type)}">${artwork(shape, owner, turn(o, b), controls)}</g>`;
}

function labelMarkup(o, b, viewport, obstacles) {
  if (b.x + b.w < -8 || b.x > viewport.clientWidth + 8 || b.y + b.h < -8 || b.y > viewport.clientHeight + 48)
    return '';
  const point = o.type === 'point' && !isLight(o),
    light = isLight(o);
  const text = o.tag.length > 18 ? o.tag.slice(0, 17) + '…' : o.tag;
  const w = o.tag ? 44 + Math.ceil(text.length * 6.9) : 30;
  let x = point ? (o.tag ? b.x - w / 2 : b.x - 3) : o.tag ? b.x : b.x + b.w / 2 - w / 2;
  let y = b.y - (point ? 48 : 43);
  // Try the usual corner first, then the other side or below the mark.
  const gap = point ? 24 : 9;
  const candidates = [
    [x, y],
    [b.x + b.w - w, y],
    [b.x + b.w / 2 - w / 2, y],
    [b.x - w - gap, b.y - 13],
    [b.x + b.w + gap, b.y - 13],
    [b.x + b.w / 2 - w / 2, b.y + b.h + gap],
    [b.x, b.y + b.h + gap],
    [x, y - 31],
    [b.x + b.w - w, y - 31],
    [x, y - 62],
    [b.x + w + gap, y - 31],
    [b.x + gap, b.y + gap],
    [b.x + b.w - w - gap, b.y + gap],
  ];
  const options = candidates.map(([left, top]) => ({
    x: clamp(left, 4, viewport.clientWidth - w - 4),
    y: clamp(top, 5, viewport.clientHeight - 32),
    w,
    h: 26,
  }));
  const label =
    options.find(
      (r) =>
        !obstacles.some(
          (t) => r.x < t.x + t.w + 4 && r.x + w + 4 > t.x && r.y < t.y + t.h + 4 && r.y + r.h + 4 > t.y
        )
    ) || options[0];
  obstacles.push(label);
  x = label.x;
  y = label.y;
  const name = escapeText(text);
  // A short leader keeps a displaced label visibly attached to its mark.
  const end = { x: clamp(x + w / 2, b.x, b.x + b.w), y: clamp(y + 13, b.y, b.y + b.h) };
  const start = { x: clamp(end.x, x + 12, x + w - 12), y: clamp(end.y, y, y + 24) };
  const leader =
    distance(start, end) > 30
      ? `<path d="M${start.x} ${start.y} L${end.x} ${end.y}" stroke="${light ? o.color : blue}" stroke-dasharray="2 3" stroke-opacity=".75" pointer-events="none"/>`
      : '';
  const glyph = light ? 'light' : o.tag === 'Person' ? 'person' : 'cube';
  const content = o.tag
    ? `<g color="${light ? '#422a00' : '#fff'}">
      <rect width="${w}" height="24" rx="12" fill="${light ? '#ffda88' : '#255cd7'}" stroke="#ffffff85" stroke-width="1"/>
      ${svgIcon(glyph, 7, 5, 14)}
      <text x="25" y="16.5" font-size="12" font-weight="580" fill="currentColor">${name}</text>
      ${svgIcon('chevron', w - 16, 6, 12)}</g>`
    : `<g color="#303030"><circle r="18" cx="14" cy="13" fill="transparent"/>
       <circle r="13.5" cx="14" cy="13" fill="#fff" stroke="#d9d9d9"/>
       ${svgIcon('plus', 5, 4, 18)}</g>`;
  return `${leader}<g transform="translate(${x} ${y})" class="tag action" data-node="${o.id}" data-edit="${o.id}" role="button" aria-label="${o.tag ? 'Edit ' + name : 'Tag shape'}"><title>${o.tag ? 'Edit ' + name : 'Add a tag'}</title>${content}</g>`;
}

function pinMarkup(pin, p, i, active, viewport) {
  const sx = p.x + 36 > viewport.clientWidth ? -1 : 1;
  const sy = p.y < 36 ? -1 : 1;
  const color = pin.resolved ? '#adbdcf' : '#7dffdc';
  const mark = pin.resolved
    ? svgIcon('check', 14 * sx - 8, -14 * sy - 8, 16)
    : `<text x="${14 * sx}" y="${-14 * sy + 4.5}" text-anchor="middle" font-size="12" font-weight="700" fill="#042636">${i + 1}</text>`;
  return `<g data-comment="${pin.id}" class="commentPin" role="button" tabindex="0" aria-label="Comment ${i + 1}${pin.resolved ? ', resolved' : ''}" transform="translate(${p.x} ${p.y})" color="#132b36">
    <title>${escapeText(pin.text || 'New comment')}</title>
    <g transform="scale(${sx} ${sy})">
      <circle cx="14" cy="-14" r="19" fill="transparent"/>
      ${active ? '<circle cx="14" cy="-14" r="18" stroke="#57f6ce" stroke-width="2" fill="#61edca40"/>' : ''}
      <path d="M0 0 V-14 A14 14 0 1 1 14 0 Z" fill="${color}" stroke="#fff" stroke-width="1.6"/>
    </g>${mark}
  </g>`;
}

export class Board {
  constructor(svg, scene, hooks) {
    this.svg = svg;
    this.scene = scene;
    this.hooks = hooks;
    this.tool = 'select';
    this.tagFocus = null;
    this.penPoints = [];
    this.penRedo = [];
    this.editPath = null;
    this.selected = null;
    this.outputs = new Map();
    this.view = { x: 0, y: 0, w: 600, h: 400, z: 1 };
    this.nodes = new Map();
    this.freeBounds = [];
    this.pointers = new Map();
    this.cursor = document.querySelector('#rotationCursor');
    svg.onpointerdown = (e) => {
      this.down(e);
      this.updateCursor(e);
    };
    svg.onpointermove = (e) => {
      this.move(e);
      this.updateCursor(e);
    };
    svg.onpointerup = (e) => {
      this.up(e);
      this.updateCursor(e, document.elementFromPoint(e.clientX, e.clientY));
    };
    svg.onpointerleave = () => this.updateCursor();
    svg.onpointercancel = (e) => this.cancel(e);
    const updateModifiers = (e) => {
      if (this.link && (e.key === 'Meta' || e.key === 'Control')) {
        this.aim(this.link.tip, e);
        this.draw();
      }
      const d = this.drag;
      if (e.key === 'Shift' && !e.repeat && d?.type === 'resize' && d.moved) {
        resizeObject(this.node(d.id), d, this.pointers.get(d.pointer), this.view, e.shiftKey);
        this.draw();
      }
    };
    svg.onkeyup = updateModifiers;
    svg.onkeydown = (e) => {
      updateModifiers(e);
      const pin = this.scene.comments.find(
        (c) => c.id === e.target.closest('[data-comment]')?.dataset.comment
      );
      if (pin && (e.key === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        e.stopPropagation();
        this.hooks.comment(pin);
      }
    };
    svg.onwheel = (e) => {
      e.preventDefault();
      if (this.drag) return;
      if (e.ctrlKey || e.metaKey || e.deltaMode || Math.abs(e.deltaY) >= 80)
        this.zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.06 : 0.003)), this.xy(e));
      else {
        this.view.x -= e.deltaX;
        this.view.y -= e.deltaY;
        this.draw();
        this.hooks.viewChanged?.();
      }
    };
    window.addEventListener('blur', () => {
      this.space = false;
      this.cancel();
    });
    let width = svg.clientWidth,
      height = svg.clientHeight;
    new ResizeObserver(() => {
      if (width === svg.clientWidth && height === svg.clientHeight) return;
      width = svg.clientWidth;
      height = svg.clientHeight;
      this.fit();
    }).observe(svg);
  }
  updateCursor(e, hit = e?.target) {
    const drag = this.drag;
    const active = drag?.type === 'rotate' || drag?.mode === 'rotate';
    const grip = active ? drag.corner : !drag && hit?.closest('[data-rotate]')?.dataset.rotate;
    const visible =
      !!grip && e && e.pointerType !== 'touch' && this.tool === 'select' && !this.space && !this.link;
    this.cursor.hidden = !visible;
    this.svg.classList.toggle('turning', !!visible);
    if (!visible) return;
    const id = active ? drag.id : hit.closest('[data-node]')?.dataset.node;
    const rotation = drag?.mode === 'rotate' ? drag.rotation : this.node(id)?.rotation;
    const angle = { ne: 0, se: 90, sw: 180, nw: -90 }[grip] + (rotation || 0);
    this.cursor.style.transform = `translate(${e.clientX}px,${e.clientY}px) rotate(${angle}deg)`;
  }
  get selected() {
    return this.single;
  }
  set selected(id) {
    this.single = id;
    this.multi = null;
    this.groupFocus = null;
  }
  get selection() {
    if (this.multi) return [...this.multi].map((id) => this.node(id)).filter(Boolean);
    const item = this.node(this.selected);
    return item ? [item] : [];
  }
  selectNodes(nodes, group = null) {
    this.editPath = null;
    this.tagFocus = null;
    this.selected = nodes.length === 1 ? nodes[0].id : null;
    if (nodes.length > 1) this.multi = new Set(nodes.map((o) => o.id));
    this.groupFocus = group;
  }
  get selectedGroup() {
    return selectedGroup(this.scene, this.selection, this.groupFocus);
  }
  setGroup(ungroup = false) {
    const nodes = this.selection;
    if (!groupSelection(this.scene, nodes, ungroup, this.groupFocus)) {
      if (!ungroup && !this.selectedGroup) this.hooks.message?.('Select layers at the same level to group them.');
      return;
    }
    this.hooks.close();
    if (ungroup) this.selectNodes([]);
    this.hooks.change();
  }
  selectionMarkup() {
    const d = this.drag;
    const controls = document.querySelector('#selectionActions');
    controls.hidden = true;
    let markup = '';
    const selecting = d?.type === 'marquee';
    if (selecting && d.rect)
      markup = `<rect ${box(d.rect)} fill="${blue}" fill-opacity=".09" stroke="${blue}" stroke-width="1" pointer-events="none"/>`;
    if (!this.multi) return markup;
    const nodes = this.selection;
    if (nodes.length < 2) return markup;
    const grouped = this.selectedGroup;
    const rotating = d?.mode === 'rotate';
    const b = rotating ? d.box : selectionBox(nodes, this.view);
    const angle = { rotation: rotating ? d.rotation : 0 };
    if (!grouped) {
      for (const o of nodes) {
        const r = memberBox(o, this.view);
        markup += `<rect ${box(r)} ${turn(o, r)} fill="none" stroke="${blue}" stroke-opacity=".65" stroke-dasharray="3 3" pointer-events="none"/>`;
      }
    }
    if (!d && !this.space && !this.link) {
      controls.hidden = false;
      const action = document.querySelector('#groupAction');
      const button = document.querySelector('#groupTag');
      button.hidden = !grouped;
      if (grouped) {
        const group = this.scene.groupTags.find((t) => t.id === grouped);
        const label = group ? 'Edit group tag ' + group.tag : 'Tag group';
        button.title = label;
        button.setAttribute('aria-label', label);
        button.classList.toggle('tagged', !!group);
        button.classList.toggle('light', isLight(group));
        button.lastElementChild.hidden = !group;
        button.lastElementChild.textContent = group?.tag || '';
        const glyph = !group ? 'plus' : isLight(group) ? 'light' : group.tag === 'Person' ? 'person' : 'cube';
        button.querySelector('use').setAttribute('href', '#' + glyph);
      }
      action.firstElementChild.textContent = grouped ? 'Ungroup' : 'Group';
      action.lastElementChild.textContent = navigator.platform.includes('Mac')
        ? grouped
          ? '⇧⌘G'
          : '⌘G'
        : grouped
          ? 'Ctrl Shift G'
          : 'Ctrl G';
      action.setAttribute('aria-label', grouped ? 'Ungroup' : 'Group');
      const margin = controls.offsetWidth / 2 + 8;
      controls.style.left = clamp(center(b).x, margin, this.svg.clientWidth - margin) + 'px';
      controls.style.top = clamp(b.y - 12, 108, this.svg.clientHeight - 95) + 'px';
    }
    return (
      markup +
      `<g data-multi="true" ${turn(angle, b)} aria-label="${grouped ? 'Group' : 'Selection'} of ${nodes.length}">
      <rect ${box(b)} stroke="${blue}" stroke-width="1.3" fill="none"/>
      ${selecting ? '' : corners(angle, b, blue)}</g>`
    );
  }
  startSelectionDrag(start, el, grip, copy) {
    const nodes = this.selection;
    this.drag = {
      ...start,
      type: 'multi',
      nodes,
      origins: nodes.map((o) => ({ ...o })),
      box: selectionBox(nodes, this.view),
      mode: el.closest('[data-multi]') && el.closest('[data-rotate]') ? 'rotate' : grip ? 'resize' : 'move',
      grip,
      copy,
    };
  }
  get frame() {
    return this.view;
  }
  node(id) {
    return this.scene.items.find((i) => i.id === id) || this.scene.photos.find((p) => p.id === id);
  }
  xy(e) {
    const rect = this.svg.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
  rel(p, bound = true) {
    const f = this.view;
    const x = (p.x - f.x) / f.w,
      y = (p.y - f.y) / f.h;
    return bound ? { x: unit(x), y: unit(y) } : { x, y };
  }
  startPoint(start, p) {
    const points = this.penPoints;
    const near = (a) => distance(project(a, this.view), p) < 9;
    if (points.length >= 3 && near(points[0])) return this.finishPen(true);
    if (points.length >= 2 && near(points.at(-1))) return this.finishPen();
    if (points.length && (near(points.at(-1)) || near(points[0]))) return;
    if (points.length >= 512) return this.hooks.message('Finish this path before adding more points.');
    if (this.scene.items.length >= 100) return this.hooks.message('This canvas has 100 marks.');
    this.drag = { ...start, type: 'pen' };
    const at = this.rel(p, false);
    points.push({ ...at, in: at, out: at });
    this.draw();
  }
  penStep(redo = false) {
    if (this.tool !== 'pen' || this.drag) return false;
    const [from, to] = redo ? [this.penRedo, this.penPoints] : [this.penPoints, this.penRedo];
    if (!from.length) return false;
    to.push(from.pop());
    this.hooks.saveDraft?.();
    this.draw();
    return true;
  }
  addDrawing(o) {
    setLayerOrder(this.scene, [...stackedNodes(this.scene), o]);
    const owner = this.outputs?.size && objectFrame(this.scene, o);
    if (owner && this.outputs?.has(owner.frameId)) this.hooks.revealDrawing(owner.frameId);
    if (o.type === 'box' || o.type === 'ellipse') this.tool = 'select';
    this.selected = null;
    this.tagFocus = null;
    this.last = null;
    // Save the independent drawings first so one Undo removes only the automatic group.
    this.hooks.change();
    if (groupDrawing(this.scene, o, this.view)) this.hooks.change();
  }
  finishPen(closed = false) {
    const points = this.penPoints;
    this.editPath = null;
    this.penPoints = [];
    this.penRedo = [];
    if (points.length >= 2) {
      const anchors = mapAnchors(points, (p) => project(p, this.view));
      const o = {
        type: 'pen',
        id: crypto.randomUUID(),
        rotation: 0,
        tag: '',
        note: '',
        ...penGeometry(anchors, closed, this.view),
      };
      this.addDrawing(o);
    } else if (points.length) this.hooks.saveDraft?.();
    this.draw();
  }
  editPen(id) {
    this.editPath = id;
    this.tagFocus = null;
    this.draw();
  }
  previewSegment(p) {
    const line = this.svg.querySelector('.nextSegment');
    if (!line) return;
    const [last] = mapAnchors(this.penPoints.slice(-1), (a) => project(a, this.view));
    const [first] = mapAnchors(this.penPoints.slice(0, 1), (a) => project(a, this.view));
    const target = this.penPoints.length >= 3 && distance(first, p) < 9 ? first : { ...p, in: p, out: p };
    line.setAttribute('d', penPath([last, target]));
  }
  penMarkup() {
    if (this.tool !== 'pen' || !this.penPoints.length || this.outputs.has(this.scene.frameId)) return '';
    const points = mapAnchors(this.penPoints, (p) => project(p, this.view));
    const draft = { type: 'pen', ...penGeometry(points, false, this.view) };
    const path = `<path d="${penPath(points)}" pointer-events="none"/>`;
    return `<g stroke="${blue}" stroke-width="2" fill="none">
      ${artwork(path, objectFrame(this.scene, draft))}
      <path class="nextSegment" stroke-dasharray="4 4" opacity=".6" pointer-events="none"/>
      </g>${penControls(points, true)}`;
  }
  frameAt(p, hit) {
    const named = hit?.closest('[data-paper]')?.dataset.paper;
    if (named) return findFrame(this.scene, named);
    return frames(this.scene).find((f) => inside(p, frameBox(this.scene, this.view, f)));
  }
  activate(id) {
    if (!id || id === this.scene.frameId) return;
    if (this.penPoints.length || this.editPath) this.finishPen();
    if (this.selected === 'frame') this.selected = null;
    this.view = focusFrame(this.scene, this.view, id);
    this.hooks.focusChanged?.();
    this.draw();
  }
  commentAt(p, id) {
    const frame = !id && this.outputs?.size && this.frameAt(p);
    if (frame && this.outputs.has(frame.frameId)) {
      if (!frame.latest) return null;
      const b = this.outputs.get(frame.frameId);
      return { surface: 'render', renderFrame: frame.frameId, x: (p.x - b.x) / b.w, y: (p.y - b.y) / b.h };
    }
    const b = this.nodes.get(id);
    if (b) {
      const local = rotate(p, center(b), -this.node(id).rotation);
      return {
        surface: id,
        x: b.w ? unit((local.x - b.x) / b.w) : 0.5,
        y: b.h ? unit((local.y - b.y) / b.h) : 0.5,
      };
    }
    return { surface: 'frame', ...this.rel(p, false) };
  }
  commentPoint(pin) {
    const b = pin.surface === 'render' ? this.outputs.get(pin.renderFrame) : this.view;
    const { x, y } = commentPosition(this.scene, pin);
    return { x: b.x + x * b.w, y: b.y + y * b.h };
  }
  commentMarkup() {
    if (this.tool !== 'comment') return '';
    const pins = this.scene.comments.slice();
    const draft = this.commentDraft;
    if (draft && !pins.some((p) => p.id === draft.id)) pins.push(draft);
    return pins
      .map((pin, i) => {
        const moving = this.drag?.type === 'comment' && this.drag.pin === pin && this.drag.moved;
        const at = moving && this.drag.position ? this.drag.position : pin;
        if (at.surface === 'render' && !this.outputs.has(at.renderFrame)) return '';
        if (at.surface !== 'render' && at.surface !== 'frame' && !this.nodes.has(at.surface)) return '';
        const point = this.commentPoint(at);
        if (at.surface === 'frame' && this.outputs.has(this.frameAt(point)?.frameId)) return '';
        return pinMarkup(pin, point, i, moving || pin.id === draft?.id, this.svg);
      })
      .join('');
  }

  // Both tabs use the same paper. A render never participates in sizing the board.
  layout(view) {
    return frames(this.scene).map((frame) => {
      const hasRender = Boolean(frame.latest || this.hooks.isRendering?.(frame));
      const showRender = hasRender && !this.hooks.isDrawing?.(frame);
      return { frame, box: frameBox(this.scene, view, frame), hasRender, showRender };
    });
  }
  // Marquee selection and group expansion must skip the same hidden objects as the SVG.
  visibleScene() {
    if (!this.outputs?.size) return this.scene;
    const visible = (o) => this.nodes.has(o.id);
    return { ...this.scene, items: this.scene.items.filter(visible), photos: this.scene.photos.filter(visible) };
  }
  fit() {
    const W = this.svg.clientWidth,
      H = this.svg.clientHeight;
    if (!W || !H) return;
    const compact = H < 580;
    const top = W <= 550 ? (compact ? 135 : 150) : compact ? 86 : W < 660 ? 112 : 122;
    const bottom = W <= 700 ? (compact ? 155 : 186) : compact ? 148 : 169;
    const available = Math.max(100, H - top - bottom);
    const margin = W < 650 ? 21 : W < 1000 ? 30 : 64;
    // Leave matching space for the inspector so picking a layer doesn't
    // hide it behind its own controls or shift the view under the pointer.
    const side = this.hooks?.layerInset?.() || margin;
    const width = W - 2 * side;
    const a = aspect(this.scene.ratio);
    // Frame boxes already account for all visible space taken up by clipped art.
    const content = [...this.scene.photos, ...this.scene.items].filter((o) => !objectFrame(this.scene, o));
    const calc = (w) => {
      const h = w / a;
      const f = { x: 0, y: 0, w, h, z: 1 };
      const cards = content.map((o) => visualBounds(o, pixelBox(o, f)));
      for (const frame of frames(this.scene)) cards.push(frameBox(this.scene, f, frame));
      const left = Math.min(0, ...cards.map((b) => b.x)),
        right = Math.max(w, ...cards.map((b) => b.x + b.w));
      const start = Math.min(0, ...cards.map((b) => b.y)),
        end = Math.max(h, ...cards.map((b) => b.y + b.h));
      return { left, start, wide: right - left, tall: end - start };
    };
    let lo = 0.001,
      hi = Math.min(width, available * a, 1450);
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2,
        b = calc(mid);
      if (b.wide > width || b.tall > available) hi = mid;
      else lo = mid;
    }
    const b = calc(lo);
    this.view = {
      x: (W - b.wide) / 2 - b.left,
      y: top + (available - b.tall) / 2 - b.start,
      w: lo,
      h: lo / a,
      z: 1,
    };
    this.draw();
  }
  zoom(factor, p = { x: this.svg.clientWidth / 2, y: this.svg.clientHeight / 2 }) {
    const v = this.view,
      k = clamp(v.z * factor, 0.36, 5) / v.z;
    v.x = p.x + (v.x - p.x) * k;
    v.y = p.y + (v.y - p.y) * k;
    v.w *= k;
    v.h *= k;
    v.z *= k;
    this.hooks.viewChanged?.();
    if (!this.commentDraft) this.hooks.close();
    this.draw();
  }
  choose(tool) {
    this.cancel();
    if (this.tool === 'pen' || this.editPath) this.finishPen();
    this.tool = tool;
    this.selected = null;
    this.hooks.close();
    this.draw();
  }
  draw() {
    const f = this.view,
      s = this.scene,
      { svg } = this;
    const active = this.drag;
    const wire = this.link;
    const hot = wire?.target;
    const ink = wire ? palette[this.node(wire.id)?.ink ?? 1] : null;
    const layout = this.layout(f);
    this.outputs = new Map(layout.filter((e) => e.showRender).map((e) => [e.frame.frameId, e.box]));
    this.nodes.clear();
    const owners = new Map();
    for (const o of [...s.items, ...s.photos]) {
      const owner = objectFrame(s, o);
      // An object dragged across the image stays visible until it lands.
      const moving = active && (active.id === o.id || active.nodes?.includes(o));
      if (owner && this.outputs.has(owner.frameId) && !moving) continue;
      owners.set(o, owner);
      this.nodes.set(o.id, pixelBox(o, f));
    }
    const visible = this.visibleScene();
    const { items, photos } = visible;
    const lines = visibleConnections(visible, this.selection, this.selected === 'frame', wire?.id);
    const groups = groupMembers([...items, ...photos]);
    const highlighted = (o) => (o.id === hot || o.groups?.includes(hot) ? ink : null);
    const bounds = (o) => visualBounds(o, this.nodes.get(o.id));
    this.freeBounds = [...owners.keys()].filter((o) => !owners.get(o)).map(bounds);
    // At high zoom a connected card may be completely outside the window.
    // Keep it editable without moving either the camera or the actual photo.
    this.hooks.peek?.(
      photos.filter((p) => {
        if (!lines.has(p.id) || wire || active || this.tool !== 'select') return false;
        const b = bounds(p);
        return b.x + b.w < 36 || b.x > svg.clientWidth - 36 || b.y + b.h < 82 || b.y > svg.clientHeight - 92;
      })
    );
    const corner = (b) => Math.min(b.w * 0.04, b.h * 0.075, 26);
    const mask = `<defs>${layout
      .map(
        ({ frame, box: area }) =>
          `<clipPath id="${clipId(frame)}" clipPathUnits="userSpaceOnUse"><rect ${box(area)} rx="${corner(area)}"/></clipPath>`
      )
      .join('')}</defs>`;
    const resize = this.tool === 'select' && !wire && this.selected === 'frame';
    const edges = resize
      ? ['n', 's', 'w', 'e', 'nw', 'ne', 'sw', 'se']
          .map((grip) => {
            const x = f.x + (grip.includes('e') ? f.w : grip.includes('w') ? 0 : f.w / 2);
            const y = f.y + (grip.includes('s') ? f.h : grip.includes('n') ? 0 : f.h / 2);
            const w = grip.length > 1 ? 18 : grip === 'n' || grip === 's' ? Math.max(0, f.w - 18) : 12;
            const h = grip.length > 1 ? 18 : grip === 'e' || grip === 'w' ? Math.max(0, f.h - 18) : 12;
            const handle =
              grip.length === 2
                ? `<circle class="frameHandle" cx="${x}" cy="${y}" r="4" fill="white" stroke="${blue}" stroke-width="1.2"/>`
                : '';
            return `<g data-framegrip="${grip}" data-grip="${grip}"><rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" fill="transparent"/>
        ${handle}</g>`;
          })
          .join('')
      : '';
    const empty =
      layout.length === 1 && !s.items.length && !s.photos.length && !active && this.tool === 'select';
    const guide =
      empty && f.w > 252 && f.h > 128
        ? `<g class="emptyGuide" pointer-events="none" transform="translate(${f.x + f.w / 2} ${f.y + f.h / 2})" text-anchor="middle" color="#77787d">
      <path d="M-30 -6c13 8 25-15 11-14-11 1-3 16 16 8" stroke="currentColor" stroke-width="1.5" stroke-dasharray="3 4" fill="none"/>
      ${svgIcon('pencil', -1, -34, 27)}
      <text y="22" font-size="14" font-weight="500" fill="currentColor">Draw a shape or drop an image</text>
    </g>`
        : '';
    const selectedFrame = this.selected === 'frame';
    const papers = layout
      .slice()
      .sort((a, b) => Number(a.frame === s) - Number(b.frame === s))
      .map(({ frame, box: f, hasRender, showRender }) => {
        const focused = frame === s,
          selected = focused && selectedFrame;
        const lit = hot === 'frame' && wire.targetFrame === frame.frameId;
        const tabWidth = f.w >= 448 ? 196 : f.w >= 292 ? 152 : 76;
        const titleWidth = hasRender ? (f.w - tabWidth) / 2 - 30 : f.w - (f.w < 100 ? 22 : f.w < 227 ? 50 : 143);
        const chars = Math.max(0, Math.floor(titleWidth / 7));
        const title = escapeText(frame.name);
        const shortTitle = escapeText(
          chars < 2 ? '' : frame.name.length > chars ? frame.name.slice(0, chars - 1) + '…' : frame.name
        );
        const image = showRender && frame.latest
          ? `<image href="${photoUrl(frame.latest)}" ${box(f)} preserveAspectRatio="xMidYMid slice" clip-path="url(#${clipId(frame)})"/>`
          : '';
        const panel = hasRender ? `role="tabpanel" aria-labelledby="${showRender ? 'render' : 'drawing'}-${frame.frameId}"` : '';
        return `<g data-paper="${frame.frameId}" id="paper-${frame.frameId}" ${panel} class="${focused ? 'focused' : ''}">
      <rect class="paper" fill="#fff" ${box(f)} rx="${corner(f)}"/>
      ${showRender ? image : focused ? guide : ''}
      <rect data-frame="true" ${showRender ? `data-output="${frame.frameId}"` : ''} fill="transparent" rx="${corner(f)}" ${box(f)} stroke="${lit ? ink : selected ? blue : 'transparent'}" stroke-width="${lit ? 3 : selected ? 2 : 1}"/>
      ${focused ? edges : ''}<g transform="translate(${f.x} ${f.y - 39})" color="${selected ? '#185bc5' : focused ? '#4c4e54' : '#77797e'}" class="frameTitle" data-dimensions="true" role="button" aria-label="${title}"><title>${title} · Drag to move · Option-drag to duplicate · Double-click to rename</title>
        <rect x="-4" y="-7" width="${Math.max(52, f.w)}" height="26" fill="transparent"/>
        ${svgIcon('grip', -3, -3, 17)}
        <text x="20" y="10" font-size="13" font-weight="540" fill="currentColor">${shortTitle}</text>
      </g></g>`;
      })
      .join('');
    const arrows = [],
      tips = [],
      outlines = [],
      overlays = [],
      cards = new Map();
    const links = [
      ...photos,
      ...items.filter((o) => o.target || o.id === this.selected || wire?.id === o.id),
    ];
    links.forEach((p, i) => {
      const showLine = lines.has(p.id);
      const color = palette[p.ink ?? 1];
      const b = this.nodes.get(p.id),
        live = wire?.id === p.id;
      const dest = live ? wire.target : p.target;
      const t = this.nodes.get(dest);
      let to;
      if (groups.has(dest)) {
        const r = selectionBox(groups.get(dest), f);
        const left = center(b).x < center(r).x;
        const x = left ? r.x - 7 : r.x + r.w + 7;
        const y = center(r).y;
        to = { x: x + (left ? -3 : 3), y };
        // Show the whole target while connecting or inspecting the photo.
        // At rest a short bracket keeps the arrow anchored across empty gaps.
        const mark =
          live || (!wire && this.selected === p.id)
            ? `<rect ${box({ x: r.x - 7, y: r.y - 7, w: r.w + 14, h: r.h + 14 })} rx="10"
            fill="${color}" fill-opacity=".04" stroke-dasharray="${live ? 'none' : '5 4'}"/>`
            : `<path d="M${x} ${y - 10}v20" stroke-linecap="round"/>`;
        if (showLine) {
          const label = escapeText(groupLabel(s, groups, dest));
          outlines.push(
            `<g pointer-events="none" aria-label="Mod ${i + 1} to ${label}" stroke="${color}" stroke-width="1.8">${mark}</g>`
          );
        }
      } else if (t) {
        const pt = center(t),
          target = this.node(dest);
        const local = rotate(center(b), pt, -target.rotation);
        const d = target.type === 'point' ? Math.max(13, t.w / 2) : t.w / 2;
        to = rotate({ x: pt.x + (pt.x > local.x ? -d - 3 : d + 3), y: pt.y }, pt, target.rotation);
      } else if (live) to = wire.tip;
      else if (dest === 'frame') {
        const target = layout.find((e) => e.frame.frameId === p.targetFrame)?.box || f;
        if (isMod(p)) to = frameEndpoint(target, center(b), bounds(p).w);
        else if (p.anchor)
          to = {x:target.x+p.anchor[0]*target.w, y:target.y+p.anchor[1]*target.h};
        else to = {
          x: b.x < target.x ? target.x : target.x + target.w,
          y: clamp(center(b).y, target.y, target.y + target.h),
        };
      }
      if (live && wire.rewire) to = wire.tip;
      const side = live ? wire.side : to && rotate(to, center(b), -p.rotation).x < center(b).x ? -1 : 1;
      const from = rotate(
        {
          x:
            b.x +
            (side > 0 ? b.w : 0) +
            (isMod(p) ? 0 : (p.type === 'point' ? Math.max(12, 28 - b.w / 2) : 12) * side),
          y: center(b).y,
        },
        center(b),
        p.rotation
      );
      if (showLine && to && distance(from, to) > 7) {
        arrows.push(arrow(from, to, color, from.x < center(b).x ? -1 : 1, live));
        // A separate, constant-size hit area keeps the line click-through.
        // Remove all tip targets during a drag so pin() sees the art beneath.
        if (isMod(p) && !wire && !active && !this.space && this.tool === 'select' && !this.editPath) {
          const offset = dest === 'frame' ? 0 : (to.x < from.x ? 5 : -5);
          tips.push(`<g class="wireEnd" data-node="${p.id}" data-port="${p.id}" data-rewire="${side}"
            transform="translate(${to.x+offset} ${to.y})" aria-label="Reconnect Mod ${i + 1}">
            <title>${rewireHint}</title>
            <circle r="14" fill="transparent"/>
            <circle class="wireGrip" r="10" stroke="${color}" stroke-width="1.6" fill="${color}" fill-opacity=".12"/>
          </g>`);
        }
        if (dest === 'frame' && !live)
          arrows.push(
            `<circle cx="${to.x}" cy="${to.y}" r="5" fill="${color}" stroke="white" stroke-width="1.5" pointer-events="none"/>`
          );
      }
      if (isMod(p))
        cards.set(p, cardMarkup(p, b, i, side, this.selected === p.id, highlighted(p), owners.get(p), f.w/s.width, overlays));
      else if (p.id === this.selected && !this.editPath && (p.tag || p.target))
        overlays.push(`<g data-node="${p.id}" class="port" data-port="${p.id}" role="button" aria-label="Connect shape">
          <circle cx="${from.x}" cy="${from.y}" r="11" fill="transparent"/><circle cx="${from.x}" cy="${from.y}" r="6" fill="${color}" stroke="#fff" stroke-width="2"/></g>`);
    });
    // Selecting a lower layer should lift its handles, never its artwork.
    const shapes = stackedNodes(visible).map((o) =>
      cards.get(o) ?? itemMarkup(
        o,
        this.nodes.get(o.id),
        this.selected === o.id,
        highlighted(o),
        this.editPath === o.id,
        owners.get(o),
        f.w/s.width,
        false,
        overlays
      )
    );
    const obstacles = [
      ...layout.flatMap(({ box: f, frame }) => {
        const w = Math.min(frame.latest ? 408 : 275, f.w);
        return [
          { x: f.x, y: f.y - 52, w: f.w, h: 48 },
          { x: f.x + f.w - w, y: f.y + f.h, w, h: 64 },
        ];
      }),
      ...photos.map(bounds),
      ...items
        .filter((o) => o.type === 'point' || isLight(o))
        .map((o) => {
          const c = center(this.nodes.get(o.id)),
            r = isLight(o) ? Math.max(13, this.nodes.get(o.id).w / 2) : 8;
          return { x: c.x - r, y: c.y - r, w: r * 2, h: r * 2 };
        }),
    ];
    const tags = items
      .filter(
        (o) =>
          o.id === this.selected &&
          !this.editPath &&
          active?.type !== 'rotate' &&
          (!o.tag || o.id === this.tagFocus)
      )
      .map((o) => labelMarkup(o, bounds(o), svg, obstacles));
    if (active?.type === 'draw') {
      const o = strokeToItem(this.tool, active.pts, f);
      shapes.push(itemMarkup({ ...o, id: 'sketch' }, pixelBox(o, f), false, null, false, objectFrame(s, o), f.w/s.width));
    }
    svg.innerHTML = [
      mask,
      papers,
      ...shapes,
      ...arrows,
      ...overlays,
      ...tags,
      ...outlines,
      this.selectionMarkup(),
      this.penMarkup(),
      ...tips,
      this.commentMarkup(),
    ].join('');
    this.hooks.penUI(this.tool === 'pen', Boolean(this.editPath), this.penPoints.length, this.penRedo.length);
    if (!this.cursor.hidden && !active) this.updateCursor();
    svg.classList.toggle('multi', Boolean(this.multi));
    svg.classList.toggle('movingPin', active?.type === 'comment' && Boolean(active.moved));
    svg.dataset.mode = wire ? 'link' : active?.type === 'pan' ? 'panning' : this.space ? 'hand' : this.tool;
    svg.classList.toggle('frameSelected', selectedFrame);
    this.hooks.controls(layout);
    document.querySelector('#fit').textContent = Math.round(f.z * 100) + '%';
    document.querySelectorAll('[data-tool]').forEach((el) => {
      const state = String(el.dataset.tool === this.tool);
      if (el.getAttribute('aria-pressed') !== state) el.setAttribute('aria-pressed', state);
    });
    if (this.commentDraft) this.hooks.positionComment(this.commentDraft);
  }
  pin(p, modifiers = {}) {
    const hit = document.elementFromPoint(
      p.x + this.svg.getBoundingClientRect().left,
      p.y + this.svg.getBoundingClientRect().top
    );
    const source = this.node(this.link.id);
    this.link.detach = false;
    if (!source || !this.svg.contains(hit)) return null;
    const paper = this.frameAt(p, hit);
    this.link.targetFrame = paper?.frameId;
    if (paper && (hit.closest('[data-dimensions]') || this.outputs?.has(paper.frameId))) return 'frame';
    const node = hit.closest('[data-node]')?.dataset.node;
    if (this.link.rewire && node === source.id) {
      this.link.detach = true;
      return null;
    }
    const target = connectionTarget(
      this.scene,
      source,
      node,
      p,
      this.view,
      modifiers.metaKey || modifiers.ctrlKey
    );
    // An invalid target (e.g. a cyclic connection), an overlay or a pointer
    // released outside the window should never erase the original connection.
    this.link.detach = this.link.rewire && !target && !paper && hit === this.svg;
    return target || (!node && paper ? 'frame' : null);
  }
  aim(p, modifiers) {
    this.link.tip = p;
    const wasDetaching = this.link.detach;
    const target = this.pin(p, modifiers);
    if (target === this.link.target && wasDetaching === this.link.detach) return;
    this.link.target = target;
    const groups = groupMembers([...this.scene.items, ...this.scene.photos]);
    let text = this.link.rewire ? rewireHint : linkHint;
    if (this.link.detach) text = 'Release to disconnect · Esc to cancel';
    else if (groups.has(target)) {
      const key = navigator.platform.includes('Mac') ? '⌘' : 'Ctrl';
      text = `${groupLabel(this.scene, groups, target)} · Hold ${key} for one object`;
    }
    this.hooks.hint(text);
  }
  modRole(target) {
    const subject = this.node(target) || this.scene.groupTags.find((g) => g.id === target);
    return target === 'frame' ? 'Style' : isLight(subject) ? 'Lighting' : 'Appearance';
  }
  setTarget(source, target, anchor = null, frameId = this.scene.frameId) {
    if (target === 'frame' && frameId) source.targetFrame = frameId;
    else delete source.targetFrame;
    source.target = target;
    source.anchor = target === 'frame' && !isMod(source) ? anchor : null;
    if (source.autoRole && target) source.role = this.modRole(target);
    else if (isMod(source) && source.type !== 'mod') {
      if (target === 'frame' && source.role === 'Appearance') source.role = 'Style';
      if (source.role !== 'Other' && this.modRole(target) === 'Lighting') source.role = 'Lighting';
    }
    this.hooks.change();
  }
  finishLink(p, modifiers) {
    const target = this.pin(p, modifiers);
    const { id, detach, targetFrame } = this.link;
    const paper = findFrame(this.scene, targetFrame) || this.scene;
    const source = this.node(id);
    this.link = null;
    this.hooks.hint('');
    if (detach) {
      this.selected = id;
      this.setTarget(source, null);
      this.hooks.message?.('Mod disconnected.', 1800);
    } else if (target) {
      const b = frameBox(this.scene, this.view, paper);
      if (isMod(source)) {
        this.selected = source.id;
        const group = groupMembers([...this.scene.items, ...this.scene.photos]).has(target);
        const label = target === 'frame' ? paper.name : group ? 'group' : this.node(target)?.tag || 'object';
        this.hooks.message?.('Mod linked to ' + label + '.', 2300);
      }
      this.setTarget(source, target, [unit((p.x - b.x) / b.w), unit((p.y - b.y) / b.h)], paper.frameId);
    } else this.draw();
  }
  down(e) {
    if (e.button !== 0 && !(this.space && e.button === 1)) return;
    e.preventDefault();
    this.svg.focus({ preventScroll: true });
    const p = this.xy(e),
      el = e.target;
    this.svg.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, p);
    this.hooks.close();
    if (this.pointers.size > 1) {
      this.revertDrag();
      this.drag = { type: 'pinch' };
      this.link = null;
      this.hooks.hint('');
      this.draw();
      return;
    }
    if (this.link) {
      this.finishLink(p, e);
      return;
    }
    const id = el.closest('[data-node]')?.dataset.node;
    const edit = el.closest('[data-edit]');
    const port = el.closest('[data-port]');
    const grip = el.closest('[data-grip]')?.dataset.grip;
    if (!edit) this.tagFocus = null;
    const pan = Boolean(this.space);
    if (
      this.scene.others?.length &&
      !pan &&
      !this.penPoints.length &&
      !this.editPath &&
      !grip &&
      !port &&
      !edit
    ) {
      const owner = this.tool === 'select' && id && objectFrame(this.scene, this.node(id));
      const paper =
        owner?.frameId ||
        el.closest('[data-paper]')?.dataset.paper ||
        this.frameAt(p)?.frameId;
      this.activate(paper);
    }
    const start = { pointer: e.pointerId, start: p, id, corner: el.closest('[data-rotate]')?.dataset.rotate };
    if (!pan && this.tool === 'comment') {
      const pin = this.scene.comments.find((c) => c.id === el.closest('[data-comment]')?.dataset.comment);
      const position = this.commentAt(p, id);
      this.hooks.hint('');
      if (pin || position) {
        const anchor = pin ? this.commentPoint(pin) : p;
        this.drag = { ...start, type: 'comment', pin, position, anchor };
      }
      return;
    }
    if (!pan && el.closest('[data-output]') && !(this.tool === 'select' && e.altKey)) {
      this.selected = null;
      this.draw();
      if (this.tool !== 'select') this.hooks.message('Switch to Drawing to edit this frame.', 2300);
      else if (this.scene.latest) this.hooks.inspect?.();
      return;
    }
    if (!pan && this.tool === 'pen') return this.startPoint(start, p);
    const vertex = el.closest('[data-vertex]');
    if (!pan && this.editPath && !vertex) this.editPath = null;
    const item = this.node(id);
    const selecting = !pan && this.tool === 'select';
    const onHandle = grip || start.corner;
    if (selecting && item && e.shiftKey && !onHandle && !port) {
      const toggled = expandGroups(this.visibleScene(), [item]);
      const current = new Set(this.selection);
      const removing = current.has(item);
      for (const o of toggled)
        if (removing) current.delete(o);
        else current.add(o);
      this.selectNodes([...current]);
      this.draw();
      return;
    }
    if (
      selecting &&
      (el.closest('[data-multi]') ||
        (item &&
          !onHandle &&
          !port &&
          !edit &&
          !e.metaKey &&
          !e.ctrlKey &&
          (this.multi?.has(id) || (groupOf(item) && this.selected !== id))))
    ) {
      if (!this.multi?.has(id) && item) this.selectNodes(expandGroups(this.visibleScene(), [item]));
      if (this.multi) {
        this.startSelectionDrag(start, el, grip, e.altKey);
        this.draw();
        return;
      }
    }
    const title = el.closest('[data-dimensions]');
    if (selecting && (title || (e.altKey && !onHandle && !id && el.closest('[data-paper]')))) {
      this.drag = {
        ...start,
        type: 'translate',
        copy: e.altKey,
        rename: Boolean(title && !e.altKey && this.selected === 'frame'),
        view: { ...this.view },
        fixed: stationaryNodes(this.scene),
        left: this.scene.left,
        top: this.scene.top,
      };
    } else if (!pan && this.tool === 'select' && el.closest('[data-framegrip]')) {
      this.selected = 'frame';
      this.drag = {
        ...start,
        type: 'frame',
        grip,
        original: structuredClone(this.scene),
        view: { ...this.view },
      };
    } else if (selecting && port) {
      const b = this.nodes.get(id);
      const rewire = Boolean(port.dataset.rewire);
      if (!rewire) this.selected = id;
      this.link = {
        id, rewire,
        tip: p,
        side: rewire ? Number(port.dataset.rewire) :
          rotate(p, center(b), -this.node(id).rotation).x < center(b).x ? -1 : 1,
      };
      this.drag = { ...start, type: 'link' };
      this.hooks.hint(rewire ? rewireHint : linkHint);
    } else if (selecting && edit) {
      this.selected = id;
      this.tool = 'select';
      this.draw();
      this.hooks.edit(id, p);
      return;
    } else if (!pan && this.tool !== 'select') {
      if (this.scene.items.length >= 100) return this.hooks.message('This canvas has 100 marks.');
      this.selected = null;
      this.drag = { ...start, type: 'draw', pts: [this.rel(p, false)] };
    } else if (!pan && id) {
      this.selected = id;
      const origin = { ...this.node(id) };
      const b = pixelBox(origin, this.view);
      this.drag = {
        ...start,
        type: vertex ? 'vertex' : el.closest('[data-rotate]') ? 'rotate' : grip ? 'resize' : 'move',
        contour: Number(vertex?.dataset.contour || 0),
        vertex: vertex && Number(vertex.dataset.vertex),
        handle: vertex?.dataset.handle,
        pivot: center(b),
        box: b,
        grip,
        origin,
        copy: e.altKey,
      };
    } else {
      if (pan) this.drag = { ...start, type: 'pan', view: { ...this.view } };
      else {
        this.drag = {
          ...start,
          type: 'marquee',
          initial: this.selection,
          previous: this.selected,
          extend: e.shiftKey,
        };
        if (!e.shiftKey) this.selected = null;
      }
    }
    this.draw();
  }
  move(e) {
    const p = this.xy(e);
    const d = this.drag;
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, p);
    if (this.link) {
      this.aim(p, e);
      this.draw();
      return;
    }
    if (!d) {
      if (this.tool === 'pen' && this.penPoints.length && !this.space) this.previewSegment(p);
      return;
    }
    if (d.type === 'pinch') {
      const [a, b] = this.pointers.values();
      if (a && b) {
        const dist = distance(a, b);
        if (d.dist && dist > 0) this.zoom(dist / d.dist, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        d.dist = dist;
      }
      return;
    }
    if (e.pointerId !== d.pointer) return;
    const dx = p.x - d.start.x,
      dy = p.y - d.start.y;
    if (!d.moved && Math.hypot(dx, dy) < (d.type === 'comment' ? 5 : 2)) return;
    if (!d.moved && d.type === 'translate' && (d.copy || e.altKey)) {
      const original = structuredClone(this.scene);
      const held = duplicateFrame(this.scene, d.fixed);
      if (!held) {
        this.drag = null;
        this.hooks.message('There isn’t enough room to duplicate this frame and all its contents.');
        return;
      }
      d.beforeCopy = original;
      d.selection = { single: this.selected, multi: this.multi };
      d.fixed = held;
      this.selected = 'frame';
    }
    if (!d.moved && d.type === 'multi' && d.mode === 'move' && (d.copy || e.altKey)) {
      const copies = cloneNodes(this.scene, d.nodes);
      if (!copies) {
        this.drag = null;
        this.hooks.message('No room for more objects on this board.');
        return;
      }
      d.clone = true;
      d.nodes = copies;
      this.selectNodes(copies);
    }
    if (!d.moved && d.type === 'move' && (d.copy || e.altKey)) {
      const clone = this.hooks.duplicate(d.origin);
      if (!clone) {
        this.drag = null;
        return;
      }
      d.clone = true;
      this.selected = d.id = clone.id;
    }
    d.moved = true;
    const o = this.node(d.id),
      r = this.rel(p, false),
      f = this.view;
    if (d.type === 'comment') {
      const spot = { x: d.anchor.x + dx, y: d.anchor.y + dy };
      this.svg.classList.add('movingPin');
      const rect = this.svg.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + spot.x, rect.top + spot.y);
      d.position = this.commentAt(spot, hit?.closest('[data-node]')?.dataset.node);
      this.draw();
      return;
    }
    if (d.type === 'frame') {
      const a = d.original,
        v = d.view;
      const sx = d.grip.includes('e') ? 1 : d.grip.includes('w') ? -1 : 0;
      const sy = d.grip.includes('s') ? 1 : d.grip.includes('n') ? -1 : 0;
      const scale = v.w / a.width;
      let w = clamp(Math.round(a.width + (dx * sx) / scale), 1, 16384);
      let h = clamp(Math.round(a.height + (dy * sy) / scale), 1, 16384);
      if (e.shiftKey) {
        if (sx) h = Math.max(1, Math.round((w * a.height) / a.width));
        else w = Math.max(1, Math.round((h * a.width) / a.height));
      }
      if (w * h > 64000000 || h > 16384 || w > 16384 || w * scale < 18 || h * scale < 18) return;
      const left = sx < 0 ? a.width - w : 0,
        top = sy < 0 ? a.height - h : 0;
      reframe(this.scene, a, w, h, left, top);
      if (a.frameId) {
        this.scene.left = a.left + left;
        this.scene.top = a.top + top;
      }
      this.view = { x: v.x + left * scale, y: v.y + top * scale, w: w * scale, h: h * scale, z: v.z };
      this.draw();
      return;
    }
    if (d.type === 'marquee') {
      d.rect = marquee(d.start, p);
      const hits = hitNodes(this.visibleScene(), f, d.rect);
      this.selectNodes(d.extend ? [...new Set([...d.initial, ...hits])] : hits);
    } else if (d.type === 'multi') {
      transformSelection(d, p, f, e.shiftKey);
      if (d.mode === 'rotate') this.hooks.hint(`${d.rotation}°`);
    } else if (d.type === 'pan' || d.type === 'translate') {
      f.x = d.view.x + dx;
      f.y = d.view.y + dy;
      if (d.fixed) {
        offsetStationary(d.fixed, dx / f.w, dy / f.h);
        if (this.scene.frameId) {
          this.scene.left = d.left + (dx * this.scene.width) / f.w;
          this.scene.top = d.top + (dy * this.scene.height) / f.h;
        }
      }
    } else if (d.type === 'move') {
      o.x = d.origin.x + dx / f.w;
      o.y = d.origin.y + dy / f.h;
    } else if (d.type === 'rotate') {
      const angle = (d.origin.rotation || 0) + angleOf(p, d.pivot) - angleOf(d.start, d.pivot);
      o.rotation = normalizeAngle(angle, e.shiftKey);
      this.hooks.hint(`${o.rotation}°${e.shiftKey ? '' : ' · Shift to snap'}`);
    } else if (d.type === 'pen') {
      const point = this.penPoints.at(-1);
      point.out = r;
      point.in = { x: 2 * point.x - r.x, y: 2 * point.y - r.y };
    } else if (d.type === 'vertex') {
      const paths = projectedContours(d.origin, d.box);
      const a = paths[d.contour][d.vertex];
      const delta = rotate({ x: dx, y: dy }, { x: 0, y: 0 }, -o.rotation);
      if (d.handle) {
        a[d.handle].x += delta.x;
        a[d.handle].y += delta.y;
      } else if (e.altKey) {
        a.in = { x: a.x - delta.x, y: a.y - delta.y };
        a.out = { x: a.x + delta.x, y: a.y + delta.y };
      } else {
        for (const pt of [a, a.in, a.out]) {
          pt.x += delta.x;
          pt.y += delta.y;
        }
      }
      Object.assign(o, penGeometry(paths[0], o.closed, f, o.rotation, d.pivot, paths.slice(1)));
    } else if (d.type === 'resize') {
      resizeObject(o, d, p, f, e.shiftKey);
    } else if (d.type === 'draw') {
      if (e.shiftKey && ['box', 'ellipse'].includes(this.tool)) {
        const a = d.pts[0],
          sx = Math.sign(dx) || 1,
          sy = Math.sign(dy) || 1;
        const edge = Math.max(Math.abs(dx), Math.abs(dy));
        r.x = a.x + (sx * edge) / f.w;
        r.y = a.y + (sy * edge) / f.h;
      }
      d.pts.push(r);
      if (d.pts.length > 1024) d.pts = d.pts.filter((_, i) => i % 2 === 0);
    }
    if (movingObjects(d)) {
      // Switching frames follows the grab point, independent of the object's
      // center or how much still overlaps the previous frame.
      const frame = this.frameAt(p);
      for (const node of d.type === 'move' ? [o] : d.nodes) node.ownerFrame = frame ? frame.frameId : null;
    }
    this.draw();
  }
  up(e) {
    this.pointers.delete(e.pointerId);
    const d = this.drag,
      p = this.xy(e);
    if (!d) return;
    if (d.type === 'pinch') {
      this.drag = null;
      this.draw();
      return;
    }
    if (d.pointer !== e.pointerId) return;
    if ((d.moved && movingObjects(d)) || distance(p, d.start) > 3) this.move(e);
    this.drag = null;
    if (d.type === 'comment') {
      if (d.pin && d.moved) {
        if (d.position) Object.assign(d.pin, d.position);
        this.hooks.change();
      } else if (d.pin || d.position) {
        this.hooks.comment(d.pin || { ...d.position, id: crypto.randomUUID(), text: '', resolved: false });
      } else this.draw();
      return;
    }
    if (d.type === 'link') {
      if (distance(p, d.start) > 4) this.finishLink(p, e);
      else if (this.link?.rewire) this.cancel();
      return;
    }
    if (d.type === 'pan') this.hooks.viewChanged?.();
    if (d.type === 'pen') {
      this.penRedo = [];
      this.hooks.saveDraft?.();
    } else if (d.type === 'draw') {
      const o = strokeToItem(this.tool, d.pts, this.view);
      o.id = crypto.randomUUID();
      this.addDrawing(o);
    } else if (d.type === 'marquee') {
      if (!d.moved && !d.extend) this.selected = inside(p, this.view) ? 'frame' : null;
    } else if (d.type === 'multi') {
      if (d.mode === 'rotate') this.hooks.hint('');
      if (d.moved) this.hooks.change();
      else if (d.id && !this.selectedGroup) this.selectNodes(expandGroups(this.visibleScene(), [this.node(d.id)]));
    } else if (d.type === 'frame' || d.type === 'translate') {
      if (d.moved) this.hooks.change(false, d.view);
      else if (d.type === 'translate') {
        this.selected = 'frame';
        if (d.rename) this.hooks.rename();
      }
    } else if (['move', 'resize', 'rotate', 'vertex'].includes(d.type)) {
      if (d.type === 'rotate') {
        this.hooks.hint('');
        if (!d.moved) this.tagFocus = d.id;
      }
      if (d.moved) {
        this.last = null;
        this.hooks.change();
      } else if (d.type === 'move') {
        this.tagFocus = d.id;
        if (this.last?.id === d.id && Date.now() - this.last.time < 420) {
          if (this.node(d.id).type === 'pen') this.editPen(d.id);
          else this.hooks.edit(d.id, p);
        }
        this.last = { id: d.id, time: Date.now() };
      }
    }
    this.draw();
  }
  discardCopy(d) {
    setLayerOrder(this.scene, stackedNodes(this.scene).filter((o) => o.id !== d.id));
    this.selected = d.origin.id;
  }
  revertDrag() {
    const d = this.drag;
    if (d?.type === 'marquee') {
      this.selectNodes(d.initial);
      if (!d.initial.length) this.selected = d.previous;
    }
    if (d?.type === 'multi') {
      if (d.clone) {
        this.scene.items = this.scene.items.filter((o) => !d.nodes.includes(o));
        this.scene.photos = this.scene.photos.filter((o) => !d.nodes.includes(o));
        pruneGroups(this.scene);
        this.selectNodes(d.origins);
      } else d.nodes.forEach((o, i) => restoreNode(o, d.origins[i]));
      return;
    }
    if (d?.type === 'pan') this.view = d.view;
    if (d?.beforeCopy) {
      delete this.scene.layerOrder;
      Object.assign(this.scene, d.beforeCopy);
      this.view = d.view;
      this.selected = d.selection.single;
      this.multi = d.selection.multi;
      return;
    }
    if (d?.fixed) {
      offsetStationary(d.fixed, 0, 0);
      if (this.scene.frameId) Object.assign(this.scene, { left: d.left, top: d.top });
      this.view = d.view;
    }
    if (d?.type === 'frame') {
      Object.assign(this.scene, d.original);
      this.view = d.view;
    }
    if (d?.type === 'pen') this.penPoints.pop();
    if (d?.type === 'rotate' && d.origin.rotation === undefined && this.node(d.id))
      delete this.node(d.id).rotation;
    if (d?.clone) this.discardCopy(d);
    else if (d?.origin && this.node(d.id)) restoreNode(this.node(d.id), d.origin);
  }
  cancel() {
    this.tagFocus = null;
    this.revertDrag();
    this.pointers.clear();
    this.drag = null;
    this.link = null;
    this.hooks.hint('');
    this.draw();
  }
}
