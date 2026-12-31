const { Plugin, PluginSettingTab, Setting, Notice } = require('obsidian');
// Only attach the desktop effects to Stillglass.
const supportedThemes = new Set(['Stillglass']);
function context(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false });
  if (!gl) throw Error('WebGL 2 unavailable');
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  return gl;
}
function texture(gl, empty = false) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  if (empty)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  return tex;
}
const vertex = `#version 300 es
uniform vec2 size;
uniform vec4 box;
layout(location=0) in vec2 uv;
out vec2 pos;
void main(){
  // Rasterize beyond the silhouette so both halves of the AA ramp survive.
  pos=box.xy-2.+(box.zw+4.)*uv;
  gl_Position=vec4((2.*pos/size-1.)*vec2(1,-1),0,1);
}`;
const fragment = `#version 300 es
precision highp float;
in vec2 pos;
out vec4 color;
uniform vec2 size,mouse,glide;
uniform vec4 box;
uniform float radius,depth,prism;
uniform int kind;
uniform sampler2D labels;
uniform vec4 strip;
vec3 lettering(vec2 at){
  vec2 uv=(at-strip.xy)/strip.zw;
  vec3 sampleRGB=texture(labels,uv).rgb;
  if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return vec3(0.);
  return vec3(max(sampleRGB.r,max(sampleRGB.g,sampleRGB.b)));
}
float glow(float d){return exp(-d*d);}
void main(){

  vec2 halfSize=box.zw*.5,local=pos-box.xy-halfSize;
  float r=min(radius,min(halfSize.x,halfSize.y));
  vec2 q=abs(local)-halfSize+r;
  // Match CSS superellipse(1.25) on panels. Capsules keep circular ends.
  vec2 outward=max(q,0.);
  float arc=length(outward);
  if(kind==5 && r<min(halfSize.x,halfSize.y) && min(outward.x,outward.y)>0.){
    vec2 powers=pow(outward,vec2(2.3784));
    arc=pow(powers.x+powers.y,1./2.3784);
    outward=pow(outward,vec2(1.3784));
  }
  float dist=r-arc-min(max(q.x,q.y),0.);
  float aa=max(.001,fwidth(dist));
  float coverage=clamp(.5+dist/aa,0.,1.);
  if(coverage<=0. || (kind==5 && dist>8.)) discard;
  if(max(q.x,q.y)<=0.) outward=q.x>q.y?vec2(1.,0.):vec2(0.,1.);
  vec2 dir=normalize(outward)*mix(vec2(-1.),vec2(1.),step(vec2(0.),local));
  // Rounded lip, with a steep outer face and a shallow, clear centre.
  float width=min(10.,r*.65);
  float t=clamp(dist/width,0.,1.);
  float bevel=(1.-t)*(1.-t);
  vec2 delta=mouse-pos;
  float nearby=glow(length(delta)/148.);
  vec2 axis=local/halfSize;
  // Smooth's opposing lights share one bevel across panels and moving lenses.
  bool frame=kind==5;
  // Smooth 0.7.1, compose/glass.rs: dark rim above a 4% bevel.
  float speed=min(1.,length(glide));
  vec2 key=normalize(vec2(.72,.694)-.32*glide-.003*nearby*delta);
  float light=pow(abs(dot(dir,key)),5.);
  float height=clamp(dot(axis*.5+.5,vec2(.18,1.))/1.0324,0.,1.);
  float rim=height<.18 ? mix(.192,.124,height/.18)
           :height<.48 ? mix(.124,.028,(height-.18)/.30)
           :height<.72 ? mix(.028,.052,(height-.48)/.24)
           :mix(.052,.172,(height-.72)/.28);
  float glint=(.18+.65*light)*glow((dist-.85)/.88);
  float caustic=(.04+.20*light)*glow((dist-3.-1.4*light)/1.8);
  float shade=(.14-.10*light)*glow((dist-2.4)/1.4);
  float hue=(dir.x-dir.y)*.20;
  float stroke=coverage-clamp(.5+(dist-1.)/aa,0.,1.);
  float edge=rim*stroke/max(.0001,coverage);
  float gain=(kind==2 ? .14+.16*speed : .04)*(1.-edge);
  vec3 c=vec3(edge)+gain*(vec3(glint)+caustic*vec3(.80-hue,.81,.80+hue));
  float alpha=edge+gain*(glint+caustic+shade);
  if(frame){
    color=vec4(c/max(alpha,.00001),alpha*coverage*(.52+.42*nearby));
    return;
  }
  float strength=prism*clamp(depth/32.,0.,1.);
  vec3 N=normalize(vec3(dir*bevel*4.2+axis*.035-delta*.0015*nearby,1.));
  vec3 ray=refract(vec3(0,0,-1),N,1./1.50);

  // Velocity drives dispersion only on the current moving lens.
  float motion=speed*smoothstep(0.,14.,depth);
  float lip=1.-smoothstep(0.,5.5+4.*motion,dist);
  vec2 shift=depth*ray.xy/(-ray.z)*1.12;
  vec3 split=vec3(0.);
  if(motion>0. && lip>0.){
    float arc=1.-smoothstep(0.,9.5,dist);
    vec2 bend=shift+motion*arc*(shift*.28-glide*4.5);
    vec2 dispersion=strength*motion*arc*(shift*.16-glide*2.);
    split=vec3(lettering(pos+bend-dispersion).r,lettering(pos+bend).g,lettering(pos+bend+dispersion).b);
    // Darken the lip over bright glyphs so the moving highlight stays distinct.
    float shadow=lettering(pos+dir*1.5).r*motion*lip*.16;
    alpha+=(1.-alpha)*shadow;
    split*=motion;
  }
  // Keep chromatic separation confined to refracted lettering.
  float y=clamp(.5+.5*axis.y,0.,1.);
  float wash=y<.23 ? mix(.035,.0077,y/.23)
            :y<.62 ? mix(.0077,0.,(y-.23)/.39)
            :.0189*max(0.,(y-.92)/.08);
  float reflection=.035*nearby*bevel;
  wash+=.135+.052*speed+.045*light*bevel;
  vec3 fill=vec3(wash+reflection)+split*lip*.18;
  c+=(1.-alpha)*fill;
  float opacity=alpha+(1.-alpha)*max(fill.r,max(fill.g,fill.b));
  vec3 tint=c/max(.001,opacity);
  color=vec4(tint,opacity*coverage);
}`;

function build(gl) {
  const program = gl.createProgram();
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program, s);
    gl.deleteShader(s);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(0);
  return Object.fromEntries(
    'size mouse box radius depth kind strip prism glide'
      .split(' ')
      .map((k) => [k, gl.getUniformLocation(program, k)]),
  );
}

function paintIcon(ctx, node, rect, x, y) {
  const v = node.viewBox.baseVal;
  ctx.translate(x, y);
  ctx.scale(rect.width / (v.width || 24), rect.height / (v.height || 24));
  ctx.translate(-v.x, -v.y);
  ctx.lineWidth = 2;
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const shape of node.querySelectorAll('path,circle,rect,line')) {
    const a = (k) => Number(shape.getAttribute(k)) || 0;
    const path = new Path2D(shape.getAttribute('d') || '');
    if (shape.localName === 'circle')
      path.arc(a('cx'), a('cy'), Math.max(0, a('r')), 0, Math.PI * 2);
    if (shape.localName === 'rect') path.rect(a('x'), a('y'), a('width'), a('height'));
    if (shape.localName === 'line') {
      path.moveTo(a('x1'), a('y1'));
      path.lineTo(a('x2'), a('y2'));
    }
    ctx.stroke(path);
  }
}

// Closed-form damped spring, in CSS pixels and milliseconds. Sampling the
// original trajectory keeps the result independent of the display refresh rate.
function spring(offset, velocity, omega, ms) {
  const decay = .76 * omega;
  const frequency = Math.sqrt(omega * omega - decay * decay);
  const a = Math.exp(-decay * ms);
  const c = Math.cos(frequency * ms), s = Math.sin(frequency * ms) / frequency;
  return [
    a * (offset * c + (velocity + decay * offset) * s),
    a * (velocity * c - (decay * velocity + omega * omega * offset) * s),
  ];
}

function springTab(f, dest, ms) {
  const [x, y, w, h] = dest;
  const travel = x - f.from[0];
  const edges = [-1, 1].map((side, i) => {
    const offset = -travel + side * (f.from[2] - w) / 2;
    const omega = side * travel > 0 ? .034 : .022;
    return spring(offset, f.initial[i], omega, ms);
  });
  const [[left, vl], [right, vr]] = edges;
  const natural = w + (f.baseWidth - w) * (1 + .03 * ms) * Math.exp(-.03 * ms);
  const limit = Math.min(.38 * natural, 2 * h);
  const width = Math.max(.90 * natural, Math.min(natural + limit, w + right - left));
  const height = h * (1 - .38 * (width / natural - 1));
  f.at = [x + (left + right) / 2, y, width, height, height / 2];
  f.natural = natural;
  f.edges = [vl, vr];
  f.speed = [(vl + vr) / 2, 0];
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
function middleLabel(name, width, measure) {
  if (measure(name) <= width) return '';
  const parts = Array.from(graphemes.segment(name), part => part.segment);
  let lo = 2, hi = parts.length - 1, best = '';
  while (lo <= hi) {
    const count = (lo + hi) >> 1;
    const tail = Math.max(1, Math.round(count * .4));
    const candidate = parts.slice(0, count - tail).join('').trimEnd() +
      '…' + parts.slice(-tail).join('').trimStart();
    if (measure(candidate) <= width) {
      best = candidate;
      lo = count + 1;
    } else hi = count - 1;
  }
  // Prefer complete words when doing so costs little usable space.
  const words = name.split(/\s+/);
  if (words.length >= 3 && best) {
    const suffix = '…' + words.at(-1);
    let prefix = words[0];
    for (const word of words.slice(1, -2)) {
      if (measure(prefix + ' ' + word + suffix) > width) break;
      prefix += ' ' + word;
    }
    const whole = prefix.replace(/\s+[-–—]$/, '') + suffix;
    const size = measure(whole);
    if (size <= width && size >= width * .8) return whole;
  }
  return best;
}

// Obsidian recycles tree rows. Keep its original text for search, rename and accessibility.
function watchExplorer(tree) {
  const ctx = tree.ownerDocument.createElement('canvas').getContext('2d');
  let frame = 0;
  const refresh = () => {
    frame = 0;
    const changes = [];
    for (const label of tree.querySelectorAll('.nav-file-title-content, .nav-folder-title-content')) {
      let short = '';
      if (label.clientWidth && label.scrollWidth > label.clientWidth &&
          !label.isContentEditable && !label.childElementCount) {
        const style = getComputedStyle(label);
        ctx.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
        ctx.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
        short = middleLabel(label.textContent, label.clientWidth - 1, text => ctx.measureText(text).width);
      }
      if ((label.dataset.ltShort || '') !== short) changes.push([label, short]);
    }
    for (const [label, short] of changes) {
      if (short) label.dataset.ltShort = short;
      else delete label.dataset.ltShort;
    }
  };
  const schedule = () => { frame ||= requestAnimationFrame(refresh); };
  const resize = new ResizeObserver(schedule);
  resize.observe(tree);
  const mutations = new MutationObserver(schedule);
  mutations.observe(tree, { subtree: true, childList: true, characterData: true,
    attributes: true, attributeFilter: ['class', 'contenteditable'] });
  schedule();
  return () => {
    resize.disconnect();
    mutations.disconnect();
    cancelAnimationFrame(frame);
    for (const label of tree.querySelectorAll('[data-lt-short]')) delete label.dataset.ltShort;
  };
}

const targets = [
  '.mod-root .workspace-tabs:not(.mod-stacked) .workspace-tab-header.is-active .workspace-tab-header-inner',
  '.workspace > .mod-sidedock:not(.is-sidedock-collapsed)',
].join(',');

// Mark only the visible task fields. Never rewrite a note or replace the caret target.
function taskFields(view, Decoration) {
  const ranges = [];
  let previous = -1;
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to;) {
      const line = view.state.doc.lineAt(pos);
      pos = line.to + 1;
      if (line.from === previous) continue;
      previous = line.from;
      if (!/^\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+\[.\]\s/u.test(line.text)) continue;
      for (const m of line.text.matchAll(/(?:📅|➕|✅|❌|🛫|⏳)️?\s*\d{4}-\d\d-\d\d|[🔺⏫🔼🔽⏬]️?/gu)) {
        const start = line.from + m.index;
        ranges.push(Decoration.mark({class: 'lt-task-field', attributes: {'data-lt-symbol': Array.from(m[0])[0]}}).range(start, start + m[0].length));
      }
    }
  }
  return Decoration.set(ranges);
}

function installEditor(plugin) {
  const { Decoration, ViewPlugin } = require('@codemirror/view');
  plugin.registerEditorExtension(ViewPlugin.fromClass(class {
    constructor(view) {
      this.view = view;
      this.decorations = taskFields(view, Decoration);
      this.selection();
    }
    selection() {
      this.view.dom.classList.toggle('lt-selection', this.view.state.selection.ranges.some(r => !r.empty));
    }
    update(u) {
      if (u.docChanged || u.viewportChanged) this.decorations = taskFields(u.view, Decoration);
      if (u.selectionSet || u.docChanged) this.selection();
    }
    destroy() { this.view.dom.classList.remove('lt-selection'); }
  }, { decorations: v => v.decorations }));
}

function installWorkspace(plugin) {
  const { Menu, setIcon } = require('obsidian');
  const body = document.body;
  let timer;
  function reset() {
    clearTimeout(timer);
    body.classList.remove('lt-writing');
  }
  plugin.registerDomEvent(document, 'beforeinput', e => {
    if (!plugin.options.concentration || !body.querySelector('.workspace.lt-optics') ||
        !e.target.closest('.mod-root .cm-content') || !/^(insert|delete)/.test(e.inputType)) return;
    clearTimeout(timer);
    body.classList.add('lt-writing');
    timer = setTimeout(reset, 2800);
  }, true);
  plugin.registerDomEvent(document, 'pointermove', e => {
    if (body.classList.contains('lt-writing') && !e.target.closest('.mod-root .view-content .cm-scroller')) reset();
  });
  for (const type of ['pointerdown', 'focusout']) plugin.registerDomEvent(document, type, reset, true);
  plugin.registerDomEvent(document, 'keydown', e => {
    if (e.key === 'Escape') {
      reset();
      body.querySelectorAll('.lt-more[aria-expanded="true"]').forEach(b => b.setAttribute('aria-expanded', 'false'));
    }
  });
  plugin.register(reset);
  const ru = document.documentElement.lang.startsWith('ru');
  function more(parent, label) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'clickable-icon lt-more';
    button.setAttribute('aria-label', label);
    setIcon(button, 'ellipsis');
    button.addEventListener('mousedown', e => e.preventDefault());
    parent.append(button);
    return button;
  }
  const measure = document.createElement('canvas').getContext('2d');
  plugin.sizeTabs = () => {
    if (!measure || !plugin.root) return;
    for (const title of plugin.root.querySelectorAll('.mod-root .workspace-tabs:not(.mod-stacked) .workspace-tab-header-inner-title')) {
      const tab = title.closest('.workspace-tab-header');
      if (!tab) continue;
      const style = getComputedStyle(title);
      measure.font = '600 ' + style.fontSize + ' ' + style.fontFamily;
      const width = Math.ceil(measure.measureText(title.textContent).width) + 60;
      tab.style.setProperty('--lt-tab-fit', Math.min(260, Math.max(108, width)) + 'px');
    }
  };
  function refresh() {
    const root = plugin.root;
    if (!root?.classList.contains('lt-optics')) return;
    plugin.sizeTabs();
    for (const bar of root.querySelectorAll('.mod-root .editingToolbarModalBar.top')) {
      if (bar.querySelector('.lt-more') || bar.children.length < 10) continue;
      const button = more(bar, ru ? 'Все инструменты форматирования' : 'All formatting tools');
      button.setAttribute('aria-expanded', 'false');
      button.onclick = () => button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') !== 'true'));
    }
    const rail = root.querySelector('.workspace-ribbon .side-dock-actions');
    if (!rail || rail.querySelector('.lt-more')) return;
    const button = more(rail, ru ? 'Другие команды' : 'More commands');
    button.setAttribute('aria-haspopup', 'menu');
    button.onclick = () => {
      const menu = new Menu();
      for (const item of rail.querySelectorAll(':scope > .side-dock-ribbon-action')) {
        if (item.offsetHeight || item.style.display === 'none' || item.classList.contains('sls-hidden') || !item.ariaLabel) continue;
        menu.addItem(entry => entry.setTitle(item.ariaLabel).onClick(() => item.click()));
      }
      const r = button.getBoundingClientRect();
      menu.showAtPosition({x:r.right + 6, y:r.top});
    };
  }
  const observer = new MutationObserver(records => {
    if (records.some(r => r.target.matches?.('.editingToolbarModalBar, .side-dock-actions') ||
      [...r.addedNodes].some(n => n.matches?.('.editingToolbarModalBar, .side-dock-actions')))) refresh();
  });
  plugin.app.workspace.onLayoutReady(() => {
    observer.observe(body, {childList:true, subtree:true});
    refresh();
  });
  plugin.refreshActions = refresh;
  plugin.register(() => observer.disconnect());
}

module.exports = class Glass extends Plugin {
  async onload() {
    this.options = {
      blurStrength: 100,
      blur: false,
      transparency: 0,
      prism: 82,
      depth: 36,
      follow: true,
      rgb: false,
      rgbSpeed: 6,
      rgbBrightness: 75,
      rgbWidth: 1,
      enabled: true,
      concentration: true,
      ...(await this.loadData()),
    };
    installEditor(this);
    installWorkspace(this);
    this.addSettingTab(new GlassSettings(this.app, this));
    this.addCommand({
      id: 'toggle',
      name: 'Toggle glass',
      callback: () => this.change('enabled', !this.options.enabled),
    });
    this.motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reduce = window.matchMedia('(prefers-reduced-transparency: reduce), (forced-colors: active), (prefers-contrast: more)');
    this.pointer = [-1000, -1000];
    this.explorers = new Map();
    this.register(() => {
      for (const dispose of this.explorers.values()) dispose();
      this.explorers.clear();
    });
    this.rgbWindows = new Set([document]);
    this.register(() => {
      for (const doc of this.rgbWindows) this.applyRgb(doc, false);
      this.rgbWindows.clear();
    });
    this.registerEvent(this.app.workspace.on('window-close', (_, win) => {
      this.rgbWindows.delete(win.document);
    }));
    this.registerEvent(
      this.app.workspace.on('window-open', (_, win) => {
        if (win?.document?.body) {
          this.rgbWindows.add(win.document);
          this.applyRgb(win.document);
        }
      }),
    );
    this.registerDomEvent(this.reduce, 'change', () => this.sync());
    this.registerDomEvent(this.motion, 'change', () => {
      this.clearLight();
      this.queue();
    });
    this.registerDomEvent(
      document,
      'scroll',
      (e) => {
        if (e.target?.closest?.('.workspace-tab-header-container-inner')) this.queue();
      },
      true,
    );
    this.registerDomEvent(window, 'resize', () => this.queue());
    this.registerDomEvent(window, 'blur', () => this.move(-1000, -1000));
    this.registerDomEvent(document, 'pointermove', (e) => this.move(e.clientX, e.clientY, e.target));
    this.registerDomEvent(document, 'pointerout', (e) => {
      if (!e.relatedTarget) this.move(-1000, -1000);
    });
    for (const ev of ['css-change', 'layout-change', 'active-leaf-change'])
      this.registerEvent(this.app.workspace.on(ev, () => this.sync()));
    this.register(() => this.stop());
    this.app.workspace.onLayoutReady(() => this.sync());
  }
  // Use the installed Editing Toolbar in place. Its own commands, dropdowns
  // and key bindings stay intact, and each pane has independent visibility.
  syncFormatting() {
    this.refreshActions();
    if (!this.root) return;
    for (const leaf of this.root.querySelectorAll('.mod-root .workspace-leaf-content[data-type="markdown"]')) {
      const actions = leaf.querySelector(':scope > .view-header .view-actions');
      if (!actions || actions.querySelector('.lt-format-toggle')) continue;
      const button = actions.ownerDocument.createElement('button');
      button.type = 'button';
      button.className = 'clickable-icon view-action lt-format-toggle';
      button.textContent = 'Aa';
      const update = (open) => {
        const ru = button.ownerDocument.documentElement.lang.startsWith('ru');
        const label = ru ? (open ? 'Скрыть панель форматирования' : 'Показать панель форматирования')
          : (open ? 'Hide formatting toolbar' : 'Show formatting toolbar');
        button.setAttribute('aria-label', label);
        button.setAttribute('aria-expanded', String(open));
      };
      update(true);
      button.addEventListener('click', () => {
        update(button.getAttribute('aria-expanded') !== 'true');
        this.queue();
      });
      actions.prepend(button);
    }
  }
  applyRgb(doc, enabled = this.options.rgb && supportedThemes.has(this.app.customCss.theme)) {
    const body = doc.body;
    if (!body) return;
    body.classList.toggle('lt-glass-rgb', enabled);
    for (const key of ['Speed', 'Brightness', 'Width']) {
      const property = '--lt-glass-rgb-' + key.toLowerCase();
      if (enabled) body.style.setProperty(property, this.options['rgb' + key]);
      else body.style.removeProperty(property);
    }
  }
  change(k, v) {
    this.options[k] = v;
    if (k.startsWith('rgb')) {
      for (const doc of this.rgbWindows) this.applyRgb(doc);
    } else this.sync();
    return this.saveData(this.options);
  }
  clearLight() {
    this.lit?.style.removeProperty('--lt-light-x');
    this.lit = null;
  }
  move(x, y, target) {
    if (!this.canvas || !this.options.follow || this.motion.matches) return;
    const surface = target?.closest?.('.menu,.prompt,.suggestion-container,.popover.hover-popover,#editingToolbarModalBar.top,#editingToolbarPopoverBar');
    if (surface !== this.lit) this.clearLight();
    if (surface) {
      this.lit = surface;
      const rect = surface.getBoundingClientRect();
      const position = (x - rect.left) / Math.max(1, rect.width);
      surface.style.setProperty('--lt-light-x', Math.round(12 + 76 * position) + '%');
    }
    const near = ([a, b]) =>
      this.rects?.some(
        (r) => a > r.left - 80 && a < r.right + 80 && b > r.top - 80 && b < r.bottom + 80,
      );
    const prev = this.pointer;
    this.pointer = [x, y];
    if (near(prev) || near(this.pointer)) this.queue();
  }
  windowOpacity(restore = false) {
    const percent = Math.max(0, Math.min(25, Number(this.options.transparency) || 0));
    const active = !restore && percent > 0 && supportedThemes.has(this.app.customCss.theme);
    if (!active && !this.opacityWindow) return;
    const body = document.body;
    try {
      if (!this.opacityWindow) {
        const win = window.electron?.remote?.getCurrentWindow();
        if (!win?.setOpacity) return;
        this.baseOpacity = win.getOpacity();
        this.baseBackground = win.getBackgroundColor();
        this.opacityWindow = win;
      }
      const win = this.opacityWindow;
      if (win.isDestroyed()) return;
      const mix = Math.min(100, Math.max(0, Number(this.options.blurStrength) || 0)) / 100;
      const blurred =
        active &&
        this.options.blur &&
        mix > 0 &&
        body.classList.contains('mod-windows') &&
        !!win.setBackgroundMaterial;
      if (blurred) {
        if (!this.acrylic) {
          win.setOpacity(1);
          this.appliedOpacity = 1;
          this.acrylic = true;
          win.setBackgroundMaterial('acrylic');
          win.setBackgroundColor('#00000000');
        }
        // Mix direct transmission with the fixed Windows Acrylic backdrop.
        // Keep the combined background share at the chosen transparency.
        const transmission = percent / 100;
        const opacity = 1 - transmission * (1 - mix);
        if (this.appliedOpacity !== opacity) win.setOpacity(opacity);
        this.appliedOpacity = opacity;
        body.style.setProperty('--lt-backdrop-alpha', String((1 - transmission) / opacity));
        body.classList.add('lt-acrylic');
      } else {
        if (this.acrylic) {
          body.classList.remove('lt-acrylic');
          body.style.removeProperty('--lt-backdrop-alpha');
          win.setBackgroundMaterial('auto');
          win.setBackgroundColor(this.baseBackground);
          this.acrylic = false;
        }
        const next = active ? 1 - percent / 100 : this.baseOpacity;
        if (next !== this.appliedOpacity) win.setOpacity(next);
        this.appliedOpacity = next;
      }
      if (!active) {
        this.opacityWindow = null;
        this.appliedOpacity = null;
      }
    } catch (error) {
      console.warn('Stillglass: window backdrop', error);
      if (this.acrylic && active && this.options.blur) {
        this.options.blur = false;
        this.windowOpacity();
      }
    }
  }
  sync() {
    for (const doc of this.rgbWindows) this.applyRgb(doc);
    const root = document.querySelector('.workspace');
    const active = root && this.options.enabled && supportedThemes.has(this.app.customCss.theme) &&
      !document.body.classList.contains('is-mobile');
    const trees = new Set(active ? root.querySelectorAll('.nav-files-container') : []);
    for (const [tree, dispose] of this.explorers) {
      if (!trees.has(tree)) {
        dispose();
        this.explorers.delete(tree);
      }
    }
    for (const tree of trees)
      if (!this.explorers.has(tree)) this.explorers.set(tree, watchExplorer(tree));
    if (!active || this.reduce.matches) return this.stop();
    if (!this.options.follow) this.clearLight();
    if (this.canvas && this.root === root) {
      // A workspace refresh can detach the overlay without replacing the root.
      if (this.gl.isContextLost()) return;
      if (this.canvas.parentNode !== root) root.append(this.canvas);
      root.classList.add('lt-optics');
      this.windowOpacity();
      this.syncFormatting();
      return this.queue();
    }
    this.stop();
    this.root = root;
    const canvas = (this.canvas = document.createElement('canvas'));
    canvas.className = 'lt-scene';
    canvas.setAttribute('aria-hidden', 'true');
    try {
      const gl = (this.gl = context(canvas));

      this.u = build(gl);
      this.tracks = new WeakMap();

      this.tabObserver = new MutationObserver(() => { this.sizeTabs(); this.queue(); });
      this.tabTexture = texture(gl, true);

      canvas.onwebglcontextlost = (e) => {
        e.preventDefault();
        root.classList.remove('lt-optics');
        canvas.hidden = true;
        canvas.style.display = 'none';
      };
      canvas.onwebglcontextrestored = () => {
        this.stop();
        this.sync();
      };
      root.append(canvas);
      this.ro = new ResizeObserver(() => this.queue());
      this.ro.observe(root);
      this.observed = new Set();
      this.mo = new MutationObserver(() => this.queue());
      this.mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
      this.mo.observe(root, { attributes: true, attributeFilter: ['class'] });
      root.classList.add('lt-optics');
      this.syncFormatting();
      this.windowOpacity();
      this.draw();
      if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL draw failed');
      this.queue();
    } catch (e) {
      this.fail(e);
    }
  }
  fail(e) {
    console.error('Stillglass Companion', e);
    this.stop();
    new Notice('Stillglass Companion could not start WebGL 2. The CSS theme is still active.');
  }
  stop() {
    this.clearLight();
    this.windowOpacity(true);
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.tabObserver?.disconnect();
    this.mo?.disconnect();
    this.ro?.disconnect();
    this.root?.querySelectorAll('.workspace-tab-header').forEach(t => t.style.removeProperty('--lt-tab-fit'));
    this.root?.classList.remove('lt-optics');
    this.root?.querySelectorAll('.lt-format-toggle, .lt-more').forEach(button => button.remove());
    if (this.canvas) {
      this.canvas.onwebglcontextlost = this.canvas.onwebglcontextrestored = null;
      this.canvas.remove();
      this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
    }
    this.tabTexture = null;
    this.lastMap = this.tracks = null;
    this.observed?.clear();
    this.canvas = this.gl = this.root = this.u = null;
    this.rects = [];
  }
  queue() {
    if (!this.canvas || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      try {
        this.draw();
      } catch (e) {
        this.fail(e);
      }
    });
  }
  // Pointer position affects lighting only. Geometry follows the control.
  flow(state, item, x, y, w, h, radius, bounds) {
    const { gl, u } = this,
      now = performance.now();
    const dest = [x + w / 2, y + h / 2, w, h, radius];
    let f = state.flow;
    if (!f || this.motion.matches) {
      f = state.flow = { item, at: dest, speed: [0, 0], duration: 0 };
    } else if (f.item !== item) {
      f = state.flow = {
        item, from: f.at, at: f.at, baseWidth: f.natural ?? f.at[2],
        initial: f.edges ?? [0, 0], speed: f.speed, start: now, duration: 420,
      };
    }
    const t = f.duration ? Math.min(1, (now - f.start) / f.duration) : 1;
    if (t < 1) {
      if (now > f.start) springTab(f, dest, now - f.start);
      else {
        f.edges = f.initial;
        f.natural = f.baseWidth;
      }
      this.queue();
    } else {
      f.at = dest;
      f.natural = w;
      f.edges = null;
      f.duration = 0;
      f.speed = [0, 0];
    }
    const width = Math.min(f.at[2], bounds[2] - bounds[0]),
      height = Math.min(f.at[3], bounds[3] - bounds[1]);
    if (width < 2 || height < 2) return;
    const left = Math.max(bounds[0], Math.min(bounds[2] - width, f.at[0] - width / 2));
    const top = Math.max(bounds[1], Math.min(bounds[3] - height, f.at[1] - height / 2));
    gl.uniform1i(u.kind, 2);
    gl.uniform1f(u.radius, Math.max(1, Math.min(f.at[4], width / 2, height / 2)));
    const speed = Math.hypot(...f.speed);
    const scale = f.duration
      ? f.duration / Math.max(28, Math.hypot(dest[0] - f.from[0], dest[1] - f.from[1]) * 1.48)
      : 0;
    const gain = Math.min(scale, 1 / Math.max(0.0001, speed));
    gl.uniform2f(u.glide, f.speed[0] * gain, f.speed[1] * gain);
    gl.uniform4f(u.box, left, top, width, height);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.uniform2f(u.glide, 0, 0);
  }
  tabLens(el, r, b) {
    const group = el.closest('.workspace-tab-header-container-inner');
    if (!group || group.closest('.workspace-tabs.mod-stacked')) return;
    const { gl, u } = this,
      area = group.getBoundingClientRect();
    const cx = r.x + r.width / 2,
      cy = r.y + r.height / 2;
    const left = Math.max(
      area.left,
      group.querySelector('.workspace-tab-header').getBoundingClientRect().left,
    );
    const right = Math.min(
      area.right,
      Array.from(group.querySelectorAll('.workspace-tab-header')).at(-1).getBoundingClientRect().right,
    );
    if (right - left < 20 || cx < left || cx > right) return;
    let state = this.tracks.get(group);
    if (!state) {
      state = { map: document.createElement('canvas') };
      this.tracks.set(group, state);
      this.tabObserver.observe(group, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['class'],
      });
    }
    const width = Math.min(right - left, r.width);
    const height = Math.min(28, width);
    const x = Math.max(left, Math.min(right - width, cx - width / 2));
    const top = cy - 22;
    gl.bindTexture(gl.TEXTURE_2D, this.tabTexture);
    const labels = Array.from(group.querySelectorAll('.workspace-tab-header-inner-title')).map(
      (label) => {
        const rect = label.getBoundingClientRect(),
          style = getComputedStyle(label);
        return [
          label.textContent,
          Math.round(rect.x - left),
          Math.round(rect.width),
          label.closest('.workspace-tab-header-inner') === el,
          style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily,
        ];
      },
    );
    const icons = Array.from(group.querySelectorAll('.workspace-tab-header svg'), node => {
      const rect = node.getBoundingClientRect();
      return { node, rect, x: rect.x - left, y: rect.y - top };
    }).filter(({rect}) => rect.width && rect.height);
    const key = JSON.stringify([Math.round(right - left), labels,
      icons.map(({node, rect, x, y}) => [node.getAttribute('class'), x, y, rect.width, rect.height])]);
    if (state.key !== key) {
      state.key = key;
      const map = state.map;
      map.width = Math.min(8192, Math.ceil((right - left) * 2));
      map.height = 88;
      const ctx = map.getContext('2d');
      ctx.scale(map.width / (right - left), 2);
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = '#fff';
      for (const {node, rect, x, y} of icons) {
        ctx.save();
        paintIcon(ctx, node, rect, x, y);
        ctx.restore();
      }
      for (const [text, x, w, active, font] of labels) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, 0, w, 44);
        ctx.clip();
        ctx.font = font;
        ctx.fillStyle = active ? '#fff' : '#dadce2';
        ctx.fillText(text, x, 22);
        ctx.restore();
      }
    }
    if (this.lastMap !== state.map || this.lastKey !== key) {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, state.map);
      this.lastMap = state.map;
      this.lastKey = key;
    }
    gl.uniform4f(u.strip, left - b.x, top - b.y, right - left, 44);
    this.flow(state, el, x - b.x, cy - height / 2 - b.y, width, height, height / 2, [
      left - b.x,
      cy - 18 - b.y,
      right - b.x,
      cy + 18 - b.y,
    ]);
  }
  draw() {
    const { canvas, gl, u, root } = this;
    if (!gl || gl.isContextLost()) return;
    const b = canvas.getBoundingClientRect(),
      w = b.width,
      h = b.height;
    if (!w || !h) return;
    const scale = Math.min(devicePixelRatio, Math.sqrt(8500000 / (w * h)));
    if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(u.size, w, h);

    gl.uniform1f(u.prism, this.options.prism / 100);

    gl.uniform1f(u.depth, this.options.depth);
    const [x, y] = this.options.follow && !this.motion.matches ? this.pointer : [-1000, -1000];
    gl.uniform2f(u.mouse, x - b.left, y - b.top);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.rects = [];
    const current = new Set(root.querySelectorAll(targets));
    for (const el of this.observed) if (!current.has(el)) this.ro.unobserve(el);
    for (const el of current) if (!this.observed.has(el)) this.ro.observe(el);
    this.observed = current;
    for (const el of current) {
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      if (el.matches('.workspace-tab-header-inner')) {
        this.rects.push(r);
        this.tabLens(el, r, b);
        continue;
      }
      // The dock's pseudo-element includes its ribbon. Use the same bounds
      // for lighting so collapsed panes and resized docks need no magic offsets.
      const surface = getComputedStyle(el, '::before');
      const width = parseFloat(surface.width), height = parseFloat(surface.height);
      if (!(width > 0 && height > 0)) continue;
      const left = r.left + parseFloat(surface.left), top = r.top + parseFloat(surface.top);
      const right = left + width, bottom = top + height;
      this.rects.push({left, top, right, bottom: top}, {left, top: bottom, right, bottom},
        {left, top, right: left, bottom}, {left: right, top, right, bottom});
      gl.uniform1i(u.kind, 5);
      gl.uniform1f(u.radius, parseFloat(surface.borderTopLeftRadius) || 20);
      gl.uniform4f(u.box, left - b.left, top - b.top, width, height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }
};
class GlassSettings extends PluginSettingTab {
  display() {
    const e = this.containerEl,
      p = this.plugin;
    e.empty();
    const toggle = (key, name, desc) => {
      const setting = new Setting(e).setName(name);
      if (desc) setting.setDesc(desc);
      setting.addToggle((t) => t.setValue(p.options[key]).onChange((v) => p.change(key, v)));
    };
    const slider = (key, name, max, desc, min = 0) => {
      const setting = new Setting(e).setName(name);
      if (desc) setting.setDesc(desc);
      setting.addSlider((s) =>
        s
          .setLimits(min, max, 1)
          .setValue(p.options[key])
          .setDynamicTooltip()
          .onChange((v) => p.change(key, v)),
      );
    };
    toggle('enabled', 'WebGL glass', 'Requires the Stillglass theme and WebGL 2.');
    toggle('concentration', 'Dim controls while typing', 'Move the pointer to a toolbar or press Escape to restore controls.');
    slider('depth', 'Refraction depth', 80);
    slider('prism', 'Spectrum intensity', 100);
    toggle('follow', 'Move highlights with the pointer');
    toggle('rgb', 'RGB outlines', 'Animate panel and menu edges even when WebGL is off. Overrides Style Settings while enabled.');
    slider('rgbSpeed', 'Speed (rotations per minute)', 30, undefined, 1);
    slider('rgbBrightness', 'Brightness (%)', 100);
    slider('rgbWidth', 'Outline thickness (px)', 4, undefined, 1);
    if (document.body.classList.contains('mod-windows')) {
      slider(
        'transparency',
        'Window transparency (%)',
        25,
        'Zero keeps the window opaque. Transparency can also fade text.',
      );
      toggle('blur', 'Acrylic blur', 'Requires window transparency and Windows support for Acrylic.');
      slider(
        'blurStrength',
        'Acrylic blend (%)',
        100,
        'Lower values mix in window transparency, including text.',
      );
    }
  }
}
