import { animateCloud, randomStream, paintingMotion } from './cloud.js?v=259f4715d82f';
import { installRotation, sampleArt, paintingBox } from './rotation.js?v=259f4715d82f';

// National Gallery of Art, Washington. Focus is measured in image widths
// so the eye line stays put when the welcome window changes aspect ratio.
export const paintings = [
  ['ginevra', 'Ginevra de’ Benci', 'Leonardo da Vinci', 'c. 1474–1478', '#14221e', .51, .41, 80, 111, 50724],
  ['vincent', 'Self-Portrait', 'Vincent van Gogh', '1889', '#132d44', .47, .38, 77, 117, 106382],
  ['bridge', 'The Japanese Footbridge', 'Claude Monet', '1899', '#263d34', .56, .375, 94, 124, 74796],
  ['redhat', 'Girl with the Red Hat', 'Johannes Vermeer', 'c. 1669', '#30191d', .48, .47, 78, 101, 60],
].map(([id,title,artist,date,tint,x,y,width,height,number]) =>
  ({id,title,artist,date,effect:'cloud',tint,x,y,width,height,number,src:'/art/' + id + '.jpg'}));

export function installGallery(panel, collection = paintings) {
  const glass = panel.querySelector('.refraction');
  // Keep one drawing surface per layer for the whole rotation.
  const layers = ['mist','points','dust'].map(name => {
    const layer = document.createElement('canvas');
    layer.className = name;
    return layer;
  });
  const title = panel.querySelector('.artLabel cite');
  const credit = panel.querySelector('.artLabel small');
  let stopCloud;
  panel.dataset.effect = 'cloud';
  installRotation(panel,collection,(index,image) => {
    const work = collection[index];
    panel.dataset.painting = work.id;
    const set = (name, value) => panel.style.setProperty('--' + name, value);
    set('art', 'url("' + work.src + '")');
    set('size', `max(calc(var(--stage-width) * ${work.width / 100}), calc(${work.height / 100} * var(--hero-h)))`);
    set('fx', work.x);
    set('fy', work.y);
    set('tint', work.tint);
    panel.classList.toggle('hasStill', Boolean(work.still));
    if (work.still) set('still', 'url("' + work.still + '")');
    else panel.style.removeProperty('--still');
    title.textContent = work.title;
    credit.textContent = work.artist + ' - ' + work.date;
    stopCloud?.();
    glass.replaceChildren(...layers);
    stopCloud = pointCloud(glass, work, layers, image);
  });
}

// The painting is sampled only while this effect is visible. All points
// come from the same crop as the intact right side, including after resize.
function pointCloud(host, work, layers, decoded) {
  const painting = decoded || new Image();
  let timer, stopAnimation, cachedSize;
  const observer = new ResizeObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(draw, 80);
  });
  observer.observe(host);
  if (decoded) draw();
  else {
    painting.onload = draw;
    painting.src = work.src;
  }
  function draw() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h || !painting.naturalWidth || !layers[0].isConnected) return;
    if (cachedSize === w + ':' + h) return;
    cachedSize = w + ':' + h;
    stopAnimation?.();
    const rgb = sampleArt(work,painting,w,h);
    const scale = Math.min(2, devicePixelRatio, 3200 / w, 2200 / h);
    const rand = randomStream();
    const points = [], batches = [];
    const unit = Math.max(.72,w / 1440);
    const margin = Math.ceil(37*unit);
    for (const [depth,layer] of layers.entries()) {
      const main = depth === 1;
      const start = points.length;
      const step = [6.2, work.id === 'adam' ? 2.38 : 2.75, 9][depth] * unit;
      for (let v = -margin; v < h+margin; v += step) {
        for (let u = w * .31; u < w * .73; u += step) {
          // Flow away from the painting. Keep the underlying shape intact
          // until it breaks into wider, out-of-focus dots behind the copy.
          const t = Math.min(1,Math.max(0,(.66 - u / w) * 3.15));
          const flow = t * t;
          const x = u - w * (flow * (.27 + rand() * .19) + rand() * .055 * t) + step * rand();
          const y = v + h * flow * (.12 * Math.sin(v/h * 12 + t * 3) + (rand()-.5) * .24)
            + t * step * (rand() - .5) * 6;
          const blend = Math.max(0,Math.min(1,(x/w-.51)/.2));
          const edge = blend*blend*(3-2*blend);
          const sx = Math.max(0,Math.min(w-1, Math.round(u + flow * .19*w + rand()*3)));
          const sy = Math.max(0,Math.min(h-1,Math.round(v)));
          const p = (sx + w * sy) * 4;
          const glare = rand() ** 7;
          // As the dots meet the painting, converge on the sampled color.
          const light = 1 + (rand() * .85 + glare * 1.8 - .17) * (1-edge);
          const shimmer = (8 + glare * 78) * (1-edge);
          const color = c => Math.min(255, (rgb[p+c]*light + shimmer) | 0);
          const radius = unit * [.9 + rand()*6, .42 + rand()*.95 + glare*.5, 1 + rand()*3][depth];
          const alpha = (main ? .98 : .6) * (.62 + rand()*.38);
          if (x > (main ? w*.18 : -margin) && x < w*.73 && y > -margin && y < h+margin)
            points.push(x,y,main ? radius*(1-.36*edge) : radius,color(0)/255,color(1)/255,color(2)/255,alpha);
        }
      }
      batches.push({layer,start,end:points.length,scale:main ? scale : Math.min(1,scale)});
    }
    const surface = host.closest('#welcome');
    const ripple = paintingMotion(surface.querySelector('.paintingWave'), painting,
      paintingBox(work,painting,w,h),w,h,scale);
    stopAnimation = animateCloud(layers[1],w,h,new Float32Array(points),{surface,ripple,batches});
  }
  return () => {
    stopAnimation?.();
    observer.disconnect();
    clearTimeout(timer);
    painting.onload = null;
  };
}
