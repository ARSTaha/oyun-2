import { CAMERA_MODES, DIFFICULTIES, WALL_MODES, THEMES } from "../config.js";

export class HUDController {
  constructor(handlers) {
    this.handlers = handlers;

    this.el = {
      score: document.getElementById("scoreValue"),
      highScore: document.getElementById("highScoreValue"),
      level: document.getElementById("levelValue"),
      comboBadge: document.getElementById("comboBadge"),
      comboText: document.getElementById("comboText"),
      comboFill: document.getElementById("comboFill"),
      bonusBar: document.getElementById("bonusBar"),
      bonusFill: document.getElementById("bonusFill"),
      toastLayer: document.getElementById("toastLayer"),

      cameraBtn: document.getElementById("cameraBtn"),
      cameraLabel: document.getElementById("cameraLabel"),
      pauseBtn: document.getElementById("pauseBtn"),
      musicBtn: document.getElementById("musicBtn"),
      sfxBtn: document.getElementById("sfxBtn"),

      overlay: document.getElementById("overlay"),
      overlayCard: document.getElementById("overlayCard"),
      overlayBadge: document.getElementById("overlayBadge"),
      overlayTitle: document.getElementById("overlayTitle"),
      overlaySubtitle: document.getElementById("overlaySubtitle"),
      statsGrid: document.getElementById("statsGrid"),
      statScore: document.getElementById("statScore"),
      statHighScore: document.getElementById("statHighScore"),
      statFoods: document.getElementById("statFoods"),
      statCombo: document.getElementById("statCombo"),
      primaryActionBtn: document.getElementById("primaryActionBtn"),
      overlayHint: document.getElementById("overlayHint"),

      themeGroup: document.getElementById("themeSelector"),
      difficultyGroup: document.getElementById("difficultySelector"),
      wallGroup: document.getElementById("wallSelector"),
      stage: document.getElementById("sceneContainer"),
      dpadButtons: document.querySelectorAll("[data-dir]"),
      fallback: document.getElementById("webglFallback"),
    };

    this.lastScore = -1;
    this.lastHighScore = -1;
    this.lastLevel = -1;
    this.lastCombo = -1;

    this._bindButtons();
    this._bindTouchControls();
  }

  _bindButtons() {
    this.el.cameraBtn.addEventListener("click", () => {
      this.handlers.onCycleCamera?.();
      this.el.cameraBtn.blur();
    });

    this.el.pauseBtn.addEventListener("click", () => {
      this.handlers.onTogglePause?.();
      this.el.pauseBtn.blur();
    });

    this.el.musicBtn.addEventListener("click", () => {
      this.handlers.onToggleMusic?.();
      this.el.musicBtn.blur();
    });

    this.el.sfxBtn.addEventListener("click", () => {
      this.handlers.onToggleSfx?.();
      this.el.sfxBtn.blur();
    });

    this.el.primaryActionBtn.addEventListener("click", () => {
      this.handlers.onPrimaryAction?.();
      this.el.primaryActionBtn.blur();
    });

    this._bindPillGroup(this.el.themeGroup, "theme", (val) => {
      this.handlers.onSettingChange?.("theme", val);
    });
    this._bindPillGroup(this.el.difficultyGroup, "difficulty", (val) => {
      this.handlers.onSettingChange?.("difficulty", val);
    });
    this._bindPillGroup(this.el.wallGroup, "wall", (val) => {
      this.handlers.onSettingChange?.("wallMode", val);
    });
  }

  _bindPillGroup(container, attrName, onSelect) {
    if (!container) return;
    container.addEventListener("click", (event) => {
      const btn = event.target.closest("button[data-value]");
      if (!btn) return;
      onSelect(btn.dataset.value);
      btn.blur();
    });
  }

  _bindTouchControls() {
    const dirMap = {
      up: { x: 0, y: -1 },
      down: { x: 0, y: 1 },
      left: { x: -1, y: 0 },
      right: { x: 1, y: 0 },
    };

    this.el.dpadButtons.forEach((btn) => {
      const trigger = (event) => {
        event.preventDefault();
        const dir = dirMap[btn.dataset.dir];
        if (dir) this.handlers.onDirection?.(dir);
      };
      btn.addEventListener("pointerdown", trigger);
    });

    let touchStartX = 0;
    let touchStartY = 0;
    const minSwipePx = 28;

    this.el.stage.addEventListener(
      "touchstart",
      (event) => {
        if (event.touches.length !== 1) return;
        touchStartX = event.touches[0].clientX;
        touchStartY = event.touches[0].clientY;
      },
      { passive: true }
    );

    this.el.stage.addEventListener(
      "touchend",
      (event) => {
        if (event.changedTouches.length !== 1) return;
        const dx = event.changedTouches[0].clientX - touchStartX;
        const dy = event.changedTouches[0].clientY - touchStartY;
        if (Math.abs(dx) < minSwipePx && Math.abs(dy) < minSwipePx) return;

        if (Math.abs(dx) > Math.abs(dy)) {
          this.handlers.onDirection?.(dx > 0 ? dirMap.right : dirMap.left);
        } else {
          this.handlers.onDirection?.(dy > 0 ? dirMap.down : dirMap.up);
        }
      },
      { passive: true }
    );
  }

  syncSettings(settings) {
    document.documentElement.dataset.theme = settings.theme in THEMES ? settings.theme : "neon";

    this._markActivePill(this.el.themeGroup, settings.theme);
    this._markActivePill(this.el.difficultyGroup, settings.difficulty);
    this._markActivePill(this.el.wallGroup, settings.wallMode);

    const cam = CAMERA_MODES[settings.cameraMode] || CAMERA_MODES.isometric;
    this.el.cameraLabel.textContent = cam.label;

    this.el.musicBtn.classList.toggle("is-muted", settings.musicMuted);
    this.el.musicBtn.setAttribute("aria-pressed", String(!settings.musicMuted));
    this.el.musicBtn.textContent = settings.musicMuted ? "Müzik: Kapalı" : "Müzik: Açık";

    this.el.sfxBtn.classList.toggle("is-muted", settings.sfxMuted);
    this.el.sfxBtn.setAttribute("aria-pressed", String(!settings.sfxMuted));
    this.el.sfxBtn.textContent = settings.sfxMuted ? "Efekt: Kapalı" : "Efekt: Açık";
  }

  _markActivePill(container, activeValue) {
    if (!container) return;
    container.querySelectorAll("button[data-value]").forEach((btn) => {
      const isActive = btn.dataset.value === activeValue;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-pressed", String(isActive));
    });
  }

  updateStats(snapshot) {
    if (snapshot.score !== this.lastScore) {
      this.el.score.textContent = String(snapshot.score);
      this.el.score.classList.remove("pop");
      void this.el.score.offsetWidth;
      this.el.score.classList.add("pop");
      this.lastScore = snapshot.score;
    }

    if (snapshot.highScore !== this.lastHighScore) {
      this.el.highScore.textContent = String(snapshot.highScore);
      this.lastHighScore = snapshot.highScore;
    }

    if (snapshot.level !== this.lastLevel) {
      this.el.level.textContent = `Sv.${snapshot.level}`;
      this.lastLevel = snapshot.level;
    }

    if (snapshot.combo !== this.lastCombo) {
      this.el.comboText.textContent = `x${snapshot.combo}`;
      this.el.comboBadge.classList.toggle("is-active", snapshot.combo > 1);
      this.lastCombo = snapshot.combo;
    }
  }

  updateLiveBars(snapshot) {
    // Kombo zaman çubuğu
    if (snapshot.combo > 1 && snapshot.comboRatio > 0) {
      this.el.comboBadge.classList.add("is-active");
      this.el.comboFill.style.transform = `scaleX(${Math.max(0, Math.min(1, snapshot.comboRatio))})`;
    } else {
      this.el.comboBadge.classList.remove("is-active");
      this.el.comboFill.style.transform = "scaleX(0)";
    }

    // Altın Bonus Yem geri sayım çubuğu
    if (snapshot.bonusFood && snapshot.state === "playing") {
      this.el.bonusBar.classList.remove("hidden");
      const ratio = snapshot.bonusFood.remainingMs / snapshot.bonusFood.totalMs;
      this.el.bonusFill.style.transform = `scaleX(${Math.max(0, Math.min(1, ratio))})`;
    } else {
      this.el.bonusBar.classList.add("hidden");
    }
  }

  renderState(state, snapshot) {
    this.updateStats(snapshot);
    this.updateLiveBars(snapshot);

    this.el.pauseBtn.disabled = state !== "playing" && state !== "paused";
    this.el.pauseBtn.textContent = state === "paused" ? "Devam Et" : "Duraklat";

    if (state === "playing") {
      this.el.overlay.classList.add("hidden");
      return;
    }

    this.el.overlay.classList.remove("hidden");
    this.el.overlayCard.classList.toggle("is-gameover", state === "gameover");
    this.el.overlayCard.classList.toggle("is-paused", state === "paused");

    const diffLabel = (DIFFICULTIES[snapshot.settings.difficulty] || DIFFICULTIES.classic).label;
    const wallLabel = (WALL_MODES[snapshot.settings.wallMode] || WALL_MODES.solid).label;

    if (state === "ready") {
      this.el.overlayBadge.textContent = "3D ARCADE+";
      this.el.overlayTitle.textContent = "Yılan 3D";
      this.el.overlaySubtitle.textContent =
        "Başlamak için bir ok tuşuna, WASD'ye veya aşağıdaki düğmeye basın.";
      this.el.statsGrid.classList.add("hidden");
      this.el.primaryActionBtn.textContent = "Oyunu Başlat";
      this.el.overlayHint.textContent = `${diffLabel} • ${wallLabel} • Kamera değiştirmek için C`;
    } else if (state === "paused") {
      this.el.overlayBadge.textContent = "DURAKLATILDI";
      this.el.overlayTitle.textContent = "Mola Zamanı";
      this.el.overlaySubtitle.textContent =
        "Ayarları değiştirebilir veya kaldığınız yerden devam edebilirsiniz.";
      this.el.statsGrid.classList.add("hidden");
      this.el.primaryActionBtn.textContent = "Devam Et";
      this.el.overlayHint.textContent = "Devam etmek için P veya Boşluk tuşuna basın";
    } else if (state === "gameover") {
      const isWin = snapshot.gameOverReason === "win";
      this.el.overlayBadge.textContent = isWin
        ? "EFSANEVİ ZAFER!"
        : snapshot.newRecordReached
          ? "YENİ REKOR!"
          : "OYUN BİTTİ";
      this.el.overlayTitle.textContent = isWin ? "Tahtayı Tamamladın!" : "Oyun Bitti!";

      const reasonText =
        snapshot.gameOverReason === "wall"
          ? "Duvara çarptınız."
          : snapshot.gameOverReason === "self"
            ? "Kendi kuyruğunuza çarptınız."
            : "Tüm hücreleri doldurdunuz!";
      this.el.overlaySubtitle.textContent = reasonText;

      this.el.statScore.textContent = String(snapshot.score);
      this.el.statHighScore.textContent = String(snapshot.highScore);
      this.el.statFoods.textContent = String(snapshot.foodsEaten);
      this.el.statCombo.textContent = `x${snapshot.maxCombo}`;
      this.el.statsGrid.classList.remove("hidden");

      this.el.primaryActionBtn.textContent = "Tekrar Oyna";
      this.el.overlayHint.textContent = "Yeniden başlamak için Boşluk tuşuna basın";
    }
  }

  showToast(text, variant = "normal") {
    const toast = document.createElement("div");
    toast.className = `toast toast-${variant}`;
    toast.textContent = text;
    this.el.toastLayer.appendChild(toast);

    window.setTimeout(() => {
      toast.remove();
    }, 1150);
  }

  showWebGLFallback(errorMessage) {
    if (this.el.fallback) {
      this.el.fallback.classList.remove("hidden");
      const detail = this.el.fallback.querySelector(".fallback-detail");
      if (detail && errorMessage) {
        detail.textContent = errorMessage;
      }
    }
  }
}
