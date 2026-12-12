/* Pantau > Storage database
   Kartu ringkasan penyimpanan (database, file, tabel terbesar) di halaman Pantau admin.
   Dimuat SETELAH app.js. Data dari fungsi Supabase public.ringkas_storage() (hanya admin).
   Batas mengikuti paket Free Supabase: database 500 MB, file 1 GB. Ubah LIMIT jika paket naik. */
(() => {
  const MiB = 1048576,
    LIMIT = { db: 500 * MiB, file: 1024 * MiB },
    REFRESH = 30000;

  const sz = (b) =>
    b >= 1073741824
      ? (b / 1073741824).toFixed(2) + " GB"
      : b >= MiB
        ? (b / MiB).toFixed(1) + " MB"
        : Math.round(b / 1024) + " KB";
  const lvl = (p) => (p >= 90 ? " bad" : p >= 70 ? " warn" : "");
  const meter = (label, used, max, sub) => {
    const p = max ? Math.min(100, (used / max) * 100) : 0;
    return `<div class="stk-m"><div class="stk-h"><span>${label}</span><b>${p > 0 && p < 1 ? "<1" : Math.round(p)}%</b></div><div class="bar${lvl(p)}"><i style="width:${used > 0 ? Math.max(p, 1.5) : 0}%"></i></div><small class="mut">${sz(used)} dari ${sz(max)} · sisa ${sz(Math.max(0, max - used))}${sub ? " · " + sub : ""}</small></div>`;
  };

  if (!document.getElementById("stk-css")) {
    const st = document.createElement("style");
    st.id = "stk-css";
    st.textContent = `
.stk h2{margin-top:0}
.stk-m{margin:2px 0 14px}
.stk-h{display:flex;justify-content:space-between;gap:10px;font-size:15px}
.stk-h b{color:var(--blue)}
.stk .bar{margin:8px 0}
.bar.warn i{background:linear-gradient(90deg,var(--o),#f7a64f)}
.bar.bad i{background:linear-gradient(90deg,var(--r),#f06a6e)}
.stk details{margin:4px 0 10px}
.stk summary{cursor:pointer;font-size:14px;font-weight:600;list-style:none;padding:6px 0}
.stk summary::-webkit-details-marker{display:none}
.stk summary::before{content:"";display:inline-block;width:7px;height:7px;margin:0 10px 2px 2px;border-right:2px solid var(--mut);border-bottom:2px solid var(--mut);transform:rotate(-45deg);transition:transform .2s}
.stk details[open] summary::before{transform:rotate(45deg)}
.stk-t{margin:10px 0}
.stk-t .stk-h{font-size:14px}
`;
    document.head.appendChild(st);
  }

  const orig = V.pantau;
  V.pantau = async function () {
    const r = await orig.apply(this, arguments);
    const tabs = $("#tabs");
    if (!tabs) return r;
    const c = document.createElement("div");
    c.className = "card stk";
    c.id = "stc";
    c.innerHTML = `<h2 class="sec">Storage database</h2><p class="mut">Memuat…</p>`;
    tabs.before(c);

    let data = null,
      err = "",
      openT = false;
    c.addEventListener(
      "toggle",
      (e) => {
        if (e.target.tagName === "DETAILS") openT = e.target.open;
      },
      true,
    );

    const paint = () => {
      const head = `<h2 class="sec">Storage database</h2>`;
      if (!data) {
        c.innerHTML =
          head +
          `<p class="mut">${
            /ringkas_storage|PGRST202|schema cache/i.test(err)
              ? "Fungsi ringkas_storage belum ada di Supabase."
              : err
                ? E(err)
                : "Memuat…"
          }</p>`;
        return;
      }
      const d = data,
        fileB = d.bucket.reduce((a, b) => a + b.bytes, 0),
        fileN = d.bucket.reduce((a, b) => a + b.file, 0),
        mx = Math.max(1, ...d.tabel.map((t) => t.bytes));
      c.innerHTML =
        head +
        meter("Database", d.db_bytes, LIMIT.db) +
        meter("File (foto izin)", fileB, LIMIT.file, fileN + " file") +
        `<details${openT ? " open" : ""}><summary>Tabel terbesar</summary>${
          d.tabel
            .map(
              (t) =>
                `<div class="stk-t"><div class="stk-h"><span>${E(t.nama)} <small class="mut">${t.baris} baris</small></span><b>${sz(t.bytes)}</b></div><div class="bar"><i style="width:${Math.max(2, Math.round((t.bytes / mx) * 100))}%"></i></div></div>`,
            )
            .join("") || '<p class="mut">Belum ada tabel.</p>'
        }</details><small class="mut">Diperbarui ${jam(d.waktu)} · batas paket Free Supabase</small>`;
    };

    const load = async () => {
      const res = await sb.rpc("ringkas_storage");
      if (!document.contains(c)) return;
      if (res.error) {
        if (!data) err = res.error.message || "Gagal memuat";
      } else {
        data = res.data;
        err = "";
      }
      paint();
    };
    load();
    const id = setInterval(() => {
      if (!document.contains(c)) return clearInterval(id);
      if (!document.hidden) load();
    }, REFRESH);
    return r;
  };
})();
