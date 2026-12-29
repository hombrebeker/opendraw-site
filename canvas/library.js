import {frames} from './workspace.js?v=c1af43f5bfa6';
import {itemMarkup,photoUrl} from './board.js?v=c1af43f5bfa6';
import {objectFrame, pixelBox, frameBox} from '../geometry.js?v=c1af43f5bfa6';
import {isMod, stackedNodes} from '../scene.js?v=c1af43f5bfa6';

// Render small, read-only previews. No board listeners, account operations or
// saved bitmap copies are needed. A generated frame shows its latest image.
export function canvasPreview(canvas, index) {
  const s = canvas.scene;
  const focus = { x:0, y:0, w:s.width, h:s.height };
  const boxes = frames(s).map(frame => ({ frame, ...frameBox(s,focus,frame) }));
  const stack = stackedNodes(s);
  const owners = new Map(stack.map(node=>[node,objectFrame(s,node)]));
  const content=boxes.map(({frame,x,y,w,h},i)=>{
    const key='preview-'+index+'-'+i;
    const area=`x="${x}" y="${y}" width="${w}" height="${h}"`;
    const paper=`<rect ${area} rx="${Math.min(w,h)*.033}" fill="white"/>`;
    const image=(file,props)=>`<image href="${photoUrl(file)}" ${props} preserveAspectRatio="xMidYMid slice"/>`;
    let body='';
    if(frame.latest) body=image(frame.latest,area);
    else {
      for(const [n,o] of stack.entries()) {
        if(owners.get(o)!==frame || o.type==='mod')continue;
        if(isMod(o)) {
          const b=pixelBox(o,focus);
          body+=image(o.file,`x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}"`);
          continue;
        }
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

export function createLibrary(section,open,create,remove) {
  const grid=section.querySelector('#canvasGrid'), search=section.querySelector('input');
  const empty=section.querySelector('#noResults');
  const dialog=section.querySelector('#deleteCanvasDialog');
  function confirmRemoval(canvas,card) {
    // Keep the canvas identity even if the grid refreshes during generation.
    dialog.querySelector('bdi').textContent=canvas.name;
    dialog.returnValue='';
    dialog.onclose=()=>{
      dialog.onclose=null;
      if(dialog.returnValue!=='delete')return;
      const index=[...grid.children].indexOf(card);
      if(!remove(canvas))return;
      const next=grid.children[index];
      const focus=next && !next.hidden ? next.querySelector('.fileTile') :
        grid.querySelector('[data-thumbnail]:not([hidden]) .fileTile') || grid.querySelector('.createCanvas:not([hidden])');
      (focus || search).focus({preventScroll:true});
    };
    dialog.showModal();
  }
  dialog.onclick=e=>{if(e.target===dialog)dialog.close('cancel');};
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
    empty.hidden=!q || count>0;
  }
  search.oninput=filter;
  search.onkeydown=e=>{
    if(e.key==='Escape'){search.value='';filter();}
    if(e.key==='Enter' && search.value.trim()) grid.querySelector('[data-thumbnail]:not([hidden]) .fileTile')?.click();
  };
  return (canvases,ids,reset=false)=>{
    previews.disconnect();
    if(reset || !canvases.length)search.value='';
    entries=canvases.slice().reverse();
    const add=document.createElement('button');
    add.className='fileTile createCanvas';
    add.innerHTML='<span class="thumbnail"><svg aria-hidden="true"><use href="#plus"/></svg></span><strong>New canvas</strong>';
    add.onclick=create;
    grid.replaceChildren(add);
    for(const [i,canvas] of entries.entries()) {
      const card=document.createElement('div');
      card.className='canvasFile';
      card.dataset.thumbnail=i;
      // Sibling controls keep a click on the trash button from opening the file.
      card.innerHTML=`<button class="fileTile"><span class="thumbnail"></span><strong></strong><small></small></button>
        <button class="deleteCanvas glass" aria-haspopup="dialog" title="Delete canvas">
          <svg aria-hidden="true"><use href="#trash"/></svg>
        </button>`;
      const tile=card.querySelector('.fileTile'), trash=card.querySelector('.deleteCanvas');
      tile.setAttribute('aria-label','Open '+canvas.name);
      tile.title=canvas.name;
      trash.setAttribute('aria-label','Delete '+canvas.name);
      tile.querySelector('strong').textContent=canvas.name;
      const n=frames(canvas.scene).length;
      card.querySelector('small').textContent=n+(n===1?' frame':' frames')+(ids.includes(canvas.id)?' · Open':'');
      tile.onclick=()=>open(canvas);
      trash.onclick=()=>confirmRemoval(canvas,card);
      grid.append(card);
      previews.observe(card);
    }
    filter();
    if(reset)section.scrollTop=0;
  };
}
