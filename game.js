'use strict';
/* Neon Strike — a 2.5D raycasting FPS. Pure HTML/CSS/JS, no libraries, no assets. */
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = canvas.width, H = canvas.height;
const overlay = document.getElementById('overlay');
const endOverlay = document.getElementById('endOverlay');
const pauseOverlay = document.getElementById('pauseOverlay');

// 1..4 = wall colours, 0 = empty. One polished arena level.
const MAP = [
  '1111111111111111',
  '1000000000000001',
  '1011100110011101',
  '1010000000000101',
  '1000022200220001',
  '1010020000200101',
  '1010020330200101',
  '1000000330000001',
  '1000000000000001',
  '1010044004400101',
  '1010040000400101',
  '1000000000000001',
  '1011100110011101',
  '1000000000000001',
  '1000000000000001',
  '1111111111111111',
].map(r => r.split('').map(Number));
const MW = MAP[0].length, MH = MAP.length;
const WALL_COLORS = { 1: [0, 150, 190], 2: [120, 70, 200], 3: [200, 120, 30], 4: [30, 170, 120] };
const FOV = Math.PI / 3;

const demoMode = new URLSearchParams(location.search).has('demo'); // ?demo=1 autostarts without pointer lock (for screenshots/demo)
let state = 'menu'; // menu | playing | paused | over | won
let player, enemies, pickups, keys = {}, lastTime = 0, shake = 0, flash = 0, hitmark = 0, hurtFlash = 0, banner = '', bannerT = 0;
let audioCtx = null;

function resetGame() {
  player = { x: 8.5, y: 13.5, angle: -Math.PI / 2, health: 100, ammo: 12, reserve: 60, reloading: 0, score: 0, kills: 0, wave: 0, fireCd: 0 };
  enemies = []; pickups = [];
  spawnWave(1);
}
function freeSpot(minDist) {
  for (let i = 0; i < 200; i++) {
    const x = 1.5 + Math.random() * (MW - 3), y = 1.5 + Math.random() * (MH - 3);
    if (MAP[Math.floor(y)][Math.floor(x)] === 0 && Math.hypot(x - player.x, y - player.y) > minDist) return { x, y };
  }
  return { x: 2.5, y: 2.5 };
}
function spawnWave(n) {
  player.wave = n;
  const count = 3 + n * 2; // wave1=5, wave2=7, wave3=9
  for (let i = 0; i < count; i++) {
    const s = freeSpot(6);
    enemies.push({ x: s.x, y: s.y, hp: 30 + n * 20, maxHp: 30 + n * 20, speed: 0.55 + n * 0.14 + Math.random() * 0.15, attackCd: 0, hitT: 0, bob: Math.random() * 6 });
  }
  // one health + one ammo pickup each wave
  pickups.push({ ...freeSpot(2), type: 'health' }, { ...freeSpot(2), type: 'ammo' });
  banner = 'WAVE ' + n; bannerT = 2.2;
}
function isWall(x, y) {
  const mx = Math.floor(x), my = Math.floor(y);
  if (mx < 0 || my < 0 || mx >= MW || my >= MH) return true;
  return MAP[my][mx] > 0;
}
function moveActor(a, dx, dy, radius) {
  if (!isWall(a.x + dx + Math.sign(dx) * radius, a.y)) a.x += dx;
  if (!isWall(a.x, a.y + dy + Math.sign(dy) * radius)) a.y += dy;
}
// Line of sight: sample along the segment.
function hasLOS(x1, y1, x2, y2) {
  const d = Math.hypot(x2 - x1, y2 - y1), steps = Math.ceil(d * 8);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (isWall(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)) return false;
  }
  return true;
}


// BFS on the arena grid so drones route around walls toward the player.
function nextWaypoint(en) {
  const sx = Math.floor(en.x), sy = Math.floor(en.y);
  const tx = Math.floor(player.x), ty = Math.floor(player.y);
  if (sx === tx && sy === ty) return { x: player.x, y: player.y };
  const prev = new Map([[sy * MW + sx, -1]]);
  const queue = [[sx, sy]];
  while (queue.length) {
    const [cx, cy] = queue.shift();
    if (cx === tx && cy === ty) break;
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = cx + dx, ny = cy + dy, k = ny * MW + nx;
      if (nx < 0 || ny < 0 || nx >= MW || ny >= MH || MAP[ny][nx] > 0 || prev.has(k)) continue;
      prev.set(k, cy * MW + cx); queue.push([nx, ny]);
    }
  }
  let k = ty * MW + tx;
  if (!prev.has(k)) return { x: player.x, y: player.y };
  while (prev.get(k) !== -1 && prev.get(k) !== sy * MW + sx) k = prev.get(k);
  return { x: (k % MW) + 0.5, y: Math.floor(k / MW) + 0.5 };
}

/* ---------- sound (WebAudio, generated — no files) ---------- */
function beep(freq, dur, type, vol, slideTo) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, audioCtx.currentTime);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, audioCtx.currentTime + dur);
    g.gain.setValueAtTime(vol, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    o.connect(g).connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + dur);
  } catch (e) { /* sound is optional */ }
}
const sShoot = () => beep(720, 0.12, 'square', 0.08, 90);
const sHit = () => beep(220, 0.08, 'sawtooth', 0.07, 140);
const sKill = () => beep(520, 0.28, 'triangle', 0.12, 60);
const sHurt = () => beep(130, 0.2, 'sawtooth', 0.12, 70);
const sPickup = () => beep(660, 0.15, 'sine', 0.1, 990);

/* ---------- input ---------- */
document.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (e.code === 'KeyR') startReload();
  if (e.code === 'KeyP' && (state === 'playing' || state === 'paused')) togglePause();
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
});
document.addEventListener('keyup', e => { keys[e.code] = false; });
document.addEventListener('mousemove', e => {
  if (state === 'playing' && (document.pointerLockElement === canvas || demoMode)) player.angle += e.movementX * 0.0022;
});
canvas.addEventListener('mousedown', () => { if (state === 'playing' && (document.pointerLockElement === canvas || demoMode)) shoot(); });
document.addEventListener('pointerlockchange', () => {
  if (state === 'playing' && document.pointerLockElement !== canvas && !isTouch && !demoMode) togglePause(true);
});
const isTouch = matchMedia('(pointer:coarse)').matches;
const touchKeys = {};
document.querySelectorAll('#touch [data-k]').forEach(btn => {
  const k = btn.dataset.k;
  const on = e => { e.preventDefault(); touchKeys[k] = true; };
  const off = e => { e.preventDefault(); touchKeys[k] = false; };
  btn.addEventListener('touchstart', on, { passive: false });
  btn.addEventListener('touchend', off); btn.addEventListener('touchcancel', off);
});
document.getElementById('fireBtn').addEventListener('touchstart', e => { e.preventDefault(); if (state === 'playing') shoot(); }, { passive: false });
document.getElementById('reloadBtn').addEventListener('touchstart', e => { e.preventDefault(); startReload(); }, { passive: false });

function startGame() {
  resetGame();
  state = 'playing';
  overlay.classList.add('hidden'); endOverlay.classList.add('hidden'); pauseOverlay.classList.add('hidden');
  if (!isTouch && !demoMode) canvas.requestPointerLock();
}
function togglePause(force) {
  if (state === 'playing' || force) {
    if (state !== 'playing') return;
    state = 'paused'; pauseOverlay.classList.remove('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
  } else if (state === 'paused') {
    state = 'playing'; pauseOverlay.classList.add('hidden');
    if (!isTouch && !demoMode) canvas.requestPointerLock();
  }
}
document.getElementById('startBtn').addEventListener('click', startGame);
document.getElementById('restartBtn').addEventListener('click', startGame);
document.getElementById('restartBtn2').addEventListener('click', startGame);
document.getElementById('resumeBtn').addEventListener('click', () => togglePause());

function startReload() {
  if (state !== 'playing' || player.reloading > 0 || player.ammo === 12 || player.reserve === 0) return;
  player.reloading = 1.1; beep(300, 0.1, 'square', 0.05, 500);
}
function shoot() {
  if (player.fireCd > 0 || player.reloading > 0) return;
  if (player.ammo === 0) { beep(180, 0.06, 'square', 0.05); startReload(); return; }
  player.ammo--; player.fireCd = 0.16; flash = 0.06; shake = Math.max(shake, 2.5); sShoot();
  // Hitscan: nearest enemy within a small angle of the crosshair, with line of sight.
  let best = null, bestScore = 0.09; // radians tolerance, shrinks with distance below
  for (const en of enemies) {
    const dx = en.x - player.x, dy = en.y - player.y;
    const dist = Math.hypot(dx, dy);
    let diff = Math.atan2(dy, dx) - player.angle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const tol = Math.atan2(0.38, dist); // enemy body radius
    if (Math.abs(diff) < tol && hasLOS(player.x, player.y, en.x, en.y)) {
      const score = Math.abs(diff) + dist * 0.001;
      if (score < bestScore + tol) { best = en; bestScore = score; }
    }
  }
  if (best) {
    best.hp -= 34; best.hitT = 0.15; hitmark = 0.18; sHit();
    if (best.hp <= 0) {
      enemies.splice(enemies.indexOf(best), 1);
      player.kills++; player.score += 100 + player.wave * 25; sKill();
      if (enemies.length === 0) {
        if (player.wave >= 3) endGame(true);
        else { player.score += 250; spawnWave(player.wave + 1); }
      }
    }
  }
}
function endGame(won) {
  state = won ? 'won' : 'over';
  if (document.pointerLockElement) document.exitPointerLock();
  document.getElementById('endTitle').textContent = won ? '🏆 YOU WIN!' : '💀 GAME OVER';
  document.getElementById('endText').textContent = won
    ? 'All 3 waves cleared. The arena is safe — excellent shooting!'
    : 'The drones overwhelmed you on wave ' + player.wave + '. Try again, soldier.';
  document.getElementById('endScore').textContent =
    'Score: ' + player.score + '   •   Kills: ' + player.kills + '   •   Wave: ' + player.wave + '/3';
  endOverlay.classList.remove('hidden');
}

/* ---------- update ---------- */
function update(dt) {
  const sprint = keys['ShiftLeft'] || keys['ShiftRight'];
  const speed = (sprint ? 4.4 : 2.9) * dt;
  const cos = Math.cos(player.angle), sin = Math.sin(player.angle);
  let mx = 0, my = 0;
  if (keys['KeyW'] || keys['ArrowUp'] || touchKeys.forward) { mx += cos; my += sin; }
  if (keys['KeyS'] || keys['ArrowDown'] || touchKeys.back) { mx -= cos; my -= sin; }
  if (keys['KeyA'] || touchKeys.left) { mx += sin; my -= cos; }
  if (keys['KeyD'] || touchKeys.right) { mx -= sin; my += cos; }
  if (keys['ArrowLeft'] || touchKeys.turnL) player.angle -= 2.2 * dt;
  if (keys['ArrowRight'] || touchKeys.turnR) player.angle += 2.2 * dt;
  const len = Math.hypot(mx, my) || 1;
  moveActor(player, (mx / len) * speed * (mx || my ? 1 : 0), (my / len) * speed * (mx || my ? 1 : 0), 0.22);

  player.fireCd = Math.max(0, player.fireCd - dt);
  if (player.reloading > 0) {
    player.reloading -= dt;
    if (player.reloading <= 0) {
      const need = 12 - player.ammo, take = Math.min(need, player.reserve);
      player.ammo += take; player.reserve -= take;
    }
  }
  for (const en of enemies) {
    en.hitT = Math.max(0, en.hitT - dt); en.attackCd -= dt; en.bob += dt * 4;
    const dx = player.x - en.x, dy = player.y - en.y, dist = Math.hypot(dx, dy);
    if (dist > 0.75) {
      // direct chase with line of sight, otherwise BFS route around walls
      const t = hasLOS(en.x, en.y, player.x, player.y) ? player : nextWaypoint(en);
      const tx = t.x - en.x, ty = t.y - en.y, td = Math.hypot(tx, ty) || 1;
      moveActor(en, (tx / td) * en.speed * dt, (ty / td) * en.speed * dt, 0.3);
    } else if (en.attackCd <= 0) {
      en.attackCd = 0.9; player.health -= 9; hurtFlash = 0.35; shake = Math.max(shake, 5); sHurt();
      if (player.health <= 0) { player.health = 0; endGame(false); return; }
    }
  }
  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    if (Math.hypot(p.x - player.x, p.y - player.y) < 0.55) {
      if (p.type === 'health') player.health = Math.min(100, player.health + 40);
      else player.reserve += 36;
      pickups.splice(i, 1); sPickup();
      banner = p.type === 'health' ? '+40 HEALTH' : '+36 AMMO'; bannerT = 1.2;
    }
  }
  shake = Math.max(0, shake - dt * 14); flash = Math.max(0, flash - dt);
  hitmark = Math.max(0, hitmark - dt); hurtFlash = Math.max(0, hurtFlash - dt);
  bannerT = Math.max(0, bannerT - dt);
}

/* ---------- render (raycaster) ---------- */
const zBuffer = new Float32Array(W);
function castRay(angle) {
  const sin = Math.sin(angle), cos = Math.cos(angle);
  let dist = 0, hit = 0, side = 0;
  const step = 0.01;
  // Fine-step marching is simple and fast enough at this resolution.
  while (dist < 24) {
    dist += step;
    const x = player.x + cos * dist, y = player.y + sin * dist;
    const cell = (MAP[Math.floor(y)] || [])[Math.floor(x)] || 0;
    if (cell > 0) {
      hit = cell;
      const fx = x - Math.floor(x), fy = y - Math.floor(y);
      side = (Math.min(fx, 1 - fx) < Math.min(fy, 1 - fy)) ? 1 : 0;
      break;
    }
  }
  return { dist, hit, side };
}
function drawSprite(x, y, drawFn) {
  const dx = x - player.x, dy = y - player.y;
  const dist = Math.hypot(dx, dy);
  let diff = Math.atan2(dy, dx) - player.angle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  if (Math.abs(diff) > FOV / 2 + 0.4 || dist < 0.15) return;
  const screenX = (0.5 + diff / FOV) * W;
  const size = H / (dist * Math.cos(diff));
  // Occlusion: hidden if a wall is closer at the sprite centre column.
  const col = Math.max(0, Math.min(W - 1, Math.floor(screenX)));
  if (zBuffer[col] < dist - 0.25) return;
  drawFn(screenX, size, dist);
}
function render() {
  ctx.save();
  if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  // ceiling + floor
  const ceil = ctx.createLinearGradient(0, 0, 0, H / 2);
  ceil.addColorStop(0, '#060b1a'); ceil.addColorStop(1, '#12304d');
  ctx.fillStyle = ceil; ctx.fillRect(-10, -10, W + 20, H / 2 + 10);
  const floor = ctx.createLinearGradient(0, H / 2, 0, H);
  floor.addColorStop(0, '#1a2b3d'); floor.addColorStop(1, '#05080f');
  ctx.fillStyle = floor; ctx.fillRect(-10, H / 2, W + 20, H / 2 + 10);

  const colW = 4; // draw in 4px columns for speed
  for (let sx = 0; sx < W; sx += colW) {
    const rayAngle = player.angle + ((sx / W) - 0.5) * FOV;
    const { dist, hit, side } = castRay(rayAngle);
    const corrected = dist * Math.cos(rayAngle - player.angle);
    for (let i = 0; i < colW && sx + i < W; i++) zBuffer[sx + i] = corrected;
    const wallH = H / Math.max(corrected, 0.05);
    const [r, g, b] = WALL_COLORS[hit] || [80, 80, 80];
    const shade = Math.max(0.18, 1 - corrected / 13) * (side ? 0.72 : 1);
    ctx.fillStyle = `rgb(${r * shade | 0},${g * shade | 0},${b * shade | 0})`;
    ctx.fillRect(sx, (H - wallH) / 2, colW, wallH);
    // neon top edge
    ctx.fillStyle = `rgba(0,229,255,${0.5 * shade})`;
    ctx.fillRect(sx, (H - wallH) / 2, colW, 3);
  }

  // pickups, then enemies far-to-near
  for (const p of pickups) {
    drawSprite(p.x, p.y, (sx, size) => {
      const s = size * 0.22, cy = H / 2 + size * 0.28;
      ctx.fillStyle = p.type === 'health' ? '#22c55e' : '#f59e0b';
      ctx.beginPath(); ctx.arc(sx, cy, s, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `bold ${s * 1.2}px Arial`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(p.type === 'health' ? '+' : '≡', sx, cy + 1);
    });
  }
  const sorted = [...enemies].sort((a, b) =>
    Math.hypot(b.x - player.x, b.y - player.y) - Math.hypot(a.x - player.x, a.y - player.y));
  for (const en of sorted) {
    drawSprite(en.x, en.y, (sx, size) => {
      const bobY = Math.sin(en.bob) * size * 0.03;
      const bodyR = size * 0.30, cy = H / 2 + bobY;
      // drone body
      ctx.fillStyle = en.hitT > 0 ? '#ffffff' : '#7f1d2d';
      ctx.beginPath(); ctx.arc(sx, cy, bodyR, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = en.hitT > 0 ? '#ffd54f' : '#e11d48';
      ctx.beginPath(); ctx.arc(sx, cy, bodyR * 0.72, 0, Math.PI * 2); ctx.fill();
      // glowing eye
      ctx.fillStyle = '#ffe082';
      ctx.beginPath(); ctx.arc(sx, cy, bodyR * 0.30, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111';
      ctx.beginPath(); ctx.arc(sx, cy, bodyR * 0.14, 0, Math.PI * 2); ctx.fill();
      // rotor arms
      ctx.strokeStyle = 'rgba(255,120,140,.85)'; ctx.lineWidth = Math.max(2, size * 0.02);
      ctx.beginPath();
      ctx.moveTo(sx - bodyR * 1.5, cy - bodyR * 0.7); ctx.lineTo(sx + bodyR * 1.5, cy - bodyR * 0.7);
      ctx.stroke();
      // health bar
      const bw = bodyR * 2;
      ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(sx - bw / 2, cy - bodyR - 16, bw, 6);
      ctx.fillStyle = '#4ade80'; ctx.fillRect(sx - bw / 2, cy - bodyR - 16, bw * Math.max(0, en.hp / en.maxHp), 6);
    });
  }

  drawGun();
  drawHUD();
  ctx.restore();
  if (hurtFlash > 0) { ctx.fillStyle = `rgba(220,20,40,${hurtFlash * 0.55})`; ctx.fillRect(0, 0, W, H); }
}
function drawGun() {
  const gx = W / 2, gy = H + (flash > 0 ? 14 : 0);
  ctx.fillStyle = '#0d1626';
  ctx.beginPath();
  ctx.moveTo(gx - 26, gy); ctx.lineTo(gx - 12, gy - 120); ctx.lineTo(gx + 12, gy - 120); ctx.lineTo(gx + 26, gy);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#1e3a5f'; ctx.fillRect(gx - 7, gy - 165, 14, 55);
  ctx.fillStyle = '#00e5ff'; ctx.fillRect(gx - 2, gy - 150, 4, 34);
  if (flash > 0) {
    ctx.fillStyle = 'rgba(255,213,79,.95)';
    ctx.beginPath(); ctx.arc(gx, gy - 178, 26 + Math.random() * 14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    ctx.beginPath(); ctx.arc(gx, gy - 178, 11, 0, Math.PI * 2); ctx.fill();
  }
  // crosshair
  const c = hitmark > 0 ? '#ffd54f' : '#00e5ff';
  ctx.strokeStyle = c; ctx.lineWidth = 2;
  const gap = 7, len = 13, cx = W / 2, cy = H / 2;
  ctx.beginPath();
  ctx.moveTo(cx - gap - len, cy); ctx.lineTo(cx - gap, cy);
  ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + gap + len, cy);
  ctx.moveTo(cx, cy - gap - len); ctx.lineTo(cx, cy - gap);
  ctx.moveTo(cx, cy + gap); ctx.lineTo(cx, cy + gap + len);
  ctx.stroke();
  ctx.fillStyle = c; ctx.fillRect(cx - 1, cy - 1, 2, 2);
}
function drawHUD() {
  ctx.textBaseline = 'alphabetic';
  // health bar
  ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(22, H - 52, 230, 26);
  ctx.fillStyle = player.health > 35 ? '#22c55e' : '#ef4444';
  ctx.fillRect(25, H - 49, 224 * Math.max(0, player.health) / 100, 20);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 15px Arial'; ctx.textAlign = 'left';
  ctx.fillText('❤ ' + Math.ceil(player.health), 32, H - 34);
  // ammo
  ctx.textAlign = 'right'; ctx.font = 'bold 30px Arial';
  ctx.fillStyle = player.ammo === 0 ? '#ef4444' : '#fff';
  ctx.fillText(player.ammo + ' / ' + player.reserve, W - 26, H - 30);
  ctx.font = '13px Arial'; ctx.fillStyle = '#9fd8ef';
  ctx.fillText(player.reloading > 0 ? 'RELOADING…' : (player.ammo === 0 ? 'PRESS R TO RELOAD' : 'AMMO  •  R = RELOAD'), W - 26, H - 12);
  // score / wave / enemies
  ctx.textAlign = 'left'; ctx.font = 'bold 19px Arial'; ctx.fillStyle = '#ffd54f';
  ctx.fillText('SCORE ' + player.score, 24, 34);
  ctx.font = 'bold 15px Arial'; ctx.fillStyle = '#bffcff';
  ctx.fillText('WAVE ' + player.wave + '/3    DRONES LEFT: ' + enemies.length, 24, 58);
  if (bannerT > 0) {
    ctx.textAlign = 'center'; ctx.font = '900 46px Arial';
    ctx.fillStyle = `rgba(0,229,255,${Math.min(1, bannerT)})`;
    ctx.fillText(banner, W / 2, H * 0.30);
  }
  drawMinimap();
}
function drawMinimap() {
  const s = 7, ox = W - MW * s - 18, oy = 16;
  ctx.fillStyle = 'rgba(3,10,20,.68)'; ctx.fillRect(ox - 5, oy - 5, MW * s + 10, MH * s + 10);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    if (MAP[y][x] > 0) { ctx.fillStyle = 'rgba(0,170,220,.75)'; ctx.fillRect(ox + x * s, oy + y * s, s - 1, s - 1); }
  }
  ctx.fillStyle = '#f59e0b';
  for (const p of pickups) ctx.fillRect(ox + p.x * s - 2, oy + p.y * s - 2, 4, 4);
  ctx.fillStyle = '#f43f5e';
  for (const en of enemies) { ctx.beginPath(); ctx.arc(ox + en.x * s, oy + en.y * s, 3, 0, Math.PI * 2); ctx.fill(); }
  // player arrow
  const px = ox + player.x * s, py = oy + player.y * s;
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(px, py, 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath();
  ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(player.angle) * 11, py + Math.sin(player.angle) * 11); ctx.stroke();
}

function loop(t) {
  const dt = Math.min(0.05, (t - lastTime) / 1000 || 0.016);
  lastTime = t;
  if (state === 'playing') update(dt);
  if (player) render();
  requestAnimationFrame(loop);
}
resetGame(); // so the arena shows behind the start menu
requestAnimationFrame(loop);

if (demoMode) startGame();
