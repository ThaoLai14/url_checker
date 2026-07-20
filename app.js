"use strict";

/* ============================================================
   URL Checker — client-side only
   Cách hoạt động:
   - Không có proxy: dùng fetch mode "no-cors". Nếu request resolve
     (kết nối được tới server) => SỐNG. Nếu reject (DNS lỗi, từ chối
     kết nối, timeout) => CHẾT. Không đọc được mã HTTP thật (opaque).
   - Có CORS proxy: fetch qua proxy, đọc được mã HTTP thật:
       2xx/3xx => SỐNG, 4xx/5xx => CHẾT.
   ============================================================ */

const $ = (id) => document.getElementById(id);

const el = {
  urls: $("urls"),
  file: $("file"),
  sample: $("sample"),
  clear: $("clear"),
  counter: $("counter"),
  timeout: $("timeout"),
  concurrency: $("concurrency"),
  mode: $("mode"),
  proxy: $("proxy"),
  proxyField: $("proxyField"),
  run: $("run"),
  donut: $("donut"),
  donutPct: $("donutPct"),
  statAlive: $("statAlive"),
  statDead: $("statDead"),
  statUnknown: $("statUnknown"),
  statTotal: $("statTotal"),
  progressBar: $("progressBar"),
  progressLabel: $("progressLabel"),
  tbody: $("tbody"),
  filters: $("filters"),
  exportHtml: $("exportHtml"),
  exportCsv: $("exportCsv"),
  exportJson: $("exportJson"),
};

let results = [];       // { id, url, status, httpCode, ms, note }
let currentFilter = "all";
let running = false;

/* ---------- Helpers ---------- */

function parseUrls(text) {
  const seen = new Set();
  const list = [];
  text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .forEach((raw) => {
      let url = raw;
      if (!/^https?:\/\//i.test(url)) url = "https://" + url;
      const key = url.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(url);
      }
    });
  return list;
}

function isValidUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}

function updateCounter() {
  const n = parseUrls(el.urls.value).length;
  el.counter.textContent = `${n} URL`;
}

/* ---------- Core check ---------- */

// Danh sách proxy công khai thử nối tiếp (fallback). allorigins/get cho
// biết ĐÚNG mã HTTP của URL đích qua trường status.http_code; các proxy
// còn lại chuyển tiếp status của đích vào res.status.
const PROXY_CHAIN = [
  {
    name: "allorigins",
    build: (u) => "https://api.allorigins.win/get?url=" + encodeURIComponent(u),
    parse: async (res) => {
      if (!res.ok) throw new Error("proxy_" + res.status);
      const data = await res.json();
      const code = data && data.status ? data.status.http_code : 0;
      if (!code) throw new Error("no_code");
      return code; // mã HTTP thật của đích (0 = không kết nối được)
    },
  },
  {
    name: "codetabs",
    build: (u) => "https://api.codetabs.com/v1/proxy/?quest=" + encodeURIComponent(u),
    parse: async (res) => res.status,
  },
  {
    name: "corsproxy",
    build: (u) => "https://corsproxy.io/?url=" + encodeURIComponent(u),
    parse: async (res) => res.status,
  },
];

function classifyCode(code) {
  // 2xx/3xx => sống; 4xx/5xx => chết.
  return code >= 200 && code < 400 ? "alive" : "dead";
}

async function fetchWithTimeout(url, opts, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...opts, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function checkAccurate(url, timeoutMs) {
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  let lastErr = "";

  for (const proxy of PROXY_CHAIN) {
    try {
      const res = await fetchWithTimeout(
        proxy.build(url),
        { cache: "no-store", redirect: "follow", mode: "cors" },
        timeoutMs
      );
      const code = await proxy.parse(res);
      if (!code || code === 0) {
        return { status: "dead", httpCode: null, ms: elapsed(),
          note: "Không kết nối được tới máy chủ đích (DNS/mạng)." };
      }
      const st = classifyCode(code);
      return { status: st, httpCode: code, ms: elapsed(),
        note: (st === "alive" ? "Máy chủ phản hồi thành công." : `Máy chủ trả về ${code}.`) +
              ` (qua ${proxy.name})` };
    } catch (err) {
      lastErr = err && err.name === "AbortError" ? "timeout" : (err && err.message) || "error";
      // thử proxy tiếp theo
    }
  }

  // Tất cả proxy đều thất bại -> KHÔNG kết luận link chết.
  return { status: "unknown", httpCode: null, ms: elapsed(),
    note: `Không xác định được — các proxy công khai đang quá tải/chặn (${lastErr}). ` +
          `Thử lại sau, hoặc dùng chế độ Nhanh / Proxy tùy chỉnh.` };
}

async function checkUrl(url, timeoutMs, mode, customProxy) {
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);

  // ---- Chế độ CHÍNH XÁC: fallback qua nhiều proxy để đọc mã HTTP thật ----
  if (mode === "accurate") {
    return checkAccurate(url, timeoutMs);
  }

  try {
    // ---- Proxy tùy chỉnh: dùng res.status ----
    if (mode === "custom" && customProxy) {
      const res = await fetchWithTimeout(
        customProxy + encodeURIComponent(url),
        { cache: "no-store", redirect: "follow", mode: "cors" },
        timeoutMs
      );
      const code = res.status;
      return { status: classifyCode(code), httpCode: code, ms: elapsed(),
        note: classifyCode(code) === "alive" ? "Phản hồi thành công qua proxy." : `Server trả về ${code}.` };
    }

    // ---- Chế độ NHANH: no-cors (chỉ biết sống/chết) ----
    await fetchWithTimeout(
      url,
      { cache: "no-store", redirect: "follow", mode: "no-cors" },
      timeoutMs
    );
    return { status: "alive", httpCode: null, ms: elapsed(),
      note: "Kết nối được (no-cors — KHÔNG đọc được mã HTTP, không bắt được 404)." };
  } catch (err) {
    const aborted = err.name === "AbortError";
    return {
      status: "dead",
      httpCode: null,
      ms: elapsed(),
      note: aborted
        ? `Hết thời gian chờ (> ${timeoutMs} ms)`
        : "Không kết nối được (DNS lỗi / từ chối kết nối / mạng)",
    };
  }
}

/* ---------- Concurrency runner ---------- */

async function runPool(items, limit, worker, onProgress) {
  let index = 0;
  let done = 0;
  const total = items.length;

  async function next() {
    while (index < total) {
      const i = index++;
      await worker(items[i], i);
      done++;
      onProgress(done, total);
    }
  }

  const pool = Array.from({ length: Math.min(limit, total) }, next);
  await Promise.all(pool);
}

/* ---------- Rendering ---------- */

function statusMeta(status) {
  switch (status) {
    case "alive": return { cls: "status-alive", label: "Sống" };
    case "dead": return { cls: "status-dead", label: "Chết" };
    case "pending": return { cls: "status-pending", label: "Đang kiểm tra" };
    default: return { cls: "status-unknown", label: "Không rõ" };
  }
}

function rowHtml(r) {
  const m = statusMeta(r.status);
  const pill =
    r.status === "pending"
      ? `<span class="status-pill status-pending"><span class="spin"></span> Đang kiểm tra</span>`
      : `<span class="status-pill ${m.cls}">${m.label}</span>`;
  const code = r.httpCode != null ? r.httpCode : "—";
  const ms = r.ms != null ? `${r.ms} ms` : "—";
  return `
    <tr data-status="${r.status}">
      <td class="mono">${r.id}</td>
      <td><a href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.url)}</a></td>
      <td>${pill}</td>
      <td class="mono">${code}</td>
      <td class="mono">${ms}</td>
      <td class="note">${escapeHtml(r.note || "")}</td>
    </tr>`;
}

function renderTable() {
  if (!results.length) {
    el.tbody.innerHTML = `<tr class="empty"><td colspan="6">Chưa có kết quả. Nhập URL và bấm “Bắt đầu kiểm tra”.</td></tr>`;
    return;
  }
  const rows = results
    .filter((r) => currentFilter === "all" || r.status === currentFilter)
    .map(rowHtml)
    .join("");
  el.tbody.innerHTML =
    rows || `<tr class="empty"><td colspan="6">Không có mục nào ở bộ lọc này.</td></tr>`;
}

function updateSummary() {
  const total = results.length;
  const alive = results.filter((r) => r.status === "alive").length;
  const dead = results.filter((r) => r.status === "dead").length;
  const unknown = results.filter((r) => r.status === "unknown").length;
  const decided = alive + dead + unknown;

  el.statTotal.textContent = total;
  el.statAlive.textContent = alive;
  el.statDead.textContent = dead;
  el.statUnknown.textContent = unknown;

  const pAlive = decided ? (alive / decided) * 100 : 0;
  const pDead = decided ? (dead / decided) * 100 : 0;
  const pUnknown = decided ? (unknown / decided) * 100 : 0;

  el.donut.style.setProperty("--alive", pAlive.toFixed(1));
  el.donut.style.setProperty("--dead", pDead.toFixed(1));
  el.donut.style.setProperty("--unknown", pUnknown.toFixed(1));
  el.donutPct.textContent = `${Math.round(pAlive)}%`;
}

function setProgress(done, total) {
  const pct = total ? (done / total) * 100 : 0;
  el.progressBar.style.width = `${pct}%`;
  el.progressLabel.textContent =
    done < total ? `Đang kiểm tra ${done}/${total}…` : `Hoàn tất ${total}/${total} URL.`;
}

/* ---------- Run ---------- */

async function run() {
  if (running) return;
  const urls = parseUrls(el.urls.value);

  if (!urls.length) {
    el.progressLabel.textContent = "⚠️ Chưa có URL nào để kiểm tra.";
    return;
  }

  const invalid = urls.filter((u) => !isValidUrl(u));
  const timeoutMs = Math.max(1000, parseInt(el.timeout.value, 10) || 8000);
  const concurrency = Math.min(20, Math.max(1, parseInt(el.concurrency.value, 10) || 6));
  const mode = el.mode.value;
  const customProxy = el.proxy.value.trim();

  running = true;
  el.run.disabled = true;
  el.run.textContent = "⏳ Đang kiểm tra…";
  toggleExports(true);

  results = urls.map((url, i) => ({
    id: i + 1,
    url,
    status: isValidUrl(url) ? "pending" : "unknown",
    httpCode: null,
    ms: null,
    note: isValidUrl(url) ? "" : "URL không hợp lệ",
  }));
  renderTable();
  updateSummary();
  setProgress(0, results.length);

  await runPool(
    results,
    concurrency,
    async (r) => {
      if (r.status === "unknown") return; // invalid, skip
      const out = await checkUrl(r.url, timeoutMs, mode, customProxy);
      Object.assign(r, out);
      renderTable();
      updateSummary();
    },
    setProgress
  );

  running = false;
  el.run.disabled = false;
  el.run.textContent = "🚀 Bắt đầu kiểm tra";
  toggleExports(false);

  const alive = results.filter((r) => r.status === "alive").length;
  const dead = results.filter((r) => r.status === "dead").length;
  el.progressLabel.textContent =
    `Hoàn tất: ${alive} sống · ${dead} chết` +
    (invalid.length ? ` · ${invalid.length} URL không hợp lệ` : "") +
    (mode === "fast" ? " · (no-cors: mã HTTP không khả dụng)" : "");
}

function toggleExports(disabled) {
  el.exportHtml.disabled = disabled;
  el.exportCsv.disabled = disabled;
  el.exportJson.disabled = disabled;
}

/* ---------- Export ---------- */

function download(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
}

function exportJson() {
  const payload = {
    generatedAt: new Date().toISOString(),
    summary: summaryObject(),
    results,
  };
  download(`url-report-${stamp()}.json`, JSON.stringify(payload, null, 2), "application/json");
}

function exportCsv() {
  const header = ["#", "URL", "Trạng thái", "Mã HTTP", "Thời gian (ms)", "Ghi chú"];
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = results.map((r) =>
    [r.id, r.url, statusMeta(r.status).label, r.httpCode ?? "", r.ms ?? "", r.note].map(esc).join(",")
  );
  download(`url-report-${stamp()}.csv`, "\uFEFF" + [header.join(","), ...lines].join("\r\n"), "text/csv");
}

function summaryObject() {
  const total = results.length;
  const alive = results.filter((r) => r.status === "alive").length;
  const dead = results.filter((r) => r.status === "dead").length;
  const unknown = results.filter((r) => r.status === "unknown").length;
  return { total, alive, dead, unknown };
}

function exportHtml() {
  const s = summaryObject();
  const rows = results
    .map((r) => {
      const m = statusMeta(r.status);
      return `<tr>
        <td>${r.id}</td>
        <td><a href="${escapeHtml(r.url)}">${escapeHtml(r.url)}</a></td>
        <td class="s ${m.cls}">${m.label}</td>
        <td>${r.httpCode ?? "—"}</td>
        <td>${r.ms != null ? r.ms + " ms" : "—"}</td>
        <td>${escapeHtml(r.note || "")}</td>
      </tr>`;
    })
    .join("");

  const pAlive = s.total ? Math.round((s.alive / s.total) * 100) : 0;
  const html = `<!DOCTYPE html>
<html lang="vi"><head><meta charset="UTF-8">
<title>Báo cáo kiểm tra URL — ${new Date().toLocaleString("vi-VN")}</title>
<style>
  body{font-family:"Segoe UI",system-ui,Arial,sans-serif;background:#0b1020;color:#e8edff;margin:0;padding:32px;}
  h1{margin:0 0 4px;background:linear-gradient(90deg,#6c8cff,#7a5cff);-webkit-background-clip:text;background-clip:text;color:transparent;}
  .meta{color:#9aa6d0;font-size:14px;margin-bottom:24px;}
  .cards{display:flex;gap:14px;flex-wrap:wrap;margin-bottom:24px;}
  .c{flex:1;min-width:130px;background:#161f3d;border:1px solid #26325c;border-radius:14px;padding:16px;}
  .c b{display:block;font-size:30px;margin-bottom:4px;}
  .c.alive b{color:#2ecc71}.c.dead b{color:#ff5c72}.c.unknown b{color:#ffb020}.c.total b{color:#6c8cff}
  .c span{color:#9aa6d0;font-size:13px;}
  table{width:100%;border-collapse:collapse;font-size:14px;background:#161f3d;border-radius:14px;overflow:hidden;}
  th,td{padding:11px 14px;text-align:left;border-top:1px solid #26325c;}
  th{background:#1b264a;color:#9aa6d0;}
  a{color:#6c8cff;text-decoration:none;word-break:break-all;}
  .s{font-weight:600;}.status-alive{color:#2ecc71}.status-dead{color:#ff5c72}.status-unknown{color:#ffb020}
  .bar{height:10px;border-radius:999px;background:#26325c;overflow:hidden;margin:6px 0 24px;max-width:420px;}
  .bar>i{display:block;height:100%;width:${pAlive}%;background:linear-gradient(90deg,#6c8cff,#7a5cff);}
  footer{color:#9aa6d0;font-size:12px;margin-top:24px;}
</style></head><body>
  <h1>🔗 Báo cáo kiểm tra URL</h1>
  <div class="meta">Tạo lúc: ${new Date().toLocaleString("vi-VN")} · Tỉ lệ sống: <b>${pAlive}%</b></div>
  <div class="bar"><i></i></div>
  <div class="cards">
    <div class="c total"><b>${s.total}</b><span>Tổng URL</span></div>
    <div class="c alive"><b>${s.alive}</b><span>Sống</span></div>
    <div class="c dead"><b>${s.dead}</b><span>Chết</span></div>
    <div class="c unknown"><b>${s.unknown}</b><span>Không rõ</span></div>
  </div>
  <table><thead><tr><th>#</th><th>URL</th><th>Trạng thái</th><th>Mã HTTP</th><th>Thời gian</th><th>Ghi chú</th></tr></thead>
  <tbody>${rows}</tbody></table>
  <footer>Sinh bởi URL Checker — công cụ client-side.</footer>
</body></html>`;

  download(`url-report-${stamp()}.html`, html, "text/html");
}

/* ---------- Sample ---------- */

const SAMPLE = [
  "https://example.com",
  "https://github.com",
  "https://www.google.com",
  "https://developer.mozilla.org",
  "https://this-domain-should-not-exist-9x8y7z.tld",
  "https://httpstat.us/500",
].join("\n");

/* ---------- Events ---------- */

el.run.addEventListener("click", run);
el.urls.addEventListener("input", updateCounter);

el.mode.addEventListener("change", () => {
  el.proxyField.hidden = el.mode.value !== "custom";
});

el.sample.addEventListener("click", () => {
  el.urls.value = SAMPLE;
  updateCounter();
});

el.clear.addEventListener("click", () => {
  el.urls.value = "";
  updateCounter();
  el.urls.focus();
});

el.file.addEventListener("change", (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const reader = new FileReader();
  reader.onload = () => {
    el.urls.value = reader.result;
    updateCounter();
  };
  reader.readAsText(f);
  e.target.value = "";
});

el.filters.addEventListener("click", (e) => {
  const btn = e.target.closest(".chip");
  if (!btn) return;
  el.filters.querySelectorAll(".chip").forEach((c) => c.classList.remove("is-active"));
  btn.classList.add("is-active");
  currentFilter = btn.dataset.filter;
  renderTable();
});

el.exportHtml.addEventListener("click", exportHtml);
el.exportCsv.addEventListener("click", exportCsv);
el.exportJson.addEventListener("click", exportJson);

// Ctrl/Cmd + Enter để chạy nhanh
el.urls.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") run();
});

updateCounter();
