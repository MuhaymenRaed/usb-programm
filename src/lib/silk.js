/**
 * The living background — light in a quiet room.
 * ─────────────────────────────────────────────────────────────────────────────
 * The idea is the brand photograph: a calm wall, one broad beam of lamp light
 * across it, and a lamp in the visitor's hand. Almost nothing happens, slowly:
 *
 *   · the ground is a single soft slope from light to shade
 *   · one beam of light sways across the window, about once a minute
 *   · one pool of the section's own colour drifts in the far corner
 *   · the pointer carries a lamp: a soft glow that follows a little behind, and
 *     the beam brightens where the lamp passes it
 *   · a press sends one quiet ring of light outwards
 *
 * No fine detail anywhere, so it is drawn at a small size and scaled up by the
 * compositor — the GPU does very little, and on a PC that cannot keep up even
 * so, it stands still (see `govern`).
 *
 * This file knows nothing about React or the page. `components/Backdrop.jsx`
 * feeds it the pointer, the section's colours and when to rest.
 */

/** Longest side of the drawing buffer. There is nothing finer to draw. */
const MAX_SIDE = 384;

/** Slow on purpose: the beam takes about a minute to sway across and back. */
const BASE_SPEED = 1.3;

/** [radians per second, starting phase] of every slow movement in the shader. */
const PHASES = [
  [0.05, 1.3], [0.04, 0.4], //  the pool of colour drifting
  [0.028, 2.2], [0.023, 0], //  the beam turning and moving across
  [0.06, 1.7], //               light running along the beam
  [0.035, 0.6], //              the ground breathing
];

const TAU = Math.PI * 2;
const WAVES = 3;

const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;

uniform vec2 uRes;
uniform float uT[${PHASES.length}];
uniform vec3 uC[6];        // ground, tone, second tone, beam, lamp, shade
uniform vec4 uDrape;       // turn, scale, light, shade
uniform vec4 uRange;       // darkest, soft from, soft from, brightest
uniform vec3 uLamp;        // x, y, presence
uniform vec4 uWave[${WAVES}]; // x, y, radius, strength
out vec4 colour;

float pool(vec2 p, vec2 centre, float radius) {
  vec2 d = p - centre;
  return exp(-dot(d, d) / (radius * radius));
}

// Text lies on this background. Whatever the light does — the lamp in the beam,
// a ring on top of both — its brightness stays within the range in which every
// text colour can be read. It bends towards the limit rather than being cut off
// there, so the light keeps its shape.
vec3 readable(vec3 col) {
  float y = dot(pow(col, vec3(2.2)), vec3(0.2126, 0.7152, 0.0722));
  if (y > uRange.z) {
    float room = uRange.w - uRange.z;
    float to = uRange.z + room * (1.0 - exp((uRange.z - y) / room));
    return col * pow(to / y, 1.0 / 2.2);
  }
  if (y < uRange.y) {
    float room = uRange.y - uRange.x;
    float to = uRange.x + room * exp((y - uRange.y) / room);
    return mix(col, vec3(1.0), (to - y) / (1.0 - y));
  }
  return col;
}

void main() {
  float aspect = uRes.x / uRes.y;
  vec2 p = (gl_FragCoord.xy / uRes - 0.5) * vec2(aspect, 1.0);
  vec2 hand = (uLamp.xy - 0.5) * vec2(aspect, 1.0);
  vec2 lean = hand * uLamp.z; // everything leans a little toward the lamp
  float turn = uDrape.x;
  float size = uDrape.y;

  // The ground: one slope, lighter where the beam comes from.
  vec2 down = vec2(sin(turn) - 0.35, -cos(turn));
  float slope = smoothstep(-0.7, 0.75, dot(p, normalize(down)) + 0.08 * sin(uT[5]));
  vec3 col = mix(uC[0], uC[5], slope * uDrape.w * 0.55);

  // A broad haze of the section's tone, and one pool of its second colour.
  col = mix(col, uC[1], 0.75 * pool(p, vec2(-0.55 * aspect, 0.42) + lean * 0.05, 0.95 * size));
  vec2 drift = vec2(0.34 * aspect, -0.2) + vec2(0.16 * sin(uT[0]), 0.12 * cos(uT[1])) + lean * 0.09;
  col = mix(col, uC[2], 0.8 * pool(p, drift, 0.58 * size));

  // The beam: wide and soft, swaying slowly; brighter near the lamp.
  float angle = turn + 0.62 + 0.09 * sin(uT[2]);
  vec2 across = vec2(cos(angle), sin(angle));
  float d = dot(p - lean * 0.12, across) - 0.16 * sin(uT[3]);
  float along = dot(p, vec2(-across.y, across.x));
  float beam = exp(-d * d / (0.05 * size)) * (0.78 + 0.22 * sin(uT[4] + along * 1.6));
  // Around it, a wider glow the colour of the lamp: the warm edge sunlight has
  // through glass. Strong in the light theme, a whisper in the dark one.
  float halo = max(exp(-d * d / (0.2 * size)) - beam, 0.0);
  col = mix(col, uC[4], halo * uDrape.z * 0.32);
  col = mix(col, uC[3], beam * 0.6);

  vec2 toHand = p - hand;
  float near = dot(toHand, toHand);
  float glow = uLamp.z * exp(-near / 0.07);
  float lit = uLamp.z * exp(-near / 0.4) * beam;
  col = mix(col, uC[4], clamp(uDrape.z * (glow * 0.42 + lit * 0.5), 0.0, 0.9));

  // A press: one quiet ring of light.
  float ring = 0.0;
  for (int i = 0; i < ${WAVES}; i++) {
    vec2 centre = (uWave[i].xy - 0.5) * vec2(aspect, 1.0);
    float gap = (length(p - centre) - uWave[i].z) * 5.0;
    ring += exp(-gap * gap) * uWave[i].w;
  }
  col = mix(col, uC[4], clamp(ring * 0.16 * uDrape.z, 0.0, 0.5));

  col = readable(col);

  // Half a step of noise: without it a gradient this gentle shows bands.
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  colour = vec4(col + (grain - 0.5) / 255.0, 1.0);
}`;

const UNIFORMS = ['uRes', 'uT', 'uC', 'uDrape', 'uRange', 'uLamp', 'uWave'];

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) || 'shader did not compile');
  }
  return shader;
}

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** A scene flattened to the numbers that are eased: 6 colours + 8 settings. */
const sceneToNumbers = ({ colours, turn, weave, sheen, shade, range }) =>
  [...colours.flatMap(hexToRgb), turn, weave, sheen, shade, ...range];

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object}   options
 * @param {object}   options.scene      the first scene (see lib/scenes.js)
 * @param {function} [options.onLost]   the graphics driver went away
 * @param {function} [options.onReady]  …and came back (also the first time)
 * @param {function} [options.onSlow]   this PC cannot keep up, even at the
 *                                      lowest setting — better to stand still
 * @returns the engine, or null when this PC has no usable graphics hardware
 */
export function createSilk(canvas, { scene, onLost, onReady, onSlow } = {}) {
  // failIfMajorPerformanceCaveat: on a PC whose graphics driver is not
  // installed yet — exactly the PC this app is for — WebGL would run on the
  // processor and slow everything down. Better to be told "no" and stand still.
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'low-power',
    failIfMajorPerformanceCaveat: true,
  });
  if (!gl) return null;

  let at = null; // uniform locations
  let goal = sceneToNumbers(scene);
  const now = Float32Array.from(goal);

  let clock = Math.random() * 600; // a different fold every time it opens
  let speed = 0;
  let wantedSpeed = 0;
  let pace = 1; // 1 = resting, higher while downloads run

  const lamp = { x: 0.5, y: 0.6, tx: 0.5, ty: 0.6, glow: 0, on: false, moved: 0 };
  const waves = [];

  let frame = 0; // the frame asked for, if any
  let timer = 0; // …or the pause before asking for it
  let running = false;
  let last = 0;
  let drawn = 0;
  let disposed = false;

  // Frame-time governor.
  let level = 0; // 0 full · 1 fewer pixels and 30 fps · then onSlow
  let samples = [];

  function build() {
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || 'shader did not link');
    }
    gl.useProgram(program);
    at = Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)]));
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    const side = level === 0 ? MAX_SIDE : MAX_SIDE / 2;
    const scale = Math.min(1, side / Math.max(w, h));
    const width = Math.max(2, Math.round(w * scale));
    const height = Math.max(2, Math.round(h * scale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
  }

  function draw() {
    if (!at || gl.isContextLost()) return;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(at.uRes, canvas.width, canvas.height);
    // Wrapped here, in double precision: the shader's floats would start to
    // stutter after the app has been open for a day.
    gl.uniform1fv(at.uT, PHASES.map(([rate, start]) => (clock * rate + start) % TAU));
    gl.uniform3fv(at.uC, now.subarray(0, 18));
    gl.uniform4fv(at.uDrape, now.subarray(18, 22));
    gl.uniform4fv(at.uRange, now.subarray(22, 26));
    gl.uniform3f(at.uLamp, lamp.x, lamp.y, lamp.glow);
    const flat = new Float32Array(WAVES * 4);
    waves.forEach((wave, i) => {
      const fade = Math.min(1, wave.age / 0.15) * Math.exp(-wave.age * 1.3);
      flat.set([wave.x, wave.y, wave.age * 0.9, wave.strength * fade], i * 4);
    });
    gl.uniform4fv(at.uWave, flat);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  const toward = (value, target, rate, dt) => value + (target - value) * (1 - Math.exp(-rate * dt));

  /** Moves everything on by `dt` seconds. Returns true while it is lively. */
  function advance(dt) {
    speed = toward(speed, wantedSpeed * pace, wantedSpeed > 0 ? 1.6 : 5, dt);
    clock += dt * speed * BASE_SPEED;

    let travelling = false;
    for (let i = 0; i < now.length; i += 1) {
      if (Math.abs(goal[i] - now[i]) > 0.002) travelling = true;
      now[i] = toward(now[i], goal[i], 2.6, dt);
    }

    lamp.x = toward(lamp.x, lamp.tx, 2.4, dt);
    lamp.y = toward(lamp.y, lamp.ty, 2.4, dt);
    lamp.glow = toward(lamp.glow, lamp.on ? 1 : 0, 2.2, dt);

    for (const wave of waves) wave.age += dt;
    while (waves.length && waves[0].age > 3.2) waves.shift();

    const following = Math.abs(lamp.tx - lamp.x) + Math.abs(lamp.ty - lamp.y) > 0.002;
    return travelling || following || waves.length > 0;
  }

  /**
   * Watches how long frames really take. A PC that cannot hold 30 a second
   * first gets a lighter version, and if that is not enough, a still picture:
   * the background must never be the reason the app feels slow.
   */
  function govern(gap) {
    samples.push(gap);
    if (samples.length < 90) return;
    const median = samples.sort((x, y) => x - y)[45];
    samples = [];
    if (median < 34) return;
    level += 1;
    if (level > 1) onSlow?.();
    else resize();
  }

  const ask = () => { frame = requestAnimationFrame(tick); };

  function tick(time) {
    // 60 a second while something answers the visitor, 30 while it only drifts.
    const lively = waves.length > 0 || time - lamp.moved < 900;

    // Only frames that were asked for back to back say how fast the PC is.
    const gap = time - last;
    last = time;
    if (!timer && gap > 0 && gap < 250) govern(gap);

    const since = time - drawn;
    if (since >= (lively && level === 0 ? 15 : 31)) {
      drawn = time;
      advance(Math.min(since / 1000, 0.1));
      draw();
      if (wantedSpeed === 0 && speed < 0.004 && waves.length === 0) {
        pause();
        return;
      }
    }

    // While it only drifts, sleep between frames: a 240 Hz screen would
    // otherwise wake the page eight times for every picture it draws.
    timer = lively ? 0 : setTimeout(ask, 24);
    if (lively) ask();
  }

  function pause() {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    running = false;
  }

  function start() {
    last = performance.now();
    drawn = last;
    samples = [];
    timer = 0;
    running = true;
    ask();
  }

  /** Something to answer: no need to wait out the pause between two frames. */
  function wakeUp() {
    if (!running || !timer) return;
    clearTimeout(timer);
    timer = 0;
    last = performance.now();
    cancelAnimationFrame(frame);
    ask();
  }

  const handleLost = (event) => {
    event.preventDefault(); // asks the browser to give it back when it can
    pause();
    at = null;
    onLost?.();
  };
  const handleRestored = () => {
    try {
      build();
    } catch {
      return;
    }
    resize();
    draw();
    if (wantedSpeed > 0) engine.play();
    onReady?.();
  };
  canvas.addEventListener('webglcontextlost', handleLost);
  canvas.addEventListener('webglcontextrestored', handleRestored);

  const engine = {
    /** Starts (or resumes) the movement, easing in. */
    play() {
      if (disposed) return;
      wantedSpeed = 1;
      if (!running && at) start();
    },

    /** Lets the movement settle, then stops using the processor altogether. */
    rest() {
      wantedSpeed = 0;
      lamp.on = false;
    },

    /** Colours and drape of a section. `instant` skips the blend. */
    setScene(next, { instant = false } = {}) {
      goal = sceneToNumbers(next);
      if (instant || !running) {
        now.set(goal);
        draw();
      }
    },

    /** How briskly the cloth moves: 1 at rest, more while work is going on. */
    setPace(value) {
      pace = value;
    },

    /** Pointer position as fractions of the window, from the top left. */
    point(x, y) {
      lamp.tx = x;
      lamp.ty = 1 - y;
      if (!lamp.on && lamp.glow < 0.05) {
        lamp.x = lamp.tx;
        lamp.y = lamp.ty;
      }
      lamp.on = true;
      lamp.moved = performance.now();
      wakeUp();
    },

    leave() {
      lamp.on = false;
    },

    /** A ring of light from a point, as fractions from the top left. */
    ripple(x, y, strength = 1) {
      if (!running) return;
      if (waves.length === WAVES) waves.shift();
      waves.push({ x, y: 1 - y, age: 0, strength });
      wakeUp();
    },

    resize() {
      resize();
      if (!running) draw();
    },

    dispose() {
      disposed = true;
      pause();
      canvas.removeEventListener('webglcontextlost', handleLost);
      canvas.removeEventListener('webglcontextrestored', handleRestored);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };

  build();
  resize();
  draw();
  onReady?.();
  return engine;
}
