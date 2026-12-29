import { appearance, isLight, isMod, palette } from '../scene.js?v=c1af43f5bfa6';
import { layersByFrame, moveLayers, selectedLayers, siblings } from './layer-tree.js?v=c1af43f5bfa6';

const icon = (name, cls = '') => `<svg class="${cls}" aria-hidden="true"><use href="#${name}"/></svg>`;

export function createLayers(panel, board, { select, selectFrame, commit, photoUrl, viewChanged, preferences }) {
  const toggle = panel.querySelector('#toggleLayers');
  const list = panel.querySelector('#layerList');
  const forward = panel.querySelector('#layerForward');
  const backward = panel.querySelector('#layerBackward');
  const status = panel.querySelector('#layerStatus');
  const narrow = matchMedia('(max-width: 960px)');
  const folded = new Set();
  let names = new Map();
  let rows = [], selected = [], signature = '', selectionKey = '', drag, open;
  const element = (row) => list.children[rows.indexOf(row)];
  const rowAt = (el) => rows[el?.closest('[data-row]')?.dataset.row];
  const inset = () => {
    if (!open || narrow.matches) return 0;
    const box = panel.getBoundingClientRect();
    return box.width ? Math.ceil(box.left + Math.max(248, box.width)) + 18 : 0;
  };

  function display(value) {
    endDrag();
    open = value;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.title = open ? 'Hide layers' : 'Show layers';
    list.hidden = !open;
    forward.hidden = backward.hidden = !open;
    if (open) refresh();
  }
  function syncVisibility() {
    const expanded = !narrow.matches && !preferences().layersCollapsed;
    if (expanded !== open) display(expanded);
  }
  syncVisibility();
  toggle.onclick = () => {
    if (board.drag) return;
    const before = inset();
    display(!open);
    if (!narrow.matches) preferences().layersCollapsed = !open;
    if (inset() === before) return;
    if (board.view.z === 1) board.fit();
    viewChanged();
  };
  narrow.onchange = syncVisibility;
  document.addEventListener('pointerdown', (e) => {
    if (narrow.matches && open && !panel.contains(e.target)) display(false);
  }, true);

  function makeRow(row, index) {
    const el = document.createElement('div');
    el.dataset.row = index;
    el.dataset.layer = row.id;
    el.className = 'layerRow';
    el.tabIndex = -1;
    el.setAttribute('role', 'treeitem');
    el.setAttribute('aria-level', row.depth + 1);
    el.setAttribute('aria-posinset', row.parent.children.indexOf(row) + 1);
    el.setAttribute('aria-setsize', row.parent.children.length);
    el.style.setProperty('--level', Math.min(5, row.depth));
    const expandable = !!row.children?.length;
    const o = row.nodes[0];
    const type = row.frameId ? 'Frame' : row.children ? 'Group' : isMod(o) && row.name !== 'Mod' ? 'Mod' : '';
    const label = [row.name, type].filter(Boolean).join(' · ');
    el.setAttribute('aria-label', label);
    el.title = label;
    el.innerHTML = (expandable ? icon('chevron', 'layerFold') : '') +
      '<span class="layerIcon"></span><span class="layerText"><bdi></bdi></span>' +
      (row.frameId ? '' : icon('grip', 'layerGrip'));
    const preview = el.querySelector('.layerIcon');
    if (expandable) el.setAttribute('aria-expanded', String(!folded.has(row.id)));
    if (row.frameId) el.classList.add('layerFrame');
    else if (row.children) el.classList.add('layerGroup');
    if (!row.children && o.file) {
      const image = document.createElement('img');
      image.src = photoUrl(o.file);
      image.alt = '';
      image.draggable = false;
      preview.append(image);
    } else {
      preview.innerHTML = icon(row.icon);
      if (!row.children) {
        const paint = appearance(o);
        const color = isMod(o) ? palette[o.ink] : isLight(o) ? o.color : paint.fillOpacity > 10 ? paint.fill : paint.stroke;
        preview.style.setProperty('--swatch', color);
      }
    }
    el.querySelector('bdi').textContent = row.name;
    return el;
  }

  function focus(row, activate = true) {
    const el = element(row);
    if (!el) return;
    list.querySelector('[tabindex="0"]')?.setAttribute('tabindex', '-1');
    el.tabIndex = 0;
    if (activate) el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest' });
  }

  function refresh() {
    if (board.drag && board.drag.type !== 'marquee') return;
    const scene = board.scene;
    const tree = layersByFrame(scene);
    names = tree.names;
    selected = board.selected === 'frame'
      ? tree.children.filter((row) => row.frameId === scene.frameId)
      : selectedLayers(tree, board.selection, board.groupFocus);
    const peers = siblings(selected);
    forward.disabled = !peers || peers[0] === selected[0];
    backward.disabled = !peers || peers.at(-1) === selected.at(-1);
    if (!open) return;
    const key = selected.map((r) => [r.parent.id, r.id].join('/')).join(',');
    const changed = key !== selectionKey;
    selectionKey = key;
    if (changed) for (const row of selected) {
      for (let p = row.parent; p.id; p = p.parent) folded.delete(p.id);
    }
    const focused = rowAt(document.activeElement)?.id;
    const visible = [];
    function visit(parent) {
      for (const row of parent.children) {
        visible.push(row);
        if (row.children && !folded.has(row.id)) visit(row);
      }
    }
    visit(tree);
    const next = JSON.stringify(visible.map((r) => {
      const o = r.children ? null : r.nodes[0];
      return [r.id, r.depth, r.name, r.icon, folded.has(r.id), r.children?.length, o?.file, o?.ink, o?.color, o?.paint];
    }));
    rows = visible;
    if (next !== signature) {
      endDrag();
      signature = next;
      list.replaceChildren(...rows.map(makeRow));
    }
    const chosen = new Set(board.selection);
    for (const row of rows) {
      const el = element(row);
      const active = selected.includes(row);
      el.setAttribute('aria-selected', String(active));
      el.classList.toggle('member', !active && chosen.has(row.nodes[0]) && !row.children);
      el.classList.toggle('partial', !!row.children && !active && row.nodes.some((o) => chosen.has(o)));
    }
    const current = rows.find((row) => row.id === focused);
    if (changed && selected.length && !drag && !board.drag) focus(selected[0], !!focused);
    else if (current && !list.contains(document.activeElement)) focus(current);
    if (rows.length && !list.querySelector('[tabindex="0"]')) element(rows[0]).tabIndex = 0;
  }

  function fold(row) {
    if (folded.has(row.id)) folded.delete(row.id);
    else folded.add(row.id);
    refresh();
    focus(rows.find((r) => r.id === row.id));
  }
  function choose(row, extend = false) {
    if (row.frameId) {
      selectFrame(row.frameId);
      focus(rows.find((r) => r.id === row.id));
      return;
    }
    const nodes = new Set(extend ? board.selection : []);
    const remove = row.nodes.every((o) => nodes.has(o));
    for (const o of row.nodes) {
      if (remove) nodes.delete(o);
      else nodes.add(o);
    }
    select([...nodes], !extend && row.children ? row.id : null);
    focus(rows.find((r) => r.id === row.id));
  }
  function move(moving, gap) {
    if (board.drag || !moveLayers(board.scene, moving, gap)) return;
    const id = moving[0].id;
    commit();
    if (!open) return;
    const row = rows.find((r) => r.id === id);
    if (row) {
      focus(row, list.contains(document.activeElement));
      const peers = siblings([row]);
      status.textContent = row.name + ', position ' + (peers.indexOf(row) + 1) + ' of ' + peers.length;
    }
  }
  function step(up, end = false) {
    const peers = siblings(selected);
    if (!peers || drag) return;
    const index = up ? peers.indexOf(selected[0]) - 1 : peers.indexOf(selected.at(-1)) + 2;
    move(selected, end ? (up ? 0 : peers.length) : index);
  }
  forward.onclick = () => step(true);
  backward.onclick = () => step(false);
  panel.onkeydown = (e) => {
    if (e.key === ' ') e.stopPropagation();
    const row = rowAt(e.target);
    if (!row || board.drag || e.metaKey || e.ctrlKey) return;
    const i = rows.indexOf(row);
    switch (e.key) {
      case 'ArrowUp':
      case 'ArrowDown': {
        const up = e.key === 'ArrowUp';
        if (e.altKey) step(up, e.shiftKey);
        else focus(rows[i + (up ? -1 : 1)]);
        break;
      }
      case 'ArrowLeft':
        if (row.children?.length && !folded.has(row.id)) fold(row);
        else focus(row.parent);
        break;
      case 'ArrowRight':
        if (row.children?.length && folded.has(row.id)) fold(row);
        else focus(row.children?.[0]);
        break;
      case 'Home': focus(rows[0]); break;
      case 'End': focus(rows.at(-1)); break;
      case 'Enter':
      case ' ': choose(row, e.shiftKey); break;
      default: return;
    }
    e.preventDefault();
  };

  // Pointer capture keeps the drop target stable outside the source row.
  // On touch, leave the row scrollable and reserve the grip for dragging.
  function endDrag() {
    if (!drag) return;
    cancelAnimationFrame(drag.scroll);
    drag.marker?.classList.remove('before', 'after');
    list.querySelectorAll('.dragging').forEach((el) => el.classList.remove('dragging'));
    list.classList.remove('reordering');
    if (list.hasPointerCapture(drag.pointer)) list.releasePointerCapture(drag.pointer);
    drag = null;
  }
  function markGap() {
    const { x, y, moving } = drag;
    const box = list.getBoundingClientRect();
    drag.marker?.classList.remove('before', 'after');
    drag.gap = null;
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) return;
    const peers = siblings(moving);
    // Include the gaps between rows and the padding at the ends of the list.
    const at = (y) => rowAt(document.elementFromPoint(box.left + box.width / 2, y));
    let target = at(y) || at(y - 8) || at(y + 8);
    while (target && target.depth > moving[0].depth) target = target.parent;
    if (!peers.includes(target)) return;
    const top = element(target);
    const i = rows.indexOf(target);
    let last = i;
    while (rows[last + 1]?.depth > target.depth) last++;
    const bottom = element(rows[last]);
    // A drop on the middle of another row should cross it in either
    // direction. Use its header as the target even when a group is open.
    const header = top.getBoundingClientRect();
    const bias = peers.indexOf(drag.row) < peers.indexOf(target) ? -4 : 4;
    const after = y >= header.top + header.height / 2 + bias;
    drag.gap = peers.indexOf(target) + Number(after);
    drag.marker = after ? bottom : top;
    drag.marker.classList.add(after ? 'after' : 'before');
    drag.marker.style.setProperty('--drop-level', Math.min(5, target.depth));
  }
  function scroll() {
    if (!drag?.moving) return;
    const b = list.getBoundingClientRect();
    const dy = drag.y - b.top < 25 ? -8 : b.bottom - drag.y < 25 ? 8 : 0;
    if (dy && (dy < 0 ? list.scrollTop > 0 : list.scrollTop + list.clientHeight < list.scrollHeight)) {
      list.scrollTop += dy;
      markGap();
    }
    drag.scroll = requestAnimationFrame(scroll);
  }
  list.onpointerdown = (e) => {
    const row = rowAt(e.target);
    if (!row || row.frameId || board.drag || e.button !== 0 || !e.isPrimary || e.target.closest('.layerFold')) return;
    drag = { pointer: e.pointerId, row, x: e.clientX, y: e.clientY };
    list.setPointerCapture(e.pointerId);
  };
  list.onpointermove = (e) => {
    if (e.pointerId !== drag?.pointer) return;
    const row = drag.row;
    if (!drag.moving) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
      const moving = selected.includes(row) && siblings(selected) ? selected : [row];
      drag.moving = moving;
      list.classList.add('reordering');
      for (const r of moving) element(r)?.classList.add('dragging');
      drag.scroll = requestAnimationFrame(scroll);
    }
    drag.x = e.clientX;
    drag.y = e.clientY;
    markGap();
  };
  list.onpointerup = (e) => {
    if (e.pointerId !== drag?.pointer) return;
    if (drag.moving) {
      drag.x = e.clientX;
      drag.y = e.clientY;
      markGap();
    }
    const { row, moving, gap } = drag;
    endDrag();
    if (!moving) choose(row, e.shiftKey || e.metaKey || e.ctrlKey);
    else if (gap !== null && !board.drag) {
      if (moving !== selected) choose(row);
      move(moving, gap);
    }
  };
  list.onclick = (e) => {
    const row = rowAt(e.target);
    if (!row || board.drag) return;
    if (e.target.closest('.layerFold')) fold(row);
    else if (row.frameId || !e.detail) choose(row);
  };
  list.onpointercancel = list.onlostpointercapture = endDrag;
  window.addEventListener('blur', endDrag);
  document.addEventListener('keydown', (e) => {
    if (drag && e.key === 'Escape') {
      e.preventDefault();
      endDrag();
    }
  }, true);
  return { refresh, inset, step, syncVisibility, get names() { return names; } };
}
