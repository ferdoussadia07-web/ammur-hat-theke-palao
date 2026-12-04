import { toBn } from "./bn";

/* ------------------------------------------------------------------ */
/*  World constants (logical units; scaled to fit any screen)          */
/* ------------------------------------------------------------------ */
export const W = 450;
export const H = 800;
const WALL_BOTTOM = 280;
const PLAY_TOP = 330;
const PLAY_BOTTOM = 760;
const AMMU_Y = 132;
const MAX_LIVES = 3;
const STUDY_TIME = 5;

const ANGRY_LINES = [
  "আবার মোবাইল!",
  "দাঁড়া তুই!",
  "পড়া নাই, খালি ফোন!",
  "এদিকে আয় বলছি!",
  "চোখ নষ্ট হবে!",
  "আজকে তোর খবর আছে!",
  "ফোনটা দে!",
  "কয়টা বাজে খেয়াল আছে?",
  "রেজাল্ট দিলে বুঝবি!",
  "পালাবি কোথায়?",
];
const HAPPY_LINES = ["শাবাশ!", "এই তো লক্ষ্মী!", "মন দিয়ে পড়!"];
const SANDAL_COLORS = ["#1e6fd9", "#e53935", "#2e9e44", "#f57c00", "#8e24aa"];

type Sandal = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  color: string;
  dropping: boolean;
  alpha: number;
  dead: boolean;
};
type Popup = { x: number; y: number; text: string; ttl: number; max: number; color: string; size: number };
type Particle = { x: number; y: number; vx: number; vy: number; ttl: number; max: number; color: string; r: number };
type PowerUp = { x: number; y: number; ttl: number; age: number };
type Phase = "idle" | "play" | "paused" | "dying" | "over";

export type GameResult = { score: number; time: number; books: number };

export interface GameCallbacks {
  onGameOver: (result: GameResult) => void;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/* ------------------------------------------------------------------ */
/*  Tiny WebAudio sound kit (no asset files needed)                    */
/* ------------------------------------------------------------------ */
class Sfx {
  private ctx: AudioContext | null = null;
  muted = false;

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AC) this.ctx = new AC();
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  private noise(dur: number, vol: number, filterType: BiquadFilterType, f0: number, f1?: number) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    const t0 = ctx.currentTime;
    filter.frequency.setValueAtTime(f0, t0);
    if (f1) filter.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(t0);
  }

  whoosh() {
    this.noise(0.22, 0.25, "bandpass", 400, 2200);
  }
  hit() {
    this.noise(0.14, 0.9, "lowpass", 2500, 300);
    this.tone(160, 0.18, "square", 0.25, 55);
  }
  power() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.12, "triangle", 0.25, undefined, i * 0.08));
  }
  levelUp() {
    this.tone(220, 0.25, "sawtooth", 0.12, 330);
  }
  gameOver() {
    this.tone(330, 0.7, "sawtooth", 0.2, 80);
  }
}

/* ------------------------------------------------------------------ */
/*  The game                                                           */
/* ------------------------------------------------------------------ */
export class Game {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private font: string;
  private cb: GameCallbacks;
  private sfx = new Sfx();
  private raf = 0;
  private lastTs = 0;
  private dpr = 1;
  private scale = 1;
  private ox = 0;
  private oy = 0;
  private bg: HTMLCanvasElement | null = null;
  private keys = new Set<string>();
  private target: { x: number; y: number } | null = null;
  private pointerDown = false;
  private clock = 0; // always-running animation clock

  // round state
  private phase: Phase = "idle";
  private t = 0;
  private bonus = 0;
  private lives = MAX_LIVES;
  private books = 0;
  private level = 0;
  private player = { x: W / 2, y: 640, vx: 0, vy: 0, invuln: 0, hitAnim: 0 };
  private ammu = { x: W / 2, armT: 0, speech: "", speechT: 0 };
  private sandals: Sandal[] = [];
  private popups: Popup[] = [];
  private particles: Particle[] = [];
  private power: PowerUp | null = null;
  private nextThrow = 1;
  private nextPower = 9;
  private nextSpeech = 0.6;
  private study = 0;
  private shake = 0;
  private flash = 0;
  private dyingT = 0;

  constructor(canvas: HTMLCanvasElement, fontFamily: string, cb: GameCallbacks) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas not supported");
    this.ctx = ctx;
    this.font = fontFamily;
    this.cb = cb;

    window.addEventListener("resize", this.resize);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);

    this.resize();
    this.ammu.speech = "মোবাইল রাখ বলছি!";
    this.ammu.speechT = 9999;
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.resize);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.canvas.removeEventListener("pointercancel", this.onPointerUp);
  }

  setMuted(m: boolean) {
    this.sfx.muted = m;
  }

  get isPlaying() {
    return this.phase === "play";
  }

  start() {
    this.sfx.unlock();
    this.phase = "play";
    this.t = 0;
    this.bonus = 0;
    this.lives = MAX_LIVES;
    this.books = 0;
    this.level = 0;
    this.player = { x: W / 2, y: 640, vx: 0, vy: 0, invuln: 1, hitAnim: 0 };
    this.ammu = { x: W / 2, armT: 0, speech: "দাঁড়া, আসতেছি!", speechT: 1.6 };
    this.sandals = [];
    this.popups = [];
    this.particles = [];
    this.power = null;
    this.nextThrow = 1.1;
    this.nextPower = rand(8, 11);
    this.nextSpeech = 3;
    this.study = 0;
    this.shake = 0;
    this.flash = 0;
    this.target = null;
    this.keys.clear();
  }

  pause() {
    if (this.phase === "play") this.phase = "paused";
  }
  resume() {
    if (this.phase === "paused") {
      this.phase = "play";
      this.lastTs = 0;
    }
  }

  private get score() {
    return Math.floor(this.t * 10) + this.bonus;
  }

  /* ----------------------------- input ----------------------------- */
  private onKeyDown = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (["arrowleft", "arrowright", "arrowup", "arrowdown", "a", "d", "w", "s"].includes(k)) {
      this.keys.add(k);
      if (this.phase === "play") e.preventDefault();
    }
  };
  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.key.toLowerCase());
  };
  private onBlur = () => {
    this.keys.clear();
  };

  private toWorld(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left - this.ox) / this.scale,
      y: (e.clientY - rect.top - this.oy) / this.scale,
    };
  }
  private setTarget(e: PointerEvent) {
    const p = this.toWorld(e);
    // On touch, keep the kid a bit above the finger so it stays visible.
    const lift = e.pointerType === "touch" ? 70 : 0;
    this.target = { x: p.x, y: p.y - lift };
  }
  private onPointerDown = (e: PointerEvent) => {
    this.pointerDown = true;
    this.sfx.unlock();
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    this.setTarget(e);
  };
  private onPointerMove = (e: PointerEvent) => {
    if (this.pointerDown || e.pointerType === "mouse") this.setTarget(e);
  };
  private onPointerUp = () => {
    this.pointerDown = false;
  };

  /* ----------------------------- layout ---------------------------- */
  private resize = () => {
    const cw = window.innerWidth;
    const ch = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.canvas.width = Math.round(cw * this.dpr);
    this.canvas.height = Math.round(ch * this.dpr);
    this.canvas.style.width = `${cw}px`;
    this.canvas.style.height = `${ch}px`;
    this.scale = Math.min(cw / W, ch / H);
    this.ox = (cw - W * this.scale) / 2;
    this.oy = (ch - H * this.scale) / 2;
    this.bg = null; // rebuild at new resolution
  };

  /* ----------------------------- loop ------------------------------ */
  private frame = (ts: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = this.lastTs ? Math.min((ts - this.lastTs) / 1000, 1 / 20) : 0;
    this.lastTs = ts;
    if (document.hidden) return;
    this.update(dt);
    this.render();
  };

  private update(dt: number) {
    this.clock += dt;
    this.shake = Math.max(0, this.shake - dt);
    this.flash = Math.max(0, this.flash - dt);

    if (this.phase === "paused") return;

    this.updateEffects(dt);

    if (this.phase === "idle" || this.phase === "over") {
      // gentle idle animation behind the menus
      this.ammu.x = W / 2 + Math.sin(this.clock * 0.8) * 70;
      return;
    }

    if (this.phase === "dying") {
      this.updateSandals(dt, false);
      this.dyingT -= dt;
      if (this.dyingT <= 0) {
        this.phase = "over";
        this.cb.onGameOver({ score: this.score, time: Math.floor(this.t), books: this.books });
      }
      return;
    }

    // ---- play ----
    this.t += dt;
    const t = this.t;
    const p = this.player;

    // difficulty level-ups every 20s
    const lvl = Math.floor(t / 20);
    if (lvl > this.level) {
      this.level = lvl;
      this.addPopup(W / 2, 300, "আম্মু আরো রেগে গেছে! 😡", "#ff5252", 24, 1.6);
      this.shake = 0.25;
      this.sfx.levelUp();
    }

    // player movement
    let ix = 0;
    let iy = 0;
    if (this.keys.has("arrowleft") || this.keys.has("a")) ix -= 1;
    if (this.keys.has("arrowright") || this.keys.has("d")) ix += 1;
    if (this.keys.has("arrowup") || this.keys.has("w")) iy -= 1;
    if (this.keys.has("arrowdown") || this.keys.has("s")) iy += 1;
    const px0 = p.x;
    const py0 = p.y;
    if (ix || iy) {
      this.target = null;
      const len = Math.hypot(ix, iy);
      p.x += (ix / len) * 400 * dt;
      p.y += (iy / len) * 400 * dt;
    } else if (this.target) {
      const tx = clamp(this.target.x, 26, W - 26);
      const ty = clamp(this.target.y, PLAY_TOP + 30, PLAY_BOTTOM - 20);
      const dx = tx - p.x;
      const dy = ty - p.y;
      const d = Math.hypot(dx, dy);
      const step = Math.min(d, 560 * dt);
      if (d > 0.5) {
        p.x += (dx / d) * step;
        p.y += (dy / d) * step;
      }
    }
    p.x = clamp(p.x, 26, W - 26);
    p.y = clamp(p.y, PLAY_TOP + 30, PLAY_BOTTOM - 20);
    if (dt > 0) {
      p.vx = (p.x - px0) / dt;
      p.vy = (p.y - py0) / dt;
    }
    p.invuln = Math.max(0, p.invuln - dt);
    p.hitAnim = Math.max(0, p.hitAnim - dt);

    // Ammu follows the kid along the top
    const a = this.ammu;
    const ammuSpeed = 80 + t * 2.5;
    const adx = clamp(p.x, 80, W - 80) - a.x;
    a.x += clamp(adx, -ammuSpeed * dt, ammuSpeed * dt);
    a.armT = Math.max(0, a.armT - dt);
    a.speechT -= dt;

    // study mode countdown
    if (this.study > 0) {
      this.study -= dt;
      if (this.study <= 0) {
        this.say("আবার ফোন হাতে?!", 1.8);
        this.nextThrow = 0.6;
      }
    }

    // throwing
    if (this.study <= 0) {
      this.nextThrow -= dt;
      if (this.nextThrow <= 0) {
        this.throwSandals();
        this.nextThrow = Math.max(0.3, 1.25 - t * 0.018) * rand(0.8, 1.2);
      }
      this.nextSpeech -= dt;
      if (this.nextSpeech <= 0) {
        this.say(pick(ANGRY_LINES), 1.6);
        this.nextSpeech = rand(3, 6);
      }
    }

    this.updateSandals(dt, true);

    // power-up "পড়তে বস!"
    if (this.power) {
      this.power.ttl -= dt;
      this.power.age += dt;
      if (this.power.ttl <= 0) this.power = null;
      else if (Math.hypot(this.power.x - p.x, this.power.y - (p.y - 10)) < 52) this.collectPower();
    } else if (this.study <= 0) {
      this.nextPower -= dt;
      if (this.nextPower <= 0) {
        let x = 0;
        let y = 0;
        // spawn away from the player so it takes a little risk to grab
        for (let i = 0; i < 10; i++) {
          x = rand(70, W - 70);
          y = rand(PLAY_TOP + 60, PLAY_BOTTOM - 40);
          if (Math.hypot(x - p.x, y - p.y) > 160) break;
        }
        this.power = { x, y, ttl: 6, age: 0 };
        this.nextPower = rand(12, 18);
      }
    }
  }

  private updateSandals(dt: number, collide: boolean) {
    const p = this.player;
    for (const s of this.sandals) {
      if (s.dropping) {
        s.vy += 1400 * dt;
        s.alpha -= dt * 1.3;
        if (s.alpha <= 0) s.dead = true;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.rot += s.vr * dt;
      if (s.y > H + 50 || s.y < -80 || s.x < -60 || s.x > W + 60) s.dead = true;
      if (collide && !s.dropping && p.invuln <= 0 && Math.hypot(s.x - p.x, s.y - (p.y - 8)) < 30) {
        this.hit(s);
      }
    }
    this.sandals = this.sandals.filter((s) => !s.dead);
  }

  private updateEffects(dt: number) {
    for (const pp of this.popups) {
      pp.ttl -= dt;
      pp.y -= 40 * dt;
    }
    this.popups = this.popups.filter((pp) => pp.ttl > 0);
    for (const pt of this.particles) {
      pt.ttl -= dt;
      pt.vy += 600 * dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
    }
    this.particles = this.particles.filter((pt) => pt.ttl > 0);
  }

  private say(text: string, dur: number) {
    this.ammu.speech = text;
    this.ammu.speechT = dur;
  }

  private throwSandals() {
    const t = this.t;
    const p = this.player;
    const a = this.ammu;
    let n = 1;
    if (t > 20) n = Math.random() < 0.4 ? 2 : 1;
    if (t > 45) n = Math.random() < 0.5 ? 2 : Math.random() < 0.4 ? 3 : 1;
    if (t > 80) n = 1 + Math.floor(Math.random() * 3);

    const speed = Math.min(260 + t * 8, 720);
    const hx = a.x + 38;
    const hy = AMMU_Y + 10;
    // later on, Ammu starts predicting where you are running to
    const lead = Math.min(t / 70, 1) * 0.8;
    const dist = Math.hypot(p.x - hx, p.y - hy);
    const aimX = p.x + p.vx * lead * (dist / speed);
    const aimY = p.y - 8 + p.vy * lead * (dist / speed);
    const base = Math.atan2(aimY - hy, aimX - hx) + rand(-0.08, 0.08);
    for (let i = 0; i < n; i++) {
      const ang = base + (i - (n - 1) / 2) * 0.24;
      this.sandals.push({
        x: hx,
        y: hy,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        rot: rand(0, Math.PI * 2),
        vr: rand(9, 15) * (Math.random() < 0.5 ? -1 : 1),
        color: pick(SANDAL_COLORS),
        dropping: false,
        alpha: 1,
        dead: false,
      });
    }
    a.armT = 0.25;
    this.sfx.whoosh();
  }

  private hit(s: Sandal) {
    const p = this.player;
    s.dropping = true;
    s.vx = -s.vx * 0.25;
    s.vy = -380;
    this.lives -= 1;
    p.invuln = 1.6;
    p.hitAnim = 0.7;
    this.shake = 0.4;
    this.flash = 0.25;
    this.addPopup(p.x, p.y - 60, "ঠাস!", "#ff1744", 40, 0.9);
    for (let i = 0; i < 14; i++) {
      this.particles.push({
        x: p.x,
        y: p.y - 30,
        vx: rand(-260, 260),
        vy: rand(-420, -120),
        ttl: rand(0.4, 0.8),
        max: 0.8,
        color: pick(["#ffeb3b", "#ff9800", "#ffffff"]),
        r: rand(3, 6),
      });
    }
    this.sfx.hit();
    try {
      navigator.vibrate?.(140);
    } catch {
      /* ignore */
    }
    if (this.lives <= 0) {
      this.phase = "dying";
      this.dyingT = 1.1;
      this.power = null;
      this.say("এবার বুঝছিস?", 9999);
      this.sfx.gameOver();
    } else {
      this.say(pick(["লাগছে? ভালো হইছে!", "আরো খাবি?", "পড়তে বস!"]), 1.4);
    }
  }

  private collectPower() {
    if (!this.power) return;
    const { x, y } = this.power;
    this.power = null;
    this.books += 1;
    this.bonus += 50;
    this.study = STUDY_TIME;
    for (const s of this.sandals) {
      if (!s.dropping) {
        s.dropping = true;
        s.vx *= 0.2;
        s.vy = -150;
      }
    }
    this.say(pick(HAPPY_LINES) + " 😊", STUDY_TIME);
    this.addPopup(x, y - 30, "+৫০ পড়তে বসলাম! 📖", "#2e7d32", 22, 1.4);
    for (let i = 0; i < 18; i++) {
      this.particles.push({
        x,
        y,
        vx: rand(-220, 220),
        vy: rand(-380, -80),
        ttl: rand(0.5, 1),
        max: 1,
        color: pick(["#fff176", "#81c784", "#4fc3f7"]),
        r: rand(3, 5),
      });
    }
    this.sfx.power();
  }

  private addPopup(x: number, y: number, text: string, color: string, size: number, ttl: number) {
    this.popups.push({ x, y, text, color, size, ttl, max: ttl });
  }

  /* ----------------------------- render ---------------------------- */
  private f(weight: number, size: number) {
    return `${weight} ${size}px ${this.font}`;
  }

  private render() {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    let sx = 0;
    let sy = 0;
    if (this.shake > 0) {
      const m = this.shake * 22;
      sx = rand(-m, m);
      sy = rand(-m, m);
    }
    const k = this.dpr * this.scale;
    ctx.setTransform(k, 0, 0, k, (this.ox + sx) * this.dpr, (this.oy + sy) * this.dpr);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.clip();

    if (!this.bg) this.bg = this.buildBackground();
    ctx.drawImage(this.bg, 0, 0, W, H);
    this.drawClock();

    this.drawAmmu();
    if (this.power) this.drawPower(this.power);
    this.drawPlayer();
    for (const s of this.sandals) this.drawSandal(s);
    this.drawParticles();
    this.drawPopups();
    this.drawSpeech();

    if (this.phase === "play" || this.phase === "dying" || this.phase === "paused") this.drawHud();

    if (this.flash > 0) {
      ctx.fillStyle = `rgba(255,0,0,${this.flash * 1.2})`;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  }

  private buildBackground(): HTMLCanvasElement {
    const res = Math.max(1, Math.min(3, this.dpr * this.scale));
    const c = document.createElement("canvas");
    c.width = Math.round(W * res);
    c.height = Math.round(H * res);
    const g = c.getContext("2d")!;
    g.scale(res, res);

    // wall
    const wall = g.createLinearGradient(0, 0, 0, WALL_BOTTOM);
    wall.addColorStop(0, "#f7e3bd");
    wall.addColorStop(1, "#efd2a0");
    g.fillStyle = wall;
    g.fillRect(0, 0, W, WALL_BOTTOM);
    g.fillStyle = "rgba(255,255,255,0.18)";
    for (let x = 0; x < W; x += 36) g.fillRect(x, 0, 14, WALL_BOTTOM);

    // window with grill
    g.fillStyle = "#7a4a26";
    g.fillRect(18, 52, 104, 140);
    const sky = g.createLinearGradient(0, 60, 0, 184);
    sky.addColorStop(0, "#7cc6ff");
    sky.addColorStop(1, "#c9ecff");
    g.fillStyle = sky;
    g.fillRect(26, 60, 88, 124);
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.arc(52, 100, 12, 0, Math.PI * 2);
    g.arc(66, 96, 15, 0, Math.PI * 2);
    g.arc(82, 102, 11, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#3e2a1a";
    g.lineWidth = 3;
    for (let x = 40; x < 114; x += 15) {
      g.beginPath();
      g.moveTo(x, 60);
      g.lineTo(x, 184);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(26, 122);
    g.lineTo(114, 122);
    g.stroke();

    // calendar
    g.fillStyle = "#ffffff";
    g.fillRect(352, 130, 70, 80);
    g.fillStyle = "#e53935";
    g.fillRect(352, 130, 70, 20);
    g.fillStyle = "#555";
    for (let r = 0; r < 4; r++) for (let col = 0; col < 5; col++) g.fillRect(358 + col * 12, 158 + r * 12, 7, 6);

    // skirting
    g.fillStyle = "#8d5a33";
    g.fillRect(0, WALL_BOTTOM - 10, W, 12);

    // mosaic floor
    const tile = 50;
    for (let y = WALL_BOTTOM + 2; y < H; y += tile) {
      for (let x = 0; x < W; x += tile) {
        const even = (Math.floor(x / tile) + Math.floor((y - WALL_BOTTOM) / tile)) % 2 === 0;
        g.fillStyle = even ? "#ece6da" : "#ddd3c1";
        g.fillRect(x, y, tile, tile);
        // speckles
        g.fillStyle = "rgba(120,100,80,0.15)";
        for (let i = 0; i < 6; i++) g.fillRect(x + ((i * 17 + y) % tile), y + ((i * 29 + x) % tile), 2, 2);
      }
    }
    // rug
    g.fillStyle = "#b23a48";
    roundRect(g, 95, 520, 260, 150, 16);
    g.fill();
    g.strokeStyle = "#f2c14e";
    g.lineWidth = 5;
    roundRect(g, 107, 532, 236, 126, 10);
    g.stroke();
    g.strokeStyle = "rgba(242,193,78,0.6)";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(225, 545);
    g.lineTo(330, 595);
    g.lineTo(225, 645);
    g.lineTo(120, 595);
    g.closePath();
    g.stroke();

    // floor shade near wall
    const shade = g.createLinearGradient(0, WALL_BOTTOM, 0, WALL_BOTTOM + 60);
    shade.addColorStop(0, "rgba(0,0,0,0.18)");
    shade.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = shade;
    g.fillRect(0, WALL_BOTTOM, W, 60);
    return c;
  }

  private drawClock() {
    const ctx = this.ctx;
    const cx = 386;
    const cy = 72;
    ctx.fillStyle = "#5d4037";
    ctx.beginPath();
    ctx.arc(cx, cy, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fffdf5";
    ctx.beginPath();
    ctx.arc(cx, cy, 25, 0, Math.PI * 2);
    ctx.fill();
    // hands race faster as the game heats up
    const speed = this.phase === "play" ? 1 + this.t * 0.08 : 0.3;
    const ang = this.clock * speed;
    ctx.strokeStyle = "#222";
    ctx.lineCap = "round";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(ang / 12) * 12, cy + Math.sin(ang / 12) * 12);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(ang) * 19, cy + Math.sin(ang) * 19);
    ctx.stroke();
  }

  private drawAmmu() {
    const ctx = this.ctx;
    const a = this.ammu;
    const happy = this.study > 0 || this.phase === "over" || this.phase === "dying";
    const bob = Math.sin(this.clock * 6) * (happy ? 1 : 2);
    ctx.save();
    ctx.translate(a.x, AMMU_Y + bob);

    // shadow
    ctx.fillStyle = "rgba(0,0,0,0.15)";
    ctx.beginPath();
    ctx.ellipse(0, 150, 60, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // saree
    ctx.fillStyle = "#c2185b";
    ctx.beginPath();
    ctx.moveTo(-28, 30);
    ctx.quadraticCurveTo(-50, 90, -60, 148);
    ctx.lineTo(60, 148);
    ctx.quadraticCurveTo(50, 90, 28, 30);
    ctx.closePath();
    ctx.fill();
    // saree border + pleats
    ctx.fillStyle = "#ffc107";
    ctx.fillRect(-60, 140, 120, 8);
    ctx.strokeStyle = "rgba(0,0,0,0.15)";
    ctx.lineWidth = 2;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 8, 95);
      ctx.lineTo(i * 14, 140);
      ctx.stroke();
    }
    // aanchal across the shoulder
    ctx.fillStyle = "#e91e63";
    ctx.beginPath();
    ctx.moveTo(-30, 30);
    ctx.lineTo(-12, 28);
    ctx.lineTo(42, 96);
    ctx.lineTo(28, 104);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#ffc107";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-12, 28);
    ctx.lineTo(42, 96);
    ctx.stroke();

    // left arm on hip
    ctx.strokeStyle = "#c98c58";
    ctx.lineWidth = 11;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(-26, 38);
    ctx.lineTo(-50, 72);
    ctx.lineTo(-30, 92);
    ctx.stroke();

    // right arm: raised with a sandal, or swinging forward when throwing
    ctx.beginPath();
    ctx.moveTo(26, 38);
    if (happy) {
      ctx.lineTo(44, 74);
      ctx.lineTo(30, 96);
      ctx.stroke();
    } else if (a.armT > 0) {
      ctx.lineTo(46, 56);
      ctx.lineTo(54, 82);
      ctx.stroke();
    } else {
      ctx.lineTo(48, 14);
      ctx.lineTo(54, -16);
      ctx.stroke();
      this.drawSandalShape(58, -30, 0.5 + Math.sin(this.clock * 10) * 0.15, "#1e6fd9", 0.85);
    }

    // neck + head
    ctx.fillStyle = "#c98c58";
    ctx.fillRect(-7, 20, 14, 14);
    // hair back + bun
    ctx.fillStyle = "#24160f";
    ctx.beginPath();
    ctx.arc(0, -4, 35, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -38, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#d99a63";
    ctx.beginPath();
    ctx.arc(0, 2, 30, 0, Math.PI * 2);
    ctx.fill();
    // hair parting
    ctx.fillStyle = "#24160f";
    ctx.beginPath();
    ctx.ellipse(-14, -22, 20, 10, -0.35, 0, Math.PI * 2);
    ctx.ellipse(14, -22, 20, 10, 0.35, 0, Math.PI * 2);
    ctx.fill();
    // bindi
    ctx.fillStyle = "#d50000";
    ctx.beginPath();
    ctx.arc(0, -9, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#2b1a12";
    ctx.fillStyle = "#2b1a12";
    ctx.lineWidth = 3;
    if (happy) {
      // closed smiling eyes
      ctx.beginPath();
      ctx.arc(-11, 2, 5, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(11, 2, 5, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 12, 8, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
      ctx.fillStyle = "rgba(255,105,135,0.5)";
      ctx.beginPath();
      ctx.arc(-18, 12, 5, 0, Math.PI * 2);
      ctx.arc(18, 12, 5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // angry eyes + eyebrows
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.ellipse(-11, 2, 6, 5, 0, 0, Math.PI * 2);
      ctx.ellipse(11, 2, 6, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#2b1a12";
      const look = clamp((this.player.x - a.x) / 150, -1, 1) * 2;
      ctx.beginPath();
      ctx.arc(-11 + look, 4, 2.8, 0, Math.PI * 2);
      ctx.arc(11 + look, 4, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-19, -8);
      ctx.lineTo(-5, -3);
      ctx.moveTo(19, -8);
      ctx.lineTo(5, -3);
      ctx.stroke();
      // shouting mouth
      const open = a.speechT > 0 ? 4 + Math.abs(Math.sin(this.clock * 18)) * 4 : 3;
      ctx.fillStyle = "#8b1a1a";
      ctx.beginPath();
      ctx.ellipse(0, 17, 7, open, 0, 0, Math.PI * 2);
      ctx.fill();
      // anger mark
      const pulse = 1 + Math.sin(this.clock * 10) * 0.15;
      ctx.save();
      ctx.translate(30, -30);
      ctx.scale(pulse, pulse);
      ctx.strokeStyle = "#ff1744";
      ctx.lineWidth = 3;
      for (let i = 0; i < 4; i++) {
        ctx.rotate(Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(3, 3);
        ctx.quadraticCurveTo(3, 8, 9, 9);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  private drawSpeech() {
    const a = this.ammu;
    if (a.speechT <= 0 || !a.speech) return;
    const ctx = this.ctx;
    ctx.font = this.f(700, 18);
    const tw = ctx.measureText(a.speech).width;
    const bw = tw + 24;
    const bh = 34;
    const right = a.x < W / 2;
    let bx = right ? a.x + 44 : a.x - 44 - bw;
    bx = clamp(bx, 6, W - bw - 6);
    const by = AMMU_Y - 92;
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#333";
    ctx.lineWidth = 2;
    roundRect(ctx, bx, by, bw, bh, 12);
    ctx.fill();
    ctx.stroke();
    // tail
    const tx = right ? bx + 14 : bx + bw - 14;
    ctx.beginPath();
    ctx.moveTo(tx - 7, by + bh - 1);
    ctx.lineTo(right ? tx - 14 : tx + 14, by + bh + 14);
    ctx.lineTo(tx + 7, by + bh - 1);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(tx - 7, by + bh);
    ctx.lineTo(right ? tx - 14 : tx + 14, by + bh + 14);
    ctx.lineTo(tx + 7, by + bh);
    ctx.stroke();
    ctx.fillStyle = "#222";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(a.speech, bx + bw / 2, by + bh / 2 + 1);
  }

  private drawPlayer() {
    const ctx = this.ctx;
    const p = this.player;
    const dizzy = p.hitAnim > 0 || this.phase === "dying" || this.phase === "over";
    if (p.invuln > 0 && this.phase === "play" && Math.floor(p.invuln * 10) % 2 === 0) ctx.globalAlpha = 0.35;
    const moving = Math.hypot(p.vx, p.vy) > 20 && this.phase === "play";
    const step = moving ? Math.sin(this.clock * 22) * 4 : 0;
    ctx.save();
    ctx.translate(p.x, p.y);

    // shadow
    ctx.fillStyle = "rgba(0,0,0,0.2)";
    ctx.beginPath();
    ctx.ellipse(0, 38, 22, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // legs
    ctx.strokeStyle = "#e0ac69";
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-8, 22);
    ctx.lineTo(-8 - step * 0.5, 36 + step * 0.3);
    ctx.moveTo(8, 22);
    ctx.lineTo(8 + step * 0.5, 36 - step * 0.3);
    ctx.stroke();
    // shorts
    ctx.fillStyle = "#37474f";
    roundRect(ctx, -17, 14, 34, 14, 4);
    ctx.fill();
    // t-shirt
    ctx.fillStyle = "#1e88e5";
    roundRect(ctx, -19, -12, 38, 30, 9);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = this.f(700, 12);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("৭", 0, 8);

    // arms to the phone/book
    ctx.strokeStyle = "#e0ac69";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-16, -6);
    ctx.lineTo(-10, 4);
    ctx.moveTo(16, -6);
    ctx.lineTo(10, 4);
    ctx.stroke();

    if (this.study > 0) {
      // open book
      ctx.fillStyle = "#c62828";
      roundRect(ctx, -20, -6, 40, 22, 3);
      ctx.fill();
      ctx.fillStyle = "#fffdf0";
      ctx.fillRect(-18, -4, 17, 18);
      ctx.fillRect(1, -4, 17, 18);
      ctx.strokeStyle = "#9e9e9e";
      ctx.lineWidth = 1;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(-15, 0 + i * 4);
        ctx.lineTo(-4, 0 + i * 4);
        ctx.moveTo(4, 0 + i * 4);
        ctx.lineTo(15, 0 + i * 4);
        ctx.stroke();
      }
    } else {
      // phone with glowing screen
      ctx.fillStyle = "#212121";
      roundRect(ctx, -9, -4, 18, 24, 3);
      ctx.fill();
      const glow = 0.6 + Math.sin(this.clock * 8) * 0.25;
      ctx.fillStyle = `rgba(77,208,225,${glow})`;
      ctx.fillRect(-7, -2, 14, 19);
      ctx.fillStyle = `rgba(77,208,225,0.18)`;
      ctx.beginPath();
      ctx.moveTo(-7, -2);
      ctx.lineTo(-16, -34);
      ctx.lineTo(16, -34);
      ctx.lineTo(7, -2);
      ctx.closePath();
      ctx.fill();
    }

    // head
    ctx.fillStyle = "#f1c27d";
    ctx.beginPath();
    ctx.arc(0, -30, 19, 0, Math.PI * 2);
    ctx.fill();
    // hair
    ctx.fillStyle = "#1b1b1b";
    ctx.beginPath();
    ctx.arc(0, -33, 19, Math.PI * 1.05, Math.PI * 1.95);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-17, -38);
    ctx.lineTo(-6, -30);
    ctx.lineTo(-2, -40);
    ctx.lineTo(6, -31);
    ctx.lineTo(16, -38);
    ctx.lineTo(18, -46);
    ctx.lineTo(-18, -46);
    ctx.closePath();
    ctx.fill();

    // face
    ctx.strokeStyle = "#2b1a12";
    ctx.fillStyle = "#2b1a12";
    ctx.lineWidth = 2.2;
    if (dizzy) {
      for (const ex of [-7, 7]) {
        ctx.beginPath();
        ctx.moveTo(ex - 3.5, -29);
        ctx.lineTo(ex + 3.5, -23);
        ctx.moveTo(ex + 3.5, -29);
        ctx.lineTo(ex - 3.5, -23);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.ellipse(0, -16, 4, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
      // spinning stars
      ctx.font = this.f(700, 14);
      for (let i = 0; i < 3; i++) {
        const an = this.clock * 6 + (i * Math.PI * 2) / 3;
        ctx.fillStyle = "#ffd600";
        ctx.fillText("★", Math.cos(an) * 22, -54 + Math.sin(an) * 6);
      }
    } else {
      ctx.beginPath();
      ctx.arc(-7, -25, 2.3, 0, Math.PI * 2);
      ctx.arc(7, -25, 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      if (this.study > 0) ctx.arc(0, -19, 4, 0.1 * Math.PI, 0.9 * Math.PI);
      else ctx.arc(0, -15, 4, 1.15 * Math.PI, 1.85 * Math.PI);
      ctx.stroke();
      // sweat drop when sandals are flying
      if (this.sandals.length > 0 && this.study <= 0) {
        ctx.fillStyle = "#4fc3f7";
        ctx.beginPath();
        ctx.moveTo(17, -44);
        ctx.quadraticCurveTo(23, -34, 17, -32);
        ctx.quadraticCurveTo(11, -34, 17, -44);
        ctx.fill();
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  private drawSandalShape(x: number, y: number, rot: number, color: string, scale = 1) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(scale, scale);
    // sole (footprint shape)
    ctx.fillStyle = color;
    ctx.strokeStyle = "rgba(0,0,0,0.45)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.bezierCurveTo(13, -22, 14, -6, 11, 2);
    ctx.bezierCurveTo(9, 10, 12, 20, 0, 22);
    ctx.bezierCurveTo(-12, 20, -9, 10, -11, 2);
    ctx.bezierCurveTo(-14, -6, -13, -22, 0, -22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // lighter footbed
    ctx.fillStyle = "rgba(255,255,255,0.25)";
    ctx.beginPath();
    ctx.ellipse(0, -4, 6.5, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    // V strap
    ctx.strokeStyle = "#fafafa";
    ctx.lineWidth = 3.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-10, 4);
    ctx.lineTo(0, -12);
    ctx.lineTo(10, 4);
    ctx.stroke();
    ctx.fillStyle = "#fafafa";
    ctx.beginPath();
    ctx.arc(0, -12, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawSandal(s: Sandal) {
    const ctx = this.ctx;
    if (!s.dropping) {
      // motion blur trail
      const sp = Math.hypot(s.vx, s.vy) || 1;
      for (let i = 2; i >= 1; i--) {
        ctx.globalAlpha = 0.12 * (3 - i);
        this.drawSandalShape(s.x - (s.vx / sp) * i * 14, s.y - (s.vy / sp) * i * 14, s.rot - s.vr * 0.02 * i, s.color);
      }
    }
    ctx.globalAlpha = Math.max(0, s.alpha);
    this.drawSandalShape(s.x, s.y, s.rot, s.color);
    ctx.globalAlpha = 1;
  }

  private drawPower(pw: PowerUp) {
    const ctx = this.ctx;
    if (pw.ttl < 2 && Math.floor(pw.ttl * 8) % 2 === 0) return;
    const bob = Math.sin(pw.age * 5) * 4;
    const pop = Math.min(1, pw.age * 5);
    ctx.save();
    ctx.translate(pw.x, pw.y + bob);
    ctx.scale(pop, pop);
    ctx.shadowColor = "rgba(255,214,0,0.9)";
    ctx.shadowBlur = 18 + Math.sin(pw.age * 8) * 8;
    ctx.fillStyle = "#fff59d";
    ctx.strokeStyle = "#f9a825";
    ctx.lineWidth = 3;
    roundRect(ctx, -64, -22, 128, 44, 14);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.stroke();
    ctx.fillStyle = "#4e342e";
    ctx.font = this.f(700, 19);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("📖 পড়তে বস!", 0, 2);
    // remaining-time bar
    ctx.fillStyle = "rgba(78,52,46,0.25)";
    ctx.fillRect(-50, 16, 100, 3);
    ctx.fillStyle = "#e65100";
    ctx.fillRect(-50, 16, 100 * (pw.ttl / 6), 3);
    ctx.restore();
  }

  private drawParticles() {
    const ctx = this.ctx;
    for (const pt of this.particles) {
      ctx.globalAlpha = Math.max(0, pt.ttl / pt.max);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private drawPopups() {
    const ctx = this.ctx;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const pp of this.popups) {
      const life = pp.ttl / pp.max;
      const grow = life > 0.85 ? 1 + (life - 0.85) * 3 : 1;
      ctx.globalAlpha = Math.min(1, life * 2);
      ctx.font = this.f(700, pp.size * grow);
      ctx.lineWidth = 5;
      ctx.strokeStyle = "#ffffff";
      ctx.strokeText(pp.text, pp.x, pp.y);
      ctx.fillStyle = pp.color;
      ctx.fillText(pp.text, pp.x, pp.y);
    }
    ctx.globalAlpha = 1;
  }

  private drawHud() {
    const ctx = this.ctx;
    // hearts
    for (let i = 0; i < MAX_LIVES; i++) {
      drawHeart(ctx, 26 + i * 32, 26, 12, i < this.lives ? "#e53935" : "rgba(0,0,0,0.18)");
    }
    // score
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.font = this.f(700, 22);
    ctx.lineWidth = 5;
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    const s = `স্কোর ${toBn(this.score)}`;
    ctx.strokeText(s, W - 14, 26);
    ctx.fillStyle = "#3e2723";
    ctx.fillText(s, W - 14, 26);
    ctx.font = this.f(600, 15);
    const tm = `⏱ ${toBn(Math.floor(this.t))} সেকেন্ড`;
    ctx.strokeText(tm, W - 14, 48);
    ctx.fillText(tm, W - 14, 48);

    // study mode bar
    if (this.study > 0) {
      const bw = 200;
      const bx = W / 2 - bw / 2;
      const by = 300;
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      roundRect(ctx, bx - 6, by - 20, bw + 12, 40, 10);
      ctx.fill();
      ctx.fillStyle = "#2e7d32";
      ctx.font = this.f(700, 15);
      ctx.textAlign = "center";
      ctx.fillText("📖 পড়াশোনা মোড — আম্মু খুশি!", W / 2, by - 6);
      ctx.fillStyle = "rgba(0,0,0,0.12)";
      ctx.fillRect(bx, by + 8, bw, 6);
      ctx.fillStyle = "#43a047";
      ctx.fillRect(bx, by + 8, bw * (this.study / STUDY_TIME), 6);
    }
  }
}

/* ------------------------------------------------------------------ */
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawHeart(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, s * 0.9);
  ctx.bezierCurveTo(-s * 1.4, -s * 0.1, -s * 0.8, -s * 1.2, 0, -s * 0.45);
  ctx.bezierCurveTo(s * 0.8, -s * 1.2, s * 1.4, -s * 0.1, 0, s * 0.9);
  ctx.fill();
  ctx.restore();
}
