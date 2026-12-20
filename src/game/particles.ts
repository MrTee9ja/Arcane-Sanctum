export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  endSize: number;
  life: number;
  maxLife: number;
  color: string;
  drag: number;
  additive: boolean;
  shape: 'circle' | 'spark' | 'shard' | 'ring';
  angle: number;
  spin: number;
}

const MAX_PARTICLES = 360;

/**
 * Fixed-capacity ring-buffer particle pool to prevent GC spikes during
 * rapid casting, wall impacts, and enemy burst effects.
 */
export class ParticlePool {
  private readonly items: Particle[] = [];
  private cursor = 0;

  constructor(capacity = MAX_PARTICLES) {
    for (let i = 0; i < capacity; i++) {
      this.items.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        size: 4,
        endSize: 0,
        life: 0,
        maxLife: 0.4,
        color: '#48e5ff',
        drag: 5,
        additive: false,
        shape: 'circle',
        angle: 0,
        spin: 0,
      });
    }
  }

  clear(): void {
    for (let i = 0; i < this.items.length; i++) {
      this.items[i].active = false;
    }
    this.cursor = 0;
  }

  spawn(opts: {
    x: number;
    y: number;
    vx: number;
    vy: number;
    size: number;
    endSize?: number;
    maxLife: number;
    color: string;
    drag?: number;
    additive?: boolean;
    shape?: Particle['shape'];
    angle?: number;
    spin?: number;
  }): void {
    const p = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.items.length;

    p.active = true;
    p.x = opts.x;
    p.y = opts.y;
    p.vx = opts.vx;
    p.vy = opts.vy;
    p.size = opts.size;
    p.endSize = opts.endSize ?? 0;
    p.life = opts.maxLife;
    p.maxLife = opts.maxLife;
    p.color = opts.color;
    p.drag = opts.drag ?? 4.5;
    p.additive = opts.additive ?? false;
    p.shape = opts.shape ?? 'circle';
    p.angle = opts.angle ?? Math.atan2(opts.vy, opts.vx);
    p.spin = opts.spin ?? 0;
  }

  burst(
    x: number,
    y: number,
    count: number,
    opts: {
      colors: ReadonlyArray<string>;
      speedMin: number;
      speedMax: number;
      sizeMin: number;
      sizeMax: number;
      lifeMin: number;
      lifeMax: number;
      drag?: number;
      additive?: boolean;
      shape?: Particle['shape'];
      baseAngle?: number;
      spread?: number;
    },
  ): void {
    const base = opts.baseAngle ?? 0;
    const spread = opts.spread ?? Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const a = base + (Math.random() - 0.5) * spread;
      const spd = opts.speedMin + Math.random() * (opts.speedMax - opts.speedMin);
      const sz = opts.sizeMin + Math.random() * (opts.sizeMax - opts.sizeMin);
      const lf = opts.lifeMin + Math.random() * (opts.lifeMax - opts.lifeMin);
      const color = opts.colors[i % opts.colors.length];
      this.spawn({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: sz,
        endSize: opts.shape === 'ring' ? sz * 2.4 : 0,
        maxLife: lf,
        color,
        drag: opts.drag ?? 5,
        additive: opts.additive ?? false,
        shape: opts.shape ?? 'circle',
        angle: a,
        spin: (Math.random() - 0.5) * 10,
      });
    }
  }

  update(dt: number): void {
    for (let i = 0; i < this.items.length; i++) {
      const p = this.items[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      const damping = Math.exp(-p.drag * dt);
      p.vx *= damping;
      p.vy *= damping;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    // Pass 1: standard opaque particles (shards, chips, debris)
    for (let i = 0; i < this.items.length; i++) {
      const p = this.items[i];
      if (!p.active || p.additive) continue;
      this.drawParticle(ctx, p);
    }

    // Pass 2: luminous arcane particles with soft outer halo & bright core
    for (let i = 0; i < this.items.length; i++) {
      const p = this.items[i];
      if (!p.active || !p.additive) continue;
      this.drawParticle(ctx, p);
    }
    ctx.globalAlpha = 1;
  }

  private drawParticle(ctx: CanvasRenderingContext2D, p: Particle): void {
    const t = 1 - p.life / p.maxLife;
    const alpha = Math.max(0, 1 - t * t);
    const sz = p.size + (p.endSize - p.size) * t;
    if (sz <= 0.2) return;

    if (p.shape === 'ring') {
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(1, (1 - t) * 4.2);
      ctx.beginPath();
      ctx.arc(p.x, p.y, sz, 0, Math.PI * 2);
      ctx.stroke();
      return;
    }

    if (p.additive && p.shape === 'circle') {
      ctx.globalAlpha = alpha * 0.36;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, sz * 1.65, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;

    if (p.shape === 'spark') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.beginPath();
      ctx.ellipse(0, 0, sz * 1.9, sz * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    if (p.shape === 'shard') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.fillRect(-sz * 0.85, -sz * 0.5, sz * 1.7, sz);
      ctx.strokeStyle = '#13151e';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(-sz * 0.85, -sz * 0.5, sz * 1.7, sz);
      ctx.restore();
      return;
    }

    ctx.beginPath();
    ctx.arc(p.x, p.y, sz, 0, Math.PI * 2);
    ctx.fill();
  }
}
