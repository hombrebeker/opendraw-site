import {installGallery} from './gallery.js';
const $=q=>document.querySelector(q);
const welcome=$('#welcome'), cinema=$('#cinema'), film=$('#film'), video=$('#chapter'),still=$('#still');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const steps=[...document.querySelectorAll('[data-step]')];
const descriptions={
  draw:'A blue pencil outline tagged as an object with the description “A boat with a red sail.”',
  light:'A warm light sits above and to the right of the sailboat.',
  reference:'A curved line connects a Mod containing Monet’s painting to the frame.',
  result:'The finished example image sits beside the original sketch in OpenDraw.'
};
let selected=steps[0], playRequest=0;
function stopStep(){
  playRequest++;
  video.pause();
  video.style.opacity='0';
}
function playStep(){
  stopStep();
  const request=playRequest;
  const {start,stop}=selected.dataset;
  const play=()=>{
    if(request!==playRequest)return;
    video.onseeked=()=>{
      if(request!==playRequest)return;
      video.style.opacity='1';
      video.play().catch(stopStep);
      function tick(){
        if(request!==playRequest||video.paused)return;
        if(video.currentTime>=Number(stop)){video.pause();return}
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    };
    video.currentTime=Number(start);
  };
  if(!video.hasAttribute('src'))video.src='/opendraw.mp4';
  if(video.readyState>=1)play();else video.onloadedmetadata=play;
}
video.onerror=()=>{stopStep();$('#replay').hidden=true};
steps.forEach((button,i)=>{
  button.onclick=()=>{
    stopStep();
    for(const b of steps){
      b.setAttribute('aria-expanded',String(b===button));
      document.getElementById(b.getAttribute('aria-controls')).hidden=b!==button;
    }
    selected=button;
    const step=button.dataset.step;
    still.src='/art/'+step+'.jpg';
    still.alt=descriptions[step];
    if(!reduced.matches)playStep();
  };
  button.onkeydown=e=>{
    if(!['ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();
    steps[(i+(e.key==='ArrowDown'?1:-1)+steps.length)%steps.length].focus();
  };
});
$('#replay').onclick=playStep;
$('#watch').onclick=()=>{
  stopStep();
  cinema.showModal();
  film.currentTime=0;
  film.play().catch(()=>{film.controls=true});
};
$('#sources').onclick=()=>$('#credits').showModal();
for(const dialog of document.querySelectorAll('dialog')){
  dialog.querySelector('.close').onclick=()=>dialog.close();
  dialog.addEventListener('click',event=>{
    const r=dialog.getBoundingClientRect();
    if(event.target===dialog && (event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom))dialog.close();
  });
  dialog.onclose=()=>{film.pause();updateGallery()};
}
let inView=true;
function updateGallery(){
  const paused=!inView||!!$('dialog[open]');
  welcome.toggleAttribute('data-sleeping',paused);
}
new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;updateGallery()}).observe(welcome);
new MutationObserver(updateGallery).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
document.addEventListener('visibilitychange',()=>{if(document.hidden){film.pause();stopStep()}});
installGallery(welcome);

