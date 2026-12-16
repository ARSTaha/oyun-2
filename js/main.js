import { DIRECTIONS, CAMERA_ORDER } from "./config.js";
import { GameEngine } from "./engine/GameEngine.js";
import { AudioEngine } from "./audio/AudioEngine.js";
import { SceneManager } from "./scene/SceneManager.js";
import { HUDController } from "./ui/HUDController.js";

function bootstrap() {
  const container = document.getElementById("sceneContainer");

  let audio;
  let scene;
  let hud;

  const engine = new GameEngine({
    onSettingsChange(settings, key, value) {
      hud?.syncSettings(settings);
      if (key === "theme") scene?.applyTheme(value);
      if (key === "wallMode") scene?.setWallMode(value);
      if (key === "cameraMode") scene?.setCameraMode(value);
      if (key === "musicMuted") audio?.setMusicMuted(value);
      if (key === "sfxMuted") audio?.setSfxMuted(value);
      if (engine.state !== "playing") {
        hud?.renderState(engine.state, engine.getSnapshot());
      }
    },

    onStateChange(state, snapshot) {
      hud?.renderState(state, snapshot);
      if (state === "playing") {
        audio?.setSpeedProgress(snapshot.speedProgress);
        audio?.startMusic();
      } else {
        audio?.stopMusic();
      }
    },

    onTurn() {
      audio?.playTurn();
    },

    onEat({ position, points, combo, isNewRecord, snapshot }) {
      audio?.setSpeedProgress(snapshot.speedProgress);
      audio?.playEat(combo);
      scene?.triggerEatEffect(position, false);
      hud?.updateStats(snapshot);
      hud?.showToast(
        combo > 1 ? `+${points} (KOMBO x${combo}!)` : `+${points}`,
        combo > 1 ? "combo" : "normal"
      );
      if (isNewRecord) {
        hud?.showToast("YENİ REKOR!", "record");
      }
    },

    onBonusSpawn() {
      hud?.showToast("ALTIN YEM ÇIKTI!", "bonus");
    },

    onBonusEat({ position, points, combo, isNewRecord, snapshot }) {
      audio?.playBonus();
      scene?.triggerEatEffect(position, true);
      hud?.updateStats(snapshot);
      hud?.showToast(
        combo > 1 ? `ALTIN +${points} (x${combo})` : `ALTIN +${points}!`,
        "bonus"
      );
      if (isNewRecord) {
        hud?.showToast("YENİ REKOR!", "record");
      }
    },

    onLevelUp({ level }) {
      audio?.playLevelUp();
      hud?.showToast(`SEVİYE ${level}! HIZ ARTTI`, "level");
    },

    onGameOver({ head, snapshot }) {
      audio?.playGameOver();
      if (head) {
        scene?.triggerCrashEffect(head);
      }
      hud?.renderState("gameover", snapshot);
    },

    onTick(snapshot) {
      hud?.updateStats(snapshot);
    },
  });

  audio = new AudioEngine(engine.settings);

  hud = new HUDController({
    onDirection(dir) {
      engine.queueDirection(dir);
    },
    onSettingChange(key, value) {
      engine.updateSetting(key, value);
    },
    onCycleCamera() {
      const idx = CAMERA_ORDER.indexOf(engine.settings.cameraMode);
      const next = CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length];
      engine.updateSetting("cameraMode", next);
    },
    onTogglePause() {
      engine.togglePause();
    },
    onToggleMusic() {
      engine.updateSetting("musicMuted", !engine.settings.musicMuted);
    },
    onToggleSfx() {
      engine.updateSetting("sfxMuted", !engine.settings.sfxMuted);
    },
    onPrimaryAction() {
      if (engine.state === "ready") {
        engine.start({ x: 1, y: 0 });
      } else if (engine.state === "paused") {
        engine.resume();
      } else if (engine.state === "gameover") {
        engine.restart();
      }
    },
  });

  hud.syncSettings(engine.settings);
  hud.renderState(engine.state, engine.getSnapshot());

  try {
    scene = new SceneManager(container, engine.settings);
  } catch (err) {
    console.error("WebGL 3D sahnesi başlatılamadı:", err);
    hud.showWebGLFallback(err?.message || "Tarayıcınız WebGL desteğini etkinleştiremedi.");
    return;
  }

  // Klavye kısayolları
  document.addEventListener("keydown", (event) => {
    if (event.code === "Space" || event.key === " ") {
      event.preventDefault();
      if (engine.state === "gameover") {
        engine.restart();
      } else if (engine.state === "ready") {
        engine.start({ x: 1, y: 0 });
      } else if (engine.state === "paused") {
        engine.resume();
      }
      return;
    }

    if (event.key === "p" || event.key === "P" || event.key === "Escape") {
      if (engine.state === "playing" || engine.state === "paused") {
        event.preventDefault();
        engine.togglePause();
      }
      return;
    }

    if (event.key === "c" || event.key === "C") {
      event.preventDefault();
      const idx = CAMERA_ORDER.indexOf(engine.settings.cameraMode);
      const next = CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length];
      engine.updateSetting("cameraMode", next);
      return;
    }

    if (event.key === "m" || event.key === "M") {
      event.preventDefault();
      engine.updateSetting("musicMuted", !engine.settings.musicMuted);
      return;
    }

    const dir = DIRECTIONS[event.key];
    if (dir) {
      event.preventDefault();
      engine.queueDirection(dir);
    }
  });

  // Sekme değişince otomatik duraklat
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && engine.state === "playing") {
      engine.pause();
    }
  });

  window.addEventListener("resize", () => {
    scene.resize();
  });

  // Ana 60+ FPS döngüsü (sabit mantık adımı + yumuşak 3D interpolasyon)
  let lastTime = performance.now();
  function frame(now) {
    const deltaMs = now - lastTime;
    lastTime = now;

    const { alpha } = engine.update(deltaMs);
    const deltaSec = Math.min(Math.max(deltaMs / 1000, 0), 0.1);

    scene.render(engine, alpha, deltaSec);
    hud.updateLiveBars(engine.getSnapshot());

    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

bootstrap();
