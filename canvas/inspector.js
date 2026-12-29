import {appearance, clamp, isLight, isMod, paintLimits, setLightSize} from '../scene.js';
import {oneGroup} from './selection.js';

const kinds = {box:'Rectangle',ellipse:'Ellipse',pencil:'Drawing',pen:'Pen path',point:'Point'};
const icon = id => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
const round = x => Math.round(x*10)/10;
const titles = {opacity:'Opacity',strokeWidth:'Stroke width',
  fillOpacity:'Fill opacity',strokeOpacity:'Stroke opacity',radius:'Corner radius',
  w:'Width',h:'Height',diameter:'Diameter',power:'Intensity',softness:'Softness',
  fill:'Fill',stroke:'Stroke',color:'Light color'};

export function getValue(item, key, scene) {
  if (key==='w'||key==='diameter') return round(item.w*scene.width);
  if (key==='h') return round(item.h*scene.height);
  if (['color','power','softness'].includes(key)) return item[key];
  if (key==='radius' && isMod(item) && item.paint?.radius == null) return 14;
  return appearance(item)[key];
}

export function setValue(item,key,value,scene) {
  if (['w','h'].includes(key)) {
    // A Mod's dimensions are coupled, just like dragging a photo corner.
    const size = value/(key==='w' ? scene.width : scene.height);
    if (isMod(item)) {
      const other = key==='w' ? 'h' : 'w';
      item[other] *= size/item[key];
    }
    item[key] = size;
  } else if (key==='diameter') setLightSize(item,scene,value);
  else if (['color','power','softness'].includes(key)) item[key] = value;
  else {
    const paint = {...item.paint};
    // The translucent blue sketch is a guide. A chosen color starts solid
    // unless the artist already set a fill opacity.
    if (key==='fill' && paint.fillOpacity==null) paint.fillOpacity=100;
    paint[key]=value;
    item.paint=paint;
  }
}

function field(key,unit='%',prefix='') {
  const dimension = ['w','h','diameter'].includes(key);
  const max = paintLimits[key] ?? (dimension ? 16384 : 100);
  return `<label class="measure" title="${titles[key]}">${prefix && `<span>${prefix}</span>`}
    <input type="number" aria-label="${titles[key]}" data-key="${key}"
      min="${dimension ? 1 : 0}" step="${['strokeWidth','radius'].includes(key) ? .5 : 1}" max="${max}" inputmode="decimal">
    ${unit && `<span>${unit}</span>`}</label>`;
}
function slider(key) {
  return `<div class="propRow"><span>${titles[key]}</span>
    <input type="range" aria-label="Adjust ${titles[key].toLowerCase()}" data-key="${key}" min="0" max="100">
    ${field(key)}</div>`;
}
function swatch(key) {
  return `<div class="swatch">
    <input type="color" data-key="${key}" aria-label="${key==='color'?'Light color':titles[key]+' color'}">
    <span>#</span><input type="text" data-key="${key}" aria-label="${titles[key]} hex" spellcheck="false" autocomplete="off" maxlength="7">
  </div>`;
}
function colorSection(key) {
  return `<div class="propRow">${swatch(key)}${field(key+'Opacity')}</div>`;
}
function template(nodes) {
  const single=nodes.length===1 ? nodes[0] : null, first=nodes[0];
  const mod=nodes.every(isMod), light=nodes.every(isLight);
  const shape=nodes.every(o=>!isMod(o) && !(isLight(o)&&o.type==='point'));
  const corners=nodes.every(o=>o.type==='box'||isMod(o));
  const title=single ? mod ? 'Mod' : light ? 'Light' : kinds[first.type] :
    (oneGroup(nodes) ? 'Group' : 'Selection')+' · '+nodes.length;
  const symbol=single ? mod ? 'mod' : light ? 'light' : first.type==='point' ? 'ellipse' : first.type : 'frame';
  const sizes=single && single.type!=='point';
  return `<button type="button" class="propTitle" aria-expanded="true" aria-controls="propBody">
      ${icon(symbol)}<strong>${title}</strong>${icon('chevron')}</button>
    <div id="propBody">
      <section>
        ${sizes ? `<div class="propRow dimensions">${field('w','','W')}${mod ? icon('link') : ''}${field('h','','H')}</div>` : ''}
        ${single && light && single.type==='point' ? `<div class="propRow"><span>Diameter</span>${field('diameter','px')}</div>` : ''}
        ${slider('opacity')}
        ${corners ? `<div class="propRow"><span>Corner radius</span>${field('radius','px')}</div>` : ''}
      </section>
      ${light ? `<section><h3>Light</h3>${swatch('color')}${slider('power')}${slider('softness')}</section>` : ''}
      ${shape ? `<section><h3>Fill</h3>${colorSection('fill')}
        </section>
        <section><h3>Stroke</h3>${colorSection('stroke')}
        <div class="propRow"><span>Width</span>
          <input type="range" aria-label="Adjust stroke width" min="0" max="64" step="0.5" data-key="strokeWidth">
          ${field('strokeWidth','px')}</div></section>` : ''}
      <button type="button" class="propReset">Reset appearance</button>
    </div>`;
}

export function createInspector(root, board, commit) {
  let signature='',batch=null,fields=[],collapsed=false;
  const narrow = matchMedia('(max-width: 700px)');
  function fold(value) {
    collapsed=value;
    root.querySelector('.propTitle').setAttribute('aria-expanded', String(!value));
    root.querySelector('#propBody').hidden=value;
  }
  function refresh() {
    const nodes=board.selection;
    if (!nodes.length || board.tool!=='select') {
      root.hidden=true;
      signature='';
      batch=null;
      return;
    }
    const id=nodes.map(o=>[o.id,o.type,isLight(o),o.groups?.at(-1)].join('/')).join(',');
    if (signature!==id) {
      if (board.drag?.type==='marquee') {root.hidden=true;signature='';return;}
      root.innerHTML=template(nodes);
      fields = [...root.querySelectorAll('[data-key]')];
      signature=id;batch=null;
      fold(narrow.matches);
    }
    root.hidden=false;
    root.querySelector('.propReset').disabled=!nodes.some(o=>o.paint);
    for(const field of fields) {
      if (field===document.activeElement && ['number','text'].includes(field.type)) continue;
      const key=field.dataset.key;
      const values=nodes.map(o=>getValue(o,key,board.scene));
      const mixed=values.some(v=>v!==values[0]);
      const v=values[0];
      field.placeholder=mixed ? 'Mixed' : '';
      if (field.type==='color') {
        field.classList.toggle('mixed',mixed);
        if(field.value!==v)field.value=v;
      } else if (field.type==='range') {
        if (key==='strokeWidth' && field!==document.activeElement)
          field.max=Math.max(64, ...values);
        field.value=mixed ? Number(field.max)/2 : v;
        field.classList.toggle('mixed',mixed);
      } else field.value=mixed ? '' : field.type==='text' ? v.slice(1).toUpperCase() : v;
    }
  }
  root.addEventListener('input', e=>{
    const field=e.target, key=field.dataset.key;
    if (!key || board.drag) return;
    let value=field.value;
    if (field.type==='text') {
      if (!/^#?[0-9a-f]{6}$/i.test(value)) return;
      value='#'+value.replace('#','').toLowerCase();
    } else if (field.type!=='color') {
      if (!Number.isFinite(field.valueAsNumber)) return;
      value=clamp(field.valueAsNumber,+field.min,+field.max);
    }
    for(const o of board.selection) setValue(o,key,value,board.scene);
    commit(batch===field);
    batch=field;
  });
  root.addEventListener('change', ()=>{batch=null;});
  root.addEventListener('focusout', e=>{
    batch=null;
    if(e.target.matches('input')) queueMicrotask(refresh);
  });
  root.addEventListener('keydown',e=>{
    if(e.target.matches('input') && ['Enter','Escape'].includes(e.key)) {
      e.preventDefault();
      e.stopPropagation();
      board.svg.focus({preventScroll:true});
    }
  });
  root.addEventListener('click',e=>{
    if(e.target.closest('.propTitle')) fold(!collapsed);
    if(e.target.closest('.propReset')) {
      for(const o of board.selection) delete o.paint;
      batch=null;
      commit();
    }
  });
  return refresh;
}
