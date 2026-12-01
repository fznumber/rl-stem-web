"use strict";
let T = window.DEMO_TRACE, STEPS = T.steps, N = STEPS.length;
const KEYS = ["C1","A1","A2","B2","A3","S3","C3"];
const COL = {fg:"#e6edf3",dim:"#8b949e",grid:"#30363d",good:"#2ecc71",warn:"#e67e22",
  bad:"#ff5555",veto:"#ff8a5c",rescue:"#ff5cf4",vlm:"#4dd0e1",focus:"#f1c40f",log:"#9aa7b0"};
const fmt = n => Math.round(n).toLocaleString("es-ES");
/* n_vetoed suma todas las llamadas a _survivors del paso: el denominador
   ("acciones puntuadas") debe sumar el n_scored de cada llamada */
const gScored = s => (s.guards || []).reduce((a, g) => a + g.n_scored, 0);
const gRobust = s => (s.guards || []).reduce((a, g) => a + g.n_robust, 0);
const gCalls = s => (s.guards || []).length;

/* escala simétrica logarítmica (linthresh=50, como el vídeo) */
const sym = v => Math.abs(v) <= 50 ? v / 50
  : Math.sign(v) * (1 + Math.log(Math.abs(v) / 50));
const TICKS = [-3000, -500, -50, 0, 50, 500, 3000];

/* ---------------- precalculados (recalculados por loadTrace) ----------------
   Tienen que ser `let`: el copiloto puede sustituir la traza grabada por una
   sesión en vivo y todo el render se recalcula encima. */
let REPLAN = new Map(), DUR = [], CUM = [], TOTAL_T = 1;
let CV = [], CR = [], CF = [];
let KNOB_LIM = 500, TRAJ_TOP = 7000;
let EVENTS = [];
let LIVE = false;              // true: la traza viene del copiloto (en vivo)

const VLM_AT = i => T.replans.filter(r => r.t <= STEPS[i].t).length;
const KX = v => (sym(v) / sym(KNOB_LIM) + 1) / 2;   // 0..1 dentro del panel

/* Carga una traza (grabada ep15 o sesión del copiloto) y la dibuja entera. */
function loadTrace(trace, live) {
  T = trace;
  STEPS = T.steps || [];
  N = STEPS.length;
  LIVE = !!live;
  if (!N) { REPLAN = new Map(); EVENTS = []; render(); return; }
  REPLAN = new Map((T.replans || []).map(r => [r.t, r]));

  /* duración de cada paso en la línea de tiempo (mismo dwell que el vídeo) */
  DUR = STEPS.map((s, k) => {
    let d = 0.30;
    if (REPLAN.has(s.t)) d += 1.35;
    if (s.veto) d += 0.15;
    if (s.rescue) d += 0.60;
    if (s.depth2) d += 0.40;
    if (s.over_limit) d += 0.10;
    if (k === N - 1) d = 4.0;
    return d;
  });
  CUM = [];                    // fin de cada paso en la línea de tiempo
  DUR.reduce((a, d, k) => (CUM[k] = a + d), 0);
  TOTAL_T = CUM[N - 1] || 1;

  let accVeto = 0, accResc = 0, accFoco = 0;
  CV = []; CR = []; CF = [];   // acumulados por paso (cabecera + footer)
  STEPS.forEach((s, k) => {
    accVeto += s.n_vetoed; CV[k] = accVeto;
    if (s.rescue) accResc++;
    CR[k] = accResc;
    if (s.path === "focus") accFoco++;
    CF[k] = accFoco;
  });

  /* escalas (mismas que demo_render.py) */
  KNOB_LIM = Math.max(
    ...STEPS.map(s => Math.max(...Object.values(s.params_after).map(Math.abs))),
    ...STEPS.map(s => Math.max(...Object.values(s.params_before).map(Math.abs))),
    500) * 1.15;
  TRAJ_TOP = Math.max(
    ...STEPS.map(s => s.total_after), (T.result || {}).init_total || 0,
    5600) * 1.12;

  /* eventos de salto directo */
  const firstVeto = STEPS.findIndex(s => s.veto && s.t > 0);
  EVENTS = [
    {t:0,   lbl:"Inicio · RESCATE",   cls:"m",
     desc:"t=0 · el episodio nace con Σ|v|=7.044, ya sobre el límite 5.000: ninguna acción candidata sobrevive a la guarda de muerte, así que el rescate del twin elige la que más reduce el total predicho."},
    ...(T.replans || []).map(r => ({t:r.t, lbl:`VLM replan t=${r.t}`, cls:"k",
     desc:`t=${r.t} · el VLM local (qwen3-vl:8b) mira el rónchigram y reordena los 7 coeficientes de foco; llamada de ${r.wall_s} s.`})),
    ...STEPS.filter(s => s.depth2).map(s => ({t:s.t, lbl:`2-pasos t=${s.t}`, cls:"m",
     desc:`t=${s.t} · look-ahead de 2 pasos: el twin evalúa parejas de acciones para escapar del acoplamiento S3↔C3.`})),
    {t:firstVeto, lbl:"primer VETO", cls:"k",
     desc:`t=${firstVeto} · la guarda de muerte descarta por primera vez acciones cuyo total predicho cruzaría el 5.000 (ver puntos naranjas del gráfico).`},
    {t:N-1, lbl:"META", cls:"m",
     desc:`t=${N-1} · los 7 coeficientes quedan por debajo de 50. Episodio exitoso en ${N} pasos.`},
  ];
  renderEvents();

  i = 0; pos = 0;
  render();
}

/* ---------------- estado ---------------- */
let i = 0, playing = false, speed = 1, lastTs = 0;
const $ = id => document.getElementById(id);

/* ---------------- cabecera + chips + rónchigram + detalle ---------------- */
/* ¿el episodio ha terminado de verdad? En la traza grabada N es el episodio
   completo; en una sesión viva puede quedar por delante (`res.done`). */
const isFinished = () => i === N - 1 &&
  (((T.result || {}).done) === undefined || (T.result || {}).done === true);

function renderHead() {
  const s = STEPS[i], res = T.result || {};
  const finished = isFinished();
  const badge = $("badge");
  if (finished && res.success) { badge.textContent = "META ALCANZADA ✓"; badge.style.background = COL.good; }
  else if (finished) { badge.textContent = "FALLÓ"; badge.style.background = COL.bad; }
  else { badge.textContent = "EJECUTANDO"; badge.style.background = COL.warn; }
  badge.style.color = "#0d1117";

  $("meta").innerHTML =
    `ep${T.ep} · <b>${T.label}</b> · ${T.model} · ` +
    `t=<b>${String(s.t).padStart(3,"0")}/${N}</b> · ` +
    `total <b>${fmt(s.total_after)}</b>/5000 · ` +
    `max <b>${fmt(s.max_after)}</b> (meta&lt;50) · ` +
    `vetos <b>${fmt(CV[i])}</b> · rescates <b>${CR[i]}</b> · ` +
    `VLM <b>${VLM_AT(i)}</b>/${T.replans.length} llamadas`;
  $("tlabel").textContent = `t=${String(s.t).padStart(3,"0")}`;

  const chips = $("chips");
  chips.innerHTML = '<span class="lbl">ORDEN VLM →</span>' +
    (s.order || KEYS).map(k => {
      const focus = k === s.focus;
      const ok = Math.abs(s.params_after[k]) < 50;
      return `<span class="chip${focus ? " focus" : ""}${ok && !focus ? " ok" : ""}">` +
             `${k}${ok ? "✓" : ""}</span>`;
    }).join("");
  renderFoot();
}

/* pie: cifras de la traza grabada, o de la sesión viva del copiloto */
function renderFoot() {
  const f = $("foot");
  if (!f.dataset.orig) f.dataset.orig = f.innerHTML;
  if (!LIVE) { f.innerHTML = f.dataset.orig; return; }
  const r = T.result || {};
  f.innerHTML =
    `<b style="color:var(--vlm)">SESIÓN EN VIVO · copiloto</b> · ` +
    `episodio <code>ep${T.ep}</code> · <code>${T.model}</code> · ` +
    `${N} pasos · ${r.vetoes || 0} vetos en ${r.veto_steps || 0} pasos · ` +
    `${r.rescues || 0} rescate(s) · ${r.depth2_steps || 0} look-aheads de 2 pasos · ` +
    `${(T.replans || []).length} replan(s) del VLM · ` +
    `Σ|v| ${fmt(r.init_total || 0)} → ${fmt(r.final_total || 0)}. ` +
    `La traza grabada (ep15) vuelve con F5.`;
}

/* origen del frame: assets estáticos (traza grabada) o el servidor (live) */
const frameSrc = s => {
  const f = s.frame || `t${String(s.t).padStart(3,"0")}.png`;
  return LIVE ? `/api/frame/${f}` : `assets/demo/frames/${f}`;
};

function renderRon() {
  const s = STEPS[i];
  $("ron").src = frameSrc(s);
  $("ron").classList.toggle("vlm", REPLAN.has(s.t));
  $("ronReplan").style.display = REPLAN.has(s.t) ? "" : "none";
  $("ronCap").textContent = `acción: ${s.action_name}   foco: ${s.focus || "—"}`;
  $("ronTitle").textContent =
    (LIVE ? "COPILOTO · lo que ve el VLM (t=" : "RÓNCHIGRAMA · lo que ve el VLM (t=") +
    `${s.t})`;

  const g = s.guards && s.guards[0];
  const tier = (s.guards && s.guards[0] && s.guards[0].tier) ||
               (s.rescue ? "RESCATE" : "—");
  const err = s.total_after - s.pred_total;
  $("detail").innerHTML =
    `<b>path:</b> ${s.path === "focus" ? "FOCO" : "LIBRE"} · ` +
    `<b>acción:</b> ${s.action_name}${s.depth2 ? ' <span class="t-good">· 2-PASOS</span>' : ""}` +
    `${s.over_limit ? ' <span class="t-bad">· LIM+</span>' : ""}<br>` +
    `<b>guardas:</b> <span class="${s.rescue ? "t-resc" : s.veto ? "t-veto" : ""}">` +
    `${tier}</span> · puntuadas <b>${gScored(s)}</b>` +
    (gCalls(s) > 1 ? ` (${gCalls(s)} eval.)` : ``) +
    ` · robustas <b>${gRobust(s)}</b>` +
    ` · límite ${g ? fmt(g.limit) : "5000"}<br>` +
    `<b>twin predijo:</b> total ${fmt(s.pred_total)} · max ${fmt(s.pred_max)}<br>` +
    `<b>real tras el paso:</b> total <span class="${s.total_after > 5000 ? "t-bad" : "t-good"}">` +
    `${fmt(s.total_after)}</span> · max <span class="${s.max_after > 5000 ? "t-bad" : "t-good"}">` +
    `${fmt(s.max_after)}</span>` +
    (s.veto ? `<br><span class="t-veto"><b>VETO:</b> ${s.n_vetoed} de ${gScored(s)} ` +
      `acciones puntuadas filtradas</span>` : "") +
    (s.rescue ? `<br><span class="t-resc"><b>RESCATE:</b> ninguna acción sobrevivía → ` +
      `minimizar total</span>` : "") +
    `<br><b>error del twin:</b> ${err >= 0 ? "+" : ""}${fmt(err)}`;
}

/* ---------------- pernos (SVG) ---------------- */
function renderKnobs() {
  const s = STEPS[i], W = 760, H = 300, L = 96, R = 16, T0 = 14, B = 34;
  const plotW = W - L - R, rowH = (H - T0 - B) / KEYS.length;
  const x = v => L + KX(v) * plotW;
  let out = "";

  /* banda verde |v| < 50 */
  out += `<rect x="${x(-50)}" y="${T0}" width="${x(50) - x(-50)}" ` +
         `height="${H - T0 - B}" fill="${COL.good}" opacity="0.16"/>`;
  for (const tk of TICKS) {
    const px = x(tk);
    out += `<line x1="${px}" y1="${T0}" x2="${px}" y2="${H - B}" ` +
           `stroke="${COL.grid}" opacity="${Math.abs(tk) === 50 ? 0 : 0.55}"/>`;
    out += `<line x1="${px}" y1="${H - B}" x2="${px}" y2="${H - B + 5}" ` +
           `stroke="${COL.grid}"/>`;
    out += `<text x="${px}" y="${H - B + 20}" fill="${COL.dim}" font-size="13" ` +
           `text-anchor="middle">${tk}</text>`;
  }
  for (const tk of [-50, 50]) {
    out += `<line x1="${x(tk)}" y1="${T0}" x2="${x(tk)}" y2="${H - B}" ` +
           `stroke="${COL.good}" stroke-dasharray="5,4"/>`;
  }

  KEYS.forEach((k, r) => {
    const y = T0 + r * rowH + rowH / 2;
    const v = s.params_after[k];
    const c = Math.abs(v) < 50 ? COL.good : Math.abs(v) < 800 ? COL.warn : COL.bad;
    const x0 = x(0), x1 = x(v);
    out += `<rect x="${Math.min(x0, x1)}" y="${y - rowH * 0.29}" ` +
           `width="${Math.abs(x1 - x0)}" height="${rowH * 0.58}" fill="${c}"` +
           (k === s.focus ? ` stroke="${COL.focus}" stroke-width="3"` : "") + `/>`;
    if ($("pred").checked && s.pred_params && s.pred_params[k] !== undefined) {
      const px = x(s.pred_params[k]);
      out += `<path d="M ${px} ${y - 7} L ${px + 7} ${y} L ${px} ${y + 7} ` +
             `L ${px - 7} ${y} Z" fill="none" stroke="${COL.fg}" stroke-width="2"/>`;
    }
    out += `<text x="${L - 10}" y="${y + 5}" fill="${k === s.focus ? COL.focus : COL.fg}" ` +
           `font-size="15" text-anchor="end"` +
           (k === s.focus ? ` font-weight="bold"` : "") + `>` +
           `${k}${k === s.focus ? "  FOCO" : ""}</text>`;
  });
  $("knobs").innerHTML = out;
}

/* ---------------- trayectoria (canvas) ---------------- */
function drawTraj() {
  const cv = $("traj"), dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth || 700, H = cv.clientHeight || 360;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  const c = cv.getContext("2d");
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.fillStyle = "#161b22"; c.fillRect(0, 0, W, H);

  const L = 62, R = 12, Tp = 10, B = 34;
  const pw = W - L - R, ph = H - Tp - B;
  const X = t => L + (t / (N + 4)) * pw;
  const Y = v => Tp + ph - (v / TRAJ_TOP) * ph;
  const shown = STEPS.slice(0, i + 1);

  /* grid + ticks */
  c.strokeStyle = COL.grid; c.globalAlpha = 0.45; c.lineWidth = 1;
  for (let v = 0; v <= TRAJ_TOP; v += 1000) {
    c.beginPath(); c.moveTo(L, Y(v)); c.lineTo(W - R, Y(v)); c.stroke();
    c.fillStyle = COL.dim; c.font = "12px system-ui"; c.textAlign = "right";
    c.fillText(fmt(v), L - 8, Y(v) + 4);
  }
  c.globalAlpha = 1;
  c.fillStyle = COL.dim; c.textAlign = "center";
  for (let t = 0; t <= N; t += 20) {
    c.fillText(String(t), X(t), H - B + 18);
    c.strokeStyle = COL.grid; c.globalAlpha = 0.35;
    c.beginPath(); c.moveTo(X(t), Tp); c.lineTo(X(t), Tp + ph); c.stroke();
    c.globalAlpha = 1;
  }

  /* líneas: límite + meta */
  c.strokeStyle = COL.bad; c.lineWidth = 2; c.setLineDash([9, 6]);
  c.beginPath(); c.moveTo(L, Y(5000)); c.lineTo(W - R, Y(5000)); c.stroke();
  c.setLineDash([]);
  c.fillStyle = COL.bad; c.font = "bold 13px system-ui"; c.textAlign = "right";
  c.fillText("LÍMITE DE MUERTE 5000", W - R - 6, Y(5000) - 8);
  c.strokeStyle = COL.good; c.lineWidth = 2; c.setLineDash([7, 5]);
  c.beginPath(); c.moveTo(L, Y(50)); c.lineTo(W - R, Y(50)); c.stroke();
  c.setLineDash([]);
  c.fillStyle = COL.good; c.textAlign = "left"; c.font = "bold 13px system-ui";
  c.fillText("META |v|<50", L + 6, Y(50) - 7);

  /* líneas VLM pasadas */
  for (const r of T.replans) if (r.t <= STEPS[i].t) {
    c.strokeStyle = COL.vlm; c.lineWidth = 1.5; c.globalAlpha = 0.85;
    c.beginPath(); c.moveTo(X(r.t + 0.5), Tp); c.lineTo(X(r.t + 0.5), Tp + ph); c.stroke();
    c.globalAlpha = 1; c.fillStyle = COL.vlm; c.font = "bold 13px system-ui";
    c.fillText("VLM", X(r.t + 1.5), Y(4780));
  }

  /* series */
  const xs = [0, ...shown.map(s => s.t + 1)];
  const tot = [T.result.init_total, ...shown.map(s => s.total_after)];
  const mx = [T.result.init_max, ...shown.map(s => s.max_after)];
  const line = (arr, color, w) => {
    c.strokeStyle = color; c.lineWidth = w; c.beginPath();
    arr.forEach((v, k) => k ? c.lineTo(X(xs[k]), Y(v)) : c.moveTo(X(xs[k]), Y(v)));
    c.stroke();
  };
  line(tot, "#58a6ff", 2.4);
  line(mx, COL.warn, 2);

  /* puntos de veto */
  c.fillStyle = COL.veto; c.globalAlpha = 0.8;
  shown.filter(s => s.veto).forEach(s => {
    c.beginPath(); c.arc(X(s.t + 1), Y(s.total_after), 3, 0, 7); c.fill();
  });
  c.globalAlpha = 1;

  /* anotaciones con fondo (solo cuando el evento ya pasó) */
  const ann = (text, x, y, color) => {
    c.font = "bold 12.5px system-ui"; c.textAlign = "left";
    const w = c.measureText(text).width;
    /* mantener la caja dentro del área de trazado en cualquier ancho */
    x = Math.max(L + 6, Math.min(x, W - R - w - 6));
    c.fillStyle = "#0d1117e6"; c.fillRect(x - 6, y - 15, w + 12, 20);
    c.fillStyle = color; c.fillText(text, x, y);
    return [x - 6, x + w + 6];
  };
  const arrow = (x0, y0, x1, y1, color) => {
    c.strokeStyle = color; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
  };
  const narrow = pw < 480;              // lienzos estrechos (móvil)
  const resc = shown.find(s => s.rescue);
  if (resc) {
    const sx = X(resc.t + 1), sy = Y(resc.total_after);
    const [bx0, bx1] = ann(narrow ? "RESCATE · corta el total"
                                  : "RESCATE del twin (veta todo → corta el total)",
                           X(6), Y(5480), COL.rescue);
    arrow(Math.min(bx0 + 8, sx + 60), Y(5480) + 6, sx + 5, sy - 12, COL.rescue);
    c.save(); c.translate(sx, sy); c.fillStyle = COL.rescue;
    c.beginPath();
    for (let k = 0; k < 5; k++) {
      const a1 = -Math.PI / 2 + k * 2 * Math.PI / 5, a2 = a1 + Math.PI / 5;
      c.lineTo(9 * Math.cos(a1), 9 * Math.sin(a1));
      c.lineTo(4 * Math.cos(a2), 4 * Math.sin(a2));
    }
    c.closePath(); c.fill(); c.restore();
    void bx1;
  }
  const d2 = shown.find(s => s.depth2);
  if (d2) {
    const dx = X(d2.t + 1), dy = Y(d2.max_after);
    ann(narrow ? "escape S3↔C3 (2 pasos)"
               : "escape del acoplamiento S3↔C3 (look-ahead de 2 pasos)",
        dx + 18, Y(2350), COL.good);
    arrow(dx + 14, Y(2350) - 4, dx + 4, dy - 8, COL.good);
  }

  /* punto actual */
  c.strokeStyle = "#ffffff88"; c.lineWidth = 1;
  c.beginPath(); c.moveTo(X(STEPS[i].t + 1), Tp); c.lineTo(X(STEPS[i].t + 1), Tp + ph); c.stroke();
  c.fillStyle = "#fff"; c.strokeStyle = "#0d1117"; c.lineWidth = 2;
  c.beginPath(); c.arc(X(STEPS[i].t + 1), Y(STEPS[i].total_after), 5, 0, 7);
  c.fill(); c.stroke();

  c.fillStyle = COL.dim; c.font = "13px system-ui"; c.textAlign = "center";
  c.fillText("paso del episodio", L + pw / 2, H - 4);

  if (i === N - 1 && T.result.success) {
    const box = "META ALCANZADA en " + T.result.steps + " pasos  ·  total " +
      fmt(T.result.init_total) + " → " + fmt(T.result.final_total) + "   max " +
      fmt(T.result.init_max) + " → " + fmt(T.result.final_max);
    const short = "META · " + T.result.steps + " pasos · " +
      fmt(T.result.init_total) + " → " + fmt(T.result.final_total);
    c.font = "bold 15px system-ui"; c.textAlign = "right";
    let wpx = c.measureText(box).width + 24;
    let txt = box;
    if (wpx > pw) {                      // en pantallas estrechas, versión corta
      txt = short;
      c.font = "bold 13px system-ui";
      wpx = c.measureText(txt).width + 20;
    }
    const bx = Math.max(L, W - R - wpx), by = Tp + ph * 0.16;
    c.fillStyle = COL.good; c.fillRect(bx, by, wpx, 30);
    c.fillStyle = "#0d1117"; c.fillText(txt, W - R - 10, by + 20);
  }
}

/* ---------------- log ---------------- */
function logLine(s) {
  const path = s.path === "focus" ? "FOCO " : "LIBRE";
  const flags = [];
  if (s.veto) flags.push(`VETO ${s.n_vetoed}/${gScored(s)}`);
  if (s.rescue) flags.push("RESCATE");
  if (s.depth2) flags.push("2-PASOS");
  if (s.over_limit) flags.push("LIM+");
  return `t=${String(s.t).padStart(3, "0")} ${path} ${s.action_name.padEnd(9)} ` +
         `${String(Math.round(s.pred_total)).padStart(5)}→` +
         `${String(Math.round(s.total_after)).padStart(5)} ${flags.join(" ")}`.trim();
}
const LOGCLS = (s, cur, final) => {
  if (final && T.result.success) return "final";
  if (s.rescue) return "rescue";
  if (s.over_limit) return "over";
  if (s.veto) return "veto";
  return "";
};
function renderLog() {
  const ev = [];
  const tToIdx = new Map(STEPS.slice(0, i + 1).map((s, k) => [s.t, k]));
  T.replans.forEach(r => {
    if (r.t <= STEPS[i].t && tToIdx.has(r.t))
      ev.push([tToIdx.get(r.t) - 0.5, `--- VLM replan t=${r.t} (${r.wall_s}s): ` +
        r.order.join(">") + " ---", "replan", -1]);
  });
  STEPS.slice(0, i + 1).forEach((s, k) => ev.push([k, logLine(s), "step", k]));
  ev.sort((a, b) => a[0] - b[0]);
  const final = i === N - 1;
  $("log").innerHTML = ev.slice(-30).map(e => {
    if (e[2] === "replan") return `<div class="replan">${e[1]}</div>`;
    const cur = e[3] === i;
    const cls = cur ? (final ? "final" : "cur") : LOGCLS(STEPS[e[3]], false, false);
    return `<div class="${cls}">${e[1]}</div>`;
  }).join("");
  $("logfoot").textContent =
    `vetos=${CV[i]} rescates=${CR[i]} foco=${CF[i]}/${i + 1}`;
}

/* ---------------- render total ---------------- */
function render() {
  if (!N) {                     // sesión recién reiniciada: sin pasos aún
    const b = $("badge");
    b.textContent = "EPISODIO NUEVO"; b.style.background = COL.vlm;
    b.style.color = "#0d1117";
    $("log").innerHTML = "";
    $("logfoot").textContent = "sin pasos todavía · pulsa «▶ Correr 5 pasos»";
    $("chips").innerHTML = '<span class="lbl">ORDEN VLM →</span>';
    $("ron").removeAttribute("src");
    $("ronCap").textContent = "";
    $("ronReplan").style.display = "none";
    $("ronTitle").textContent = LIVE ? "COPILOTO" : "RÓNCHIGRAMA";
    $("knobs").innerHTML = "";        // los pernos son SVG
    const c = $("traj");              // la trayectoria es canvas
    c.getContext("2d").clearRect(0, 0, c.width, c.height);
    renderEvents(); renderFoot();
    return;
  }
  i = Math.max(0, Math.min(N - 1, i));
  renderHead(); renderRon(); renderKnobs(); drawTraj(); renderLog();
  $("seek").value = i;
}

/* ---------------- reproducción ---------------- */
function stepFromTime(pos) {
  for (let k = 0; k < N; k++) if (pos < CUM[k]) return k;
  return N - 1;
}
function tick(ts) {
  if (!playing) return;
  const dt = Math.min(0.25, (ts - lastTs) / 1000);
  lastTs = ts;
  pos += dt * speed;
  if (pos >= TOTAL_T) { pos = TOTAL_T - 1e-6; pause(); }
  const ni = stepFromTime(pos);
  if (ni !== i) { i = ni; render(); } else $("seek").value = i;
  requestAnimationFrame(tick);
}
function play() {
  if (i >= N - 1) { i = 0; pos = 0; render(); }
  playing = true; lastTs = performance.now();
  $("btnPlay").textContent = "⏸ Pausa";
  requestAnimationFrame(tick);
}
function pause() {
  playing = false;
  $("btnPlay").textContent = "▶ Play";
}
function goto(k) {
  i = Math.max(0, Math.min(N - 1, k));
  pos = i === 0 ? 0 : CUM[i - 1] + 1e-3;
  render();
}
let pos = 0;

/* ---------------- eventos de la UI ---------------- */
$("btnPlay").onclick = () => playing ? pause() : play();
$("btnStart").onclick = () => goto(0);
$("btnEnd").onclick = () => goto(N - 1);
$("btnPrev").onclick = () => { pause(); goto(i - 1); };
$("btnNext").onclick = () => { pause(); goto(i + 1); };
$("seek").oninput = e => goto(+e.target.value);
$("speed").onchange = e => (speed = +e.target.value);
$("pred").onchange = () => renderKnobs();
$("btnEvent").onclick = () => {
  const next = EVENTS.find(e => e.t > STEPS[i].t);
  goto(next ? next.t : N - 1);
};
function renderEvents() {
  $("events").innerHTML = EVENTS.map(e =>
    `<button data-t="${e.t}" title="${e.desc}"><span class="${e.cls}">${e.lbl}</span></button>`).join("");
}
$("events").onclick = e => {
  const b = e.target.closest("button");
  if (b) { pause(); goto(+b.dataset.t); }
};
$("traj").onclick = e => {
  const r = e.target.getBoundingClientRect();
  const L = 62, R = 12;
  const t = ((e.clientX - r.left - L) / (r.width - L - R)) * (N + 4);
  pause(); goto(Math.round(t - 1));
};

/* tooltip de marcadores: al pasar el ratón sobre un punto o línea del gráfico */
const tip = $("trajTip");
function replanTip(rr) {
  return `<span class="h-vlm">│ REPLAN VLM · t=${rr.t}</span><br>` +
    `qwen3-vl:8b mira el rónchigram y reordena el foco (${rr.wall_s} s)<br>` +
    `orden: <b>${rr.order.join(" → ")}</b>`;
}
function stepTip(s) {
  const scored = gScored(s), calls = gCalls(s);
  let h = `<b>t=${String(s.t).padStart(3,"0")} · ${s.action_name}</b><br>` +
    `total ${fmt(s.total_after)} · máx ${fmt(s.max_after)} · ` +
    `twin predijo ${fmt(s.pred_total)}`;
  if (s.rescue) h += `<br><span class="h-resc">★ RESCATE — ninguna acción sobrevivía ` +
    `a la guarda (nace con Σ|v|=7.044 &gt; 5.000): el twin elige la que minimiza el total</span>`;
  if (s.veto) h += `<br><span class="h-veto">● VETO — ${s.n_vetoed} de ` +
    `${scored} acciones puntuadas descartadas${calls > 1 ? ` en ${calls} evaluaciones` : ``}: ` +
    `su total predicho cruzaría el límite 5.000</span>`;
  if (s.depth2) h += `<br><span class="h-d2">↗ LOOK-AHEAD 2 PASOS — el twin evalúa ` +
    `parejas de acciones para escapar del acoplamiento S3↔C3</span>`;
  if (REPLAN.has(s.t)) h += `<br><span class="h-vlm">│ REPLAN — el VLM mira ESTE ` +
    `rónchigram y reordena el foco</span>`;
  return h;
}
$("traj").addEventListener("mousemove", e => {
  const r = e.target.getBoundingClientRect();
  const L = 62, R = 12, pw = r.width - L - R;
  const x = e.clientX - r.left;
  const X = v => L + (v / (N + 4)) * pw;

  /* elige el marcador más cercano: línea de replan (7 px) o punto de paso (14 px) */
  let html = "", best = 1e9;
  const consider = (d, lim, txt) => { if (d < lim && d < best) { best = d; html = txt; } };
  T.replans.forEach(rr => {
    if (rr.t <= STEPS[i].t) consider(Math.abs(x - X(rr.t + 0.5)), 7, replanTip(rr));
  });
  const idx = Math.round((x - L) / pw * (N + 4) - 1);
  if (idx >= 0 && idx <= i) consider(Math.abs(x - X(STEPS[idx].t + 1)), 14, stepTip(STEPS[idx]));

  if (!html) { tip.hidden = true; return; }
  tip.innerHTML = html;
  tip.hidden = false;
  const tw = tip.offsetWidth;
  tip.style.left = Math.min(Math.max(4, x + 14), r.width - tw - 4) + "px";
  tip.style.top = (e.clientY - r.top + 18) + "px";
});
$("traj").addEventListener("mouseleave", () => { tip.hidden = true; });
document.addEventListener("keydown", e => {
  if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
  if (e.code === "Space") { e.preventDefault(); playing ? pause() : play(); }
  else if (e.key === "ArrowRight") { pause(); goto(i + 1); }
  else if (e.key === "ArrowLeft") { pause(); goto(i - 1); }
  else if (e.key === "Home") goto(0);
  else if (e.key === "End") goto(N - 1);
  else if (e.key.toLowerCase() === "e") $("btnEvent").click();
});
window.addEventListener("resize", drawTraj);

/* precarga de los rónchigramas para que el scrub sea instantáneo
   (sólo la traza grabada: en live los frames los sirve el servidor) */
requestAnimationFrame(() => {
  if (LIVE) return;
  STEPS.forEach(s => { const im = new Image(); im.src = frameSrc(s); });
});

/* traza inicial: la grabada ep15. El copiloto la sustituye por una sesión
   viva con loadTrace(traza, true) cuando el operador actúa desde el chat. */
loadTrace(window.DEMO_TRACE, false);

/* enlaces profundos: demo.html#t=60 (ir al paso) y #t=60&play (ir y reproducir) */
(function () {
  const mt = /t=(\d+)/.exec(location.hash);
  const step = mt ? Math.max(0, Math.min(N - 1, +mt[1])) : 0;
  if (/play/.test(location.hash)) { goto(step); play(); }
  else goto(step);
})();
