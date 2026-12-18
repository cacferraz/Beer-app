/**
 * Motor de simulação da cerveja.
 *
 * A tela inteira é o "copo": paredes nas laterais e no fundo, e a borda
 * superior do celular é a boca do copo. O líquido sempre mantém a superfície
 * perpendicular à gravidade (vetor g em coordenadas de tela). O volume é
 * conservado, exceto quando a superfície passa da "borda" — aí a cerveja
 * escorre para fora (ou desce goela abaixo, se você virar o celular 😉).
 */

type Pt = { x: number; y: number };

interface Bubble {
  x: number;
  y: number;
  r: number;
  sp: number;
  ph: number;
}
interface Drop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
}
interface FoamBlob {
  u: number;
  v: number;
  r: number;
  a: number;
}
interface Bokeh {
  x: number;
  y: number;
  r: number;
  hue: number;
  ph: number;
}
interface Droplet {
  x: number;
  y: number;
  r: number;
}

const FULL = 0.9; // fração da tela ocupada pela cerveja quando "cheio" (o resto é colarinho/vazio)
const TAU = Math.PI * 2;

const wrap = (a: number) => {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
};

export class BeerEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private W = 1;
  private H = 1;
  private dpr = 1;
  private raf = 0;
  private last = 0;
  private time = 0;

  // gravidade (ângulo do vetor "para baixo" em coordenadas de tela; PI/2 = em pé)
  private ang = Math.PI / 2;
  private angVel = 0;
  private targetAng = Math.PI / 2;

  private volume = 0; // fração da área da tela
  private filling = false;
  private d = 0; // posição da superfície ao longo de g (relativa ao centro)
  private waveAmp = 2;
  private lastReported = -1;
  private lastReportedFilling = false;

  private bubbles: Bubble[] = [];
  private drops: Drop[] = [];
  private foam: FoamBlob[] = [];
  private bokeh: Bokeh[] = [];
  private droplets: Droplet[] = [];

  onLevel?: (level: number, filling: boolean) => void;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d")!;
    for (let i = 0; i < 140; i++) {
      this.foam.push({
        u: (Math.random() * 2 - 1) * 1,
        v: Math.random(),
        r: 2 + Math.random() * 7,
        a: 0.15 + Math.random() * 0.35,
      });
    }
    for (let i = 0; i < 14; i++) {
      this.bokeh.push({
        x: Math.random(),
        y: Math.random(),
        r: 0.08 + Math.random() * 0.18,
        hue: 20 + Math.random() * 30,
        ph: Math.random() * TAU,
      });
    }
    for (let i = 0; i < 38; i++) {
      this.droplets.push({
        x: Math.random(),
        y: Math.random(),
        r: 1.5 + Math.random() * 3.5,
      });
    }
    this.resize();
  }

  /* ----------------------------- API pública ----------------------------- */

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = window.innerWidth;
    this.H = window.innerHeight;
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    this.canvas.style.width = this.W + "px";
    this.canvas.style.height = this.H + "px";
  }

  /** gx, gy: direção "para baixo" no referencial da tela (y para baixo). */
  setGravity(gx: number, gy: number) {
    if (Math.hypot(gx, gy) < 0.12) return; // celular deitado: direção indefinida
    this.targetAng = Math.atan2(gy, gx);
  }

  refill() {
    this.filling = true;
    this.reportLevel();
  }

  get level() {
    return Math.min(1, this.volume / FULL);
  }

  start() {
    this.last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.033, (now - this.last) / 1000);
      this.last = now;
      this.update(dt);
      this.draw();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.raf);
  }

  /* ------------------------------ Geometria ------------------------------ */

  private s(x: number, y: number, gx: number, gy: number) {
    return (x - this.W / 2) * gx + (y - this.H / 2) * gy;
  }

  /** Área (normalizada) da tela onde s >= d */
  private area(d: number, gx: number, gy: number) {
    const { W, H } = this;
    const poly: Pt[] = [
      { x: 0, y: 0 },
      { x: W, y: 0 },
      { x: W, y: H },
      { x: 0, y: H },
    ];
    const out: Pt[] = [];
    for (let i = 0; i < 4; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % 4];
      const fa = this.s(a.x, a.y, gx, gy) - d;
      const fb = this.s(b.x, b.y, gx, gy) - d;
      if (fa >= 0) out.push(a);
      if ((fa >= 0) !== (fb >= 0)) {
        const t = fa / (fa - fb);
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    }
    let sum = 0;
    for (let i = 0; i < out.length; i++) {
      const a = out[i];
      const b = out[(i + 1) % out.length];
      sum += a.x * b.y - b.x * a.y;
    }
    return Math.abs(sum / 2) / (W * H);
  }

  /** Encontra d tal que area(d) = volume */
  private solveD(volume: number, gx: number, gy: number) {
    const R = Math.hypot(this.W, this.H) / 2;
    let lo = -R;
    let hi = R;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (this.area(mid, gx, gy) > volume) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }

  /* ------------------------------- Física -------------------------------- */

  private update(dt: number) {
    this.time += dt;
    const { W, H } = this;

    // mola amortecida: a superfície "balança" quando o celular se mexe
    const diff = wrap(this.targetAng - this.ang);
    this.angVel += (diff * 55 - this.angVel * 5.5) * dt;
    this.ang += this.angVel * dt;
    this.ang = wrap(this.ang);

    const gx = Math.cos(this.ang);
    const gy = Math.sin(this.ang);

    // enchendo
    const before = this.volume;
    if (this.filling) {
      this.volume += 0.2 * dt;
      if (this.volume >= FULL) {
        this.volume = FULL;
        this.filling = false;
      }
    }

    // capacidade máxima nesta inclinação: superfície passando pelo ponto mais baixo da borda
    const sL = this.s(0, 0, gx, gy);
    const sR = this.s(W, 0, gx, gy);
    const dLip = Math.max(sL, sR);
    const vMax = this.area(dLip, gx, gy);

    if (this.volume > vMax) {
      const spilled = this.volume - vMax;
      this.volume = vMax;
      const lipX = sL > sR ? 0 : W;
      const n = spilled * 900;
      let count = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
      if (count > 14) count = 14;
      for (let i = 0; i < count; i++) {
        const sp = 90 + Math.random() * 180;
        this.drops.push({
          x: lipX + (Math.random() - 0.5) * 10,
          y: 0,
          vx: gx * sp + -gy * (Math.random() - 0.5) * 120,
          vy: gy * sp + gx * (Math.random() - 0.5) * 120,
          r: 2 + Math.random() * 4.5,
        });
      }
    }
    if (!this.filling && this.volume < 0.002) this.volume = 0;

    // amplitude das ondas
    const moving = Math.abs(this.angVel) * 5 + Math.abs(this.volume - before) * 900;
    const target = (1.5 + Math.min(18, moving)) * Math.min(1, this.volume * 8);
    const rate = target > this.waveAmp ? 10 : 1.4;
    this.waveAmp += (target - this.waveAmp) * Math.min(1, dt * rate);

    this.d = this.solveD(this.volume, gx, gy);

    // bolhas subindo (contra a gravidade)
    const want = this.volume > 0.01 ? Math.round(18 + this.volume * 70) : 0;
    let tries = 0;
    while (this.bubbles.length < want && tries++ < 6) {
      const x = Math.random() * W;
      const y = Math.random() * H;
      if (this.s(x, y, gx, gy) > this.d + 30) {
        this.bubbles.push({
          x,
          y,
          r: 0.8 + Math.random() * 2.6,
          sp: 25 + Math.random() * 60,
          ph: Math.random() * TAU,
        });
      }
    }
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      const k = b.sp * (0.6 + b.r * 0.25);
      const wob = Math.sin(this.time * 3 + b.ph) * 12;
      b.x += (-gx * k + -gy * wob) * dt;
      b.y += (-gy * k + gx * wob) * dt;
      if (this.s(b.x, b.y, gx, gy) < this.d + 2 || b.x < -5 || b.x > W + 5 || b.y < -5 || b.y > H + 5) {
        this.bubbles.splice(i, 1);
      }
    }
    if (this.volume <= 0) this.bubbles.length = 0;

    // gotas caindo
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const p = this.drops[i];
      p.vx += gx * 2200 * dt;
      p.vy += gy * 2200 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.x < -60 || p.x > W + 60 || p.y < -60 || p.y > H + 60) this.drops.splice(i, 1);
    }

    this.reportLevel();
  }

  private reportLevel() {
    const lvl = Math.round(this.level * 100);
    if (lvl !== this.lastReported || this.filling !== this.lastReportedFilling) {
      this.lastReported = lvl;
      this.lastReportedFilling = this.filling;
      this.onLevel?.(lvl / 100, this.filling);
    }
  }

  /* ------------------------------ Desenho -------------------------------- */

  private wave(u: number, t: number) {
    return Math.sin(u * 0.02 + t * 2.6) * 0.6 + Math.sin(u * 0.047 - t * 1.9) * 0.4;
  }

  private surfacePath(dd: number, amp: number, phase: number, gx: number, gy: number) {
    const { ctx, W, H } = this;
    const cx = W / 2;
    const cy = H / 2;
    const L = Math.hypot(W, H);
    const tx = -gy;
    const ty = gx;
    const N = 48;
    ctx.beginPath();
    let fx = 0;
    let fy = 0;
    let lx = 0;
    let ly = 0;
    for (let i = 0; i <= N; i++) {
      const u = -L / 2 + (i / N) * L;
      const o = dd + this.wave(u, this.time + phase) * amp;
      const x = cx + tx * u + gx * o;
      const y = cy + ty * u + gy * o;
      if (i === 0) {
        ctx.moveTo(x, y);
        fx = x;
        fy = y;
      } else ctx.lineTo(x, y);
      lx = x;
      ly = y;
    }
    ctx.lineTo(lx + gx * L * 2, ly + gy * L * 2);
    ctx.lineTo(fx + gx * L * 2, fy + gy * L * 2);
    ctx.closePath();
  }

  private draw() {
    const { ctx, W, H, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const gx = Math.cos(this.ang);
    const gy = Math.sin(this.ang);
    const tx = -gy;
    const ty = gx;
    const cx = W / 2;
    const cy = H / 2;
    const L = Math.hypot(W, H);
    const t = this.time;

    // ---- fundo (bar escuro com bokeh) ----
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#1d1209");
    bg.addColorStop(1, "#0d0804");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    for (const b of this.bokeh) {
      const x = (b.x + Math.sin(t * 0.1 + b.ph) * 0.03) * W;
      const y = (b.y + Math.cos(t * 0.13 + b.ph) * 0.03) * H;
      const r = b.r * Math.max(W, H) * 0.5;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `hsla(${b.hue}, 90%, 55%, 0.16)`);
      g.addColorStop(1, `hsla(${b.hue}, 90%, 55%, 0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }

    const vol = this.volume;
    if (vol > 0) {
      const foamT = Math.min(1, vol / 0.18) * Math.min(H, 700) * 0.055;
      const d = this.d;

      // ---- colarinho (espuma) ----
      this.surfacePath(d - foamT, this.waveAmp * 0.8, 0.7, gx, gy);
      const fg = ctx.createLinearGradient(
        cx + gx * (d - foamT),
        cy + gy * (d - foamT),
        cx + gx * d,
        cy + gy * d
      );
      fg.addColorStop(0, "#fffaf0");
      fg.addColorStop(1, "#f0d99a");
      ctx.fillStyle = fg;
      ctx.fill();

      // ---- cerveja ----
      this.surfacePath(d, this.waveAmp, 0, gx, gy);
      const bgrad = ctx.createLinearGradient(
        cx + gx * d,
        cy + gy * d,
        cx + gx * (d + Math.max(H, W) * 0.95),
        cy + gy * (d + Math.max(H, W) * 0.95)
      );
      bgrad.addColorStop(0, "#fbd04c");
      bgrad.addColorStop(0.25, "#f2a81c");
      bgrad.addColorStop(0.7, "#d27a0a");
      bgrad.addColorStop(1, "#9a4d06");
      ctx.fillStyle = bgrad;
      ctx.fill();

      ctx.save();
      ctx.clip();

      // brilho logo abaixo da espuma
      const glow = ctx.createLinearGradient(
        cx + gx * d,
        cy + gy * d,
        cx + gx * (d + 120),
        cy + gy * (d + 120)
      );
      glow.addColorStop(0, "rgba(255,240,170,0.45)");
      glow.addColorStop(1, "rgba(255,240,170,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);

      // bolhas
      for (const b of this.bubbles) {
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, TAU);
        ctx.fillStyle = "rgba(255,246,210,0.28)";
        ctx.fill();
        ctx.lineWidth = 0.8;
        ctx.strokeStyle = "rgba(255,250,225,0.7)";
        ctx.stroke();
      }
      ctx.restore();

      // bolhinhas da espuma
      ctx.save();
      this.surfacePath(d - foamT, this.waveAmp * 0.8, 0.7, gx, gy);
      ctx.clip();
      for (const f of this.foam) {
        const u = f.u * (L / 2);
        const o = d - foamT + f.v * (foamT + 6);
        const x = cx + tx * u + gx * o;
        const y = cy + ty * u + gy * o;
        ctx.beginPath();
        ctx.arc(x, y, f.r * (0.6 + foamT / 50), 0, TAU);
        ctx.fillStyle = `rgba(190,150,70,${f.a * 0.18})`;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = `rgba(255,255,255,${f.a})`;
        ctx.stroke();
      }
      ctx.restore();

      // fio de luz na linha da espuma
      ctx.beginPath();
      const a = -L / 2;
      ctx.moveTo(cx + tx * a + gx * (d - foamT), cy + ty * a + gy * (d - foamT));
      ctx.lineTo(cx - tx * a + gx * (d - foamT), cy - ty * a + gy * (d - foamT));
      ctx.strokeStyle = "rgba(255,255,255,0.0)";
      ctx.stroke();

      // ---- jato de cerveja enchendo ----
      if (this.filling && gy > 0.5) {
        const sy = cy + d / gy - foamT * 0.3;
        if (sy > 0) {
          const w = 14 + Math.sin(t * 14) * 2.5;
          const sg = ctx.createLinearGradient(cx - w, 0, cx + w, 0);
          sg.addColorStop(0, "#d98a10");
          sg.addColorStop(0.5, "#ffd45a");
          sg.addColorStop(1, "#d98a10");
          ctx.fillStyle = sg;
          ctx.beginPath();
          ctx.moveTo(cx - w, -4);
          ctx.lineTo(cx + w, -4);
          ctx.lineTo(cx + w * 0.8, sy);
          ctx.lineTo(cx - w * 0.8, sy);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // ---- gotas derramando ----
    for (const p of this.drops) {
      const sp = Math.hypot(p.vx, p.vy);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, p.r * (1 + sp / 1400), p.r, Math.atan2(p.vy, p.vx), 0, TAU);
      ctx.fillStyle = "rgba(244,170,30,0.92)";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(p.x - p.r * 0.3, p.y - p.r * 0.3, p.r * 0.3, 0, TAU);
      ctx.fillStyle = "rgba(255,255,255,0.7)";
      ctx.fill();
    }

    this.drawGlass();
  }

  /** Efeitos de vidro por cima de tudo (fixos na tela, como o copo) */
  private drawGlass() {
    const { ctx, W, H } = this;

    // condensação
    for (const dr of this.droplets) {
      const x = dr.x * W;
      const y = dr.y * H;
      const g = ctx.createRadialGradient(x - dr.r * 0.3, y - dr.r * 0.3, 0, x, y, dr.r);
      g.addColorStop(0, "rgba(255,255,255,0.35)");
      g.addColorStop(0.6, "rgba(255,255,255,0.08)");
      g.addColorStop(1, "rgba(255,255,255,0.18)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, dr.r, 0, TAU);
      ctx.fill();
    }

    // reflexos verticais
    const l = ctx.createLinearGradient(0, 0, W * 0.16, 0);
    l.addColorStop(0, "rgba(255,255,255,0.22)");
    l.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = l;
    ctx.fillRect(0, 0, W * 0.16, H);

    const r = ctx.createLinearGradient(W, 0, W * 0.9, 0);
    r.addColorStop(0, "rgba(255,255,255,0.14)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = r;
    ctx.fillRect(W * 0.9, 0, W * 0.1, H);

    ctx.fillStyle = "rgba(255,255,255,0.1)";
    ctx.fillRect(W * 0.2, H * 0.06, 5, H * 0.5);
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.fillRect(W * 0.2 + 12, H * 0.1, 2.5, H * 0.3);

    // fundo grosso do copo
    const baseH = Math.max(34, H * 0.055);
    const bs = ctx.createLinearGradient(0, H - baseH, 0, H);
    bs.addColorStop(0, "rgba(255,255,255,0.1)");
    bs.addColorStop(1, "rgba(200,230,255,0.28)");
    ctx.fillStyle = bs;
    ctx.fillRect(0, H - baseH, W, baseH);
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.fillRect(0, H - baseH, W, 1.5);

    // borda do copo (aro no topo)
    const rim = ctx.createLinearGradient(0, 0, 0, 36);
    rim.addColorStop(0, "rgba(255,255,255,0.35)");
    rim.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = rim;
    ctx.fillRect(0, 0, W, 36);

    // vinheta
    const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.4, W / 2, H / 2, Math.hypot(W, H) * 0.62);
    v.addColorStop(0, "rgba(0,0,0,0)");
    v.addColorStop(1, "rgba(0,0,0,0.4)");
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
  }
}
