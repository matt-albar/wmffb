/* WMFFB league history site: vanilla JS, no build step. Data: window.LEAGUE (data/league.js). */
(() => {
  "use strict";
  const L = window.LEAGUE;
  const app = document.getElementById("app");
  const tip = document.getElementById("tooltip");
  const YEARS = Object.keys(L.seasons).map(Number).sort((a, b) => a - b);
  const LAST = YEARS[YEARS.length - 1];
  const CUR = L.league.currentSeason;
  const WEEKLY_YEARS = Object.keys(L.weekly).map(Number).sort((a, b) => a - b);
  const MGR = Object.fromEntries(L.managers.map(m => [m.key, m]));

  // ---------- helpers ----------
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const f1 = n => n == null ? "—" : Number(n).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const f2 = n => n == null ? "—" : Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const f0 = n => n == null ? "—" : Math.round(n).toLocaleString();
  const pct = n => n == null ? "—" : (n * 100).toFixed(1) + "%";
  const rec = (w, l, t) => `${w}-${l}${t ? "-" + t : ""}`;
  const ord = n => n + (["th", "st", "nd", "rd"][(n % 100 - 20) % 10] || ["th", "st", "nd", "rd"][n % 100] || "th");
  const titlesTotal = m => (m.titles || 0) + (m.pre2015Titles || 0);
  const rings = n => "🏆".repeat(Math.floor(n)) + (n % 1 ? "½" : "");
  const mlink = k => MGR[k] && MGR[k].seasons15 ? `<a class="mgr-link" href="#/managers/${encodeURIComponent(k)}">${esc(k)}</a>` : esc(k);
  const signed = (n, d = 2) => { const r = +Number(n).toFixed(d); return (r > 0 ? "+" : r < 0 ? "−" : "") + Math.abs(r).toFixed(d); };
  const finishBadge = p => p === 1 ? `<span class="badge gold">Champion</span>` : p === 2 ? `<span class="badge silver">Runner-up</span>` : p === 3 ? `<span class="badge bronze">3rd</span>` : `<span class="badge">${ord(p)}</span>`;
  const seasonOf = y => L.seasons[y];

  // tooltip: any element with data-tip
  document.addEventListener("mousemove", e => {
    const t = e.target.closest && e.target.closest("[data-tip]");
    if (!t) { tip.classList.remove("show"); return; }
    tip.innerHTML = t.getAttribute("data-tip");
    tip.classList.add("show");
    const pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
    let x = e.clientX + pad, y = e.clientY + pad;
    if (x + w > innerWidth - 8) x = e.clientX - w - pad;
    if (y + h > innerHeight - 8) y = e.clientY - h - pad;
    tip.style.left = x + "px"; tip.style.top = y + "px";
  });
  document.addEventListener("scroll", () => tip.classList.remove("show"), true);

  // ---------- sortable tables ----------
  function table(cols, rows, opts = {}) {
    const id = "t" + Math.random().toString(36).slice(2, 8);
    const state = { key: opts.sort || null, asc: !!opts.asc };
    const render = () => {
      let r = rows.slice();
      if (state.key) {
        const c = cols.find(c => c.key === state.key);
        const v = c.sortVal || (x => x[c.key]);
        r.sort((a, b) => {
          const A = v(a), B = v(b);
          if (A == null) return 1; if (B == null) return -1;
          return (A > B ? 1 : A < B ? -1 : 0) * (state.asc ? 1 : -1);
        });
      }
      const head = cols.map(c => `<th class="${c.align || ""} ${c.noSort ? "" : "sortable"} ${state.key === c.key ? "sorted" + (state.asc ? " asc" : "") : ""}" data-k="${c.key}" ${c.title ? `title="${esc(c.title)}"` : ""}>${c.label}</th>`).join("");
      const body = r.map((x, i) => `<tr class="${opts.rowClass ? opts.rowClass(x, i) : ""}">${cols.map(c => `<td class="${c.align || ""} ${c.num ? "num" : ""}">${c.fmt ? c.fmt(x, i) : esc(x[c.key])}</td>`).join("")}</tr>`).join("");
      return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
    };
    setTimeout(() => {
      const wrap = document.getElementById(id); if (!wrap) return;
      wrap.addEventListener("click", e => {
        const th = e.target.closest("th.sortable"); if (!th) return;
        const k = th.dataset.k;
        if (state.key === k) state.asc = !state.asc; else { state.key = k; state.asc = !!(cols.find(c => c.key === k).ascFirst); }
        wrap.innerHTML = render();
      });
    });
    return `<div class="table-wrap" id="${id}">${render()}</div>`;
  }

  // ---------- charts (SVG) ----------
  // charts render at their real on-screen width so 11px text stays 11px
  const mainW = () => Math.min(1180, document.documentElement.clientWidth) - 40;
  const fullW = () => Math.max(300, mainW() - 38);
  const halfW = () => document.documentElement.clientWidth <= 900 ? fullW() : Math.max(300, (mainW() - 16) / 2 - 38);
  const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  function niceTicks(min, max, n = 5) {
    const span = max - min || 1, step0 = span / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const step = [1, 2, 2.5, 5, 10].map(s => s * mag).find(s => span / s <= n) || mag * 10;
    const out = []; for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(6));
    return out;
  }
  // rounded-end bar path (4px radius at the data end only)
  function barPath(x0, x1, y, h, r = 4) {
    const left = Math.min(x0, x1), right = Math.max(x0, x1), w = right - left;
    r = Math.min(r, w / 2, h / 2);
    if (x1 >= x0) return `M${left},${y}H${right - r}Q${right},${y} ${right},${y + r}V${y + h - r}Q${right},${y + h} ${right - r},${y + h}H${left}Z`;
    return `M${right},${y}H${left + r}Q${left},${y} ${left},${y + r}V${y + h - r}Q${left},${y + h} ${left + r},${y + h}H${right}Z`;
  }
  /** Horizontal bars. items: [{label, value, tip}]; diverging -> pos/neg colors around 0. */
  function hbars(items, { width = halfW(), fmt = f1, diverging = false, color = "var(--series-1)", min = null, sdec = 2 } = {}) {
    const rowH = 26, barH = 14, labelW = 78, valW = 56, top = 6;
    const H = top + items.length * rowH + 18;
    const vals = items.map(d => d.value);
    let lo = min != null ? min : Math.min(0, ...vals), hi = Math.max(0, ...vals);
    if (diverging) { const m = Math.max(Math.abs(lo), Math.abs(hi)); lo = -m; hi = m; }
    const left = labelW + (diverging ? 44 : 0);
    const x = v => left + (v - lo) / (hi - lo || 1) * (width - left - valW);
    const ticks = niceTicks(lo, hi, 4);
    let s = `<svg viewBox="0 0 ${width} ${H}" role="img">`;
    ticks.forEach(t => { s += `<line class="gridline" x1="${x(t)}" x2="${x(t)}" y1="${top}" y2="${H - 18}"/><text x="${x(t)}" y="${H - 4}" text-anchor="middle">${diverging && t > 0 ? "+" : ""}${t}</text>`; });
    const base = x(Math.max(lo, 0));
    items.forEach((d, i) => {
      const y = top + i * rowH + (rowH - barH) / 2;
      const fill = diverging ? (d.value >= 0 ? "var(--pos)" : "var(--neg)") : (d.color || color);
      s += `<text class="lbl" x="${labelW - 8}" y="${y + barH - 3}" text-anchor="end">${esc(d.label)}</text>`;
      s += `<path d="${barPath(base, x(d.value), y, barH)}" fill="${fill}"/>`;
      const vx = d.value >= 0 ? Math.max(x(d.value), base) + 6 : (diverging ? x(d.value) - 6 : base + 6);
      s += `<text x="${vx}" y="${y + barH - 3}" text-anchor="${d.value >= 0 || !diverging ? "start" : "end"}" class="num">${diverging ? signed(d.value, sdec) : fmt(d.value)}</text>`;
      s += `<rect class="hit" x="0" y="${top + i * rowH}" width="${width}" height="${rowH}" data-tip="${esc(d.tip || `<b>${esc(d.label)}</b>: ${fmt(d.value)}`)}"/>`;
    });
    s += diverging ? `<line class="zero" x1="${x(0)}" x2="${x(0)}" y1="${top}" y2="${H - 18}"/>` : "";
    return `<div class="chart">${s}</svg></div>`;
  }
  /** Multi-line chart with one highlighted series; others recede to gray. */
  function lines(series, xLabels, { width = halfW(), height = 260, highlight = null, invert = false, yMin = null, yMax = null, yFmt = v => v, yLabel = "" } = {}) {
    const m = { l: 40, r: 70, t: 10, b: 26 };
    const all = series.flatMap(s => s.values.filter(v => v != null));
    const lo = yMin != null ? yMin : Math.min(...all), hi = yMax != null ? yMax : Math.max(...all);
    const n = xLabels.length;
    const x = i => m.l + (n === 1 ? 0 : i / (n - 1)) * (width - m.l - m.r);
    const y = v => { const t = (v - lo) / (hi - lo || 1); return invert ? m.t + t * (height - m.t - m.b) : height - m.b - t * (height - m.t - m.b); };
    let s = `<svg viewBox="0 0 ${width} ${height}" role="img">`;
    niceTicks(lo, hi, 5).forEach(t => { s += `<line class="gridline" x1="${m.l}" x2="${width - m.r}" y1="${y(t)}" y2="${y(t)}"/><text x="${m.l - 6}" y="${y(t) + 4}" text-anchor="end">${yFmt(t)}</text>`; });
    const every = Math.ceil(n / 12);
    xLabels.forEach((lb, i) => { if (i % every === 0 || i === n - 1) s += `<text x="${x(i)}" y="${height - 6}" text-anchor="middle">${esc(lb)}</text>`; });
    if (yLabel) s += `<text x="${m.l}" y="${m.t - 1}" text-anchor="start">${esc(yLabel)}</text>`;
    const order = series.slice().sort((a, b) => (a.key === highlight) - (b.key === highlight));
    order.forEach(se => {
      const on = !highlight || se.key === highlight;
      const pts = se.values.map((v, i) => v == null ? null : [x(i), y(v)]).filter(Boolean);
      if (!pts.length) return;
      const col = on ? "var(--series-1)" : "var(--muted-mark)";
      s += `<path d="M${pts.map(p => p.join(",")).join("L")}" fill="none" stroke="${col}" stroke-width="${on && highlight ? 2.5 : 1.5}" stroke-linejoin="round" stroke-linecap="round"/>`;
      if (on && highlight) {
        pts.forEach(p => { s += `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="${col}" stroke="var(--surface-1)" stroke-width="2"/>`; });
      }
      const lp = pts[pts.length - 1];
      if (on || !highlight) s += `<text class="lbl" x="${lp[0] + 8}" y="${lp[1] + 4}" ${on && highlight ? 'font-weight="700"' : ""}>${esc(se.key)}</text>`;
    });
    // hover columns
    for (let i = 0; i < n; i++) {
      const rows = series.map(se => ({ k: se.key, v: se.values[i] })).filter(r => r.v != null)
        .sort((a, b) => invert ? a.v - b.v : b.v - a.v);
      const html = `<b>${esc(xLabels[i])}</b><br>` + rows.map(r => `${r.k === highlight ? "<b>" : ""}${esc(r.k)}: ${yFmt(r.v)}${r.k === highlight ? "</b>" : ""}`).join("<br>");
      const w = (width - m.l - m.r) / Math.max(n - 1, 1);
      s += `<rect class="hit" x="${x(i) - w / 2}" y="${m.t}" width="${w}" height="${height - m.t - m.b}" data-tip="${esc(html)}"/>`;
    }
    return `<div class="chart">${s}</svg></div>`;
  }
  /** Scatter with direct labels on every point (≤ 12 points). */
  function scatter(points, { width = halfW(), height = 340, xLabel = "", yLabel = "", xFmt = f0, yFmt = f0, invertY = false, refX = null, refY = null, trend = false, quads = null } = {}) {
    const m = { l: 46, r: 20, t: 16, b: 40 };
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const pad = (a, b) => [(a - (b - a) * 0.08), (b + (b - a) * 0.08)];
    const padY = (a, b, f) => [(a - (b - a) * f), (b + (b - a) * f)];
    let [x0, x1] = pad(Math.min(...xs), Math.max(...xs)), [y0, y1] = padY(Math.min(...ys), Math.max(...ys), quads ? 0.17 : 0.08);
    if (quads) {  // keep every quadrant at least a quarter of the plot, even when the data sits on one side
      const room = (lo, hi, ref) => { const sp = hi - lo, need = sp * 0.25; return [Math.min(lo, ref - need), Math.max(hi, ref + need)]; };
      if (refX != null) [x0, x1] = room(x0, x1, refX);
      if (refY != null) [y0, y1] = room(y0, y1, refY);
    }
    const X = v => m.l + (v - x0) / (x1 - x0 || 1) * (width - m.l - m.r);
    const Y = v => invertY ? m.t + (v - y0) / (y1 - y0 || 1) * (height - m.t - m.b) : height - m.b - (v - y0) / (y1 - y0 || 1) * (height - m.t - m.b);
    let s = `<svg viewBox="0 0 ${width} ${height}" role="img">`;
    niceTicks(y0, y1, 5).forEach(t => { s += `<line class="gridline" x1="${m.l}" x2="${width - m.r}" y1="${Y(t)}" y2="${Y(t)}"/><text x="${m.l - 6}" y="${Y(t) + 4}" text-anchor="end">${yFmt(t)}</text>`; });
    niceTicks(x0, x1, 6).forEach(t => { s += `<text x="${X(t)}" y="${height - m.b + 16}" text-anchor="middle">${xFmt(t)}</text>`; });
    if (refX != null) s += `<line class="zero" stroke-dasharray="3 3" x1="${X(refX)}" x2="${X(refX)}" y1="${m.t}" y2="${height - m.b}"/>`;
    if (refY != null) s += `<line class="zero" stroke-dasharray="3 3" x1="${m.l}" x2="${width - m.r}" y1="${Y(refY)}" y2="${Y(refY)}"/>`;
    if (trend && points.length > 2) {  // least-squares line across the visible x-range
      const n = points.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
      const b = points.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0) / (points.reduce((a, p) => a + (p.x - mx) ** 2, 0) || 1);
      const xa = Math.min(...xs), xb = Math.max(...xs);
      s += `<line class="trend" x1="${X(xa)}" y1="${Y(my + b * (xa - mx))}" x2="${X(xb)}" y2="${Y(my + b * (xb - mx))}"/>`;
    }
    s += `<text x="${(m.l + width - m.r) / 2}" y="${height - 4}" text-anchor="middle">${esc(xLabel)}</text>`;
    s += `<text x="12" y="${(m.t + height - m.b) / 2}" text-anchor="middle" transform="rotate(-90 12 ${(m.t + height - m.b) / 2})">${esc(yLabel)}</text>`;
    const placed = [];  // label boxes already drawn: try right, left, above, below to avoid collisions
    // quadrant labels: quads = [top-left, top-right, bottom-left, bottom-right] as seen on screen.
    // Each sits in its quadrant's outer corner, wraps at the comma when the quadrant is narrow,
    // and slides inward if a dot is underneath. Point labels then avoid these boxes.
    // Quadrant labels: quads = [top-left, top-right, bottom-left, bottom-right] as seen on screen.
    // Charts with quads get extra vertical padding, so each label sits in the empty band above or
    // below the data, in its quadrant's outer corner (wrapping at the comma when the quadrant is narrow).
    // Point labels avoid these boxes; the text itself is drawn last, with a surface-colored halo.
    let quadSvg = "";
    if (quads && refX != null && refY != null) {
      const cw = 6.3, lh = 13, pad = 6, rx = X(refX);
      quads.forEach((q, i) => {
        if (!q) return;
        const left = i % 2 === 0, top = i < 2;
        const qw = (left ? rx - m.l : width - m.r - rx) - 2 * pad;
        const lines = q.length * cw > qw && q.includes(", ") ? q.split(", ").map((t, k, a) => k < a.length - 1 ? t + "," : t) : [q];
        const w = Math.max(...lines.map(t => t.length * cw)), h = lines.length * lh;
        const x0 = left ? m.l + pad : width - m.r - pad - w;
        const y = top ? m.t + 2 : height - m.b - 4 - h;
        placed.push({ x0, x1: x0 + w, y0: y, y1: y + h });
        const tx = left ? x0 : x0 + w;
        quadSvg += `<text class="quad" x="${tx}" y="${y + lh - 3}" text-anchor="${left ? "start" : "end"}">${lines.map((t, k) => `<tspan x="${tx}" dy="${k ? lh : 0}">${esc(t)}</tspan>`).join("")}</text>`;
      });
    }
    const fits = b => b.x0 >= 0 && b.x1 <= width && !placed.some(q => b.x0 < q.x1 && b.x1 > q.x0 && b.y0 < q.y1 && b.y1 > q.y0)
      && !points.some(o => { const ox = X(o.x), oy = Y(o.y); return ox > b.x0 - 4 && ox < b.x1 + 4 && oy > b.y0 - 4 && oy < b.y1 + 4; });
    points.forEach(p => {
      const cx = X(p.x), cy = Y(p.y);
      s += `<circle cx="${cx}" cy="${cy}" r="5" fill="${p.color || "var(--series-1)"}" stroke="var(--surface-1)" stroke-width="2"/>`;
      if (p.label) {
        const w = p.label.length * 6.6 + 2;
        const opts = [[cx + 8, cy + 4, "start"], [cx - 8, cy + 4, "end"], [cx, cy - 10, "middle"], [cx, cy + 17, "middle"]];
        const box = ([x, y, a]) => { const x0 = a === "start" ? x : a === "end" ? x - w : x - w / 2; return { x0, x1: x0 + w, y0: y - 10, y1: y + 2 }; };
        const pick = opts.find(o => fits(box(o))) || opts[0];
        placed.push(box(pick));
        s += `<text class="lbl" x="${pick[0]}" y="${pick[1]}" text-anchor="${pick[2]}">${esc(p.label)}</text>`;
      }
      s += `<circle class="hit" cx="${cx}" cy="${cy}" r="12" data-tip="${esc(p.tip || p.label)}"/>`;
    });
    return `<div class="chart">${s}${quadSvg}</svg></div>`;
  }
  // diverging color for win% (0..1) around .5, gray midpoint
  function divColor(p) {
    const dark = document.documentElement.dataset.theme === "dark" || (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches);
    const mid = dark ? [42, 50, 60] : [238, 241, 245];
    const pos = [42, 157, 143], neg = [231, 111, 81];  // teal / sienna, same as --pos / --neg
    const t = Math.min(1, Math.abs(p - 0.5) * 2.4);
    const end = p >= 0.5 ? pos : neg;
    const c = mid.map((v, i) => Math.round(v + (end[i] - v) * t));
    const lum = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]);
    return { bg: `rgb(${c.join(",")})`, fg: lum < 140 ? "#fff" : (dark ? "#e8ecf1" : "#14181d") };
  }
  function seqColor(v, lo, hi) {
    // single-hue teal ramp, light -> dark (lightness strictly decreasing)
    const steps = ["#e0f2ef", "#c7e8e3", "#addcd6", "#93d0c8", "#79c3ba", "#5fb6ab", "#45a99d", "#2a9d8f", "#238b7f", "#1d7a70", "#176860", "#115750", "#0c4640"];
    const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo || 1)));
    const i = Math.round(t * (steps.length - 1));
    return { bg: steps[i], fg: i >= 8 ? "#fff" : "#14181d" };
  }

  // ---------- derived data ----------
  function seasonTeam(y, k) { return seasonOf(y) && seasonOf(y).teams.find(t => t.mgr === k); }
  function currentStandings() {
    const w = L.weekly[CUR]; if (!w) return [];
    return Object.entries(w.teams).map(([k, t]) => ({ mgr: k, ...t, odds: w.playoff_odds ? w.playoff_odds[k][w.playoff_odds[k].length - 1] : null }))
      .sort((a, b) => b.w - a.w || b.pf - a.pf);
  }
  function champsByYear() {
    const out = [];
    Object.keys(L.early).forEach(y => out.push({ year: +y, champ: null }));
    YEARS.forEach(y => { const s = seasonOf(y); out.push({ year: y, champ: s.sharedTitle ? s.sharedTitle.join(" & ") : s.champion, team: s.teams.find(t => t.final === 1).team, s }); });
    return out;
  }
  // PF rank minus standings rank per season (positive = finished better than points suggested)
  function pointsVsRecord() {
    const rows = [];
    YEARS.forEach(y => {
      const s = seasonOf(y), byPf = s.teams.slice().sort((a, b) => b.pf - a.pf);
      s.teams.forEach(t => rows.push({ year: y, mgr: t.mgr, rank: t.rank, pfRank: byPf.indexOf(t) + 1, diff: byPf.indexOf(t) + 1 - t.rank }));
    });
    return rows;
  }

  // ---------- pages ----------
  function pageHome() {
    const s = seasonOf(LAST), ct = s.teams.find(t => t.final === 1);
    const fin = s.games.find(g => g.round === "Fantasy Super Bowl");
    const loser = fin ? (fin.a === s.champion ? fin.b : fin.a) : s.runnerUp;
    const cs = currentStandings();
    const w = L.weekly[CUR];
    const active = L.managers.filter(m => m.active && m.seasons15);
    const mostTitles = active.slice().sort((a, b) => titlesTotal(b) - titlesTotal(a))[0];
    const bestPct = active.filter(m => m.seasons15 >= 5).sort((a, b) => b.pct - a.pct)[0];
    const topWeek = L.topWeeks[0];
    const hiScore = s.teams.slice().sort((a, b) => b.pf - a.pf)[0];
    return `
    <div class="hero">
      <div class="card champ-card">
        <div class="eyebrow">${LAST} Champion</div>
        <div class="who">${esc(s.champion)}</div>
        <div class="team">${esc(ct.team)} · ${rec(ct.w, ct.l, ct.t)} regular season · ${ord(ct.rank)} seed</div>
        <div class="meta">
          ${fin ? `<div><strong class="num">${f2(Math.max(fin.ap, fin.bp))}–${f2(Math.min(fin.ap, fin.bp))}</strong>Title game vs ${esc(loser)}</div>` : ""}
          <div><strong>${titlesTotal(MGR[s.champion])}</strong>Career titles</div>
          <div><strong>${esc(hiScore.mgr)}</strong>Most ${LAST} points (${f0(hiScore.pf)})</div>
        </div>
        <div class="trophy" aria-hidden="true">🏆</div>
      </div>
      <div class="grid g2">
        <div class="card tile"><div class="label">Seasons</div><div class="value num">${CUR - L.league.founded + 1}</div><div class="detail">${L.league.founded}–${CUR} · ${L.managers.length} managers all-time</div></div>
        <div class="card tile"><div class="label">Most titles</div><div class="value">${esc(mostTitles.key)}</div><div class="detail">${rings(titlesTotal(mostTitles))} ${titlesTotal(mostTitles)} championships</div></div>
        <div class="card tile"><div class="label">Best win % (2015–${LAST})</div><div class="value">${esc(bestPct.key)}</div><div class="detail">${pct(bestPct.pct)} · ${rec(bestPct.w, bestPct.l, bestPct.t)}</div></div>
        <div class="card tile"><div class="label">Top week on record</div><div class="value num">${f2(topWeek.pts)}</div><div class="detail">${esc(topWeek.mgr)} · ${topWeek.year} week ${topWeek.week}</div></div>
      </div>
    </div>

    ${w ? `<div class="card section">
      <div class="card-head"><h2>${CUR} season so far</h2><p>Through week ${w.regWeeksPlayed} · playoff odds as of week ${w.playoff_odds ? w.playoff_odds.Matt.length : "—"} (Stats Corner) · <a href="#/season">live scores &amp; more →</a></p></div>
      ${table([
        { key: "rk", label: "#", fmt: (x, i) => i + 1, noSort: true },
        { key: "mgr", label: "Manager", fmt: x => mlink(x.mgr) },
        { key: "w", label: "Record", fmt: x => rec(x.w, x.l), align: "r", num: true },
        { key: "pf", label: "PF", fmt: x => f2(x.pf), align: "r", num: true },
        { key: "avg", label: "Avg", fmt: x => f1(x.avg), align: "r", num: true },
        { key: "allPlayPct", label: "All-play", fmt: x => `${x.allPlayW}-${x.allPlayL}`, align: "r", num: true, title: "Record if you played every team every week" },
        { key: "luck", label: "Luck", fmt: x => signed(x.luck), align: "r", num: true, title: "Actual wins minus all-play expected wins" },
        { key: "odds", label: "Playoff odds", fmt: x => x.odds == null ? "—" : x.odds + "%", align: "r", num: true },
      ], cs, { rowClass: (x, i) => i === 5 ? "playoff-line" : "" })}
    </div>` : ""}

    ${legacySection(false)}
    <div class="card section">
      <div class="card-head"><h2>Champions</h2><p>Click a season for standings, bracket and draft</p></div>
      <div class="timeline">
        ${champsByYear().reverse().map(c => c.champ ? `<a class="tl-item" href="#/seasons/${c.year}"><div class="y">${c.year}</div><div class="n">${esc(c.champ)}</div><div class="t">${esc(c.team)}</div></a>`
          : `<a class="tl-item unknown" href="#/seasons/${c.year}"><div class="y">${c.year}</div><div class="n">—</div><div class="t">Not recorded</div></a>`).join("")}
      </div>
      <p class="note">Before 2015 the league didn't keep year-by-year records. The All-Time sheet credits one title each to Matt, Conor, Jason, Nick and Sean.</p>
    </div>`;
  }

  function pageSeasons(y) {
    y = +y || LAST;
    const allYears = [...Object.keys(L.early).map(Number), ...YEARS, ...(L.weekly[CUR] ? [CUR] : [])];
    const picker = `<select id="yearSel" aria-label="Season">${allYears.slice().reverse().map(v => `<option ${v === y ? "selected" : ""}>${v}</option>`).join("")}</select>`;
    const head = (title, sub) => `<div class="page-head"><div><h1>${title}</h1><p>${sub}</p></div><div class="controls">${picker}</div></div>`;
    setTimeout(() => { const s = document.getElementById("yearSel"); s && s.addEventListener("change", () => location.hash = "#/seasons/" + s.value); });

    if (L.early[y]) {
      return head(`${y} season`, "Records from before the NFL.com history export weren't kept.") + `<div class="card"><h2>League members</h2><div class="pill-row">${L.early[y].map(k => `<span class="badge">${esc(k)}</span>`).join("")}</div><p class="note">If anyone has standings or the champion for ${y}, add them to the data file and the site will pick them up.</p></div>`;
    }
    if (y === CUR && !seasonOf(y)) {
      const cs = currentStandings();
      return head(`${y} season (in progress)`, `Through week ${L.weekly[y].regWeeksPlayed}.`) + `<div class="card">${table([
        { key: "rk", label: "#", fmt: (x, i) => i + 1, noSort: true }, { key: "mgr", label: "Manager", fmt: x => mlink(x.mgr) },
        { key: "w", label: "W-L", fmt: x => rec(x.w, x.l), align: "r", num: true }, { key: "pf", label: "PF", fmt: x => f2(x.pf), align: "r", num: true },
        { key: "high", label: "High", fmt: x => f2(x.high), align: "r", num: true }, { key: "low", label: "Low", fmt: x => f2(x.low), align: "r", num: true },
      ], cs, { rowClass: (x, i) => i === 5 ? "playoff-line" : "" })}<p class="note"><a href="#/season">Full ${y} season page (Sleeper) →</a> · <a href="#/analytics/${y}">${y} analytics →</a></p></div>`;
    }
    const s = seasonOf(y);
    const champGames = s.games.filter(g => g.kind === "champ");
    const rounds = [...new Set(champGames.map(g => g.week))].sort();
    const match = g => {
      const aw = g.ap > g.bp;
      return `<div class="match"><div class="label">${esc(g.round)}</div>
        <div class="side ${aw ? "win" : ""}"><span><span class="seed">${g.as}</span>${esc(g.a)}</span><span class="num">${f2(g.ap)}</span></div>
        <div class="side ${!aw ? "win" : ""}"><span><span class="seed">${g.bs}</span>${esc(g.b)}</span><span class="num">${f2(g.bp)}</span></div></div>`;
    };
    const byes = s.teams.filter(t => t.rank <= 2).map(t => t.mgr);
    const cons = s.games.filter(g => g.kind === "consolation" && /Place Game/.test(g.round));
    return head(`${y} season`, `${s.size} teams · Champion: <b>${esc(s.sharedTitle ? s.sharedTitle.join(" & ") + " (shared)" : s.champion)}</b> · Runner-up: ${esc(s.runnerUp)}`) + `
      <div class="grid">
        <div class="card">
          <div class="card-head"><h2>Standings</h2><p>Dashed line = playoff cut</p></div>
          ${table([
            { key: "rank", label: "Seed", align: "c", num: true },
            { key: "mgr", label: "Manager", fmt: x => mlink(x.mgr) },
            { key: "team", label: "Team", fmt: x => `<span class="sub">${esc(x.team)}</span>` },
            { key: "w", label: "W-L-T", fmt: x => rec(x.w, x.l, x.t), align: "r", num: true },
            { key: "pf", label: "PF", fmt: x => f2(x.pf), align: "r", num: true },
            { key: "pa", label: "PA", fmt: x => f2(x.pa), align: "r", num: true },
            { key: "final", label: "Finish", fmt: x => finishBadge(x.final), align: "r", ascFirst: true },
          ], s.teams, { sort: "rank", asc: true, rowClass: x => x.rank === 6 ? "playoff-line" : "" })}
        </div>
        <div class="card">
          <div class="card-head"><h2>Playoff bracket</h2><p>Byes: ${byes.map(esc).join(", ")}</p></div>
          <div class="bracket">${rounds.map((wk, i) => `<div class="round"><h4>${["Quarterfinals", "Semifinals", "Finals"][i] || "Week " + wk} · Wk ${wk}</h4>${champGames.filter(g => g.week === wk).map(match).join("")}</div>`).join("")}</div>
          ${cons.length ? `<h3 style="margin-top:1rem">Consolation placement</h3><div class="bracket">${cons.map(match).join("")}</div>` : ""}
        </div>
      </div>
      <div class="grid g2 section">
        <div class="card">
          <div class="card-head"><h2>Points for vs. against</h2><p>Up and right = scored a lot and got lucky with opponents</p></div>
          ${scatter(s.teams.map(t => ({ x: t.pf, y: t.pa, label: t.mgr, tip: `<b>${esc(t.mgr)}</b><br>PF ${f2(t.pf)} · PA ${f2(t.pa)}<br>${rec(t.w, t.l, t.t)} · finished ${ord(t.final)}` })),
            { xLabel: "Points for", yLabel: "Points against", invertY: true, refX: s.teams.reduce((a, t) => a + t.pf, 0) / s.size, refY: s.teams.reduce((a, t) => a + t.pa, 0) / s.size,
              quads: ["Low scorer, easy schedule", "High scorer, easy schedule", "Low scorer, tough schedule", "High scorer, tough schedule"] })}
          <p class="note">Y axis flipped: lower points against is better. Dashed lines = league average.</p>
        </div>
        <div class="card">
          <div class="card-head"><h2>First round of the draft</h2></div>
          ${table([
            { key: "pick", label: "Pick", fmt: x => x.pick || "—", align: "c", num: true },
            { key: "player", label: "Player" },
            { key: "pos", label: "Pos", fmt: x => `<span class="badge">${esc(x.pos)}</span>` },
            { key: "mgr", label: "Manager", fmt: x => mlink(x.mgr) },
            { key: "fin", label: "Mgr finish", fmt: x => { const t = seasonTeam(y, x.mgr); return t ? ord(t.final) : "—"; }, align: "r", sortVal: x => (seasonTeam(y, x.mgr) || {}).final },
          ], s.draftR1, { sort: "pick", asc: true })}
          ${X.drafts && X.drafts.years[y] ? `<p class="note"><a href="#/draft/${y}">Full ${y} draft board →</a> · <a href="#/retro">graded vs. ADP</a></p>` : s.draftOrderKnown === false ? `<p class="note">NFL.com didn't save the ${y} pick order, so picks are listed by team.</p>` : ""}
        </div>
      </div>`;
  }

  function pageManagers() {
    const list = L.managers.filter(m => m.seasons15).sort((a, b) => (b.active - a.active) || titlesTotal(b) - titlesTotal(a) || b.pct - a.pct);
    const alumni = L.managers.filter(m => !m.seasons15);
    return `<div class="page-head"><div><h1>Managers</h1><p>Career numbers cover 2015–${LAST}, the seasons with full records. Titles include pre-2015 championships.</p></div></div>
    <div class="grid g4">${list.map(m => `
      <a class="card mgr-card ${m.active ? "" : "alum"}" href="#/managers/${encodeURIComponent(m.key)}">
        <div class="name">${esc(m.key)} ${m.active ? "" : '<span class="badge">alum</span>'}</div>
        <div class="rings" aria-label="${titlesTotal(m)} title${titlesTotal(m) === 1 ? "" : "s"}">${rings(titlesTotal(m))}</div>
        <dl>
          <dt>Record</dt><dd class="num">${rec(m.w, m.l, m.t)}</dd>
          <dt>Win %</dt><dd class="num">${pct(m.pct)}</dd>
          <dt>Playoffs</dt><dd class="num">${m.playoffs}/${m.seasons15}</dd>
          <dt>Avg finish</dt><dd class="num">${m.avgFinish}</dd>
        </dl>
      </a>`).join("")}</div>
    ${legacySection()}
    ${allPlaySection()}
    ${streakSection()}
    <div class="card section"><h2>Early-era members (2010–2014)</h2><div class="pill-row">${alumni.map(m => `<span class="badge">${esc(m.key)} · ${m.years[0]}–${m.years[m.years.length - 1]}</span>`).join("")}</div></div>`;
  }

  function pageManager(k) {
    const m = MGR[k]; if (!m) return `<p class="empty">Unknown manager.</p>`;
    const rows = YEARS.map(y => ({ y, t: seasonTeam(y, k), s: seasonOf(y) })).filter(r => r.t);
    const h2h = L.h2hReg; const idx = h2h.order.indexOf(k);
    const opp = idx < 0 ? [] : h2h.order.map((o, j) => {
      if (o === k) return null;
      const [w, l, t = 0] = h2h.grid[idx][j].split("-").map(Number);
      const p = L.h2hPlayoff[`${k}|${o}`] || [0, 0];
      return { o, w, l, t, pct: (w + t / 2) / ((w + l + t) || 1), pw: p[0], pl: p[1] };
    }).filter(Boolean);
    const nemesis = opp.slice().sort((a, b) => a.pct - b.pct)[0], victim = opp.slice().sort((a, b) => b.pct - a.pct)[0];
    const pvr = pointsVsRecord().filter(r => r.mgr === k);
    const luckCareer = pvr.reduce((a, r) => a + r.diff, 0);
    const wk = WEEKLY_YEARS.filter(y => L.weekly[y].teams[k]).map(y => ({ y, ...L.weekly[y].teams[k] }));
    const bestSeason = rows.slice().sort((a, b) => b.t.pf - a.t.pf)[0];
    return `<div class="page-head"><div><h1>${esc(k)} <span class="rings">${rings(titlesTotal(m))}</span></h1>
      <p>Seasons: ${m.years[0]}–${m.years[m.years.length - 1]} (${m.years.length}) · ${m.active ? "Active" : "Alum"}${m.pre2015Titles ? ` · ${m.pre2015Titles} pre-2015 title` : ""}</p></div>
      <div class="controls"><select id="mgrSel" aria-label="Manager">${L.managers.filter(x => x.seasons15).map(x => `<option ${x.key === k ? "selected" : ""}>${esc(x.key)}</option>`).join("")}</select></div></div>
    <div class="grid g4">
      <div class="card tile"><div class="label">Regular season</div><div class="value num">${rec(m.w, m.l, m.t)}</div><div class="detail">${pct(m.pct)} · ${f1(m.ppg)} pts/game</div></div>
      <div class="card tile"><div class="label">Playoffs</div><div class="value num">${m.pw}-${m.pl}</div><div class="detail">${m.playoffs} appearances · ${m.finals} title games</div></div>
      <div class="card tile"><div class="label">Titles</div><div class="value num">${titlesTotal(m)}</div><div class="detail">${m.regSeasonTitles} regular-season #1 seeds · ${m.lastPlace} last-place finishes</div></div>
      <div class="card tile"><div class="label">Points vs. record</div><div class="value num">${signed(luckCareer, 0)}</div><div class="detail">Spots gained vs. points-for rank, all seasons</div></div>
    </div>
    ${mgrExtras(k)}
    ${mgrAllPlay(k)}
    <div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>Finish by season</h2><p>Final place (1 = champion)</p></div>
        ${lines([{ key: k, values: rows.map(r => r.t.final) }, { key: "Seed", values: rows.map(r => r.t.rank) }].map((s, i) => ({ ...s, key: i ? "Reg-season seed" : "Final place" })), rows.map(r => String(r.y)), { invert: true, yMin: 1, yMax: 12, highlight: "Final place", yFmt: v => ord(v) })}
        <div class="legend"><span><i style="background:var(--series-1)"></i>Final place</span><span><i style="background:var(--muted-mark)"></i>Regular-season seed</span></div>
      </div>
      <div class="card"><div class="card-head"><h2>Rivalries</h2><p>Regular season 2015–${L.h2hReg.through}</p></div>
        ${nemesis ? `<div class="callouts"><div class="callout">Nemesis: <b>${mlink(nemesis.o)}</b>, ${rec(nemesis.w, nemesis.l, nemesis.t)} (${pct(nemesis.pct)})</div><div class="callout">Favorite opponent: <b>${mlink(victim.o)}</b>, ${rec(victim.w, victim.l, victim.t)} (${pct(victim.pct)})</div></div>` : ""}
        ${hbars(opp.sort((a, b) => b.pct - a.pct).map(o => ({ label: o.o, value: +(o.pct * 100 - 50).toFixed(1), tip: `<b>vs ${esc(o.o)}</b><br>Regular season ${rec(o.w, o.l, o.t)}<br>Playoffs ${o.pw}-${o.pl}` })), { diverging: true })}
        <p class="note">Bars show win % minus 50. Right of the line = winning record against them.</p>
      </div>
    </div>
    <div class="card section"><div class="card-head"><h2>Season by season</h2><p>Best scoring year: ${bestSeason ? `${bestSeason.y} (${f2(bestSeason.t.pf)})` : "—"}</p></div>
      ${table([
        { key: "y", label: "Year", fmt: r => `<a href="#/seasons/${r.y}">${r.y}</a>` },
        { key: "team", label: "Team", fmt: r => esc(r.t.team), sortVal: r => r.t.team },
        { key: "rec", label: "W-L-T", fmt: r => rec(r.t.w, r.t.l, r.t.t), align: "r", num: true, sortVal: r => r.t.w },
        { key: "pf", label: "PF", fmt: r => f2(r.t.pf), align: "r", num: true, sortVal: r => r.t.pf },
        { key: "pa", label: "PA", fmt: r => f2(r.t.pa), align: "r", num: true, sortVal: r => r.t.pa },
        { key: "seed", label: "Seed", fmt: r => r.t.rank, align: "r", num: true, sortVal: r => r.t.rank },
        { key: "fin", label: "Finish", fmt: r => finishBadge(r.t.final), align: "r", sortVal: r => r.t.final },
        { key: "mv", label: "Moves", fmt: r => r.t.moves, align: "r", num: true, sortVal: r => r.t.moves, title: "Adds/drops on NFL.com" },
        { key: "tr", label: "Trades", fmt: r => r.t.trades, align: "r", num: true, sortVal: r => r.t.trades },
      ], rows.slice().reverse())}
    </div>
    ${wk.length ? `<div class="card section"><div class="card-head"><h2>Weekly-score seasons</h2><p>Advanced stats for seasons with weekly scores</p></div>
      ${table([
        { key: "y", label: "Year", fmt: r => `<a href="#/analytics/${r.y}">${r.y}</a>` },
        { key: "w", label: "Actual", fmt: r => rec(r.w, r.l), align: "r", num: true },
        { key: "allPlayPct", label: "All-play", fmt: r => `${r.allPlayW}-${r.allPlayL} (${pct(r.allPlayPct)})`, align: "r", num: true },
        { key: "expW", label: "Exp. wins", fmt: r => f1(r.expW), align: "r", num: true },
        { key: "luck", label: "Luck", fmt: r => signed(r.luck), align: "r", num: true },
        { key: "avg", label: "Avg", fmt: r => f1(r.avg), align: "r", num: true },
        { key: "sd", label: "Std dev", fmt: r => f1(r.sd), align: "r", num: true, title: "Week-to-week volatility" },
        { key: "topScorer", label: "Top-score wks", align: "r", num: true },
      ], wk.reverse())}</div>` : ""}
    <div class="card section"><h2>Team names</h2><div class="pill-row">${Object.entries(m.teamNames).reverse().map(([y, n]) => `<span class="badge">${y}: ${esc(n)}</span>`).join("")}</div></div>`;
  }

  function pageH2H(mode) {
    mode = mode === "playoff" ? "playoff" : "reg";
    const order = L.h2hReg.order;
    const cell = (i, j) => {
      if (i === j) return { txt: "—", self: true };
      if (mode === "reg") {
        const [w, l, t = 0] = L.h2hReg.grid[i][j].split("-").map(Number);
        return { txt: rec(w, l, t), p: (w + t / 2) / ((w + l + t) || 1), n: w + l + t };
      }
      const [w, l] = L.h2hPlayoff[`${order[i]}|${order[j]}`] || [0, 0];
      return { txt: w + l ? `${w}-${l}` : "", p: w + l ? w / (w + l) : null, n: w + l };
    };
    setTimeout(() => {
      document.querySelectorAll("[data-mode]").forEach(b => b.addEventListener("click", () => location.hash = "#/h2h/" + b.dataset.mode));
      const a = document.getElementById("pa"), b = document.getElementById("pb"), out = document.getElementById("pairOut");
      const upd = () => {
        const i = order.indexOf(a.value), j = order.indexOf(b.value);
        if (i === j) { out.innerHTML = `<p class="empty">Pick two different managers.</p>`; return; }
        const [w, l, t = 0] = L.h2hReg.grid[i][j].split("-").map(Number);
        const [pw, pl] = L.h2hPlayoff[`${order[i]}|${order[j]}`] || [0, 0];
        const games = L.playoffGames.filter(g => (g.a === order[i] && g.b === order[j]) || (g.a === order[j] && g.b === order[i]));
        const lead = w > l ? `${order[i]} leads` : w < l ? `${order[j]} leads` : "All square";
        out.innerHTML = `<div class="grid g3"><div class="tile"><div class="label">Regular season</div><div class="value num">${rec(w, l, t)}</div><div class="detail">${lead}</div></div>
          <div class="tile"><div class="label">Playoffs</div><div class="value num">${pw}-${pl}</div><div class="detail">${games.length} playoff meetings</div></div>
          <div class="tile"><div class="label">Combined</div><div class="value num">${rec(w + pw, l + pl, t)}</div><div class="detail">from ${order[i]}'s side</div></div></div>
          ${games.length ? `<h3 style="margin-top:1rem">Playoff meetings</h3>${table([
            { key: "year", label: "Year", fmt: g => `<a href="#/seasons/${g.year}">${g.year}</a>` }, { key: "round", label: "Round" },
            { key: "res", label: "Result", fmt: g => { const aw = g.ap > g.bp; return `<b>${esc(aw ? g.a : g.b)}</b> ${f2(Math.max(g.ap, g.bp))}–${f2(Math.min(g.ap, g.bp))} ${esc(aw ? g.b : g.a)}`; }, noSort: true },
          ], games, { sort: "year" })}` : ""}`;
        document.querySelectorAll(".heat tr").forEach(r => r.classList.toggle("hl", r.dataset.r === a.value));
      };
      [a, b].forEach(s => s.addEventListener("change", upd)); upd();
    });
    const sel = (id, v) => `<select id="${id}">${order.map(o => `<option ${o === v ? "selected" : ""}>${o}</option>`).join("")}</select>`;
    return `<div class="page-head"><div><h1>Head-to-Head</h1><p>Read across a row: that manager's record against each column. ${mode === "reg" ? "Regular season, 2015–" + L.h2hReg.through + "." : "Championship-bracket games, 2015–" + LAST + "."}</p></div>
      <div class="seg" role="group"><button data-mode="reg" class="${mode === "reg" ? "on" : ""}">Regular season</button><button data-mode="playoff" class="${mode === "playoff" ? "on" : ""}">Playoffs</button></div></div>
    <div class="card"><div class="table-wrap"><table class="heat"><thead><tr><th class="rowh">vs →</th>${order.map(o => `<th class="c">${esc(o)}</th>`).join("")}<th class="r">Overall</th></tr></thead><tbody>
      ${order.map((r, i) => {
        let W = 0, Lo = 0, T = 0;
        const cells = order.map((c, j) => {
          const x = cell(i, j);
          if (x.self) return `<td class="cell self">—</td>`;
          const [w, l, t = 0] = (x.txt || "0-0").split("-").map(Number); W += w; Lo += l; T += t;
          if (x.p == null) return `<td class="cell"></td>`;
          const col = divColor(x.p);
          return `<td class="cell" style="background:${col.bg};color:${col.fg}" data-tip="<b>${esc(r)} vs ${esc(c)}</b><br>${x.txt} (${pct(x.p)})">${x.txt}</td>`;
        }).join("");
        return `<tr data-r="${esc(r)}"><th class="rowh">${mlink(r)}</th>${cells}<td class="r num"><b>${rec(W, Lo, T)}</b></td></tr>`;
      }).join("")}
    </tbody></table></div>
    <div class="legend"><span><i style="background:var(--neg)"></i>Losing record</span><span><i style="background:var(--mid);border:1px solid var(--border)"></i>Even</span><span><i style="background:var(--pos)"></i>Winning record</span></div>
    <p class="note">Steve has played only since 2023 (the seat Will held in 2021–22), so his sample sizes are small.</p></div>
    <div class="card section"><div class="card-head"><h2>Rivalry lookup</h2><div class="controls">${sel("pa", "Matt")} <span class="sub">vs</span> ${sel("pb", "Chris")}</div></div><div id="pairOut"></div></div>
    ${rivalrySection()}`;
  }

  function pageRecords() {
    const active = L.managers.filter(m => m.seasons15);
    const allTeams = YEARS.flatMap(y => seasonOf(y).teams.map(t => ({ ...t, year: y, games: t.w + t.l + t.t, ppg: t.pf / (t.w + t.l + t.t) })));
    const top = (arr, f, n = 5) => arr.slice().sort((a, b) => f(b) - f(a)).slice(0, n);
    const pg = L.playoffGames.filter(g => !/Place/.test(g.round));
    const finals = L.playoffGames.filter(g => g.round === "Fantasy Super Bowl");
    const recList = (title, items, fmt) => `<div class="card"><h3>${title}</h3><ol style="margin:.25rem 0 0;padding-left:1.2rem">${items.map(fmt).join("")}</ol></div>`;
    return `<div class="page-head"><div><h1>Records &amp; leaderboards</h1><p>Career and season records cover 2015–${LAST}. Single-week records use ${WEEKLY_YEARS[0]}–${CUR} (the weekly-score seasons).</p></div></div>
    <div class="card"><div class="card-head"><h2>All-time leaderboard</h2><p>Click a column to sort</p></div>
    ${table([
      { key: "key", label: "Manager", fmt: m => mlink(m.key) },
      { key: "titlesAll", label: "Titles", fmt: m => titlesTotal(m) ? `${rings(titlesTotal(m))}` : "", sortVal: m => titlesTotal(m), align: "c" },
      { key: "seasons15", label: "Seasons", align: "r", num: true },
      { key: "w", label: "W-L-T", fmt: m => rec(m.w, m.l, m.t), align: "r", num: true },
      { key: "pct", label: "Win %", fmt: m => pct(m.pct), align: "r", num: true },
      { key: "ppg", label: "Pts/G", fmt: m => f1(m.ppg), align: "r", num: true },
      { key: "pf", label: "PF", fmt: m => f0(m.pf), align: "r", num: true },
      { key: "playoffs", label: "Playoffs", align: "r", num: true },
      { key: "pw", label: "Playoff W-L", fmt: m => `${m.pw}-${m.pl}`, align: "r", num: true },
      { key: "finals", label: "Finals", align: "r", num: true },
      { key: "avgFinish", label: "Avg finish", fmt: m => m.avgFinish, align: "r", num: true, ascFirst: true },
      { key: "lastPlace", label: "Last place", align: "r", num: true },
      { key: "moves", label: "Moves", align: "r", num: true },
    ], active, { sort: "pct" })}</div>

    <div class="grid g3 section">
      ${recList("Most points, season", top(allTeams, t => t.pf), t => `<li><b>${esc(t.mgr)}</b> · ${f2(t.pf)} <span class="sub">(${t.year})</span></li>`)}
      ${recList("Best record, season", top(allTeams, t => (t.w + t.t / 2) / t.games * 100 + t.pf / 1e4), t => `<li><b>${esc(t.mgr)}</b> · ${rec(t.w, t.l, t.t)} <span class="sub">(${t.year})</span></li>`)}
      ${recList("Fewest points, season", top(allTeams, t => -t.ppg), t => `<li><b>${esc(t.mgr)}</b> · ${f1(t.ppg)}/game <span class="sub">(${t.year})</span></li>`)}
      ${recList("Most points against", top(allTeams, t => t.pa / t.games), t => `<li><b>${esc(t.mgr)}</b> · ${f1(t.pa / t.games)}/game <span class="sub">(${t.year})</span></li>`)}
      ${recList("Unluckiest: top-4 scorer, missed playoffs", allTeams.filter(t => { const s = seasonOf(t.year); return s.teams.slice().sort((a, b) => b.pf - a.pf).indexOf(s.teams.find(x => x.mgr === t.mgr)) < 4 && t.rank > 6; }).slice(0, 6), t => `<li><b>${esc(t.mgr)}</b> · ${f0(t.pf)} PF, seed ${t.rank} <span class="sub">(${t.year})</span></li>`)}
      ${recList("Luckiest: bottom-4 scorer, made playoffs", allTeams.filter(t => { const s = seasonOf(t.year); return s.teams.slice().sort((a, b) => a.pf - b.pf).indexOf(s.teams.find(x => x.mgr === t.mgr)) < 4 && t.rank <= 6; }).slice(0, 6), t => `<li><b>${esc(t.mgr)}</b> · ${f0(t.pf)} PF, seed ${t.rank} <span class="sub">(${t.year})</span></li>`)}
    </div>

    <div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>Highest single weeks</h2><p>Regular season, ${WEEKLY_YEARS[0]}–${CUR}</p></div>
        ${hbars(L.topWeeks.slice(0, 10).map(w => ({ label: `${w.mgr} '${String(w.year).slice(2)}`, value: w.pts, tip: `<b>${esc(w.mgr)}</b><br>${w.year} week ${w.week}: ${f2(w.pts)}` })), { fmt: f2, min: 100 })}
        <p class="note">Bars start at 100 points so the gaps between the top weeks stay visible.</p></div>
      <div class="card"><div class="card-head"><h2>Lowest single weeks</h2><p>Regular season, ${WEEKLY_YEARS[0]}–${CUR}</p></div>
        ${table([{ key: "mgr", label: "Manager", fmt: w => mlink(w.mgr) }, { key: "year", label: "Year" }, { key: "week", label: "Week", align: "r" }, { key: "pts", label: "Points", fmt: w => f2(w.pts), align: "r", num: true }], L.bottomWeeks, { sort: "pts", asc: true })}</div>
    </div>

    ${weeklyBoardSection()}
    <div class="grid g2 section">
      <div class="card"><h2>Championship games</h2>
        ${table([
          { key: "year", label: "Year", fmt: g => `<a href="#/seasons/${g.year}">${g.year}</a>` },
          { key: "w", label: "Winner", fmt: g => { const aw = g.ap > g.bp; return `<b>${esc(aw ? g.a : g.b)}</b> <span class="sub">(${aw ? g.as : g.bs})</span>`; }, noSort: true },
          { key: "score", label: "Score", fmt: g => `${f2(Math.max(g.ap, g.bp))}–${f2(Math.min(g.ap, g.bp))}`, align: "r", num: true, noSort: true },
          { key: "l", label: "Runner-up", fmt: g => { const aw = g.ap > g.bp; return `${esc(aw ? g.b : g.a)} <span class="sub">(${aw ? g.bs : g.as})</span>`; }, noSort: true },
          { key: "margin", label: "Margin", fmt: g => f2(g.margin), align: "r", num: true },
        ], finals, { sort: "year" })}
        <p class="note">Seeds in parentheses. ${finals.filter(g => (g.ap > g.bp ? g.as : g.bs) > 2).length} of ${finals.length} champions didn't have a first-round bye.</p></div>
      <div class="card"><h2>Playoff extremes</h2>
        <h3>Biggest blowouts</h3>
        ${table([{ key: "year", label: "Year" }, { key: "round", label: "Round" }, { key: "g", label: "Game", fmt: g => { const aw = g.ap > g.bp; return `<b>${esc(aw ? g.a : g.b)}</b> over ${esc(aw ? g.b : g.a)}`; }, noSort: true }, { key: "margin", label: "Margin", fmt: g => f2(g.margin), align: "r", num: true }], top(pg, g => g.margin), { sort: "margin" })}
        <h3 style="margin-top:1rem">Closest games</h3>
        ${table([{ key: "year", label: "Year" }, { key: "round", label: "Round" }, { key: "g", label: "Game", fmt: g => { const aw = g.ap > g.bp; return `<b>${esc(aw ? g.a : g.b)}</b> over ${esc(aw ? g.b : g.a)}`; }, noSort: true }, { key: "margin", label: "Margin", fmt: g => f2(g.margin), align: "r", num: true, ascFirst: true }], top(pg, g => -g.margin), { sort: "margin", asc: true })}
      </div>
    </div>`;
  }

  function pageAnalytics(y) {
    y = +y || CUR;
    if (!L.weekly[y]) y = CUR;
    const w = L.weekly[y];
    const T = Object.entries(w.teams).map(([k, t]) => ({ mgr: k, ...t }));
    const hl = sessionStorage.getItem("hl") || "Matt";
    setTimeout(() => {
      document.querySelectorAll("[data-year]").forEach(b => b.addEventListener("click", () => location.hash = "#/analytics/" + b.dataset.year));
      const s = document.getElementById("hlSel"); s && s.addEventListener("change", () => { sessionStorage.setItem("hl", s.value); route(); });
    });
    const mgrs = Object.keys(w.scores);
    const nW = w.regWeeksPlayed;
    const allS = mgrs.flatMap(m => w.scores[m].slice(0, nW));
    const lo = Math.min(...allS), hi = Math.max(...allS);
    const pvr = pointsVsRecord();
    const career = L.managers.filter(m => m.seasons15 >= 3).map(m => ({ m, d: pvr.filter(r => r.mgr === m.key).reduce((a, r) => a + r.diff, 0), n: pvr.filter(r => r.mgr === m.key).length })).sort((a, b) => b.d - a.d);
    const draft = YEARS.flatMap(yy => seasonOf(yy).draftR1.map(p => ({ y: yy, pick: p.pick, mgr: p.mgr, fin: (seasonTeam(yy, p.mgr) || {}).final, size: seasonOf(yy).size }))).filter(d => d.fin && d.pick);
    const bySlot = {};
    draft.forEach(d => { (bySlot[d.pick] = bySlot[d.pick] || []).push(d.fin); });
    const slotAvg = Object.entries(bySlot).map(([p, a]) => ({ p: +p, avg: a.reduce((x, y) => x + y, 0) / a.length, n: a.length, titles: a.filter(v => v === 1).length }));
    return `<div class="page-head"><div><h1>Advanced analytics</h1><p>All-play records, luck, consistency and scoring heatmaps for seasons with weekly scores, plus long-run trends.</p></div>
      <div class="seg" role="group">${WEEKLY_YEARS.map(v => `<button data-year="${v}" class="${v === y ? "on" : ""}">${v}${L.weekly[v].inProgress ? "*" : ""}</button>`).join("")}</div></div>
    <div class="grid g2">
      <div class="card"><div class="card-head"><h2>Luck index, ${y}</h2><p>Actual wins minus expected wins</p></div>
        ${hbars(T.slice().sort((a, b) => b.luck - a.luck).map(t => ({ label: t.mgr, value: t.luck, tip: `<b>${esc(t.mgr)}</b><br>Actual ${rec(t.w, t.l)} · all-play ${t.allPlayW}-${t.allPlayL}<br>Expected wins ${f2(t.expW)} → luck ${signed(t.luck)}` })), { diverging: true })}
        <p class="note">Expected wins = your all-play win % × games played: how often your score would have beaten a random opponent that week. Positive = schedule helped you.</p></div>
      <div class="card"><div class="card-head"><h2>Scoring vs. consistency, ${y}</h2><p>Up = scores more · left = steadier</p></div>
        ${scatter(T.map(t => ({ x: t.sd, y: t.avg, label: t.mgr, tip: `<b>${esc(t.mgr)}</b><br>Avg ${f2(t.avg)} · std dev ${f2(t.sd)}<br>High ${f2(t.high)} · low ${f2(t.low)}` })),
          { xLabel: "Week-to-week std dev (volatility)", yLabel: "Avg points / week", xFmt: v => v.toFixed(0), yFmt: v => v.toFixed(0), refX: T.reduce((a, t) => a + t.sd, 0) / T.length, refY: T.reduce((a, t) => a + t.avg, 0) / T.length,
          quads: ["High-scoring, steady", "High-scoring, streaky", "Low-scoring, steady", "Low-scoring, streaky"] })}</div>
    </div>
    <div class="card section"><div class="card-head"><h2>All-play standings, ${y}</h2><p>Your record if you played all ${mgrs.length - 1} other teams every week</p></div>
      ${table([
        { key: "mgr", label: "Manager", fmt: t => mlink(t.mgr) },
        { key: "w", label: "Actual", fmt: t => rec(t.w, t.l), align: "r", num: true },
        { key: "allPlayPct", label: "All-play", fmt: t => `${t.allPlayW}-${t.allPlayL}`, align: "r", num: true },
        { key: "allPlayPct2", label: "All-play %", fmt: t => pct(t.allPlayPct), sortVal: t => t.allPlayPct, align: "r", num: true },
        { key: "expW", label: "Exp. W", fmt: t => f1(t.expW), align: "r", num: true },
        { key: "luck", label: "Luck", fmt: t => signed(t.luck), align: "r", num: true },
        { key: "aboveMedian", label: "Wks > median", align: "r", num: true, title: "Weeks scoring above the league median" },
        { key: "topScorer", label: "Top score", align: "r", num: true }, { key: "lowScorer", label: "Low score", align: "r", num: true },
        { key: "pf", label: "PF", fmt: t => f2(t.pf), align: "r", num: true },
      ], T, { sort: "allPlayPct" })}</div>
    <div class="card section"><div class="card-head"><h2>Weekly scoring heatmap, ${y}</h2><p>Darker = higher score · regular season weeks 1–${nW}</p></div>
      <div class="table-wrap"><table class="heat"><thead><tr><th class="rowh">Manager</th>${Array.from({ length: nW }, (_, i) => `<th class="c">${i + 1}</th>`).join("")}<th class="r">Avg</th></tr></thead><tbody>
      ${mgrs.slice().sort((a, b) => w.teams[b].avg - w.teams[a].avg).map(m => `<tr><th class="rowh">${mlink(m)}</th>${w.scores[m].slice(0, nW).map((v, i) => { const c = seqColor(v, lo, hi); const r = w.results[m][i]; return `<td class="cell" style="background:${c.bg};color:${c.fg}" data-tip="<b>${esc(m)}</b> · week ${i + 1}<br>${f2(v)} · ${r === 1 ? "W" : r === 0.5 ? "T" : "L"}<br>League median ${f2(w.weeklyMedian[i])}">${Math.round(v)}${r === 1 ? "" : "<sup>L</sup>"}</td>`; }).join("")}<td class="r num"><b>${f1(w.teams[m].avg)}</b></td></tr>`).join("")}
      </tbody></table></div><p class="note"><sup>L</sup> marks a loss. High scores with an L are bad luck. Low scores without one are good luck.</p></div>
    ${w.playoff_odds ? `<div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>Playoff odds, ${y}</h2><div class="controls"><label class="sub" for="hlSel">Highlight</label><select id="hlSel">${mgrs.map(m => `<option ${m === hl ? "selected" : ""}>${m}</option>`).join("")}</select></div></div>
        ${lines(mgrs.map(m => ({ key: m, values: w.playoff_odds[m] })), w.playoff_odds[mgrs[0]].map((_, i) => "Wk " + (i + 1)), { highlight: hl, yMin: 0, yMax: 100, yFmt: v => v + "%" })}</div>
      <div class="card"><div class="card-head"><h2>Power rankings, ${y}</h2><p>From the Stats Corner algorithm</p></div>
        ${lines(mgrs.map(m => ({ key: m, values: w.power_rank[m] })), w.power_rank[mgrs[0]].map((_, i) => i ? "Wk " + i : "Pre"), { highlight: hl, invert: true, yMin: 1, yMax: 12, yFmt: v => "#" + v })}</div>
    </div>` : ""}
    <div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>Career luck: points vs. record</h2><p>2015–${LAST}, summed each season</p></div>
        ${hbars(career.map(c => ({ label: c.m.key, value: c.d, tip: `<b>${esc(c.m.key)}</b><br>${signed(c.d, 0)} standings spots vs. points-for rank over ${c.n} seasons` })), { diverging: true, fmt: v => v })}
        <p class="note">Each season: points-for rank minus standings rank. Positive = finished higher than scoring alone predicted.</p></div>
      <div class="card"><div class="card-head"><h2>Does draft slot matter?</h2><p>Average final place by first-round pick, 2015 and 2017–${LAST}</p></div>
        ${hbars(slotAvg.map(s => ({ label: "Pick " + s.p, value: +s.avg.toFixed(2), tip: `<b>Pick ${s.p}</b><br>Avg finish ${f2(s.avg)} over ${s.n} seasons<br>${s.titles} title${s.titles === 1 ? "" : "s"}` })), { fmt: f1 })}
        <p class="note">Shorter bar = better average finish. Picks 11–12 exist only since 2021, so they have fewer seasons. 2016 is left out because its pick order wasn't saved.${X.slot ? ` Correlation between slot and final place: r = ${f2(X.slot.r)} over ${X.slot.n} team-seasons, i.e. no real edge from any slot.` : ""}</p></div>
    </div>
    ${titlesSection()}
    ${regressionSection()}
    ${clutchSection()}
    ${closeSection()}
    ${txnSection()}`;
  }

  // ---------- current season (Sleeper) ----------
  const S = L.sleeper;
  const POS = ["QB", "RB", "WR", "TE", "K", "DEF"];
  const posVar = p => `var(--pos-${(POS.includes(p) ? p : "DEF").toLowerCase()})`;
  const posLegend = () => `<div class="legend">${POS.map(p => `<span><i style="background:${posVar(p)}"></i>${p}</span>`).join("")}</div>`;
  const teamName = m => S && S.teamNames[m] ? S.teamNames[m] : "";

  async function loadLive() {
    const box = document.getElementById("liveBox"); if (!box || !S) return;
    box.innerHTML = `<p class="sub">Loading live scores from Sleeper…</p>`;
    try {
      const st = await (await fetch("https://api.sleeper.app/v1/state/nfl")).json();
      const wk = st.season_type === "regular" || st.season_type === "post" ? st.week : S.currentWeek;
      const ms = await (await fetch(`https://api.sleeper.app/v1/league/${S.leagueId}/matchups/${wk}`)).json();
      const by = {};
      ms.forEach(m => { if (m.matchup_id != null) (by[m.matchup_id] = by[m.matchup_id] || []).push(m); });
      const name = rid => S.rosterIds[String(rid)] || "Team " + rid;
      const cards = Object.values(by).filter(p => p.length === 2).map(([a, b]) => {
        const aw = a.points > b.points, bw = b.points > a.points;
        const side = (m, w) => `<div class="side ${w ? "win" : ""}"><span>${mlink(name(m.roster_id))} <span class="sub">${esc(teamName(name(m.roster_id)))}</span></span><span class="num">${f2(m.points)}</span></div>`;
        return `<div class="match"><div class="label">Matchup ${a.matchup_id}</div>${side(a, aw)}${side(b, bw)}</div>`;
      }).join("");
      box.innerHTML = `<div class="card-head"><h2>Week ${wk} scoreboard <span class="badge live">LIVE</span></h2><p>Straight from Sleeper · updated ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} · <a href="#" id="liveRefresh">refresh</a> · <a href="https://sleeper.com/leagues/${S.leagueId}/matchup" target="_blank" rel="noopener">open in Sleeper ↗</a></p></div><div class="scoreboard">${cards || '<p class="empty">No matchups this week.</p>'}</div>`;
      document.getElementById("liveRefresh").addEventListener("click", e => { e.preventDefault(); loadLive(); });
    } catch (e) {
      box.innerHTML = `<p class="empty">Couldn't reach Sleeper for live scores. <a href="https://sleeper.com/leagues/${S.leagueId}/matchup" target="_blank" rel="noopener">Open the matchup in Sleeper ↗</a></p>`;
    }
  }

  function pageSeason(arg) {
    if (!S) return `<p class="empty">No Sleeper data loaded.</p>`;
    const fin = S.games.filter(g => g.final);
    const weeks = [...new Set(fin.map(g => g.week))].sort((a, b) => a - b);
    const wkSel = +arg || weeks[weeks.length - 1];
    const form = m => fin.filter(g => g.a === m || g.b === m).sort((x, y) => y.week - x.week).slice(0, 5)
      .map(g => { const me = g.a === m ? g.ap : g.bp, op = g.a === m ? g.bp : g.ap; return me > op ? "W" : me < op ? "L" : "T"; }).reverse();
    const stand = S.standings.slice().sort((a, b) => b.w - a.w || b.pf - a.pf);
    const margins = fin.map(g => ({ ...g, margin: Math.abs(g.ap - g.bp), win: g.ap > g.bp ? g.a : g.b, lose: g.ap > g.bp ? g.b : g.a, wp: Math.max(g.ap, g.bp), lp: Math.min(g.ap, g.bp) }));
    const close = margins.slice().sort((a, b) => a.margin - b.margin).slice(0, 5), blow = margins.slice().sort((a, b) => b.margin - a.margin).slice(0, 5);
    const eff = Object.entries(S.efficiency).map(([m, e]) => ({ mgr: m, ...e })).sort((a, b) => b.eff - a.eff);
    const tx = Object.entries(S.txnCounts).map(([m, c]) => ({ mgr: m, waiver: c.waiver || 0, fa: c.free_agent || 0, trade: c.trade || 0, total: (c.waiver || 0) + (c.free_agent || 0) }));
    const hiWeek = margins.flatMap(g => [{ m: g.a, p: g.ap, w: g.week }, { m: g.b, p: g.bp, w: g.week }]).sort((a, b) => b.p - a.p)[0];
    const busiest = tx.slice().sort((a, b) => b.total - a.total)[0];
    const rm = sessionStorage.getItem("rosterMgr") || "Matt";
    setTimeout(() => {
      loadLive();
      const ws = document.getElementById("wkSel"); ws && ws.addEventListener("change", () => location.hash = "#/season/" + ws.value);
      const rs = document.getElementById("rosterSel"); rs && rs.addEventListener("change", () => { sessionStorage.setItem("rosterMgr", rs.value); const y = scrollY; route(); scrollTo(0, y); });
    });
    const match = g => { const aw = g.ap > g.bp; return `<div class="match"><div class="label">Margin ${f2(Math.abs(g.ap - g.bp))}</div>
      <div class="side ${aw ? "win" : ""}"><span>${mlink(g.a)} <span class="sub">${esc(teamName(g.a))}</span></span><span class="num">${f2(g.ap)}</span></div>
      <div class="side ${!aw ? "win" : ""}"><span>${mlink(g.b)} <span class="sub">${esc(teamName(g.b))}</span></span><span class="num">${f2(g.bp)}</span></div></div>`; };
    return `<div class="page-head"><div><h1>${S.season} season</h1><p>Live from our <a href="https://sleeper.com/leagues/${S.leagueId}/matchup" target="_blank" rel="noopener">Sleeper league</a>. Stats through week ${S.lastFinalWeek} (data pulled ${esc(S.fetched)}). The scoreboard below is live.</p></div></div>
    <div class="grid g4">
      <div class="card tile"><div class="label">Leader</div><div class="value">${esc(stand[0].mgr)}</div><div class="detail">${rec(stand[0].w, stand[0].l, stand[0].t)} · ${esc(stand[0].team)}</div></div>
      <div class="card tile"><div class="label">Most points</div><div class="value">${esc(stand.slice().sort((a, b) => b.pf - a.pf)[0].mgr)}</div><div class="detail">${f2(stand.slice().sort((a, b) => b.pf - a.pf)[0].pf)} PF</div></div>
      <div class="card tile"><div class="label">Best week</div><div class="value num">${f2(hiWeek.p)}</div><div class="detail">${esc(hiWeek.m)} · week ${hiWeek.w}</div></div>
      <div class="card tile"><div class="label">Busiest on waivers</div><div class="value">${esc(busiest.mgr)}</div><div class="detail">${busiest.total} adds (waiver + free agent)</div></div>
    </div>
    <div class="card section" id="liveBox"></div>
    <div class="grid g32 section">
      <div class="card"><div class="card-head"><h2>Standings</h2><p>Top 6 make the playoffs (weeks ${S.playoffWeekStart}–17)</p></div>
        ${table([
          { key: "rk", label: "#", fmt: (x, i) => i + 1, noSort: true },
          { key: "mgr", label: "Manager", fmt: x => `${mlink(x.mgr)}<br><span class="sub">${esc(x.team)}</span>` },
          { key: "w", label: "W-L", fmt: x => rec(x.w, x.l, x.t), align: "r", num: true },
          { key: "pf", label: "PF", fmt: x => f2(x.pf), align: "r", num: true },
          { key: "pa", label: "PA", fmt: x => f2(x.pa), align: "r", num: true },
          { key: "form", label: "Last 5", fmt: x => form(x.mgr).map(r => `<span class="form ${r}">${r}</span>`).join(""), noSort: true },
        ], stand, { rowClass: (x, i) => i === 5 ? "playoff-line" : "" })}</div>
      <div class="card"><div class="card-head"><h2>Results</h2><div class="controls"><label class="sub" for="wkSel">Week</label><select id="wkSel">${weeks.slice().reverse().map(w => `<option ${w === wkSel ? "selected" : ""}>${w}</option>`).join("")}</select></div></div>
        <div class="scoreboard">${fin.filter(g => g.week === wkSel).map(match).join("")}</div></div>
    </div>
    <div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>Lineup efficiency</h2><p>Points scored ÷ best possible lineup</p></div>
        ${hbars(eff.map(e => ({ label: e.mgr, value: +(e.eff * 100).toFixed(1), tip: `<b>${esc(e.mgr)}</b><br>${f1(e.pts)} of a possible ${f1(e.opt)} (${pct(e.eff)})<br>${f1(e.benchLoss)} pts left on the bench<br>${e.costWins} loss${e.costWins === 1 ? "" : "es"} the best lineup would have won` })), { fmt: v => v.toFixed(1) + "%", min: 80 })}
        <p class="note">Best possible lineup = the highest-scoring legal lineup from that week's roster, computed after the fact. Bars start at 80%.</p></div>
      <div class="card"><div class="card-head"><h2>Points left on the bench</h2></div>
        ${table([
          { key: "mgr", label: "Manager", fmt: e => mlink(e.mgr) },
          { key: "benchLoss", label: "Bench pts lost", fmt: e => f1(e.benchLoss), align: "r", num: true },
          { key: "eff", label: "Efficiency", fmt: e => pct(e.eff), align: "r", num: true },
          { key: "perfect", label: "Perfect wks", align: "r", num: true },
          { key: "costWins", label: "Avoidable losses", align: "r", num: true, title: "Losses where the best possible lineup would have won" },
        ], eff, { sort: "benchLoss" })}</div>
    </div>
    ${S.injuries ? injurySection(S.injuries) : ""}
    ${schedSwapSection()}
    ${movesSection()}
    <div class="grid g2 section">
      <div class="card"><h2>Closest games</h2>${close.map(g => `<div class="callout"><b>${esc(g.win)}</b> ${f2(g.wp)}–${f2(g.lp)} ${esc(g.lose)} <span class="sub">· wk ${g.week} · by ${f2(g.margin)}</span></div>`).join("")}</div>
      <div class="card"><h2>Biggest blowouts</h2>${blow.map(g => `<div class="callout"><b>${esc(g.win)}</b> ${f2(g.wp)}–${f2(g.lp)} ${esc(g.lose)} <span class="sub">· wk ${g.week} · by ${f2(g.margin)}</span></div>`).join("")}</div>
    </div>
    <div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>Trades</h2><p>${S.trades.length} completed</p></div>
        ${S.trades.length ? S.trades.map(t => `<div class="trade"><div class="sub">Week ${t.week}</div><div class="trade-sides">${t.sides.map(s => `<div><b>${mlink(s.mgr)}</b> received<ul>${s.got.map(p => `<li>${esc(p)}</li>`).join("")}</ul><span class="sub">${f1(s.gotPts)} season pts from these players</span></div>`).join("")}</div></div>`).join("") : '<p class="empty">No trades yet.</p>'}
        <p class="note">Season points include weeks before the trade.</p></div>
      <div class="card"><div class="card-head"><h2>Transactions</h2><p>Completed waiver claims, free-agent adds and trades</p></div>
        ${table([
          { key: "mgr", label: "Manager", fmt: x => mlink(x.mgr) },
          { key: "waiver", label: "Waivers", align: "r", num: true }, { key: "fa", label: "Free agent", align: "r", num: true },
          { key: "trade", label: "Trades", align: "r", num: true }, { key: "total", label: "Total adds", align: "r", num: true },
        ], tx, { sort: "total" })}
        <h3 style="margin-top:1rem">Most-added players</h3>
        ${table([{ key: "player", label: "Player" }, { key: "pos", label: "Pos", fmt: x => `<span class="badge">${esc(x.pos)}</span>` }, { key: "n", label: "Times added", align: "r", num: true }, { key: "pts", label: "Season pts", fmt: x => f1(x.pts), align: "r", num: true }], S.topAdds.slice(0, 8), { sort: "n" })}</div>
    </div>
    <div class="card section"><div class="card-head"><h2>Rosters</h2><div class="controls"><select id="rosterSel">${Object.keys(S.rosters).sort().map(m => `<option ${m === rm ? "selected" : ""}>${m}</option>`).join("")}</select></div></div>
      <p class="sub">${esc(teamName(rm))} · sorted by season points (league scoring)</p>
      ${hbars((S.rosters[rm] || []).map(([n, p, pts]) => ({ label: n.length > 18 ? n.slice(0, 17) + "…" : n, value: pts, color: posVar(p), tip: `<b>${esc(n)}</b> (${esc(p)})<br>${f1(pts)} season pts` })), { width: fullW(), fmt: f1 })}
      ${posLegend()}</div>`;
  }

  function injurySection(I) {
    const pick = h => `${h.round}.${String(h.slot).padStart(2, "0")}`;
    return `<div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>Injury luck</h2><p>Draft value lost to injuries vs. league average</p></div>
        ${hbars(I.managers.map(m => ({ label: m.mgr, value: m.luck, tip: `<b>${esc(m.mgr)}</b><br>${f1(m.lost)} pts of draft value lost (league avg ${f1(I.avgLost)})<br>${m.games} games missed by ${m.players} drafted player${m.players === 1 ? "" : "s"}${m.keeperGames ? `<br>${m.keeperGames} of those games by keepers` : ""}` })), { diverging: true, sdec: 1 })}
        <div class="legend"><span><i style="background:var(--pos)"></i>Luckier than average</span><span><i style="background:var(--neg)"></i>Unluckier</span></div>
        <p class="note">Each game a drafted player missed while his NFL team played costs his drafting manager that pick's expected points per game above a waiver pickup (${f1(I.replacementPpg)} PPG, the median of the most-added players). Expected value by round: ${I.roundValue.slice(0, 6).map((v, i) => `R${i + 1} ${f1(v)}`).join(", ")}, rounds 7+ under 1. Keepers count like a pick ${I.keeperRoundsEarlier} rounds before their keeper round. Players already out on draft day only count games missed after they first played. Regular season through week ${I.throughWeek}.</p></div>
      <div class="card"><div class="card-head"><h2>Biggest injury hits</h2><p>Drafted players, weighted by round</p></div>
        ${table([
          { key: "player", label: "Player", fmt: h => `${esc(h.player)} <span class="badge">${esc(h.pos)}</span>${h.keeper ? ' <span class="badge">K</span>' : ""}` },
          { key: "mgr", label: "Drafted by", fmt: h => mlink(h.mgr) },
          { key: "round", label: "Pick", fmt: pick, align: "c", num: true, ascFirst: true },
          { key: "missed", label: "Missed", align: "r", num: true, title: "Games missed while his team played" },
          { key: "weight", label: "Per game", fmt: h => f1(h.weight), align: "r", num: true, title: "Expected points per game above a waiver pickup for this pick" },
          { key: "lost", label: "Value lost", fmt: h => f1(h.lost), align: "r", num: true },
        ], I.hits.filter(h => h.lost > 0).slice(0, 12), { sort: "lost" })}
        <p class="note"><b>K</b> = keeper. Sleeper doesn't separate injuries from other absences, so a rare healthy scratch counts too; suspended players are left out.</p></div>
    </div>`;
  }

  function txnSection() {
    const T = L.transactions; if (!T) return "";
    const P = T.pooled, tr = T.tiers;
    const hl = sessionStorage.getItem("txnMgr") || "";
    setTimeout(() => { const el = document.getElementById("txnSel"); el && el.addEventListener("change", () => { sessionStorage.setItem("txnMgr", el.value); const y = scrollY; route(); scrollTo(0, y); }); });
    const rTxt = st => `r = ${st.r.toFixed(2)} (95% CI ${st.ci[0].toFixed(2)} to ${st.ci[1].toFixed(2)}) · p ${st.p < 0.001 ? "< .001" : "= " + st.p.toFixed(3).replace(/^0/, "")} · n = ${st.n}`;
    const pts = T.rows.map(x => ({ x: x.zMoves, y: x.zWp, color: !hl || x.mgr === hl ? "var(--series-1)" : "var(--muted-mark)", label: hl && x.mgr === hl ? String(x.y) : "",
      tip: `<b>${esc(x.mgr)}</b> · ${x.y}${x.src !== "NFL.com" ? " (in progress)" : ""}<br>${x.moves} moves · ${x.trades} trade${x.trades === 1 ? "" : "s"}<br>${rec(x.w, x.l, x.t)} (${pct(x.wp)}) · ${f1(x.pf)} PF${x.playoff ? "<br>Made playoffs" : ""}` }));
    pts.sort((a, b) => (a.color === "var(--series-1)") - (b.color === "var(--series-1)"));
    const mgrs = [...new Set(T.rows.map(x => x.mgr))].sort();
    const posSeasons = T.perSeason.filter(s => s.rWins > 0).length;
    return `<div class="section"><div class="page-head" style="margin-bottom:.75rem"><div><h2 style="font-size:1.6rem">Transactions vs. winning</h2><p>Do managers who work the waiver wire win more? Every team-season from 2015 to ${CUR}: NFL.com season move totals through ${LAST}, Sleeper waiver and free-agent adds for ${CUR} (season still in progress).</p></div></div>
    <div class="grid g4">
      <div class="card tile"><div class="label">Moves vs. win %</div><div class="value num">r = ${P.wins.r.toFixed(2)}</div><div class="detail">${rTxt(P.wins).split(" · ").slice(0, 2).join(" · ")}</div></div>
      <div class="card tile"><div class="label">Moves vs. points for</div><div class="value num">r = ${P.pf.r.toFixed(2)}</div><div class="detail">${rTxt(P.pf).split(" · ").slice(0, 2).join(" · ")}</div></div>
      <div class="card tile"><div class="label">Playoff rate, most vs. fewest moves</div><div class="value num">${pct(tr.High.playoff).replace(".0", "")} vs ${pct(tr.Low.playoff).replace(".0", "")}</div><div class="detail">Top vs. bottom third of each season, 2015–${LAST}</div></div>
      <div class="card tile"><div class="label">Trades vs. win %</div><div class="value num">r = ${P.tradesWins.r.toFixed(2)}</div><div class="detail">${P.tradesWins.ci[0] < 0 ? "Not distinguishable from zero" : "Positive"} · p ${P.tradesWins.p.toFixed(2).replace(/^0/, "")}</div></div>
    </div>
    ${(() => { const M = X.research && X.research.moves; if (!M) return ""; const pv = p => p < .001 ? "p < .001" : "p = " + p.toFixed(3).replace(/^0/, "");
      return `<div class="card section"><div class="card-head"><h2>Do playoff teams make more moves?</h2><p>${M.years[0]}–${M.years[1]}, NFL.com season totals</p></div>
        <div class="grid g4">
          <div class="tile"><div class="label">Playoff teams</div><div class="value num">${f1(M.po.avg)}</div><div class="detail">moves per season · ${M.po.n} team-seasons</div></div>
          <div class="tile"><div class="label">Everyone else</div><div class="value num">${f1(M.no.avg)}</div><div class="detail">moves per season · ${M.no.n} team-seasons</div></div>
          <div class="tile"><div class="label">Effect size</div><div class="value num">d = ${f2(M.within.d)}</div><div class="detail">${M.within.d >= .8 ? "Large" : M.within.d >= .5 ? "Medium" : "Small"} (Cohen) · ${pv(M.within.p)}, within-season</div></div>
          <div class="tile"><div class="label">Champions</div><div class="value num">${M.champ.aboveAvg}/${M.champ.n}</div><div class="detail">made more moves than that season's average (avg ${f1(M.champ.avg)})</div></div>
        </div>
        <p class="note">Welch's t-test on season move totals: t = ${f2(M.raw.t)}, ${pv(M.raw.p)}, d = ${f2(M.raw.d)}. Standardizing moves within each season (so busier years don't dominate) gives t = ${f2(M.within.t)}, d = ${f2(M.within.d)}. Same finding as the adds-vs-playoffs test in the Research folder (d ≈ 0.5), now over every season. It's a correlation: teams that are winning may also simply stay engaged.</p></div>`; })()}
    <div class="grid g32 section">
      <div class="card"><div class="card-head"><h2>Every team-season</h2><div class="controls"><label class="sub" for="txnSel">Manager</label><select id="txnSel"><option value="">Everyone</option>${mgrs.map(m => `<option ${m === hl ? "selected" : ""}>${m}</option>`).join("")}</select></div></div>
        ${scatter(pts, { width: (document.documentElement.clientWidth <= 900 ? fullW() : (mainW() - 16) * 0.6 - 38), xLabel: "Moves vs. that season's average (std. devs)", yLabel: "Win % vs. average (std. devs)", xFmt: v => (v > 0 ? "+" : "") + v.toFixed(0), yFmt: v => (v > 0 ? "+" : "") + v.toFixed(0), refX: 0, refY: 0, trend: true,
          quads: ["Few moves, winning", "Active, winning", "Few moves, losing", "Active, losing"] })}
        <p class="note">Each dot is one manager's season, standardized within that season so NFL.com and Sleeper counts compare fairly. The line is the least-squares fit. ${rTxt(P.wins)}.</p></div>
      <div class="card"><div class="card-head"><h2>By move volume</h2><p>Teams split into thirds within each season</p></div>
        ${table([
          { key: "k", label: "Third", fmt: x => `${esc(x.k)}<br><span class="sub">avg ${f1(x.moves)} moves</span>`, noSort: true },
          { key: "wp", label: "Win %", fmt: x => pct(x.wp), align: "r", num: true, noSort: true },
          { key: "playoff", label: "Playoffs", fmt: x => pct(x.playoff), align: "r", num: true, noSort: true },
        ], ["High", "Middle", "Low"].map(k => ({ k: k === "High" ? "Most moves" : k === "Low" ? "Fewest moves" : "Middle", ...tr[k] })))}
        ${hbars(["High", "Middle", "Low"].map(k => ({ label: k === "High" ? "Most" : k === "Low" ? "Fewest" : "Middle", value: +(tr[k].playoff * 100).toFixed(1), tip: `<b>${k === "High" ? "Most" : k === "Low" ? "Fewest" : "Middle"} moves</b><br>${tr[k].n} team-seasons · avg ${f1(tr[k].moves)} moves<br>${pct(tr[k].playoff)} made the playoffs` })), { width: (document.documentElement.clientWidth <= 900 ? fullW() : (mainW() - 16) * 0.4 - 38), fmt: v => v.toFixed(0) + "%", min: 0 })}
        <p class="note">Playoff rate by third, 2015–${LAST} (NFL.com seasons only, since ${CUR} isn't finished).</p></div>
    </div>
    <div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>Season by season</h2><p>Correlation of moves with win %, within each season</p></div>
        ${hbars(T.perSeason.slice().reverse().map(s => ({ label: String(s.y) + (s.src !== "NFL.com" ? "*" : ""), value: s.rWins, tip: `<b>${s.y}</b>${s.src !== "NFL.com" ? " (in progress)" : ""}<br>r = ${s.rWins.toFixed(2)} with win % · ${s.rPf.toFixed(2)} with points for<br>${s.n} teams · avg ${f1(s.avgMoves)} moves` })), { diverging: true, sdec: 2 })}
        <p class="note">Positive in ${posSeasons} of ${T.perSeason.length} seasons. With 10–12 teams a single season is noisy, which is why the pooled number is the one to trust. *In progress.</p></div>
      <div class="card"><div class="card-head"><h2>Career: tinkerers vs. set-and-forget</h2><p>Each manager's average across seasons (4+ seasons)</p></div>
        ${scatter(T.career.map(c => ({ x: c.zMoves, y: c.zWp, label: c.mgr, tip: `<b>${esc(c.mgr)}</b> · ${c.seasons} seasons<br>Moves ${c.zMoves > 0 ? "+" : ""}${c.zMoves.toFixed(2)} SD vs. league<br>Win % ${c.zWp > 0 ? "+" : ""}${c.zWp.toFixed(2)} SD vs. league` })), { xLabel: "Avg moves vs. league (std. devs)", yLabel: "Avg win % vs. league", xFmt: v => v.toFixed(1), yFmt: v => v.toFixed(1), refX: 0, refY: 0, trend: true,
          quads: ["Set-and-forget, winning", "Tinkerer, winning", "Set-and-forget, losing", "Tinkerer, losing"] })}
        <p class="note">${rTxt(T.careerR)}. With only ${T.careerR.n} managers the range is wide, so this is suggestive, not proof.</p></div>
    </div>
    <div class="card section"><h2>How to read this</h2>
      <p class="note" style="font-size:.9rem">Correlation isn't causation. More moves going with more wins fits "working the wire helps", but also "engaged managers do everything better" and "contenders keep streaming defenses while eliminated teams stop setting lineups". Moves explain about ${Math.round(P.wins.r2 * 100)}% of the spread in win % (${Math.round(P.pf.r2 * 100)}% of points for), so they help, but most of winning is elsewhere. Team-seasons from the same manager aren't fully independent, so treat the p-values as a little optimistic.</p></div>
    </div>`;
  }

  function pageRetro(arg) {
    const R = S && S.retro;
    if (!R) return `<div class="page-head"><div><h1>Draft retrospective</h1><p>No ADP data yet.</p></div></div>`;
    const P = R.picks, mine = P.filter(p => !p.keeper);
    const pk = d => `${d.round}.${String(d.slot).padStart(2, "0")}`;
    const sg = (v, d = 0) => v == null ? "—" : signed(v, d);
    const ptip = d => `<b>${esc(d.player)}</b> (${esc(d.pos)}) · ${esc(d.mgr)}<br>Pick ${d.pick} · ADP ${f1(d.adp)}<br>${f1(d.pts)} pts vs ${f1(d.expPts)} expected for ${esc(d.pos)}${d.adpPos} by ADP`;
    const top = mine.slice().sort((a, b) => b.pov - a.pov);
    const fell = mine.filter(d => d.ddv != null).sort((a, b) => b.ddv - a.ddv);
    const M = R.managers, best = M[0];
    const sel = M.some(m => m.mgr === arg) ? arg : (sessionStorage.getItem("retroMgr") || "Matt");
    setTimeout(() => { const el = document.getElementById("retroSel"); el && el.addEventListener("change", () => { sessionStorage.setItem("retroMgr", el.value); location.hash = "#/retro/" + encodeURIComponent(el.value); }); });
    const gradeCls = g => `grade g${g}`;
    const pickCols = extra => [
      { key: "pick", label: "Pick", fmt: pk, align: "c", num: true, ascFirst: true, sortVal: d => d.pick },
      { key: "player", label: "Player", fmt: d => `${esc(d.player)} <span class="badge">${esc(d.pos)}</span>${d.keeper ? ' <span class="badge">K</span>' : ""}` },
      ...(extra ? [{ key: "mgr", label: "Manager", fmt: d => mlink(d.mgr) }] : []),
      { key: "adp", label: "ADP", fmt: d => f1(d.adp), align: "r", num: true, ascFirst: true },
      { key: "ddv", label: "Draft-day", fmt: d => sg(d.ddv), align: "r", num: true, title: "Pick minus ADP: + means he fell to you, − means a reach" },
      { key: "pts", label: "Pts", fmt: d => f1(d.pts), align: "r", num: true },
      { key: "expPts", label: "Expected", fmt: d => f1(d.expPts), align: "r", num: true, title: "What players drafted at his position with a similar ADP scored" },
      { key: "pov", label: "vs ADP", fmt: d => sg(d.pov), align: "r", num: true, title: "Points minus expected points" },
    ];
    return `<div class="page-head"><div><h1>Draft retrospective</h1><p>Every pick of every draft since 2017, every first round since 2015, every keeper since 2024, and the ${S.season} draft so far, graded against where the market expected each player to go.</p></div></div>
    ${fullDraftSection()}
    ${r1Section()}
    ${keeperHistSection()}
    <div class="page-head section"><div><h2 class="h1ish">${S.season}: every pick</h2><p>ADP is Sleeper's preseason half-PPR average draft position, the same scoring we play. Points are through week ${S.lastFinalWeek}.</p></div></div>
    <div class="grid g4">
      <div class="card tile"><div class="label">Best draft</div><div class="value">${esc(best.mgr)}</div><div class="detail">${sg(best.pov)} pts over ADP · grade ${best.grade}</div></div>
      <div class="card tile"><div class="label">Best pick vs ADP</div><div class="value">${esc(top[0].player)}</div><div class="detail">${esc(top[0].mgr)} · pick ${top[0].pick}, ADP ${f1(top[0].adp)} · ${sg(top[0].pov)}</div></div>
      <div class="card tile"><div class="label">Worst pick vs ADP</div><div class="value">${esc(top[top.length - 1].player)}</div><div class="detail">${esc(top[top.length - 1].mgr)} · pick ${top[top.length - 1].pick} · ${sg(top[top.length - 1].pov)}</div></div>
      <div class="card tile"><div class="label">Biggest reach</div><div class="value">${esc(fell[fell.length - 1].player)}</div><div class="detail">${esc(fell[fell.length - 1].mgr)} · pick ${fell[fell.length - 1].pick}, ADP ${f1(fell[fell.length - 1].adp)}</div></div>
    </div>
    <div class="card section"><div class="card-head"><h2>Report card</h2><p>Drafted picks only (keepers are below) · sortable</p></div>
      ${table([
        { key: "grade", label: "Grade", fmt: m => `<span class="${gradeCls(m.grade)}">${m.grade}</span>`, align: "c", sortVal: m => m.z },
        { key: "mgr", label: "Manager", fmt: m => `<a href="#/retro/${encodeURIComponent(m.mgr)}">${esc(m.mgr)}</a>` },
        { key: "pov", label: "Pts over ADP", fmt: m => sg(m.pov), align: "r", num: true },
        { key: "hits", label: "Beat ADP", fmt: m => `${m.hits} of ${m.picks}`, align: "r", num: true },
        { key: "ddv", label: "Avg draft-day value", fmt: m => sg(m.ddv, 1), align: "r", num: true, title: "Average pick minus ADP (capped at ±" + R.ddvCap + "): + means players fell to you" },
        { key: "reaches", label: "Reaches", align: "r", num: true, title: "Picks taken a round or more before ADP" },
        { key: "falls", label: "Steals", align: "r", num: true, title: "Picks taken a round or more after ADP" },
        { key: "best", label: "Best pick" }, { key: "worst", label: "Worst pick" },
      ], M, { sort: "pov" })}
      <p class="note">Grades are on a curve: A is a standard deviation or more above the league average for points over ADP, B a third of one above, C within a third, D below, F a full standard deviation below. Injuries count: a hurt early pick scores well under his ADP expectation.</p></div>
    <div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>Points over ADP expectation</h2><p>Sum across each manager's drafted picks</p></div>
        ${hbars(M.map(m => ({ label: m.mgr, value: m.pov, tip: `<b>${esc(m.mgr)}</b> · grade ${m.grade}<br>${sg(m.pov)} pts vs ADP expectation<br>${m.hits} of ${m.picks} picks beat their ADP<br>Best: ${esc(m.best)} · worst: ${esc(m.worst)}` })), { diverging: true, sdec: 0 })}
        <div class="legend"><span><i style="background:var(--pos)"></i>Beat ADP</span><span><i style="background:var(--neg)"></i>Fell short</span></div></div>
      <div class="card"><div class="card-head"><h2>Drafting the room vs. what you got</h2><p>Draft-day value (x) vs. points over ADP (y)</p></div>
        ${scatter(M.map(m => ({ x: m.ddv, y: m.pov, label: m.mgr, tip: `<b>${esc(m.mgr)}</b><br>Avg draft-day value ${sg(m.ddv, 1)} picks<br>${sg(m.pov)} pts over ADP` })), { xLabel: "Avg picks after ADP (− = reached)", yLabel: "Pts over ADP", refX: 0, refY: 0, xFmt: v => v.toFixed(0),
          quads: ["Reached, paid off", "Got value, paid off", "Reached, didn't pay off", "Got value, still missed"] })}
        <p class="note">Right means players tended to fall to you; up means your picks outscored their ADP. Reaching isn't bad if the players deliver.</p></div>
    </div>
    <div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>Best picks vs. ADP</h2></div>${table(pickCols(true), top.slice(0, 10), { sort: "pov" })}</div>
      <div class="card"><div class="card-head"><h2>Worst picks vs. ADP</h2></div>${table(pickCols(true), top.slice(-10).reverse(), { sort: "pov", asc: true })}</div>
    </div>
    <div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>Biggest reaches</h2><p>Taken furthest ahead of ADP. Did it pay off?</p></div>${table(pickCols(true), fell.slice(-8).reverse(), { sort: "ddv", asc: true })}</div>
      <div class="card"><div class="card-head"><h2>Biggest steals on draft day</h2><p>Fell furthest past ADP</p></div>${table(pickCols(true), fell.slice(0, 8), { sort: "ddv" })}
        <p class="note">Players who fell a long way were often hurt or in a contract dispute at draft time, which is why the market let them slide.</p></div>
    </div>
    <div class="card section"><div class="card-head"><h2>Keepers vs. ADP</h2><p>Keeper slot vs. where the player would have gone</p></div>
      ${table(pickCols(true), P.filter(p => p.keeper), { sort: "ddv" })}
      <p class="note">For keepers, draft-day value is the discount: a keeper in the pick-69 slot with a 9.2 ADP saved about 60 picks.</p></div>
    <div class="card section"><div class="card-head"><h2>Every pick, by manager</h2><div class="controls"><select id="retroSel">${M.map(m => m.mgr).sort().map(m => `<option ${m === sel ? "selected" : ""}>${m}</option>`).join("")}</select></div></div>
      ${hbars(P.filter(p => p.mgr === sel).map(d => ({ label: d.player.length > 16 ? d.player.slice(0, 15) + "…" : d.player, value: d.pov, tip: ptip(d) + (d.keeper ? "<br>KEEPER" : "") })), { width: fullW(), diverging: true, sdec: 0 })}
      ${table(pickCols(false), P.filter(p => p.mgr === sel), { sort: "pick", asc: true })}
      <p class="note">Expected points = the average of drafted players at the same position within ${R.window} spots in ADP order. ADP source: ${esc(R.source)}.</p></div>`;
  }

  function pageDraft(arg) {
    const posCount = {};
    YEARS.forEach(y => seasonOf(y).draftR1.forEach(p => { posCount[y] = posCount[y] || {}; posCount[y][p.pos] = (posCount[y][p.pos] || 0) + 1; }));
    const draftedChamp = YEARS.map(y => { const s = seasonOf(y); const p = s.draftR1.find(d => d.mgr === s.champion); return { y, champ: s.champion, pick: p ? p.pick : null, player: p ? p.player : "—" }; });
    const D = S ? S.draft : [];
    const keepers = D.filter(d => d.keeper);
    const rounds = S ? S.draftRounds : 0;
    const slotMgr = {}; D.filter(d => d.round === 1).forEach(d => slotMgr[d.slot] = d.mgr);
    const played = D.filter(d => d.gp > 0 && !d.keeper);
    const steals = played.filter(d => d.round > 2).sort((a, b) => b.value - a.value).slice(0, 8);
    const busts = D.filter(d => d.round <= 4 && !d.keeper).sort((a, b) => a.value - b.value).slice(0, 8);
    const posByRound = POS.map(p => ({ key: p, values: Array.from({ length: rounds }, (_, r) => D.filter(d => d.round === r + 1 && d.pos === p).length) }));
    const cell = d => `<td class="dcell ${d.keeper ? "keeper" : ""}" style="border-left-color:${posVar(d.pos)}" data-tip="<b>${esc(d.player)}</b> · ${esc(d.pos)} ${esc(d.nfl)}<br>Pick ${d.round}.${String(d.slot).padStart(2, "0")} (#${d.pick}) · ${esc(d.mgr)}${d.keeper ? " · KEEPER" : ""}<br>Drafted ${esc(d.pos)}${d.posDraft} · scoring ${esc(d.pos)}${d.posRank} · ${f1(d.pts)} pts"><span class="dn">${esc(d.player)}</span><span class="sub">${esc(d.pos)} · ${f0(d.pts)}${d.keeper ? " · K" : ""}</span></td>`;
    const HY = X.drafts ? Object.keys(X.drafts.years).map(Number).sort((a, b) => b - a) : [];
    if (HY.includes(+arg)) sessionStorage.setItem("boardYear", arg);
    const bY = +sessionStorage.getItem("boardYear") || HY[0];
    const pastBoards = HY.length ? `<div class="card section" id="pastBoards"><div class="card-head"><h2>Past draft boards</h2><p>Every pick, ${HY[HY.length - 1]}–${HY[0]}, from ClickyDraft · hover any pick · number = season points</p><div class="controls">${yearSel("boardYear", "boardYear", HY, bY)}</div></div>
      ${histBoard(bY, "pos")}${posLegend()}
      <p class="note">${bY >= 2024 ? "K = keeper. " : ""}For grades vs. ADP, see the graded board on <a href="#/retro">Draft Retro</a>.</p></div>` : "";
    if (HY.includes(+arg)) setTimeout(() => { const el = document.getElementById("pastBoards"); el && el.scrollIntoView(); });
    return `<div class="page-head"><div><h1>Draft &amp; keepers</h1><p>The ${CUR} draft from Sleeper (${rounds}-round snake, 2 keepers per team), graded by points scored so far with league scoring. Full boards go back to ${HY[HY.length - 1] || 2015} (ClickyDraft), and first rounds to 2015 (NFL.com).</p></div></div>
    ${S ? `<div class="card"><div class="card-head"><h2>${CUR} draft board</h2><p>Hover any pick · <b>K</b> = keeper · left edge color = position · number = season points</p></div>
      <div class="table-wrap board"><table><thead><tr><th>Rd</th>${Array.from({ length: 12 }, (_, i) => `<th>${esc(slotMgr[i + 1] || "Slot " + (i + 1))}</th>`).join("")}</tr></thead><tbody>
      ${Array.from({ length: rounds }, (_, r) => `<tr><td class="c num"><b>${r + 1}</b></td>${Array.from({ length: 12 }, (_, s) => { const d = D.find(x => x.round === r + 1 && x.slot === s + 1); return d ? cell(d) : "<td></td>"; }).join("")}</tr>`).join("")}
      </tbody></table></div>${posLegend()}</div>
    <div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>Draft grades</h2><p>Season points from each manager's drafted players</p></div>
        ${hbars(S.draftGrades.slice().sort((a, b) => b.draftPts - a.draftPts).map(g => ({ label: g.mgr, value: g.draftPts, tip: `<b>${esc(g.mgr)}</b><br>${f1(g.draftPts)} pts from all draftees<br>Top-5 draftees: ${f1(g.top5)}<br>Best pick: ${esc(g.best)} · steal: ${esc(g.steal)}<br>${g.stillRostered} draftees still rostered` })), { fmt: f0 })}
        <p class="note">Counts every drafted player's points, whoever rosters them now. It measures how well each manager drafted, not who's starting.</p></div>
      <div class="card"><div class="card-head"><h2>Positions by round</h2><p>Picks per round · highlight RB</p></div>
        ${lines(posByRound, Array.from({ length: rounds }, (_, i) => "R" + (i + 1)), { highlight: "RB", yMin: 0, yFmt: v => v })}
        <div class="legend"><span><i style="background:var(--series-1)"></i>RB</span><span><i style="background:var(--muted-mark)"></i>Other positions (hover)</span></div></div>
    </div>
    <div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>Best values</h2><p>Round 3+: drafted at a position vs. finishing at it</p></div>
        ${table([{ key: "pick", label: "Pick", fmt: d => `${d.round}.${String(d.slot).padStart(2, "0")}`, align: "c" }, { key: "player", label: "Player" }, { key: "mgr", label: "Manager", fmt: d => mlink(d.mgr) }, { key: "pts", label: "Pts", fmt: d => f1(d.pts), align: "r", num: true }, { key: "posDraft", label: "Drafted", fmt: d => d.pos + d.posDraft, align: "r", num: true }, { key: "posRank", label: "Scoring", fmt: d => d.pos + d.posRank, align: "r", num: true }, { key: "value", label: "Value", fmt: d => "+" + d.value, align: "r", num: true, title: "Positional draft rank minus positional points rank" }], steals, { sort: "value" })}</div>
      <div class="card"><div class="card-head"><h2>Biggest early busts</h2><p>Rounds 1–4, non-keepers</p></div>
        ${table([{ key: "pick", label: "Pick", fmt: d => `${d.round}.${String(d.slot).padStart(2, "0")}`, align: "c" }, { key: "player", label: "Player" }, { key: "mgr", label: "Manager", fmt: d => mlink(d.mgr) }, { key: "pts", label: "Pts", fmt: d => f1(d.pts), align: "r", num: true }, { key: "gp", label: "GP", align: "r", num: true }, { key: "posDraft", label: "Drafted", fmt: d => d.pos + d.posDraft, align: "r", num: true }, { key: "posRank", label: "Scoring", fmt: d => d.pos + d.posRank, align: "r", num: true }, { key: "value", label: "Value", fmt: d => String(d.value), align: "r", num: true, ascFirst: true }], busts, { sort: "value", asc: true })}
        <p class="note">Ranks are among the 180 drafted players only, so waiver pickups don't count. Injuries count against value: GP is games played.</p></div>
    </div>
    <div class="card section"><div class="card-head"><h2>${CUR} keepers</h2><p>${keepers.length} players kept, matched from the keeper sheet to Sleeper draft slots</p></div>
      ${table([{ key: "mgr", label: "Manager", fmt: x => mlink(x.mgr) }, { key: "player", label: "Player" }, { key: "pos", label: "Pos", fmt: x => `<span class="badge">${esc(x.pos)}</span>` }, { key: "round", label: "Round cost", align: "r", num: true }, { key: "pts", label: "Season pts", fmt: x => f1(x.pts), align: "r", num: true }, { key: "value", label: "Value", fmt: x => (x.value > 0 ? "+" : "") + x.value, align: "r", num: true }], keepers, { sort: "pts" })}</div>` : ""}
    ${pastBoards}
    <div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>RB vs. WR in round 1</h2><p>First-round picks by position, 2015–${LAST}</p></div>
        ${lines(["RB", "WR", "QB", "TE"].map(p => ({ key: p, values: YEARS.map(y => (posCount[y] || {})[p] || 0) })), YEARS.map(String), { highlight: "RB", yMin: 0, yFmt: v => v })}
        <div class="legend"><span><i style="background:var(--series-1)"></i>RB</span><span><i style="background:var(--muted-mark)"></i>WR / QB / TE (hover for counts)</span></div></div>
      <div class="card"><div class="card-head"><h2>Champions' first-round picks</h2></div>
        ${table([{ key: "y", label: "Year", fmt: x => `<a href="#/seasons/${x.y}">${x.y}</a>` }, { key: "champ", label: "Champion", fmt: x => mlink(x.champ) }, { key: "pick", label: "Pick", align: "r", num: true }, { key: "player", label: "Round-1 player" }], draftedChamp.reverse())}</div>
    </div>
    <div class="page-head section"><div><h2 class="h1ish">Draft research</h2><p>Questions from the league's Research folder, answered with every draft since 2017.</p></div></div>
    ${researchRbWrSection()}
    ${researchTrendsSection()}
    ${researchDstSection()}
    <div class="card section"><div class="card-head"><h2>Every first round</h2><p>Hover a cell for the manager · 2016 is listed in team order because its pick order wasn't saved</p></div>
      <div class="table-wrap"><table><thead><tr><th>Pick</th>${S ? `<th>${CUR}</th>` : ""}${YEARS.slice().reverse().map(y => `<th>${y}</th>`).join("")}</tr></thead><tbody>
      ${Array.from({ length: 12 }, (_, i) => `<tr><td class="c num"><b>${i + 1}</b></td>${S ? (() => { const d = D.find(x => x.pick === i + 1); return d ? `<td data-tip="<b>${esc(d.player)}</b> (${esc(d.pos)})<br>${esc(d.mgr)} · ${f1(d.pts)} pts so far">${esc(d.player)}<br><span class="sub">${esc(d.mgr)}</span></td>` : "<td></td>"; })() : ""}${YEARS.slice().reverse().map(y => { const p = seasonOf(y).draftR1[i]; return p ? `<td data-tip="<b>${esc(p.player)}</b> (${esc(p.pos)})<br>${esc(p.mgr)} · finished ${ord((seasonTeam(y, p.mgr) || {}).final || 0)}">${esc(p.player)}<br><span class="sub">${esc(p.mgr)}</span></td>` : "<td></td>"; }).join("")}</tr>`).join("")}
      </tbody></table></div></div>`;
  }

  // ---------- league-history extras (LEAGUE.extra) ----------
  const X = L.extra || {};
  const gradePill = g => g ? `<span class="grade g${g}">${g}</span>` : "—";
  const sgn = (v, d = 0) => v == null ? "—" : signed(v, d);
  const posRk = p => p.posRank ? `${esc(p.pos)}${p.posRank}` : "—";
  const LEG_KEYS = [["title", "Titles"], ["final", "Title games"], ["playoff", "Playoff berths"], ["seed1", "#1 seeds"], ["wins", "Wins"], ["allPlay", "All-play"], ["pf", "Points"]];
  const legVar = i => `var(--leg-${i + 1})`;
  /** Horizontal stacked bars (ordered parts, one hue light→dark by importance). */
  function stackbars(items, keys, { width = halfW(), fmt = f0 } = {}) {
    const rowH = 26, barH = 14, labelW = 78, valW = 50, top = 6, gap = 2;
    const H = top + items.length * rowH + 18;
    const hi = Math.max(...items.map(d => keys.reduce((a, [k]) => a + Math.max(0, d.parts[k] || 0), 0)));
    const x = v => labelW + v / (hi || 1) * (width - labelW - valW);
    const ticks = niceTicks(0, hi, 4);
    let s = `<svg viewBox="0 0 ${width} ${H}" role="img">`;
    ticks.forEach(t => { s += `<line class="gridline" x1="${x(t)}" x2="${x(t)}" y1="${top}" y2="${H - 18}"/><text x="${x(t)}" y="${H - 4}" text-anchor="middle">${t}</text>`; });
    items.forEach((d, i) => {
      const y = top + i * rowH + (rowH - barH) / 2;
      s += `<text class="lbl" x="${labelW - 8}" y="${y + barH - 3}" text-anchor="end">${esc(d.label)}</text>`;
      let acc = 0;
      const segs = keys.map(([k], j) => ({ k, j, v: Math.max(0, d.parts[k] || 0) })).filter(g => g.v > 0);
      segs.forEach((g, n) => {
        const x0 = x(acc), x1 = x(acc + g.v) - (n < segs.length - 1 ? gap : 0);
        if (x1 > x0) s += n === segs.length - 1 ? `<path d="${barPath(x0, x1, y, barH)}" fill="${legVar(g.j)}"/>` : `<rect x="${x0}" y="${y}" width="${x1 - x0}" height="${barH}" fill="${legVar(g.j)}"/>`;
        acc += g.v;
      });
      s += `<text x="${x(acc) + 6}" y="${y + barH - 3}" class="num">${fmt(d.value)}</text>`;
      s += `<rect class="hit" x="0" y="${top + i * rowH}" width="${width}" height="${rowH}" data-tip="${esc(d.tip || d.label)}"/>`;
    });
    return `<div class="chart">${s}</svg></div>`;
  }
  const legLegend = () => `<div class="legend">${LEG_KEYS.map(([, n], i) => `<span><i style="background:${legVar(i)}"></i>${n}</span>`).join("")}</div>`;
  const legTip = r => `<b>${esc(r.mgr)}</b> · ${f1(r.total)} total · ${f1(r.avg)} per season (${r.n})<br>${LEG_KEYS.map(([k, n]) => `${n}: ${f1(r.parts[k] || 0)}`).join("<br>")}${r.parts.last ? `<br>Last place: ${f1(r.parts.last)}` : ""}${r.pre2015 ? `<br>Pre-2015 titles: +${f0(r.pre2015)}` : ""}`;

  function legacySection(full = true) {
    const G = X.legacy; if (!G) return "";
    const W = G.weights;
    const rows = G.rows.filter(r => full || (MGR[r.mgr] && MGR[r.mgr].active));
    const withPre = rows.map(r => ({ ...r, parts: { ...r.parts, title: (r.parts.title || 0) + (r.pre2015 || 0) } }));
    const byAvg = rows.filter(r => r.n >= 3).slice().sort((a, b) => b.avg - a.avg);
    if (!full) return `<div class="card section"><div class="card-head"><h2>Legacy score</h2><p>Career accomplishments added up · <a href="#/managers">full breakdown →</a></p></div>
      ${stackbars(withPre.slice(0, 6).map(r => ({ label: r.mgr, value: r.total, parts: r.parts, tip: legTip(r) })), LEG_KEYS, { width: fullW() })}${legLegend()}</div>`;
    return `<div class="card section"><div class="card-head"><h2>Legacy score</h2><p>Every accomplishment added up, 2015–${CUR} plus pre-2015 titles</p></div>
      <div class="grid g2">
        <div><h3>Career total</h3>${stackbars(withPre.map(r => ({ label: r.mgr, value: r.total, parts: r.parts, tip: legTip(r) })), LEG_KEYS)}${legLegend()}</div>
        <div><h3>Per season</h3>${hbars(byAvg.map(r => ({ label: r.mgr, value: r.avg, tip: legTip(r) })), { fmt: f1 })}
          <p class="note">Average per season played since 2015 (3+ seasons). Pre-2015 titles count only toward the total, because those seasons have no other records.</p></div>
      </div>
      ${table([
        { key: "totalRank", label: "#", align: "c", num: true, ascFirst: true },
        { key: "mgr", label: "Manager", fmt: r => mlink(r.mgr) },
        { key: "total", label: "Total", fmt: r => f1(r.total), align: "r", num: true },
        { key: "avg", label: "Per season", fmt: r => f1(r.avg), align: "r", num: true },
        { key: "n", label: "Seasons", align: "r", num: true },
        { key: "t", label: "Titles", fmt: r => f0((r.parts.title || 0) + r.pre2015), sortVal: r => (r.parts.title || 0) + r.pre2015, align: "r", num: true },
        { key: "f", label: "Title games", fmt: r => f0(r.parts.final), sortVal: r => r.parts.final, align: "r", num: true },
        { key: "p", label: "Playoffs", fmt: r => f0(r.parts.playoff), sortVal: r => r.parts.playoff, align: "r", num: true },
        { key: "w", label: "Wins", fmt: r => f1(r.parts.wins), sortVal: r => r.parts.wins, align: "r", num: true },
        { key: "ap", label: "All-play", fmt: r => f1(r.parts.allPlay), sortVal: r => r.parts.allPlay, align: "r", num: true, title: "Half a point per all-play expected win: rewards scoring every week, whatever the schedule" },
        { key: "pf", label: "Points", fmt: r => f1(r.parts.pf), sortVal: r => r.parts.pf, align: "r", num: true },
        { key: "x", label: "Seeds/last", fmt: r => f0((r.parts.seed1 || 0) + (r.parts.last || 0)), sortVal: r => (r.parts.seed1 || 0) + (r.parts.last || 0), align: "r", num: true },
      ], rows, { sort: "total" })}
      <p class="note">How it's scored, each season: title ${W.title} (a shared title splits it) · reaching the title game ${W.final} · playoff berth ${W.playoff} · #1 seed ${W.seed1} · ${W.win} per regular-season win · ${W.allPlay} per all-play win (the wins your weekly scores earned against the whole league, so schedule luck counts half as much) · ${W.pf} × your points ÷ the league average (so an average scoring season is worth ${W.pf}) · last place ${W.last}. Each pre-2015 title adds ${W.pre2015Title}. ${CUR} counts wins and points so far, and its playoff credit is added once the season ends. The total rewards longevity, and the per-season average rewards rate.</p></div>`;
  }


  function allPlaySection() {
    const A = X.allPlay; if (!A) return "";
    const C = A.career.filter(c => c.n >= 3);
    const M = C.filter(c => c.nMeas >= 3).slice().sort((a, b) => b.apPct - a.apPct);
    const luck = C.slice().sort((a, b) => b.luck - a.luck);
    const f = A.fit, from = A.measuredFrom;
    return `<div class="card section"><div class="card-head"><h2>All-play records</h2><p>Your record if you'd played every team every week · schedule luck removed</p></div>
      <div class="callouts"><div class="callout">Best all-play record since ${from}: <b>${mlink(M[0].mgr)}</b>, ${M[0].apW}-${M[0].apL} (${pct(M[0].apPct)})</div>
      <div class="callout">Luckiest schedule, 2015–${CUR}: <b>${mlink(luck[0].mgr)}</b>, ${sgn(luck[0].luck, 1)} wins over their all-play pace</div>
      <div class="callout">Unluckiest: <b>${mlink(luck[luck.length - 1].mgr)}</b>, ${sgn(luck[luck.length - 1].luck, 1)} wins</div></div>
      <div class="grid g2">
        <div><h3>Schedule luck, 2015–${CUR}</h3>${hbars(luck.map(c => ({ label: c.mgr, value: c.luck, tip: `<b>${esc(c.mgr)}</b><br>${f1(c.w)} actual wins vs ${f1(c.expW)} all-play expected over ${c.n} seasons<br>${c.n - c.nMeas ? `${c.n - c.nMeas} season${c.n - c.nMeas === 1 ? "" : "s"} estimated from points` : "All seasons measured"}` })), { diverging: true, fmt: v => sgn(v, 1), sdec: 1 })}
          <div class="legend"><span><i style="background:var(--pos)"></i>Won more than scores deserved</span><span><i style="background:var(--neg)"></i>Fewer</span></div></div>
        <div><h3>All-play win %, ${from}–${CUR}</h3>${hbars(M.map(c => ({ label: c.mgr, value: +(c.apPct * 100).toFixed(1), tip: `<b>${esc(c.mgr)}</b><br>All-play ${c.apW}-${c.apL} (${pct(c.apPct)})<br>Actual win % those seasons: ${pct(c.measWp)}<br>Weekly #1 all-play season: ${c.apFirst}×` })), { fmt: v => v + "%", sdec: 1 })}</div>
      </div>
      ${table([
        { key: "mgr", label: "Manager", fmt: c => mlink(c.mgr) },
        { key: "rec", label: `All-play ${from}+`, fmt: c => c.nMeas ? `${c.apW}-${c.apL}` : "—", sortVal: c => c.apPct || 0, align: "r", num: true },
        { key: "apPct", label: "All-play %", fmt: c => c.apPct == null ? "—" : pct(c.apPct), align: "r", num: true },
        { key: "measWp", label: "Actual %", fmt: c => c.measWp == null ? "—" : pct(c.measWp), align: "r", num: true, title: `Real win % over the same ${from}+ seasons` },
        { key: "expPct", label: "All-play % 2015+", fmt: c => pct(c.expPct), align: "r", num: true, title: "Includes 2015–2019 estimated from points" },
        { key: "expW", label: "Exp. wins", fmt: c => f1(c.expW), align: "r", num: true },
        { key: "w", label: "Wins", fmt: c => f1(c.w), align: "r", num: true },
        { key: "luck", label: "Luck", fmt: c => sgn(c.luck, 1), align: "r", num: true, title: "Actual wins minus all-play expected wins" },
        { key: "apFirst", label: "#1 all-play", align: "r", num: true, title: "Seasons with the league's best all-play record" },
      ], C, { sort: "expPct" })}
      <p class="note">All-play counts every week as a game against every other team: score the week's 3rd-most points in a 12-team league and you go 9-2. It measures how good a team was without the luck of who it happened to face. Weekly scores exist from ${from}; for 2015–${from - 1} all-play % is estimated from each team's season points (r = ${f2(f.r)} between the two in measured seasons, typical miss ±${f1(f.residSd * 100)} points of win %). Expected wins = all-play % × games played. Managers with 3+ seasons.</p></div>`;
  }

  function mgrAllPlay(k) {
    const A = X.allPlay; if (!A) return "";
    const rs = A.rows.filter(r => r.mgr === k).sort((a, b) => b.year - a.year);
    if (!rs.length) return "";
    const c = A.career.find(x => x.mgr === k);
    return `<div class="card section"><div class="card-head"><h2>All-play by season</h2><p>${c ? `${sgn(c.luck, 1)} wins vs. all-play pace, 2015–${CUR}` : ""} · <a href="#/managers">about all-play</a></p></div>
      ${hbars(rs.slice().reverse().map(r => ({ label: String(r.year) + (r.inProgress ? "*" : r.est ? "†" : ""), value: r.luck, tip: `<b>${r.year}${r.est ? " (estimated)" : ""}</b><br>Actual ${f1(r.w)}-${f1(r.g - r.w)} · all-play ${r.est ? pct(r.pct) + " est." : `${r.apW}-${r.apL} (${pct(r.pct)})`}<br>${f1(r.expW)} expected wins → luck ${sgn(r.luck, 1)}` })), { width: fullW(), diverging: true, fmt: v => sgn(v, 1), sdec: 1 })}
      ${table([
        { key: "year", label: "Year", fmt: r => `${r.year}${r.inProgress ? "*" : ""}`, align: "c" },
        { key: "w", label: "Record", fmt: r => `${f0(r.w)}-${f0(r.g - r.w)}`, sortVal: r => r.w / r.g, align: "r", num: true },
        { key: "pct", label: "All-play", fmt: r => r.est ? `<span class="sub">est.</span> ${pct(r.pct)}` : `${r.apW}-${r.apL} <span class="sub">${pct(r.pct)}</span>`, align: "r", num: true },
        { key: "apRank", label: "All-play rank", fmt: r => "#" + r.apRank, align: "r", num: true, ascFirst: true },
        { key: "rank", label: "Standings", fmt: r => r.rank ? "#" + r.rank : "—", align: "r", num: true, ascFirst: true },
        { key: "luck", label: "Luck", fmt: r => sgn(r.luck, 1), align: "r", num: true, title: "Actual wins minus all-play expected wins" },
      ], rs, { sort: "year" })}
      <p class="note">† estimated from season points (no weekly scores before ${A.measuredFrom}). * season in progress.</p></div>`;
  }

  function streakSection() {
    const T = X.streaks; if (!T) return "";
    const rows = T.rows.filter(r => r.active);
    const yrs = y => y == null ? "never" : `${y} <span class="sub">(${T.through - y ? T.through - y + " yr ago" : "last season"})</span>`;
    const hot = rows.slice().sort((a, b) => b.poStreakNow - a.poStreakNow)[0], cold = rows.slice().sort((a, b) => b.poDroughtNow - a.poDroughtNow)[0];
    const waitYrs = r => r.lastTitle != null ? T.through - r.lastTitle : (r.pre2015Titles ? T.through - 2014 : 99);
    const dry = rows.slice().sort((a, b) => waitYrs(b) - waitYrs(a))[0];
    return `<div class="card section"><div class="card-head"><h2>Dynasties and droughts</h2><p>Active managers · 2015–${T.through}</p></div>
      <div class="callouts"><div class="callout">Longest active playoff streak: <b>${mlink(hot.mgr)}</b>, ${hot.poStreakNow} straight seasons</div>
      <div class="callout">Longest active playoff drought: <b>${mlink(cold.mgr)}</b>, ${cold.poDroughtNow} seasons</div>
      <div class="callout">Still waiting on a first title: ${rows.filter(r => r.lastTitle == null && !r.pre2015Titles).map(r => mlink(r.mgr)).join(", ") || "nobody"}</div></div>
      ${table([
        { key: "mgr", label: "Manager", fmt: r => mlink(r.mgr) },
        { key: "lastTitle", label: "Last title", fmt: r => r.lastTitle == null ? (r.pre2015Titles ? "pre-2015" : "never") : yrs(r.lastTitle), sortVal: r => r.lastTitle || (r.pre2015Titles ? 2014 : 0) },
        { key: "lastFinal", label: "Last title game", fmt: r => yrs(r.lastFinal), sortVal: r => r.lastFinal || 0 },
        { key: "lastPlayoff", label: "Last playoffs", fmt: r => yrs(r.lastPlayoff), sortVal: r => r.lastPlayoff || 0 },
        { key: "poStreakNow", label: "Playoff streak", align: "r", num: true, title: "Current run of straight playoff seasons" },
        { key: "poDroughtNow", label: "Drought", align: "r", num: true, title: "Current run of straight seasons missing the playoffs" },
        { key: "poStreakBest", label: "Best streak", align: "r", num: true },
        { key: "poDroughtBest", label: "Worst drought", align: "r", num: true },
      ], rows, { sort: "poStreakNow" })}
      <p class="note">Streaks count NFL.com seasons 2015–${T.through}. ${CUR} isn't counted until its playoffs are set. Longest title wait among active managers: ${esc(dry.mgr)}.</p></div>`;
  }


  // ---------- full drafts 2017-2025 (ClickyDraft) ----------
  /** One historical draft board. mode "pos" colors only the position edge; "value" also shades each cell by points vs ADP. */
  function histBoard(y, mode) {
    const d = X.drafts && X.drafts.years[y]; if (!d) return "";
    const n = d.size, rounds = Math.max(...d.picks.map(p => p[0]));
    const at = {}; d.picks.forEach(p => at[p[0] + "|" + p[2]] = p);
    const gr = {}; X.drafts.seasons.filter(r => r.year === +y).forEach(r => gr[r.mgr] = r);
    const cell = p => {
      const [rnd, pick, , kp, name, pos, nfl, mgr, adp, pts, rk, pov] = p;
      const graded = mode === "value" && pov != null && !kp;
      const bg = graded ? `background:color-mix(in srgb, var(${pov >= 0 ? "--pos" : "--neg"}) ${Math.min(55, Math.abs(pov) / 150 * 55).toFixed(0)}%, var(--surface-1));` : "";
      const tip = `<b>${esc(name)}</b> · ${esc(pos)} ${esc(nfl)}<br>Pick ${rnd}.${String(pick - (rnd - 1) * n).padStart(2, "0")} (#${pick}) · ${esc(mgr)}${kp ? " · KEEPER" : ""}<br>${adp ? "ADP " + f1(adp) : "No ADP"}${pts != null ? ` · ${f1(pts)} pts · finished ${esc(pos)}${rk || "—"}` : " · no stats"}${graded ? "<br>vs ADP: " + sgn(pov) : ""}`;
      return `<td class="dcell ${kp ? "keeper" : ""}" style="border-left-color:${posVar(pos)};${bg}" data-tip="${tip}"><span class="dn">${esc(name)}</span><span class="sub">${esc(pos)} · ${pts != null ? f0(pts) : "—"}${kp ? " · K" : ""}${graded ? " · " + sgn(pov) : ""}</span></td>`;
    };
    return `<div class="table-wrap board"><table><thead><tr><th>Rd</th>${Array.from({ length: n }, (_, i) => { const m = d.slots[i + 1], g = gr[m]; return `<th>${esc(m)}${mode === "value" && g ? `<br>${gradePill(g.grade)} <span class="sub">${sgn(g.pov)}</span>` : ""}</th>`; }).join("")}</tr></thead><tbody>
      ${Array.from({ length: rounds }, (_, r) => `<tr><td class="c num"><b>${r + 1}</b></td>${Array.from({ length: n }, (_, s) => { const p = at[(r + 1) + "|" + (s + 1)]; return p ? cell(p) : "<td></td>"; }).join("")}</tr>`).join("")}
      </tbody></table></div>`;
  }
  const yearSel = (id, key, yrs, sel) => {
    setTimeout(() => { const el = document.getElementById(id); el && el.addEventListener("change", () => { sessionStorage.setItem(key, el.value); const sy = scrollY; route(); scrollTo(0, sy); }); });
    return `<select id="${id}" aria-label="Season">${yrs.map(v => `<option ${+v === +sel ? "selected" : ""}>${v}</option>`).join("")}</select>`;
  };

  function fullDraftSection() {
    const D = X.drafts; if (!D) return "";
    const C = D.career.filter(c => c.drafts >= 3);
    const yrs = Object.keys(D.years).map(Number).sort((a, b) => b - a);
    const y0 = yrs[yrs.length - 1], y1 = yrs[0];
    const ySel = +sessionStorage.getItem("gradeYear") || y1;
    const st = D.steals[0], bu = D.busts[0], top = D.topDrafter;
    const pk = r => `${r.round}.${String(r.pick - (r.round - 1) * D.years[r.year].size).padStart(2, "0")}`;
    const pcols = [
      { key: "year", label: "Year", align: "c" },
      { key: "pick", label: "Pick", fmt: pk, align: "c", num: true, ascFirst: true },
      { key: "player", label: "Player", fmt: r => `${esc(r.player)} <span class="badge">${esc(r.pos)}</span>` },
      { key: "mgr", label: "Manager", fmt: r => mlink(r.mgr) },
      { key: "adp", label: "ADP", fmt: r => f1(r.adp), align: "r", num: true, ascFirst: true },
      { key: "pts", label: "Pts", fmt: r => f1(r.pts), align: "r", num: true },
      { key: "posRank", label: "Finish", fmt: posRk, align: "r", ascFirst: true },
      { key: "pov", label: "vs ADP", fmt: r => sgn(r.pov), align: "r", num: true },
    ];
    const ph = v => v == null ? "—" : sgn(v, 1);
    const sz = D.seasons.filter(r => r.wp != null);
    const [dqf, dqsel] = mgrFilter("dqMgr", [...new Set(sz.map(r => r.mgr))].sort());
    const dqMine = dqsel && sz.filter(r => r.mgr === dqsel);
    return `<div class="grid g4">
      <div class="card tile"><div class="label">Best drafter, ${y0}–${y1}</div><div class="value">${esc(C[0].mgr)}</div><div class="detail">${sgn(C[0].perDraft)} pts vs ADP per draft · grade ${C[0].grade}</div></div>
      <div class="card tile"><div class="label">Best pick after round 3</div><div class="value">${esc(st.player)}</div><div class="detail">${esc(st.mgr)} ${st.year} · round ${st.round} · ${sgn(st.pov)}</div></div>
      <div class="card tile"><div class="label">Worst early pick</div><div class="value">${esc(bu.player)}</div><div class="detail">${esc(bu.mgr)} ${bu.year} · round ${bu.round} · ${sgn(bu.pov)}</div></div>
      <div class="card tile"><div class="label">Does drafting win?</div><div class="value num">r = ${f2(D.rWp)}</div><div class="detail">The season's best drafter made the playoffs ${top.playoffs} of ${top.n} times and won ${top.titles} title${top.titles === 1 ? "" : "s"}</div></div>
    </div>
    <div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>Full-draft report card</h2><p>Every pick, ${y0}–${y1}, vs. ADP</p></div>
        ${table([
          { key: "grade", label: "Grade", fmt: c => gradePill(c.grade), align: "c", sortVal: c => c.z },
          { key: "mgr", label: "Manager", fmt: c => mlink(c.mgr) },
          { key: "drafts", label: "Drafts", align: "r", num: true },
          { key: "perDraft", label: "Per draft", fmt: c => sgn(c.perDraft), align: "r", num: true, title: "Total points over ADP expectation per draft, non-keeper picks" },
          { key: "early", label: "Rd 1–3", fmt: c => ph(c.phase.early), sortVal: c => c.phase.early, align: "r", num: true, title: "Average per pick" },
          { key: "mid", label: "Rd 4–8", fmt: c => ph(c.phase.mid), sortVal: c => c.phase.mid, align: "r", num: true, title: "Average per pick" },
          { key: "late", label: "Rd 9+", fmt: c => ph(c.phase.late), sortVal: c => c.phase.late, align: "r", num: true, title: "Average per pick" },
          { key: "lateHits", label: "Late hits", fmt: c => `${c.lateHits}/${c.late}`, sortVal: c => c.lateHits / c.late, align: "r", num: true, title: "Round 6+ picks who finished as a starter (top 12 RB/WR, top 6 QB/TE/K/DEF)" },
          { key: "wins", label: "Best draft", fmt: c => c.wins ? `${c.wins}×` : "—", align: "r", num: true, title: "Seasons with the league's best draft" },
        ], C, { sort: "grade" })}
        <p class="note">Each draft is the sum of every non-keeper pick's points over what players around his ADP produced. Career grades are curved after pulling small samples toward average (as if every manager had 2 extra average drafts). Managers with 3+ drafts.</p></div>
      <div class="card"><div class="card-head"><h2>Draft quality vs. winning</h2><p>One dot per manager-season · ${sz.length} team-seasons</p>${dqf}</div>
        ${scatter(focusPts(sz.map(r => ({ mgr: r.mgr, focusLabel: `'${String(r.year).slice(2)}`, x: r.z, y: r.wp * 100, tip: `<b>${esc(r.mgr)} ${r.year}</b><br>Draft: ${r.grade} (${sgn(r.pov)} vs ADP, #${r.rank} that year)<br>Win ${f1(r.wp * 100)}% · finished ${ord(r.final)}${r.champ ? " · CHAMPION" : ""}` })), dqsel),
          { xLabel: "Draft quality (z-score within season)", yLabel: "Win %", xFmt: f1, yFmt: v => v + "%", refX: 0, refY: 50, trend: true,
            quads: ["Weak draft, won anyway", "Strong draft, won", "Weak draft, lost", "Strong draft, lost anyway"] })}
        ${dqMine ? `<p><b>${esc(dqsel)}:</b> ${dqMine.length} drafts, average draft ${sgn(dqMine.reduce((a, r) => a + r.z, 0) / dqMine.length, 2)} std. devs vs. that season, ${pct(dqMine.reduce((a, r) => a + r.wp, 0) / dqMine.length)} average win %. Best draft: ${(m => `${m.year} (${m.grade}, finished ${ord(m.final)})`)(dqMine.slice().sort((a, b) => b.z - a.z)[0])}.</p>` : ""}
        <p class="note">r = ${f2(D.rWp)}: drafting well helps, but trades, waivers, injuries and schedule decide more of the season. Champions' draft rank that season: ${D.champRanks.map(c => `${c.mgr} '${String(c.year).slice(2)} #${c.rank}`).join(", ")}.</p></div>
    </div>
    <div class="card section"><div class="card-head"><h2>Graded draft board</h2><div class="controls">${yearSel("gradeYear", "gradeYear", yrs, ySel)}</div></div>
      ${histBoard(ySel, "value")}
      <div class="legend"><span><i style="background:var(--pos)"></i>Beat ADP</span><span><i style="background:var(--neg)"></i>Fell short</span><span><i style="background:var(--surface-2)"></i>Keeper (not graded)</span><span>Stronger shade = bigger gap · left edge = position</span></div>
      <p class="note">Header shows each manager's draft grade for the season, curved within that year. Boards from ClickyDraft.</p></div>
    <div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>Best picks after round 3</h2><p>${y0}–${y1}</p></div>${table(pcols, D.steals, { sort: "pov" })}</div>
      <div class="card"><div class="card-head"><h2>Biggest busts, rounds 1–4</h2><p>${y0}–${y1}</p></div>${table(pcols, D.busts, { sort: "pov", asc: true })}</div>
    </div>
    <div class="page-head section"><div><h2 class="h1ish">First rounds, 2015–${CUR}</h2></div></div>`;
  }


  // ---------- draft research (ideas from the league's Research folder) ----------
  const ordN = n => n + (["th", "st", "nd", "rd"][(n % 100 - 20) % 10] || ["th", "st", "nd", "rd"][n % 100] || "th");
  function researchDstSection() {
    const R = X.research && X.research.dst; if (!R) return "";
    const card = (pos, name) => {
      const d = R[pos];
      return `<div class="card"><div class="card-head"><h2>${name}: does drafting early pay off?</h2><p>Average final rank by draft order, ${d.rows[0] ? Math.min(...d.rows.map(r => r.year)) : ""}–${Math.max(...d.rows.map(r => r.year))}</p></div>
        ${hbars(d.byOrder.map(o => ({ label: `${ordN(o.order)}${o.order === 10 ? "+" : ""} taken`, value: o.avgFinish, tip: `<b>${ordN(o.order)}${o.order === 10 ? " or later" : ""} ${name === "Defenses" ? "defense" : "kicker"} drafted</b><br>Avg finish: ${pos}${f1(o.avgFinish)} · ${o.n} seasons<br>Finished top 12: ${pct(o.top12)} · top 5: ${pct(o.top5)}` })), { fmt: v => "#" + f1(v) })}
        <p class="note">Shorter bar = better finish. Draft order vs. finish: r = ${f2(d.r)}${Math.abs(d.r) < .15 ? ", so where a defense goes in the draft says almost nothing about how it finishes" : ", so the market does pick out the better ones"}. The first three taken averaged ${pos}${f1(d.early.avgFinish)} (${f0(d.early.avgPts)} pts); the 7th and later averaged ${pos}${f1(d.late.avgFinish)} (${f0(d.late.avgPts)} pts). Last year's top 5 stayed top 5 only ${d.repeat.top5} of ${d.repeat.n} times (top 12: ${d.repeat.top12}).</p></div>`;
    };
    const sk = R.skipped.slice().sort((a, b) => (b.DEF + b.K) - (a.DEF + a.K));
    return `<div class="grid g2 section">${card("DEF", "Defenses")}${card("K", "Kickers")}</div>
      <div class="card section"><div class="card-head"><h2>Who skips them on draft day</h2><p>Drafts without a defense or kicker, 2017–2025 · they pick one up after the draft instead</p></div>
        <div class="pill-row">${sk.map(s => `<span class="badge">${mlink(s.mgr)}: no D/ST ${s.DEF}/${s.drafts} · no K ${s.K}/${s.drafts}</span>`).join("")}</div>
        <p class="note">Finishes are season ranks among all 32 defenses or all kickers, league scoring. From the D/ST analysis in the league's Research folder, extended to every ClickyDraft board.</p></div>`;
  }

  function researchTrendsSection() {
    const T = X.research && X.research.trends; if (!T) return "";
    const P = ["QB", "RB", "WR", "TE", "K", "DEF"];
    const max = Math.max(...P.flatMap(p => T.heat[p]));
    const ys = T.years.map(y => y.year);
    return `<div class="card section"><div class="card-head"><h2>Positions by round, ${ys[0]}–${ys[ys.length - 1]}</h2><p>Average picks per draft at each position · darker = more</p></div>
      <div class="table-wrap"><table class="heat"><thead><tr><th class="rowh">Pos</th>${Array.from({ length: 15 }, (_, i) => `<th class="c">R${i + 1}</th>`).join("")}</tr></thead><tbody>
      ${P.map(p => `<tr><td class="rowh"><span class="badge" style="border-left:4px solid ${posVar(p)}">${p}</span></td>${T.heat[p].map((v, i) => `<td class="c num" style="background:color-mix(in srgb, var(--series-1) ${Math.round(v / max * 70)}%, var(--surface-1));${v / max > .55 ? "color:#fff" : ""}" data-tip="<b>${p}, round ${i + 1}</b><br>${f1(v)} per draft">${v ? f1(v) : ""}</td>`).join("")}</tr>`).join("")}
      </tbody></table></div>
      <p class="note">ClickyDraft boards ${ys[0]}–2025 plus the ${CUR} Sleeper draft (10 teams through 2020, 12 since). Keepers count in the round they cost.</p></div>
    <div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>RBs vs. WRs in rounds 1–2</h2><p>Picks per draft</p></div>
        ${lines([{ key: "RB", values: T.years.map(y => y.rbEarly) }, { key: "WR", values: T.years.map(y => y.wrEarly) }, { key: "QB (rds 1–5)", values: T.years.map(y => y.qbEarly) }, { key: "TE (rds 1–5)", values: T.years.map(y => y.teEarly) }], ys.map(String), { highlight: "RB", yMin: 0, yFmt: v => v })}
        <div class="legend"><span><i style="background:var(--series-1)"></i>RB</span><span><i style="background:var(--muted-mark)"></i>WR, and QB / TE in rounds 1–5 (hover)</span></div></div>
      <div class="card"><div class="card-head"><h2>When each position goes first</h2><p>Overall pick of the first player taken</p></div>
        ${table([{ key: "year", label: "Year", align: "c" }, ...P.map(p => ({ key: p, label: "First " + p, fmt: y => y.first[p] ? "#" + y.first[p] : "—", sortVal: y => y.first[p] || 999, align: "r", num: true, ascFirst: true }))], T.years.slice().reverse(), { sort: "year" })}</div>
    </div>`;
  }

  function researchRbWrSection() {
    const R = X.research && X.research.rbwr; if (!R) return "";
    const f = sessionStorage.getItem("rbwrFmt") || "half";
    const names = { std: "Standard", half: "Half-PPR", ppr: "Full PPR" };
    const D = R.formats[f];
    setTimeout(() => document.querySelectorAll("#rbwrSeg button").forEach(b => b.addEventListener("click", () => { sessionStorage.setItem("rbwrFmt", b.dataset.f); const y = scrollY; route(); scrollTo(0, y); })));
    const half = R.formats.half.tiers;
    const flip = half.findIndex(x => x.gap < 0);
    return `<div class="card section"><div class="card-head"><h2>RB vs. WR by scoring format</h2><p>Average points per game by positional rank, ${R.years[0]}–${R.years[1]}</p>
        <div class="seg" role="group" id="rbwrSeg">${Object.keys(names).map(k => `<button data-f="${k}" class="${k === f ? "on" : ""}">${names[k]}${k === "half" ? " (ours)" : ""}</button>`).join("")}</div></div>
      <div class="grid g2">
        <div>${lines([{ key: "RB", values: D.curves.RB }, { key: "WR", values: D.curves.WR }], D.curves.RB.map((_, i) => "#" + (i + 1)), { width: halfW(), highlight: "RB", yMin: 0, yFmt: v => v })}
          <div class="legend"><span><i style="background:var(--series-1)"></i>RB</span><span><i style="background:var(--muted-mark)"></i>WR</span><span>x = rank at the position (1–72)</span></div></div>
        <div>${table([
          { key: "tier", label: "Tier", fmt: x => `${["RB", "WR"].join("/")}${x.tier} <span class="sub">(${(x.tier - 1) * 12 + 1}–${x.tier * 12})</span>`, align: "l", noSort: true },
          { key: "RB", label: "RB ppg", fmt: x => f2(x.RB), align: "r", num: true, noSort: true },
          { key: "WR", label: "WR ppg", fmt: x => f2(x.WR), align: "r", num: true, noSort: true },
          { key: "gap", label: "RB edge", fmt: x => sgn(x.gap, 2), align: "r", num: true, noSort: true },
        ], D.tiers)}</div>
      </div>
      <p class="note">In our half-PPR scoring, a top-12 RB outscores a top-12 WR by ${f1(half[0].gap)} points a game, the two are even in the second tier, and ${flip >= 0 ? `from the ${["first", "second", "third", "fourth", "fifth", "sixth"][flip]} tier down WRs score more` : "RBs keep the edge"}. So the RB premium is real but only at the very top: an elite back is worth a first-round pick, while depth is cheaper at WR. Full PPR erases even the top-tier edge; standard scoring widens it. Players ranked by season points in each format, then averaged per game played. Source: Sleeper season stats. From the RB vs. WR study in the league's Research folder, extended to ${R.years[0]}–${R.years[1]}.</p></div>`;
  }

  function r1Section() {
    const R = X.r1; if (!R) return "";
    const done = R.picks.filter(p => p.pov != null && !p.inProgress);
    const C = R.career.filter(c => c.n >= 3);
    const best = done.slice().sort((a, b) => b.pov - a.pov), hits = done.filter(p => p.hit === "hit").length, busts = done.filter(p => p.hit === "bust").length;
    const yrs = [...new Set(R.picks.map(p => p.year))].sort((a, b) => b - a);
    const ySel = +sessionStorage.getItem("r1Year") || yrs[1] || yrs[0];
    setTimeout(() => { const el = document.getElementById("r1Year"); el && el.addEventListener("change", () => { sessionStorage.setItem("r1Year", el.value); const y = scrollY; route(); scrollTo(0, y); }); });
    const ptip = p => `<b>${esc(p.player)}</b> (${esc(p.pos)}) · ${esc(p.mgr)} ${p.year}<br>Pick ${p.pick || "unknown"}${p.adp ? ` · ADP ${f1(p.adp)}` : " · no ADP"}<br>${f1(p.pts)} pts · finished ${posRk(p)}<br>Value ${f1(p.value)} vs ${f1(p.exp)} expected → ${sgn(p.pov)}`;
    const cols = all => [
      ...(all ? [{ key: "year", label: "Year", align: "c" }] : []),
      { key: "pick", label: "Pick", fmt: p => p.pick || "—", align: "c", num: true, ascFirst: true },
      { key: "player", label: "Player", fmt: p => `${esc(p.player)} <span class="badge">${esc(p.pos)}</span>` },
      { key: "mgr", label: "Manager", fmt: p => mlink(p.mgr) },
      { key: "adp", label: "ADP", fmt: p => f1(p.adp), align: "r", num: true, ascFirst: true },
      { key: "pts", label: "Pts", fmt: p => f1(p.pts), align: "r", num: true },
      { key: "posRank", label: "Finish", fmt: posRk, align: "r", ascFirst: true },
      { key: "pov", label: "vs ADP", fmt: p => sgn(p.pov), align: "r", num: true, title: "Value over replacement minus what players drafted around his ADP produced" },
      { key: "grade", label: "Grade", fmt: p => gradePill(p.grade), align: "c", sortVal: p => p.pov },
    ];
    return `<div class="grid g4">
      <div class="card tile"><div class="label">Best first-round drafter</div><div class="value">${esc(C[0].mgr)}</div><div class="detail">${sgn(C[0].avg, 1)} per pick over ${C[0].n} seasons · grade ${C[0].grade}</div></div>
      <div class="card tile"><div class="label">Best round-1 pick</div><div class="value">${esc(best[0].player)}</div><div class="detail">${esc(best[0].mgr)} ${best[0].year} · pick ${best[0].pick || "—"} · ${sgn(best[0].pov)}</div></div>
      <div class="card tile"><div class="label">Worst round-1 pick</div><div class="value">${esc(best[best.length - 1].player)}</div><div class="detail">${esc(best[best.length - 1].mgr)} ${best[best.length - 1].year} · pick ${best[best.length - 1].pick || "—"} · ${sgn(best[best.length - 1].pov)}</div></div>
      <div class="card tile"><div class="label">Hit rate</div><div class="value num">${pct(hits / done.length)}</div><div class="detail">${hits} of ${done.length} first-rounders finished as starters at their position · ${busts} busts</div></div>
    </div>
    <div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>First-round report card</h2><p>2015–${yrs[1] || LAST}, every manager's round-1 pick vs. ADP</p></div>
        ${table([
          { key: "grade", label: "Grade", fmt: c => gradePill(c.grade), align: "c", sortVal: c => c.z },
          { key: "mgr", label: "Manager", fmt: c => mlink(c.mgr) },
          { key: "n", label: "Picks", align: "r", num: true },
          { key: "avg", label: "Avg vs ADP", fmt: c => sgn(c.avg, 1), align: "r", num: true },
          { key: "hits", label: "Hit/bust", fmt: c => `${c.hits}/${c.busts}`, align: "r", num: true },
          { key: "avgPick", label: "Avg slot", fmt: c => f1(c.avgPick), align: "r", num: true },
          { key: "best", label: "Best", fmt: c => `${esc(c.best.player)} <span class="sub">'${String(c.best.year).slice(2)}</span>`, sortVal: c => c.best.pov },
          { key: "worst", label: "Worst", fmt: c => `${esc(c.worst.player)} <span class="sub">'${String(c.worst.year).slice(2)}</span>`, sortVal: c => -c.worst.pov },
        ], C, { sort: "grade" })}
        <p class="note">Grades are on a curve, after pulling small samples toward average (as if every manager had 5 extra average picks). Hit = top 12 at RB/WR or top 6 at QB/TE. Bust = outside the top 30 (RB/WR) or top 15 (QB/TE).</p></div>
      <div class="card"><div class="card-head"><h2>Points over ADP, per first-round pick</h2><p>Career average, shrunk for sample size</p></div>
        ${hbars(C.map(c => ({ label: c.mgr, value: c.adj, tip: `<b>${esc(c.mgr)}</b> · grade ${c.grade}<br>${sgn(c.avg, 1)} per pick raw, ${sgn(c.adj, 1)} adjusted<br>${c.hits} hits, ${c.busts} busts in ${c.n}<br>Best: ${esc(c.best.player)} ${c.best.year} (${sgn(c.best.pov)})<br>Worst: ${esc(c.worst.player)} ${c.worst.year} (${sgn(c.worst.pov)})` })), { diverging: true, sdec: 0 })}
        <div class="legend"><span><i style="background:var(--pos)"></i>Beat ADP</span><span><i style="background:var(--neg)"></i>Fell short</span></div></div>
    </div>
    <div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>Best first-round picks ever</h2></div>${table(cols(true), best.slice(0, 10), { sort: "pov" })}</div>
      <div class="card"><div class="card-head"><h2>Worst first-round picks ever</h2></div>${table(cols(true), best.slice(-10).reverse(), { sort: "pov", asc: true })}</div>
    </div>
    <div class="card section"><div class="card-head"><h2>First round by season</h2><div class="controls"><select id="r1Year" aria-label="Season">${yrs.map(y => `<option ${y === ySel ? "selected" : ""}>${y}</option>`).join("")}</select></div></div>
      ${hbars(R.picks.filter(p => p.year === ySel && p.pov != null).map(p => ({ label: p.player.length > 14 ? p.player.slice(0, 13) + "…" : p.player, value: p.pov, tip: ptip(p) })), { width: fullW(), diverging: true, sdec: 0 })}
      ${table(cols(false), R.picks.filter(p => p.year === ySel), { sort: "pick", asc: true })}
      <p class="note">Value = season points minus a replacement-level starter at the position (QB${R.repl.QB}, RB${R.repl.RB}, WR${R.repl.WR}, TE${R.repl.TE}), using league scoring: full PPR in 2015, half-PPR since. Expected = the average value of the players around his ADP (${R.window} spots either side, any position), so a pick is judged against what the market's alternatives produced. ADP: Fantasy Football Calculator 12-team (half-PPR from 2018; PPR and standard averaged for 2015–17); Sleeper for ${CUR}. Season stats: Sleeper. Pick order and every round for 2017–2025 come from the ClickyDraft boards. 2015–2016 only survive as NFL.com's round 1, and 2016's pick order wasn't saved. ${CUR} is through week ${S ? S.lastFinalWeek : "—"}.</p></div>`;
  }

  function keeperHistSection() {
    const K = X.keepers; if (!K || !K.list.length) return "";
    const yrs = [...new Set(K.list.map(k => k.year))];
    return `<div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>Keeper value, ${yrs[0]}–${yrs[yrs.length - 1]}</h2><p>Points over what the round you paid usually produces</p></div>
        ${hbars(K.byMgr.map(r => ({ label: r.mgr, value: r.pov, tip: `<b>${esc(r.mgr)}</b><br>${r.n} keepers · ${sgn(r.pov)} over their round<br>Avg ${sgn(r.surplus, 1)} rounds of discount vs ADP<br>Best: ${esc(r.best.player)} ${r.best.year}` })), { diverging: true, sdec: 0 })}
        <p class="note">A keeper's round expectation is the average value of players with an ADP at that slot. Keeping a stud in round 10 can be worth hundreds of points. ${CUR} keepers are through week ${S ? S.lastFinalWeek : "—"}.</p></div>
      <div class="card"><div class="card-head"><h2>Every keeper</h2><p>From the Keeper Eligibility sheet</p></div>
        <div class="table-wrap" style="max-height:520px">${table([
          { key: "year", label: "Year", align: "c" },
          { key: "mgr", label: "Manager", fmt: k => mlink(k.mgr) },
          { key: "player", label: "Player", fmt: k => `${esc(k.player)} <span class="badge">${esc(k.pos)}</span>` },
          { key: "round", label: "Cost", fmt: k => "R" + k.round, align: "r", num: true, ascFirst: true },
          { key: "adpRound", label: "ADP rd", fmt: k => k.adpRound ? "R" + k.adpRound : "undrafted", align: "r", num: true, ascFirst: true, title: "Round the market drafted him in that year" },
          { key: "surplus", label: "Rounds saved", fmt: k => sgn(k.surplus), align: "r", num: true },
          { key: "pts", label: "Pts", fmt: k => f1(k.pts), align: "r", num: true },
          { key: "pov", label: "vs round", fmt: k => sgn(k.pov), align: "r", num: true },
        ], K.list, { sort: "pov" })}</div>
        <p class="note">2023 and earlier keeper picks weren't recorded in the sheet.</p></div>
    </div>`;
  }

  function titlesSection() {
    const T = X.titles; if (!T) return "";
    const s = T.summary;
    return `<div class="card section"><div class="card-head"><h2>Where titles come from</h2><p>How each 2015–${LAST} champion was built</p></div>
      <div class="grid g4">
        <div class="tile"><div class="label">Top-3 in points</div><div class="value num">${s.top3pf}/${s.n}</div><div class="detail">${s.pf1} champion${s.pf1 === 1 ? "" : "s"} also led the league in scoring</div></div>
        <div class="tile"><div class="label">Had a bye</div><div class="value num">${s.top2seed}/${s.n}</div><div class="detail">The other ${s.seed3to6} won from seeds 3–6 · avg seed ${f1(s.avgSeed)}</div></div>
        <div class="tile"><div class="label">Round-1 pick beat ADP</div><div class="value num">${s.r1Good}/${s.r1Known}</div><div class="detail">A good first pick helps, but isn't required</div></div>
        <div class="tile"><div class="label">Lucky schedule</div><div class="value num">${s.luckPos}/${s.luckKnown}</div><div class="detail">Champions with more wins than all-play expected (${WEEKLY_YEARS[0]}+)</div></div>
      </div>
      ${table([
        { key: "year", label: "Year", fmt: t => `<a href="#/seasons/${t.year}">${t.year}</a>` },
        { key: "mgr", label: "Champion", fmt: t => mlink(t.mgr) + (t.shared ? ' <span class="sub">(shared)</span>' : "") },
        { key: "seed", label: "Seed", align: "r", num: true, ascFirst: true },
        { key: "w", label: "Record", fmt: t => rec(t.w, t.l), align: "r", num: true },
        { key: "pfRank", label: "PF rank", fmt: t => ord(t.pfRank), align: "r", ascFirst: true },
        { key: "movesRank", label: "Moves rank", fmt: t => ord(t.movesRank), align: "r", ascFirst: true, title: "1st = most adds/drops that season" },
        { key: "r1", label: "Round-1 pick", fmt: t => t.r1 ? `${esc(t.r1.player)} ${gradePill(t.r1.grade)}` : "—", sortVal: t => t.r1 && t.r1.pov },
        { key: "luck", label: "Luck", fmt: t => t.luck == null ? "—" : signed(t.luck, 1), align: "r", num: true, title: "Wins minus all-play expected wins" },
      ], T.list, { sort: "year" })}
      <p class="note">Before ${CUR} only the first round of each draft and season totals survive, so there's no record of which waiver adds or trades won a title. Scoring is the most common thread: ${s.top3pf} of ${s.n} champions were a top-3 offense. An average moves rank of ${f1(s.avgMovesRank)} (out of 10–12 teams) suggests champions are about as active as everyone else.</p></div>`;
  }

  function closeSection() {
    const C = X.close; if (!C) return "";
    const rows = Object.entries(C.byMgr).map(([m, v]) => ({ mgr: m, ...v, cp: v.cw + v.cl ? v.cw / (v.cw + v.cl) : null })).filter(r => r.cw + r.cl > 0);
    return `<div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>Close-game record</h2><p>Games decided by under ${C.threshold} points</p></div>
        ${hbars(rows.slice().sort((a, b) => b.cp - a.cp).map(r => ({ label: r.mgr, value: +((r.cp - .5) * 100).toFixed(1), tip: `<b>${esc(r.mgr)}</b><br>Close games ${r.cw}-${r.cl}<br>Blowouts (${C.blowout}+) ${r.bw}-${r.bl}` })), { diverging: true, sdec: 0 })}
        ${table([
          { key: "mgr", label: "Manager", fmt: r => mlink(r.mgr) },
          { key: "cp", label: "Close W-L", fmt: r => `${r.cw}-${r.cl}`, align: "r", num: true },
          { key: "bw", label: "Blowout W-L", fmt: r => `${r.bw}-${r.bl}`, align: "r", num: true, sortVal: r => r.bw - r.bl },
          { key: "n", label: "Games", align: "r", num: true },
        ], rows, { sort: "cp" })}
        <p class="note">Covers ${CUR} regular-season games (Sleeper) and every championship-bracket game since 2015, the games with opponent scores on record. Bars show close-game win % minus 50. Close games are mostly coin flips, so expect these to even out.</p></div>
      <div class="card"><div class="card-head"><h2>Nail-biters</h2><p>Closest results on record</p></div>
        ${table([
          { key: "year", label: "Year", fmt: g => `${g.year}${g.po ? ` <span class="sub">${esc(g.round || "")}</span>` : ` <span class="sub">wk ${g.week}</span>`}` },
          { key: "g", label: "Game", fmt: g => { const aw = g.ap > g.bp; return `<b>${esc(aw ? g.a : g.b)}</b> ${f2(Math.max(g.ap, g.bp))}–${f2(Math.min(g.ap, g.bp))} ${esc(aw ? g.b : g.a)}`; }, noSort: true },
          { key: "m", label: "Margin", fmt: g => f2(Math.abs(g.ap - g.bp)), sortVal: g => Math.abs(g.ap - g.bp), align: "r", num: true, ascFirst: true },
        ], C.closest, { sort: "m", asc: true })}</div>
    </div>`;
  }


  /** Manager filter for scatterplots with one dot per manager-season: the chosen manager's dots stay teal and get labeled, the rest go gray. */
  function mgrFilter(id, list) {
    const key = "flt_" + id, sel = list.includes(sessionStorage.getItem(key)) ? sessionStorage.getItem(key) : "";
    setTimeout(() => { const el = document.getElementById(id); el && el.addEventListener("change", () => { sessionStorage.setItem(key, el.value); const y = scrollY; route(); scrollTo(0, y); }); });
    return [`<div class="controls"><label class="sub" for="${id}">Manager</label><select id="${id}"><option value="">Everyone</option>${list.map(m => `<option ${m === sel ? "selected" : ""}>${esc(m)}</option>`).join("")}</select></div>`, sel];
  }
  const focusPts = (pts, sel) => {
    if (!sel) return pts;
    pts.forEach(p => { const on = p.mgr === sel; p.color = on ? "var(--series-1)" : "var(--muted-mark)"; p.label = on ? p.focusLabel : ""; });
    return pts.sort((a, b) => (a.mgr === sel) - (b.mgr === sel));
  };

  function regressionSection() {
    const R = X.regression; if (!R) return "";
    const [rf, rsel] = mgrFilter("regMgr", [...new Set(R.pairs.map(p => p.mgr))].sort());
    const pts = R.pairs.map(p => ({ mgr: p.mgr, focusLabel: `'${String(p.y).slice(2)}`, x: p.luck * 100, y: p.dWp * 100, label: Math.abs(p.luck) >= .15 || Math.abs(p.dWp) >= .35 ? `${p.mgr} '${String(p.y).slice(2)}` : "", tip: `<b>${esc(p.mgr)} ${p.y} → ${p.y + 1}</b><br>Win % ${pct(p.wp)} → ${pct(p.wpNext)}<br>Luck ${signed(p.luck * 100, 1)} pts of win % vs. points-based expectation` }));
    return `<div class="card section"><div class="card-head"><h2>Regression to the mean</h2><p>What carries over from one season to the next? ${R.n} manager-seasons, 2015–${LAST}</p>${rf}</div>
      <div class="grid g2">
        <div>
          <div class="grid g3">
            <div class="tile"><div class="label">Win % → next year</div><div class="value num">r = ${f2(R.rWp)}</div><div class="detail">Barely sticks</div></div>
            <div class="tile"><div class="label">Points → next year</div><div class="value num">r = ${f2(R.rPf)}</div><div class="detail">Rosters reset every year</div></div>
            <div class="tile"><div class="label">Luck → change</div><div class="value num">r = ${f2(R.rLuck)}</div><div class="detail">Lucky teams fall back</div></div>
          </div>
          <p>Teams that won 10+ points of win % more than their points deserved (${R.nLucky} of them) changed by <b>${signed(R.luckyNext * 100, 1)}</b> points of win % the next season. The ${R.nUnlucky} unluckiest changed by <b>${signed(R.unluckyNext * 100, 1)}</b>.</p>
          <p class="note">Luck here = actual win % minus the win % expected from points for and against (a Pythagorean formula with exponent ${R.k}, fitted to league history). r is the correlation (−1 to 1). With 10–12 teams and a yearly redraft, very little of one season predicts the next, so a big season is mostly worth enjoying while it lasts.</p>
        </div>
        <div>${scatter(focusPts(pts, rsel), { xLabel: "Luck this season (win % pts)", yLabel: "Change in win % next season", xFmt: v => v.toFixed(0), yFmt: v => v.toFixed(0), refX: 0, refY: 0, trend: true,
          quads: ["Unlucky, then improved", "Lucky, kept rising", "Unlucky, got worse", "Lucky, then fell back"] })}</div>
      </div></div>`;
  }

  function clutchSection() {
    const C = X.clutch; if (!C || !C.length) return "";
    return `<div class="card section"><div class="card-head"><h2>Playoff clutch</h2><p>Playoff scoring vs. your own regular-season average, 2015–${LAST}</p></div>
      <div class="grid g2">
        <div>${hbars(C.map(c => ({ label: c.mgr, value: c.index, tip: `<b>${esc(c.mgr)}</b><br>${c.n} playoff games · ${c.w}-${c.l}<br>${signed(c.index, 1)}% vs. own regular-season average (${signed(c.avgDiff, 1)} pts/game)<br>Best: ${c.best.year} ${esc(c.best.round)} ${f2(c.best.pts)}<br>Worst: ${c.worst.year} ${esc(c.worst.round)} ${f2(c.worst.pts)}` })), { diverging: true, sdec: 1 })}</div>
        <div>${table([
          { key: "mgr", label: "Manager", fmt: c => mlink(c.mgr) },
          { key: "index", label: "Clutch %", fmt: c => signed(c.index, 1) + "%", align: "r", num: true },
          { key: "avgDiff", label: "Pts/game vs avg", fmt: c => signed(c.avgDiff, 1), align: "r", num: true },
          { key: "w", label: "Playoff W-L", fmt: c => `${c.w}-${c.l}`, align: "r", num: true },
          { key: "n", label: "Games", align: "r", num: true },
        ], C, { sort: "index" })}</div>
      </div>
      <p class="note">Each championship-bracket game (including 3rd and 5th place games) is compared with that manager's regular-season points per game that year. Samples are small, so treat a few points either way as noise.</p></div>`;
  }

  function schedSwapSection() {
    const SW = X.schedSwap; if (!SW) return "";
    const o = SW.order;
    const best = o.map(a => { const r = o.map(b => ({ b, rec: SW.grid[`${a}|${b}`] })); const act = SW.grid[`${a}|${a}`]; return { a, act, best: r.reduce((x, y) => y.rec[0] > x.rec[0] ? y : x), worst: r.reduce((x, y) => y.rec[0] < x.rec[0] ? y : x) }; });
    return `<div class="card section"><div class="card-head"><h2>Schedule swap</h2><p>Each row's record if they had played the column manager's schedule · weeks 1–${SW.weeks}</p></div>
      <div class="table-wrap"><table class="heat"><thead><tr><th class="rowh">Team ↓ / schedule →</th>${o.map(b => `<th class="c">${esc(b)}</th>`).join("")}</tr></thead><tbody>
      ${o.map(a => { const act = SW.grid[`${a}|${a}`]; return `<tr><th class="rowh">${mlink(a)}</th>${o.map(b => { const [w, l, t] = SW.grid[`${a}|${b}`]; const d = w - act[0]; const c = divColor(.5 + d / 10); return `<td class="cell ${a === b ? "self" : ""}" style="${a === b ? "" : `background:${c.bg};color:${c.fg}`}" data-tip="<b>${esc(a)}</b> with ${esc(b)}'s schedule<br>${rec(w, l, t)} (actual ${rec(act[0], act[1], act[2])})">${rec(w, l, t)}</td>`; }).join("")}</tr>`; }).join("")}
      </tbody></table></div>
      <div class="legend"><span><i style="background:var(--neg)"></i>Worse than actual</span><span><i style="background:var(--mid);border:1px solid var(--border)"></i>Same</span><span><i style="background:var(--pos)"></i>Better than actual</span></div>
      <div class="callouts">${best.slice().sort((x, y) => (y.best.rec[0] - y.act[0]) - (x.best.rec[0] - x.act[0])).slice(0, 3).map(r => `<div class="callout"><b>${mlink(r.a)}</b> (${rec(r.act[0], r.act[1])}) would be ${rec(r.best.rec[0], r.best.rec[1])} with ${esc(r.best.b)}'s schedule</div>`).join("")}</div>
      <p class="note">The diagonal is each team's actual record. When the swapped schedule had you playing yourself, that week is skipped (it was really a game against the schedule's owner), so a few records cover one fewer game.</p></div>`;
  }

  function movesSection() {
    const WV = X.waivers, TR = X.trades; if (!WV) return "";
    const bm = Object.entries(WV.byMgr).map(([m, v]) => ({ mgr: m, ...v })).sort((a, b) => b.pts - a.pts);
    return `<div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>Waiver-wire hits</h2><p>Points the pickup scored in your starting lineup after you added him</p></div>
        ${table([
          { key: "player", label: "Player", fmt: a => `${esc(a.player)} <span class="badge">${esc(a.pos || "")}</span>` },
          { key: "mgr", label: "Added by", fmt: a => mlink(a.mgr) },
          { key: "week", label: "Wk", align: "r", num: true, ascFirst: true },
          { key: "starts", label: "Starts", align: "r", num: true },
          { key: "started", label: "Pts started", fmt: a => f1(a.started), align: "r", num: true },
        ], WV.top, { sort: "started" })}</div>
      <div class="card"><div class="card-head"><h2>Waiver points by manager</h2><p>Started points from all pickups · through week ${WV.through}</p></div>
        ${hbars(bm.map(r => ({ label: r.mgr, value: r.pts, tip: `<b>${esc(r.mgr)}</b><br>${r.adds} pickups · ${f1(r.pts)} pts started<br>${r.hits} pickup${r.hits === 1 ? "" : "s"} with ${WV.hit}+ started pts` })), { fmt: f0 })}
        ${TR && TR.length ? `<h3 style="margin-top:1rem">Trade winners</h3>${TR.map(t => { const s = t.sides.slice().sort((a, b) => b.pts - a.pts); return `<div class="callout"><b>Week ${t.week}:</b> ${s.map(x => `${mlink(x.mgr)} got ${x.got.map(g => `${esc(g.player)} (${f0(g.pts)})`).join(", ")} = <b>${f1(x.pts)}</b> started pts`).join(" · ")}${s[0].pts > s[1].pts ? ` → <b>${esc(s[0].mgr)}</b> leads by ${f1(s[0].pts - s[1].pts)}` : ""}</div>`; }).join("")}
          <p class="note">Trade value = points the incoming players scored in the receiving team's starting lineup from the trade week on. It ignores what a player did for depth or on bye weeks.</p>` : ""}</div>
    </div>`;
  }

  function weeklyBoardSection() {
    const WB = X.weekly; if (!WB) return "";
    const rows = Object.entries(WB.byMgr).map(([m, v]) => ({ mgr: m, ...v, ab: v.above / v.weeks })).filter(r => r.weeks >= 14);
    return `<div class="grid g2 section">
      <div class="card"><div class="card-head"><h2>Weekly high and low scores</h2><p>${WB.years[0]}–${WB.years[WB.years.length - 1]}, regular season</p></div>
        ${table([
          { key: "mgr", label: "Manager", fmt: r => mlink(r.mgr) },
          { key: "high", label: "Top score", align: "r", num: true, title: "Weeks with the league's highest score" },
          { key: "low", label: "Low score", align: "r", num: true, title: "Weeks with the league's lowest score" },
          { key: "ab", label: "Above median", fmt: r => pct(r.ab), align: "r", num: true },
          { key: "weeks", label: "Weeks", align: "r", num: true },
        ], rows, { sort: "high" })}</div>
      <div class="card"><div class="card-head"><h2>Wrong-side results</h2><p>Same span</p></div>
        <h3>Most points in a loss</h3>${table([{ key: "mgr", label: "Manager", fmt: w => mlink(w.mgr) }, { key: "year", label: "Year" }, { key: "week", label: "Wk", align: "r" }, { key: "pts", label: "Pts", fmt: w => f2(w.pts), align: "r", num: true }], WB.highLoss.slice(0, 5), { sort: "pts" })}
        <h3 style="margin-top:1rem">Fewest points in a win</h3>${table([{ key: "mgr", label: "Manager", fmt: w => mlink(w.mgr) }, { key: "year", label: "Year" }, { key: "week", label: "Wk", align: "r" }, { key: "pts", label: "Pts", fmt: w => f2(w.pts), align: "r", num: true }], WB.lowWin.slice(0, 5), { sort: "pts", asc: true })}</div>
    </div>`;
  }

  function rivalrySection() {
    const RV = X.rivalries; if (!RV) return "";
    const card = p => { const lead = p.w > p.l ? p.a : p.w < p.l ? p.b : null; const hi = Math.max(p.w, p.l), lo = Math.min(p.w, p.l);
      return `<div class="rival"><div class="names">${mlink(p.a)} <span class="sub">vs</span> ${mlink(p.b)}</div><div class="score num">${lead ? `${esc(lead)} leads ${hi}-${lo}` : `Tied ${p.w}-${p.l}`}</div><div class="sub">${p.n} regular-season games${p.pw + p.pl ? ` · playoffs ${esc(p.a)} ${p.pw}-${p.pl}` : ""}</div></div>`; };
    const grp = (t, sub, list) => `<div class="card"><div class="card-head"><h2>${t}</h2><p>${sub}</p></div><div class="rivals">${list.map(card).join("")}</div></div>`;
    return `<div class="grid g2 section">
      ${grp("Most-played rivalries", "Most regular-season meetings", RV.mostPlayed)}
      ${grp("Most lopsided", "8+ meetings, furthest from even", RV.lopsided)}
      ${grp("Dead even", "8+ meetings, closest to .500", RV.even)}
      ${grp("Playoff rivalries", "Most championship-bracket meetings", RV.playoff)}
    </div>`;
  }


  /** Plain-language draft habits for a manager vs. the league. Each tag carries its numbers as a tooltip. */
  function habitTags(hb, hl) {
    const tags = [], n = hb.drafts;
    const timing = (key, pos) => {
      const v = hb[key], d = v != null ? v - hl[key] : null;
      const tip = v != null ? `First ${pos} taken in round ${f1(v)} on average<br>League: round ${f1(hl[key])} · ${n} drafts` : `No ${pos} drafted in ${n} drafts`;
      if (v == null) tags.push({ label: `Never drafts a ${pos === "DEF" ? "defense" : pos === "K" ? "kicker" : pos}`, tip });
      else if (d >= 1.5) tags.push({ label: `Late ${pos}`, tip });
      else if (d <= -1.5) tags.push({ label: `Early ${pos}`, tip });
      else tags.push({ label: `${pos} on schedule`, tip, plain: true });
    };
    timing("firstQB", "QB"); timing("firstTE", "TE");
    const st_ = (pos, word) => {
      const c = hb["n" + pos] || 0, tip = `${f1(c)} ${word}s per draft · league ${f1(hl["n" + pos])}<br>${hb["first" + pos] ? `First one in round ${f1(hb["first" + pos])} on average` : `None drafted in ${n} drafts`}`;
      if (!hb["first" + pos]) tags.push({ label: `Streams ${word}s`, tip: tip + "<br>Picks one up after the draft" });
      else if (c < 0.6) tags.push({ label: `Usually streams ${word}s`, tip });
      else if (hb["first" + pos] - hl["first" + pos] <= -1.5) tags.push({ label: `Early ${word}`, tip });
      else tags.push({ label: `Drafts a ${word}`, tip, plain: true });
    };
    st_("K", "kicker"); st_("DEF", "defense");
    const tip = `Rounds 1–5, per draft: ${f1(hb.rbEarly)} RBs (league ${f1(hl.rbEarly)}) and ${f1(hb.wrEarly)} WRs (league ${f1(hl.wrEarly)})`;
    const dr = hb.rbEarly - hl.rbEarly, dw = hb.wrEarly - hl.wrEarly;
    tags.push(dr >= .4 && dr >= dw ? { label: "RB-heavy start", tip } : dw >= .4 ? { label: "WR-heavy start", tip } : { label: "Balanced start", tip, plain: true });
    const skill = ["RB", "WR"].map(pp => hb["n" + pp] - hl["n" + pp]).reduce((a, b) => a + b, 0);
    if (skill >= 1) tags.push({ label: "Stacks RB/WR depth", tip: `${f1(hb.nRB + hb.nWR)} RBs + WRs per draft · league ${f1(hl.nRB + hl.nWR)}` });
    return tags;
  }

  function mgrExtras(k) {
    const lg = X.legacy && X.legacy.rows.find(r => r.mgr === k);
    const c1 = X.r1 && X.r1.career.find(c => c.mgr === k);
    const cl = X.clutch && X.clutch.find(c => c.mgr === k);
    const cg = X.close && X.close.byMgr[k];
    const picks = X.r1 ? X.r1.picks.filter(p => p.mgr === k).sort((a, b) => b.year - a.year) : [];
    const mix = (X.tendencies && X.tendencies.r1Mix[k]) || {};
    const lgMix = {}; (X.r1 ? X.r1.picks : []).forEach(p => lgMix[p.pos] = (lgMix[p.pos] || 0) + 1);
    const nLg = Object.values(lgMix).reduce((a, b) => a + b, 0), nMe = Object.values(mix).reduce((a, b) => a + b, 0);
    const full = X.tendencies && X.tendencies.full2026[k];
    const first = X.tendencies && X.tendencies.firstPos2026[k];
    const kp = X.keepers ? X.keepers.list.filter(x => x.mgr === k) : [];
    const wb = X.weekly && X.weekly.byMgr[k];
    const n = X.legacy ? X.legacy.rows.length : 0;
    const fd = X.drafts && X.drafts.career.find(c => c.mgr === k && c.drafts >= 3);
    const dy = X.drafts ? [Math.min(...Object.keys(X.drafts.years)), Math.max(...Object.keys(X.drafts.years))] : [];
    const hb = X.habits && X.habits.byMgr[k], hl = X.habits && X.habits.league;
    const vs = (key, lo) => `${f1(hb[key])} <span class="sub">(league ${f1(hl[key])})</span>`;
    const sg = X.drafts ? X.drafts.seasons.filter(r => r.mgr === k).sort((a, b) => b.year - a.year) : [];
    return `<div class="grid g4 section">
      ${lg ? `<div class="card tile"><div class="label">Legacy score</div><div class="value num">${f0(lg.total)}</div><div class="detail">#${lg.totalRank} of ${n} all-time · ${f1(lg.avg)} per season (#${lg.avgRank})</div></div>` : ""}
      ${fd ? `<div class="card tile"><div class="label">Drafting, ${dy[0]}–${dy[1]}</div><div class="value">${gradePill(fd.grade)}</div><div class="detail">${sgn(fd.perDraft)} pts vs ADP per draft${c1 ? ` · first round alone: ${c1.grade}` : ""}</div></div>`
        : c1 ? `<div class="card tile"><div class="label">First-round drafting</div><div class="value">${gradePill(c1.grade)}</div><div class="detail">${sgn(c1.avg, 1)} pts vs ADP per pick · ${c1.hits} hits, ${c1.busts} busts</div></div>` : ""}
      ${cl ? `<div class="card tile"><div class="label">Playoff clutch</div><div class="value num">${signed(cl.index, 1)}%</div><div class="detail">vs. own regular-season scoring · ${cl.n} games</div></div>` : ""}
      ${cg ? `<div class="card tile"><div class="label">Close games</div><div class="value num">${cg.cw}-${cg.cl}</div><div class="detail">Decided by &lt;${X.close.threshold} pts${wb ? ` · ${wb.high} weekly high scores, ${wb.low} lows (${X.weekly.years[0]}+)` : ""}</div></div>` : ""}
    </div>
    <div class="grid g2 section">
      ${lg ? `<div class="card"><div class="card-head"><h2>Legacy by season</h2><p>Points earned each year · <a href="#/managers">how it's scored</a></p></div>
        ${stackbars(lg.seasons.slice().reverse().map(s => ({ label: String(s.year) + (s.inProgress ? "*" : ""), value: s.score, parts: s, tip: `<b>${s.year}${s.inProgress ? " (in progress)" : ""}</b> · ${f1(s.score)}<br>${LEG_KEYS.map(([kk, nn]) => `${nn}: ${f1(s[kk] || 0)}`).join("<br>")}${s.last ? `<br>Last place: ${f1(s.last)}` : ""}` })), LEG_KEYS)}${legLegend()}</div>` : ""}
      <div class="card"><div class="card-head"><h2>Draft tendencies</h2><p>${hb ? `${hb.drafts} full drafts, ${X.habits.years[0]}–${X.habits.years[X.habits.years.length - 1]} · hover a label for the numbers` : `First-round picks, 2015–${CUR}`}</p></div>
        ${hb ? `<div class="pill-row">${habitTags(hb, hl).map(g => `<span class="badge tag${g.plain ? " plain" : ""}" data-tip="${g.tip}">${g.label}</span>`).join("")}</div>
        <h3 style="margin-top:1rem">Players per draft, vs. the league</h3>
        ${hbars(["QB", "RB", "WR", "TE", "K", "DEF"].map(pp => ({ label: `${pp} · ${f1(hb["n" + pp])}`, value: +(hb["n" + pp] - hl["n" + pp]).toFixed(1), tip: `<b>${pp}</b><br>${f1(hb["n" + pp])} per draft · league ${f1(hl["n" + pp])}` })), { diverging: true, fmt: v => sgn(v, 1), sdec: 1 })}
        <p class="note">Bars show how many more (teal) or fewer (orange) players ${esc(k)} takes at each position than the league average, per 15-round draft. Keepers count as picks.</p>` : ""}
        ${sg.length ? `<p><b>Draft grade by season:</b> ${sg.map(r => `<a href="#/draft/${r.year}">${r.year}</a> ${gradePill(r.grade)}`).join(" ")}</p>` : ""}
        <h3 style="margin-top:1rem">First-round picks</h3>
        ${table([
          { key: "year", label: "Year", align: "c" },
          { key: "pick", label: "Pick", fmt: p => p.pick || "—", align: "c", num: true },
          { key: "player", label: "Player", fmt: p => `${esc(p.player)} <span class="badge">${esc(p.pos)}</span>` },
          { key: "posRank", label: "Finish", fmt: posRk, align: "r", ascFirst: true },
          { key: "pov", label: "vs ADP", fmt: p => sgn(p.pov), align: "r", num: true },
          { key: "grade", label: "Grade", fmt: p => gradePill(p.grade), align: "c", sortVal: p => p.pov },
        ], picks, { sort: "year" })}
        ${kp.length ? `<h3 style="margin-top:1rem">Keepers</h3><div class="pill-row">${kp.map(x => `<span class="badge">${x.year}: ${esc(x.player)} (R${x.round}) ${sgn(x.pov)}</span>`).join("")}</div>` : ""}
        <p class="note">Grades and "vs ADP" are explained on the <a href="#/retro">Draft Retro</a> page.</p></div>
    </div>`;
  }

  // ---------- router ----------
  function route() {
    const [, page = "", arg = ""] = (location.hash || "#/").split("/");
    const map = { "": pageHome, season: pageSeason, seasons: pageSeasons, managers: arg ? pageManager : pageManagers, h2h: pageH2H, records: pageRecords, analytics: pageAnalytics, draft: pageDraft, retro: pageRetro };
    const fn = map[page] || pageHome;
    app.innerHTML = fn(decodeURIComponent(arg));
    document.querySelectorAll("#tabs a").forEach(a => a.classList.toggle("active", a.getAttribute("href") === "#/" + page));
    const ms = document.getElementById("mgrSel"); ms && ms.addEventListener("change", () => location.hash = "#/managers/" + ms.value);
    tip.classList.remove("show");
  }
  addEventListener("hashchange", () => { route(); scrollTo(0, 0); });
  let rz; let lastW = innerWidth;
  addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { if (Math.abs(innerWidth - lastW) > 40) { lastW = innerWidth; const y = scrollY; route(); scrollTo(0, y); } }, 200); });

  // theme toggle (persists); OS preference is the default
  const saved = localStorage.getItem("theme"); if (saved) document.documentElement.dataset.theme = saved;
  // same "theme" key and ☾/☀ button as matt-albar.github.io, so the choice carries between the sites
  const tbtn = document.getElementById("themeToggle");
  const isDark = () => document.documentElement.dataset.theme === "dark" || (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches);
  const tlabel = () => { const d = isDark(); tbtn.textContent = d ? "☀" : "☾"; tbtn.setAttribute("aria-label", d ? "Switch to light mode" : "Switch to dark mode"); };
  tlabel();
  tbtn.addEventListener("click", () => {
    document.documentElement.dataset.theme = isDark() ? "light" : "dark";
    localStorage.setItem("theme", document.documentElement.dataset.theme); tlabel(); route();
  });
  document.getElementById("footNote").innerHTML = `Data updated ${esc(L.league.updated)} · ${esc(L.league.format)} · ${L.notes.map(esc).join(" ")}`;
  route();
})();
