/*!
 * 图合 PDF 环境背景：极简纸感柔光（WebGL 单画布 + CSS 纸面兜底）。
 *
 * 渲染核心与 fbm 噪声思路源自 fluidglass-ui
 *   https://github.com/csuyincs-creator/fluidglass-ui
 * Copyright 2026 csuyincs-creator
 * Licensed under the Apache License, Version 2.0
 * （许可证全文见 vendor/fluidglass-ui/LICENSE.fluidglass-ui）
 *
 * 本项目改动：保留单张全屏画布与编译/渲染流程，将原流体玻璃着色器改写为
 * 低对比纸面晕染着色器（主题化 u_glowColor 柔光 + 静态防色带纸纹颗粒）；
 * 移除荧光青绿高光、Gamma 提亮、指针扰动、流云与闪烁粒子层（#tuhe-ambient-fx
 * 画布仅保留 DOM 并隐藏）；长阅读页（calm）与 prefers-reduced-motion 不启用
 * WebGL，直接使用 CSS 中性纸面 / 炭灰底；保留工作台工具落定后暂停与主题跟随。
 *
 * 适用范围（见 src/partials/ambient-bg.html）：
 *   - 工作台首页 index.html：存在 #tuhe-home，切到工具页落定后暂停；
 *   - 6 个站点页（about / contact / licensing / privacy / terms / 404）：
 *     无 #tuhe-home，按长阅读场景（calm）使用纯净中性纸面 / 炭灰底。
 *   没有 canvas 容器的页面（115 个工具页 iframe 等）直接跳过。
 */

interface AmbientPalette {
  /** 低饱和苔灰纸色晕染 */
  a: string;
  /** 暖砂米纸色晕染 */
  b: string;
  /** 基底色（对应 --color-canvas） */
  c: string;
  /** 中央柔和纸光色，替代原硬编码荧光青绿 */
  glow: string;
  speed: number;
}

/** 深色主题：石墨炭底 + 极淡暖炭/松绿纸色，无发光绿斑。 */
const PALETTE_DARK: AmbientPalette = {
  a: '#1b2722',
  b: '#211f1a',
  c: '#171a18',
  glow: '#232d28',
  speed: 0.12,
};

/** 亮色主题：暖白纸底 + 暖砂/淡苔纸色晕染，中心微暖纸光。 */
const PALETTE_LIGHT: AmbientPalette = {
  a: '#dfeae3',
  b: '#ebe6d9',
  c: '#f5f3ec',
  glow: '#fbfaf6',
  speed: 0.1,
};

interface QualityProfile {
  name: 'balanced' | 'static';
  fps: number;
  dpr: number;
}

function resolveQuality(): QualityProfile {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) return { name: 'static', fps: 0, dpr: 1 };
  const conn = (navigator as { connection?: { saveData?: boolean } })
    .connection;
  const saveData = Boolean(conn && conn.saveData);
  return {
    name: 'balanced',
    fps: saveData ? 16 : 24,
    dpr: Math.min(devicePixelRatio || 1, 1.25),
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const value = parseInt(hex.slice(1), 16);
  return [
    ((value >> 16) & 255) / 255,
    ((value >> 8) & 255) / 255,
    (value & 255) / 255,
  ];
}

const VERTEX_SHADER = `    attribute vec2 a_position;
    varying vec2 v_uv;
    void main(){
      v_uv=a_position*.5+.5;
      gl_Position=vec4(a_position,0.0,1.0);
    }

`;

const FRAGMENT_SHADER = `    precision highp float;
    varying vec2 v_uv;
    uniform vec2 u_resolution;
    uniform float u_time;
    uniform float u_speed;
    uniform vec3 u_colorA;
    uniform vec3 u_colorB;
    uniform vec3 u_colorC;
    uniform vec3 u_glowColor;

    float hash(vec2 p){
      p=fract(p*vec2(123.34,456.21));
      p+=dot(p,p+45.32);
      return fract(p.x*p.y);
    }
    float noise(vec2 p){
      vec2 i=floor(p),f=fract(p);
      f=f*f*(3.0-2.0*f);
      return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),f.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),f.x),f.y);
    }
    float fbm(vec2 p){
      float value=0.0;
      float amp=.55;
      mat2 rot=mat2(.80,-.60,.60,.80);
      for(int i=0;i<3;i++){
        value+=amp*noise(p);
        p=rot*p*2.03+vec2(11.7,5.3);
        amp*=.5;
      }
      return value;
    }
    void main(){
      vec2 uv=v_uv;
      float aspect=u_resolution.x/max(1.0,u_resolution.y);
      vec2 p=(uv-.5)*vec2(aspect,1.0);
      float t=u_time*u_speed;

      float n1=fbm(p*.95+vec2(t*.07,-t*.045)+vec2(1.7,9.2));
      float n2=fbm(p*1.45-vec2(t*.05,t*.06)+(n1-.5)*.6+vec2(4.2,2.8));

      float warmWash=smoothstep(1.25,.1,length((uv-vec2(.12,.92))*vec2(aspect*.75,1.0)));
      float coolWash=smoothstep(1.25,.12,length((uv-vec2(.88,.12))*vec2(aspect*.8,1.0)));
      float breathe=.5+.5*sin(u_time*.18);

      vec3 paper=u_colorC;
      paper=mix(paper,u_colorB,warmWash*(.58+(n1-.5)*.35+.05*breathe));
      paper=mix(paper,u_colorA,coolWash*(.54+(n2-.5)*.32+.05*(1.0-breathe)));

      vec2 hp=p-vec2(.04,.06);
      float halo=exp(-dot(hp,hp)*2.4);
      paper=mix(paper,u_glowColor,halo*(.55+.04*breathe));

      float grain=(hash(gl_FragCoord.xy)-.5)*.008;
      gl_FragColor=vec4(clamp(paper+grain,0.0,1.0),1.0);
    }

`;

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Shader allocation failed');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader) || 'Shader compile failed';
    gl.deleteShader(shader);
    throw new Error(message);
  }
  return shader;
}

function buildProgram(gl: WebGLRenderingContext): WebGLProgram {
  const program = gl.createProgram();
  if (!program) throw new Error('Program allocation failed');
  const vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(program) || 'Program link failed');
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  return program;
}

const UNIFORM_NAMES = [
  'u_resolution',
  'u_time',
  'u_speed',
  'u_colorA',
  'u_colorB',
  'u_colorC',
  'u_glowColor',
] as const;

/** 纸感柔光背景渲染器（单画布 WebGL，无指针交互与粒子叠加）。 */
class PaperAuraBackground {
  private canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private buffer: WebGLBuffer | null = null;
  private uniforms: Partial<
    Record<(typeof UNIFORM_NAMES)[number], WebGLUniformLocation | null>
  > = {};
  private profile: QualityProfile;
  private palette: AmbientPalette;
  private lastFrame = 0;
  running = true;

  constructor(canvas: HTMLCanvasElement, profile: QualityProfile) {
    this.canvas = canvas;
    this.profile = profile;
    this.palette = currentPalette();
    this.canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.fallback();
    });
    window.addEventListener('resize', () => this.resize());
  }

  init(): boolean {
    try {
      const gl = this.canvas.getContext('webgl', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: false,
        preserveDrawingBuffer: false,
        powerPreference: 'low-power',
      });
      if (!gl) throw new Error('WebGL context unavailable');
      this.gl = gl;
      gl.clearColor(0, 0, 0, 1);
      this.program = buildProgram(gl);
      gl.useProgram(this.program);
      this.buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
        gl.STATIC_DRAW
      );
      const pos = gl.getAttribLocation(this.program, 'a_position');
      gl.enableVertexAttribArray(pos);
      gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
      UNIFORM_NAMES.forEach((name) => {
        this.uniforms[name] = gl.getUniformLocation(this.program!, name);
      });
      this.resize();
      return true;
    } catch (error) {
      console.warn(
        '[TuHe ambient-bg] WebGL 初始化失败，已降级为静态纸感渐变',
        error
      );
      this.fallback();
      return false;
    }
  }

  private fallback(): void {
    this.running = false;
    this.destroyGl();
    this.canvas.classList.add('is-fallback');
  }

  private destroyGl(): void {
    const gl = this.gl;
    if (gl) {
      try {
        if (this.program) gl.deleteProgram(this.program);
        if (this.buffer) gl.deleteBuffer(this.buffer);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      } catch (_) {
        /* 忽略销毁异常 */
      }
    }
    this.gl = null;
    this.program = null;
    this.buffer = null;
  }

  setPalette(palette: AmbientPalette): void {
    this.palette = palette;
    if (this.gl) this.renderFrame(performance.now());
  }

  private resize(): void {
    if (!this.gl) return;
    const dpr = this.profile.dpr;
    const width = Math.max(2, Math.round(innerWidth * dpr));
    const height = Math.max(2, Math.round(innerHeight * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.gl.viewport(0, 0, width, height);
    }
  }

  private renderFrame(now: number): void {
    const gl = this.gl;
    if (!gl || !this.program) return;
    const p = this.palette;
    gl.useProgram(this.program);
    gl.uniform2f(
      this.uniforms.u_resolution!,
      this.canvas.width,
      this.canvas.height
    );
    gl.uniform1f(this.uniforms.u_time!, now * 0.001);
    gl.uniform1f(this.uniforms.u_speed!, p.speed);
    gl.uniform3fv(this.uniforms.u_colorA!, hexToRgb(p.a));
    gl.uniform3fv(this.uniforms.u_colorB!, hexToRgb(p.b));
    gl.uniform3fv(this.uniforms.u_colorC!, hexToRgb(p.c));
    gl.uniform3fv(this.uniforms.u_glowColor!, hexToRgb(p.glow));
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  render(now: number): boolean {
    if (!this.gl || !this.running || document.hidden) return false;
    const interval = 1000 / this.profile.fps;
    if (now - this.lastFrame < interval) return false;
    this.lastFrame = now;
    this.renderFrame(now);
    return true;
  }
}

function currentPalette(): AmbientPalette {
  return document.documentElement.dataset.theme === 'light'
    ? PALETTE_LIGHT
    : PALETTE_DARK;
}

function initAmbientBackground(): void {
  const glCanvas = document.getElementById(
    'tuhe-ambient-gl'
  ) as HTMLCanvasElement | null;
  const fxCanvas = document.getElementById(
    'tuhe-ambient-fx'
  ) as HTMLCanvasElement | null;
  // canvas 容器是唯一的启动条件：index.html 与 6 个站点页共用
  // {{> ambient-bg }}；没有它的页面（115 个工具页 iframe 等）直接跳过。
  if (!glCanvas || !fxCanvas) return;

  // 粒子画布永久停用但保留 DOM（容器 partial 与测试契约不变）。
  fxCanvas.classList.add('is-hidden');

  const home = document.getElementById('tuhe-home');
  // 无 #tuhe-home 的 6 个站点页属于长阅读场景（calm）：纯净纸面/炭灰底，不起 WebGL。
  const calm = !home;
  const profile = resolveQuality();
  const container = glCanvas.parentElement;
  container?.classList.toggle('is-calm', calm);

  if (calm || profile.name === 'static') {
    glCanvas.classList.add('is-hidden');
    container?.classList.add('is-static');
    return;
  }

  let paper: PaperAuraBackground | null = null;
  const renderer = new PaperAuraBackground(glCanvas, profile);
  if (renderer.init()) paper = renderer;

  new MutationObserver(() => {
    paper?.setPalette(currentPalette());
  }).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });

  // 工作台：仅当「首页隐藏且工具面板已落定」才暂停背景。
  // 加载与入场动画期间保持渲染（workbench 通过 tuhe:tool-settled 事件广播
  // 落定状态），落定后暂停省 GPU。
  let homeVisible = !home.classList.contains('hidden-home');
  let toolSettled = false;
  const syncRunning = () => {
    const running = homeVisible || !toolSettled;
    if (paper) paper.running = running;
  };
  new MutationObserver(() => {
    homeVisible = !home.classList.contains('hidden-home');
    syncRunning();
  }).observe(home, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('tuhe:tool-settled', (event) => {
    toolSettled = Boolean(
      (event as CustomEvent<{ settled?: boolean }>).detail?.settled
    );
    syncRunning();
  });
  syncRunning();

  if (paper) {
    const loop = (now: number) => {
      paper?.render(now);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAmbientBackground);
} else {
  initAmbientBackground();
}
