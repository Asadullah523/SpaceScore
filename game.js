/* ══════════════════════════════════════════
   ZERO-G ZONE — Game Engine
   ══════════════════════════════════════════ */

// ── Screen Management ──
function showScreen(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    const target = document.getElementById(id);
    if (target) target.classList.add('active');
    if (id === 'leaderboard-screen') renderLeaderboard();
}

// ══════════════════════════
// STARFIELD BACKGROUND
// ══════════════════════════
(function initStarfield() {
    const canvas = document.getElementById('starfield');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let stars = [];

    function resize() {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
    }

    function createStars() {
        stars = [];
        const count = Math.floor((canvas.width * canvas.height) / 3000);
        for (let i = 0; i < count; i++) {
            stars.push({
                x: Math.random() * canvas.width,
                y: Math.random() * canvas.height,
                r: Math.random() * 1.5 + 0.3,
                a: Math.random(),
                da: (Math.random() - 0.5) * 0.02
            });
        }
    }

    function draw() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        for (const s of stars) {
            s.a += s.da;
            if (s.a > 1 || s.a < 0.1) s.da *= -1;
            ctx.beginPath();
            ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(200, 220, 255, ${s.a})`;
            ctx.fill();
        }
        requestAnimationFrame(draw);
    }

    resize();
    createStars();
    draw();
    window.addEventListener('resize', () => { resize(); createStars(); });
})();

// ══════════════════════════
// GAME STATE
// ══════════════════════════
let gameCanvas, gameCtx;
let gameRunning = false;
let animFrameId = null;

const GAME_DURATION = 60; // seconds
const PLAYER_THRUST = 0.35;
const FRICTION = 0.995; // very low friction = drifty
const BOUNCE_DAMPING = 0.85;
const CORE_RADIUS = 14;
const JUNK_MIN_R = 10;
const JUNK_MAX_R = 22;
const SPAWN_INTERVAL_CORE = 2500;
const SPAWN_INTERVAL_JUNK = 4000;
const MAX_CORES = 8;
const MAX_JUNK = 6;
const INVINCIBILITY_MS = 1500;

let player, cores, junks, particles;
let score, lives, timeLeft;
let lastTime, timerAccum;
let spawnTimerCore, spawnTimerJunk;
let keys = {};
let touchDirs = {};
let gameDifficulty;

// ══════════════════════════
// PLAYER
// ══════════════════════════
function createPlayer() {
    return {
        x: 0, y: 0,
        vx: 0, vy: 0,
        r: 16,
        angle: -Math.PI / 2,
        invincible: 0, // ms remaining
        thrustTrail: []
    };
}

// ══════════════════════════
// GAME OBJECTS
// ══════════════════════════
function randomVelocity(speed) {
    const angle = Math.random() * Math.PI * 2;
    return { vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed };
}

function spawnCore() {
    if (cores.length >= MAX_CORES) return;
    const r = CORE_RADIUS;
    const x = r + Math.random() * (gameCanvas.width - 2 * r);
    const y = r + Math.random() * (gameCanvas.height - 2 * r);
    const vel = randomVelocity(0.5 + Math.random() * 1);
    cores.push({ x, y, r, ...vel, glow: 0, glowDir: 1 });
}

function spawnJunk() {
    if (junks.length >= MAX_JUNK) return;
    const r = JUNK_MIN_R + Math.random() * (JUNK_MAX_R - JUNK_MIN_R);
    const edge = Math.floor(Math.random() * 4);
    let x, y;
    if (edge === 0) { x = -r; y = Math.random() * gameCanvas.height; }
    else if (edge === 1) { x = gameCanvas.width + r; y = Math.random() * gameCanvas.height; }
    else if (edge === 2) { x = Math.random() * gameCanvas.width; y = -r; }
    else { x = Math.random() * gameCanvas.width; y = gameCanvas.height + r; }

    const speed = 0.8 + Math.random() * 1.2 + gameDifficulty * 0.15;
    const toCenter = Math.atan2(gameCanvas.height / 2 - y, gameCanvas.width / 2 - x);
    const spread = (Math.random() - 0.5) * 1;
    junks.push({
        x, y, r,
        vx: Math.cos(toCenter + spread) * speed,
        vy: Math.sin(toCenter + spread) * speed,
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.06,
        shape: Math.floor(Math.random() * 3) // variety
    });
}

function spawnParticles(x, y, color, count) {
    for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 1 + Math.random() * 3;
        particles.push({
            x, y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            life: 0.6 + Math.random() * 0.5,
            color,
            r: 1.5 + Math.random() * 2.5
        });
    }
}

// ══════════════════════════
// PHYSICS
// ══════════════════════════
function bounceOffWalls(obj) {
    const w = gameCanvas.width;
    const h = gameCanvas.height;
    if (obj.x - obj.r < 0) { obj.x = obj.r; obj.vx = Math.abs(obj.vx) * BOUNCE_DAMPING; }
    if (obj.x + obj.r > w) { obj.x = w - obj.r; obj.vx = -Math.abs(obj.vx) * BOUNCE_DAMPING; }
    if (obj.y - obj.r < 0) { obj.y = obj.r; obj.vy = Math.abs(obj.vy) * BOUNCE_DAMPING; }
    if (obj.y + obj.r > h) { obj.y = h - obj.r; obj.vy = -Math.abs(obj.vy) * BOUNCE_DAMPING; }
}

function circleCollision(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy) < a.r + b.r;
}

// ══════════════════════════
// DRAWING
// ══════════════════════════
function drawPlayer(ctx, p) {
    ctx.save();
    ctx.translate(p.x, p.y);

    // Invincibility flash
    if (p.invincible > 0 && Math.floor(p.invincible / 100) % 2 === 0) {
        ctx.globalAlpha = 0.4;
    }

    // Helmet (circle)
    ctx.beginPath();
    ctx.arc(0, -4, 12, 0, Math.PI * 2);
    ctx.fillStyle = '#1a1a3e';
    ctx.fill();
    ctx.strokeStyle = '#c0c0c0';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Visor
    ctx.beginPath();
    ctx.arc(0, -4, 8, -Math.PI * 0.7, Math.PI * 0.15);
    ctx.fillStyle = 'rgba(0, 200, 255, 0.5)';
    ctx.fill();

    // Body
    ctx.fillStyle = '#e8e8e8';
    ctx.fillRect(-8, 6, 16, 14);
    ctx.fillStyle = '#00c8ff';
    ctx.fillRect(-6, 8, 12, 4);

    // Jetpack
    ctx.fillStyle = '#ff6600';
    ctx.fillRect(-10, 8, 3, 10);
    ctx.fillRect(7, 8, 3, 10);

    // Legs
    ctx.fillStyle = '#c0c0c0';
    ctx.fillRect(-7, 20, 5, 6);
    ctx.fillRect(2, 20, 5, 6);

    // Arms
    ctx.fillRect(-13, 9, 5, 3);
    ctx.fillRect(8, 9, 5, 3);

    ctx.globalAlpha = 1;
    ctx.restore();

    // Thrust trail
    if (isThrusting()) {
        p.thrustTrail.push({ x: p.x, y: p.y + 24, life: 0.4 });
    }
    if (p.thrustTrail.length > 15) p.thrustTrail.shift();
}

function drawCore(ctx, c) {
    c.glow += 0.03 * c.glowDir;
    if (c.glow > 1 || c.glow < 0) c.glowDir *= -1;

    // Outer glow
    const grad = ctx.createRadialGradient(c.x, c.y, c.r * 0.3, c.x, c.y, c.r * 2.5);
    grad.addColorStop(0, `rgba(57, 255, 20, ${0.4 + c.glow * 0.3})`);
    grad.addColorStop(1, 'transparent');
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.r * 2.5, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    // Core body
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgb(57, ${200 + Math.floor(c.glow * 55)}, 20)`;
    ctx.fill();
    ctx.strokeStyle = '#90ff70';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Inner shine
    ctx.beginPath();
    ctx.arc(c.x - 3, c.y - 3, c.r * 0.35, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fill();
}

function drawJunk(ctx, j) {
    ctx.save();
    ctx.translate(j.x, j.y);
    ctx.rotate(j.rotation);

    ctx.fillStyle = '#5a5a70';
    ctx.strokeStyle = '#8888a0';
    ctx.lineWidth = 1.5;

    if (j.shape === 0) {
        // Bolt shape
        ctx.beginPath();
        ctx.moveTo(-j.r, -j.r * 0.4);
        ctx.lineTo(j.r * 0.2, -j.r * 0.4);
        ctx.lineTo(-j.r * 0.1, 0);
        ctx.lineTo(j.r, j.r * 0.4);
        ctx.lineTo(-j.r * 0.2, j.r * 0.4);
        ctx.lineTo(j.r * 0.1, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
    } else if (j.shape === 1) {
        // Panel shape
        ctx.fillRect(-j.r, -j.r * 0.6, j.r * 2, j.r * 1.2);
        ctx.strokeRect(-j.r, -j.r * 0.6, j.r * 2, j.r * 1.2);
        ctx.strokeStyle = '#6a6a80';
        ctx.beginPath();
        ctx.moveTo(-j.r * 0.5, -j.r * 0.6);
        ctx.lineTo(-j.r * 0.5, j.r * 0.6);
        ctx.moveTo(j.r * 0.5, -j.r * 0.6);
        ctx.lineTo(j.r * 0.5, j.r * 0.6);
        ctx.stroke();
    } else {
        // Hexagon
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
            const a = (Math.PI / 3) * i;
            const px = Math.cos(a) * j.r;
            const py = Math.sin(a) * j.r;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
    }

    ctx.restore();
}

function drawParticles(ctx, dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.life -= dt;
        if (p.life <= 0) { particles.splice(i, 1); continue; }
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * (p.life / 1), 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = p.life;
        ctx.fill();
        ctx.globalAlpha = 1;
    }
}

function drawThrustTrail(ctx) {
    for (let i = player.thrustTrail.length - 1; i >= 0; i--) {
        const t = player.thrustTrail[i];
        t.life -= 0.025;
        if (t.life <= 0) { player.thrustTrail.splice(i, 1); continue; }
        ctx.beginPath();
        ctx.arc(t.x + (Math.random() - 0.5) * 6, t.y + (Math.random() - 0.5) * 4, 3 * t.life, 0, Math.PI * 2);
        ctx.fillStyle = t.life > 0.2 ? `rgba(255, ${Math.floor(100 + t.life * 155)}, 0, ${t.life})` : `rgba(255,100,0,${t.life})`;
        ctx.fill();
    }
}

// ══════════════════════════
// INPUT
// ══════════════════════════
function isThrusting() {
    return keys['ArrowUp'] || keys['ArrowDown'] || keys['ArrowLeft'] || keys['ArrowRight'] ||
           keys['w'] || keys['a'] || keys['s'] || keys['d'] ||
           touchDirs.up || touchDirs.down || touchDirs.left || touchDirs.right;
}

document.addEventListener('keydown', e => {
    keys[e.key] = true;
    // Prevent arrow key scrolling
    if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(e.key)) e.preventDefault();
});
document.addEventListener('keyup', e => { keys[e.key] = false; });

// Touch controls
function setupTouchControls() {
    const btns = document.querySelectorAll('.touch-btn');
    btns.forEach(btn => {
        const dir = btn.dataset.dir;

        const start = (e) => { e.preventDefault(); touchDirs[dir] = true; };
        const end = (e) => { e.preventDefault(); touchDirs[dir] = false; };

        btn.addEventListener('touchstart', start, { passive: false });
        btn.addEventListener('touchend', end, { passive: false });
        btn.addEventListener('touchcancel', end, { passive: false });
        // Mouse fallback for testing
        btn.addEventListener('mousedown', start);
        btn.addEventListener('mouseup', end);
        btn.addEventListener('mouseleave', end);
    });
}

// ══════════════════════════
// HUD
// ══════════════════════════
function updateHUD() {
    document.getElementById('hud-score').textContent = score;
    document.getElementById('hud-timer').textContent = Math.ceil(timeLeft);

    let heartsStr = '';
    for (let i = 0; i < lives; i++) heartsStr += '❤️';
    for (let i = lives; i < 3; i++) heartsStr += '🖤';
    document.getElementById('hud-lives').textContent = heartsStr;

    // Timer urgency color
    const timerEl = document.getElementById('hud-timer');
    if (timeLeft <= 10) {
        timerEl.style.color = '#ff2d95';
        timerEl.style.textShadow = '0 0 8px #ff2d95, 0 0 24px rgba(255,45,149,0.35)';
    } else {
        timerEl.style.color = '';
        timerEl.style.textShadow = '';
    }
}

// ══════════════════════════
// GAME LOOP
// ══════════════════════════
function gameLoop(timestamp) {
    if (!gameRunning) return;

    if (!lastTime) lastTime = timestamp;
    const rawDt = (timestamp - lastTime) / 1000;
    const dt = Math.min(rawDt, 0.05); // cap delta for tab-away
    lastTime = timestamp;

    // Timer
    timeLeft -= dt;
    if (timeLeft <= 0) { timeLeft = 0; gameOver(); return; }

    // Difficulty scaling
    gameDifficulty = Math.floor((GAME_DURATION - timeLeft) / 15);

    // Spawn timers
    spawnTimerCore -= dt * 1000;
    spawnTimerJunk -= dt * 1000;
    if (spawnTimerCore <= 0) {
        spawnCore();
        spawnTimerCore = SPAWN_INTERVAL_CORE - gameDifficulty * 200;
    }
    if (spawnTimerJunk <= 0) {
        spawnJunk();
        spawnTimerJunk = SPAWN_INTERVAL_JUNK - gameDifficulty * 400;
    }

    // ── Player input ──
    let ax = 0, ay = 0;
    if (keys['ArrowLeft']  || keys['a'] || touchDirs.left)  ax -= PLAYER_THRUST;
    if (keys['ArrowRight'] || keys['d'] || touchDirs.right) ax += PLAYER_THRUST;
    if (keys['ArrowUp']    || keys['w'] || touchDirs.up)    ay -= PLAYER_THRUST;
    if (keys['ArrowDown']  || keys['s'] || touchDirs.down)  ay += PLAYER_THRUST;

    player.vx += ax;
    player.vy += ay;

    // Zero-G friction (very subtle drag)
    player.vx *= FRICTION;
    player.vy *= FRICTION;

    // Cap speed
    const speed = Math.sqrt(player.vx * player.vx + player.vy * player.vy);
    const maxSpeed = 6;
    if (speed > maxSpeed) {
        player.vx = (player.vx / speed) * maxSpeed;
        player.vy = (player.vy / speed) * maxSpeed;
    }

    player.x += player.vx;
    player.y += player.vy;
    bounceOffWalls(player);

    // Invincibility countdown
    if (player.invincible > 0) player.invincible -= dt * 1000;

    // ── Update cores ──
    for (const c of cores) {
        c.x += c.vx;
        c.y += c.vy;
        c.vx *= 0.999;
        c.vy *= 0.999;
        bounceOffWalls(c);
    }

    // ── Update junk ──
    for (const j of junks) {
        j.x += j.vx;
        j.y += j.vy;
        j.rotation += j.rotSpeed;
        bounceOffWalls(j);
    }

    // ── Collision: Player ↔ Cores ──
    for (let i = cores.length - 1; i >= 0; i--) {
        if (circleCollision(player, cores[i])) {
            const c = cores[i];
            score += 100 + gameDifficulty * 25;
            spawnParticles(c.x, c.y, '#39ff14', 12);
            cores.splice(i, 1);
        }
    }

    // ── Collision: Player ↔ Junk ──
    if (player.invincible <= 0) {
        for (let i = junks.length - 1; i >= 0; i--) {
            if (circleCollision(player, junks[i])) {
                const j = junks[i];
                lives--;
                player.invincible = INVINCIBILITY_MS;
                spawnParticles(j.x, j.y, '#ff2d95', 15);

                // Knock player back
                const dx = player.x - j.x;
                const dy = player.y - j.y;
                const dist = Math.sqrt(dx * dx + dy * dy) || 1;
                player.vx += (dx / dist) * 3;
                player.vy += (dy / dist) * 3;

                junks.splice(i, 1);

                if (lives <= 0) { gameOver(); return; }
                break;
            }
        }
    }

    // ── DRAW ──
    gameCtx.clearRect(0, 0, gameCanvas.width, gameCanvas.height);

    // Grid lines for spatial reference
    drawGrid(gameCtx);

    // Thrust trail
    drawThrustTrail(gameCtx);

    // Cores
    for (const c of cores) drawCore(gameCtx, c);

    // Junk
    for (const j of junks) drawJunk(gameCtx, j);

    // Particles
    drawParticles(gameCtx, dt);

    // Player
    drawPlayer(gameCtx, player);

    // HUD
    updateHUD();

    animFrameId = requestAnimationFrame(gameLoop);
}

function drawGrid(ctx) {
    ctx.strokeStyle = 'rgba(0, 245, 255, 0.03)';
    ctx.lineWidth = 1;
    const spacing = 60;
    for (let x = 0; x < gameCanvas.width; x += spacing) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, gameCanvas.height);
        ctx.stroke();
    }
    for (let y = 0; y < gameCanvas.height; y += spacing) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(gameCanvas.width, y);
        ctx.stroke();
    }
}

// ══════════════════════════
// START / STOP
// ══════════════════════════
function startGame() {
    gameCanvas = document.getElementById('game-canvas');
    gameCtx = gameCanvas.getContext('2d');

    // Size canvas to screen
    gameCanvas.width = window.innerWidth;
    gameCanvas.height = window.innerHeight;

    // Reset state
    player = createPlayer();
    player.x = gameCanvas.width / 2;
    player.y = gameCanvas.height / 2;

    cores = [];
    junks = [];
    particles = [];
    score = 0;
    lives = 3;
    timeLeft = GAME_DURATION;
    lastTime = null;
    spawnTimerCore = 500;  // first core spawns fast
    spawnTimerJunk = 2000;
    gameDifficulty = 0;
    keys = {};
    touchDirs = {};

    // Initial cores
    for (let i = 0; i < 3; i++) spawnCore();

    gameRunning = true;
    showScreen('game-screen');

    if (animFrameId) cancelAnimationFrame(animFrameId);
    animFrameId = requestAnimationFrame(gameLoop);
}

function gameOver() {
    gameRunning = false;
    if (animFrameId) cancelAnimationFrame(animFrameId);

    document.getElementById('final-score').textContent = score;
    document.getElementById('player-name').value = '';
    showScreen('gameover-screen');
}

// ── Resize handler ──
window.addEventListener('resize', () => {
    if (gameRunning && gameCanvas) {
        gameCanvas.width = window.innerWidth;
        gameCanvas.height = window.innerHeight;
    }
});

// ── Init ──
setupTouchControls();
