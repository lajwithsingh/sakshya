import { useEffect, useRef } from 'react';

// A softly folded surface, lit by two studio lights. Render just the small orb.
const surface = `
precision highp float;
varying vec2 position;
uniform float time;
float distanceToSkin(vec3 p) {
  float t = time * 0.85;
  float pulse = 0.008 * sin(time * 2.2);
  return length(p) - (0.76 + pulse)
    - 0.035 * sin(3.1*p.y + t) * cos(2.8*p.x - 1.4*p.z + t)
    - 0.018 * sin(3.2*p.z + 2.2*p.y - t * 0.73);
}
void main() {
  vec3 p = vec3(position, 1.18);
  float d = 0.0;
  for (int i=0; i<40; i++) {
    d = distanceToSkin(p);
    if (d < 0.001 || p.z < -1.0) break;
    p.z -= max(0.001, d * 0.88);
  }
  if (d > 0.005) { gl_FragColor = vec4(0.0); return; }
  vec2 e = vec2(0.002, 0.0);
  vec3 n = normalize(vec3(distanceToSkin(p+e.xyy)-distanceToSkin(p-e.xyy),
    distanceToSkin(p+e.yxy)-distanceToSkin(p-e.yxy), distanceToSkin(p+e.yyx)-distanceToSkin(p-e.yyx)));
  vec3 reflection = reflect(vec3(0.0,0.0,-1.0), n);
  float stripe = 0.5 + 0.5*sin(2.2*reflection.y + 1.4*reflection.x + 0.6*sin(reflection.z*2.0+time*0.7));
  float light = max(dot(n, normalize(vec3(-0.6,0.8,1.0))),0.0);
  vec3 indigo = mix(vec3(0.10,0.15,0.48), vec3(0.57,0.65,1.0), smoothstep(0.03,0.98,stripe));
  vec3 color = indigo*(0.66+0.38*light);
  color += vec3(0.72,0.77,1.0)*pow(max(dot(reflection,normalize(vec3(-0.44,0.64,0.72))),0.0),18.0);
  color += vec3(0.12,0.15,0.35)*pow(1.0-max(n.z,0.0),2.4);
  color += vec3(0.47,0.35,0.75)*pow(max(dot(reflection,normalize(vec3(0.85,-0.26,0.45))),0.0),11.0);
  gl_FragColor = vec4(color,1.0);
}`;

export function VoiceSculpture() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const gl = canvas?.getContext('webgl', { alpha: true, antialias: true, depth: false, powerPreference: 'low-power' });
    if (!canvas || !gl) return;
    const program = gl.createProgram();
    const buffer = gl.createBuffer();
    if (!program || !buffer) return;
    const shaders = [
      [gl.VERTEX_SHADER, 'attribute vec2 point; varying vec2 position; void main(){position=point;gl_Position=vec4(point,0.,1.);}'],
      [gl.FRAGMENT_SHADER, surface],
    ] as const;
    for (const [kind, code] of shaders) {
      const shader = gl.createShader(kind);
      if (!shader) continue;
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      gl.deleteBuffer(buffer);
      return;
    }
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,3,-1,-1,3]), gl.STATIC_DRAW);
    const point = gl.getAttribLocation(program, 'point');
    gl.enableVertexAttribArray(point);
    gl.vertexAttribPointer(point, 2, gl.FLOAT, false, 0, 0);
    const time = gl.getUniformLocation(program, 'time');
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let onscreen = false;
    let frame = 0;
    let previous = -Infinity;
    function draw(now: number) {
      if (now - previous >= 28) {
        gl!.uniform1f(time, motion.matches ? 0 : (now % 3_600_000) / 1000);
        gl!.drawArrays(gl!.TRIANGLES, 0, 3);
        previous = now;
      }
      if (onscreen && !document.hidden && !motion.matches) frame = requestAnimationFrame(draw);
    }
    function refresh() {
      cancelAnimationFrame(frame);
      previous = -Infinity;
      if (onscreen && !document.hidden) draw(performance.now());
    }
    const observer = new IntersectionObserver(([entry]) => { onscreen = !!entry?.isIntersecting; refresh(); });
    observer.observe(canvas);
    motion.addEventListener('change', refresh);
    document.addEventListener('visibilitychange', refresh);
    canvas.dataset['rendered'] = 'true';
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      motion.removeEventListener('change', refresh);
      document.removeEventListener('visibilitychange', refresh);
      delete canvas.dataset['rendered'];
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    };
  }, []);
  return <canvas ref={ref} width={320} height={320} aria-hidden="true" />;
}
