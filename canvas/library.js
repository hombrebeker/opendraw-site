import {frames} from './workspace.js?v=9412975d5865';
import {itemMarkup,photoUrl} from './board.js?v=9412975d5865';
import {objectFrame, pixelBox, frameBox} from '../geometry.js?v=9412975d5865';

// Render small, read-only previews. No board listeners, account operations or
// saved bitmap copies are needed. A generated frame shows its latest image.
export function canvasPreview(canvas, index) {
  const s = canvas.scene;
  const focus = { x:0, y:0, w:s.width, h:s.height };
  const boxes = frames(s).map(frame => ({ frame, ...frameBox(s,focus,frame) }));
  const owners = new Map([...s.items,...s.photos].map(node=>[node,objectFrame(s,node)]));
  const content=boxes.map(({frame,x,y,w,h},i)=>{
    const key='preview-'+index+'-'+i;
    const area=`x="${x}" y="${y}" width="${w}" height="${h}"`;
    const paper=`<rect ${area} rx="${Math.min(w,h)*.033}" fill="white"/>`;
    const image=(file,props)=>`<image href="${photoUrl(file)}" ${props} preserveAspectRatio="xMidYMid slice"/>`;
    let body='';
    if(frame.latest) body=image(frame.latest,area);
    else {
      for(const p of s.photos) {
        if(!p.file || p.type==='mod' || owners.get(p)!==frame)continue;
        const b=pixelBox(p,focus);
        body+=image(p.file,`x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}"`);
      }
      for(const [n,o] of s.items.entries()) {
        if(owners.get(o)!==frame)continue;
        const copy={...o,id:key+'-'+n,paint:{...o.paint}};
        // Keep a hairline sketch legible at thumbnail scale.
        if (!o.paint?.strokeWidth && o.paint?.strokeWidth!==0) copy.paint.strokeWidth=Math.max(3.5,w/210);
        body+=itemMarkup(copy,pixelBox(copy,focus),false,null,false,null,1,true);
      }
    }
    return `<defs><clipPath id="${key}">${paper}</clipPath></defs>${paper}<g clip-path="url(#${key})">${body}</g>`;
  });
  const min=(k)=>Math.min(...boxes.map(b=>b[k])), x=min('x'), y=min('y');
  const w=Math.max(...boxes.map(b=>b.x+b.w))-x, h=Math.max(...boxes.map(b=>b.y+b.h))-y;
  return `<svg viewBox="${x} ${y} ${w} ${h}" aria-hidden="true">${content.join('')}</svg>`;
}

export function createLibrary(section,open,create) {
  const grid=section.querySelector('#canvasGrid'), search=section.querySelector('input');
  const empty=section.querySelector('#noResults');
  let entries=[];
  const previews=new IntersectionObserver(changes=>{
    for(const change of changes) if(change.isIntersecting) {
      const card=change.target;
      previews.unobserve(card);
      const i=Number(card.dataset.thumbnail);
      const canvas=entries[i];
      if (canvas && card.isConnected) card.querySelector('.thumbnail').innerHTML=canvasPreview(canvas,i);
    }
  },{root:section,rootMargin:'250px'});
  function filter() {
    const q=search.value.toLocaleLowerCase().trim();
    let count=0;
    for(const card of grid.children){
      if(!card.hasAttribute('data-thumbnail')){card.hidden=!!q;continue;}
      card.hidden=!entries[card.dataset.thumbnail].name.toLocaleLowerCase().includes(q);
      if(!card.hidden)count++;
    }
    empty.hidden=count>0;
  }
  search.oninput=filter;
  search.onkeydown=e=>{
    if(e.key==='Escape'){search.value='';filter();}
    if(e.key==='Enter' && search.value.trim()) grid.querySelector('[data-thumbnail]:not([hidden])')?.click();
  };
  return (canvases,ids,reset=false)=>{
    previews.disconnect();
    if(reset)search.value='';
    entries=canvases.slice().reverse();
    const add=document.createElement('button');
    add.className='fileTile createCanvas';
    add.innerHTML='<span class="thumbnail"><svg aria-hidden="true"><use href="#plus"/></svg></span><strong>New canvas</strong>';
    add.onclick=create;
    grid.replaceChildren(add);
    for(const [i,canvas] of entries.entries()) {
      const card=document.createElement('button');
      card.className='fileTile';
      card.dataset.thumbnail=i;
      card.setAttribute('aria-label','Open '+canvas.name);
      card.innerHTML='<span class="thumbnail"></span><strong></strong><small></small>';
      card.title=canvas.name;
      card.querySelector('strong').textContent=canvas.name;
      const n=frames(canvas.scene).length;
      card.querySelector('small').textContent=n+(n===1?' frame':' frames')+(ids.includes(canvas.id)?' · Open':'');
      card.onclick=()=>open(canvas);
      grid.append(card);
      previews.observe(card);
    }
    filter();
    if(reset)section.scrollTop=0;
  };
}
