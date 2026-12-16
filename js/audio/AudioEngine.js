export class AudioEngine {
  constructor(initialSettings = {}) {
    this.audioCtx = null;
    this.isPlayingMusic = false;
    this.musicMuted = Boolean(initialSettings.musicMuted);
    this.sfxMuted = Boolean(initialSettings.sfxMuted);

    this.stepIndex = 0;
    this.schedulerTimer = null;
    this.speedProgress = 0; // 0..1 arası oyun hızı ilerlemesi

    // 32 adımlı klasik 8-bit atari melodisi (Hz, 0 = es)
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
      this.audioCtx.resume().catch(() => {});
    }
  }

  setSpeedProgress(progress) {
    this.speedProgress = Math.min(1, Math.max(0, progress));
  }

  setMusicMuted(muted) {
    this.musicMuted = Boolean(muted);
  }

  setSfxMuted(muted) {
    this.sfxMuted = Boolean(muted);
  }

  _playTone(freq, type, durationSec, volume, startOffset = 0, freqEnd = null) {
    if (!this.audioCtx || freq <= 0) return;

    const startTime = this.audioCtx.currentTime + startOffset;
    const osc = this.audioCtx.createOscillator();
    const gain = this.audioCtx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    if (freqEnd !== null && freqEnd > 0) {
      osc.frequency.exponentialRampToValueAtTime(freqEnd, startTime + durationSec);
    }

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(volume, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    osc.connect(gain);
    gain.connect(this.audioCtx.destination);

    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.025);
  }

  _playNoiseBurst(durationSec, volume, highpassHz = 1200, startOffset = 0) {
    if (!this.audioCtx) return;

    const sampleRate = this.audioCtx.sampleRate;
    const length = Math.max(1, Math.floor(sampleRate * durationSec));
    const buffer = this.audioCtx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const startTime = this.audioCtx.currentTime + startOffset;
    const source = this.audioCtx.createBufferSource();
    source.buffer = buffer;

    const filter = this.audioCtx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.setValueAtTime(highpassHz, startTime);

    const gain = this.audioCtx.createGain();
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.audioCtx.destination);

    source.start(startTime);
    source.stop(startTime + durationSec + 0.02);
  }

  _scheduleNextMusicStep() {
    if (!this.isPlayingMusic) return;

    if (!this.musicMuted && this.audioCtx) {
      const idx = this.stepIndex % this.melody.length;
      const leadFreq = this.melody[idx];
      const bassFreq = this.bass[idx];

      this._playTone(leadFreq, "square", 0.13, 0.036);
      this._playTone(bassFreq, "triangle", 0.15, 0.052);

      // Her çift adımda çok hafif retro hi-hat dokunuşu
      if (idx % 2 === 1) {
        this._playNoiseBurst(0.025, 0.012, 5500);
      }
    }

    this.stepIndex = (this.stepIndex + 1) % this.melody.length;

    // Oyun hızlandıkça müziğin temposu da gerilimi artıracak şekilde hafifçe hızlanır
    const stepMs = Math.round(175 - this.speedProgress * 45);
    this.schedulerTimer = window.setTimeout(
      () => this._scheduleNextMusicStep(),
      stepMs
    );
  }

  startMusic() {
    this.ensureContext();
    if (this.isPlayingMusic) return;

    this.isPlayingMusic = true;
    this.stepIndex = 0;
    this._scheduleNextMusicStep();
  }

  stopMusic() {
    this.isPlayingMusic = false;
    if (this.schedulerTimer !== null) {
      window.clearTimeout(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  playTurn() {
    if (this.sfxMuted) return;
    this.ensureContext();
    this._playTone(220, "triangle", 0.035, 0.02, 0, 260);
  }

  playEat(combo = 1) {
    if (this.sfxMuted) return;
    this.ensureContext();
    const pitchBoost = Math.pow(1.06, Math.min(combo - 1, 5));
    this._playTone(523 * pitchBoost, "square", 0.075, 0.055, 0);
    this._playTone(784 * pitchBoost, "square", 0.11, 0.06, 0.055);
  }

  playBonus() {
    if (this.sfxMuted) return;
    this.ensureContext();
    const notes = [587, 740, 880, 1175];
    notes.forEach((freq, i) => {
      this._playTone(freq, "square", 0.11, 0.06, i * 0.055);
      this._playTone(freq * 0.5, "triangle", 0.12, 0.05, i * 0.055);
    });
  }

  playLevelUp() {
    if (this.sfxMuted) return;
    this.ensureContext();
    const notes = [440, 554, 659, 880];
    notes.forEach((freq, i) => {
      this._playTone(freq, "triangle", 0.14, 0.065, i * 0.07);
    });
  }

  playGameOver() {
    if (this.sfxMuted) return;
    this.ensureContext();

    // Kısa çarpışma vurgusu + klasik alçalan 4 notalı kaybetme melodisi
    this._playNoiseBurst(0.14, 0.075, 450, 0);

    const notes = [
      { freq: 392, offset: 0.04, duration: 0.14 },
      { freq: 330, offset: 0.17, duration: 0.14 },
      { freq: 262, offset: 0.3, duration: 0.16 },
      { freq: 196, offset: 0.44, duration: 0.38 },
    ];

    notes.forEach(({ freq, offset, duration }) => {
      this._playTone(freq, "sawtooth", duration, 0.075, offset);
    });
  }
}
