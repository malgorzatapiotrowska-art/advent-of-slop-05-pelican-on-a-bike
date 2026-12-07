// Pelican on a bike: a pelican pedals a water bike across a lake. Steer it around fish, birds, rocks and reeds.

const app = document.querySelector<HTMLElement>('#app');
if (app === null) throw new Error('Missing #app in index.html');

const canvas = document.createElement('canvas');
app.append(canvas);
const ctxOrNull = canvas.getContext('2d');
if (ctxOrNull === null) throw new Error('No 2D canvas');
const ctx: CanvasRenderingContext2D = ctxOrNull;

// ---------- overlay ----------
const overlay = document.createElement('div');
overlay.className = 'overlay';
app.append(overlay);

const hud = document.createElement('div');
hud.className = 'hud';
app.append(hud);

// ---------- size ----------
let W = 0;
let H = 0;
let U = 1; // overall size unit
function resize(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  U = Math.max(0.5, Math.min(1.5, Math.min(W / 950, H / 600)));
}
window.addEventListener('resize', resize);
resize();

const horizon = (): number => H * 0.36;
const laneTop = (): number => horizon() + H * 0.09;
const laneBot = (): number => H - Math.max(24, H * 0.07);
/** Size of things at this height on the lake: small far away, big up close. */
function scaleAt(y: number): number {
  const t = (y - horizon()) / (H - horizon());
  return (0.38 + 0.6 * Math.max(0, t)) * U;
}

const rand = (a: number, b: number): number => a + Math.random() * (b - a);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)] as T;

// ---------- sound ----------
let audio: AudioContext | null = null;
let muted = false;
function ensureAudio(): void {
  if (audio === null) {
    try {
      audio = new AudioContext();
    } catch {
      audio = null;
    }
  }
  void audio?.resume();
}
function splashSound(): void {
  if (audio === null || muted) return;
  const len = 0.35;
  const buf = audio.createBuffer(1, Math.floor(audio.sampleRate * len), audio.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2);
  const src = audio.createBufferSource();
  src.buffer = buf;
  const f = audio.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 1200;
  const g = audio.createGain();
  g.gain.value = 0.5;
  src.connect(f).connect(g).connect(audio.destination);
  src.start();
}
function honk(): void {
  if (audio === null || muted) return;
  const t = audio.currentTime;
  const o = audio.createOscillator();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(320, t);
  o.frequency.exponentialRampToValueAtTime(170, t + 0.25);
  const g = audio.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
  const f = audio.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = 700;
  o.connect(f).connect(g).connect(audio.destination);
  o.start(t);
  o.stop(t + 0.32);
}
function ding(): void {
  if (audio === null || muted) return;
  const t = audio.currentTime;
  const o = audio.createOscillator();
  o.type = 'triangle';
  o.frequency.setValueAtTime(880, t);
  o.frequency.setValueAtTime(1320, t + 0.07);
  const g = audio.createGain();
  g.gain.setValueAtTime(0.12, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
  o.connect(g).connect(audio.destination);
  o.start(t);
  o.stop(t + 0.26);
}

// ---------- state ----------
type Kind = 'rock' | 'reeds' | 'duck' | 'swan' | 'gull' | 'fish' | 'lily' | 'crumb';
interface Thing {
  kind: Kind;
  x: number; // screen x
  y: number; // lake height: where it touches the water
  t: number; // own clock
  phase: number;
  seed: number;
  hit: boolean;
  passed: boolean;
  alt: number; // gulls: height above the water
}
interface Particle {
  x: number;
  y: number;
  z: number; // height above water
  vx: number;
  vz: number;
  life: number;
  max: number;
  r: number;
  color: string;
}
interface Ripple {
  x: number;
  y: number;
  len: number;
}

type Mode = 'title' | 'play' | 'over';
let mode: Mode = 'title';
const player = { x: 0, y: 0, vx: 0, vy: 0, crank: 0, invuln: 0, wobble: 0 };
let things: Thing[] = [];
let particles: Particle[] = [];
let ripples: Ripple[] = [];
let clouds: { x: number; y: number; s: number }[] = [];
let elapsed = 0;
let distance = 0;
let bonus = 0;
let lives = 3;
let spawnTimer = 0;
let decoTimer = 0;
let scroll = 0; // seconds of animation
export {};
let best = 0;
try {
  best = Number(localStorage.getItem('pelican-best') ?? '0') || 0;
} catch {
  best = 0;
}

function speed(): number {
  return Math.min(640, 230 + elapsed * 7) * U;
}

function resetWorld(): void {
  player.x = W * 0.25;
  player.y = (laneTop() + laneBot()) / 2;
  player.vx = 0;
  player.vy = 0;
  player.invuln = 0;
  things = [];
  particles = [];
  elapsed = 0;
  distance = 0;
  bonus = 0;
  lives = 3;
  spawnTimer = 0.8;
  ripples = [];
  for (let i = 0; i < 140; i++) {
    ripples.push({ x: rand(0, W), y: rand(horizon() + 2, H), len: rand(10, 40) });
  }
  clouds = [];
  for (let i = 0; i < 6; i++) clouds.push({ x: rand(0, W), y: rand(H * 0.05, H * 0.24), s: rand(0.6, 1.4) });
  for (let i = 0; i < 5; i++) spawnDeco(rand(0, W));
}

// ---------- spawning ----------
const hazards: Kind[] = ['rock', 'reeds', 'duck', 'swan', 'gull', 'fish'];
function spawnHazard(): void {
  let kind = pick(hazards);
  if (elapsed < 6 && (kind === 'gull' || kind === 'fish')) kind = pick(['rock', 'reeds', 'duck'] as const);
  const y = rand(laneTop(), laneBot());
  const s = scaleAt(y);
  things.push({
    kind,
    x: W + 140 * s + 60,
    y,
    t: 0,
    phase: rand(0, Math.PI * 2),
    seed: Math.random(),
    hit: false,
    passed: false,
    alt: kind === 'gull' ? 160 : 0,
  });
  // A wall of reeds or rocks now and then, with a gap.
  if ((kind === 'reeds' || kind === 'rock') && elapsed > 20 && Math.random() < 0.35) {
    const gapY = rand(laneTop(), laneBot());
    const step = (laneBot() - laneTop()) / 6;
    for (let yy = laneTop(); yy <= laneBot(); yy += step) {
      if (Math.abs(yy - gapY) < step * 1.3 || Math.abs(yy - y) < step * 0.6) continue;
      things.push({
        kind,
        x: W + 140 * scaleAt(yy) + 60 + rand(-10, 10),
        y: yy,
        t: 0,
        phase: rand(0, 6),
        seed: Math.random(),
        hit: false,
        passed: false,
        alt: 0,
      });
    }
  }
  // Something to scoop up.
  if (Math.random() < 0.3) {
    const cy = rand(laneTop(), laneBot());
    things.push({
      kind: 'crumb',
      x: W + 200 + rand(0, 200),
      y: cy,
      t: 0,
      phase: rand(0, 6),
      seed: Math.random(),
      hit: false,
      passed: false,
      alt: 0,
    });
  }
}
function spawnDeco(x: number): void {
  things.push({
    kind: 'lily',
    x,
    y: rand(horizon() + 6, H),
    t: 0,
    phase: rand(0, 6),
    seed: Math.random(),
    hit: false,
    passed: false,
    alt: 0,
  });
}

// ---------- input ----------
const keys = new Set<string>();
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  keys.add(e.key.toLowerCase());
  if (e.key.toLowerCase() === 'm') {
    muted = !muted;
    return;
  }
  if (mode !== 'play' && (e.key === ' ' || e.key === 'Enter')) start();
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

let pointer: { x: number; y: number } | null = null;
canvas.addEventListener('pointerdown', (e) => {
  if (mode !== 'play') {
    start();
    return;
  }
  pointer = { x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (pointer !== null) pointer = { x: e.clientX, y: e.clientY };
});
const endPointer = (): void => {
  pointer = null;
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
overlay.addEventListener('click', () => {
  if (mode !== 'play') start();
});

function start(): void {
  ensureAudio();
  resetWorld();
  mode = 'play';
  overlay.classList.add('hidden');
  honk();
}

// ---------- update ----------
function hitbox(k: Kind): [number, number] {
  switch (k) {
    case 'rock':
      return [38, 16];
    case 'reeds':
      return [26, 14];
    case 'duck':
      return [28, 11];
    case 'swan':
      return [40, 13];
    case 'gull':
      return [30, 12];
    case 'fish':
      return [34, 12];
    case 'crumb':
      return [26, 16];
    case 'lily':
      return [0, 0];
  }
}

function fishHeight(o: Thing): number {
  // Swims under for a while, then leaps.
  const period = 2.6;
  const c = ((o.t + o.phase) % period) / period;
  if (c < 0.6) return 0;
  const k = (c - 0.6) / 0.4;
  return Math.sin(k * Math.PI) * 120;
}
function gullAlt(o: Thing): number {
  return 18 + 140 * Math.pow(Math.cos(o.t * 1.2 + o.phase) * 0.5 + 0.5, 1.5);
}

function splash(x: number, y: number, n: number, color = 'rgba(220,240,255,0.95)'): void {
  const s = scaleAt(y);
  for (let i = 0; i < n; i++) {
    particles.push({
      x,
      y: y + rand(-4, 4) * s,
      z: 0,
      vx: rand(-140, 140) * s,
      vz: rand(120, 340) * s,
      life: 0,
      max: rand(0.5, 1),
      r: rand(2, 5) * s,
      color,
    });
  }
}

function update(dt: number): void {
  scroll += dt;
  const sp = mode === 'play' ? speed() : 140 * U;
  if (mode === 'play') {
    elapsed += dt;
    distance += (sp / U) * dt * 0.05;
  }

  // ripples and clouds
  for (const r of ripples) {
    r.x -= sp * (scaleAt(r.y) / U) * dt;
    if (r.x < -60) {
      r.x = W + rand(0, 80);
      r.y = rand(horizon() + 2, H);
    }
  }
  for (const c of clouds) {
    c.x -= 8 * c.s * dt * U;
    if (c.x < -200 * U) c.x = W + 200 * U;
  }

  // player
  if (mode === 'play') {
    let ax = 0;
    let ay = 0;
    if (keys.has('arrowup') || keys.has('w')) ay -= 1;
    if (keys.has('arrowdown') || keys.has('s')) ay += 1;
    if (keys.has('arrowleft') || keys.has('a')) ax -= 1;
    if (keys.has('arrowright') || keys.has('d')) ax += 1;
    const acc = 2600 * U;
    if (pointer !== null) {
      const dx = pointer.x - player.x;
      const dy = pointer.y - player.y;
      ax = Math.max(-1, Math.min(1, dx / (90 * U)));
      ay = Math.max(-1, Math.min(1, dy / (40 * U)));
    }
    player.vx += ax * acc * dt;
    player.vy += ay * acc * 0.55 * dt;
    player.vx *= Math.pow(0.02, dt);
    player.vy *= Math.pow(0.012, dt);
    player.x += player.vx * dt;
    player.y += player.vy * dt;
    const minX = 70 * U;
    const maxX = W * 0.62;
    if (player.x < minX) {
      player.x = minX;
      player.vx = 0;
    }
    if (player.x > maxX) {
      player.x = maxX;
      player.vx = 0;
    }
    if (player.y < laneTop()) {
      player.y = laneTop();
      player.vy = 0;
    }
    if (player.y > laneBot()) {
      player.y = laneBot();
      player.vy = 0;
    }
    player.invuln = Math.max(0, player.invuln - dt);
  } else if (mode === 'title') {
    player.x = W * 0.3;
    player.y = (laneTop() + laneBot()) / 2 + Math.sin(scroll * 0.7) * (laneBot() - laneTop()) * 0.25;
  }
  player.crank += dt * (sp / U) * 0.03;
  player.wobble = Math.max(0, player.wobble - dt);

  // wake
  if (mode !== 'over' && Math.random() < dt * 30) {
    const s = scaleAt(player.y);
    particles.push({
      x: player.x - 70 * s,
      y: player.y + rand(-6, 6) * s,
      z: 0,
      vx: -rand(40, 90) * s,
      vz: rand(30, 90) * s,
      life: 0,
      max: rand(0.3, 0.6),
      r: rand(1.5, 3.5) * s,
      color: 'rgba(235,248,255,0.9)',
    });
  }

  // spawning
  if (mode === 'play') {
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnHazard();
      spawnTimer = Math.max(0.32, 1.05 - elapsed * 0.011) * rand(0.7, 1.3);
    }
  }
  decoTimer -= dt;
  if (decoTimer <= 0) {
    spawnDeco(W + 80);
    decoTimer = rand(0.5, 1.6);
  }

  // things
  const ps = scaleAt(player.y);
  for (const o of things) {
    o.t += dt;
    const s = scaleAt(o.y);
    let vx = sp * (s / U);
    if (o.kind === 'duck' || o.kind === 'swan') vx += 25 * s * Math.sin(o.t * 0.8 + o.phase);
    if (o.kind === 'fish') vx += 40 * s;
    o.x -= vx * dt;
    if (o.kind === 'gull') {
      // Gulls drift toward the pelican's line and dive at it.
      o.y += Math.sign(player.y - o.y) * Math.min(Math.abs(player.y - o.y), 50 * U * dt);
      o.alt = gullAlt(o);
    }
    if (o.kind === 'fish') {
      const h = fishHeight(o);
      if (h > 0 && o.alt === 0) splash(o.x, o.y, 6);
      if (h === 0 && o.alt > 0) splash(o.x - 20 * s, o.y, 6);
      o.alt = h;
    }

    if (mode !== 'play' || o.hit || o.kind === 'lily') continue;
    const [rx, ry] = hitbox(o.kind);
    const dx = Math.abs(o.x - player.x);
    const dy = Math.abs(o.y - player.y);
    const reachX = rx * s + 46 * ps;
    const reachY = ry * s + 12 * ps;
    let solid = dx < reachX && dy < reachY;
    if (o.kind === 'fish' && o.alt < 20) solid = false;
    if (o.kind === 'gull' && o.alt > 75) solid = false;
    if (solid) {
      o.hit = true;
      if (o.kind === 'crumb') {
        bonus += 50;
        ding();
        splash(o.x, o.y, 8, 'rgba(255,214,120,0.95)');
        continue;
      }
      if (player.invuln > 0) continue;
      lives -= 1;
      player.invuln = 1.6;
      player.wobble = 0.6;
      player.vx = -500 * U;
      splash(player.x, player.y, 26);
      splashSound();
      honk();
      if (lives <= 0) gameOver();
    } else if (!o.passed && o.x < player.x - reachX && o.kind !== 'crumb') {
      o.passed = true;
      if (dy < reachY * 1.8 && dy >= reachY) bonus += 5; // near miss
    }
  }
  things = things.filter((o) => o.x > -300 && !(o.kind === 'crumb' && o.hit));

  for (const p of particles) {
    p.life += dt;
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    p.vz -= 900 * scaleAt(p.y) * dt;
    if (p.z < 0) p.life = p.max;
  }
  particles = particles.filter((p) => p.life < p.max);
}

function score(): number {
  return Math.floor(distance + bonus);
}

function gameOver(): void {
  mode = 'over';
  player.invuln = 0;
  const sc = score();
  const isBest = sc > best;
  if (isBest) {
    best = sc;
    try {
      localStorage.setItem('pelican-best', String(best));
    } catch {
      /* no storage */
    }
  }
  overlay.innerHTML = `
    <div class="card">
      <h1>Splash!</h1>
      <p class="big">${sc} m</p>
      <p>${isBest ? 'A new lake record.' : `Best: ${best} m`}</p>
      <button type="button">Pedal again</button>
      <p class="small">Space, Enter or tap</p>
    </div>`;
  overlay.classList.remove('hidden');
}

function showTitle(): void {
  overlay.innerHTML = `
    <div class="card">
      <h1>Pelican on a bike</h1>
      <p>The pelican pedals its water bike across the lake. Steer around rocks, reeds, ducks, swans, diving gulls and
      leaping pike. Scoop up the golden bread for a bonus.</p>
      <p class="keys"><b>Arrows</b> or <b>WASD</b> to steer · <b>drag</b> on a phone · <b>M</b> mutes</p>
      <button type="button">Start pedalling</button>
    </div>`;
  overlay.classList.remove('hidden');
}

// ---------- drawing ----------
function drawBackground(): void {
  const hz = horizon();
  const sky = ctx.createLinearGradient(0, 0, 0, hz);
  sky.addColorStop(0, '#7fb6e6');
  sky.addColorStop(0.7, '#f6d6b0');
  sky.addColorStop(1, '#ffc48c');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, hz + 1);

  // sun
  const sunX = W * 0.78;
  const sunY = hz * 0.62;
  const glow = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, 140 * U);
  glow.addColorStop(0, 'rgba(255,240,200,0.95)');
  glow.addColorStop(0.25, 'rgba(255,210,140,0.8)');
  glow.addColorStop(1, 'rgba(255,200,140,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sunX - 160 * U, sunY - 160 * U, 320 * U, 320 * U);
  ctx.fillStyle = '#fff3d6';
  ctx.beginPath();
  ctx.arc(sunX, sunY, 32 * U, 0, Math.PI * 2);
  ctx.fill();

  // clouds
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (const c of clouds) {
    const r = 22 * c.s * U;
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, r * 2.4, r * 0.8, 0, 0, Math.PI * 2);
    ctx.ellipse(c.x - r, c.y - r * 0.4, r, r * 0.8, 0, 0, Math.PI * 2);
    ctx.ellipse(c.x + r * 0.6, c.y - r * 0.6, r * 1.2, r, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // mountains
  ctx.fillStyle = '#9aa7c4';
  ctx.beginPath();
  ctx.moveTo(0, hz);
  for (let x = 0; x <= W + 40; x += 40) {
    const xx = x + ((scroll * 3 * U) % 40);
    const h = 70 + 50 * Math.sin(xx * 0.004 + 1) + 30 * Math.sin(xx * 0.011);
    ctx.lineTo(x, hz - h * U * 0.9);
  }
  ctx.lineTo(W, hz);
  ctx.fill();

  // tree line
  const off = (scroll * 12 * U) % (28 * U);
  ctx.fillStyle = '#3f6b4f';
  ctx.beginPath();
  ctx.moveTo(0, hz + 2);
  for (let i = -1; i * 28 * U < W + 60; i++) {
    const x = i * 28 * U - off;
    const n = Math.sin((i + Math.floor((scroll * 12 * U) / (28 * U))) * 12.9898) * 43758.5453;
    const h = (18 + (n - Math.floor(n)) * 22) * U;
    ctx.lineTo(x, hz - h * 0.4);
    ctx.lineTo(x + 14 * U, hz - h);
    ctx.lineTo(x + 28 * U, hz - h * 0.4);
  }
  ctx.lineTo(W, hz + 2);
  ctx.fill();

  // water
  const water = ctx.createLinearGradient(0, hz, 0, H);
  water.addColorStop(0, '#a9cfe0');
  water.addColorStop(0.15, '#6fa9c8');
  water.addColorStop(1, '#1f5f86');
  ctx.fillStyle = water;
  ctx.fillRect(0, hz, W, H - hz);
  // sun glitter
  ctx.fillStyle = 'rgba(255,230,180,0.35)';
  for (let i = 0; i < 18; i++) {
    const y = hz + 4 + i * i * 1.6 * U;
    if (y > H) break;
    const w = (10 + i * 3) * U * (0.6 + 0.4 * Math.sin(scroll * 3 + i));
    ctx.fillRect(sunX - w / 2 + Math.sin(scroll * 2 + i * 1.7) * 6, y, w, 2);
  }
  ctx.fillStyle = 'rgba(30,60,80,0.15)';
  ctx.fillRect(0, hz, W, 3);

  // ripple lines
  ctx.strokeStyle = 'rgba(255,255,255,0.32)';
  ctx.lineCap = 'round';
  for (const r of ripples) {
    const s = scaleAt(r.y);
    ctx.lineWidth = Math.max(0.8, 1.8 * s);
    ctx.beginPath();
    ctx.moveTo(r.x, r.y);
    ctx.quadraticCurveTo(r.x + (r.len * s) / 2, r.y - 2 * s, r.x + r.len * s, r.y);
    ctx.stroke();
  }
}

function drawReflectionShadow(w: number, a = 0.22): void {
  ctx.fillStyle = `rgba(10,40,60,${a})`;
  ctx.beginPath();
  ctx.ellipse(0, 4, w, w * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawPelican(): void {
  const s = scaleAt(player.y);
  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.scale(s, s);
  if (player.invuln > 0 && Math.floor(player.invuln * 10) % 2 === 0) ctx.globalAlpha = 0.45;
  const bob = Math.sin(scroll * 7) * 1.5;
  const tilt = player.wobble > 0 ? Math.sin(player.wobble * 30) * 0.12 : player.vy * 0.00025 / U;
  drawReflectionShadow(78);
  ctx.rotate(tilt);
  ctx.translate(0, bob);

  // pontoon
  ctx.fillStyle = '#e4572e';
  roundRect(-78, -10, 156, 16, 8);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillRect(-64, -5, 128, 3);
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.fillRect(-74, 2, 148, 4);

  // paddle wheels
  const ang = player.crank;
  for (const cx of [-42, 44]) {
    ctx.save();
    ctx.translate(cx, -30);
    ctx.strokeStyle = '#263238';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#78909c';
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const a = ang + (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * 22, Math.sin(a) * 22);
      ctx.stroke();
      ctx.fillStyle = '#ffb300';
      ctx.fillRect(Math.cos(a) * 22 - 3, Math.sin(a) * 22 - 3, 6, 6);
    }
    ctx.fillStyle = '#263238';
    ctx.beginPath();
    ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  // frame
  ctx.strokeStyle = '#1e88e5';
  ctx.lineWidth = 4.5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-42, -30);
  ctx.lineTo(-2, -32);
  ctx.lineTo(-14, -68);
  ctx.lineTo(-42, -30);
  ctx.moveTo(-14, -68);
  ctx.lineTo(30, -66);
  ctx.lineTo(44, -30);
  ctx.moveTo(-2, -32);
  ctx.lineTo(30, -66);
  ctx.stroke();
  // fork to pontoon
  ctx.strokeStyle = '#90a4ae';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-42, -30);
  ctx.lineTo(-48, -10);
  ctx.moveTo(44, -30);
  ctx.lineTo(50, -10);
  ctx.stroke();
  // handlebar
  ctx.strokeStyle = '#263238';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(30, -66);
  ctx.lineTo(34, -80);
  ctx.lineTo(26, -84);
  ctx.stroke();
  // saddle
  ctx.fillStyle = '#3e2723';
  roundRect(-26, -74, 24, 7, 3);
  ctx.fill();

  // far leg
  const pedal = (k: number): [number, number] => [-2 + Math.cos(ang * 1.4 + k) * 11, -32 + Math.sin(ang * 1.4 + k) * 11];
  drawLeg(pedal(Math.PI), '#d9822b');

  // tail
  ctx.fillStyle = '#d7dde3';
  ctx.beginPath();
  ctx.moveTo(-40, -92);
  ctx.lineTo(-62, -100);
  ctx.lineTo(-58, -86);
  ctx.closePath();
  ctx.fill();
  // body
  ctx.fillStyle = '#fbfbf8';
  ctx.beginPath();
  ctx.ellipse(-12, -92, 34, 22, -0.15, 0, Math.PI * 2);
  ctx.fill();
  // wing reaching to the handlebar
  ctx.fillStyle = '#cfd6dd';
  ctx.beginPath();
  ctx.moveTo(-36, -100);
  ctx.quadraticCurveTo(-4, -118, 12, -98);
  ctx.quadraticCurveTo(22, -88, 28, -84);
  ctx.quadraticCurveTo(10, -84, -2, -86);
  ctx.quadraticCurveTo(-24, -84, -36, -100);
  ctx.fill();
  ctx.fillStyle = '#37474f';
  ctx.beginPath();
  ctx.moveTo(-34, -99);
  ctx.quadraticCurveTo(-30, -92, -20, -90);
  ctx.lineTo(-30, -96);
  ctx.fill();

  // neck
  ctx.strokeStyle = '#fbfbf8';
  ctx.lineWidth = 13;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(10, -104);
  ctx.quadraticCurveTo(26, -118, 14, -136);
  ctx.stroke();
  // head
  ctx.fillStyle = '#fbfbf8';
  ctx.beginPath();
  ctx.arc(18, -142, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffe28a';
  ctx.beginPath();
  ctx.ellipse(12, -152, 9, 4, -0.4, 0, Math.PI * 2);
  ctx.fill();
  // pouch and bill
  const gulp = mode === 'over' ? 6 : 0;
  ctx.fillStyle = '#f2a65a';
  ctx.beginPath();
  ctx.moveTo(24, -138);
  ctx.quadraticCurveTo(52, -112 + gulp, 84, -134);
  ctx.lineTo(82, -140);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#f7c948';
  ctx.beginPath();
  ctx.moveTo(24, -146);
  ctx.lineTo(88, -140);
  ctx.quadraticCurveTo(92, -137, 86, -135);
  ctx.lineTo(24, -138);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#e4572e';
  ctx.beginPath();
  ctx.arc(87, -137, 3, 0, Math.PI * 2);
  ctx.fill();
  // eye
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(21, -145, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1b1b1b';
  ctx.beginPath();
  ctx.arc(22, -145, 2.2, 0, Math.PI * 2);
  ctx.fill();
  if (player.wobble > 0 || mode === 'over') {
    ctx.strokeStyle = '#1b1b1b';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(17, -149);
    ctx.lineTo(26, -141);
    ctx.moveTo(26, -149);
    ctx.lineTo(17, -141);
    ctx.stroke();
  }

  // near leg
  drawLeg(pedal(0), '#f08a24');
  // crank
  ctx.strokeStyle = '#455a64';
  ctx.lineWidth = 3;
  ctx.beginPath();
  const [p1x, p1y] = pedal(0);
  const [p2x, p2y] = pedal(Math.PI);
  ctx.moveTo(p1x, p1y);
  ctx.lineTo(p2x, p2y);
  ctx.stroke();

  ctx.restore();
}

function drawLeg([px, py]: [number, number], color: string): void {
  const hipX = -10;
  const hipY = -78;
  // knee sits forward and up, between hip and pedal
  const mx = (hipX + px) / 2 + 12;
  const my = (hipY + py) / 2 - 4;
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(hipX, hipY);
  ctx.lineTo(mx, my);
  ctx.lineTo(px, py);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(px - 4, py);
  ctx.lineTo(px + 10, py - 3);
  ctx.lineTo(px + 10, py + 4);
  ctx.closePath();
  ctx.fill();
}

function roundRect(x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function waterRing(w: number, t: number): void {
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 2;
  const k = (t * 0.8) % 1;
  ctx.globalAlpha = 1 - k;
  ctx.beginPath();
  ctx.ellipse(0, 2, w * (1 + k * 0.6), w * 0.18 * (1 + k * 0.6), 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function drawThing(o: Thing): void {
  const s = scaleAt(o.y);
  ctx.save();
  ctx.translate(o.x, o.y);
  ctx.scale(s, s);
  switch (o.kind) {
    case 'lily': {
      ctx.fillStyle = '#4f8f4a';
      ctx.beginPath();
      ctx.ellipse(0, 0, 22, 6, 0, 0.3, Math.PI * 2 - 0.1);
      ctx.lineTo(0, 0);
      ctx.fill();
      if (o.seed > 0.6) {
        ctx.fillStyle = '#ffd1e3';
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          ctx.ellipse(Math.cos(a) * 4, -5 + Math.sin(a) * 1.5, 5, 2.5, a, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.fillStyle = '#ffd54f';
        ctx.beginPath();
        ctx.arc(0, -6, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'rock': {
      drawReflectionShadow(46);
      waterRing(44, o.t + o.phase);
      const g = ctx.createLinearGradient(0, -50, 0, 6);
      g.addColorStop(0, '#9e9e9e');
      g.addColorStop(1, '#4e4e4e');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-44, 4);
      ctx.lineTo(-38, -18);
      ctx.lineTo(-20, -40 - o.seed * 12);
      ctx.lineTo(4, -48);
      ctx.lineTo(26, -30);
      ctx.lineTo(42, -12);
      ctx.lineTo(46, 4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.beginPath();
      ctx.moveTo(-18, -38);
      ctx.lineTo(4, -46);
      ctx.lineTo(0, -30);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#6d8b3a';
      ctx.beginPath();
      ctx.ellipse(10, -44, 12, 4, 0.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'reeds': {
      drawReflectionShadow(32, 0.15);
      const sway = Math.sin(scroll * 2 + o.phase) * 0.08;
      for (let i = 0; i < 9; i++) {
        const x = -24 + i * 6 + Math.sin(i * 3.1 + o.seed * 9) * 3;
        const h = 60 + ((i * 37 + o.seed * 100) % 40);
        ctx.strokeStyle = i % 2 ? '#5d8c3a' : '#79a548';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x, 2);
        ctx.quadraticCurveTo(x + sway * h * 0.5, -h * 0.6, x + sway * h, -h);
        ctx.stroke();
        if (i % 3 === 1) {
          ctx.fillStyle = '#6d4c2f';
          ctx.beginPath();
          ctx.ellipse(x + sway * h * 0.9, -h * 0.85, 3.5, 9, sway, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case 'duck': {
      const bob = Math.sin(o.t * 4 + o.phase) * 1.5;
      drawReflectionShadow(30);
      waterRing(30, o.t + o.phase);
      ctx.translate(0, bob);
      ctx.scale(-1, 1); // faces the pelican
      ctx.fillStyle = '#8d6e63';
      ctx.beginPath();
      ctx.ellipse(0, -10, 26, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5d4037';
      ctx.beginPath();
      ctx.ellipse(-4, -12, 14, 7, -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2e7d32';
      ctx.beginPath();
      ctx.arc(20, -26, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillRect(14, -19, 10, 3);
      ctx.fillStyle = '#ffb300';
      ctx.beginPath();
      ctx.ellipse(32, -25, 8, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.arc(23, -28, 1.8, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'swan': {
      const bob = Math.sin(o.t * 3 + o.phase) * 1.5;
      drawReflectionShadow(42);
      waterRing(42, o.t + o.phase);
      ctx.translate(0, bob);
      ctx.scale(-1, 1);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(-40, -10);
      ctx.quadraticCurveTo(-46, -36, -20, -26);
      ctx.quadraticCurveTo(10, -30, 26, -12);
      ctx.quadraticCurveTo(0, 4, -40, -10);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(20, -14);
      ctx.quadraticCurveTo(34, -40, 22, -56);
      ctx.quadraticCurveTo(16, -66, 26, -70);
      ctx.stroke();
      ctx.fillStyle = '#ef6c00';
      ctx.beginPath();
      ctx.moveTo(28, -73);
      ctx.lineTo(42, -66);
      ctx.lineTo(28, -66);
      ctx.fill();
      ctx.fillStyle = '#212121';
      ctx.beginPath();
      ctx.arc(28, -70, 2, 0, Math.PI * 2);
      ctx.fill();
      // angry brow
      ctx.strokeStyle = '#212121';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(24, -75);
      ctx.lineTo(31, -72);
      ctx.stroke();
      break;
    }
    case 'gull': {
      // shadow on the water shows the line it flies along
      const a = o.alt;
      ctx.fillStyle = `rgba(10,40,60,${0.12 + 0.25 * (1 - Math.min(1, a / 160))})`;
      ctx.beginPath();
      ctx.ellipse(0, 4, 26, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.translate(0, -a - 30);
      const flap = Math.sin(o.t * 12 + o.phase) * 0.6;
      ctx.scale(-1, 1);
      ctx.fillStyle = '#eceff1';
      ctx.beginPath();
      ctx.ellipse(0, 0, 18, 7, 0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#b0bec5';
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.scale(1, side);
        ctx.rotate(-flap * side);
        ctx.beginPath();
        ctx.moveTo(-6, 0);
        ctx.quadraticCurveTo(-4, -26, 10, -34);
        ctx.quadraticCurveTo(6, -14, 8, 0);
        ctx.fill();
        ctx.fillStyle = '#37474f';
        ctx.beginPath();
        ctx.moveTo(10, -34);
        ctx.lineTo(4, -28);
        ctx.lineTo(9, -26);
        ctx.fill();
        ctx.fillStyle = '#b0bec5';
        ctx.restore();
      }
      ctx.fillStyle = '#eceff1';
      ctx.beginPath();
      ctx.arc(16, -4, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fbc02d';
      ctx.beginPath();
      ctx.moveTo(21, -5);
      ctx.lineTo(30, -2);
      ctx.lineTo(21, -1);
      ctx.fill();
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.arc(18, -6, 1.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'fish': {
      const h = o.alt;
      if (h <= 0) {
        // dark shape under the surface and a warning ring
        ctx.fillStyle = 'rgba(15,45,40,0.35)';
        ctx.beginPath();
        ctx.ellipse(0, 3, 32, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        waterRing(30, o.t * 1.6 + o.phase);
        break;
      }
      ctx.fillStyle = 'rgba(10,40,60,0.2)';
      ctx.beginPath();
      ctx.ellipse(0, 4, 28, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      // arc: rises nose-up, falls nose-down
      const period = 2.6;
      const c = ((o.t + o.phase) % period) / period;
      const k = Math.max(0, (c - 0.6) / 0.4);
      ctx.translate(0, -h);
      ctx.rotate(-(0.5 - k) * 1.6);
      ctx.scale(-1, 1);
      const g = ctx.createLinearGradient(0, -14, 0, 14);
      g.addColorStop(0, '#3f6e3a');
      g.addColorStop(1, '#c8d98a');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(40, 0);
      ctx.quadraticCurveTo(20, -16, -24, -8);
      ctx.lineTo(-42, -18);
      ctx.lineTo(-36, 0);
      ctx.lineTo(-42, 18);
      ctx.lineTo(-24, 8);
      ctx.quadraticCurveTo(20, 16, 40, 0);
      ctx.fill();
      ctx.fillStyle = 'rgba(240,250,200,0.6)';
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.ellipse(-14 + i * 8, -3 + (i % 2) * 5, 2.5, 1.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // jaw full of teeth
      ctx.fillStyle = '#7a2e2e';
      ctx.beginPath();
      ctx.moveTo(40, 0);
      ctx.lineTo(24, 2);
      ctx.lineTo(36, 6);
      ctx.fill();
      ctx.fillStyle = '#fff';
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(26 + i * 4, 2);
        ctx.lineTo(28 + i * 4, 5);
        ctx.lineTo(30 + i * 4, 2);
        ctx.fill();
      }
      ctx.fillStyle = '#ffeb3b';
      ctx.beginPath();
      ctx.arc(28, -5, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.arc(29, -5, 1.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'crumb': {
      const bob = Math.sin(o.t * 4 + o.phase) * 2;
      ctx.translate(0, bob);
      const glow = ctx.createRadialGradient(0, -6, 0, 0, -6, 26);
      glow.addColorStop(0, 'rgba(255,230,130,0.8)');
      glow.addColorStop(1, 'rgba(255,230,130,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, -6, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e0a84b';
      roundRect(-11, -14, 22, 14, 5);
      ctx.fill();
      ctx.fillStyle = '#f6dca0';
      roundRect(-7, -11, 14, 8, 3);
      ctx.fill();
      break;
    }
  }
  ctx.restore();
}

function drawParticles(): void {
  for (const p of particles) {
    ctx.globalAlpha = 1 - p.life / p.max;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y - p.z, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawHud(): void {
  if (mode === 'title') {
    hud.textContent = '';
    return;
  }
  const hearts = '♥'.repeat(Math.max(0, lives)) + '♡'.repeat(Math.max(0, 3 - lives));
  hud.innerHTML = `<span class="hearts">${hearts}</span><span>${score()} m</span><span class="best">best ${Math.max(best, score())} m</span>${muted ? '<span>🔇</span>' : ''}`;
}

function draw(): void {
  ctx.clearRect(0, 0, W, H);
  drawBackground();
  const list: { y: number; d: () => void }[] = things.map((o) => ({ y: o.kind === 'lily' ? o.y - 1000 : o.y, d: () => drawThing(o) }));
  list.push({ y: player.y, d: drawPelican });
  list.sort((a, b) => a.y - b.y);
  for (const it of list) it.d();
  drawParticles();
  drawHud();
}

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}

resetWorld();
showTitle();
requestAnimationFrame(frame);
