// Built-in holiday music runs through one master bus so the visuals can react to it
// and the recorder can capture it.

const BPM = 128;
const BEAT = 60 / BPM;

// [midi note, beats] for the chorus, in C major.
const A = [[76, 1], [76, 1], [76, 2], [76, 1], [76, 1], [76, 2], [76, 1], [79, 1], [72, 1.5], [74, 0.5], [76, 4]];
const B1 = [[77, 1], [77, 1], [77, 1.5], [77, 0.5], [77, 1], [76, 1], [76, 1], [76, 0.5], [76, 0.5]];
const MELODY = [
  ...A, ...B1, [76, 1], [74, 1], [74, 1], [76, 1], [74, 2], [79, 2],
  ...A, ...B1, [79, 1], [79, 1], [77, 1], [74, 1], [72, 4],
];
// One root per bar (16 bars).
const BASS = [48, 48, 48, 48, 53, 48, 55, 55, 48, 48, 48, 48, 53, 48, 55, 48];

const freq = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class Music {
  constructor() {
    this.ctx = null;
    this.mode = null; // 'track' | 'synth'
    this.playing = false;
    this.defaultTrackUrl = "/t/audio/video-background.mp3";
    this.defaultTrackName = "原视频背景音乐片段";
    this.trackName = this.defaultTrackName;
  }

  ensure() {
    if (this.ctx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.9;
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.75;
    this.bins = new Uint8Array(this.analyser.frequencyBinCount);
    this.recordDest = this.ctx.createMediaStreamDestination();
    this.master.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);
    this.master.connect(this.recordDest);

    // A gentle room so the music box doesn't sound dry.
    this.reverb = this.ctx.createConvolver();
    this.reverb.buffer = this.impulse(2.2);
    this.wet = this.ctx.createGain();
    this.wet.gain.value = 0.28;
    this.reverb.connect(this.wet).connect(this.master);
    this.synthBus = this.ctx.createGain();
    this.synthBus.gain.value = 0.55;
    this.synthBus.connect(this.master);
    this.synthBus.connect(this.reverb);
  }

  impulse(seconds) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    return buf;
  }

  // ---------- built-in synth ----------
  async playBuiltin() {
    this.ensure();
    await this.ctx.resume();
    this.pauseTrack();
    this.mode = "synth";
    this.trackName = "";
    if (this.timer) return;
    const start = this.ctx.currentTime + 0.12;
    this.melodyTime = start;
    this.melodyIdx = 0;
    this.bassTime = start;
    this.bassIdx = 0;
    this.timer = setInterval(() => this.schedule(), 40);
    this.playing = true;
  }

  stopSynth() {
    clearInterval(this.timer);
    this.timer = null;
  }

  schedule() {
    const horizon = this.ctx.currentTime + 0.35;
    while (this.melodyTime < horizon) {
      const [note, beats] = MELODY[this.melodyIdx % MELODY.length];
      this.bell(freq(note), this.melodyTime, 0.32);
      if (beats >= 1 && this.melodyIdx % 2 === 0) this.jingle(this.melodyTime);
      this.melodyTime += beats * BEAT;
      this.melodyIdx++;
    }
    while (this.bassTime < horizon) {
      const root = BASS[this.bassIdx % BASS.length];
      this.pluck(freq(root), this.bassTime, 0.22);
      this.pluck(freq(root + 7), this.bassTime + 2 * BEAT, 0.16);
      this.bassTime += 4 * BEAT;
      this.bassIdx++;
    }
  }

  bell(f, t, vol) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    g.connect(this.synthBus);
    // Music-box timbre: fundamental plus an inharmonic shimmer.
    [[1, 1], [2.01, 0.35], [4.2, 0.12]].forEach(([ratio, amp]) => {
      const o = ctx.createOscillator();
      const og = ctx.createGain();
      o.type = "sine";
      o.frequency.value = f * ratio;
      og.gain.value = amp;
      o.connect(og).connect(g);
      o.start(t);
      o.stop(t + 1.7);
    });
  }

  pluck(f, t, vol) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "triangle";
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    o.connect(g).connect(this.synthBus);
    o.start(t);
    o.stop(t + 1.2);
  }

  jingle(t) {
    const ctx = this.ctx;
    this.noise ??= (() => {
      const b = ctx.createBuffer(1, ctx.sampleRate * 0.3, ctx.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      return b;
    })();
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 7000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    src.connect(hp).connect(g).connect(this.synthBus);
    src.start(t);
    src.stop(t + 0.3);
  }

  async playTrack() {
    return this.playSource(this.defaultTrackUrl, this.defaultTrackName);
  }

  async playSource(source, name) {
    this.ensure();
    await this.ctx.resume();
    this.stopSynth();
    if (!this.audioEl) {
      this.audioEl = new Audio();
      this.audioEl.loop = true;
      this.fileSource = this.ctx.createMediaElementSource(this.audioEl);
      this.fileSource.connect(this.master);
    }
    this.audioEl.src = source;
    this.trackName = name;
    this.mode = "track";
    await this.audioEl.play();
    this.playing = true;
  }

  pauseTrack() {
    if (this.audioEl) this.audioEl.pause();
  }

  // ---------- transport ----------
  async toggle() {
    if (this.playing) {
      this.stopSynth();
      this.pauseTrack();
      this.playing = false;
      return false;
    }
    if (this.mode === "track" && this.audioEl) {
      await this.ctx.resume();
      await this.audioEl.play();
      this.playing = true;
    } else if (this.mode === "synth") {
      await this.playBuiltin();
    } else {
      await this.playTrack();
    }
    return true;
  }

  // 0..1, weighted towards bass so the tree "breathes" on the beat.
  level() {
    if (!this.ctx || !this.playing) return 0;
    this.analyser.getByteFrequencyData(this.bins);
    let sum = 0;
    const n = 24;
    for (let i = 1; i <= n; i++) sum += this.bins[i];
    return Math.min(1, sum / (n * 200));
  }
}
