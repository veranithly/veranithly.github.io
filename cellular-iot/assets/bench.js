// Bench selector + charts. No dependency: the charts are drawn as inline SVG.
// GoatCounter events (no-op when the counter is not loaded: drafts, local preview, blockers)
function gcEvent(name) { try { if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: name, title: name, event: true }); } catch (e) {} }
(function () {
  const SVGNS = "http://www.w3.org/2000/svg";
  const el = (name, attrs, parent) => {
    const n = document.createElementNS(SVGNS, name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };
  let tip;
  function showTip(evt, html) {
    if (!tip) { tip = document.createElement("div"); tip.className = "tip"; document.body.appendChild(tip); }
    tip.innerHTML = html; tip.style.display = "block";
    const x = Math.min(evt.clientX + 12, window.innerWidth - tip.offsetWidth - 8);
    const y = evt.clientY + 12 + tip.offsetHeight > window.innerHeight - 8 ? Math.max(evt.clientY - tip.offsetHeight - 12, 8) : evt.clientY + 12;
    tip.style.left = Math.max(x, 8) + "px"; tip.style.top = y + "px";
  }
  function hideTip() { if (tip) tip.style.display = "none"; }
  // On a phone there is no "mouse leaves the chart": a tap outside the chart, or scrolling, closes the tooltip.
  function hideAllTips() { hideTip(); document.querySelectorAll("figure.chart .cross").forEach(c => c.setAttribute("visibility", "hidden")); }
  const outside = e => { if (!e.target.closest || !e.target.closest("figure.chart svg")) hideAllTips(); };
  document.addEventListener("pointerdown", outside, { passive: true });
  document.addEventListener("touchstart", outside, { passive: true });   // older iOS Safari
  window.addEventListener("touchmove", hideAllTips, { passive: true });
  window.addEventListener("scroll", hideAllTips, { passive: true });

  // Horizontal stacked bars: one bar per module, one segment per step, sorted by total.
  function stacked(fig, data) {
    const body = fig.querySelector(".chart-body");
    body.innerHTML = "";
    const steps = data.steps;
    const legend = document.createElement("ul");
    legend.className = "legend";
    steps.forEach((s, i) => {
      const li = document.createElement("li");
      li.innerHTML = `<i style="background:var(--s${i + 1})"></i>${s.label}`;
      legend.appendChild(li);
    });
    body.appendChild(legend);

    const mods = data.modules.map(m => ({ m, total: steps.reduce((a, s) => a + (m.steps[s.key] || 0), 0) }))
      .sort((a, b) => a.total - b.total);
    const max = Math.max(...mods.map(x => x.total));
    const W = Math.max(body.clientWidth || 700, 300), totalW = 56;
    // label column as wide as the longest module name (measured), so that nothing is cut on a phone
    const probe = el("svg", { width: 0, height: 0, style: "position:absolute" }, body), pt = el("text", { class: "label" }, probe);
    const labelW = Math.ceil(Math.max(...mods.map(x => { pt.textContent = x.m.name; return pt.getComputedTextLength(); }))) + 14;
    body.removeChild(probe);
    const barH = 22, gap = 14, top = 4;
    const plotW = W - labelW - totalW;
    const H = top + mods.length * (barH + gap) + 18;
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img",
      "aria-label": fig.querySelector("figcaption").textContent }, body);
    const scale = v => (v / max) * plotW;
    const tick = (max > 200 ? 50 : max > 80 ? 20 : 10) * (plotW < 260 ? 2 : 1);   // fewer ticks on a phone
    for (let t = 0; t <= max; t += tick) {
      const x = labelW + scale(t);
      el("line", { x1: x, x2: x, y1: top - 2, y2: H - 16, class: "grid" }, svg);
      el("text", { x, y: H - 2, "text-anchor": "middle" }, svg).textContent = t;
    }
    mods.forEach((x, row) => {
      const y = top + row * (barH + gap);
      el("text", { x: labelW - 8, y: y + barH / 2 + 4, "text-anchor": "end", class: "label" }, svg).textContent = x.m.name;
      let acc = 0;
      steps.forEach((s, i) => {
        const v = x.m.steps[s.key] || 0;
        if (v <= 0) return;
        const x0 = labelW + scale(acc), w = Math.max(scale(v) - 2, 0.5);
        const r = el("rect", { x: x0, y, width: w, height: barH, rx: 2, fill: `var(--s${i + 1})` }, svg);
        const pct = Math.round((v / x.total) * 100);
        const show = e => showTip(e, `<b>${x.m.name}</b><br>${s.label}: ${v.toFixed(1)} µAh (${pct} %)`);
        r.addEventListener("mousemove", show); r.addEventListener("click", show);   // click = tap on a phone
        r.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") hideTip(); });
        acc += v;
      });
      el("text", { x: labelW + scale(x.total) + 6, y: y + barH / 2 + 4, class: "total" }, svg).textContent = x.total.toFixed(0);
    });
  }


  // Typical cycle, one small chart per module on the same scales: current per 10 ms
  // (log scale), steps on top, estimated RRC state as a band under them.
  const fmtA = ua => ua >= 1e6 ? +(ua / 1e6).toFixed(1) + " A"
    : ua >= 1000 ? +(ua / 1000).toFixed(ua >= 10000 ? 0 : 1) + " mA" : Math.round(ua) + " µA";
  function cycleChart(fig, data) {
    const body = fig.querySelector(".chart-body");
    body.innerHTML = "";
    const mods = data.modules.filter(m => m.trace);
    if (!mods.length) { fig.hidden = true; return; }
    const W = Math.max(body.clientWidth || 700, 300), left = 46, right = 8;
    const plotW = W - left - right, stepH = 16, rrcH = 16, plotH = W < 500 ? 90 : 110, gapB = 18;
    const H = stepH + rrcH + 4 + plotH + gapB;
    const lo = 1, hi = 6;                        // 10 µA .. 1 A, log10(µA)
    const dur = Math.max(...mods.map(m => m.trace.duration_s));
    const X = s => left + (s / dur) * plotW;
    const Y = ua => { const v = Math.log10(Math.max(ua, 10)); return stepH + rrcH + 4 + plotH * (1 - (Math.min(v, hi) - lo) / (hi - lo)); };
    mods.forEach(m => {
      const tr = m.trace;
      const wrap = document.createElement("div");
      wrap.className = "cycle-row";
      wrap.innerHTML = `<div class="cycle-name"><b>${m.name}</b> <span class="muted">${m.vendor || m.tech || ""}</span></div>`;
      body.appendChild(wrap);
      const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Typical cycle of " + m.name }, wrap);
      // steps
      tr.steps.forEach((s, i) => {
        if (s.t1 - s.t0 < 0.02) return;
        el("rect", { x: X(s.t0), y: 0, width: Math.max(X(s.t1) - X(s.t0) - 1, 0.5), height: stepH, class: "step-band" }, svg);
        const label = (data.step_labels && data.step_labels[s.name]) || s.name;
        if (X(s.t1) - X(s.t0) > label.length * 6 + 6)
          el("text", { x: X(s.t0) + 4, y: 12, class: "step-label" }, svg).textContent = label;
      });
      // RRC
      (tr.rrc || []).forEach(r => {
        const w = X(r.t1) - X(r.t0);
        el("rect", { x: X(r.t0), y: stepH + 2, width: Math.max(w - 1, 0.5), height: rrcH, rx: 2, class: "rrc-" + r.state }, svg);
        const name = r.label || (r.state === "connected" ? "RRC connected" : "RRC idle");
        const long = name + " " + (r.t1 - r.t0).toFixed(1) + " s · " + fmtA(r.avg_ua);
        const txt = w > long.length * 5.6 + 8 ? long : name;
        if (w > txt.length * 5.6 + 8)
          el("text", { x: X(r.t0) + 4, y: stepH + 14, class: "rrc-label rrc-label-" + r.state }, svg).textContent = txt;
      });
      // grid
      [10, 100, 1000, 10000, 100000, 1000000].forEach(v => {
        el("line", { x1: left, x2: W - right, y1: Y(v), y2: Y(v), class: "grid" }, svg);
        el("text", { x: left - 6, y: Y(v) + 4, "text-anchor": "end", class: "axis" }, svg).textContent = (v === 10 ? "≤" : "") + fmtA(v).replace(" ", "\u202f");
      });
      for (let s = 0; s <= dur + 1e-6; s += dur > 40 ? 10 : 5)
        el("text", { x: X(s), y: H - 4, "text-anchor": s >= dur ? "end" : "middle", class: "axis" }, svg).textContent = s + " s";
      // trace: 10 ms mean
      let d = "";
      tr.mean_ua.forEach((v, i) => {
        if (v == null) return;
        d += (d ? "L" : "M") + X(i * tr.bin_ms / 1000).toFixed(1) + " " + Y(v).toFixed(1);
      });
      el("path", { d, class: "trace" }, svg);
      // hover
      const cross = el("line", { y1: stepH, y2: H - gapB, class: "cross", visibility: "hidden" }, svg);
      const hit = el("rect", { x: left, y: 0, width: plotW, height: H - gapB, fill: "transparent" }, svg);
      const onMove = e => {
        const box = svg.getBoundingClientRect();
        const s = ((e.clientX - box.left) * (W / box.width) - left) / plotW * dur;
        const i = Math.round(s * 1000 / tr.bin_ms);
        if (i < 0 || i >= tr.mean_ua.length) return;
        cross.setAttribute("x1", X(s)); cross.setAttribute("x2", X(s)); cross.setAttribute("visibility", "visible");
        const st = tr.steps.find(x => s >= x.t0 && s < x.t1);
        const rr = (tr.rrc || []).find(x => s >= x.t0 && s < x.t1);
        const v = tr.mean_ua[i];
        showTip(e, `<b>${m.name}</b> · ${s.toFixed(2)} s<br>${v == null ? "-" : fmtA(v)} (10 ms mean)` +
          (st ? `<br>${(data.step_labels && data.step_labels[st.name]) || st.name}` : "") +
          (rr ? `<br>${rr.label || "RRC " + rr.state} (estimated)` : ""));
      };
      hit.addEventListener("mousemove", onMove); hit.addEventListener("click", onMove);   // click = tap on a phone
    hit.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") { hideTip(); cross.setAttribute("visibility", "hidden"); } });
    });
  }


  // Battery life vs reporting interval, one curve per run (solid: ON/OFF, dashed: stays registered).
  // Same model as the bench's report: per day, n reports + sleep current between them
  // (+ one periodic TAU per T3412 when registered), on a stated reference cell.
  const CELL = { mah: 2600, usable: 0.85, selfdis: 0.01, cap_y: 20 };
  let IV_MIN = 1800, IV_MAX = 86400;
  function avgUa(L, strat, iv) {
    const n = 86400 / iv;
    let q = n * L.q_report_uah + L.i_sleep_ua * Math.max(iv - L.t_active_s, 0) / 3600 * n;
    if (strat !== "power_off" && L.t3412_s) q += n * Math.floor(iv / (L.t3412_s || 43200)) * L.q_report_uah;
    return q / 24;
  }
  const lifeY = ua => CELL.mah * 1000 * CELL.usable / (ua + CELL.selfdis * CELL.mah * 1000 / 8760) / 8760;
  const fmtIv = s => s < 3600 ? Math.round(s / 60) + " min" : s < 86399 ? +(s / 3600).toFixed(s < 36000 ? 1 : 0) + " h" : "24 h";
  const fmtLife = y => y >= 1 ? y.toFixed(1) + " years" : Math.round(y * 365) + " days";
  function lifeChart(fig, data) {
    const body = fig.querySelector(".chart-body");
    body.innerHTML = "";
    const runs = data.modules.filter(m => m.life);
    if (!runs.length) { fig.hidden = true; return; }
    const AX = Object.assign({ min_s: 1800, max_s: 86400, ticks: [1800, 3600, 7200, 14400, 43200, 86400],
      label: "Reporting interval (log scale)", tip: "One report every", solid_only: false }, data.life_axis || {});
    IV_MIN = AX.min_s; IV_MAX = AX.max_s;
    const dash = m => !AX.solid_only && m.strategy !== "power_off";
    const W = Math.max(body.clientWidth || 700, 300), H = W < 500 ? 260 : 340, L = 52, R = 52, T = 10, B = 40;
    const mods = [...new Set(runs.map(m => m.module))];
    const col = m => "var(--m" + (mods.indexOf(m) % 9 + 1) + ")";   // module palette, apart from the step colours
    const X = iv => L + Math.log(iv / IV_MIN) / Math.log(IV_MAX / IV_MIN) * (W - L - R);
    // y: battery life on the reference cell, log scale, best at the top; right axis: the module current behind it
    const lifes = runs.flatMap(m => [IV_MIN, IV_MAX].map(iv => lifeY(avgUa(m.life, m.strategy, iv))));
    const ylo = Math.log10(Math.min(...lifes) / 1.25), yhi = Math.log10(Math.max(...lifes) * 1.15);
    const Yy = y => T + (1 - (Math.log10(y) - ylo) / (yhi - ylo)) * (H - T - B);
    const Y = ua => Yy(lifeY(ua));
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Battery life and average current versus reporting interval" }, body);
    [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100].forEach(y => {
      if (Math.log10(y) < ylo || Math.log10(y) > yhi) return;
      el("line", { x1: L, x2: W - R, y1: Yy(y), y2: Yy(y), class: "grid" }, svg);
      el("text", { x: L - 6, y: Yy(y) + 4, "text-anchor": "end", class: "axis" }, svg).textContent = y + " y";
    });
    [0.1, 0.3, 1, 3, 10, 30, 100, 300, 1000, 3000, 10000].forEach(ua => {   // module current -> where it sits
      const y = lifeY(ua);
      if (Math.log10(y) < ylo || Math.log10(y) > yhi) return;
      el("line", { x1: W - R, x2: W - R + 4, y1: Yy(y), y2: Yy(y), stroke: "currentColor", class: "axis" }, svg);
      el("text", { x: W - R + 6, y: Yy(y) + 4, class: "axis" }, svg).textContent = ua < 1 ? ua + "\u202fµA" : fmtA(ua).replace(" ", "\u202f");
    });
    AX.ticks.forEach((iv, n) => {
      if (W < 500 && n % 2 && n !== AX.ticks.length - 1) return;
      el("line", { x1: X(iv), x2: X(iv), y1: T, y2: H - B, class: "grid" }, svg);
      el("text", { x: X(iv), y: H - B + 16, "text-anchor": iv === IV_MAX ? "end" : iv === IV_MIN ? "start" : "middle", class: "axis" }, svg).textContent = fmtIv(iv);
    });
    el("text", { x: (L + W - R) / 2, y: H - 4, "text-anchor": "middle", class: "axis" }, svg).textContent = AX.label;
    runs.forEach(m => {
      let d = "";
      for (let k = 0; k <= 80; k++) {
        const iv = IV_MIN * Math.pow(IV_MAX / IV_MIN, k / 80);
        d += (k ? "L" : "M") + X(iv).toFixed(1) + " " + Y(avgUa(m.life, m.strategy, iv)).toFixed(1);
      }
      el("path", { d, fill: "none", stroke: col(m.module), "stroke-width": 2.5, "stroke-dasharray": dash(m) ? "7 5" : "" }, svg);
    });
    const cross = el("line", { y1: T, y2: H - B, class: "cross", visibility: "hidden" }, svg);
    const hit = el("rect", { x: L, y: T, width: W - L - R, height: H - T - B, fill: "transparent" }, svg);
    const onMove = e => {
      const box = svg.getBoundingClientRect(), x = (e.clientX - box.left) * W / box.width;
      const iv = IV_MIN * Math.pow(IV_MAX / IV_MIN, Math.min(Math.max((x - L) / (W - L - R), 0), 1));
      cross.setAttribute("x1", X(iv)); cross.setAttribute("x2", X(iv)); cross.setAttribute("visibility", "visible");
      const rows = runs.map(m => ({ m, ua: avgUa(m.life, m.strategy, iv) })).sort((a, b) => a.ua - b.ua);
      showTip(e, `<b>${AX.tip} ${fmtIv(iv)}</b><br>` + rows.map(o =>
        `<span class="key${dash(o.m) ? " dash" : ""}" style="border-color:${col(o.m.module)}"></span>${o.m.name}: ${fmtLife(lifeY(o.ua))} <span class="muted">(${o.ua < 10 ? o.ua.toFixed(1) : Math.round(o.ua)} µA avg)</span>`).join("<br>"));
    };
    hit.addEventListener("mousemove", onMove); hit.addEventListener("click", onMove);   // click = tap on a phone
    hit.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") { hideTip(); cross.setAttribute("visibility", "hidden"); } });
    const leg = document.createElement("div");
    leg.className = "legend";
    leg.innerHTML = mods.map(m => `<span><span class="key" style="border-color:${col(m)}"></span>${m}</span>`).join("") +
      (AX.solid_only ? "" : `<span><span class="key" style="border-color:var(--ink-2)"></span>ON/OFF</span>`) +
      (runs.some(dash) ? `<span><span class="key dash" style="border-color:var(--ink-2)"></span>Stays registered (PSM)</span>` : "");
    body.appendChild(leg);
  }

  function select(id, push) {
    document.querySelectorAll(".bench").forEach(s => { s.hidden = s.dataset.bench !== id; });
    document.querySelectorAll(".bench-tab").forEach(b => b.setAttribute("aria-selected", b.dataset.bench === id));
    if (push) history.replaceState(null, "", "#bench-" + id);
    drawVisible();
  }

  // Charts are drawn at the width they are shown at, so that text keeps its size on a phone.
  function drawVisible() {
    document.querySelectorAll(".bench:not([hidden]) figure.chart").forEach(fig => {
      const src = document.getElementById("data-" + fig.dataset.src);
      if (!src) return;
      const data = JSON.parse(src.textContent);
      if (fig.dataset.chart === "stacked") stacked(fig, data);
      else if (fig.dataset.chart === "cycle") cycleChart(fig, data);
      else if (fig.dataset.chart === "life") lifeChart(fig, data);
    });
  }
  window.benchRedraw = drawVisible;
  // charts inside a collapsed section have no width: draw them when it opens
  document.querySelectorAll("details.bench-details").forEach(d => d.addEventListener("toggle", () => { if (d.open) drawVisible(); }));
  let rt;
  window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(drawVisible, 150); });
  document.querySelectorAll(".bench-tab").forEach(b => b.addEventListener("click", () => { select(b.dataset.bench, true); gcEvent("bench-" + b.dataset.bench); }));
  const m = location.hash.match(/^#bench-(.+)$/);
  if (m && document.getElementById("bench-" + m[1])) select(m[1], false); else drawVisible();
})();

// Photo lightbox: a click on a setup photo shows it large in the page (arrows / Escape on a keyboard).
(function () {
  const links = [...document.querySelectorAll(".photos a")];
  if (!links.length) return;
  const box = document.createElement("div");
  box.className = "lightbox"; box.hidden = true;
  box.innerHTML = '<button class="lb-close" aria-label="Close">×</button><button class="lb-prev" aria-label="Previous">‹</button>' +
    '<figure><img alt=""><figcaption></figcaption></figure><button class="lb-next" aria-label="Next">›</button>';
  document.body.appendChild(box);
  const img = box.querySelector("img"), cap = box.querySelector("figcaption");
  let cur = 0;
  const show = i => {
    cur = (i + links.length) % links.length;
    const a = links[cur], fig = a.closest("figure");
    img.src = a.href; img.alt = (a.querySelector("img") || {}).alt || "";
    cap.textContent = fig && fig.querySelector("figcaption") ? fig.querySelector("figcaption").textContent : "";
    box.hidden = false; document.body.style.overflow = "hidden";
  };
  const close = () => { box.hidden = true; document.body.style.overflow = ""; };
  links.forEach((a, i) => a.addEventListener("click", e => { e.preventDefault(); show(i); }));
  box.querySelector(".lb-close").onclick = close;
  box.querySelector(".lb-prev").onclick = e => { e.stopPropagation(); show(cur - 1); };
  box.querySelector(".lb-next").onclick = e => { e.stopPropagation(); show(cur + 1); };
  box.addEventListener("click", e => { if (e.target === box || e.target.tagName === "FIGURE") close(); });
  document.addEventListener("keydown", e => {
    if (box.hidden) return;
    if (e.key === "Escape") close();
    else if (e.key === "ArrowLeft") show(cur - 1);
    else if (e.key === "ArrowRight") show(cur + 1);
  });
})();

// Anonymized benchmarks: the real names are in #reveal-data, encrypted (AES-GCM, key from the passcode
// by PBKDF2, one salt for all). The master passcode decrypts the entry with every module, a maker's
// passcode the entry with only that maker's modules. "Reveal" with a right passcode shows them at once;
// the "Anonymize" switch then hides / shows them again.
(function () {
  const raw = document.getElementById("reveal-data");
  const bar = document.querySelector(".anon-bar");
  if (!raw || !bar) return;
  if (!(window.crypto && crypto.subtle)) { bar.hidden = true; return; }
  const enc = JSON.parse(raw.textContent);
  const toggle = document.getElementById("anon-toggle"), form = document.getElementById("anon-form");
  const pass = document.getElementById("anon-pass"), msg = document.getElementById("anon-msg");
  const root = document.getElementById("benchmarks") ? document.getElementById("benchmarks").parentNode : document.body;
  const scope = () => [...document.querySelectorAll(".bench, .bench-picker")];
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  let secret = null;
  const original = new Map();                       // data script -> its anonymized text
  async function decrypt(code) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: b64(enc.salt), iterations: enc.iter, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    for (const e of enc.entries || [{ iv: enc.iv, ct: enc.ct }]) {
      try {
        const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(e.iv) }, key, b64(e.ct));
        return JSON.parse(new TextDecoder().decode(pt));
      } catch (err) { /* not this entry */ }
    }
    throw new Error("wrong passcode");
  }
  // text: "Module A" -> real name, everywhere in the bench section
  function swapText(reveal) {
    const re = reveal ? /\bModule ([A-Z])\b/g : null;
    scope().forEach(sec => {
      const walk = document.createTreeWalker(sec, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walk.nextNode())) {
        if (n.parentNode.closest("script")) continue;
        if (reveal) {
          if (!/\bModule [A-Z]\b/.test(n.nodeValue)) continue;
          if (n.__anon == null) n.__anon = n.nodeValue;
          n.nodeValue = n.nodeValue.replace(re, (m, l) => (secret.letters[l] ? secret.letters[l].name : m));
        } else if (n.__anon != null) { n.nodeValue = n.__anon; n.__anon = null; }
      }
    });
  }
  function apply(reveal) {
    swapText(reveal);
    document.querySelectorAll(".anon-detail").forEach(el => {
      const m = (secret.benches[el.dataset.bench] || [])[+el.dataset.i] || {};
      el.textContent = reveal && m.vendor ? ` · ${m.vendor}${m.firmware ? " · fw " + m.firmware : ""}` : "";
    });
    document.querySelectorAll(".anon-config").forEach(el => {
      const m = (secret.benches[el.dataset.bench] || [])[+el.dataset.i] || {};
      if (el.__anon == null) el.__anon = el.textContent;
      el.textContent = reveal && m.config ? m.config : el.__anon;
    });
    document.querySelectorAll('script[id^="data-"]').forEach(sc => {
      const id = sc.id.slice(5), real = secret.benches[id];
      if (!real) return;
      if (!original.has(sc)) original.set(sc, sc.textContent);
      if (!reveal) { sc.textContent = original.get(sc); return; }
      const d = JSON.parse(original.get(sc));
      d.modules.forEach((m, i) => {
        const r = real[i] || {};
        const strat = m.name.includes(" · ") ? " · " + m.name.split(" · ")[1] : "";
        m.module = (secret.letters[m.letter] || {}).name || m.module;
        m.name = m.module + strat;
      });
      sc.textContent = JSON.stringify(d);
    });
    if (window.benchRedraw) window.benchRedraw();
  }
  const shownText = () => secret.scope && secret.scope !== "all"
    ? `Showing the ${secret.scope} modules; the others stay anonymized.` : "Showing the real module names.";
  form.addEventListener("submit", async e => {
    e.preventDefault();
    msg.textContent = "Checking…";
    try {
      secret = await decrypt(pass.value);
      form.hidden = true; toggle.disabled = false; toggle.checked = false;
      apply(true);
      msg.textContent = shownText();
    } catch (err) { msg.textContent = "Wrong passcode."; }
  });
  toggle.addEventListener("change", () => {
    if (!secret) { toggle.checked = true; return; }
    apply(!toggle.checked);
    msg.textContent = toggle.checked ? "" : shownText();
  });
})();

// Light / dark switch. Default: the reader's system setting. Pressing it picks the other theme and
// remembers it; picking the theme the system already uses forgets the choice (back to automatic).
(function () {
  const btn = document.getElementById("theme-toggle");
  if (!btn) return;
  const root = document.documentElement, mq = window.matchMedia("(prefers-color-scheme: dark)");
  const current = () => root.dataset.theme || (mq.matches ? "dark" : "light");
  const label = () => {
    const t = current() === "dark" ? "Switch to light theme" : "Switch to dark theme";
    btn.setAttribute("aria-label", t); btn.title = t;
  };
  btn.addEventListener("click", () => {
    const next = current() === "dark" ? "light" : "dark";
    const system = mq.matches ? "dark" : "light";
    try {
      if (next === system) { delete root.dataset.theme; localStorage.removeItem("theme"); }
      else { root.dataset.theme = next; localStorage.setItem("theme", next); }
    } catch (e) { root.dataset.theme = next; }
    label();
    if (window.benchRedraw) window.benchRedraw();
  });
  mq.addEventListener("change", () => { label(); if (window.benchRedraw) window.benchRedraw(); });
  label();
})();

// Contact form: any link to #contact (or a [data-contact] button) opens it.
(function () {
  const dlg = document.getElementById("contact-dialog"), form = document.getElementById("contact-form");
  if (!dlg || !form) return;
  const status = document.getElementById("contact-status");
  // Country calling codes (libphonenumber-js metadata), flags drawn from the ISO code; default =
  // the region of the reader's browser language (nothing is looked up online).
  const CC = "AC247,AD376,AE971,AF93,AG1,AI1,AL355,AM374,AO244,AR54,AS1,AT43,AU61,AW297,AX358,AZ994,BA387,BB1,BD880,BE32,BF226,BG359,BH973,BI257,BJ229,BL590,BM1,BN673,BO591,BQ599,BR55,BS1,BT975,BW267,BY375,BZ501,CA1,CC61,CD243,CF236,CG242,CH41,CI225,CK682,CL56,CM237,CN86,CO57,CR506,CU53,CV238,CW599,CX61,CY357,CZ420,DE49,DJ253,DK45,DM1,DO1,DZ213,EC593,EE372,EG20,EH212,ER291,ES34,ET251,FI358,FJ679,FK500,FM691,FO298,FR33,GA241,GB44,GD1,GE995,GF594,GG44,GH233,GI350,GL299,GM220,GN224,GP590,GQ240,GR30,GT502,GU1,GW245,GY592,HK852,HN504,HR385,HT509,HU36,ID62,IE353,IL972,IM44,IN91,IO246,IQ964,IR98,IS354,IT39,JE44,JM1,JO962,JP81,KE254,KG996,KH855,KI686,KM269,KN1,KP850,KR82,KW965,KY1,KZ7,LA856,LB961,LC1,LI423,LK94,LR231,LS266,LT370,LU352,LV371,LY218,MA212,MC377,MD373,ME382,MF590,MG261,MH692,MK389,ML223,MM95,MN976,MO853,MP1,MQ596,MR222,MS1,MT356,MU230,MV960,MW265,MX52,MY60,MZ258,NA264,NC687,NE227,NF672,NG234,NI505,NL31,NO47,NP977,NR674,NU683,NZ64,OM968,PA507,PE51,PF689,PG675,PH63,PK92,PL48,PM508,PR1,PS970,PT351,PW680,PY595,QA974,RE262,RO40,RS381,RU7,RW250,SA966,SB677,SC248,SD249,SE46,SG65,SH290,SI386,SJ47,SK421,SL232,SM378,SN221,SO252,SR597,SS211,ST239,SV503,SX1,SY963,SZ268,TA290,TC1,TD235,TG228,TH66,TJ992,TK690,TL670,TM993,TN216,TO676,TR90,TT1,TV688,TW886,TZ255,UA380,UG256,US1,UY598,UZ998,VA39,VC1,VE58,VG1,VI1,VN84,VU678,WF681,WS685,XK383,YE967,YT262,ZA27,ZM260,ZW263".match(/[A-Z]{2}\d+/g).map(x => [x.slice(0, 2), x.slice(2)]);
  const sel = form.elements.cc;
  let names; try { names = new Intl.DisplayNames(["en"], { type: "region" }); } catch (e) { names = { of: c => c }; }
  const flag = c => String.fromCodePoint(...[...c].map(ch => 0x1f1e6 + ch.charCodeAt(0) - 65));
  CC.map(([c, d]) => ({ c, d, n: names.of(c) || c })).sort((a, b) => a.n.localeCompare(b.n)).forEach(({ c, d, n }) => {
    const o = new Option(`${flag(c)} +${d}`, c); o.title = n; o.label = `${flag(c)} +${d}`; o.dataset.dial = d;
    o.textContent = `${flag(c)} ${n} (+${d})`; sel.add(o);
  });
  const region = (navigator.languages || [navigator.language]).map(l => (l || "").split("-")[1]).find(r => r && /^[A-Z]{2}$/.test(r.toUpperCase()) && CC.some(([c]) => c === r.toUpperCase()));
  const LANG = { en: "US", fr: "FR", de: "DE", it: "IT", es: "ES", pt: "PT", nl: "NL", sv: "SE", da: "DK", fi: "FI", nb: "NO", no: "NO",
                 pl: "PL", cs: "CZ", ja: "JP", ko: "KR", zh: "CN", he: "IL", tr: "TR", el: "GR", hu: "HU", ro: "RO", uk: "UA", ru: "RU" };
  sel.value = (region || LANG[(navigator.language || "").split("-")[0]] || "US").toUpperCase();
  // closed: show only flag + code; open: full names
  const short = () => [...sel.options].forEach(o => { o.textContent = o.selected ? `${flag(o.value)} +${o.dataset.dial}` : `${flag(o.value)} ${o.title} (+${o.dataset.dial})`; });
  sel.addEventListener("change", short); sel.addEventListener("focus", () => [...sel.options].forEach(o => o.textContent = `${flag(o.value)} ${o.title} (+${o.dataset.dial})`));
  sel.addEventListener("blur", short); short();
  // Password managers (Dashlane...) only analyse fields when they are added to the page, not when a
  // hidden dialog becomes visible. So the dialog is taken out of the page here and inserted again,
  // already open, each time it is opened. It is opened with show(), not showModal(): a modal dialog
  // lives in the top layer and makes the rest of the page inert, which can hide the autofill menus
  // that extensions inject. The backdrop is a plain element below the dialog instead.
  const backdrop = document.createElement("div"); backdrop.className = "contact-backdrop";
  const open = e => { if (e) e.preventDefault(); status.textContent = ""; gcEvent("contact-open");
    document.documentElement.classList.add("contact-open"); dlg.open = true; document.body.append(backdrop, dlg);
    form.elements.name.focus(); };
  document.querySelectorAll('a[href="#contact"], [data-contact]').forEach(a => a.addEventListener("click", open));
  document.getElementById("contact-cancel").addEventListener("click", () => dlg.close());
  backdrop.addEventListener("click", () => dlg.close());
  document.addEventListener("keydown", e => { if (e.key === "Escape" && dlg.open) dlg.close(); });
  dlg.addEventListener("close", () => { backdrop.remove(); dlg.remove(); document.documentElement.classList.remove("contact-open"); });
  dlg.remove();
  const shownText = () => secret.scope && secret.scope !== "all"
    ? `Showing the ${secret.scope} modules; the others stay anonymized.` : "Showing the real module names.";
  form.addEventListener("submit", async e => {
    e.preventDefault();
    const f = form.elements;
    f.phone.value = f.phone.value.trim();
    const digits = f.phone.value.replace(/[\s().-]/g, "");
    f.phone.setCustomValidity(!digits || /^\+?\d{4,15}$/.test(digits) ? "" : "digits only");
    if (!form.checkValidity()) {
      const bad = form.querySelector(":invalid");
      status.textContent = bad === f.phone ? "Phone: digits only (or leave it empty)." : "Please fill in your name, a valid email and a message.";
      bad.focus(); return;
    }
    if (f._gotcha.value) { dlg.close(); return; }
    const data = { name: f.name.value.trim(), company: f.company.value.trim(), email: f.email.value.trim(),
                   phone: !f.phone.value ? "" : f.phone.value.startsWith("+") ? f.phone.value
                          : `+${sel.selectedOptions[0].dataset.dial} ${f.phone.value.replace(/^0+/, "")} (${sel.value})`, message: f.message.value.trim() };
    const endpoint = form.dataset.endpoint, to = form.dataset.email;
    if (endpoint) {
      status.textContent = "Sending…";
      try {
        const r = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
                                          body: JSON.stringify(Object.assign({ _subject: "Cellular IoT notes: message from " + data.name, _replyto: data.email }, data)) });
        if (!r.ok) throw new Error(r.status);
        status.textContent = "Thanks, your message is on its way. I'll reply by email.";
        gcEvent("contact-sent");
        form.querySelector('button[type="submit"]').disabled = true;
        setTimeout(() => { dlg.close(); form.reset(); form.querySelector('button[type="submit"]').disabled = false; }, 2500);
      } catch (err) { status.textContent = "Sorry, it could not be sent. Please try again later."; }
    } else if (to) {
      const body = `${data.message}\n\n--\n${data.name}${data.company ? ", " + data.company : ""}\n${data.email}${data.phone ? "\n" + data.phone : ""}`;
      location.href = `mailto:${to}?subject=${encodeURIComponent("Cellular IoT notes: message from " + data.name)}&body=${encodeURIComponent(body)}`;
      dlg.close();
    } else status.textContent = "The form is not connected yet (draft).";
  });
})();

// Links to other sites open in a new tab (links inside the page, e.g. #contact, stay in place).
document.querySelectorAll('a[href^="http"]').forEach(a => {
  if (a.host !== location.host) { a.target = "_blank"; a.rel = "noopener"; }
});
