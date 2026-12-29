import { pointPainter, randomStream } from './cloud.js?v=5ea7d44baf24';

export const holdTime = 8000;
export const dissolveTime = 3400;

// Choose from the assets actually in this build. The standard Mac bundle
// only contains the museum collection.
export function rotationOrder(collection) {
  const index = new Map(collection.map(({id},i) => [id,i]));
  return [['adam','ginevra'],['starry','vincent'],['pearl','redhat'],['bridge']]
    .map(options => options.find(id=>index.has(id)))
    .filter(Boolean).map(id=>index.get(id));
}

export function stepArt(order, current, direction) {
  const i = order.indexOf(current);
  if (i < 0) return direction < 0 ? order.at(-1) : order[0];
  return order[(i + direction + order.length) % order.length];
}

// Both halves of a dissolve must sample the same crop as the still artwork.
export function paintingBox(work, painting, w, h) {
  const width = Math.max(w * work.width, h * work.height) / 100;
  const x0 = .72 * w - work.x * width;
  const y0 = Math.min(0, .45 * h - work.y * width);
  return {x0, y0, width, height:width * painting.naturalHeight / painting.naturalWidth};
}

export function sampleArt(work, painting, w, h) {
  const {x0,y0,width,height} = paintingBox(work,painting,w,h);
  const src = document.createElement('canvas');
  src.width = w;
  src.height = h;
  const ctx = src.getContext('2d', {willReadFrequently:true});
  ctx.fillStyle = work.tint;
  ctx.fillRect(0,0,w,h);
  ctx.drawImage(painting,x0,y0,width,height);
  return ctx.getImageData(0,0,w,h).data;
}

function smooth(a,b,x) {
  const t = Math.max(0, Math.min(1,(x-a)/(b-a)));
  return t*t*(3-2*t);
}

// At the midpoint neither image is visible. Each dot passes through the
// same moving wave from both directions, carrying color into the new scene.
export function dissolvePhase(t) {
  const incoming = t >= .5;
  const phase = 2 * (incoming ? 1-t : t);
  return {
    incoming, phase,
    image: 1 - smooth(.14,.77,phase),
    caption: 1 - smooth(.36,.76,phase),
    particles: smooth(.005,.5,phase),
    color: smooth(.34,.66,t)
  };
}

export function paintWave(width,height,from,to,sw,count) {
  const random = randomStream(1862);
  const unit = Math.sqrt(width*height / count) * .288;
  const points = new Float32Array(count*7);
  const field = new Float32Array(count*9);
  const sh = from.length / (4*sw);
  for (let i=0,j=0; i<points.length; i+=7,j+=9) {
    const u = .25 + random()*.75, v = random();
    const strand = random()-.5, depth = random(), seed = random();
    // Tighter strands carry the eye across the frame, while the nearest
    // particles drift farther away from the crest.
    const wave = 9*u + strand*1.5;
    const drift = depth**4;
    field[j] = u*width;
    field[j+1] = v*height;
    field[j+2] = width*(u-.008+strand*.04+(seed-.5)*(.018+.28*drift));
    field[j+3] = height*(.5 + .17*Math.sin(wave) + .05*Math.sin(wave*2.3)
      + strand*.14 + (random()-.5)*(.034+.98*drift));
    field[j+4] = height*(.23*Math.cos(wave) + .27*strand);
    field[j+5] = (random()*.18 + u*.26);
    field[j+6] = 4 * (Math.floor(u*sw) + Math.floor(v*sh)*sw);
    field[j+7] = (.18 + .67*seed) * (.4+depth);
    field[j+8] = (.27 + .56*random()) * smooth(.25,.52,u);
    points[i+2] = unit*(.4 + seed*.94 + depth**8*.82);
  }
  return (t, {phase,particles,color}) => {
    const flow = .5-t;
    for (let i=0,j=0; i<points.length; i+=7,j+=9) {
      const x = field[j], y = field[j+1], offset = field[j+5];
      const spread = smooth(offset,.56+offset,phase);
      const dx = width*flow*(.19 + offset*.55);
      points[i] = x + (field[j+2]+dx-x)*spread;
      points[i+1] = y + (field[j+3]+flow*field[j+4]-y)*spread;
      const pixel = field[j+6], light = field[j+7]+.64;
      const glow = (.009 + spread*.056) * light;
      for (let k=0; k<3; k++) {
        const a = from[pixel+k], b = to[pixel+k];
        points[i+3+k] = Math.min(1, (a+(b-a)*color)/255*light+glow);
      }
      points[i+6] = field[j+8]*particles*(1-.37*spread);
    }
    return points;
  };
}

function playDissolve(panel, before, after, oldImage, newImage, swap, complete) {
  const scene = panel.querySelector('.artScene');
  const caption = panel.querySelector('.artLabel');
  const canvas = panel.querySelector('#dissolve');
  const w = scene.clientWidth, h = scene.clientHeight;
  const scale = Math.min(2,devicePixelRatio,3200/w,2200/h);
  canvas.width = Math.round(w*scale);
  canvas.height = Math.round(h*scale);
  const paint = pointPainter(canvas);
  const sw = Math.min(640,w), sh = Math.max(1,Math.round(h*sw/w));
  const colors = sampleArt(before,oldImage,sw,sh);
  const next = sampleArt(after,newImage,sw,sh);
  // Keep a lower particle budget on the Canvas 2D fallback.
  const limit = paint.release ? 88000 : 10500;
  const wave = paintWave(w,h,colors,next,sw,Math.min(limit,Math.ceil(w*h/12)));
  const tint = work => [1,3,5].map(i=>parseInt(work.tint.slice(i,i+2),16));
  const start = tint(before), end = tint(after), dark = [14,20,26];
  let began, raf, swapped = false;
  canvas.hidden = false;
  function dispose() {
    cancelAnimationFrame(raf);
    paint.release?.();
    canvas.hidden = true;
    scene.style.removeProperty('opacity');
    scene.style.removeProperty('mask-image');
    caption.style.removeProperty('opacity');
    panel.style.setProperty('--tint',(swapped ? after : before).tint);
  }
  function frame(now) {
    began ??= now;
    const t = Math.min(1,(now-began)/dissolveTime);
    const state = dissolvePhase(t);
    const {phase, image, incoming} = state;
    if (incoming && !swapped) {
      swapped = true;
      swap();
    }
    if (t === 1) {
      dispose();
      complete();
      return;
    }
    const edge = phase*140-30;
    scene.style.maskImage = `linear-gradient(105deg,transparent ${edge-28}%,black ${edge+28}%)`;
    scene.style.opacity = image;
    caption.style.opacity = state.caption;
    const color = (incoming ? end : start).map((c,i)=>Math.round(c*image+dark[i]*(1-image)));
    panel.style.setProperty('--tint','rgb('+color.join(',')+')');
    paint(wave(t,state),scale);
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  return dispose;
}

async function preload(work) {
  const painting = new Image();
  painting.src = work.src;
  try {
    await painting.decode();
    return painting;
  } catch {
    return null;
  }
}

// The artwork runs independently of the account UI. Invalidate delayed
// decodes and animation frames whenever the welcome screen goes away.
export function installRotation(panel, collection, display) {
  const order = rotationOrder(collection);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let current = order[0] ?? 0;
  let timer, cancel, generation = 0;
  const visible = () => !panel.hidden && !panel.hasAttribute('data-sleeping') && !document.hidden && !reduce.matches;
  function show(index,image) {
    current = index;
    display(index,image);
  }
  function schedule() {
    const request = ++generation;
    clearTimeout(timer);
    cancel?.();
    cancel = null;
    if (!visible() || order.length < 2) return;
    const target = stepArt(order,current,1);
    const before = collection[current], after = collection[target];
    const ready = Promise.all([preload(before),preload(after)]);
    timer = setTimeout(async () => {
      const [oldImage,newImage] = await ready;
      if (request !== generation || !visible()) return;
      if (!newImage || !oldImage) {
        if (!newImage) order.splice(order.indexOf(target),1);
        else show(target,newImage);
        schedule();
        return;
      }
      cancel = playDissolve(panel,before,after,oldImage,newImage,
        () => show(target,newImage),
        () => { cancel = null; schedule(); });
    },holdTime);
  }
  document.addEventListener('visibilitychange',schedule);
  reduce.addEventListener('change',schedule);
  new MutationObserver(schedule).observe(panel,{attributes:true,attributeFilter:['hidden','data-sleeping']});
  show(current);
  schedule();
}
