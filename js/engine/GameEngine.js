import {
  GRID_COUNT,
  POINTS_PER_FOOD,
  BONUS_POINTS,
  BONUS_EVERY_N_FOODS,
  BONUS_DURATION_MS,
  COMBO_WINDOW_MS,
  MAX_COMBO,
  DIFFICULTIES,
  DEFAULT_SETTINGS,
  STORAGE_KEYS,
} from "../config.js";

function isOpposite(a, b) {
  return a.x + b.x === 0 && a.y + b.y === 0;
}

export class GameEngine {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.settings = this._loadSettings();
    this.highScore = this._loadHighScore();

    this.state = "ready"; // "ready" | "playing" | "paused" | "gameover"
    this.snake = [];
    this.previousSnake = [];
    this.direction = { x: 1, y: 0 };
    this.directionQueue = [];
    this.food = { x: 0, y: 0 };
    this.bonusFood = null; // { x, y, remainingMs, totalMs }

    this.score = 0;
    this.foodsEaten = 0;
    this.level = 1;
    this.combo = 1;
    this.maxCombo = 1;
    this.comboRemainingMs = 0;
    this.newRecordReached = false;
    this.gameOverReason = null; // "wall" | "self" | "win"

    this.currentTickMs = this._getDifficultyPreset().initialTickMs;
    this.accumulator = 0;

    this.reset();
  }

  _getDifficultyPreset() {
    return DIFFICULTIES[this.settings.difficulty] || DIFFICULTIES.classic;
  }

  _loadHighScore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.HIGH_SCORE);
      const parsed = Number.parseInt(raw, 10);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch {
      return 0;
    }
  }

  _saveHighScore() {
    try {
      localStorage.setItem(STORAGE_KEYS.HIGH_SCORE, String(this.highScore));
    } catch {
      // Depolama erişilemiyorsa sessizce geç
    }
  }

  _loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
      if (!raw) return { ...DEFAULT_SETTINGS };
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  _saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(this.settings));
    } catch {
      // Depolama erişilemiyorsa sessizce geç
    }
  }

  updateSetting(key, value) {
    if (!(key in DEFAULT_SETTINGS)) return;
    this.settings[key] = value;
    this._saveSettings();

    if (key === "difficulty" && this.state === "ready") {
      this.currentTickMs = this._getDifficultyPreset().initialTickMs;
    }
    this.callbacks.onSettingsChange?.(this.settings, key, value);
  }

  getSpeedProgress() {
    const preset = this._getDifficultyPreset();
    const span = preset.initialTickMs - preset.minTickMs;
    if (span <= 0) return 0;
    return Math.min(1, Math.max(0, (preset.initialTickMs - this.currentTickMs) / span));
  }

  reset() {
    const center = Math.floor(GRID_COUNT / 2);
    this.snake = [
      { x: center, y: center },
      { x: center - 1, y: center },
      { x: center - 2, y: center },
    ];
    this.previousSnake = this.snake.map((seg) => ({ ...seg }));
    this.direction = { x: 1, y: 0 };
    this.directionQueue = [];
    this.bonusFood = null;

    this.score = 0;
    this.foodsEaten = 0;
    this.level = 1;
    this.combo = 1;
    this.maxCombo = 1;
    this.comboRemainingMs = 0;
    this.newRecordReached = false;
    this.gameOverReason = null;

    this.currentTickMs = this._getDifficultyPreset().initialTickMs;
    this.accumulator = 0;
    this.state = "ready";
    this.food = null;

    this.food = this._findFreeCell() || { x: center + 3, y: center };
    this.callbacks.onStateChange?.(this.state, this.getSnapshot());
  }

  start(initialDirection = null) {
    if (this.state === "gameover") {
      this.reset();
    }
    if (this.state !== "ready") return;

    if (initialDirection && !isOpposite(initialDirection, this.direction)) {
      this.direction = { ...initialDirection };
    }

    this.accumulator = 0;
    this.state = "playing";
    this.callbacks.onStateChange?.(this.state, this.getSnapshot());
  }

  restart() {
    this.reset();
    this.start({ x: 1, y: 0 });
  }

  pause() {
    if (this.state !== "playing") return;
    this.state = "paused";
    this.callbacks.onStateChange?.(this.state, this.getSnapshot());
  }

  resume() {
    if (this.state !== "paused") return;
    this.state = "playing";
    this.callbacks.onStateChange?.(this.state, this.getSnapshot());
  }

  togglePause() {
    if (this.state === "playing") {
      this.pause();
    } else if (this.state === "paused") {
      this.resume();
    }
  }

  queueDirection(nextDir) {
    if (!nextDir) return false;

    if (this.state === "ready") {
      this.start(nextDir);
      return true;
    }

    if (this.state !== "playing") return false;

    const lastPlanned =
      this.directionQueue.length > 0
        ? this.directionQueue[this.directionQueue.length - 1]
        : this.direction;

    if (
      !isOpposite(nextDir, lastPlanned) &&
      (nextDir.x !== lastPlanned.x || nextDir.y !== lastPlanned.y) &&
      this.directionQueue.length < 2
    ) {
      this.directionQueue.push({ ...nextDir });
      this.callbacks.onTurn?.(nextDir);
      return true;
    }
    return false;
  }

  update(deltaMs) {
    const clampedDelta = Math.min(Math.max(deltaMs, 0), 100);
    if (this.state !== "playing") {
      return {
        alpha: this.state === "ready" ? 1 : Math.min(1, this.accumulator / this.currentTickMs),
      };
    }

    if (this.comboRemainingMs > 0) {
      this.comboRemainingMs = Math.max(0, this.comboRemainingMs - clampedDelta);
      if (this.comboRemainingMs === 0 && this.combo > 1) {
        this.combo = 1;
        this.callbacks.onComboReset?.();
      }
    }

    if (this.bonusFood) {
      this.bonusFood.remainingMs = Math.max(0, this.bonusFood.remainingMs - clampedDelta);
      if (this.bonusFood.remainingMs === 0) {
        const expiredPos = { x: this.bonusFood.x, y: this.bonusFood.y };
        this.bonusFood = null;
        this.callbacks.onBonusExpire?.(expiredPos);
      }
    }

    this.accumulator += clampedDelta;

    let steps = 0;
    while (this.accumulator >= this.currentTickMs && this.state === "playing" && steps < 4) {
      this.accumulator -= this.currentTickMs;
      this._stepTick();
      steps++;
    }

    return {
      alpha:
        this.state === "playing"
          ? Math.min(1, this.accumulator / this.currentTickMs)
          : 1,
    };
  }

  _stepTick() {
    this.previousSnake = this.snake.map((seg) => ({ ...seg }));

    if (this.directionQueue.length > 0) {
      this.direction = this.directionQueue.shift();
    }

    const head = this.snake[0];
    let nextX = head.x + this.direction.x;
    let nextY = head.y + this.direction.y;

    if (this.settings.wallMode === "wrap") {
      nextX = ((nextX % GRID_COUNT) + GRID_COUNT) % GRID_COUNT;
      nextY = ((nextY % GRID_COUNT) + GRID_COUNT) % GRID_COUNT;
    } else if (
      nextX < 0 ||
      nextX >= GRID_COUNT ||
      nextY < 0 ||
      nextY >= GRID_COUNT
    ) {
      this._triggerGameOver("wall");
      return;
    }

    const nextHead = { x: nextX, y: nextY };
    const willEatNormal = nextHead.x === this.food.x && nextHead.y === this.food.y;
    const willEatBonus =
      this.bonusFood !== null &&
      nextHead.x === this.bonusFood.x &&
      nextHead.y === this.bonusFood.y;
    const willGrow = willEatNormal || willEatBonus;

    const bodyToCheck = willGrow ? this.snake : this.snake.slice(0, -1);
    const hitSelf = bodyToCheck.some(
      (seg) => seg.x === nextHead.x && seg.y === nextHead.y
    );

    if (hitSelf) {
      this._triggerGameOver("self");
      return;
    }

    this.snake.unshift(nextHead);

    if (willGrow) {
      // Büyüme adımında previousSnake uzunluğunu eşitle (temiz interpolasyon)
      const prevTail = this.previousSnake[this.previousSnake.length - 1];
      this.previousSnake.push({ ...prevTail });

      if (this.comboRemainingMs > 0) {
        this.combo = Math.min(MAX_COMBO, this.combo + 1);
      } else {
        this.combo = 1;
      }
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.comboRemainingMs = COMBO_WINDOW_MS;

      const basePoints = willEatBonus ? BONUS_POINTS : POINTS_PER_FOOD;
      const earnedPoints = basePoints * this.combo;
      this.score += earnedPoints;

      let justBeatRecord = false;
      if (this.score > this.highScore) {
        this.highScore = this.score;
        this._saveHighScore();
        if (!this.newRecordReached) {
          this.newRecordReached = true;
          justBeatRecord = true;
        }
      }

      if (willEatNormal) {
        this.foodsEaten += 1;

        const preset = this._getDifficultyPreset();
        const nextTick = Math.max(
          preset.minTickMs,
          this.currentTickMs - preset.speedStepMs
        );
        this.currentTickMs = nextTick;

        const nextLevel = Math.floor(this.foodsEaten / 5) + 1;
        const leveledUp = nextLevel > this.level;
        this.level = nextLevel;

        const nextFood = this._findFreeCell();
        if (!nextFood) {
          this._triggerGameOver("win");
          return;
        }
        this.food = nextFood;

        this.callbacks.onEat?.({
          position: nextHead,
          points: earnedPoints,
          combo: this.combo,
          isNewRecord: justBeatRecord,
          snapshot: this.getSnapshot(),
        });

        if (leveledUp) {
          this.callbacks.onLevelUp?.({
            level: this.level,
            snapshot: this.getSnapshot(),
          });
        }

        if (this.foodsEaten % BONUS_EVERY_N_FOODS === 0 && !this.bonusFood) {
          const bonusCell = this._findFreeCell();
          if (bonusCell) {
            this.bonusFood = {
              x: bonusCell.x,
              y: bonusCell.y,
              remainingMs: BONUS_DURATION_MS,
              totalMs: BONUS_DURATION_MS,
            };
            this.callbacks.onBonusSpawn?.(this.bonusFood);
          }
        }
      } else if (willEatBonus) {
        this.bonusFood = null;
        this.callbacks.onBonusEat?.({
          position: nextHead,
          points: earnedPoints,
          combo: this.combo,
          isNewRecord: justBeatRecord,
          snapshot: this.getSnapshot(),
        });
      }
    } else {
      this.snake.pop();
    }

    this.callbacks.onTick?.(this.getSnapshot());
  }

  _triggerGameOver(reason) {
    this.gameOverReason = reason;
    this.state = "gameover";
    this.bonusFood = null;
    this.callbacks.onGameOver?.({
      reason,
      head: this.snake[0],
      snapshot: this.getSnapshot(),
    });
    this.callbacks.onStateChange?.(this.state, this.getSnapshot());
  }

  _findFreeCell() {
    const occupied = new Set(this.snake.map((seg) => `${seg.x},${seg.y}`));
    if (this.food) {
      occupied.add(`${this.food.x},${this.food.y}`);
    }
    if (this.bonusFood) {
      occupied.add(`${this.bonusFood.x},${this.bonusFood.y}`);
    }

    const free = [];
    for (let y = 0; y < GRID_COUNT; y++) {
      for (let x = 0; x < GRID_COUNT; x++) {
        if (!occupied.has(`${x},${y}`)) {
          free.push({ x, y });
        }
      }
    }

    if (free.length === 0) return null;
    return free[Math.floor(Math.random() * free.length)];
  }

  getSnapshot() {
    return {
      state: this.state,
      score: this.score,
      highScore: this.highScore,
      foodsEaten: this.foodsEaten,
      level: this.level,
      combo: this.combo,
      maxCombo: this.maxCombo,
      comboRatio: this.comboRemainingMs / COMBO_WINDOW_MS,
      speedProgress: this.getSpeedProgress(),
      bonusFood: this.bonusFood ? { ...this.bonusFood } : null,
      newRecordReached: this.newRecordReached,
      gameOverReason: this.gameOverReason,
      settings: { ...this.settings },
    };
  }
}
