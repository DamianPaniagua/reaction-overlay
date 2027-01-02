// One piece on the screen, the reactor or the chat, drawn by the graphics card.
import { live, video, pace, encode } from './live.js';

const VERTEX = `#version 300 es
in vec2 p; out vec2 q; void main(){ q=vec2(p.x*.5+.5,.5-p.y*.5); gl_Position=vec4(p,0.,1.);}`;
const FRAGMENT = `#version 300 es
precision highp float; in vec2 q; out vec4 o;
uniform sampler2D img,mask; uniform vec4 crop; uniform vec2 px; uniform int mode; uniform float op,back,rad;
vec3 at(vec2 u){ return texture(img, crop.xy+clamp(u,0.,1.)*crop.zw).rgb; }
float ink(vec2 u){ vec3 c=at(u); return smoothstep(.20,.42,max(c.r,max(c.g,c.b))); }
float box(){ vec2 d=abs(q-.5)*px-(px*.5-rad); return clamp(.5-(length(max(d,0.))-rad),0.,1.); }
void main(){
  vec3 c=at(q);
  if(mode==1){            // person cut out, soft at the sides so an edge never looks sliced
    float a=smoothstep(.22,.92,texture(mask,q).r);
    a*=smoothstep(0.,.02,q.x)*smoothstep(0.,.02,1.-q.x)*smoothstep(0.,.015,q.y)*smoothstep(0.,.07,1.-q.y);
    o=vec4(c*a,a);
  } else if(mode==2){     // chat: keep the writing, drop the dark panel, add a small shadow
    float k=ink(q), s=0.;
    for(int i=0;i<8;i++){ float t=float(i)*.7854; s=max(s,ink(q+vec2(cos(t),sin(t))*1.6/px)); }
    float a=max(max(k,s*.62),back)*box();
    o=vec4(c*k*box(),a);
  } else { float a=box(); o=vec4(c*a,a); }
  o*=op;
}`;

export const PLAIN = 0;
export const PERSON = 1;
export const CHAT = 2;
const MASK = 384; // the cutout is this many pixels wide and high
const UNIFORMS = ['img', 'mask', 'crop', 'px', 'mode', 'op', 'back', 'rad'];

export class Panel {
  constructor(id, redraw) {
    this.id = id;
    this.el = document.querySelector('#' + id);
    this.canvas = this.el.querySelector('canvas');
    this.shared = 0;
    this.gl = this.canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.prepare();
    // A graphics driver that restarts throws everything away. Set it up again and carry on.
    this.canvas.addEventListener('webglcontextlost', e => e.preventDefault());
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.prepare();
      redraw();
    });
  }

  prepare() {
    const g = this.gl;
    const program = g.createProgram();
    for (const [type, source] of [
      [g.VERTEX_SHADER, VERTEX],
      [g.FRAGMENT_SHADER, FRAGMENT],
    ]) {
      const shader = g.createShader(type);
      g.shaderSource(shader, source);
      g.compileShader(shader);
      g.attachShader(program, shader);
    }
    g.linkProgram(program);
    if (!g.getProgramParameter(program, g.LINK_STATUS) && !g.isContextLost())
      throw new Error('drawing could not start: ' + g.getProgramInfoLog(program));
    g.useProgram(program);

    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
    g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW);
    const corner = g.getAttribLocation(program, 'p');
    g.enableVertexAttribArray(corner);
    g.vertexAttribPointer(corner, 2, g.FLOAT, false, 0, 0);

    for (const unit of [0, 1]) {
      g.activeTexture(g.TEXTURE0 + unit);
      g.bindTexture(g.TEXTURE_2D, g.createTexture());
      for (const filter of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER])
        g.texParameteri(g.TEXTURE_2D, filter, g.LINEAR);
      for (const wrap of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T])
        g.texParameteri(g.TEXTURE_2D, wrap, g.CLAMP_TO_EDGE);
    }
    this.at = Object.fromEntries(UNIFORMS.map(n => [n, g.getUniformLocation(program, n)]));
    g.uniform1i(this.at.img, 0);
    g.uniform1i(this.at.mask, 1);
    g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
  }

  // The height this piece has at a width, both as parts of the screen.
  tall(width) {
    const crop = live.state.cfg.crop[this.id];
    const shape = (crop.h * (video.videoHeight || 1080)) / (crop.w * (video.videoWidth || 1920));
    return (width * innerWidth * shape) / innerHeight;
  }

  layout() {
    const place = live.state.cfg.place[this.id];
    const look = live.state.cfg.look[this.id];
    const width = place.w * innerWidth;
    const height = this.tall(place.w) * innerHeight;
    Object.assign(this.el.style, {
      left: place.x * innerWidth + 'px',
      top: place.y * innerHeight + 'px',
      width: width + 'px',
      height: height + 'px',
      display: look.on && live.stream && live.state.parts[this.id] ? 'block' : 'none',
    });
    this.el.classList.toggle('flip', Boolean(look.flip));
    this.el.querySelector('.fr').classList.toggle('in', place.y * innerHeight < 34);
    const [w, h] = [width, height].map(n => Math.max(2, Math.round(n * devicePixelRatio)));
    if (this.canvas.width !== w || this.canvas.height !== h)
      Object.assign(this.canvas, { width: w, height: h });
  }

  draw(picture, mode, mask, crop = live.state.cfg.crop[this.id]) {
    const g = this.gl;
    const { width, height } = this.canvas;
    const { opacity, backdrop } = live.state.cfg.look[this.id];
    g.viewport(0, 0, width, height);
    g.activeTexture(g.TEXTURE0);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, picture);
    if (mask) {
      g.activeTexture(g.TEXTURE1);
      g.texImage2D(g.TEXTURE_2D, 0, g.R8, MASK, MASK, 0, g.RED, g.UNSIGNED_BYTE, mask);
    }
    g.uniform4f(this.at.crop, crop.x, crop.y, crop.w, crop.h);
    g.uniform2f(this.at.px, width, height);
    g.uniform1i(this.at.mode, mode);
    g.uniform1f(this.at.op, opacity);
    g.uniform1f(this.at.back, backdrop || 0);
    g.uniform1f(this.at.rad, 10 * devicePixelRatio);
    g.clearColor(0, 0, 0, 0);
    g.clear(g.COLOR_BUFFER_BIT);
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
    this.share();
  }

  // A small copy for "My screen" in the app window.
  async share() {
    const now = performance.now();
    if (live.view === 'cut' || !live.preview || now - this.shared < pace(160)) return;
    this.shared = now;
    const width = Math.min(420, this.canvas.width);
    const height = Math.max(1, Math.round((width * this.canvas.height) / this.canvas.width));
    const small = await createImageBitmap(this.canvas, {
      resizeWidth: width,
      resizeHeight: height,
      resizeQuality: 'medium',
    });
    const copy = new OffscreenCanvas(width, height);
    copy.getContext('2d').drawImage(small, 0, 0);
    small.close();
    ro.call('piece', { id: this.id, buf: await encode(copy, 'image/webp', 0.85) });
  }
}
