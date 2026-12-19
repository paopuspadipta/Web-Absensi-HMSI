/* ===== Audit log: antrian lokal, dikirim ke database saat tersambung ===== */
const perf = { rtt: null, res: [], at: 0, fps: 0 };
const LQ = "hmsi_logq",
  recentLog = {},
  BAD = [502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 540];
let dbDown = false,
  downAt = 0,
  flushing = false,
  nextFlush = 0,
  onDb = null;
const qGet = () => {
  try {
    return JSON.parse(localStorage.getItem(LQ) || "[]");
  } catch {
    return [];
  }
};
const qSet = (a) => {
  try {
    localStorage.setItem(LQ, JSON.stringify(a.slice(-200)));
  } catch {}
};
function logEv(level, kategori, pesan, detail = {}) {
  const k = level + kategori + pesan,
    now = Date.now();
  if (now - (recentLog[k] || 0) < 5000) return;
  recentLog[k] = now;
  const a = qGet();
  a.push({
    level,
    kategori,
    pesan: String(pesan).slice(0, 300),
    t: new Date().toISOString(),
    detail: {
      ...detail,
      tab: curTab,
      perangkat: (/Android|iPhone|iPad/.exec(navigator.userAgent) || [
        "Desktop",
      ])[0],
    },
  });
  qSet(a);
  flushLog();
}
async function flushLog() {
  if (flushing || !me || Date.now() < nextFlush) return;
  const a = qGet().slice(0, 50);
  if (!a.length) return;
  flushing = true;
  try {
    const { error } = await sb.rpc("catat_log", { p_items: a });
    if (error)
      nextFlush = Date.now() + (error.code === "PGRST202" ? 6e5 : 15000);
    else qSet(qGet().slice(a.length));
  } catch {
    nextFlush = Date.now() + 15000;
  }
  flushing = false;
}
setInterval(flushLog, 20000);
function setDb(ok, info) {
  if (ok === !dbDown) return;
  if (ok) {
    const d = Math.round((Date.now() - downAt) / 1000);
    dbDown = false;
    nextFlush = 0;
    logEv("info", "db", "Database kembali online", { lama_detik: d });
    flushLog();
  } else {
    dbDown = true;
    downAt = Date.now();
    const on = navigator.onLine;
    logEv(
      "error",
      on ? "db" : "jaringan",
      on
        ? "Database tidak dapat dihubungi"
        : "Perangkat tidak punya koneksi internet",
      { info: String(info?.message || info || "") },
    );
  }
  netBanner();
  perfDraw();
  onDb && onDb();
}
const pth = (u) => {
  try {
    return new URL(u).pathname.replace("/rest/v1/", "");
  } catch {
    return "";
  }
};
async function dbFetch(input, init) {
  const url = typeof input === "string" ? input : input.url,
    own = /catat_log|ambil_log|ringkas_log|hapus_log_lama/.test(url);
  let r;
  const t0 = performance.now();
  try {
    r = await fetch(input, init);
  } catch (e) {
    setDb(false, e);
    throw e;
  }
  if (url.includes("/rest/v1/")) {
    perf.res.push(Math.round(performance.now() - t0));
    if (perf.res.length > 10) perf.res.shift();
  }
  if (BAD.includes(r.status)) setDb(false, "HTTP " + r.status);
  else {
    if (dbDown) setDb(true);
    if (!own && r.status >= 500)
      logEv("error", "api", "Server database error " + r.status, {
        path: pth(url),
      });
    else if (!own && !r.ok && url.includes("/rest/v1/"))
      r.clone()
        .json()
        .then((j) =>
          logEv("warn", "api", j.message || "HTTP " + r.status, {
            path: pth(url),
            status: r.status,
          }),
        )
        .catch(() => {});
  }
  return r;
}
function netBanner() {
  const n = document.getElementById("net");
  if (!n) return;
  n.hidden = !dbDown;
  n.textContent = navigator.onLine
    ? "Database tidak dapat dihubungi. Coba lagi sebentar, aktivitas dicatat dan dikirim saat tersambung."
    : "Perangkat tidak punya koneksi internet. Absen belum bisa dicatat.";
}
/* ===== Performa live: chip kecil (ping, respons server, jaringan, FPS) ===== */
const perfAvg = () =>
  perf.res.length
    ? Math.round(perf.res.reduce((a, b) => a + b, 0) / perf.res.length)
    : null;
function perfDraw() {
  const c = $("#pf");
  if (!c) return;
  const off = dbDown || !navigator.onLine,
    ms = perf.rtt,
    lv = off ? "r" : ms == null ? "" : ms < 150 ? "g" : ms < 400 ? "o" : "r";
  c.className = "pf " + lv;
  $("#pft").textContent = off ? "Offline" : ms == null ? "…" : ms + " ms";
  const p = $("#pfp");
  if (!p || p.hidden) return;
  const cn = navigator.connection || {},
    avg = perfAvg(),
    last = perf.res[perf.res.length - 1],
    row = (k, v) => `<div><span>${k}</span><b>${v}</b></div>`,
    nilai = ms == null ? "" : ms < 150 ? " · Bagus" : ms < 400 ? " · Sedang" : " · Lambat",
    net = off
      ? "Terputus"
      : ((cn.effectiveType || "").toUpperCase() || "Online") +
        (cn.downlink ? " · " + cn.downlink + " Mbps" : "");
  p.innerHTML =
    row("Ping", ms == null ? "-" : ms + " ms" + nilai) +
    row(
      "Respons server",
      avg == null ? "-" : avg + " ms rata-rata" + (last != null ? " · " + last + " ms terakhir" : ""),
    ) +
    row("Jaringan", net) +
    row("Frame rate", perf.fps ? perf.fps + " FPS" : "-") +
    row(
      "Dicek",
      perf.at
        ? new Date(perf.at).toLocaleTimeString("id-ID", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          })
        : "-",
    );
}
let fpsRun = false;
function fpsLoop() {
  if (fpsRun) return;
  fpsRun = true;
  let n = 0,
    t = performance.now();
  const f = (now) => {
    n++;
    if (now - t >= 1000) {
      perf.fps = Math.round((n * 1000) / (now - t));
      n = 0;
      t = now;
      perfDraw();
    }
    requestAnimationFrame(f);
  };
  requestAnimationFrame(f);
}
document.addEventListener("click", () => {
  const p = $("#pfp");
  if (p && !p.hidden) {
    p.hidden = true;
    $("#pf")?.setAttribute("aria-expanded", "false");
  }
});
addEventListener("offline", perfDraw);
let lastPing = null;
const ping = async () => {
  const t = performance.now();
  const { error } = await sb.from("events").select("id").limit(1);
  lastPing = {
    ms: Math.round(performance.now() - t),
    at: Date.now(),
    ok: !error,
  };
  perf.rtt = lastPing.ms;
  perf.at = lastPing.at;
  perfDraw();
  onDb && onDb();
};
addEventListener("offline", () => setDb(false, "offline"));
addEventListener("online", ping);
addEventListener("error", (e) =>
  /WebViewJavascriptBridge/.test(e.message || "") ||
  logEv("error", "sistem", e.message || "Error", {
    file: (e.filename || "").split("/").pop(),
    baris: e.lineno,
  }),
);
addEventListener("unhandledrejection", (e) =>
  logEv(
    "error",
    "sistem",
    String(e.reason?.message || e.reason || "Promise ditolak"),
  ),
);
const sb = supabase.createClient(SB_URL, SB_KEY, {
  global: { fetch: dbFetch },
});
const LOGO = "logo.png";
const DIV = [
  "Badan Pengurus Harian",
  "Pengembangan Aparatur Organisasi",
  "Media dan Informasi",
  "Pengembangan Minat Dan Bakat",
  "Hubungan Masyarakat",
  "Kewirausahaan",
];
const $ = (s) => document.querySelector(s),
  app = $("#app");
const E = (s) =>
  String(s ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
const fmt = (d) =>
  new Date(d).toLocaleString("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  });
const jam = (d) =>
  new Date(d).toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });
let me,
  scanner,
  poll,
  healthT,
  curTab = "";
document.addEventListener("pointermove", (e) => {
  $("#gl").style.transform = `translate(${e.clientX}px,${e.clientY}px)`;
});
function toast(m, k = "") {
  const t = document.createElement("div");
  t.className = "toast " + k;
  t.textContent = m;
  document.body.append(t);
  setTimeout(() => t.remove(), 4200);
}
let scanP = null,
  scanBusy = Promise.resolve();
const stopScan = () => {
  document.body.classList.remove("scanning");
  const s = scanner,
    p = scanP;
  scanner = null;
  scanP = null;
  if (!s) return;
  scanBusy = (p || Promise.resolve())
    .catch(() => {})
    .then(() => s.stop())
    .catch(() => {})
    .then(() => {
      try {
        s.clear();
      } catch {}
    });
};
async function logout() {
  stopScan();
  clearInterval(poll);
  clearInterval(healthT);
  // 1) coba cabut sesi di server (maks 4 detik), 2) apapun hasilnya pastikan sesi di perangkat hilang
  try {
    await Promise.race([
      sb.auth.signOut(),
      new Promise((_, no) => setTimeout(no, 4000)),
    ]);
  } catch {}
  try {
    await sb.auth.signOut({ scope: "local" });
  } catch {}
  try {
    Object.keys(localStorage)
      .filter((k) => /^sb-.*-auth-token/.test(k))
      .forEach((k) => localStorage.removeItem(k));
  } catch {}
  me = null;
  boot();
}

async function boot() {
  clearInterval(poll);
  clearInterval(healthT);
  const {
    data: { session },
  } = await sb.auth.getSession();
  if (!session) return authView("login");
  const { data } = await sb
    .from("profiles")
    .select("*")
    .eq("id", session.user.id)
    .single();
  me = data;
  if (!me) return logout();
  if (me.status === "pending") return waitView();
  if (me.status === "rejected") {
    await sb.auth.signOut();
    authView("login");
    return toast("Pendaftaran kamu ditolak admin.", "err");
  }
  if (me.role !== "admin" && !me.welcomed) {
    toast("Akun Berhasil dibuat! Selamat datang, " + me.nama.split(" ")[0]);
    await sb.rpc("tandai_welcome");
  }
  flushLog();
  shell();
}

function authView(m) {
  const reg = m === "daftar",
    lab = reg ? "Kirim pendaftaran" : "Masuk",
    busy = reg ? "Mengirim…" : "Masuk…",
    done = reg ? "Terkirim" : "Berhasil masuk";
  app.innerHTML = `<div class="auth lg"><div class="lgw"><form class="card lgc" id="f"><div class="lgh"><span class="lgi"><img src="${LOGO}" alt="HMSI"></span><div><h2>${reg ? "Daftar anggota" : "Absensi HMSI"}</h2><p class="mut">${reg ? "Akunmu aktif setelah diterima admin." : "Masuk pakai email dan password."}</p></div></div>
 ${reg ? `<label>Nama lengkap<input id="nama" required></label><label>Divisi<select id="div" required><option value="">Pilih divisi</option>${DIV.map((d) => `<option>${d}</option>`).join("")}</select></label>` : ""}
 <label for="em">Email</label><input id="em" type="email" required autocomplete="email"><label for="pw">Password</label><div class="pwf" id="pwf"><input id="pw" type="password" minlength="6" required autocomplete="${reg ? "new-password" : "current-password"}"><button type="button" class="eye" id="eye" aria-label="Tampilkan password" aria-pressed="false">${IC.eye}</button></div>
 ${reg ? '<p class="hint" id="hint">Minimal 6 karakter.</p>' : ""}<p class="msg" id="msg"></p><button class="btn lgb" id="sub"><i class="ic"></i><span class="bl">${lab}</span></button>
 <p class="sw">${reg ? 'Sudah punya akun? <a id="sw">Masuk</a>' : 'Belum punya akun? <a id="sw">Daftar</a>'}</p></form><p class="lgf">HMSI • Universitas Pamulang Serang</p></div></div>`;
  const pwf = $("#pwf"),
    hint = $("#hint"),
    b = $("#f .btn"),
    st = (c) =>
      (pwf.className = "pwf " + c + (pwf.classList.contains("fx") ? " fx" : "")),
    rm = matchMedia("(prefers-reduced-motion:reduce)").matches;
  const setB = (s) => {
      b.dataset.s = s;
      b.querySelector(".bl").textContent =
        s === "load" ? busy : s === "ok" ? done : lab;
    };
  $("#pw").oninput = (e) => {
    const v = e.target.value;
    $("#msg").textContent = "";
    if (!reg) return st(v ? "typ" : "");
    if (!v) {
      st("");
      hint.className = "hint";
      hint.textContent = "Minimal 6 karakter.";
      return;
    }
    const n = v.length,
      lv = n < 6 ? "bad" : n < 12 ? "mid" : "good";
    st(lv);
    hint.className = "hint " + lv;
    hint.textContent =
      lv === "bad"
        ? `Lemah. Tambah ${6 - n} karakter lagi.`
        : lv === "mid"
          ? "Cukup. 12+ karakter lebih aman."
          : "Kuat. Panjang lebih baik dari rumit.";
  };
  $("#sw").onclick = () => authView(reg ? "login" : "daftar");
  $("#eye").onclick = () => {
    const p = $("#pw"),
      show = p.type === "password";
    p.type = show ? "text" : "password";
    $("#eye").innerHTML = show ? IC.eyeoff : IC.eye;
    $("#eye").setAttribute("aria-pressed", show);
    $("#eye").setAttribute(
      "aria-label",
      show ? "Sembunyikan password" : "Tampilkan password",
    );
    p.focus();
  };
  $("#f").onsubmit = async (e) => {
    e.preventDefault();
    $("#msg").textContent = "";
    b.disabled = true;
    setB("load");
    st("ld");
    /* titik password sendiri: jatuh kalau salah, menyatu jadi centang kalau benar */
    const fx = (n) => {
        /* ukur titik asli dari font field supaya ukuran & jaraknya sama */
        const cv = document.createElement("canvas").getContext("2d");
        cv.font = getComputedStyle($("#pw")).font;
        let pt = cv.measureText("•").width;
        if (!(pt >= 5 && pt <= 14)) pt = 9;
        const sz = Math.round(pt * 0.59 * 10) / 10,
          k = Math.max(1, Math.min(n, Math.floor((pwf.offsetWidth - 70) / pt))),
          box = document.createElement("div");
        box.className = "pdw";
        box.innerHTML = '<i class="pd"></i>'.repeat(k);
        pwf.appendChild(box);
        pwf.classList.add("fx");
        const ds = [...box.children];
        ds.forEach((d, i) => {
          d.style.width = d.style.height = sz + "px";
          d.style.marginTop = 1 - sz / 2 + "px";
          d.style.left = 15 + i * pt + pt / 2 - sz / 2 + "px";
        });
        return { box, ds, sz };
      },
      fail = (t, drop) => {
        $("#msg").textContent = t;
        b.disabled = false;
        setB("");
        st("er");
        if (!drop || rm) return;
        const p = $("#pw"),
          { box, ds } = fx(p.value.length);
        let last = 0;
        p.readOnly = true;
        ds.forEach((d, i) => {
          const dl = i * 35,
            du = 600 + Math.random() * 250;
          last = Math.max(last, dl + du);
          d.animate(
            [
              { transform: "translate(0,0) rotate(0deg)", opacity: 1, backgroundColor: "#0c1b4d" },
              {
                transform: `translate(${(Math.random() - 0.5) * 26}px,${70 + Math.random() * 50}px) rotate(${(Math.random() - 0.5) * 240}deg)`,
                opacity: 0,
                backgroundColor: "#ee3338",
              },
            ],
            { duration: du, delay: dl, easing: "cubic-bezier(.5,0,1,.7)", fill: "both" },
          );
        });
        setTimeout(() => {
          box.remove();
          pwf.classList.remove("fx");
          p.readOnly = false;
          p.value = "";
          st("");
          p.focus();
        }, last + 60);
      },
      go = () => {
        st("ok");
        if (rm) {
          setB("ok");
          return setTimeout(boot, 500);
        }
        const { box, ds, sz } = fx($("#pw").value.length),
          cx = pwf.offsetWidth / 2 - sz / 2;
        ds.forEach((d, i) => {
          const x = parseFloat(d.style.left);
          d.animate(
            [
              { transform: "translate(0,0) scale(1)", opacity: 1, backgroundColor: "#0c1b4d" },
              { transform: `translate(${cx - x}px,0) scale(1)`, opacity: 1, backgroundColor: "#00a651", offset: 0.85 },
              { transform: `translate(${cx - x}px,0) scale(.4)`, opacity: 0, backgroundColor: "#00a651" },
            ],
            { duration: 520, delay: i * 18, easing: "ease-in-out", fill: "both" },
          );
        });
        setTimeout(() => {
          const m = document.createElement("div");
          m.className = "pm";
          m.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 12.5l4 4 8-9"/></svg>';
          box.appendChild(m);
          m.animate([{ transform: "scale(.3)" }, { transform: "scale(1.25)" }, { transform: "scale(1)" }], { duration: 300, easing: "ease-out" });
          setTimeout(() => {
            m.classList.add("ck");
            setB("ok");
            setTimeout(boot, 750);
          }, 320);
        }, 520 + ds.length * 18);
      };
    const email = $("#em").value.trim().toLowerCase(),
      pw = $("#pw").value;
    if (reg) {
      const { error } = await sb.auth.signUp({
        email,
        password: pw,
        options: {
          data: { nama: $("#nama").value.trim(), divisi: $("#div").value },
        },
      });
      return error
        ? fail(
            /already/i.test(error.message)
              ? "Email sudah terdaftar. Silakan masuk."
              : error.message,
          )
        : go();
    }
    const { data: ada, error: ce } = await sb.rpc("cek_email", { p: email });
    if (ce) return fail("Gagal terhubung ke database: " + ce.message);
    if (!ada) {
      logEv("warn", "auth", "Login gagal: email tidak terdaftar", {
        email: email.replace(/^(.).*(@.*)$/, "$1***$2"),
      });
      return fail("Email tidak terdaftar. Silakan daftar dulu.");
    }
    const { error } = await sb.auth.signInWithPassword({ email, password: pw });
    if (error) {
      logEv("warn", "auth", "Login gagal: password salah", {
        email: email.replace(/^(.).*(@.*)$/, "$1***$2"),
      });
      return fail("Password salah.", 1);
    }
    go();
  };
}

function waitView() {
  app.innerHTML = `<div class="auth wait"><div class="card c"><img src="${LOGO}" width="90" style="animation:flt 4s ease-in-out infinite alternate"><h2>Menunggu persetujuan admin</h2><p class="mut" style="margin-top:8px">Halo ${E(me.nama)}, pendaftaranmu sudah masuk. Halaman ini otomatis berpindah begitu admin menerima akunmu.</p><button class="btn ghost" id="lo">Keluar</button></div></div>`;
  $("#lo").onclick = logout;
  poll = setInterval(async () => {
    const { data } = await sb
      .from("profiles")
      .select("status")
      .eq("id", me.id)
      .single();
    if (data && data.status !== "pending") boot();
  }, 4000);
}

const IC = {
  piket:
    '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17M9 15l2 2 4-4"/></svg>',
  tim: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.4"/><path d="M17 14.2c2.4 0 4 1.8 4 4.3"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>',
  izin: '<svg viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 14l2 2 4-4"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeoff:
    '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 5.1A9.7 9.7 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.5 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 4-.9M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>',
  dashboard:
    '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>',
  scan: '<svg viewBox="0 0 24 24"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M4 12h16"/></svg>',
  pantau: '<svg viewBox="0 0 24 24"><path d="M3 12h4l3-8 4 16 3-8h4"/></svg>',
  rekap:
    '<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>',
  event:
    '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  akun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>',
  kartu:
    '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M14 10h4M14 14h4M6 16c.5-1.5 5.5-1.5 6 0"/></svg>',
  riwayat:
    '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  keluar:
    '<svg viewBox="0 0 24 24"><path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3M16 8l4 4-4 4M20 12H9"/></svg>',
};
/* ===== Menu "push back": halaman mengecil & bergeser, menu muncul di belakangnya ===== */
let pbTimer = 0;
function pbSet(open) {
  const pb = $("#pb");
  if (!pb) return;
  pb.classList.add("anim");
  clearTimeout(pbTimer);
  pbTimer = setTimeout(() => pb.classList.remove("anim"), 800);
  pb.classList.toggle("open", open);
  document.body.classList.toggle("pb-open", open);
  $("#pbm").inert = !open;
  $("#view").inert = open;
  const t = $("#pbt");
  t.setAttribute("aria-expanded", String(open));
  t.setAttribute("aria-label", open ? "Tutup menu" : "Buka menu");
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("#pb")?.classList.contains("open")) {
    pbSet(false);
    $("#pbt")?.focus();
  }
});
function shell() {
  const adm = me.role === "admin";
  const items = adm
    ? [
        ["dashboard", "Dashboard"],
        ["scan", "Scan"],
        ["pantau", "Pantau"],
        ["rekap", "Rekap"],
        ["izin", "Izin"],
        ["event", "Event"],
        ["akun", "Akun"],
      ]
    : [
        ["kartu", "Kartu"],
        ["izin", "Izin"],
        ["piket", "Piket"],
        ["riwayat", "Riwayat"],
        ["tim", "Transparansi"],
      ];
  const pbi = items
    .map(
      ([k, l], i) =>
        `<button class="pbi" data-t="${k}" style="--i:${i}" aria-label="${l}">${IC[k]}<span class="lb">${l}</span><em id="b-${k}"></em></button>`,
    )
    .join("");
  app.innerHTML = `<div class="net" id="net" role="status" hidden></div><button class="pf" id="pf" type="button" aria-haspopup="true" aria-expanded="false" aria-label="Performa koneksi"><i class="d"></i><span id="pft">…</span></button><div class="pfp" id="pfp" hidden></div>
<div class="pb" id="pb">
  <nav class="pb-menu" id="pbm" aria-label="Menu utama" inert>
    <div class="pb-brand"><img src="${LOGO}" alt=""><b>Absensi HMSI</b></div>
    <div class="pb-list">${pbi}<button class="pbi out" id="lo" style="--i:${items.length}">${IC.keluar}<span class="lb">Keluar</span></button></div>
  </nav>
  <div class="pb-stage" id="pbs">
    <button class="pb-trig" id="pbt" type="button" aria-label="Buka menu" aria-expanded="false" aria-controls="pbm"><span class="pb-ic"><i></i><i></i><i></i></span></button>
    <main class="main" id="view"></main>
  </div>
</div>`;
  document.querySelectorAll(".pbi[data-t]").forEach(
    (b) =>
      (b.onclick = () => {
        go(b.dataset.t);
        pbSet(false);
      }),
  );
  $("#lo").onclick = logout;
  $("#pbt").onclick = (e) => {
    e.stopPropagation();
    pbSet(!$("#pb").classList.contains("open"));
  };
  $("#pbs").onclick = () => {
    if ($("#pb").classList.contains("open")) pbSet(false);
  };
  netBanner();
  $("#pf").onclick = (e) => {
    e.stopPropagation();
    const p = $("#pfp");
    p.hidden = !p.hidden;
    $("#pf").setAttribute("aria-expanded", String(!p.hidden));
    perfDraw();
  };
  $("#pfp").onclick = (e) => e.stopPropagation();
  healthT = setInterval(ping, adm ? 30000 : 20000);
  ping();
  fpsLoop();
  go(items[0][0]);
  if (adm) badge();
}
async function badge() {
  const [a, z] = await Promise.all([
    sb
      .from("profiles")
      .select("*", { count: "exact", head: true })
      .eq("status", "pending"),
    sb
      .from("izin")
      .select("*", { count: "exact", head: true })
      .eq("status", "pending"),
  ]);
  const b = $("#b-akun"),
    c = $("#b-izin");
  if (b) b.textContent = a.count || "";
  if (c) c.textContent = z.count || "";
}
function go(t) {
  stopScan();
  clearInterval(poll);
  onDb = null;
  curTab = t;
  document
    .querySelectorAll(".pbi[data-t]")
    .forEach((b) => b.classList.toggle("on", b.dataset.t === t));
  $("#view").innerHTML = '<div class="card sk"></div>';
  document.querySelector(".main")?.scrollTo(0, 0);
  Promise.resolve(V[t]()).catch((err) => {
    if (curTab !== t) return;
    const v = $("#view");
    if (v)
      v.innerHTML = `<div class="card">${empty("Halaman gagal dimuat", "Coba muat ulang halaman ini.")}</div>`;
    logEv("error", "app", "Gagal memuat " + t, {
      pesan: String(err?.message || err).slice(0, 120),
    });
  });
}
const evOpts = async (all) => {
  let q = sb.from("events").select("*").order("mulai", { ascending: false });
  if (!all) q = q.gte("selesai", new Date(Date.now() - 864e5).toISOString());
  const { data } = await q;
  return (data || [])
    .map(
      (e) => `<option value="${e.id}">${E(e.nama)} · ${fmt(e.mulai)}</option>`,
    )
    .join("");
};
const V = {};

function drawQR(cv, text) {
  const q = qrcode(0, "M");
  q.addData(text);
  q.make();
  const n = q.getModuleCount(),
    m = 2,
    px = Math.floor(280 / (n + m * 2)),
    size = px * (n + m * 2);
  cv.width = cv.height = size;
  const x = cv.getContext("2d");
  x.fillStyle = "#fff";
  x.fillRect(0, 0, size, size);
  x.fillStyle = "#0a2fa0";
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (q.isDark(r, c)) x.fillRect((c + m) * px, (r + m) * px, px, px);
}
const fmtS = (d) =>
  new Date(d).toLocaleString("id-ID", {
    dateStyle: "medium",
    timeStyle: "medium",
  });
const ago = (d) => {
  const m = Math.round((Date.now() - new Date(d)) / 6e4);
  return m < 1 ? "baru saja" : m < 60 ? m + " menit lalu" : jam(d);
};
const rel = (d) => {
  const m = Math.max(1, Math.round((new Date(d) - Date.now()) / 6e4));
  return m < 60
    ? m + " menit"
    : m < 1440
      ? Math.round(m / 60) + " jam"
      : Math.round(m / 1440) + " hari";
};
const empty = (t, p) =>
  `<div class="empty"><img src="${LOGO}" alt=""><h3>${t}</h3><p class="mut">${p}</p></div>`;
V.kartu = async () => {
  const [{ data: ev }, { data: r0 }, zs] = await Promise.all([
    sb
      .from("events")
      .select("*")
      .gte("selesai", new Date().toISOString())
      .order("mulai"),
    sb.rpc("riwayat"),
    izinSet(),
  ]);
  const r = applyIzin(r0, zs);
  const n = (s) => (r || []).filter((x) => x.status === s).length,
    now = Date.now();
  $("#view").innerHTML =
    `<div class="hello"><p class="mut">Selamat datang kembali</p><h1>Halo, ${E(me.nama.split(" ")[0])}.</h1><span class="pill hadir">${E(me.divisi)}</span></div>
 <div class="stats s4"><div class="st"><b>${n("hadir")}</b><span>Hadir</span></div><div class="st o"><b>${n("terlambat")}</b><span>Terlambat</span></div><div class="st b"><b>${n("izin")}</b><span>Izin</span></div><div class="st r"><b>${n("tidak_hadir")}</b><span>Tidak hadir</span></div></div>
 <div><h2 class="sec">Pilih event untuk absen</h2>
 ${
   ev && ev.length
     ? `<div class="evl">${ev
         .map((e) => {
           const on = new Date(e.mulai) <= now;
           return `<button class="evc" data-id="${e.id}"><div><b>${E(e.nama)}</b><small class="mut">${fmt(e.mulai)}${e.lokasi ? " · " + E(e.lokasi) : ""}</small></div><span class="pill ${on ? "hadir live" : "belum"}">${on ? "Berlangsung" : "Mulai " + rel(e.mulai) + " lagi"}</span></button>`;
         })
         .join("")}</div>`
     : empty(
         "Belum ada event",
         "Begitu panitia membuat event, kartu absenmu bisa dibuat dari sini.",
       )
 }
 <button class="btn" id="gen" hidden>Generate QR</button><div class="qr" id="qr"></div></div>`;
  let sel = "";
  document.querySelectorAll(".evc").forEach(
    (c) =>
      (c.onclick = () => {
        sel = c.dataset.id;
        document
          .querySelectorAll(".evc")
          .forEach((x) => x.classList.toggle("on", x === c));
        $("#gen").hidden = false;
        $("#qr").innerHTML = "";
      }),
  );
  $("#gen").onclick = async () => {
    const { data: k, error } = await sb.rpc("generate_kode", { p_event: sel });
    if (error) return toast(error.message, "err");
    $("#qr").innerHTML =
      `<canvas id="cv"></canvas><div class="code">${k.match(/.{4}/g).join("-")}</div><p class="mut">ID 12 karakter khusus event ini. Tunjukkan QR ke panitia, atau sebutkan ID kamu.</p><button class="btn ghost" id="sv">Simpan sebagai gambar</button>`;
    try {
      drawQR($("#cv"), k);
    } catch (e) {
      toast("QR gagal dimuat. Sebutkan ID kamu ke panitia.", "err");
    }
    $("#sv").onclick = () => {
      const a = document.createElement("a");
      a.download = "qr-hmsi.png";
      a.href = $("#cv").toDataURL();
      a.click();
    };
  };
};

V.riwayat = async () => {
  const [{ data: r0 }, zs] = await Promise.all([sb.rpc("riwayat"), izinSet()]),
    r = applyIzin(r0, zs),
    L = {
      hadir: "Hadir",
      terlambat: "Terlambat",
      izin: "Izin",
      tidak_hadir: "Tidak hadir",
    };
  const n = (s) => (r || []).filter((x) => x.status === s).length;
  $("#view").innerHTML =
    `<h1>Riwayat kehadiran</h1><div class="chips"><span class="ch hadir">Hadir ${n("hadir")}</span><span class="ch terlambat">Terlambat ${n("terlambat")}</span><span class="ch izin">Izin ${n("izin")}</span><span class="ch belum">Tidak hadir ${n("tidak_hadir")}</span></div>
 <div class="card">${(r || []).map((x) => `<div class="row"><div><b>${E(x.nama)}</b><br><small class="mut">${fmt(x.mulai)} · ${E(x.tipe)}</small></div><span class="pill ${x.status}">${L[x.status]}</span></div>`).join("") || empty("Belum ada riwayat", "Kehadiranmu di setiap event akan tercatat di sini.")}</div>`;
};

function result(d) {
  d = d || {};
  const M = {
    hadir: ["ok", "Hadir", `${d.nama} · ${d.divisi}`],
    terlambat: ["ok", "Terlambat", `${d.nama} tercatat terlambat.`],
    sudah_absen: [
      "err",
      "Kamu sudah absen",
      `${d.nama} sudah tercatat di event ini.`,
    ],
    tidak_dikenal: [
      "err",
      "ID tidak dikenal",
      "Cek lagi ID, atau minta anggota membuka halaman Kartu.",
    ],
    belum_dibuka: [
      "warn",
      "Sesi belum dibuka",
      `${d.nama} mulai pukul ${d.mulai ? jam(d.mulai) : "-"}.`,
    ],
    ditutup: [
      "warn",
      "Sesi sudah ditutup",
      `Absen untuk ${d.nama} sudah selesai.`,
    ],
    format_salah: [
      "warn",
      "QR bukan kartu HMSI",
      "Isi QR tidak sesuai format ID 12 karakter. Scan QR dari halaman Kartu anggota.",
    ],
  }[d.hasil] || [
    "warn",
    "Hasil tidak dikenal",
    "Coba scan ulang atau pakai input ID manual.",
  ];
  if (M[0] !== "ok") logEv("warn", "absen", M[1], { hasil: d.hasil });
  const o = document.createElement("div");
  o.className = "ov " + M[0];
  o.innerHTML = `<div class="rc"><div class="ic">${M[0] === "ok" ? "✓" : M[0] === "err" ? "✕" : "!"}</div><h2>${M[1]}</h2><p>${E(M[2])}</p></div>`;
  o.onclick = () => o.remove();
  document.body.append(o);
  setTimeout(() => o.remove(), 3200);
}

V.scan = async () => {
  const eo = await evOpts();
  if (!eo)
    return ($("#view").innerHTML =
      `<h1>Scan absen</h1><div class="card">${empty("Belum ada event", "Buat event dulu di menu Event, lalu scan absen bisa dimulai.")}</div>`);
  $("#view").innerHTML =
    `<h1>Scan absen</h1><div class="card"><label style="margin-top:0">Event berjalan<select id="ev">${eo}</select></label></div>
 <div class="card"><div id="reader"></div><div class="manual"><input id="kd" placeholder="Atau ketik ID 12 karakter" maxlength="14" autocapitalize="characters"><button class="btn" id="ct">Catat</button></div><p class="mut" id="cnt" style="margin-top:10px"></p><div class="bar"><i id="scpb"></i></div></div>`;
  const count = async () => {
    const ev = $("#ev").value;
    if (!ev) return;
    const [a, t] = await Promise.all([
      sb
        .from("attendance")
        .select("*", { count: "exact", head: true })
        .eq("event_id", ev),
      sb
        .from("profiles")
        .select("*", { count: "exact", head: true })
        .eq("role", "anggota")
        .eq("status", "approved"),
    ]);
    $("#cnt").textContent =
      `Sudah absen: ${a.count || 0} dari ${t.count || 0} anggota`;
    $("#scpb").style.width =
      (t.count ? Math.round(((a.count || 0) / t.count) * 100) : 0) + "%";
  };
  const send = async (raw) => {
    const ev = $("#ev").value;
    if (!ev) return toast("Pilih event dulu", "err");
    const kode = raw.replace(/[^a-z0-9]/gi, "").toUpperCase();
    if (kode.length !== 12) return result({ hasil: "format_salah" });
    const { data, error } = await sb.rpc("catat_absen", {
      p_event: ev,
      p_kode: kode,
    });
    if (error) return toast(error.message, "err");
    result(data);
    $("#kd").value = "";
    count();
  };
  $("#ev").onchange = count;
  count();
  $("#ct").onclick = () => send($("#kd").value);
  $("#kd").onkeydown = (e) => {
    if (e.key === "Enter") send($("#kd").value);
  };
  let last = 0;
  const camMsg = (msg, btn) => {
    const r = $("#reader");
    if (!r) return;
    r.innerHTML = `<div class="camoff"><p>${E(msg)}</p><button class="btn" id="camon" type="button">${btn}</button></div>`;
    $("#camon").onclick = startCam;
  };
  const startCam = async () => {
    const b = $("#camon");
    if (b) {
      b.disabled = true;
      b.textContent = "Membuka kamera…";
    }
    await Promise.race([scanBusy, new Promise((r) => setTimeout(r, 2000))]);
    const r = $("#reader");
    if (!r) return;
    r.innerHTML = "";
    document.body.classList.add("scanning");
    const sc = new Html5Qrcode("reader");
    scanner = sc;
    scanP = sc.start({ facingMode: "environment" }, { fps: 10 }, (t) => {
      if (Date.now() - last < 3000) return;
      last = Date.now();
      send(t);
    });
    scanP.catch((err) => {
      const n = String(err?.name || err?.message || err);
      const msg = /NotAllowed|Permission/i.test(n)
        ? "Izin kamera ditolak. Buka Pengaturan browser, izinkan Kamera untuk situs ini, lalu coba lagi."
        : /NotReadable|TrackStart|in use/i.test(n)
          ? "Kamera sedang dipakai aplikasi atau tab lain. Tutup yang lain lalu coba lagi."
          : "Kamera tidak bisa dibuka (" + n.slice(0, 60) + "). Pakai input ID manual.";
      logEv("warn", "absen", "Kamera tidak bisa dibuka", { pesan: n.slice(0, 120) });
      document.body.classList.remove("scanning");
      scanner = null;
      scanP = null;
      camMsg(msg, "Coba lagi");
    });
  };
  camMsg(
    "Kamera belum aktif. Ketuk tombol di bawah, lalu izinkan akses kamera saat diminta browser.",
    "Aktifkan kamera",
  );
};

const rekapTabs = (on) =>
  `<div class="seg" id="rk"><button data-r="kegiatan" class="${on === "kegiatan" ? "on" : ""}">Rekap kegiatan</button><button data-r="piket" class="${on === "piket" ? "on" : ""}">Rekap piket<span class="soon">Segera</span></button></div>`;
const bindRekapTabs = () => {
  $("#rk").onclick = (e) => {
    const b = e.target.closest("[data-r]");
    if (!b) return;
    clearInterval(poll);
    b.dataset.r === "piket" ? rekapPiket() : V.rekap();
  };
};
const rekapPiket = () => {
  $("#view").innerHTML = `<h1>Rekap absensi</h1>${rekapTabs("piket")}<div class="card cs"><div class="ico">${IC.piket}</div><span class="soon" style="margin:0">Segera hadir</span><h2>Rekap absensi piket</h2><p class="mut">Hasil absensi piket anggota akan masuk ke sini otomatis setelah fitur piket untuk anggota aktif.</p></div>`;
  bindRekapTabs();
};
V.rekap = async () => {
  const eo = await evOpts(1);
  if (!eo) {
    $("#view").innerHTML =
      `<h1>Rekap absensi</h1>${rekapTabs("kegiatan")}<div class="card">${empty("Belum ada event", "Rekap muncul setelah ada event dan anggota yang absen.")}</div>`;
    return bindRekapTabs();
  }
  $("#view").innerHTML =
    `<div class="top"><h1>Rekap absensi</h1><div class="acts"><button class="btn ghost" id="pr">Cetak</button><button class="btn" id="csv">Download CSV</button></div></div>
 ${rekapTabs("kegiatan")}<div class="card"><label style="margin-top:0">Event<select id="ev">${eo}</select></label><div class="chips" id="ch"></div></div><div class="card tw" id="tb"></div>`;
  bindRekapTabs();
  let rows = [];
  const L = {
    hadir: "Hadir",
    terlambat: "Terlambat",
    izin: "Izin",
    belum: "Belum",
  };
  const load = async () => {
    const evId = $("#ev").value;
    const [{ data }, { data: zi }] = await Promise.all([
      sb.rpc("rekap", { p_event: evId }),
      sb
        .from("izin")
        .select("user_id,profiles(nama,divisi)")
        .eq("event_id", evId)
        .eq("status", "approved"),
    ]);
    if (!$("#ch")) return;
    const zid = new Set((zi || []).map((z) => z.user_id)),
      zk = new Set(
        (zi || []).map((z) => z.profiles?.nama + "|" + z.profiles?.divisi),
      );
    rows = (data || []).map((x) =>
      x.status === "belum" &&
      (zid.has(x.user_id) || zid.has(x.id) || zk.has(x.nama + "|" + x.divisi))
        ? { ...x, status: "izin" }
        : x,
    );
    $("#ch").innerHTML = ["hadir", "terlambat", "izin", "belum"]
      .map(
        (s) =>
          `<span class="ch ${s}">${L[s]} ${rows.filter((x) => x.status === s).length}</span>`,
      )
      .join("");
    $("#tb").innerHTML =
      `<table><tr><th>Nama</th><th>Divisi</th><th class="hm">Jam absen</th><th>Status</th></tr>${rows.map((x) => `<tr><td>${E(x.nama)}</td><td>${E(x.divisi)}</td><td class="hm">${x.waktu ? jam(x.waktu) : "-"}</td><td><button type="button" class="pill pe ${x.status}" data-u="${x.user_id || x.id}" aria-label="Ubah status ${E(x.nama)}">${L[x.status]}${IC.edit}</button></td></tr>`).join("") || '<tr><td colspan="4" class="mut">Belum ada anggota atau event.</td></tr>'}</table>`;
  };
  const editStatus = (uid) => {
    const x = rows.find((r) => (r.user_id || r.id) === uid);
    if (!x) return;
    const evId = $("#ev").value,
      evNm = $("#ev").selectedOptions[0]?.textContent || "event",
      cur =
        x.status === "hadir" || x.status === "terlambat" ? x.status : "belum",
      O = [
        ["hadir", "Hadir", "Tercatat hadir tepat waktu"],
        ["terlambat", "Terlambat", "Tercatat hadir tapi terlambat"],
        [
          "belum",
          "Belum hadir",
          "Hapus catatan absen. Kalau izinnya sudah disetujui, otomatis jadi Izin",
        ],
      ],
      o = document.createElement("div");
    o.className = "esh";
    o.innerHTML = `<div class="esh-c" role="dialog" aria-modal="true" aria-label="Ubah status absen"><h2>Ubah status absen</h2><p class="mut">${E(x.nama)} · ${E(x.divisi)}<br>${E(evNm)}</p><div class="esh-o">${O.map(([k, t, d]) => `<button type="button" class="esh-b${k === cur ? " on" : ""}" data-s="${k}"><span class="pill ${k}">${t}</span><small class="mut">${d}</small></button>`).join("")}</div><button type="button" class="btn ghost" data-x>Batal</button></div>`;
    const esc = (e) => {
        if (e.key === "Escape") close();
      },
      close = () => {
        document.removeEventListener("keydown", esc);
        o.remove();
      },
      lock = (v) => o.querySelectorAll("button").forEach((z) => (z.disabled = v));
    document.addEventListener("keydown", esc);
    o.onclick = async (e) => {
      if (e.target === o || e.target.closest("[data-x]")) return close();
      const b = e.target.closest("[data-s]");
      if (!b) return;
      const s = b.dataset.s;
      if (s === cur) return close();
      lock(true);
      const { error } = await sb.rpc("ubah_status_absen", {
        p_event: evId,
        p_user: uid,
        p_status: s,
      });
      if (error) {
        lock(false);
        return toast(
          /ubah_status_absen|PGRST202|schema cache/i.test(error.message || "")
            ? "Fungsi ubah_status_absen belum ada di Supabase. Jalankan SQL migrasinya dulu."
            : error.message,
          "err",
        );
      }
      close();
      logEv("info", "absen", `Status ${x.nama} diubah ke ${L[s]} (${evNm})`, {
        dari: x.status,
        ke: s,
      });
      toast(`${x.nama}: ${L[s]}`);
      load();
    };
    document.body.append(o);
  };
  $("#tb").onclick = (e) => {
    const b = e.target.closest("[data-u]");
    if (b) editStatus(b.dataset.u);
  };
  $("#ev").onchange = load;
  if ($("#ev").value) load();
  $("#pr").onclick = () => print();
  $("#csv").onclick = () => {
    const nm = $("#ev").selectedOptions[0]?.textContent || "event",
      q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const c = [
      ["Event", nm],
      [],
      ["Nama", "Divisi", "Jam absen", "Status"],
      ...rows.map((x) => [
        x.nama,
        x.divisi,
        x.waktu ? fmt(x.waktu) : "",
        L[x.status],
      ]),
    ]
      .map((r) => r.map(q).join(","))
      .join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob(["\ufeff" + c], { type: "text/csv" }),
    );
    a.download = "rekap-" + nm.replace(/\W+/g, "-") + ".csv";
    a.click();
  };
};

V.event = async () => {
  const { data: ev } = await sb
    .from("events")
    .select("*")
    .order("mulai", { ascending: false });
  $("#view").innerHTML =
    `<h1>Buat event</h1><form class="card" id="f"><label style="margin-top:0">Nama event<input id="n" required placeholder="Contoh: Rapat bulanan"></label>
 <label>Tipe<select id="t"><option>Rapat</option><option>Proker</option><option>Kegiatan</option><option>Lainnya</option></select></label>
 <div class="two"><label>Mulai<input id="m" type="datetime-local" required></label><label>Selesai<input id="s" type="datetime-local" required></label></div>
 <label>Lokasi<input id="l" placeholder="Ruangan / link meeting"></label><label>Batas terlambat (menit setelah mulai)<input id="b" type="number" value="15" min="0"></label>
 <button class="btn">Simpan event</button></form>
 <div class="card">${(ev || []).map((e) => `<div class="row"><div><b>${E(e.nama)}</b><br><small class="mut">${fmt(e.mulai)} · ${E(e.lokasi || "-")}</small></div><div class="acts"><span class="pill belum">${E(e.tipe)}</span><button class="btn sm no" data-del="${e.id}" data-n="${E(e.nama)}">Hapus</button></div></div>`).join("") || empty("Belum ada event", "Buat event pertama lewat form di atas.")}</div>`;
  document.querySelectorAll("[data-del]").forEach(
    (b) =>
      (b.onclick = async () => {
        if (
          !confirm(
            `Hapus event "${b.dataset.n}"?\n\nSemua data absensi dan kode QR di event ini ikut terhapus dan tidak bisa dikembalikan. Download CSV rekapnya dulu kalau masih perlu.`,
          )
        )
          return;
        const { error } = await sb
          .from("events")
          .delete()
          .eq("id", b.dataset.del);
        if (error) return toast(error.message, "err");
        logEv("info", "event", "Event dihapus: " + b.dataset.n);
        toast("Event dihapus");
        V.event();
      }),
  );
  $("#f").onsubmit = async (e) => {
    e.preventDefault();
    const m = new Date($("#m").value),
      s = new Date($("#s").value);
    if (s <= m) return toast("Waktu selesai harus setelah waktu mulai", "err");
    const { error } = await sb.from("events").insert({
      nama: $("#n").value.trim(),
      tipe: $("#t").value,
      mulai: m.toISOString(),
      selesai: s.toISOString(),
      lokasi: $("#l").value.trim(),
      batas_terlambat: +$("#b").value || 0,
    });
    if (error) return toast(error.message, "err");
    logEv("info", "event", "Event dibuat: " + $("#n").value.trim());
    toast("Event tersimpan");
    V.event();
  };
};

V.dashboard = async () => {
  const hh = (t) =>
      new Date(t).toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }),
    set = (i, v) => {
      const x = $(i);
      if (x) x.textContent = v;
    };
  $("#view").innerHTML =
    `<div class="top"><h1>Dashboard</h1><button class="btn ghost sm" id="rf">Segarkan</button></div>
 <div class="card dbc" id="dbc"><i class="pulse"></i><div><b id="dbt">Memeriksa database…</b><small class="mut" id="dbm"></small></div></div>
 <div class="stats"><div class="st"><b id="d1">-</b><span>Anggota aktif</span></div><button class="st o" id="d2c"><b id="d2">-</b><span>Akun menunggu</span></button><div class="st"><b id="d3">-</b><span>Total event</span></div></div>
 <div class="stats"><div class="st"><b id="d4">-</b><span>Berlangsung</span></div><div class="st o"><b id="d5">-</b><span>Mendatang</span></div><div class="st"><b id="d6">-</b><span>Absen tercatat</span></div></div>
 <div class="card"><h2 class="sec">Anggota per divisi</h2><p class="mut dvh">Ketuk divisi untuk lihat nama · ikon pensil untuk ubah nama / divisi</p><div id="dv"></div></div>
 <div class="card"><h2 class="sec">Event berlangsung dan mendatang</h2><div id="de"></div></div>
 <div class="card info"><h2 class="sec">Info sistem</h2><div class="row"><span class="mut">Server database</span><b id="i1">-</b></div><div class="row"><span class="mut">Log menunggu dikirim (perangkat ini)</span><b id="i2">-</b></div><div class="row"><span class="mut">Terakhir diperbarui</span><b id="i3">-</b></div></div>`;
  const upd = () => {
    const c = $("#dbc");
    if (!c) return;
    let k = "",
      t = "Memeriksa database…",
      m = "";
    if (dbDown) {
      k = "err";
      t = "Database offline";
      m = navigator.onLine
        ? "Tidak dapat dihubungi sejak " +
          hh(downAt) +
          ". Aktivitas dicatat di perangkat dan dikirim saat tersambung."
        : "Perangkat ini tidak punya koneksi internet.";
    } else if (lastPing) {
      k = lastPing.ok ? "ok" : "warn";
      t = lastPing.ok
        ? "Database hidup"
        : "Database terhubung, tetapi kueri gagal";
      m = "Respons " + lastPing.ms + " ms · dicek " + hh(lastPing.at);
    }
    c.className = "card dbc " + k;
    set("#dbt", t);
    set("#dbm", m);
  };
  onDb = upd;
  const openDv = new Set();
  let memList = [];
  const renderDv = () => {
    const cnt = DIV.map((d) => [d, memList.filter((x) => x.divisi === d).length]),
      mx = Math.max(1, ...cnt.map((c) => c[1]));
    $("#dv").innerHTML = cnt
      .map(([d, n], i) => {
        const open = openDv.has(d),
          nm = memList
            .filter((x) => x.divisi === d)
            .sort((a, b) => (a.nama || "").localeCompare(b.nama || "", "id"));
        return `<div class="dv${open ? " open" : ""}"><button type="button" class="dvb" data-d="${E(d)}" aria-expanded="${open}" aria-controls="dvl${i}"><span class="dvt"><span>${E(d)}</span><b>${n}</b></span><span class="bar"><i style="width:${Math.round((n / mx) * 100)}%"></i></span></button><ol class="dvl" id="dvl${i}"${open ? "" : " hidden"}>${nm.map((x) => `<li><span>${E(x.nama || "-")}</span><button type="button" class="ed" data-e="${x.id}" aria-label="Ubah ${E(x.nama || "anggota")}">${IC.edit}</button></li>`).join("") || '<li class="kos">Belum ada anggota</li>'}</ol></div>`;
      })
      .join("");
  };
  const editAnggota = (li, id) => {
    const m = memList.find((x) => String(x.id) === String(id));
    if (!m) return;
    if ($("#dv .ef")) renderDv();
    li = $(`#dv [data-e="${id}"]`).closest("li");
    li.className = "editing";
    li.innerHTML = `<form class="ef"><label class="sr" for="en">Nama</label><input id="en" value="${E(m.nama || "")}" maxlength="80" required autocomplete="off"><label class="sr" for="ed2">Divisi</label><select id="ed2">${DIV.map((d) => `<option${d === m.divisi ? " selected" : ""}>${E(d)}</option>`).join("")}</select><div class="acts"><button class="btn sm" type="submit">Simpan</button><button class="btn sm ghost" type="button" data-c>Batal</button></div></form>`;
    const f = li.querySelector("form");
    $("#en").focus();
    f.querySelector("[data-c]").onclick = renderDv;
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const nama = $("#en").value.trim().replace(/\s+/g, " "),
        divisi = $("#ed2").value;
      if (nama.length < 2) return toast("Nama minimal 2 huruf", "err");
      if (nama === m.nama && divisi === m.divisi) return renderDv();
      const btn = f.querySelector("[type=submit]");
      btn.disabled = true;
      const { data, error } = await sb
        .from("profiles")
        .update({ nama, divisi })
        .eq("id", m.id)
        .select("id");
      btn.disabled = false;
      if (error) return toast(error.message, "err");
      if (!data || !data.length)
        return toast(
          "Ditolak server: tabel profiles belum mengizinkan admin mengubah data.",
          "err",
        );
      logEv(
        "info",
        "akun",
        `Profil diubah: ${m.nama} → ${nama} (${m.divisi} → ${divisi})`,
      );
      toast("Data anggota diperbarui");
      if (divisi !== m.divisi) openDv.add(divisi);
      Object.assign(m, { nama, divisi });
      renderDv();
      load();
    };
  };
  const load = async () => {
    await ping();
    upd();
    try {
      set("#i1", new URL(SB_URL).host);
    } catch {}
    set("#i2", qGet().length);
    set("#i3", hh(Date.now()));
    const [p, e, a] = await Promise.all([
      sb.from("profiles").select("id,role,status,divisi,nama"),
      sb.from("events").select("id,nama,mulai,selesai,lokasi").order("mulai"),
      sb.from("attendance").select("*", { count: "exact", head: true }),
    ]);
    if (!$("#d1") || p.error || e.error) return;
    const now = Date.now(),
      mem = p.data.filter(
        (x) => x.role === "anggota" && x.status === "approved",
      ),
      run = e.data.filter(
        (x) => new Date(x.mulai) <= now && new Date(x.selesai) >= now,
      ),
      nxt = e.data.filter((x) => new Date(x.mulai) > now);
    set("#d1", mem.length);
    set("#d2", p.data.filter((x) => x.status === "pending").length);
    set("#d3", e.data.length);
    set("#d4", run.length);
    set("#d5", nxt.length);
    set("#d6", a.count ?? "-");
    memList = mem;
    if (!$("#dv .ef")) renderDv();
    $("#de").innerHTML =
      [...run, ...nxt]
        .slice(0, 5)
        .map((x) => {
          const on = new Date(x.mulai) <= now;
          return `<div class="row"><div><b>${E(x.nama)}</b><br><small class="mut">${fmt(x.mulai)}${x.lokasi ? " · " + E(x.lokasi) : ""}</small></div><span class="pill ${on ? "hadir live" : "belum"}">${on ? "Berlangsung" : "Mulai " + rel(x.mulai) + " lagi"}</span></div>`;
        })
        .join("") ||
      empty(
        "Tidak ada event aktif",
        "Event yang berlangsung atau akan datang muncul di sini.",
      );
  };
  $("#rf").onclick = load;
  $("#dv").onclick = (e) => {
    const ed = e.target.closest(".ed");
    if (ed) return editAnggota(ed.closest("li"), ed.dataset.e);
    const b = e.target.closest(".dvb");
    if (!b) return;
    const box = b.parentElement,
      l = box.querySelector(".dvl"),
      buka = l.hidden;
    l.hidden = !buka;
    box.classList.toggle("open", buka);
    b.setAttribute("aria-expanded", String(buka));
    buka ? openDv.add(b.dataset.d) : openDv.delete(b.dataset.d);
  };
  $("#d2c").onclick = () => go("akun");
  upd();
  load();
  poll = setInterval(() => {
    if (!document.hidden) load();
  }, 20000);
};

V.pantau = async () => {
  const L = { hadir: "Hadir", terlambat: "Terlambat" },
    KAT = {
      db: "Database",
      jaringan: "Jaringan",
      api: "API",
      auth: "Login",
      absen: "Absen",
      event: "Event",
      akun: "Akun",
      sistem: "Sistem",
    },
    key = (x) => x.evid + x.nama + x.waktu;
  let tab = "act",
    lf = { level: "", kat: "" },
    logs = [],
    feed = [],
    evs = [],
    seen = null,
    n = 0;
  $("#view").innerHTML =
    `<div class="top"><h1>Pantau</h1><span class="pill hadir live">Live</span></div>
 <div class="stats"><div class="st"><b id="s1">-</b><span>Absen hari ini</span></div><div class="st o"><b id="s2">-</b><span>Error 24 jam</span></div><div class="st" id="s3c"><b class="sm" id="s3">-</b><span>Database</span></div></div>
 <div class="seg" id="tabs"><button data-p="act" class="on">Activity</button><button data-p="log">Audit Log</button></div><div id="pc"></div>`;
  onDb = () => {
    const b = $("#s3");
    if (!b) return;
    b.textContent = dbDown ? "Offline" : "Online";
    $("#s3c").className = "st" + (dbDown ? " r" : "");
  };
  onDb();
  const sum = async () => {
    const { data } = await sb.rpc("ringkas_log");
    if ($("#s2")) $("#s2").textContent = data ? data.error_24j : "-";
  };
  const actDraw = () => {
    if (!$("#aev")) {
      $("#pc").innerHTML =
        `<div class="card"><label style="margin-top:0">Event<select id="aev"><option value="all">Semua event terbaru</option>${evs.map((v) => `<option value="${v.id}">${E(v.nama)} · ${fmt(v.mulai)}</option>`).join("")}</select></label></div><div class="card" id="al"></div>`;
      $("#aev").onchange = actDraw;
    }
    const f = $("#aev").value,
      list = feed.filter((x) => f === "all" || x.evid === f).slice(0, 60),
      fresh = seen
        ? new Set(list.filter((x) => !seen.has(key(x))).map(key))
        : new Set();
    seen = new Set(feed.map(key));
    $("#al").innerHTML =
      list
        .map(
          (x) =>
            `<div class="act${fresh.has(key(x)) ? " new" : ""}"><i class="av">${E((x.nama || "?").trim().charAt(0).toUpperCase())}</i><div><b>${E(x.nama)}</b><small class="mut">${E(x.divisi)} · ${E(x.ev)}</small></div><div class="r2"><span class="pill ${x.status}">${L[x.status] || E(x.status)}</span><small class="mut">${ago(x.waktu)}</small></div></div>`,
        )
        .join("") ||
      empty(
        "Belum ada yang absen",
        "Aktivitas absen muncul di sini begitu anggota tercatat.",
      );
  };
  const actLoad = async () => {
    const { data: e } = await sb
      .from("events")
      .select("id,nama,mulai")
      .order("mulai", { ascending: false })
      .limit(5);
    if (!e) return;
    const res = await Promise.all(
      e.map((v) =>
        sb
          .rpc("rekap", { p_event: v.id })
          .then(
            (r) =>
              r.data &&
              r.data
                .filter((x) => x.waktu)
                .map((x) => ({ ...x, ev: v.nama, evid: v.id })),
          ),
      ),
    );
    if (res.some((r) => !r)) return;
    evs = e;
    feed = res.flat().sort((a, b) => new Date(b.waktu) - new Date(a.waktu));
    const hari = new Date().toDateString();
    if ($("#s1"))
      $("#s1").textContent = feed.filter(
        (x) => new Date(x.waktu).toDateString() === hari,
      ).length;
    if (tab === "act" && $("#pc")) actDraw();
  };
  const logRow = (l) =>
    `<details class="lr ${l.level}"><summary><i class="dot"></i><div class="lt"><b>${E(l.pesan)}</b><small class="mut">${E(KAT[l.kategori] || l.kategori)} · ${E(l.nama || "Tamu atau sistem")} · ${fmtS(l.terjadi_pada)}${new Date(l.created_at) - new Date(l.terjadi_pada) > 9e4 ? " · dikirim tertunda" : ""}</small></div></summary><pre>${E(JSON.stringify(l.detail || {}, null, 2))}</pre></details>`;
  const logLoad = async (more) => {
    const { data, error } = await sb.rpc("ambil_log", {
      p_limit: 50,
      p_level: lf.level || null,
      p_kategori: lf.kat || null,
      p_sebelum: more && logs.length ? logs[logs.length - 1].id : null,
    });
    if (!$("#ll")) return;
    if (error) {
      $("#ll").innerHTML = /ambil_log|schema cache|PGRST202/i.test(
        (error.message || "") + (error.code || ""),
      )
        ? empty(
            "Audit Log belum aktif",
            "Jalankan file audit_log.sql di Supabase (SQL Editor), lalu buka halaman ini lagi.",
          )
        : `<p class="msg">${E(error.message)}</p>`;
      return;
    }
    logs = more ? logs.concat(data || []) : data || [];
    $("#lm").hidden = (data || []).length < 50;
    $("#ll").innerHTML =
      logs.map(logRow).join("") ||
      empty("Log kosong", "Belum ada catatan untuk filter ini.");
  };
  const logDraw = () => {
    $("#pc").innerHTML = `<div class="seg" id="lvs">${[
      ["", "Semua"],
      ["error", "Error"],
      ["warn", "Peringatan"],
      ["info", "Info"],
    ]
      .map(
        ([v, t]) =>
          `<button data-v="${v}" class="${lf.level === v ? "on" : ""}">${t}</button>`,
      )
      .join("")}</div>
 <div class="card"><label style="margin-top:0">Kategori<select id="lk"><option value="">Semua kategori</option>${Object.entries(
   KAT,
 )
   .map(
     ([v, t]) =>
       `<option value="${v}"${lf.kat === v ? " selected" : ""}>${t}</option>`,
   )
   .join("")}</select></label><div id="ll"></div>
 <div class="acts" style="margin-top:12px"><button class="btn ghost sm" id="lm" hidden>Muat lebih banyak</button><button class="btn no sm" id="lc">Hapus log lebih dari 30 hari</button></div></div>`;
    $("#lvs").onclick = (ev) => {
      const b = ev.target.closest("[data-v]");
      if (!b) return;
      lf.level = b.dataset.v;
      logDraw();
      logLoad();
    };
    $("#lk").onchange = () => {
      lf.kat = $("#lk").value;
      logLoad();
    };
    $("#lm").onclick = () => logLoad(true);
    $("#lc").onclick = async () => {
      if (
        !confirm(
          "Hapus semua log yang lebih lama dari 30 hari? Tidak bisa dikembalikan.",
        )
      )
        return;
      const { data, error } = await sb.rpc("hapus_log_lama", { p_hari: 30 });
      if (error) return toast(error.message, "err");
      toast(data + " log dihapus");
      logLoad();
    };
  };
  $("#tabs").onclick = (ev) => {
    const b = ev.target.closest("[data-p]");
    if (!b || b.dataset.p === tab) return;
    tab = b.dataset.p;
    document
      .querySelectorAll("#tabs button")
      .forEach((x) => x.classList.toggle("on", x === b));
    if (tab === "act") {
      $("#pc").innerHTML = "";
      actDraw();
    } else {
      logDraw();
      logLoad();
    }
  };
  sum();
  actLoad();
  poll = setInterval(() => {
    if (document.hidden) return;
    if (tab === "act") actLoad();
    if (++n % 3 === 0) sum();
  }, 10000);
};

V.akun = async () => {
  const { data: p } = await sb
    .from("profiles")
    .select("*")
    .eq("status", "pending")
    .order("created_at");
  $("#view").innerHTML =
    `<h1>Permintaan akun</h1><div class="card">${(p || []).map((x) => `<div class="row"><div><b>${E(x.nama)}</b><br><small class="mut">${E(x.email)} · ${E(x.divisi)} · ${fmt(x.created_at)}</small></div><div class="acts"><button class="btn sm" data-s="approved" data-id="${x.id}" data-n="${E(x.nama)}">Terima</button><button class="btn sm no" data-s="rejected" data-id="${x.id}" data-n="${E(x.nama)}">Tolak</button></div></div>`).join("") || empty("Semua beres", "Tidak ada permintaan akun baru.")}</div>`;
  document.querySelectorAll("[data-id]").forEach(
    (b) =>
      (b.onclick = async () => {
        const { error } = await sb
          .from("profiles")
          .update({ status: b.dataset.s })
          .eq("id", b.dataset.id);
        if (error) return toast(error.message, "err");
        logEv(
          "info",
          "akun",
          (b.dataset.s === "approved" ? "Akun diterima: " : "Akun ditolak: ") +
            b.dataset.n,
        );
        toast(b.dataset.s === "approved" ? "Akun diterima" : "Akun ditolak");
        V.akun();
        badge();
      }),
  );
};

/* ===== IZIN: anggota mengajukan, admin memutuskan ===== */
const MAXF = 5 * 1024 * 1024,
  BUCKET = "bukti-izin",
  IZ = { pending: "Menunggu", approved: "Disetujui", rejected: "Ditolak" };
const kb = (n) =>
  n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.round(n / 1024) + " KB";
const izinSet = async () => {
  if (!me || me.role === "admin") return new Set();
  const { data } = await sb
    .from("izin")
    .select("events(nama,mulai)")
    .eq("user_id", me.id)
    .eq("status", "approved");
  return new Set(
    (data || [])
      .filter((x) => x.events)
      .map((x) => x.events.nama + "|" + new Date(x.events.mulai).getTime()),
  );
};
const applyIzin = (rows, zs) =>
  (rows || []).map((x) =>
    x.status === "tidak_hadir" &&
    zs.has(x.nama + "|" + new Date(x.mulai).getTime())
      ? { ...x, status: "izin" }
      : x,
  );
const fotoUrls = async (list) => {
  const paths = list
    .flatMap((x) => [x.foto_path, x.info_foto_path])
    .filter(Boolean);
  if (!paths.length) return {};
  const { data } = await sb.storage.from(BUCKET).createSignedUrls(paths, 3600);
  const m = {};
  (data || []).forEach((d) => {
    if (d.signedUrl) m[d.path] = d.signedUrl;
  });
  return m;
};
const fg = (u, t) =>
  `<figure class="fg">${u ? `<a href="${u}" target="_blank" rel="noopener" aria-label="Buka ${t} ukuran penuh"><img src="${u}" loading="lazy" alt="${t}"></a>` : '<div class="nof">Foto tidak bisa dimuat</div>'}<figcaption>${t}</figcaption></figure>`;
const izinCard = (x, urls, adm) => {
  const ev = x.events || {},
    pr = x.profiles || {};
  return `<div class="iz"><div class="izh"><div><b>${E(adm ? pr.nama || "Anggota" : ev.nama || "Event")}</b><br><small class="mut">${adm ? E(pr.divisi || "-") + " · " + E(ev.nama || "Event") + " · " + E(ev.tipe || "") : fmt(ev.mulai || x.created_at) + " · " + E(ev.tipe || "")}</small></div><span class="pill z-${x.status}">${IZ[x.status] || E(x.status)}</span></div>
 <p class="izt"><span class="mut">Alasan</span>${E(x.alasan)}</p>
 <div class="izf">${fg(urls[x.foto_path], "Foto bukti")}${x.info_foto_path ? fg(urls[x.info_foto_path], "Rincian info foto") : ""}</div>
 ${x.info_foto ? `<p class="izt"><span class="mut">Keterangan foto</span>${E(x.info_foto)}</p>` : ""}
 <small class="mut">Diajukan ${fmt(x.created_at)}</small>
 ${x.catatan_admin ? `<p class="izn"><b>Catatan admin:</b> ${E(x.catatan_admin)}</p>` : ""}
 ${adm && x.status === "pending" ? `<input class="cn" data-cn="${x.id}" maxlength="300" placeholder="Catatan untuk anggota (wajib jika ditolak)"><div class="acts" style="margin-top:10px"><button class="btn sm" data-ok="${x.id}">Setujui</button><button class="btn sm no" data-no="${x.id}">Tolak</button></div>` : ""}
 ${adm && x.status !== "pending" ? `<div class="acts" style="margin-top:10px"><button class="btn sm ghost" data-rs="${x.id}">Batalkan keputusan</button></div>` : ""}
 ${!adm && x.status === "pending" ? `<div class="acts" style="margin-top:10px"><button class="btn sm no" data-cx="${x.id}" data-p="${E(x.foto_path)}" data-p2="${E(x.info_foto_path || "")}">Batalkan pengajuan</button></div>` : ""}</div>`;
};

V.izin = () => (me.role === "admin" ? izinAdmin() : izinUser());

async function izinUser() {
  const [{ data: ev }, { data: iz, error: ie }] = await Promise.all([
    sb
      .from("events")
      .select("*")
      .gte("selesai", new Date().toISOString())
      .order("mulai"),
    sb
      .from("izin")
      .select("*,events(nama,mulai,tipe)")
      .eq("user_id", me.id)
      .order("created_at", { ascending: false }),
  ]);
  if (ie)
    return ($("#view").innerHTML =
      `<h1>Izin</h1><div class="card">${empty("Fitur izin belum aktif", "Minta admin menjalankan file izin.sql di Supabase (SQL Editor), lalu buka halaman ini lagi.")}</div>`);
  const done = new Set((iz || []).map((x) => x.event_id)),
    opts = (ev || []).filter((e) => !done.has(e.id)),
    urls = await fotoUrls(iz || []);
  $("#view").innerHTML = `<h1>Izin</h1>
 ${
   opts.length
     ? `<form class="card" id="f"><h2 class="sec">Ajukan izin</h2><label for="ev" style="margin-top:0">Proker / Rapat / Kegiatan</label><select id="ev" required><option value="">Pilih event</option>${opts.map((e) => `<option value="${e.id}">${E(e.tipe)} · ${E(e.nama)} · ${fmt(e.mulai)}</option>`).join("")}</select>
 <label for="al">Alasan izin</label><textarea id="al" required minlength="5" maxlength="500" rows="3" placeholder="Contoh: Sakit, ada acara keluarga, bentrok jadwal kuliah"></textarea>
 <label for="ft">Upload foto bukti (maks 5 MB)</label><input id="ft" type="file" accept="image/*" required>
 <div class="pv" id="pv" hidden><img id="pi" alt="Pratinjau foto"><small class="mut" id="pn"></small></div>
 <label for="ft2">Upload rincian info foto (maks 5 MB)</label><input id="ft2" type="file" accept="image/*" required>
 <div class="pv" id="pv2" hidden><img id="pi2" alt="Pratinjau rincian info foto"><small class="mut" id="pn2"></small></div>
 <p class="msg" id="msg" role="alert"></p><button class="btn" style="width:100%">Kirim izin</button></form>`
     : `<div class="card">${empty("Tidak ada event untuk diizinkan", (ev || []).length ? "Kamu sudah mengajukan izin untuk semua event yang akan datang." : "Izin bisa diajukan begitu panitia membuat event.")}</div>`
 }
 <h2 class="sec">Pengajuan izinku</h2><div id="il">${(iz || []).map((x) => izinCard(x, urls, false)).join("") || `<div class="card">${empty("Belum ada pengajuan", "Izin yang kamu kirim dan statusnya muncul di sini.")}</div>`}</div>`;
  document.querySelectorAll("[data-cx]").forEach(
    (b) =>
      (b.onclick = async () => {
        if (!confirm("Batalkan pengajuan izin ini?")) return;
        const { error } = await sb.from("izin").delete().eq("id", b.dataset.cx);
        if (error) return toast(error.message, "err");
        await sb.storage
          .from(BUCKET)
          .remove([b.dataset.p, b.dataset.p2].filter(Boolean));
        toast("Pengajuan dibatalkan");
        izinUser();
      }),
  );
  if (!opts.length) return;
  const cek = (f) => {
    if (f.size > MAXF)
      return "Ukuran foto " + kb(f.size) + " melebihi batas 5 MB.";
    if (!/^image\//.test(f.type))
      return "File harus berupa gambar (JPG, PNG, WEBP).";
    return "";
  };
  const objs = {};
  const bindFoto = (inp, pvId, imgId, nmId) => {
    $(inp).onchange = () => {
      const f = $(inp).files[0],
        pv = $(pvId);
      $("#msg").textContent = "";
      if (objs[inp]) URL.revokeObjectURL(objs[inp]);
      if (!f) return (pv.hidden = true);
      const err = cek(f);
      if (err) {
        $(inp).value = "";
        pv.hidden = true;
        return toast(err, "err");
      }
      objs[inp] = URL.createObjectURL(f);
      $(imgId).src = objs[inp];
      $(nmId).textContent = f.name + " · " + kb(f.size);
      pv.hidden = false;
    };
  };
  bindFoto("#ft", "#pv", "#pi", "#pn");
  bindFoto("#ft2", "#pv2", "#pi2", "#pn2");
  $("#f").onsubmit = async (e) => {
    e.preventDefault();
    const b = $("#f .btn"),
      f1 = $("#ft").files[0],
      f2 = $("#ft2").files[0],
      fail = (t) => {
        $("#msg").textContent = t;
        b.disabled = false;
        b.textContent = "Kirim izin";
      };
    if (!f1) return fail("Pilih foto bukti dulu.");
    if (!f2) return fail("Pilih foto rincian info dulu.");
    const err = cek(f1) || cek(f2);
    if (err) return fail(err);
    b.disabled = true;
    b.textContent = "Mengunggah…";
    $("#msg").textContent = "";
    const ext = (f) =>
        (f.name.split(".").pop() || "jpg")
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "")
          .slice(0, 5) || "jpg",
      ts = Date.now(),
      p1 = `${me.id}/${ts}-bukti.${ext(f1)}`,
      p2 = `${me.id}/${ts}-info.${ext(f2)}`,
      evName = $("#ev").selectedOptions[0]?.textContent || "",
      st = sb.storage.from(BUCKET);
    const u1 = await st.upload(p1, f1, { contentType: f1.type, upsert: false });
    if (u1.error) return fail("Foto bukti gagal diunggah: " + u1.error.message);
    const u2 = await st.upload(p2, f2, { contentType: f2.type, upsert: false });
    if (u2.error) {
      await st.remove([p1]);
      return fail("Foto rincian gagal diunggah: " + u2.error.message);
    }
    const { error } = await sb.from("izin").insert({
      event_id: $("#ev").value,
      user_id: me.id,
      alasan: $("#al").value.trim(),
      foto_path: p1,
      info_foto_path: p2,
    });
    if (error) {
      await st.remove([p1, p2]);
      return fail(
        error.code === "23505"
          ? "Kamu sudah mengajukan izin untuk event ini."
          : error.message,
      );
    }
    logEv("info", "event", "Izin diajukan: " + evName);
    toast("Izin terkirim. Menunggu keputusan admin.");
    izinUser();
  };
}

async function izinAdmin() {
  let st = "pending",
    fe = "all",
    all = [],
    urls = {};
  $("#view").innerHTML = `<div class="top"><h1>Izin</h1><button class="btn ghost sm" id="rf">Segarkan</button></div>
 <div class="seg" id="sg"></div>
 <div class="card"><label for="fe" style="margin-top:0">Event</label><select id="fe"></select></div><div id="il"></div>`;
  const draw = () => {
    if (!$("#sg")) return;
    const cnt = (s) => all.filter((x) => x.status === s).length;
    $("#sg").innerHTML = [
      ["pending", "Menunggu"],
      ["approved", "Disetujui"],
      ["rejected", "Ditolak"],
      ["all", "Semua"],
    ]
      .map(
        ([v, t]) =>
          `<button data-v="${v}" class="${st === v ? "on" : ""}">${t}${v === "all" ? "" : " " + cnt(v)}</button>`,
      )
      .join("");
    const evs = [
      ...new Map(
        all.filter((x) => x.events).map((x) => [x.event_id, x.events.nama]),
      ),
    ];
    $("#fe").innerHTML =
      `<option value="all">Semua event</option>` +
      evs
        .map(
          ([id, n]) =>
            `<option value="${id}"${String(id) === String(fe) ? " selected" : ""}>${E(n)}</option>`,
        )
        .join("");
    const list = all.filter(
      (x) =>
        (st === "all" || x.status === st) &&
        (fe === "all" || String(x.event_id) === String(fe)),
    );
    $("#il").innerHTML =
      list.map((x) => izinCard(x, urls, true)).join("") ||
      `<div class="card">${empty("Tidak ada izin", st === "pending" ? "Tidak ada pengajuan yang menunggu keputusan." : "Belum ada data untuk filter ini.")}</div>`;
    bind();
  };
  const decide = async (id, status, note) => {
    const { error } = await sb
      .from("izin")
      .update({
        status,
        catatan_admin: note || null,
        diproses_oleh: status === "pending" ? null : me.id,
        diproses_pada: status === "pending" ? null : new Date().toISOString(),
      })
      .eq("id", id);
    if (error) return toast(error.message, "err");
    const x = all.find((v) => String(v.id) === String(id));
    logEv(
      "info",
      "event",
      `Izin ${IZ[status].toLowerCase()}: ${x?.profiles?.nama || ""} (${x?.events?.nama || ""})`,
    );
    toast("Izin " + IZ[status].toLowerCase());
    load();
    badge();
  };
  const bind = () => {
    const note = (id) =>
      document.querySelector(`[data-cn="${id}"]`)?.value.trim() || "";
    document
      .querySelectorAll("[data-ok]")
      .forEach(
        (b) => (b.onclick = () => decide(b.dataset.ok, "approved", note(b.dataset.ok))),
      );
    document.querySelectorAll("[data-no]").forEach(
      (b) =>
        (b.onclick = () => {
          const n = note(b.dataset.no);
          if (!n) {
            document.querySelector(`[data-cn="${b.dataset.no}"]`)?.focus();
            return toast("Isi catatan alasan penolakan dulu", "err");
          }
          decide(b.dataset.no, "rejected", n);
        }),
    );
    document.querySelectorAll("[data-rs]").forEach(
      (b) =>
        (b.onclick = () => {
          if (confirm("Kembalikan izin ini ke status menunggu?"))
            decide(b.dataset.rs, "pending", "");
        }),
    );
  };
  const load = async () => {
    const { data, error } = await sb
      .from("izin")
      .select("*,profiles(nama,divisi,email),events(nama,mulai,tipe)")
      .order("created_at", { ascending: false })
      .limit(300);
    if (!$("#il")) return;
    if (error)
      return ($("#il").innerHTML =
        `<div class="card">${empty("Fitur izin belum aktif", "Jalankan file izin.sql di Supabase (SQL Editor), lalu buka halaman ini lagi.")}</div>`);
    all = data || [];
    urls = await fotoUrls(all);
    draw();
  };
  $("#sg").onclick = (ev) => {
    const b = ev.target.closest("[data-v]");
    if (!b) return;
    st = b.dataset.v;
    draw();
  };
  $("#fe").onchange = () => {
    fe = $("#fe").value;
    draw();
  };
  $("#rf").onclick = load;
  await load();
  poll = setInterval(() => {
    const ngetik = [...document.querySelectorAll(".cn")].some((i) => i.value);
    if (!document.hidden && !ngetik) load();
  }, 30000);
}

/* ===== TRANSPARANSI (anggota): absensi per event + daftar anggota per divisi ===== */
V.tim = async () => {
  const eo = await evOpts(1);
  let tab = "absen",
    rows = [],
    tim = [];
  const openD = new Set(),
    L = { hadir: "Hadir", terlambat: "Terlambat", izin: "Izin", belum: "Belum" },
    aku = (x) => x.nama === me.nama && x.divisi === me.divisi,
    belum = (t, d) =>
      `<div class="card">${empty(t, d)}</div>`;
  $("#view").innerHTML = `<h1>Transparansi</h1><div class="seg" id="sg"><button data-v="absen" class="on">Absensi</button><button data-v="tim">Anggota divisi</button></div><div id="tp"></div>`;

  const drawAbsen = () => {
    const f = $("#fd")?.value || "",
      lst = rows.filter((x) => !f || x.divisi === f),
      n = (s) => lst.filter((x) => x.status === s).length,
      hdr = n("hadir") + n("terlambat"),
      pct = lst.length ? Math.round((hdr / lst.length) * 100) : 0;
    $("#ch").innerHTML =
      ["hadir", "terlambat", "izin", "belum"]
        .map((s) => `<span class="ch ${s}">${L[s]} ${n(s)}</span>`)
        .join("") +
      `<div class="bar" style="flex-basis:100%"><i style="width:${pct}%"></i></div><small class="mut" style="flex-basis:100%">${hdr} dari ${lst.length} anggota hadir (${pct}%)</small>`;
    $("#tb").innerHTML =
      `<table><tr><th>Nama</th><th>Divisi</th><th class="hm">Jam absen</th><th>Status</th></tr>${lst.map((x) => `<tr${aku(x) ? ' class="me"' : ""}><td>${E(x.nama)}${aku(x) ? ' <small class="mut">(kamu)</small>' : ""}</td><td>${E(x.divisi)}</td><td class="hm">${x.waktu ? jam(x.waktu) : "-"}</td><td><span class="pill ${x.status}">${L[x.status] || E(x.status)}</span></td></tr>`).join("") || '<tr><td colspan="4" class="mut">Belum ada data untuk filter ini.</td></tr>'}</table>`;
  };
  const loadAbsen = async () => {
    const { data, error } = await sb.rpc("transparansi_event", {
      p_event: $("#ev").value,
    });
    if (error) {
      $("#ch").innerHTML = "";
      return ($("#tb").innerHTML =
        `${empty("Transparansi belum aktif", "Minta admin menjalankan file transparansi.sql di Supabase (SQL Editor), lalu buka halaman ini lagi.")}`);
    }
    rows = data || [];
    drawAbsen();
  };
  const panelAbsen = () => {
    if (!eo)
      return ($("#tp").innerHTML = belum(
        "Belum ada event",
        "Transparansi absensi muncul setelah ada event.",
      ));
    $("#tp").innerHTML = `<div class="card"><label for="ev" style="margin-top:0">Event</label><select id="ev">${eo}</select><label for="fd">Divisi</label><select id="fd"><option value="">Semua divisi</option>${DIV.map((d) => `<option>${E(d)}</option>`).join("")}</select><div class="chips" id="ch"></div></div><div class="card tw" id="tb"></div>`;
    $("#ev").onchange = loadAbsen;
    $("#fd").onchange = drawAbsen;
    loadAbsen();
    clearInterval(poll);
    poll = setInterval(() => {
      if (!document.hidden && tab === "absen") loadAbsen();
    }, 20000);
  };

  const drawTim = () => {
    const q = ($("#q")?.value || "").trim().toLowerCase();
    $("#tl").innerHTML =
      DIV.map((d, i) => {
        const all = tim.filter((x) => x.divisi === d),
          nm = q ? all.filter((x) => x.nama.toLowerCase().includes(q)) : all;
        if (q && !nm.length) return "";
        const open = q || openD.has(d);
        return `<div class="dv${open ? " open" : ""}"><button type="button" class="dvb" data-d="${E(d)}" aria-expanded="${!!open}" aria-controls="tl${i}"><span class="dvt"><span>${E(d)}</span><b>${all.length}</b></span></button><ol class="dvl" id="tl${i}"${open ? "" : " hidden"}>${nm.map((x) => `<li>${E(x.nama)}${aku(x) ? ' <span class="pill belum">kamu</span>' : ""}</li>`).join("") || '<li class="kos">Belum ada anggota</li>'}</ol></div>`;
      }).join("") ||
      `<p class="mut">Tidak ada nama yang cocok.</p>`;
  };
  const panelTim = async () => {
    clearInterval(poll);
    $("#tp").innerHTML = `<div class="card"><label for="q" style="margin-top:0">Cari nama</label><input id="q" type="search" placeholder="Ketik nama anggota" autocomplete="off"><div id="tl" style="margin-top:8px"></div></div>`;
    const { data, error } = await sb.rpc("anggota_divisi");
    if (error)
      return ($("#tl").innerHTML =
        empty("Daftar belum aktif", "Minta admin menjalankan file transparansi.sql di Supabase (SQL Editor), lalu buka halaman ini lagi."));
    tim = data || [];
    drawTim();
    $("#q").oninput = drawTim;
    $("#tl").onclick = (e) => {
      const b = e.target.closest(".dvb");
      if (!b) return;
      const d = b.dataset.d;
      openD.has(d) ? openD.delete(d) : openD.add(d);
      drawTim();
    };
  };

  $("#sg").onclick = (e) => {
    const b = e.target.closest("[data-v]");
    if (!b) return;
    tab = b.dataset.v;
    document
      .querySelectorAll("#sg button")
      .forEach((x) => x.classList.toggle("on", x === b));
    tab === "absen" ? panelAbsen() : panelTim();
  };
  panelAbsen();
};

/* ===== PIKET (anggota): Segera hadir ===== */
V.piket = () => {
  $("#view").innerHTML = `<h1>Absensi piket <span class="soon">Segera hadir</span></h1>
 <div class="card cs"><div class="ico">${IC.piket}</div><h2>Fitur piket sedang disiapkan</h2><p class="mut">Nanti kamu bisa absen piket langsung dari sini. Hasilnya otomatis masuk ke rekap piket admin.</p><button class="btn" disabled>Absen piket · belum tersedia</button></div>`;
};

boot();
