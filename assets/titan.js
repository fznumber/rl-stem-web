/* assets/titan.js — reproductor animado del pipeline titan_column_L1.
 *
 * Datos: window.TITAN_TRACE (exportado por scripts/export_demo_assets.py del
 * repositorio automatic_alignment).  Sin dependencias externas.
 */
"use strict";

const T = window.TITAN_TRACE;
const SHOTS = T.shots || [];
const PARAMS = T.params || [];
const META = T.meta || {};

const C = {
  fg: "#e6edf3", dim: "#8b949e", grid: "#30363d", good: "#2ecc71", warn: "#e67e22",
  bad: "#ff5555", vlm: "#4dd0e1", focus: "#f1c40f", panel: "#161b22", panel2: "#010409",
  log: "#9aa7b0",
};

const LENSES = ["diffraction_lens", "intermediate_lens", "projector_lens_1", "projector_lens_2"];
const DEFS = ["image_deflector_upper", "image_deflector_lower"];

const ELEM_CODE = {
  "diffraction_lens": "DIF", "intermediate_lens": "INT",
  "projector_lens_1": "PRJ1", "projector_lens_2": "PRJ2",
  "image_deflector_upper": "DEF↑", "image_deflector_lower": "DEF↓",
};
const KEY_CODE = {
  "gain": "gain", "half_width_mm": "hw", "z_mm": "z",
  "gain_mT_per_unit": "g·mT", "rotation_deg": "rot",
};
function shortName(name) {
  const [element, key] = name.split(".");
  return `${ELEM_CODE[element] || element.slice(0, 4)}·${KEY_CODE[key] || key}`;
}

/* ----------------------------------------------------------------- beats */
const PHASES = [
  { key: "diseno", label: "DISEÑO", ms: 2600 },
  { key: "adquisicion", label: "ADQUISICIÓN", ms: 950 },
  { key: "medicion", label: "MEDICIÓN", ms: 3200 },
  { key: "calibracion", label: "CALIBRACIÓN", ms: 2800 },
  { key: "ajuste-actual", label: "AJUSTE ACTUAL", ms: 1500 },
  { key: "ajuste-archivado", label: "θ ARCHIVADO", ms: 2600 },
  { key: "puntuacion", label: "PUNTUACIÓN", ms: 3600 },
  { key: "final", label: "FIN", ms: 2600 },
];

const BEATS = [];
BEATS.push({ phase: "diseno", ms: PHASES[0].ms });
SHOTS.forEach((s, i) => BEATS.push({ phase: "adquisicion", shot: i, ms: PHASES[1].ms }));
BEATS.push({ phase: "medicion", ms: PHASES[2].ms });
BEATS.push({ phase: "calibracion", ms: PHASES[3].ms });
const histCurrent = (T.fit && T.fit.current && T.fit.current.history) || [];
histCurrent.forEach((h, i) => BEATS.push({ phase: "ajuste-actual", iter: i, ms: PHASES[4].ms }));
if (!histCurrent.length) BEATS.push({ phase: "ajuste-actual", iter: 0, ms: PHASES[4].ms });
BEATS.push({ phase: "ajuste-archivado", ms: PHASES[5].ms });
BEATS.push({ phase: "puntuacion", ms: PHASES[6].ms });
BEATS.push({ phase: "final", ms: PHASES[7].ms });

const $ = (id) => document.getElementById(id);
const fmt = (v, d = 2) => (v === null || v === undefined || Number.isNaN(v))
  ? "—" : Number(v).toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d });

let idx = 0, t = 0, playing = false, speed = 1, lastTs = 0, shownShot = -1;
const logLines = [];

/* ------------------------------------------------------------- utilidades */
function phaseOf(i) { return BEATS[Math.max(0, Math.min(i, BEATS.length - 1))].phase; }
function phaseMeta(key) { return PHASES.find(p => p.key === key) || PHASES[0]; }

function log(text, cls) {
  logLines.push({ text, cls: cls || "" });
  if (logLines.length > 400) logLines.shift();
  const box = $("log");
  box.innerHTML = logLines
    .map(l => `<div class="${l.cls ? "l-" + l.cls : ""}">${l.text}</div>`).join("");
  box.scrollTop = box.scrollHeight;
}

function setupCanvas(id) {
  const cv = $(id);
  // congela la altura de layout (el atributo height) para que el backing store
  // no estire el elemento al escribirlo
  if (!cv.style.height) cv.style.height = (cv.getAttribute("height") || 300) + "px";
  const dpr = window.devicePixelRatio || 1;
  const rect = cv.getBoundingClientRect();
  const w = rect.width || 600;
  const h = rect.height || 300;
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { cv, ctx, w, h };
}

/* --------------------------------------------------- panel A: adquisición */
function renderShot(i) {
  const shot = SHOTS[i];
  if (!shot) return;
  const img = $("frame");
  if (shownShot !== i) {
    shownShot = i;
    img.style.opacity = "0.25";
    img.src = "assets/titan/frames/" + shot.frame;
    const done = () => { img.style.opacity = "1"; };
    if (img.complete) done(); else img.onload = done;
  }
  $("frameCap").textContent = shot.shot_id;
  const cmd = shot.commands || {};
  const lens = Object.entries(cmd.lens || {}).map(([k, v]) => `${k}=${v}`).join(", ") || "nominal";
  const defl = Object.entries(cmd.deflector || {}).map(([k, v]) => `${k}=(${v[0]}, ${v[1]})`).join(", ") || "—";
  const flags = (shot.flags || []).length ? shot.flags.join(", ") : "sin flags";
  $("shotDetail").innerHTML =
    `<b>ajuste</b> ${shot.label}<br>` +
    `<b>lente</b> ${lens}<br>` +
    `<b>defl</b> ${defl}<br>` +
    `<b>M</b> ${fmt(shot.magnification, 1)} · <b>θ</b> ${fmt(shot.angle_deg, 2)}°<br>` +
    `<b>periodo</b> ${fmt((shot.period_m || 0) * 1e6, 1)} nm · <b>radio</b> ${fmt((shot.beam_radius_m || 0) * 1e6, 1)} µm<br>` +
    `<b>binning</b> ${shot.binning}× · <b>px</b> ${fmt((shot.pixel_size_m || 0) * 1e6, 2)} µm · ` +
    `<b>cuentas</b> ${shot.counts ? Math.round(shot.counts).toLocaleString("es-ES") : "—"}<br>` +
    `<b>flags</b> <span class="${(shot.flags || []).length ? "t-warn" : "t-good"}">${flags}</span>`;
  $("rMag").textContent = fmt(shot.magnification, 0);
  $("rAngle").textContent = fmt(shot.angle_deg, 1) + "°";
  $("rPeriod").textContent = fmt((shot.period_m || 0) * 1e6, 1) + " nm";
  $("rRadius").textContent = fmt((shot.beam_radius_m || 0) * 1e6, 1) + " µm";
}

/* -------------------------------------------- panel B: estado de la columna */
function renderDesignGrid(revealed, current) {
  const grid = $("designGrid");
  if (!grid.children.length) {
    grid.innerHTML = SHOTS.map((s, i) =>
      `<div class="cell" title="${s.shot_id} · ${s.label}">${i + 1}</div>`).join("");
  }
  [...grid.children].forEach((cell, i) => {
    cell.classList.toggle("on", i < revealed);
    cell.classList.toggle("cur", i === current);
    cell.classList.toggle("flag", (SHOTS[i].flags || []).length > 0);
  });
}

function renderControls(i) {
  const shot = SHOTS[i];
  const cmd = (shot && shot.commands) || {};
  const lensVals = cmd.lens || {};
  const deflVals = cmd.deflector || {};
  const chip = (name, value, active, unit) => {
    const cls = active ? "chip focus" : "chip";
    const txt = value === null || value === undefined ? "—" :
      (typeof value === "number" ? value.toFixed(2) + (unit || "") : value);
    return `<span class="${cls}" title="${name}">${name.replace(/_lens|_deflector/g, "").replace(/_/g, " ")}<br>${txt}</span>`;
  };
  $("lensChips").innerHTML = `<span class="lbl">LENTES →</span>` + LENSES.map(n =>
    chip(n, lensVals[n] === undefined ? null : lensVals[n], lensVals[n] !== undefined)).join("");
  $("defChips").innerHTML = `<span class="lbl">DEFLECTORES →</span>` + DEFS.map(n => {
    const v = deflVals[n];
    return chip(n, v ? `(${v[0]}, ${v[1]})` : null, v !== undefined);
  }).join("");
}

/* --------------------------------------------- panel C: observables (canvas) */
function drawObs(currentShot, measuredCount) {
  const { ctx, w, h } = setupCanvas("obs");
  const pad = { l: 52, r: 14, t: 14, b: 30 };
  const W = w - pad.l - pad.r, H = h - pad.t - pad.b;
  const models = SHOTS.map(s => s.model_magnification).filter(v => v);
  const meas = SHOTS.map(s => s.magnification).filter(v => v);
  if (!models.length || !meas.length) return;
  const lo = Math.log10(Math.min(...models, ...meas) * 0.7);
  const hi = Math.log10(Math.max(...models, ...meas) * 1.4);
  const X = (i) => pad.l + (i / Math.max(1, SHOTS.length - 1)) * W;
  const Y = (m) => pad.t + H - (Math.log10(m) - lo) / (hi - lo) * H;

  ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
  ctx.fillStyle = C.dim; ctx.font = "11px ui-monospace,monospace";
  for (let e = Math.ceil(lo); e <= Math.floor(hi); e++) {
    const y = Y(Math.pow(10, e));
    ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
    ctx.fillText("10^" + e, 8, y + 4);
  }
  ctx.strokeStyle = C.grid;
  ctx.beginPath(); ctx.moveTo(pad.l, pad.t); ctx.lineTo(pad.l, pad.t + H);
  ctx.lineTo(w - pad.r, pad.t + H); ctx.stroke();

  // predicción del modelo público
  ctx.strokeStyle = C.dim; ctx.lineWidth = 1.5;
  ctx.beginPath();
  let started = false;
  SHOTS.forEach((s, i) => {
    if (!s.model_magnification) return;
    const x = X(i), y = Y(s.model_magnification);
    if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // marcas del eje x (índice de ajuste)
  ctx.fillStyle = C.dim; ctx.font = "9px ui-monospace,monospace";
  SHOTS.forEach((s, i) => {
    if (i % 5 !== 0) return;
    ctx.fillText(String(i + 1), X(i) - 4, pad.t + H + 12);
  });

  // medido
  ctx.fillStyle = C.vlm;
  SHOTS.slice(0, measuredCount).forEach((s, i) => {
    if (!s.magnification) return;
    ctx.beginPath(); ctx.arc(X(i), Y(s.magnification), 3.1, 0, 7); ctx.fill();
  });
  if (currentShot >= 0 && SHOTS[currentShot] && SHOTS[currentShot].magnification) {
    const s = SHOTS[currentShot];
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(X(currentShot), Y(s.magnification), 6, 0, 7); ctx.stroke();
  }
  ctx.fillStyle = C.dim;
  ctx.fillText("ajuste experimental (37 estados del diseño oficial)", pad.l, h - 8);
  ctx.fillText("M", pad.l - 34, pad.t + 8);
}

/* ---------------------------------------------- panel D: estimación (canvas) */
function drawFit(uValues, phase) {
  const { ctx, w, h } = setupCanvas("fit");
  if (!PARAMS.length) return;
  const pad = { l: 150, r: 16, t: 12, b: 24 };
  const W = w - pad.l - pad.r, H = h - pad.t - pad.b;
  const rowH = H / PARAMS.length;
  const loU = -3.0, hiU = 3.0;
  const X = (u) => pad.l + (u - loU) / (hiU - loU) * W;

  ctx.strokeStyle = C.grid; ctx.fillStyle = C.dim;
  ctx.font = "10px ui-monospace,monospace";
  [-2.5, 0, 2.5].forEach(u => {
    const x = X(u);
    ctx.setLineDash(u === 0 ? [] : [4, 4]);
    ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, pad.t + H); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillText(u.toFixed(1) + "σ", x - 8, h - 8);
  });

  PARAMS.forEach((p, i) => {
    const y = pad.t + rowH * (i + 0.5);
    ctx.fillStyle = C.dim;
    ctx.fillText(shortName(p.name), 6, y + 3);
    ctx.strokeStyle = "#21262d";
    ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(pad.l + W, y); ctx.stroke();
    const u = uValues[i];
    if (u === null || u === undefined) return;
    const x = X(Math.max(loU, Math.min(hiU, u)));
    const atBox = Math.abs(Math.abs(u) - 2.5) < 0.02;
    ctx.strokeStyle = phase === "archivado" ? C.good : (atBox ? C.bad : C.warn);
    ctx.lineWidth = atBox ? 3 : 2;
    ctx.beginPath(); ctx.moveTo(X(0), y); ctx.lineTo(x, y); ctx.stroke();
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath(); ctx.arc(x, y, 3.4, 0, 7); ctx.fill();
    if (atBox) {
      ctx.fillStyle = C.bad; ctx.font = "9px ui-monospace,monospace";
      ctx.fillText("borde", x + 6, y + 3);
      ctx.font = "10px ui-monospace,monospace";
    }
  });
  ctx.fillStyle = C.dim; ctx.font = "10px ui-monospace,monospace";
  ctx.fillText("desvío respecto al diseño nominal, en σ del prior", pad.l, h - 8);
}

/* -------------------------------------------- panel E: puntuación (canvas) */
function drawScore(reveal) {
  const { ctx, w, h } = setupCanvas("score");
  if (!PARAMS.length) return;
  const pad = { l: 150, r: 16, t: 10, b: 18 };
  const W = w - pad.l - pad.r, H = h - pad.t - pad.b;
  const rowH = H / PARAMS.length;
  ctx.font = "10px ui-monospace,monospace";
  ctx.strokeStyle = C.grid;
  ctx.beginPath(); ctx.moveTo(pad.l, pad.t); ctx.lineTo(pad.l, pad.t + H); ctx.stroke();

  PARAMS.forEach((p, i) => {
    const y = pad.t + rowH * (i + 0.5);
    ctx.fillStyle = C.dim;
    ctx.fillText(shortName(p.name), 6, y + 3);
    const shown = Math.min(PARAMS.length, Math.ceil(reveal * PARAMS.length));
    if (i < shown) {
      const a = p.accuracy_archived;
      if (a !== null && a !== undefined) {
        ctx.fillStyle = C.good;
        ctx.fillRect(pad.l, y - 4, Math.max(0, a) * W, 4);
      }
      const c = p.accuracy_current;
      if ($("compare").checked && c !== null && c !== undefined) {
        ctx.fillStyle = C.bad;
        ctx.fillRect(pad.l, y + 1, Math.max(0, c) * W, 3);
      }
    }
  });
  ctx.fillStyle = C.dim;
  ctx.fillText("accuracy por parámetro (0 = error ≥ 1σ del prior)", pad.l, h - 5);
}

/* ------------------------------------------------------------- renderizado */
function uOf(theta, nominal, sigma) {
  return theta.map((v, i) => (nominal[i] === undefined ? 0 : (v - nominal[i]) / sigma[i]));
}

function interpolation(a, b, f) {
  return a.map((v, i) => v + (b[i] - v) * f);
}

function render() {
  const beat = BEATS[idx];
  const phase = beat.phase;
  const frac = Math.min(1, t / beat.ms);
  const pm = phaseMeta(phase);
  $("badge").textContent = pm.label;
  $("badge").style.background = phase === "ajuste-actual" ? C.bad
    : (phase === "ajuste-archivado" ? C.good : C.vlm);
  $("tlabel").textContent = `beat ${idx + 1}/${BEATS.length} · ${pm.label}`;
  $("seek").value = idx;

  let measured = 0, currentShot = -1, revealed = 0;
  if (phase === "diseno") {
    revealed = Math.round(frac * SHOTS.length);
    renderShot(0);
    renderControls(0);
  } else if (phase === "adquisicion") {
    currentShot = beat.shot;
    measured = beat.shot + 1;
    revealed = SHOTS.length;
    renderShot(currentShot);
    renderControls(currentShot);
  } else if (phase === "medicion") {
    measured = Math.ceil(frac * SHOTS.length);
    revealed = SHOTS.length;
    renderShot(SHOTS.length - 1);
    renderControls(SHOTS.length - 1);
  } else if (phase === "calibracion" || phase === "ajuste-actual" ||
             phase === "ajuste-archivado" || phase === "puntuacion" || phase === "final") {
    measured = SHOTS.length;
    revealed = SHOTS.length;
    renderShot(SHOTS.length - 1);
    renderControls(SHOTS.length - 1);
  }
  renderDesignGrid(revealed, currentShot);
  drawObs(currentShot, measured);

  // estimación
  const fitCurrent = T.fit && T.fit.current;
  const fitArch = T.fit && T.fit.archived;
  let uValues = null, phaseFit = "actual";
  if (phase === "ajuste-actual" && fitCurrent) {
    phaseFit = "actual";
    const hist = fitCurrent.history || [];
    const nominal = fitCurrent.nominal, sigma = PARAMS.map(p => p.prior_sigma);
    if (hist.length > 1) {
      const i = Math.min(hist.length - 1, beat.iter + 1);
      const prev = hist[Math.max(0, i - 1)].theta, next = hist[i].theta;
      uValues = uOf(interpolation(prev, next, frac), nominal, sigma);
    } else {
      uValues = uOf(fitCurrent.theta, nominal, sigma);
    }
  } else if (phase === "ajuste-archivado" && fitArch) {
    phaseFit = "archivado";
    const nominal = fitArch.nominal, sigma = PARAMS.map(p => p.prior_sigma);
    const u0 = new Array(PARAMS.length).fill(0);
    const u1 = uOf(fitArch.theta, nominal, sigma);
    uValues = interpolation(u0, u1, frac);
  } else if (phase === "puntuacion" || phase === "final") {
    phaseFit = "archivado";
    const nominal = fitArch.nominal, sigma = PARAMS.map(p => p.prior_sigma);
    uValues = uOf(fitArch.theta, nominal, sigma);
  } else if (phase === "diseno" || phase === "adquisicion" || phase === "medicion" ||
             phase === "calibracion") {
    // sin estimación todavía: los 18 parámetros en el punto nominal (0 σ)
    phaseFit = "actual";
    uValues = new Array(PARAMS.length).fill(0);
  }
  if (uValues) drawFit(uValues, phaseFit);

  // puntuación
  let reveal = 0;
  if (phase === "puntuacion") reveal = frac;
  if (phase === "final") reveal = 1;
  drawScore(reveal);
  renderScores(phase === "puntuacion" ? frac : 1);

  // metadatos
  const m = META;
  $("meta").innerHTML =
    `<b>${m.level}</b> · semilla <b>${m.seed}</b> · <b>${m.acquisitions}</b>/${m.budget} adquisiciones` +
    ` · plan <span style="opacity:.75">${(m.plan_digest || "").slice(0, 12)}</span>` +
    ` · CRB máx <b>${m.crb_max_ratio !== null && m.crb_max_ratio !== undefined
      ? (m.crb_max_ratio * 100).toFixed(2) + " %" : "—"}</b> del prior` +
    ` · 18 parámetros · ${m.fit_archived ? "ajuste: " + m.fit_archived : ""}`;
  $("budgetDetail").innerHTML =
    `presupuesto oficial: <b>${m.budget}</b> adquisiciones · usadas <b>${m.acquisitions}</b> ` +
    `(${m.acquisitions && m.budget ? (100 * m.acquisitions / m.budget).toFixed(1) : "—"} %)<br>` +
    `sólo llamadas públicas: set_lens · set_deflector · set_specimen · set_ht_offset · reset · acquire · state · info`;
}

function renderScores(reveal) {
  const s = META.score_archived || {}, c = META.score_current || {}, n = META.score_nominal || {};
  const k = reveal === undefined ? 1 : Math.max(0, Math.min(1, reveal));
  const box = (lab, val, cls) =>
    `<div class="box ${cls}"><div class="lab">${lab}</div><div class="val">${fmt(val * k, 3)}</div></div>`;
  $("scores").innerHTML =
    box("θ archivado", s.total === undefined ? null : s.total, "good") +
    box("pipeline actual", c.total === undefined ? null : c.total, "bad") +
    box("diseño nominal", n.total === undefined ? null : n.total, "warn");
}

function renderEvents() {
  const names = { diseno: "Diseño", adquisicion: "Adquisición", medicion: "Medición",
    calibracion: "Calibración", "ajuste-actual": "Ajuste actual",
    "ajuste-archivado": "θ archivado", puntuacion: "Puntuación", final: "Cierre" };
  const first = {};
  BEATS.forEach((b, i) => { if (!(b.phase in first)) first[b.phase] = i; });
  $("events").innerHTML = Object.keys(first).map(k =>
    `<button data-i="${first[k]}">${names[k] || k}</button>`).join("");
  $("events").querySelectorAll("button").forEach(b =>
    b.addEventListener("click", () => { goto(Number(b.dataset.i)); }));
}

function announce(beat) {
  const pm = phaseMeta(beat.phase);
  if (beat.phase === "diseno")
    log("DISEÑO · 37 ajustes del diseño oficial (CRB del organizador)", "head");
  else if (beat.phase === "adquisicion") {
    const s = SHOTS[beat.shot];
    log(`adquisición ${beat.shot + 1}/37 · ${s.label} · M=${fmt(s.magnification, 0)}` +
        ((s.flags || []).length ? ` · flags: ${s.flags.join(",")}` : ""),
        (s.flags || []).length ? "warn" : "");
  } else if (beat.phase === "medicion")
    log("MEDICIÓN · observables extraídos de las 37 imágenes (sin usar la verdad)", "head");
  else if (beat.phase === "calibracion")
    log("CALIBRACIÓN · el modelo público predice la respuesta del extractor", "head");
  else if (beat.phase === "ajuste-actual") {
    const h = (T.fit.current.history || [])[beat.iter];
    log(`AJUSTE (pipeline actual) · iteración ${beat.iter + 1}` +
        (h ? ` · coste=${Number(h.cost).toExponential(2)}` : ""), "bad");
  } else if (beat.phase === "ajuste-archivado")
    log("θ ARCHIVADO · con el MISMO objetivo y los MISMOS datos: coste 165 vs 390246", "good");
  else if (beat.phase === "puntuacion")
    log("PUNTUACIÓN · scorer oficial: 0.538 (archivado) vs 0.247 (actual)", "head");
  else if (beat.phase === "final")
    log("El óptimo está a un factor ~2400 en coste: el fallo es del solver, no de los datos.", "good");
}

/* ------------------------------------------------------------- transporte */
function goto(k, silent) {
  idx = Math.max(0, Math.min(BEATS.length - 1, k));
  t = 0;
  if (!silent) announce(BEATS[idx]);
  render();
}

function beatFromHash() {
  const m = /beat=(\d+)/.exec(location.hash || "");
  if (m) return Math.max(0, Math.min(BEATS.length - 1, Number(m[1]) - 1));
  const n = /^#(\d+)$/.exec(location.hash || "");
  return n ? Math.max(0, Math.min(BEATS.length - 1, Number(n[1]) - 1)) : null;
}
function play() {
  playing = true; $("btnPlay").textContent = "⏸ Pausa"; lastTs = performance.now();
}
function pause() { playing = false; $("btnPlay").textContent = "▶ Play"; }

function tick(ts) {
  if (playing) {
    const dt = Math.min(120, ts - lastTs);
    lastTs = ts;
    t += dt * speed;
    while (t >= BEATS[idx].ms) {
      t -= BEATS[idx].ms;
      if (idx < BEATS.length - 1) {
        idx += 1;
        announce(BEATS[idx]);
      } else { t = 0; pause(); }
    }
    render();
  }
  requestAnimationFrame(tick);
}

/* ------------------------------------------------------------------ init */
function init() {
  if (!T) { $("meta").textContent = "no se pudo cargar la traza"; return; }
  $("seek").max = BEATS.length - 1;
  renderScores();
  renderEvents();
  const start = beatFromHash();
  goto(start === null ? 0 : start, true);
  announce(BEATS[idx]);
  $("btnPlay").addEventListener("click", () => (playing ? pause() : play()));
  $("btnNext").addEventListener("click", () => goto(idx + 1));
  $("btnPrev").addEventListener("click", () => goto(idx - 1));
  $("btnStart").addEventListener("click", () => goto(0));
  $("btnEnd").addEventListener("click", () => goto(BEATS.length - 1));
  $("seek").addEventListener("input", (e) => goto(Number(e.target.value)));
  $("speed").addEventListener("change", (e) => { speed = Number(e.target.value); });
  $("compare").addEventListener("change", render);
  document.addEventListener("keydown", (e) => {
    if (e.code === "Space") { e.preventDefault(); playing ? pause() : play(); }
    else if (e.key === "ArrowRight") goto(idx + 1);
    else if (e.key === "ArrowLeft") goto(idx - 1);
    else if (e.key === "Home") goto(0);
    else if (e.key === "End") goto(BEATS.length - 1);
  });
  window.addEventListener("resize", render);
  // clic sobre el gráfico de observables salta a esa adquisición
  $("obs").addEventListener("click", (e) => {
    const rect = $("obs").getBoundingClientRect();
    const frac = (e.clientX - rect.left - 52) / Math.max(1, rect.width - 66);
    const shot = Math.round(frac * (SHOTS.length - 1));
    const target = BEATS.findIndex(b => b.phase === "adquisicion" && b.shot === shot);
    if (target >= 0) goto(target);
  });
  requestAnimationFrame(tick);
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
else init();
