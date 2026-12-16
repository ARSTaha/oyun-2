"use strict";

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const scoreEl = document.getElementById("score");
const musicToggleBtn = document.getElementById("musicToggle");
const overlay = document.getElementById("overlay");
const overlayCard = overlay.querySelector(".overlay-card");
const overlayTitle = document.getElementById("overlayTitle");
const overlayMessage = document.getElementById("overlayMessage");
const overlayScore = document.getElementById("overlayScore");
const overlayHint = document.getElementById("overlayHint");

const GRID_COUNT = 20;
const CELL_SIZE = canvas.width / GRID_COUNT; // 800 / 20 = 40px
const INITIAL_TICK_MS = 120;
const MIN_TICK_MS = 55;
const SPEED_STEP_MS = 3;
const POINTS_PER_FOOD = 10;

const DIRECTIONS = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

let snake = [];
let direction = { x: 1, y: 0 };
let directionQueue = [];
let food = { x: 0, y: 0 };
let score = 0;
let currentTickMs = INITIAL_TICK_MS;
let gameState = "ready"; // "ready" | "playing" | "gameover"
let tickTimer = null;

/* ---------------- Vintage 8-Bit Chiptune Müzik (Web Audio API) ---------------- */
class VintageMusicPlayer {
  constructor() {
    this.audioCtx = null;
    this.isPlaying = false;
    this.isMuted = false;
    this.stepIndex = 0;
    this.schedulerTimer = null;
    this.stepDurationMs = 175;

    // 32 adımlı klasik 8-bit atari melodisi (frekans Hz, 0 = es)
    this.melody = [
      330, 0, 392, 440, 523, 0, 440, 392,
      330, 0, 294, 330, 392, 0, 330, 0,
      349, 0, 440, 523, 587, 0, 523, 440,
      392, 0, 330, 294, 262, 0, 294, 330,
    ];

    // Üçgen dalga vintage bas yürüyüşü
    this.bass = [
      131, 131, 165, 165, 196, 196, 165, 165,
      131, 131, 147, 147, 165, 165, 131, 131,
      175, 175, 220, 220, 262, 262, 220, 220,
      196, 196, 147, 147, 131, 131, 147, 165,
    ];
  }

  ensureContext() {
    if (!this.audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.audioCtx = new AudioCtx();
      }
    }
    if (this.audioCtx && this.audioCtx.state === "suspended") {
      this.audioCtx.resume();
    }
  }

  playTone(freq, type, durationSec, volume) {
    if (!this.audioCtx || this.isMuted || freq <= 0) return;

    const now = this.audioCtx.currentTime;
    const osc = this.audioCtx.createOscillator();
    const gain = this.audioCtx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(this.audioCtx.destination);

    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  step() {
    if (!this.isPlaying || this.isMuted) return;

    const idx = this.stepIndex % this.melody.length;
    const leadFreq = this.melody[idx];
    const bassFreq = this.bass[idx];

    this.playTone(leadFreq, "square", 0.14, 0.045);
    this.playTone(bassFreq, "triangle", 0.16, 0.06);

    this.stepIndex = (this.stepIndex + 1) % this.melody.length;
  }

  start() {
    this.ensureContext();
    if (this.isPlaying) return;

    this.isPlaying = true;
    this.stepIndex = 0;
    this.step();
    this.schedulerTimer = setInterval(() => this.step(), this.stepDurationMs);
  }

  stop() {
    this.isPlaying = false;
    if (this.schedulerTimer !== null) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  toggleMute() {
    this.isMuted = !this.isMuted;
    return this.isMuted;
  }

  playGameOverSound() {
    this.ensureContext();
    if (!this.audioCtx || this.isMuted) return;

    const notes = [
      { freq: 392, offset: 0, duration: 0.14 },
      { freq: 330, offset: 0.13, duration: 0.14 },
      { freq: 262, offset: 0.26, duration: 0.16 },
      { freq: 196, offset: 0.4, duration: 0.35 },
    ];

    const baseTime = this.audioCtx.currentTime;
    notes.forEach(({ freq, offset, duration }) => {
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      const startTime = baseTime + offset;

      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(freq, startTime);

      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.exponentialRampToValueAtTime(0.08, startTime + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

      osc.connect(gain);
      gain.connect(this.audioCtx.destination);

      osc.start(startTime);
      osc.stop(startTime + duration + 0.02);
    });
  }
}

const musicPlayer = new VintageMusicPlayer();

/* ---------------- Oyun Mantığı ---------------- */
function isOpposite(dirA, dirB) {
  return dirA.x + dirB.x === 0 && dirA.y + dirB.y === 0;
}

function spawnFood() {
  const occupied = new Set(snake.map((seg) => `${seg.x},${seg.y}`));
  const freeCells = [];

  for (let y = 0; y < GRID_COUNT; y++) {
    for (let x = 0; x < GRID_COUNT; x++) {
      if (!occupied.has(`${x},${y}`)) {
        freeCells.push({ x, y });
      }
    }
  }

  if (freeCells.length === 0) return;
  const randomIndex = Math.floor(Math.random() * freeCells.length);
  food = freeCells[randomIndex];
}

function resetGameState() {
  const center = Math.floor(GRID_COUNT / 2);
  snake = [
    { x: center, y: center },
    { x: center - 1, y: center },
    { x: center - 2, y: center },
  ];
  direction = { x: 1, y: 0 };
  directionQueue = [];
  score = 0;
  currentTickMs = INITIAL_TICK_MS;
  scoreEl.textContent = "0";
  spawnFood();
}

function showOverlay(mode) {
  overlay.classList.remove("hidden");
  overlayCard.classList.toggle("game-over", mode === "gameover");

  if (mode === "ready") {
    overlayTitle.textContent = "Hazır mısın?";
    overlayMessage.textContent = "Başlamak için bir ok tuşuna basın";
    overlayMessage.classList.remove("hidden");
    overlayScore.classList.add("hidden");
    overlayHint.classList.add("hidden");
  } else if (mode === "gameover") {
    overlayTitle.textContent = "Oyun Bitti!";
    overlayMessage.classList.add("hidden");
    overlayScore.textContent = `Puanınız: ${score}`;
    overlayScore.classList.remove("hidden");
    overlayHint.classList.remove("hidden");
  }
}

function hideOverlay() {
  overlay.classList.add("hidden");
}

function stopLoop() {
  if (tickTimer !== null) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
}

function startLoop() {
  stopLoop();
  tickTimer = setInterval(gameTick, currentTickMs);
}

function startPlaying(initialDirection) {
  if (initialDirection && !isOpposite(initialDirection, direction)) {
    direction = initialDirection;
  }
  gameState = "playing";
  hideOverlay();
  startLoop();
  musicPlayer.start();
}

function endGame() {
  gameState = "gameover";
  stopLoop();
  musicPlayer.stop();
  musicPlayer.playGameOverSound();
  showOverlay("gameover");
}

function restartGame() {
  stopLoop();
  resetGameState();
  draw();
  startPlaying({ x: 1, y: 0 });
}

function gameTick() {
  if (gameState !== "playing") return;

  if (directionQueue.length > 0) {
    direction = directionQueue.shift();
  }

  const head = snake[0];
  const nextHead = {
    x: head.x + direction.x,
    y: head.y + direction.y,
  };

  // Duvar çarpışması
  if (
    nextHead.x < 0 ||
    nextHead.x >= GRID_COUNT ||
    nextHead.y < 0 ||
    nextHead.y >= GRID_COUNT
  ) {
    endGame();
    return;
  }

  const willEat = nextHead.x === food.x && nextHead.y === food.y;
  // Yem yenmiyorsa kuyruğun son parçası bu adımda boşalacağı için hariç tutulur
  const bodyToCheck = willEat ? snake : snake.slice(0, -1);
  const hitSelf = bodyToCheck.some(
    (seg) => seg.x === nextHead.x && seg.y === nextHead.y
  );

  if (hitSelf) {
    endGame();
    return;
  }

  snake.unshift(nextHead);

  if (willEat) {
    score += POINTS_PER_FOOD;
    scoreEl.textContent = String(score);
    spawnFood();

    const nextTickMs = Math.max(MIN_TICK_MS, currentTickMs - SPEED_STEP_MS);
    if (nextTickMs !== currentTickMs) {
      currentTickMs = nextTickMs;
      startLoop();
    }
  } else {
    snake.pop();
  }

  draw();
}

/* ---------------- Çizim ---------------- */
function drawGrid() {
  ctx.fillStyle = "#0a0f14";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = "#151d26";
  ctx.lineWidth = 1;

  for (let i = 1; i < GRID_COUNT; i++) {
    const pos = i * CELL_SIZE;
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, canvas.height);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(canvas.width, pos);
    ctx.stroke();
  }
}

function drawFood() {
  const cx = food.x * CELL_SIZE + CELL_SIZE / 2;
  const cy = food.y * CELL_SIZE + CELL_SIZE / 2;
  const radius = CELL_SIZE * 0.36;

  ctx.fillStyle = "#ff5c5c";
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();

  // Küçük parlama efekti
  ctx.fillStyle = "#ffd6d6";
  ctx.beginPath();
  ctx.arc(cx - radius * 0.3, cy - radius * 0.3, radius * 0.25, 0, Math.PI * 2);
  ctx.fill();
}

function drawSnake() {
  snake.forEach((segment, index) => {
    const pad = 3;
    const x = segment.x * CELL_SIZE + pad;
    const y = segment.y * CELL_SIZE + pad;
    const size = CELL_SIZE - pad * 2;

    ctx.fillStyle = index === 0 ? "#7ee787" : "#3fb950";
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, 8);
    ctx.fill();

    if (index === 0) {
      drawSnakeEyes(segment);
    }
  });
}

function drawSnakeEyes(head) {
  const baseX = head.x * CELL_SIZE;
  const baseY = head.y * CELL_SIZE;
  const eyeRadius = 3.5;

  let eye1;
  let eye2;

  if (direction.x === 1) {
    eye1 = { x: baseX + CELL_SIZE * 0.7, y: baseY + CELL_SIZE * 0.32 };
    eye2 = { x: baseX + CELL_SIZE * 0.7, y: baseY + CELL_SIZE * 0.68 };
  } else if (direction.x === -1) {
    eye1 = { x: baseX + CELL_SIZE * 0.3, y: baseY + CELL_SIZE * 0.32 };
    eye2 = { x: baseX + CELL_SIZE * 0.3, y: baseY + CELL_SIZE * 0.68 };
  } else if (direction.y === -1) {
    eye1 = { x: baseX + CELL_SIZE * 0.32, y: baseY + CELL_SIZE * 0.3 };
    eye2 = { x: baseX + CELL_SIZE * 0.68, y: baseY + CELL_SIZE * 0.3 };
  } else {
    eye1 = { x: baseX + CELL_SIZE * 0.32, y: baseY + CELL_SIZE * 0.7 };
    eye2 = { x: baseX + CELL_SIZE * 0.68, y: baseY + CELL_SIZE * 0.7 };
  }

  ctx.fillStyle = "#0a0f14";
  ctx.beginPath();
  ctx.arc(eye1.x, eye1.y, eyeRadius, 0, Math.PI * 2);
  ctx.arc(eye2.x, eye2.y, eyeRadius, 0, Math.PI * 2);
  ctx.fill();
}

function draw() {
  drawGrid();
  drawFood();
  drawSnake();
}

/* ---------------- Olay Dinleyicileri ---------------- */
document.addEventListener("keydown", (event) => {
  if (event.code === "Space" || event.key === " ") {
    event.preventDefault();
    if (gameState === "gameover") {
      restartGame();
    }
    return;
  }

  const nextDir = DIRECTIONS[event.key];
  if (!nextDir) return;

  event.preventDefault();

  if (gameState === "ready") {
    startPlaying(nextDir);
    return;
  }

  if (gameState !== "playing") return;

  const lastPlannedDir =
    directionQueue.length > 0
      ? directionQueue[directionQueue.length - 1]
      : direction;

  if (
    !isOpposite(nextDir, lastPlannedDir) &&
    (nextDir.x !== lastPlannedDir.x || nextDir.y !== lastPlannedDir.y) &&
    directionQueue.length < 2
  ) {
    directionQueue.push(nextDir);
  }
});

musicToggleBtn.addEventListener("click", () => {
  const muted = musicPlayer.toggleMute();
  musicToggleBtn.textContent = muted ? "Müziği Aç" : "Müziği Kapat";
  musicToggleBtn.classList.toggle("muted", muted);
  musicToggleBtn.blur();
});

/* ---------------- Başlangıç ---------------- */
resetGameState();
draw();
showOverlay("ready");
