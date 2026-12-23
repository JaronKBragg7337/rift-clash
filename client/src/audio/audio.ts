/**
 * All audio is synthesized at runtime with the Web Audio API — there are no
 * sample assets. Champion "voice" lines are formant-ish synth phrases rather
 * than recorded VO, which is the honest limit of procedural generation here.
 */

export type MusicPhase = "menu" | "champ_select" | "laning" | "midgame" | "teamfight" | "victory" | "defeat";

interface Voices {
  master: GainNode;
  sfx: GainNode;
  music: GainNode;
  ambient: GainNode;
  voice: GainNode;
}

export class AudioEngine {
  ctx: AudioContext | null = null;
  private voices: Voices | null = null;
  private musicTimer: number | null = null;
  private currentPhase: MusicPhase | null = null;
  private ambientNodes: AudioNode[] = [];
  private lastPlayTime = new Map<string, number>();
  volumes = { master: 0.7, sfx: 0.8, music: 0.35, ambient: 0.4, voice: 0.8 };
  enabled = true;

  /** Must be called from a user gesture (browser autoplay policy). */
  init() {
    if (this.ctx) return;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return; // no sound support: the game still plays, silently
    this.ctx = new Ctor();
    const master = this.ctx.createGain();
    master.gain.value = this.volumes.master;
    master.connect(this.ctx.destination);

    const mk = (v: number) => {
      const g = this.ctx!.createGain();
      g.gain.value = v;
      g.connect(master);
      return g;
    };
    this.voices = {
      master,
      sfx: mk(this.volumes.sfx),
      music: mk(this.volumes.music),
      ambient: mk(this.volumes.ambient),
      voice: mk(this.volumes.voice)
    };
    this.startAmbient();
  }

  resume() {
    if (this.ctx?.state === "suspended") void this.ctx.resume();
  }

  setVolume(bus: keyof typeof this.volumes, value: number) {
    this.volumes[bus] = value;
    if (!this.voices) return;
    if (bus === "master") this.voices.master.gain.value = value;
    else this.voices[bus].gain.value = value;
  }

  private now(): number {
    return this.ctx?.currentTime ?? 0;
  }

  /** Rate-limits repeated identical sounds so teamfights don't clip. */
  private throttle(key: string, minGap: number): boolean {
    const t = this.now();
    const last = this.lastPlayTime.get(key) ?? -99;
    if (t - last < minGap) return false;
    this.lastPlayTime.set(key, t);
    return true;
  }

  private env(
    dest: AudioNode,
    node: AudioNode,
    gainNode: GainNode,
    attack: number,
    decay: number,
    peak: number,
    startAt = 0
  ) {
    const t = this.now() + startAt;
    gainNode.gain.setValueAtTime(0.0001, t);
    gainNode.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak), t + attack);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    gainNode.connect(dest);
    void node;
    return t;
  }

  private tone(opts: {
    freq: number;
    endFreq?: number;
    type?: OscillatorType;
    attack?: number;
    decay?: number;
    gain?: number;
    bus?: keyof Voices;
    delay?: number;
    detune?: number;
    filterFreq?: number;
    filterQ?: number;
  }) {
    if (!this.ctx || !this.voices || !this.enabled) return;
    const ctx = this.ctx;
    const bus = this.voices[opts.bus ?? "sfx"];
    const osc = ctx.createOscillator();
    osc.type = opts.type ?? "sine";
    const g = ctx.createGain();
    const attack = opts.attack ?? 0.005;
    const decay = opts.decay ?? 0.2;
    const start = this.now() + (opts.delay ?? 0);

    osc.frequency.setValueAtTime(opts.freq, start);
    if (opts.endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endFreq), start + attack + decay);
    }
    if (opts.detune) osc.detune.setValueAtTime(opts.detune, start);

    let chain: AudioNode = g;
    if (opts.filterFreq) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = opts.filterFreq;
      f.Q.value = opts.filterQ ?? 1;
      g.connect(f);
      chain = f;
    }
    chain.connect(bus);

    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, opts.gain ?? 0.2), start + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, start + attack + decay);

    osc.connect(g);
    osc.start(start);
    osc.stop(start + attack + decay + 0.05);
  }

  private noise(opts: {
    duration?: number;
    gain?: number;
    filterFreq?: number;
    filterType?: BiquadFilterType;
    sweepTo?: number;
    bus?: keyof Voices;
    delay?: number;
  }) {
    if (!this.ctx || !this.voices || !this.enabled) return;
    const ctx = this.ctx;
    const dur = opts.duration ?? 0.25;
    const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = opts.filterType ?? "bandpass";
    const start = this.now() + (opts.delay ?? 0);
    filter.frequency.setValueAtTime(opts.filterFreq ?? 900, start);
    if (opts.sweepTo) filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.sweepTo), start + dur);
    filter.Q.value = 1.2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(opts.gain ?? 0.18, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.voices[opts.bus ?? "sfx"]);
    src.start(start);
    src.stop(start + dur + 0.02);
  }

  // ---------------------------------------------------------------- SFX API

  play(kind: string, opts: { distance?: number } = {}) {
    if (!this.ctx || !this.enabled) return;
    // Attenuate by distance from the camera focus so offscreen fights are quieter.
    const atten = opts.distance === undefined ? 1 : Math.max(0.08, 1 - opts.distance / 4200);
    const g = (base: number) => base * atten;

    switch (kind) {
      case "melee_hit":
        if (!this.throttle("melee", 0.04)) return;
        this.noise({ duration: 0.09, gain: g(0.16), filterFreq: 1400, sweepTo: 350 });
        this.tone({ freq: 180, endFreq: 70, type: "triangle", decay: 0.09, gain: g(0.14) });
        break;
      case "ranged_shot":
        if (!this.throttle("shot", 0.04)) return;
        this.tone({ freq: 900, endFreq: 400, type: "sawtooth", decay: 0.1, gain: g(0.07), filterFreq: 2200 });
        break;
      case "champion_death":
        this.tone({ freq: 220, endFreq: 60, type: "sawtooth", decay: 0.85, gain: g(0.22), filterFreq: 900 });
        this.noise({ duration: 0.6, gain: g(0.16), filterFreq: 600, sweepTo: 100 });
        break;
      case "structure_death":
        this.noise({ duration: 1.5, gain: g(0.4), filterFreq: 900, sweepTo: 60, filterType: "lowpass" });
        this.tone({ freq: 90, endFreq: 32, type: "square", decay: 1.4, gain: g(0.3), filterFreq: 420 });
        break;
      case "level_up":
        [523, 659, 784, 1047].forEach((f, i) =>
          this.tone({ freq: f, type: "triangle", attack: 0.01, decay: 0.3, gain: g(0.14), delay: i * 0.06 })
        );
        break;
      case "respawn":
        this.tone({ freq: 300, endFreq: 900, type: "sine", attack: 0.05, decay: 0.5, gain: g(0.14) });
        break;
      case "cast_generic":
        if (!this.throttle("cast", 0.03)) return;
        this.tone({ freq: 620, endFreq: 940, type: "triangle", decay: 0.16, gain: g(0.09) });
        break;
      case "cast_ult":
        this.tone({ freq: 180, endFreq: 640, type: "sawtooth", attack: 0.02, decay: 0.5, gain: g(0.16), filterFreq: 2600 });
        this.tone({ freq: 90, endFreq: 320, type: "sine", decay: 0.6, gain: g(0.12), delay: 0.02 });
        break;
      case "explosion":
        this.noise({ duration: 0.55, gain: g(0.3), filterFreq: 1400, sweepTo: 90, filterType: "lowpass" });
        this.tone({ freq: 140, endFreq: 42, type: "square", decay: 0.45, gain: g(0.2), filterFreq: 600 });
        break;
      case "lightning":
        this.noise({ duration: 0.25, gain: g(0.2), filterFreq: 4200, sweepTo: 1400 });
        this.tone({ freq: 1600, endFreq: 320, type: "sawtooth", decay: 0.2, gain: g(0.09) });
        break;
      case "heal":
        [660, 880, 1100].forEach((f, i) =>
          this.tone({ freq: f, type: "sine", attack: 0.02, decay: 0.4, gain: g(0.09), delay: i * 0.05 })
        );
        break;
      case "shield":
        this.tone({ freq: 420, endFreq: 700, type: "triangle", attack: 0.02, decay: 0.35, gain: g(0.1) });
        break;
      case "stun":
        this.tone({ freq: 240, endFreq: 120, type: "square", decay: 0.28, gain: g(0.12), filterFreq: 900 });
        break;
      case "recall":
        this.tone({ freq: 340, endFreq: 720, type: "sine", attack: 0.25, decay: 1.4, gain: g(0.08) });
        break;
      case "gold":
        this.tone({ freq: 1180, type: "triangle", decay: 0.09, gain: g(0.05) });
        this.tone({ freq: 1560, type: "triangle", decay: 0.07, gain: g(0.04), delay: 0.04 });
        break;
      case "last_hit":
        if (!this.throttle("lasthit", 0.05)) return;
        this.tone({ freq: 1320, type: "sine", decay: 0.08, gain: g(0.06) });
        break;
      case "ping":
        this.tone({ freq: 1000, endFreq: 1500, type: "sine", decay: 0.16, gain: 0.12 });
        this.tone({ freq: 1500, endFreq: 1000, type: "sine", decay: 0.16, gain: 0.1, delay: 0.12 });
        break;
      case "ping_danger":
        [880, 660, 880, 660].forEach((f, i) => this.tone({ freq: f, type: "square", decay: 0.12, gain: 0.1, delay: i * 0.11 }));
        break;
      case "ui_click":
        this.tone({ freq: 720, endFreq: 520, type: "triangle", decay: 0.07, gain: 0.09 });
        break;
      case "ui_hover":
        this.tone({ freq: 1050, type: "sine", decay: 0.045, gain: 0.035 });
        break;
      case "error":
        this.tone({ freq: 200, endFreq: 140, type: "square", decay: 0.18, gain: 0.1 });
        break;
      case "buy":
        [700, 900, 1150].forEach((f, i) => this.tone({ freq: f, type: "triangle", decay: 0.13, gain: 0.09, delay: i * 0.05 }));
        break;
      case "objective_alert":
        [392, 523, 659].forEach((f, i) =>
          this.tone({ freq: f, type: "sawtooth", attack: 0.03, decay: 0.7, gain: 0.11, delay: i * 0.14, filterFreq: 1600 })
        );
        break;
      case "kill_alert":
        this.tone({ freq: 160, endFreq: 400, type: "sawtooth", attack: 0.02, decay: 0.6, gain: 0.16, filterFreq: 1800 });
        break;
      case "victory":
        [523, 659, 784, 1047, 1319].forEach((f, i) =>
          this.tone({ freq: f, type: "triangle", attack: 0.03, decay: 0.9, gain: 0.14, delay: i * 0.14 })
        );
        break;
      case "defeat":
        [392, 349, 294, 220].forEach((f, i) =>
          this.tone({ freq: f, type: "sine", attack: 0.05, decay: 1.1, gain: 0.14, delay: i * 0.24 })
        );
        break;
    }
  }

  /**
   * Champion "bark" — a short synthesized phrase pitched per champion. This
   * stands in for real voice acting, which can't be generated procedurally.
   */
  bark(championId: string, kind: "select" | "attack" | "ability" | "death" | "kill") {
    if (!this.ctx || !this.enabled) return;
    if (!this.throttle(`bark_${championId}_${kind}`, kind === "select" ? 0 : 6)) return;
    let hash = 0;
    for (let i = 0; i < championId.length; i++) hash = (hash * 31 + championId.charCodeAt(i)) >>> 0;
    const baseFreq = 110 + (hash % 90);
    const contour: Record<string, number[]> = {
      select: [1, 1.25, 1.5, 1.33],
      attack: [1, 1.2],
      ability: [1.2, 1],
      death: [1, 0.8, 0.62],
      kill: [1, 1.4, 1.7]
    };
    const steps = contour[kind];
    steps.forEach((mult, i) => {
      this.tone({
        freq: baseFreq * mult,
        endFreq: baseFreq * mult * 0.94,
        type: "sawtooth",
        attack: 0.02,
        decay: 0.16,
        gain: 0.16,
        delay: i * 0.11,
        bus: "voice",
        filterFreq: 950 + (hash % 500),
        filterQ: 6
      });
      this.tone({
        freq: baseFreq * mult * 2.02,
        type: "triangle",
        attack: 0.02,
        decay: 0.13,
        gain: 0.05,
        delay: i * 0.11,
        bus: "voice",
        filterFreq: 2200
      });
    });
  }

  // -------------------------------------------------------------- Ambience

  private startAmbient() {
    if (!this.ctx || !this.voices) return;
    const ctx = this.ctx;
    // Wind bed: filtered noise with a slowly wandering filter.
    const bufferSize = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 380;
    filter.Q.value = 0.6;
    const g = ctx.createGain();
    g.gain.value = 0.09;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.06;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 160;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.voices.ambient);
    src.start();
    lfo.start();
    this.ambientNodes.push(src, lfo);

    // Occasional distant wildlife.
    const chirp = () => {
      if (!this.ctx) return;
      if (Math.random() < 0.55) {
        const f = 1400 + Math.random() * 1600;
        this.tone({ freq: f, endFreq: f * 1.3, type: "sine", attack: 0.01, decay: 0.09, gain: 0.03, bus: "ambient" });
      }
      window.setTimeout(chirp, 2500 + Math.random() * 6000);
    };
    window.setTimeout(chirp, 3000);
  }

  // ----------------------------------------------------------------- Music

  setMusicPhase(phase: MusicPhase) {
    if (this.currentPhase === phase) return;
    this.currentPhase = phase;
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (!this.ctx || !this.voices) return;

    const scales: Record<MusicPhase, number[]> = {
      menu: [220, 261.63, 329.63, 392, 440],
      champ_select: [196, 261.63, 293.66, 349.23, 392],
      laning: [174.61, 220, 261.63, 293.66, 349.23],
      midgame: [164.81, 196, 246.94, 293.66, 329.63],
      teamfight: [146.83, 174.61, 220, 261.63, 293.66],
      victory: [261.63, 329.63, 392, 523.25, 659.25],
      defeat: [130.81, 155.56, 196, 233.08, 261.63]
    };
    const tempo: Record<MusicPhase, number> = {
      menu: 2400,
      champ_select: 2000,
      laning: 2200,
      midgame: 1700,
      teamfight: 900,
      victory: 700,
      defeat: 2600
    };
    const notes = scales[phase];
    let step = 0;

    const playStep = () => {
      if (!this.enabled) return;
      const root = notes[step % notes.length];
      const intensity = phase === "teamfight" ? 1 : phase === "midgame" ? 0.75 : 0.55;
      // Bass pulse
      this.tone({ freq: root / 2, type: "sine", attack: 0.08, decay: 1.2, gain: 0.16 * intensity, bus: "music" });
      // Pad chord
      this.tone({ freq: root, type: "triangle", attack: 0.4, decay: 1.6, gain: 0.09 * intensity, bus: "music" });
      this.tone({ freq: root * 1.5, type: "triangle", attack: 0.5, decay: 1.5, gain: 0.06 * intensity, bus: "music" });
      // Melodic accent
      if (step % 2 === 0) {
        const mel = notes[(step * 3 + 2) % notes.length] * 2;
        this.tone({ freq: mel, type: "sine", attack: 0.03, decay: 0.55, gain: 0.06 * intensity, bus: "music", delay: 0.25 });
      }
      if (phase === "teamfight") {
        this.noise({ duration: 0.14, gain: 0.05, filterFreq: 220, filterType: "lowpass", bus: "music" });
      }
      step++;
    };
    playStep();
    this.musicTimer = window.setInterval(playStep, tempo[phase]);
  }

  stopMusic() {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    this.currentPhase = null;
  }
}

export const audio = new AudioEngine();
