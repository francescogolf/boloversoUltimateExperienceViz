// Brain "activity" — bottom-center panel. Canvas-based.
// Draws static/img/brain.jpg and spawns glowing white/red/blue circles
// at random points INSIDE the brain silhouette (never on the black background).
// More circles, faster, as kpis.level rises. Purely for fun — no science here.

const IMG_SRC = "/static/img/brain.jpg";
const MASK_W  = 200;          // mask resolution (width); height keeps aspect
const MAX_DOTS = 260;
const COLORS = ["#ffffff", "#ff4757", "#4d6bff"];
// chaos mode only: emoji popping up on the brain alongside the circles
const CHAOS_EMOJI = ["🐴", "🐱", "🐬", "💃", "🕺"];
const EMOJI_SHARE = 0.3;      // fraction of chaos spawns that are emoji
const MAX_EMOJI   = 18;       // max emoji on screen at once
const EMOJI_FONT  = '"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';

// Perf: glow circles and emoji are pre-rendered ONCE into small offscreen
// sprites and blitted with drawImage. Rasterizing color emoji with fillText
// and building a radial gradient per circle every frame dropped chaos mode
// to ~30 fps; with sprites it stays at display rate.
const DOT_SPRITE   = 64;      // px, glow sprite size (radius = DOT_SPRITE/2)
const EMOJI_SPRITE = 128;     // px, emoji sprite size
const CHAOS_HUES   = 12;      // chaos colors quantized to 12 hues (12 sprites)
const _dotSprites = new Map();
const _emojiSprites = new Map();

function dotSprite(col) {
    let s = _dotSprites.get(col);
    if (s) return s;
    s = document.createElement("canvas");
    s.width = s.height = DOT_SPRITE;
    const c = s.getContext("2d");
    const R = DOT_SPRITE / 2;
    const g = c.createRadialGradient(R, R, 0, R, R, R);
    g.addColorStop(0, col);
    g.addColorStop(0.35, col);
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, DOT_SPRITE, DOT_SPRITE);
    _dotSprites.set(col, s);
    return s;
}

function emojiSprite(e) {
    let s = _emojiSprites.get(e);
    if (s) return s;
    s = document.createElement("canvas");
    s.width = s.height = EMOJI_SPRITE;
    const c = s.getContext("2d");
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = Math.round(EMOJI_SPRITE * 0.78) + "px " + EMOJI_FONT;
    c.fillText(e, EMOJI_SPRITE / 2, EMOJI_SPRITE / 2 + EMOJI_SPRITE * 0.04);
    _emojiSprites.set(e, s);
    return s;
}

export class BrainChart {
    constructor(container) {
        this.container = container;
        this.canvas = document.createElement("canvas");
        this.canvas.style.width = "100%";
        this.canvas.style.height = "100%";
        container.appendChild(this.canvas);
        this.ctx = this.canvas.getContext("2d");

        this.dots = [];
        this.points = null;   // [u, v] normalized coords inside the brain
        this.spawnAcc = 0;
        this.lastT = 0;
        this.fit = { x: 0, y: 0, w: 0, h: 0 };

        this.img = new Image();
        this.img.onload = () => {
            this.points = this._buildMask(this.img);
            this._setup();
        };
        this.img.src = IMG_SRC;

        this._setup();
    }

    /* ---- sizing: image fitted (contain) and centered ---- */
    _setup() {
        const r = this.container.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        this.width = r.width;
        this.height = r.height;
        this.canvas.width = this.width * dpr;
        this.canvas.height = this.height * dpr;
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const iw = this.img.naturalWidth || 800;
        const ih = this.img.naturalHeight || 573;
        const s = Math.min(this.width / iw, this.height / ih);
        const w = iw * s, h = ih * s;
        this.fit = { x: (this.width - w) / 2, y: (this.height - h) / 2, w: w, h: h };
    }

    /* ---- brain silhouette mask → list of valid points ---- */
    _buildMask(img) {
        const W = MASK_W;
        const H = Math.round(W * img.naturalHeight / img.naturalWidth);
        const c = document.createElement("canvas");
        c.width = W; c.height = H;
        const cx = c.getContext("2d");
        cx.drawImage(img, 0, 0, W, H);
        const px = cx.getImageData(0, 0, W, H).data;

        // 1. lines: purple pixels are bright in R and/or B
        const line = new Uint8Array(W * H);
        for (let i = 0; i < W * H; i++) {
            if (Math.max(px[i * 4], px[i * 4 + 2]) > 50) line[i] = 1;
        }

        // 2. dilate to close gaps between the wireframe lines
        const R = 4;
        const solid = new Uint8Array(W * H);
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                if (!line[y * W + x]) continue;
                for (let dy = -R; dy <= R; dy++) {
                    const yy = y + dy;
                    if (yy < 0 || yy >= H) continue;
                    for (let dx = -R; dx <= R; dx++) {
                        const xx = x + dx;
                        if (xx >= 0 && xx < W) solid[yy * W + xx] = 1;
                    }
                }
            }
        }

        // 3. flood-fill the background from the borders
        const outside = new Uint8Array(W * H);
        const stack = [];
        const push = (x, y) => {
            const i = y * W + x;
            if (!solid[i] && !outside[i]) { outside[i] = 1; stack.push(i); }
        };
        for (let x = 0; x < W; x++) { push(x, 0); push(x, H - 1); }
        for (let y = 0; y < H; y++) { push(0, y); push(W - 1, y); }
        while (stack.length) {
            const i = stack.pop();
            const x = i % W, y = (i - x) / W;
            if (x > 0) push(x - 1, y);
            if (x < W - 1) push(x + 1, y);
            if (y > 0) push(x, y - 1);
            if (y < H - 1) push(x, y + 1);
        }

        // 4. erode (undo the dilation margin) and collect points
        const E = R + 1;
        const pts = [];
        for (let y = E; y < H - E; y++) {
            for (let x = E; x < W - E; x++) {
                let ok = true;
                for (let dy = -E; dy <= E && ok; dy += E) {
                    for (let dx = -E; dx <= E; dx += E) {
                        if (outside[(y + dy) * W + (x + dx)]) { ok = false; break; }
                    }
                }
                if (ok) pts.push([(x + 0.5) / W, (y + 0.5) / H]);
            }
        }
        return pts;
    }

    _spawn(L, chaosOn) {
        if (!this.points || !this.points.length || this.dots.length >= MAX_DOTS) return;
        const p = this.points[Math.floor(Math.random() * this.points.length)];
        // jitter inside the mask cell
        const u = p[0] + (Math.random() - 0.5) / MASK_W;
        const v = p[1] + (Math.random() - 0.5) / MASK_W;
        if (chaosOn && Math.random() < EMOJI_SHARE &&
            this.dots.filter((d) => d.emoji).length < MAX_EMOJI) {
            this.dots.push({
                u: u, v: v,
                emoji: CHAOS_EMOJI[Math.floor(Math.random() * CHAOS_EMOJI.length)],
                size: 0.06 + Math.random() * 0.05,              // × fit.w
                born: performance.now(),
                life: 1300 + Math.random() * 900,
                spin: (Math.random() - 0.5) * 1.2,
                flip: Math.random() < 0.5,
            });
            return;
        }
        const col = chaosOn
            ? "hsl(" + Math.floor(Math.random() * CHAOS_HUES) * (360 / CHAOS_HUES) + ",90%,60%)"
            : COLORS[Math.floor(Math.random() * COLORS.length)];
        this.dots.push({
            u: u, v: v,
            r: 0.008 + Math.random() * (0.012 + L * 0.012),   // × fit.w
            born: performance.now(),
            life: (1700 - L * 1100) * (0.7 + Math.random() * 0.6),
            col: col,
        });
    }

    /* ---- per-frame update ---- */
    update(kpis) {
        const now = performance.now();
        const dt = this.lastT ? Math.min((now - this.lastT) / 1000, 0.1) : 0;
        this.lastT = now;

        const L = Math.max(0, Math.min(1, kpis.level ?? 0.5));
        const P = kpis.power ?? 1;
        const chaosOn = (kpis.chaos || 0) > 0.5;

        // spawn rate grows ~quadratically with level: ~1.5/s at 0 → ~50/s at 1
        let rate = (1.5 + 48 * L * L) * P;
        if (chaosOn) rate *= 2;
        if (P < 0.5) rate = 0;
        this.spawnAcc += rate * dt;
        while (this.spawnAcc >= 1) {
            this.spawnAcc -= 1;
            this._spawn(L, chaosOn);
        }

        const ctx = this.ctx;
        const f = this.fit;
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, this.width, this.height);
        if (this.img.complete && this.img.naturalWidth) {
            // brain dims with power, like the other panels fade out
            ctx.globalAlpha = 0.25 + 0.75 * Math.max(0, Math.min(1, P));
            ctx.drawImage(this.img, f.x, f.y, f.w, f.h);
            ctx.globalAlpha = 1;
        }

        // glowing circles, additive blending
        ctx.globalCompositeOperation = "lighter";
        const alive = [];
        const emojis = [];
        for (let i = 0; i < this.dots.length; i++) {
            const d = this.dots[i];
            const age = (now - d.born) / d.life;
            if (age >= 1) continue;
            if (d.emoji) { emojis.push(d); alive.push(d); continue; }
            const grow = 1 - Math.pow(1 - Math.min(age / 0.3, 1), 3);   // ease-out
            const alpha = Math.min(age * 8, 1) * (1 - age);
            const x = f.x + d.u * f.w;
            const y = f.y + d.v * f.h;
            const r = Math.max(1, d.r * f.w * (0.35 + 0.65 * grow));

            ctx.globalAlpha = alpha;
            const R = r * 2.2;
            ctx.drawImage(d.sprite || (d.sprite = dotSprite(d.col)), x - R, y - R, 2 * R, 2 * R);
            alive.push(d);
        }
        this.dots = alive;
        ctx.globalCompositeOperation = "source-over";

        // emoji on top (normal blending, so their colors stay true)
        if (emojis.length) {
            for (let i = 0; i < emojis.length; i++) {
                const d = emojis[i];
                const age = (now - d.born) / d.life;
                // pop: overshoot then settle, wobble, fade at the end
                const pop = age < 0.25
                    ? 1.25 * Math.sin((age / 0.25) * Math.PI / 2)
                    : 1.25 - 0.25 * Math.min((age - 0.25) / 0.15, 1);
                const alpha = Math.min(age * 10, 1) * (age > 0.75 ? (1 - age) / 0.25 : 1);
                const px = Math.max(10, d.size * f.w * pop);
                ctx.save();
                ctx.translate(f.x + d.u * f.w, f.y + d.v * f.h);
                ctx.rotate(Math.sin(age * 12) * 0.25 + d.spin * age);
                if (d.flip) ctx.scale(-1, 1);
                ctx.globalAlpha = alpha;
                ctx.drawImage(emojiSprite(d.emoji), -px / 2, -px / 2, px, px);
                ctx.restore();
            }
        }
        ctx.globalAlpha = 1;
    }

    resize() {
        this._setup();
    }
}
