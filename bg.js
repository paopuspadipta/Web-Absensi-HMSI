// Latar dinamis: bola warna melayang + partikel yang saling terhubung & menghindari kursor/jari
(() => {
  const cv = document.getElementById("bg"),
    x = cv.getContext("2d");
  const mob = matchMedia("(max-width:820px)").matches,
    still = matchMedia("(prefers-reduced-motion:reduce)").matches;
  const orbs = [
    {
      c: "10,47,160",
      a: 0.3,
      r: 0.55,
      fx: 0.11,
      fy: 0.09,
      ax: 0.28,
      ay: 0.22,
      ph: 0,
      k: 0.18,
    },
    {
      c: "245,134,52",
      a: 0.28,
      r: 0.42,
      fx: 0.14,
      fy: 0.12,
      ax: 0.32,
      ay: 0.28,
      ph: 2,
      k: -0.22,
    },
    {
      c: "0,166,81",
      a: 0.22,
      r: 0.4,
      fx: 0.1,
      fy: 0.15,
      ax: 0.3,
      ay: 0.3,
      ph: 4,
      k: 0.28,
    },
    {
      c: "238,51,56",
      a: 0.16,
      r: 0.3,
      fx: 0.16,
      fy: 0.1,
      ax: 0.34,
      ay: 0.2,
      ph: 1,
      k: -0.3,
    },
  ];
  const cols = ["10,47,160", "245,134,52", "238,51,56", "0,166,81"];
  let W,
    H,
    P = [],
    mx = -999,
    my = -999,
    px = 0.5,
    py = 0.5,
    tx = 0.5,
    ty = 0.5,
    last = 0;
  function size() {
    const d = Math.min(devicePixelRatio || 1, 1.5);
    W = innerWidth;
    H = innerHeight;
    cv.width = W * d;
    cv.height = H * d;
    x.setTransform(d, 0, 0, d, 0, 0);
    const n = mob ? 24 : 52;
    while (P.length < n)
      P.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 2 + Math.random() * 3.5,
        vx: (Math.random() - 0.5) * 0.25,
        vy: -0.12 - Math.random() * 0.3,
        c: cols[P.length % 4],
      });
  }
  function move(e) {
    mx = e.clientX;
    my = e.clientY;
    tx = mx / W;
    ty = my / H;
  }
  addEventListener("pointermove", move, { passive: true });
  addEventListener("pointerleave", () => {
    mx = my = -999;
  });
  // HP: bar alamat Safari naik-turun / keyboard cuma ubah tinggi -> jangan reset canvas (bikin kedip putih)
  let lw = innerWidth;
  addEventListener("resize", () => {
    if (mob && innerWidth === lw) return;
    lw = innerWidth;
    size();
  });
  function frame(ts) {
    requestAnimationFrame(frame);
    if (document.body.classList.contains("scan-view")) return;
    if (mob && ts - last < 33) return;
    last = ts;
    const t = ts / 1000,
      m = Math.max(W, H);
    px += (tx - px) * 0.04;
    py += (ty - py) * 0.04;
    x.clearRect(0, 0, W, H);
    for (const o of orbs) {
      const cx =
          W * (0.5 + Math.cos(t * o.fx + o.ph) * o.ax + (px - 0.5) * o.k),
        cy = H * (0.5 + Math.sin(t * o.fy + o.ph) * o.ay + (py - 0.5) * o.k),
        r = m * o.r;
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, `rgba(${o.c},${o.a})`);
      g.addColorStop(1, `rgba(${o.c},0)`);
      x.fillStyle = g;
      x.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    for (const p of P) {
      const dx = p.x - mx,
        dy = p.y - my,
        d = Math.hypot(dx, dy);
      if (d < 130 && d > 0) {
        p.x += (dx / d) * (130 - d) * 0.04;
        p.y += (dy / d) * (130 - d) * 0.04;
      }
      p.x += p.vx;
      p.y += p.vy;
      if (p.y < -10) {
        p.y = H + 10;
        p.x = Math.random() * W;
      }
      if (p.x < -10) p.x = W + 10;
      if (p.x > W + 10) p.x = -10;
    }
    x.lineWidth = 1;
    for (let i = 0; i < P.length; i++)
      for (let j = i + 1; j < P.length; j++) {
        const a = P[i],
          b = P[j],
          d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < (mob ? 95 : 130)) {
          x.strokeStyle = `rgba(10,47,160,${(1 - d / (mob ? 95 : 130)) * 0.2})`;
          x.beginPath();
          x.moveTo(a.x, a.y);
          x.lineTo(b.x, b.y);
          x.stroke();
        }
      }
    for (const p of P) {
      x.fillStyle = `rgba(${p.c},.55)`;
      x.beginPath();
      x.arc(p.x, p.y, p.r, 0, 6.283);
      x.fill();
    }
  }
  size();
  still ? frame(0) : requestAnimationFrame(frame);
})();
