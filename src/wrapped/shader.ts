// Liquid "oil-slick" field shader shared by the app, the share page, the
// landing page and image export. Plain WebGL1, no dependencies.
//
// The look: a domain-warped noise height field. Low areas stay near-black,
// higher areas cycle through a 4-colour palette in thin-film bands, which
// gives the topographic/iridescent feel of Wrapped 2026.

export type RGB = [number, number, number];

export interface ShaderPalette {
  /** Four colours the bands cycle through. */
  colors: [RGB, RGB, RGB, RGB];
  /** 0..1, how much of the frame the colour covers (rest stays dark). */
  coverage: number;
  /** Base (dark) colour. */
  base: RGB;
  /** 0..1, diagonal spectral light beams (as on the '80s design posters). */
  beams?: number;
}

export interface ShaderFieldOptions {
  palette: ShaderPalette;
  seed?: number;
  /** Fraction of CSS pixel size to render at. Soft gradients don't need full res. */
  scale?: number;
  /** Frame cap. */
  fps?: number;
  /** Render a single frame and stop. */
  still?: boolean;
  /** Fixed time for still frames. */
  time?: number;
  preserveDrawingBuffer?: boolean;
}

export interface ShaderField {
  setPalette(palette: ShaderPalette, transitionMs?: number): void;
  setSeed(seed: number): void;
  /** Camera zoom: 1 = rest, <1 pushes in. Applied on the next frame. */
  setZoom(zoom: number): void;
  /** Short burst of extra motion, e.g. on slide change. */
  pulse(amount?: number): void;
  /** Stop drawing frames (e.g. when the canvas is covered). */
  setPaused(paused: boolean): void;
  resize(): void;
  renderOnce(time?: number): void;
  destroy(): void;
}

export const hexToRgb = (hex: string): RGB => {
  const value = hex.replace("#", "");
  const full = value.length === 3 ? value.split("").map((c) => c + c).join("") : value;
  const n = Number.parseInt(full, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

const VERT = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uPhase;
uniform float uSeed;
uniform float uCoverage;
uniform float uEnergy;
uniform float uBeams;
uniform float uZoom;
uniform vec3 uBase;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uC3;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    s += a * noise(p);
    p = r * p * 2.03 + 11.7;
    a *= 0.5;
  }
  return s;
}

vec3 pal(float x) {
  x = fract(x) * 4.0;
  if (x < 1.0) return mix(uC0, uC1, smoothstep(0.0, 1.0, x));
  if (x < 2.0) return mix(uC1, uC2, smoothstep(0.0, 1.0, x - 1.0));
  if (x < 3.0) return mix(uC2, uC3, smoothstep(0.0, 1.0, x - 2.0));
  return mix(uC3, uC0, smoothstep(0.0, 1.0, x - 3.0));
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  // Camera: zoom toward the centre with a slight twist.
  float tw = (1.0 - uZoom) * 0.9;
  p = mat2(cos(tw), -sin(tw), sin(tw), cos(tw)) * p * uZoom;
  // Phase is integrated on the CPU so speed changes never jump the field.
  float t = uPhase;
  vec2 s = vec2(uSeed * 7.13, uSeed * 3.71);

  vec2 q = vec2(
    fbm(p * 1.1 + s + vec2(0.0, t)),
    fbm(p * 1.1 + s + vec2(5.2, 1.3) - t)
  );
  vec2 r = vec2(
    fbm(p * 1.3 + 2.2 * q + vec2(1.7, 9.2) + t * 1.4),
    fbm(p * 1.3 + 2.2 * q + vec2(8.3, 2.8) - t * 1.1)
  );
  float h = fbm(p * 1.2 + 2.6 * r);

  // Thin-film bands along the height field contours.
  float bands = h * 2.2 + length(r) * 0.8 + t * 0.5;
  vec3 col = pal(bands);
  // Iridescent sheen: a fast thin band riding on the slow one.
  col = mix(col, pal(bands * 3.1 + 0.25), 0.18);
  float rim = smoothstep(0.66, 0.92, r.x);
  col = mix(col, vec3(1.0), rim * 0.22);

  // Dark "holes": low height stays near the base colour. h sits roughly in
  // 0.25..0.75, so map coverage onto that window.
  // Colour pools toward the edges so the centre stays readable.
  float edge = length(p * vec2(0.8, 1.0));
  float v = h + 0.15 * (length(q) - 0.6) + 0.45 * (edge - 0.45);
  float lo = mix(0.5, 0.05, uCoverage);
  float m = smoothstep(lo - 0.05, lo + 0.14, v);
  col = mix(uBase, col, m);

  // Spectral beams: thin diagonal bands of the palette, fading downward.
  if (uBeams > 0.001) {
    vec2 bp = mat2(0.80, -0.60, 0.60, 0.80) * p;
    float coord = bp.x * 4.2 + t * 0.9 + q.x * 0.5;
    float band = abs(fract(coord) - 0.5);
    float beam = smoothstep(0.32, 0.02, band);
    float fade = smoothstep(-0.75, 0.55, bp.y) * smoothstep(1.4, 0.2, abs(bp.x));
    vec3 beamCol = pal(floor(coord) * 0.27 + 0.13);
    beamCol = mix(beamCol, vec3(1.0), smoothstep(0.12, 0.0, band) * 0.55);
    col = mix(col, beamCol, clamp(beam * fade * uBeams, 0.0, 1.0) * 0.85);
  }

  // Film grain.
  float g = hash(gl_FragCoord.xy + fract(uTime * 7.0) * 91.0) - 0.5;
  col += g * 0.07;
  gl_FragColor = vec4(col, 1.0);
}
`;

const compile = (gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null => {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn("[shader] compile failed", gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
};

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Attach the field to a canvas. Returns null when WebGL is unavailable, so
 * callers can keep a CSS gradient fallback underneath.
 */
export const createShaderField = (
  canvas: HTMLCanvasElement,
  options: ShaderFieldOptions,
): ShaderField | null => {
  const gl = canvas.getContext("webgl", {
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
    preserveDrawingBuffer: options.preserveDrawingBuffer ?? false,
  });
  if (!gl) return null;

  const vs = compile(gl, gl.VERTEX_SHADER, VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return null;
  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn("[shader] link failed", gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(program, "aPos");
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const u = (name: string) => gl.getUniformLocation(program, name);
  const uRes = u("uRes");
  const uTime = u("uTime");
  const uPhase = u("uPhase");
  const uSeed = u("uSeed");
  const uCoverage = u("uCoverage");
  const uEnergy = u("uEnergy");
  const uBeams = u("uBeams");
  const uZoom = u("uZoom");
  const uBase = u("uBase");
  const uColors = [u("uC0"), u("uC1"), u("uC2"), u("uC3")];

  // Current (animated) and target palette, flattened.
  const flatten = (p: ShaderPalette) => [...p.colors.flat(), ...p.base, p.coverage, p.beams ?? 0];
  let current = flatten(options.palette);
  let target = current.slice();
  let transitionRate = 0;
  let seed = options.seed ?? 0.37;
  let energy = 0;
  // Field position; advances by speed * dt each frame.
  let phase = (options.time ?? 12) * 0.045;
  let zoom = 1;
  let destroyed = false;
  let rafId = 0;
  let lastFrame = 0;
  let visible = true;
  let paused = false;
  const still = options.still === true || prefersReducedMotion();
  const frameInterval = 1000 / (options.fps ?? 30);
  const scale = options.scale ?? 0.5;
  const startedAt = performance.now();

  const resize = () => {
    const width = Math.max(1, Math.round(canvas.clientWidth * scale));
    const height = Math.max(1, Math.round(canvas.clientHeight * scale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
  };

  const draw = (timeSeconds: number) => {
    resize();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.uniform1f(uTime, timeSeconds);
    gl.uniform1f(uPhase, phase);
    gl.uniform1f(uSeed, seed);
    gl.uniform1f(uEnergy, energy);
    for (let i = 0; i < 4; i += 1) {
      gl.uniform3f(uColors[i], current[i * 3], current[i * 3 + 1], current[i * 3 + 2]);
    }
    gl.uniform3f(uBase, current[12], current[13], current[14]);
    gl.uniform1f(uCoverage, current[15]);
    gl.uniform1f(uBeams, current[16]);
    gl.uniform1f(uZoom, zoom);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const tick = (now: number) => {
    rafId = 0;
    if (destroyed) return;
    if (now - lastFrame >= frameInterval - 1) {
      const dt = lastFrame === 0 ? 16 : Math.min(100, now - lastFrame);
      lastFrame = now;
      if (transitionRate > 0) {
        const k = 1 - Math.exp(-dt * transitionRate);
        let done = true;
        for (let i = 0; i < current.length; i += 1) {
          current[i] = lerp(current[i], target[i], k);
          if (Math.abs(current[i] - target[i]) > 0.002) done = false;
        }
        if (done) {
          current = target.slice();
          transitionRate = 0;
        }
      }
      phase += (dt / 1000) * (0.045 + 0.05 * energy);
      energy = Math.max(0, energy - dt / 1400);
      draw((now - startedAt) / 1000 + (options.time ?? 0));
    }
    schedule();
  };

  const schedule = () => {
    if (destroyed || still || paused || !visible || rafId !== 0) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    rafId = requestAnimationFrame(tick);
  };

  const onVisibility = () => {
    lastFrame = 0;
    schedule();
  };
  document.addEventListener("visibilitychange", onVisibility);

  const intersection =
    typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver((entries) => {
          visible = entries.some((entry) => entry.isIntersecting);
          schedule();
        })
      : null;
  intersection?.observe(canvas);

  const resizeObserver =
    typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => {
          if (still) draw(options.time ?? 12);
        })
      : null;
  resizeObserver?.observe(canvas);

  draw(options.time ?? 12);
  schedule();

  return {
    setPalette(palette, transitionMs = 900) {
      target = flatten(palette);
      if (still || transitionMs <= 0) {
        current = target.slice();
        transitionRate = 0;
        draw(options.time ?? 12);
        return;
      }
      // Exponential approach reaching ~95% at transitionMs.
      transitionRate = 3 / transitionMs;
      schedule();
    },
    setSeed(next) {
      seed = next;
      if (still) draw(options.time ?? 12);
    },
    setZoom(next) {
      zoom = Math.max(0.3, Math.min(1.5, next));
      if (still) draw(options.time ?? 12);
    },
    pulse(amount = 1) {
      energy = Math.min(1.5, energy + amount);
    },
    setPaused(next) {
      paused = next;
      if (!paused) {
        lastFrame = 0;
        schedule();
      }
    },
    resize,
    renderOnce(time = options.time ?? 12) {
      draw(time);
    },
    destroy() {
      destroyed = true;
      if (rafId) cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", onVisibility);
      intersection?.disconnect();
      resizeObserver?.disconnect();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
};

/** Deterministic 0..1 seed from any string (used to give each wrapped its own field). */
export const seedFromString = (value: string): number => {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
};

/** Render one frame offscreen and return the canvas (for image export). */
export const renderShaderStill = (
  width: number,
  height: number,
  palette: ShaderPalette,
  seed: number,
  time = 12,
): HTMLCanvasElement | null => {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = `position:fixed;left:-99999px;top:0;width:${width}px;height:${height}px`;
  document.body.appendChild(canvas);
  try {
    const field = createShaderField(canvas, {
      palette,
      seed,
      scale: 1,
      still: true,
      time,
      preserveDrawingBuffer: true,
    });
    if (!field) return null;
    field.renderOnce(time);
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    copy.getContext("2d")?.drawImage(canvas, 0, 0);
    field.destroy();
    return copy;
  } finally {
    canvas.remove();
  }
};
