// Thermal "heat map" field shared by the app, the share page, the landing page
// and image export. Plain WebGL1, no dependencies.
//
// The look (Wrapped 2026): one smooth, slowly morphing scalar field mapped
// through a heat ramp: dark base -> warm -> a thin bright rim -> cool -> hot
// core. The camera flies forward through it: an endless zoom into the centre
// made from two layers half a cycle apart, so moving forward never rewinds.

export type RGB = [number, number, number];

export interface ShaderPalette {
  /** Heat ramp: warm, rim (thin bright edge), cool, core. */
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
  /** Camera depth offset (e.g. story progress). Larger = deeper; eased, never jumps. */
  setDepth(depth: number): void;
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
uniform float uDepth;
uniform float uSeed;
uniform float uCoverage;
uniform float uBeams;
uniform vec3 uBase;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uC3;

float hash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n000 = hash3(i);
  float n100 = hash3(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash3(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash3(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash3(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash3(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash3(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash3(i + vec3(1.0, 1.0, 1.0));
  return mix(
    mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
    mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y),
    u.z
  );
}

// Smooth, blobby heat field. Two octaves and a soft warp: no fine detail.
float field(vec2 p, float z) {
  vec2 w = vec2(noise3(vec3(p * 0.8, z)), noise3(vec3(p * 0.8 + 5.2, z + 3.1)));
  p += (w - 0.5) * 1.2;
  return noise3(vec3(p * 1.1, z * 1.2)) * 0.68 + noise3(vec3(p * 2.2, z * 1.5 + 7.0)) * 0.32;
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  // Gentle roll as the camera travels.
  float a = uDepth * 0.18;
  p = mat2(cos(a), -sin(a), sin(a), cos(a)) * p;

  // Endless zoom: two layers, half a cycle apart, each growing from small to
  // large and fading at both ends. Content changes every cycle.
  float h = 0.0;
  float wsum = 0.0;
  for (int k = 0; k < 2; k++) {
    float c = uDepth + float(k) * 0.5;
    float f = fract(c);
    float cyc = floor(c);
    vec2 q = p * 1.7 * exp2(-f) + vec2(cyc * 13.17 + uSeed * 9.1, cyc * 7.73 - uSeed * 4.3);
    float wgt = sin(3.14159 * f);
    h += field(q, uPhase + cyc * 2.7) * wgt;
    wsum += wgt;
  }
  h /= max(wsum, 0.001);
  // Blending two fields flattens contrast; stretch it back.
  h = clamp((h - 0.5) * 1.75 + 0.5, 0.0, 1.0);
  float v = h + (uCoverage - 0.5) * 0.45;

  // Heat ramp.
  vec3 col = uBase;
  col = mix(col, uC0, smoothstep(0.30, 0.50, v));
  col = mix(col, uC2, smoothstep(0.585, 0.70, v));
  float rim = exp(-pow((v - 0.585) / 0.026, 2.0));
  col = mix(col, uC1, rim * 0.92);
  col = mix(col, uC3, smoothstep(0.80, 0.96, v));

  // Optional spectral beams (finale only).
  if (uBeams > 0.001) {
    vec2 bp = mat2(0.80, -0.60, 0.60, 0.80) * p;
    float coord = bp.x * 4.0 + uPhase * 0.8;
    float band = abs(fract(coord) - 0.5);
    float beam = smoothstep(0.30, 0.02, band) * smoothstep(-0.75, 0.55, bp.y) * smoothstep(1.4, 0.2, abs(bp.x));
    float k = fract(floor(coord) * 0.27 + 0.13) * 4.0;
    vec3 bc = k < 1.0 ? uC0 : k < 2.0 ? uC1 : k < 3.0 ? uC2 : uC3;
    col = mix(col, bc, clamp(beam * uBeams, 0.0, 1.0) * 0.7);
  }

  // Soft vignette and fine grain.
  col *= 1.0 - 0.28 * smoothstep(0.55, 1.25, length(p));
  float g = hash3(vec3(gl_FragCoord.xy, floor(uTime * 24.0))) - 0.5;
  col += g * 0.045;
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
  const uBeams = u("uBeams");
  const uDepth = u("uDepth");
  const uBase = u("uBase");
  const uColors = [u("uC0"), u("uC1"), u("uC2"), u("uC3")];

  // Current (animated) and target palette, flattened.
  const flatten = (p: ShaderPalette) => [...p.colors.flat(), ...p.base, p.coverage, p.beams ?? 0];
  let current = flatten(options.palette);
  let target = current.slice();
  let transitionRate = 0;
  let seed = options.seed ?? 0.37;
  let energy = 0;
  // Morph position and camera depth; both only ever advance by speed * dt
  // (or ease toward a target), so nothing jumps or rewinds on its own.
  let phase = (options.time ?? 12) * 0.03;
  let idleDepth = (options.time ?? 12) * 0.01;
  let depthOffset = 0;
  let depthTarget = 0;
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
    for (let i = 0; i < 4; i += 1) {
      gl.uniform3f(uColors[i], current[i * 3], current[i * 3 + 1], current[i * 3 + 2]);
    }
    gl.uniform3f(uBase, current[12], current[13], current[14]);
    gl.uniform1f(uCoverage, current[15]);
    gl.uniform1f(uBeams, current[16]);
    gl.uniform1f(uDepth, idleDepth + depthOffset);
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
      const sec = dt / 1000;
      phase += sec * (0.03 + 0.03 * energy);
      // Slow drift forward, a little faster right after a slide change.
      idleDepth += sec * (0.008 + 0.03 * energy);
      depthOffset += (depthTarget - depthOffset) * (1 - Math.exp(-sec * 3.5));
      energy = Math.max(0, energy - sec / 1.6);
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
    setDepth(next) {
      depthTarget = next;
      if (still) {
        depthOffset = next;
        draw(options.time ?? 12);
      }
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
