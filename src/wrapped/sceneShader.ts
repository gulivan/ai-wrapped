// Small WebGL1 runner for the two in-house backgrounds: "halo" (an eclipse with a
// spectral rim whose size, rim and corona drift on their own) and "lanes"
// (glossy lanes rushing toward the camera). Everything else comes from React Bits.

export type SceneShaderId = "halo" | "lanes";

const HEAD = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uClock;
uniform vec3 uC0, uC1, uC2, uC3, uBase;
float hash3(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
float noise3(vec3 p){vec3 i=floor(p),f=fract(p);vec3 u=f*f*(3.-2.*f);
 return mix(mix(mix(hash3(i),hash3(i+vec3(1,0,0)),u.x),mix(hash3(i+vec3(0,1,0)),hash3(i+vec3(1,1,0)),u.x),u.y),
 mix(mix(hash3(i+vec3(0,0,1)),hash3(i+vec3(1,0,1)),u.x),mix(hash3(i+vec3(0,1,1)),hash3(i+vec3(1,1,1)),u.x),u.y),u.z);}
vec3 ramp(float t){t=fract(t)*4.;
 vec3 a=t<1.?uC0:t<2.?uC1:t<3.?uC2:uC3; vec3 b=t<1.?uC1:t<2.?uC2:t<3.?uC3:uC0;
 return mix(a,b,smoothstep(0.,1.,fract(t)));}
`;

const SCENES: Record<SceneShaderId, string> = {
  // Disc radius, rim width and corona reach each breathe on their own slow,
  // unrelated cycles, so the halo never loops visibly.
  halo: `
uniform vec2 uCenter;
uniform float uRadius;
vec3 scene(vec2 p){
 float t=uTime;
 float R=uRadius*(1.+.07*sin(t*.23)+.04*sin(t*.61+1.3));
 float rimW=.011+.006*sin(t*.37+2.)+.004*sin(t*.93);
 float reach=5.+1.8*sin(t*.17+.4)+1.*sin(t*.41+2.2);
 vec2 q=p-uCenter;
 float r=length(q), a=atan(q.y,q.x);
 float n=noise3(vec3(cos(a)*2.,sin(a)*2.,t*.15));
 float rim=exp(-pow((r-R)/(rimW+.018*n),2.));
 float flare=pow(max(0.,sin(a*1.+t*.29)),6.)*.6+pow(max(0.,sin(a*3.-t*.19+1.)),10.)*.4;
 float glow=exp(-max(r-R,0.)*reach/(1.+flare*.8))*step(R,r);
 vec3 rc=ramp(a/6.2832+t*.025+n*.2);
 vec3 col=uBase+rc*glow*.55+mix(rc,vec3(1),.6)*rim;
 col+=uC2*.10*exp(-length(p-vec2(.75,.45))*2.2)+uC0*.07*exp(-length(p-vec2(-.8,-.4))*2.);
 if(r<R) col=uBase*.6+rc*.06*smoothstep(R-.12,R,r)+mix(rc,vec3(1),.6)*rim;
 return 1.-exp(-col*1.4);
}`,
  lanes: `
vec3 scene(vec2 p){
 float y=abs(p.y)+.06; float d=.35/y; float x=p.x*d; float z=d+uTime*.4;
 float lane=x*1.5+sign(p.y)*.5; float li=floor(lane); float lf=fract(lane);
 vec3 c=ramp(li*.21+.5);
 float sheen=pow(max(sin(lf*3.1416),0.),1.5);
 float gap=smoothstep(0.,.05,abs(fract(z*.5)-.5));
 vec3 col=c*(.12+.95*sheen)+vec3(1)*pow(sheen,14.)*.45;
 col*=mix(.55,1.,gap);
 float fog=exp(-d*.12);
 return mix(uBase+c*.12+uC3*.25*exp(-abs(p.y)*12.),col,fog);
}`,
};

const TAIL = `
void main(){
 vec2 p=(gl_FragCoord.xy-.5*uRes)/min(uRes.x,uRes.y);
 vec3 col=scene(p);
 col*=1.-.3*smoothstep(.45,1.25,length(p));
 col+=(hash3(vec3(gl_FragCoord.xy,floor(uClock*24.)))-.5)*.05;
 gl_FragColor=vec4(col,1.);
}`;

const hexToRgb = (hex: string): [number, number, number] => {
  const value = hex.replace("#", "");
  const full = value.length === 3 ? value.split("").map((c) => c + c).join("") : value;
  const n = Number.parseInt(full, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

export interface SceneShaderOptions {
  colors: string[];
  base?: string;
  /** Halo only: disc centre (in units of the short side, y up) and radius. */
  center?: [number, number];
  radius?: number;
  speed?: number;
}

/** Runs one scene on a canvas. Returns a cleanup function, or null without WebGL. */
export const runSceneShader = (
  canvas: HTMLCanvasElement,
  id: SceneShaderId,
  options: SceneShaderOptions,
): (() => void) | null => {
  const gl = canvas.getContext("webgl", { antialias: false, alpha: false, depth: false, powerPreference: "low-power" });
  if (!gl) return null;
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.warn("[scene] compile failed", gl.getShaderInfoLog(shader));
      return null;
    }
    return shader;
  };
  const vs = compile(gl.VERTEX_SHADER, "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}");
  const fs = compile(gl.FRAGMENT_SHADER, HEAD + SCENES[id] + TAIL);
  const program = gl.createProgram();
  if (!vs || !fs || !program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.bindAttribLocation(program, 0, "a");
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const u = (name: string) => gl.getUniformLocation(program, name);
  const colors = [...options.colors.slice(0, 4)];
  while (colors.length < 4) colors.push(colors[colors.length - 1] ?? "#ffffff");
  ["uC0", "uC1", "uC2", "uC3"].forEach((name, i) => gl.uniform3fv(u(name), hexToRgb(colors[i])));
  gl.uniform3fv(u("uBase"), hexToRgb(options.base ?? "#0d0b10"));
  gl.uniform2fv(u("uCenter"), options.center ?? [0, -0.05]);
  gl.uniform1f(u("uRadius"), options.radius ?? 0.2);
  const uRes = u("uRes");
  const uTime = u("uTime");
  const uClock = u("uClock");

  const still = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const speed = options.speed ?? 1;
  const scale = 0.6;
  let raf = 0;
  let last = 0;
  let time = 8;
  let visible = true;

  const draw = (now: number) => {
    const w = Math.max(1, Math.round(canvas.clientWidth * scale));
    const h = Math.max(1, Math.round(canvas.clientHeight * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(uRes, w, h);
    gl.uniform1f(uTime, time);
    gl.uniform1f(uClock, now / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const frame = (now: number) => {
    raf = 0;
    if (now - last >= 1000 / 30 - 1) {
      const dt = last === 0 ? 0.016 : Math.min(0.1, (now - last) / 1000);
      last = now;
      time += dt * speed;
      draw(now);
    }
    schedule();
  };
  const schedule = () => {
    if (!raf && !still && visible && document.visibilityState !== "hidden") raf = requestAnimationFrame(frame);
  };
  const onVisibility = () => {
    last = 0;
    schedule();
  };
  const io =
    typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver((entries) => {
          visible = entries.some((entry) => entry.isIntersecting);
          last = 0;
          schedule();
        })
      : null;
  io?.observe(canvas);
  document.addEventListener("visibilitychange", onVisibility);
  draw(performance.now());
  schedule();

  return () => {
    if (raf) cancelAnimationFrame(raf);
    io?.disconnect();
    document.removeEventListener("visibilitychange", onVisibility);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  };
};
