// Positions and sizes in CSS pixels, followed by a normalized RGBA color.
// The same point batch draws the welcome painting and the render transition.
const stride = 7;
export function randomStream(seed = 24017) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function linkProgram(gl, vertex, fragment) {
  const program = gl.createProgram();
  const attach = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    gl.attachShader(program,shader);
    gl.deleteShader(shader);
  };
  attach(gl.VERTEX_SHADER,vertex);
  attach(gl.FRAGMENT_SHADER,fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const message = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(message);
  }
  gl.useProgram(program);
  return program;
}

export function pointPainter(canvas) {
  const gl = canvas.getContext('webgl', { antialias:false, depth:false, powerPreference:'low-power' });
  if (!gl) {
    const ctx = canvas.getContext('2d');
    return (points, scale) => {
      ctx.setTransform(scale,0,0,scale,0,0);
      ctx.clearRect(0,0,canvas.width / scale,canvas.height / scale);
      for (let i = 0; i < points.length; i += stride) {
        ctx.fillStyle = `rgba(${points[i+3]*255|0},${points[i+4]*255|0},${points[i+5]*255|0},${points[i+6]})`;
        ctx.beginPath();
        ctx.arc(points[i],points[i+1],points[i+2],0,Math.PI*2);
        ctx.fill();
      }
    };
  }
  const program = linkProgram(gl, `
    attribute vec3 point;
    attribute vec4 ink;
    uniform vec3 screen;
    varying vec4 color;
    varying float size;
    void main() {
      gl_Position = vec4((point.xy * screen.xy - 1.0) * vec2(1.0,-1.0),0.0,1.0);
      gl_PointSize = point.z * screen.z + 1.0;
      size = gl_PointSize;
      color = ink;
    }`, `
    precision mediump float;
    varying vec4 color;
    varying float size;
    void main() {
      float edge = size * (0.5 - length(gl_PointCoord - 0.5));
      gl_FragColor = vec4(color.rgb, color.a * smoothstep(0.0,1.0,edge));
    }`);
  const screen = gl.getUniformLocation(program,'screen');
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  for (const [name,count,offset] of [['point',3,0], ['ink',4,3]]) {
    const index = gl.getAttribLocation(program,name);
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index,count,gl.FLOAT,false,4*stride,4*offset);
  }
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  const draw = (points,scale) => {
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform3f(screen,2*scale/canvas.width,2*scale/canvas.height,2*scale);
    gl.bufferData(gl.ARRAY_BUFFER,points,gl.STREAM_DRAW);
    gl.drawArrays(gl.POINTS,0,points.length/stride);
  };
  draw.release = () => {
    gl.useProgram(null);
    gl.deleteBuffer(buffer);
    gl.deleteProgram(program);
  };
  return draw;
}

// Rest position, roaming distance, two wave vectors and a phase/rate per axis.
// Seed the paths once so pausing or dropping frames never changes a dot's route.
const motionStride = 11;
export function waveField(points, width, height) {
  const home = new Float32Array(points.length / stride * motionStride);
  const random = randomStream(7529);
  const amplitude = Math.min(.015 * width, .025 * height, 32);
  for (let i = 0, j = 0; i < points.length; i += stride, j += motionStride) {
    const u = points[i]/width, v = points[i+1]/height;
    const distance = Math.max(0, Math.min(1, (.71-u)/.27));
    const freedom = distance*distance*(3-2*distance);
    const lift = amplitude * (.09 + .91*freedom) * .95;
    const roll = 16*u + 5*v + .84*Math.sin(7*v-3*u);
    const ripple = 28*u - 9*v + .65*Math.sin(10*u+4*v);
    home[j] = points[i];
    home[j+1] = points[i+1];
    home[j+2] = amplitude * freedom * (.16 + .38*random());
    home[j+3] = lift * Math.sin(roll);
    home[j+4] = lift * Math.cos(roll);
    home[j+5] = lift * .38 * Math.sin(ripple);
    home[j+6] = lift * .38 * Math.cos(ripple);
    home[j+7] = random();
    home[j+8] = .11 + .18*random();
    home[j+9] = random();
    home[j+10] = .11 + .18*random();
  }
  return home;
}

// Ease between -1 and 1 without per-particle trigonometry.
function sway(cycles) {
  const t = Math.abs(2 * (cycles - Math.floor(cycles)) - 1);
  return 2*t*t*(3-2*t) - 1;
}

// Neighbors ride the same crest but wander independently across it.
// Apply the pointer to the resulting position so it follows the visible dots.
export function drift(points, home, seconds, unit, cursor) {
  const radius = Math.max(98, Math.min(165, 145*unit));
  const range = radius*radius;
  const a = Math.sin(seconds*.94), b = Math.cos(seconds*.94);
  const c = Math.sin(-seconds*.63), d = Math.cos(-seconds*.63);
  for (let i = 0, j = 0; i < points.length; i += stride, j += motionStride) {
    const s = home[j+3], t = home[j+4], p = home[j+5], r = home[j+6];
    const roam = home[j+2];
    const wanderX = roam * sway(home[j+7] + seconds*home[j+8]);
    const wanderY = .75 * roam * sway(home[j+9] + seconds*home[j+10]);
    let x = home[j] + .52*(t*b - s*a) + .75*(p*d + r*c) + wanderX;
    let y = home[j+1] + s*b + t*a + p*c - r*d + wanderY;
    const dx = x - cursor.x, dy = y - cursor.y;
    const q = 1 - (dx*dx + dy*dy) / range;
    if (q > 0 && cursor.force > 0) {
      const push = q*q*q * cursor.force;
      x += (dx - dy*.25) * push;
      y += (dy + dx*.25) * push;
    }
    points[i] = x;
    points[i+1] = y;
  }
}

function interactiveMotion(points, width, height, surface, signal) {
  const home = waveField(points,width,height);
  const unit = Math.max(.72,width/1440);
  const plane = surface.querySelector('.points') || surface;
  const cursor = {x:0, y:0, force:0};
  let x = 0, y = 0, moved = -Infinity;
  surface.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    const rect = plane.getBoundingClientRect();
    x = e.clientX - rect.left;
    y = e.clientY - rect.top;
    if (cursor.force < .01) Object.assign(cursor,{x,y});
    moved = performance.now();
  }, {passive:true,signal});
  const leave = () => { moved = -Infinity; };
  surface.addEventListener('pointerleave',leave,{signal});
  window.addEventListener('blur',leave,{signal});
  return (time,dt,now) => {
    const follow = 1 - Math.exp(-dt / .055);
    cursor.x += (x-cursor.x)*follow;
    cursor.y += (y-cursor.y)*follow;
    const target = now - moved < 130 ? .69 : 0;
    cursor.force += (target - cursor.force) * (1 - Math.exp(-dt / (target ? .085 : .26)));
    drift(points, home, time, unit, cursor);
    return true;
  };
}

// Stop scheduling frames when the surface leaves the viewport, the tab is
// hidden, a modal covers the art, or macOS Reduce Motion is enabled.
export function animateCloud(canvas, width, height, points, {surface, motion, ripple, batches} = {}) {
  const controller = new AbortController();
  const {signal} = controller;
  const scale = Math.min(2,devicePixelRatio,3200/width,2200/height);
  // One clock, cursor and wave field drive every layer, including blurred dots.
  const paints = (batches || [{layer:canvas,start:0,end:points.length,scale}])
    .map(({layer,start,end,scale}) => {
      layer.width = Math.round(width*scale);
      layer.height = Math.round(height*scale);
      const batch = points.subarray(start,end);
      let draw = pointPainter(layer);
      layer.addEventListener('webglcontextlost',e=>e.preventDefault(),{signal});
      layer.addEventListener('webglcontextrestored',()=>{
        draw = pointPainter(layer);
        draw(batch,scale);
      },{signal});
      return { paint:()=>draw(batch,scale), release:()=>draw.release?.() };
    });
  const paint = () => { for (const batch of paints) batch.paint(); };
  const advance = motion || interactiveMotion(points, width, height, surface, signal);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let visible = false, raf = 0, last, elapsed = 0, fast = false;
  const frame = now => {
    raf = requestAnimationFrame(frame);
    const delta = last == null ? 16 : now - last;
    if (last != null && delta < (fast ? 15 : 32)) return;
    last = now;
    const dt = Math.min(.06,delta/1000);
    elapsed += dt;
    fast = advance(elapsed,dt,now);
    ripple?.(elapsed);
    paint();
  };
  const sync = () => {
    const canPlay = visible && !document.hidden && !reduce.matches &&
      !canvas.closest('[hidden], [inert]') && !document.querySelector('dialog[open]');
    if (canPlay && !raf) {
      last = undefined;
      raf = requestAnimationFrame(frame);
    } else if (!canPlay && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
  const observer = new IntersectionObserver(([entry]) => {visible = entry.isIntersecting; sync();});
  observer.observe(canvas);
  const changes = new MutationObserver(sync);
  for (const node of document.querySelectorAll('dialog, #welcome, main')) {
    changes.observe(node,{attributes:true, attributeFilter:['open','hidden','inert']});
  }
  document.addEventListener('visibilitychange',sync,{signal});
  reduce.addEventListener('change',sync,{signal});
  if (motion || !reduce.matches) advance(0,0,performance.now());
  paint();
  return () => {
    controller.abort();
    observer.disconnect();
    changes.disconnect();
    cancelAnimationFrame(raf);
    ripple?.release();
    for (const batch of paints) batch.release();
  };
}

// Move the painting on a coarse mesh. The same clock drives the particle
// crests, while the focus of the composition travels almost as one piece.
function paintingSurface(gl, painting, {x0,y0,width,height}, w, h) {
  const program = linkProgram(gl, `
    attribute vec2 p;
    uniform vec4 crop;
    uniform float seconds;
    varying highp vec2 uv;
    varying mediump float light;
    void main() {
      gl_Position = vec4(p * vec2(2.,-2.) + vec2(-1.,1.), 0., 1.);
      float roll = 10.5*p.x + 3.5*p.y + .6*sin(6.*p.y-2.*p.x) + .94*seconds;
      float ripple = 17.*p.x - 6.*p.y - .63*seconds;
      float focus = length((p - vec2(.72,.43)) * vec2(1.45,1.));
      float gain = .16 + .84*smoothstep(.10,.32,focus);
      vec2 shift = gain * vec2(.0038*cos(roll) + .0018*sin(ripple),
                                .010*sin(roll) + .004*cos(ripple))
                 + vec2(.0016*sin(.64*seconds),.0028*sin(.83*seconds));
      vec2 base = crop.xy + p*crop.zw;
      vec2 edge = smoothstep(vec2(0.),vec2(.065), min(base,1.-base));
      uv = base - shift*crop.zw*edge;
      light = 1. + .014*gain*cos(roll);
    }`, `
    precision mediump float;
    varying highp vec2 uv;
    varying mediump float light;
    uniform sampler2D art;
    void main() {
      if (min(uv.x,uv.y)<0. || max(uv.x,uv.y)>1.) discard;
      gl_FragColor = vec4(texture2D(art,uv).rgb * light,1.);
    }`);
  const grid = [];
  // Duplicate the end vertices to join adjacent strips without a seam.
  const rows = 36, cols = 60;
  for (let row=0; row<rows; row++) {
    const top = row/rows, bottom = (row+1)/rows;
    if (row) grid.push(0,top);
    for (let col=0; col<=cols; col++) grid.push(col/cols,top,col/cols,bottom);
    if (row+1<rows) grid.push(1,bottom);
  }
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(grid),gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program,'p');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position,2,gl.FLOAT,false,0,0);
  gl.uniform4f(gl.getUniformLocation(program,'crop'),-x0/width,-y0/height,w/width,h/height);
  const clock = gl.getUniformLocation(program,'seconds');
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  const release = () => {
    gl.deleteTexture(texture);
    gl.deleteBuffer(buffer);
    gl.useProgram(null);
    gl.deleteProgram(program);
  };
  try {
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,painting);
    if (gl.getError() !== gl.NO_ERROR) throw new Error('Painting texture unavailable');
  } catch (error) {
    release();
    throw error;
  }
  gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight);
  return {
    draw(seconds) {
      gl.uniform1f(clock,seconds);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,grid.length/2);
    },
    release
  };
}

export function paintingMotion(canvas, painting, box, w, h, scale) {
  const portrait = canvas.parentElement;
  canvas.width = Math.round(w*scale);
  canvas.height = Math.round(h*scale);
  const gl = canvas.getContext('webgl',{antialias:false,depth:false,powerPreference:'low-power'});
  let surface;
  function prepare() {
    if (!gl || gl.isContextLost()) { surface = null; return; }
    try {
      surface = paintingSurface(gl,painting,box,w,h);
      portrait.style.removeProperty('transform');
    } catch {
      // Retain the CSS painting if the GPU cannot use this texture.
      surface = null;
    }
  }
  function lost(event) {
    event.preventDefault();
    surface = null;
    canvas.hidden = true;
  }
  canvas.addEventListener('webglcontextlost',lost);
  canvas.addEventListener('webglcontextrestored',prepare);
  const draw = seconds => {
    if (surface === undefined) prepare();
    if (surface) {
      surface.draw(seconds);
      if (canvas.hidden) canvas.hidden = false;
    } else {
      const x = .36*Math.sin(.63*seconds), y = .68*Math.sin(.94*seconds);
      portrait.style.transform = `translate(${x}%,${y}%) scale(1.018)`;
    }
  };
  draw.release = () => {
    canvas.removeEventListener('webglcontextlost',lost);
    canvas.removeEventListener('webglcontextrestored',prepare);
    canvas.hidden = true;
    portrait.style.removeProperty('transform');
    surface?.release();
  };
  return draw;
}
