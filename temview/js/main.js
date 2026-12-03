import * as P from './physics.js';
import { Sim, stemDetType, EELS_FULL_WELL } from './sim.js';
import * as R2 from './render2d.js';
import { Scene3D, Y } from './scene3d.js';
import { VR } from './vr.js';
import { modeInfo, changeText, dataRows } from './explain.js';
import { renderComponent } from './components.js';
import * as N from './narration.js';
import { DISPLAY, KEYS, family, isMode } from './registry.js';
import { defaultState, SESSION_KEYS, CORR_RANGE } from './state.js';
import { toSession, readSession, isSession } from './session.js';
import { footprintFor, fmtBytes, fmtTime, PLAN_FIELDS, PLAN_KINDS } from './footprint.js';
import { createSpecimenUI } from './specui.js';
import { defaultBackend } from './compute.js';
import { SAMPLES } from './spa.js';
import * as SPI from './specimage.js';
import * as ENVW from './environment.js';
import * as LIQ from './liquid.js';
import * as GASX from './gas.js';
import * as BIASX from './bias.js';
import * as INSITU from './insitu.js';
import * as KIN from './kinetics.js';
import * as OBSX from './observables.js';
import * as ICAL from './insitu-cal.js';
import { evaluate, PROFILES, LIMIT_TEXT, capFor } from './resources.js';
import { RemoteBackend } from './remote.js';
import { buildBundle, readResults } from './bundle.js';
import { abtemRequest } from './abtem.js';
import { CONNECT } from './config.js';
import { STANDARD_ZONES, hasZones, asBuilt, zoneLabel } from './zone.js';
import * as ED from './ed3d.js';
import * as TOMO from './tomo.js';
import { ZLP_SOURCES, toMSA } from './eels.js';
import { PRESETS, newProfile, sanitizeProfile } from './profile.js';
import { HOLDERS } from './holder.js';
import { Panel } from './panel.js';
import { VirtualPanel } from './vpanel.js';
import { Acquisitions } from './acquire.js';
import { Scenarios, SCENARIOS } from './scenarios.js';
import { Voice, parseCommand, describe, EXAMPLES } from './voice.js';
import { analyze } from './analyze.js';
import { AgentBridge } from './agent.js';
import { AGENT, SUPPORT } from './config.js';
import { toNpz as npzBytes } from './export.js';
import { collectData, toNpz } from './export.js';
import { openCalibration } from './calibui.js';
import { ScriptCore, b64 } from './scripting.js';
import { Drive } from './drive.js';
import { PythonIDE, EXAMPLES as IDE_EXAMPLES } from './ide.js';
import { specState, modeState, setState, chipState, resetVdet as resetVdetState, optimalDefocus, dfLimits as dfLimitsOf, lorSet, tiltLimit, fovMax, libGoto } from './ops.js';
import * as ML from './megalibrary.js';
import { openAbTEM } from './abtem.js';
import { openConnect } from './connect.js';
import { MAGSPECS } from './lorentz.js';
import { startUsage } from './usage.js';
import { lang, tr, dict, onLang, applyStatic, SEC_ES, TXT_ES } from './i18n.js';

const $ = (s, r = document) => r.querySelector(s);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ------------------------------------------------------------------ state
const S = defaultState();
// anonymous usage metrics (usage.js, privacy.html): time in each mode and specimen while visible, and what is used
const usage = startUsage({ page: 'tem-view', dims: () => ({ mode: S.mode, specimen: S.spec, clarity: S.clarity }) });
const fam = family;
const stigXY = () => [S.ab.A1 * Math.cos((S.ab.A1a * Math.PI) / 90), S.ab.A1 * Math.sin((S.ab.A1a * Math.PI) / 90)];
const fmtS = (t) => (t < 1e-3 ? `${+(t * 1e6).toPrecision(3)} µs` : t < 1 ? `${+(t * 1e3).toPrecision(3)} ms` : `${+t.toPrecision(3)} s`);
const fmtT = (K) => `${K < 20 ? K.toFixed(1) : Math.round(K)} K (${Math.round(K - 273.15)} °C)`;
const fmtFov = (nm) => (nm < 1000 ? `${nm.toFixed(1)} nm` : nm < 1e6 ? `${+(nm / 1000).toPrecision(3)} µm` : `${+(nm / 1e6).toPrecision(3)} mm`);
S.df = S.dfFam[fam(S.mode)];

const sim = new Sim(S);
// 4D-STEM and ptychography run in a Web Worker (compute.js), so the page stays responsive; the worker gets the
// same cache-busting stamp as this module. Without workers they run on the main thread as before.
sim.setCompute(defaultBackend(new URL(`./compute-worker.js${new URL(import.meta.url).search}`, import.meta.url)));
sim.compute.onGpu = () => refreshControls(); // the worker reports whether it has WebGPU (gpu.js) a moment after start
// ------------------------------------------------------------------ Status: local resources and the limits they set
// The Status section (the last of the controls) measures this computer (resources.js): cores, memory, WebGPU, storage, an FFT
// benchmark, and, when the panel opens, the compute connectors on this machine (Tier 2). The profile sets limits on
// the heaviest simulations, which visitors can switch off. A lab computer can take the tomography reconstructions.
let RES = null;
const limitsOn = () => { try { return localStorage.getItem('temview-limits') !== 'off'; } catch { return true; } };
function limitCap(key) { return limitsOn() ? capFor(RES, key) : Infinity; }
async function checkResources({ probe = false } = {}) {
  RES = await evaluate({ gpuLabel: sim.compute?.gpu ?? null, urls: probe ? CONNECT.urls : [] });
  if (!probe && RES.connectors.length === 0 && sim.remote) RES.connectors = [{ url: sim.remote.url, desc: sim.remote.desc }];
  applyLimits();
  statusButton();
  if ($('#statusModal')?.hidden === false) renderStatus();
  refreshControls();
}
function applyLimits() {
  if (!RES || !limitsOn()) return;
  const lowered = [];
  for (const [k, c] of Object.entries(RES.limits)) if (S[k] > c) { setState(S, sim, k, c, k); lowered.push(`${dict(TXT_ES, LIMIT_TEXT[k][0])} ${LIMIT_TEXT[k][1](c)}`); }
  if (lowered.length) voice.flash(`<b>${tr(['Set for this computer', 'Ajustado para este ordenador'])}</b><p>${lowered.join(' · ')}. ${tr(['See Status at the bottom of the controls.', 'Consulta Estado al final de los controles.'])}</p>`, 4500);
}
// the one-line summary at the bottom of the controls (the section opens the full panel)
function statusLine() {
  if (!RES) return tr(['Measuring this computer…', 'Midiendo este ordenador…']);
  const r = RES, parts = [`${dict(TXT_ES, PROFILES[r.profile].label)}: ${r.cores ?? '?'} ${tr(['cores', 'núcleos'])}`, r.webgpu ? `WebGPU (${r.webgpu.label})` : tr(['no WebGPU', 'sin WebGPU']), `FFT ${r.bench.ms.toFixed(0)} ms`];
  if (sim.remote) parts.push(tr([`reconstructions on ${sim.remote.desc.name ?? 'a lab computer'}`, `reconstrucciones en ${sim.remote.desc.name ?? 'un ordenador de laboratorio'}`]));
  return `${parts.join(' · ')}. ${tr([`Heavy simulations ${limitsOn() ? 'are limited to what it handles' : 'are not limited'}.`, `Las simulaciones pesadas ${limitsOn() ? 'se limitan a lo que soporta' : 'no están limitadas'}.`])}`;
}
function statusButton() { refreshControls(); }
function openStatus() {
  let m = $('#statusModal');
  if (!m) {
    m = document.createElement('div'); m.id = 'statusModal'; m.className = 'modal'; m.hidden = true;
    m.innerHTML = '<div class="card statuscard"><button class="close" aria-label="' + tr(['Close', 'Cerrar']) + '">×</button><div class="sBody"></div></div>';
    m.addEventListener('click', (e) => { if (e.target === m || e.target.classList.contains('close')) m.hidden = true; });
    document.body.appendChild(m);
  }
  m.hidden = false;
  renderStatus(true);
  checkResources({ probe: true }); // the panel looks for compute connectors on this computer only when opened
}
function renderStatus(checking = false) {
  const m = $('#statusModal .sBody'), r = RES, gb = (x) => (x == null ? '—' : `${x < 10 ? x.toFixed(1) : Math.round(x)} GB`);
  if (!m) return;
  const row = (k, v, note = '') => `<tr><th>${k}</th><td>${v}</td><td class="muted">${note}</td></tr>`;
  let f = null; try { f = footprintFor(S, sim); } catch { /* not every mode */ }
  const lab = (r?.connectors ?? []).map((c) => {
    const d = c.desc, res = d.resources ?? {}, eng = Object.entries(d.engines ?? {}).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(', ');
    const using = sim.remote?.url === c.url, canTomo = (d.acquisitions ?? []).includes('reconstruct') && (d.modes ?? []).includes('tomo');
    return `<div class="labrow"><b>${d.name}</b> <span class="muted">${c.url} · ${d.kind}</span><br>${res.cpus ? `${res.cpus} ${tr(['CPUs', 'CPU'])}` : ''}${res.memory_bytes ? ` · ${gb(res.memory_bytes / 2 ** 30)}` : ''}${(res.gpus ?? []).map((g) => ` · ${g.name}${g.memory_bytes ? ` (${gb(g.memory_bytes / 2 ** 30)})` : ''}`).join('')}${eng ? `<br><span class="muted">${tr(['engines', 'motores'])}: ${eng}</span>` : ''}
      ${canTomo ? `<br><button class="chip ${using ? 'on' : ''}" data-lab="${c.url}">${using ? tr(['Taking tomography reconstructions · stop', 'Haciendo reconstrucciones de tomografía · parar']) : tr(['Use it for tomography reconstructions', 'Úsalo para reconstrucciones de tomografía'])}</button>` : ''}</div>`;
  }).join('');
  m.innerHTML = `<p class="eyebrow">${tr(['Status', 'Estado'])}</p><h2>${tr(['This computer', 'Este ordenador'])}${r ? ` · <em>${dict(TXT_ES, PROFILES[r.profile].label)}</em>` : ''}</h2>
    ${r ? `<p class="muted">${dict(TXT_ES, PROFILES[r.profile].text)}. ${tr(['Measured just now in this browser.', 'Medido justo ahora en este navegador.'])}</p>
    <table class="stattab">${row(tr(['Processor', 'Procesador']), r.cores ? `${r.cores} ${tr(['logical cores', 'núcleos lógicos'])}` : '—', tr(['what the browser reports', 'lo que informa el navegador']))}
    ${row(tr(['Memory', 'Memoria']), r.memoryGB ? `${r.memoryGB >= 8 ? '≥ ' : ''}${r.memoryGB} GB` : '—', r.memoryGB ? (r.memoryGB === 8 ? tr(['most browsers report at most 8 GB', 'la mayoría de los navegadores informa como máximo 8 GB']) : tr(['as the browser reports it', 'según lo que informa el navegador'])) : tr(['not reported by this browser', 'no lo informa este navegador']))}
    ${row(tr(['FFT benchmark', 'Prueba de FFT']), `${r.bench.ms.toFixed(1)} ms`, tr([`a 256² complex FFT ≈ ${r.bench.gflops.toFixed(2)} GFLOP/s on one core`, `una FFT compleja de 256² ≈ ${r.bench.gflops.toFixed(2)} GFLOP/s en un solo núcleo`]))}
    ${row('WebGPU', r.webgpu ? r.webgpu.label : tr(['not available', 'no disponible']), r.webgpu ? tr([`buffers up to ${gb(r.webgpu.maxBufferMB / 1024)}`, `búferes de hasta ${gb(r.webgpu.maxBufferMB / 1024)}`]) : tr(['reconstructions and 4D-STEM run in JavaScript', 'las reconstrucciones y el 4D-STEM corren en JavaScript']))}
    ${row(tr(['Background thread', 'Hilo en segundo plano']), r.worker ? (sim.compute?.name === 'worker' ? tr(['running', 'en ejecución']) : tr(['available', 'disponible'])) : 'no', tr(['heavy loops run off the page', 'los bucles pesados corren fuera de la página']))}
    ${row(tr(['Storage', 'Almacenamiento']), r.storage ? tr([`${gb(r.storage.quotaGB)} available`, `${gb(r.storage.quotaGB)} disponibles`]) : '—', r.storage ? tr([`${r.storage.usageMB.toFixed(0)} MB used by this site`, `${r.storage.usageMB.toFixed(0)} MB usados por este sitio`]) : '')}
    </table>
    <p class="eyebrow">${tr(['Limits', 'Límites'])}</p>
    <label class="tog ${limitsOn() ? 'on' : ''}" id="limTog"><span></span>${tr(['Limit heavy simulations to this computer', 'Limitar las simulaciones pesadas a este ordenador'])}</label>
    <table class="stattab">${Object.entries(r.limits).map(([k, v]) => row(LIMIT_TEXT[k][0], tr([`up to ${LIMIT_TEXT[k][1](v)}`, `hasta ${LIMIT_TEXT[k][1](v)}`]), '')).join('')}</table>
    <p class="muted">${limitsOn() ? tr(['Settings above these are lowered.', 'Los valores por encima de estos se bajan.']) : tr(['Off: every setting is available, and heavy ones may take minutes.', 'Desactivado: todos los valores están disponibles, y los pesados pueden tardar minutos.'])} ${tr(['Scripts and the Python package are not limited.', 'Los scripts y el paquete de Python no están limitados.'])}</p>`
    : `<p class="muted">${tr(['Measuring…', 'Midiendo…'])}</p>`}
    ${f ? `<p class="eyebrow">${tr(['This technique at full scale', 'Esta técnica a escala completa'])}</p><p><b>${f.badge.label}</b> · ${f.badge.reason}</p>` : ''}
    <p class="eyebrow">${tr(['Lab computers (Tier 2)', 'Ordenadores de laboratorio (Nivel 2)'])}</p>
    ${lab || `<p class="muted">${checking ? tr(['Looking on this computer…', 'Buscando en este ordenador…']) : tr(['None found on ports 8799–8801.', 'No se encontró ninguno en los puertos 8799–8801.'])} ${tr(['To reconstruct on your own machine (NumPy, ASTRA or py4DSTEM, and its GPU):', 'Para reconstruir en tu propia máquina (NumPy, ASTRA o py4DSTEM, y su GPU):'])}</p><pre class="code">pip install -e tools/connect\ntemview-connect serve --adapter recon --port 8800</pre>`}
    <p><button class="chip" id="statRecheck">${tr(['Check again', 'Comprobar de nuevo'])}</button></p>`;
  m.querySelector('#limTog')?.addEventListener('click', () => { try { localStorage.setItem('temview-limits', limitsOn() ? 'off' : 'on'); } catch { /* private mode */ } applyLimits(); renderStatus(); refreshControls(); });
  m.querySelector('#statRecheck')?.addEventListener('click', () => { renderStatus(true); checkResources({ probe: true }); });
  m.querySelectorAll('[data-lab]').forEach((b) => b.addEventListener('click', () => {
    const c = RES.connectors.find((x) => x.url === b.dataset.lab);
    sim.remote = sim.remote?.url === c.url ? null : new RemoteBackend(c.url, c.desc);
    RES.limits = { ...RES.limits, ...(sim.remote ? { tomoN: 256, tomoIter: 100 } : {}) };
    if (!sim.remote) checkResources(); else { statusButton(); renderStatus(); refreshControls(); }
  }));
}
setTimeout(() => checkResources(), 2500); // measure once the exhibit has settled (no connector probing until Status opens)

// the gas column: scattering, the windows' bulge and burst margin, reactions (gas.js)
function gasNote() {
  const g = ENVW.gasNow(S, sim.temp()), G = sim.gasSt;
  if (!g) return '';
  if (G?.burst) return tr([`The windows burst at ${G.burst.p_bar.toFixed(2)} bar (they hold ${G.burst.burst_bar.toFixed(2)} bar): the column protection blanked the beam and the event is logged. Load a new cell.`, `Las ventanas reventaron a ${G.burst.p_bar.toFixed(2)} bar (aguantan ${G.burst.burst_bar.toFixed(2)} bar): la protección de la columna apagó el haz y el evento quedó registrado. Carga una celda nueva.`]);
  const c = g.col, parts = [`${GASX.GASES[g.cell.gas].label} ${tr(['at', 'a'])} ${g.cell.pMbar >= 100 ? `${(g.cell.pMbar / 1000).toFixed(2)} bar` : `${g.cell.pMbar.toPrecision(2)} mbar`} ${tr(['and', 'y'])} ${Math.round(g.cell.T)} K ${tr(['over', 'a lo largo de'])} ${g.pathA > 1e6 ? `${(g.pathA / 1e7).toFixed(1)} mm` : `${(g.pathA / 1e4).toFixed(1)} µm`}: ${c.N.toPrecision(2)} ${tr(['molecules per Å²', 'moléculas por Å²'])}, nσL = ${c.tau.toFixed(3)}, ${tr(['so', 'así que'])} ${(100 * (1 - c.transmitted)).toFixed(1)} % ${tr(['of the beam is scattered and images keep', 'del haz se dispersa y las imágenes conservan'])} ${(100 * c.transmitted).toFixed(1)} % ${tr(['of their contrast', 'de su contraste'])}.`];
  if (S.gcGeom !== 'open') { const Pb = LIQ.burstPressure({ a: (S.lcA / 2) * 1e-6, b: (S.lcB / 2) * 1e-6, t: (S.envWinT ?? 30) * 1e-9 }) / 1e5; parts.push(tr([`The windows bulge the path to ${(g.pathA / 1e4).toFixed(1)} µm (gap ${S.gcGap} µm); they burst at ${Pb.toFixed(1)} bar.`, `Las ventanas abultan el camino hasta ${(g.pathA / 1e4).toFixed(1)} µm (hueco de ${S.gcGap} µm); reventarían a ${Pb.toFixed(1)} bar.`])); }
  if (sim.temp() > 500) parts.push(tr([`At ${Math.round(sim.temp())} K the gas reacts:${S.spec === 'au' ? ` the gold has sintered by ${(G?.sinter ?? 0).toFixed(1)} Å${S.gcGas === 'O2' ? ' (faster in oxygen)' : ''}.` : S.spec === 'sto' ? ` SrTiO₃ is ${Math.round(100 * (G?.xi ?? 0))} % reduced (oxygen vacancies; ${S.gcGas === 'H2' || S.gcGas === 'CO' ? 'reducing gas' : S.gcGas === 'O2' ? 're-oxidising in oxygen' : 'an inert gas holds it'}): watch the O K edge.` : ' choose gold or SrTiO₃ to see sintering or reduction.'}`, `A ${Math.round(sim.temp())} K el gas reacciona:${S.spec === 'au' ? ` el oro ya ha sinterizado ${(G?.sinter ?? 0).toFixed(1)} Å${S.gcGas === 'O2' ? ' (más rápido en oxígeno)' : ''}.` : S.spec === 'sto' ? ` SrTiO₃ está reducido un ${Math.round(100 * (G?.xi ?? 0))} % (vacantes de oxígeno; ${S.gcGas === 'H2' || S.gcGas === 'CO' ? 'gas reductor' : S.gcGas === 'O2' ? 'reoxidándose en oxígeno' : 'un gas inerte lo mantiene'}): observa el borde O K.` : ' elige oro o SrTiO₃ para ver la sinterización o la reducción.'}`]))
  else parts.push(tr(['Heat it (heating holder) to drive reactions: gold sinters, SrTiO₃ loses oxygen in H₂ and takes it back in O₂.', 'Caliéntalo (portamuestras calefactor) para impulsar las reacciones: el oro sinteriza, SrTiO₃ pierde oxígeno en H₂ y lo recupera en O₂.']));
  if (sim.temp() > 500) parts.push(tr([`[sintering: ${dict(TXT_ES, KIN.LABEL_TEXT[KIN.PROCESS.sintering.label])}${KIN.P.sinter_A.label === 'calibrated' ? ` (${shortRef(KIN.CAL.profile?.datasets?.find((d) => d.id === KIN.CAL.profile.params.sinter_A?.dataset))})` : ''}; redox: ${dict(TXT_ES, KIN.LABEL_TEXT[KIN.PROCESS.redox.label])}${S.gcGas === 'O2' && S.spec === 'au' ? '; the faster sintering in oxygen is established for platinum, unverified for gold' : ''}]`, `[sinterización: ${dict(TXT_ES, KIN.LABEL_TEXT[KIN.PROCESS.sintering.label])}${KIN.P.sinter_A.label === 'calibrated' ? ` (${shortRef(KIN.CAL.profile?.datasets?.find((d) => d.id === KIN.CAL.profile.params.sinter_A?.dataset))})` : ''}; redox: ${dict(TXT_ES, KIN.LABEL_TEXT[KIN.PROCESS.redox.label])}${S.gcGas === 'O2' && S.spec === 'au' ? '; la sinterización más rápida en oxígeno está establecida para el platino, sin verificar para el oro' : ''}]`]));
  parts.push(tr([`Tilt up to ±${ENVW.maxTilt(S)}°.`, `Inclinación hasta ±${ENVW.maxTilt(S)}°.`]));
  return parts.join(' ');
}
// the experiment's observables: those that apply to this environment, specimen and technique (observables.js)
function renderObsPick(el) {
  const a = OBSX.applicable(S), sel = S.expObs?.length ? S.expObs : OBSX.suggested(S), sig = `${a.join()}|${sel.join()}`;
  if (el.dataset.sig === sig) return;
  el.dataset.sig = sig;
  el.innerHTML = `<div class="row"><label>${tr(['Measure each frame', 'Mide cada fotograma'])}</label></div><div class="obsgrid">${a.map((k) => `<label class="obsitem"><input type="checkbox" value="${k}"${sel.includes(k) ? ' checked' : ''}> ${OBSX.OBSERVABLES[k].label}${OBSX.OBSERVABLES[k].unit ? ` <small>(${OBSX.OBSERVABLES[k].unit})</small>` : ''}</label>`).join('')}</div>`;
  el.querySelectorAll('input').forEach((b) => b.addEventListener('change', () => { S.expObs = [...el.querySelectorAll('input:checked')].map((x) => x.value); renderObsPick(el); }));
}
// ---------------------------------------------------------------- calibration of the kinetics (insitu-cal.js)
let calFit = null; // the last fit of the user's series: { rows, model, col, profile }
const escH = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const pct = (u) => { const v = 100 * u; return v >= 100 ? `× ${(1 + u).toFixed(1)}` : `${v < 1 ? v.toPrecision(1) : v.toFixed(0)} %`; }; // large (log-scale) uncertainties as a factor
const shortRef = (d) => (d?.ref ? `${d.ref.split(',')[0].split(' ')[0]} ${d.ref.match(/(19|20)\d\d/)?.[0] ?? ''}`.trim() : d?.title ?? '');
function pickFile(accept, then) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = accept;
  inp.onchange = async () => { const f = inp.files?.[0]; if (f) then(await f.text(), f.name); };
  inp.click();
}
function renderCalib(el) {
  const prof = KIN.CAL.profile, user = KIN.isProfile(S.calibProfile) ? S.calibProfile : null;
  const sig = [S.calib, prof?.name, prof?.created, user?.created, calFit?.profile?.created, S.envCell, S.lcPrecursor, S.lcMetal, S.bsOn].join('|');
  if (el.dataset.sig === sig) return;
  el.dataset.sig = sig;
  const ds = Object.fromEntries((prof?.datasets ?? []).map((d) => [d.id, d]));
  const cal = Object.entries(KIN.P).filter(([, e]) => e.label === 'calibrated');
  const trend = Object.keys(KIN.P).filter((k) => KIN.P[k].label === 'trend');
  const keys = el.dataset.keys ?? '';
  el.innerHTML = `<div class="row"><label>${tr(['Kinetics calibrated to', 'Cinética calibrada con'])}</label></div>
    <select class="calSel"><option value="published"${S.calib === 'published' ? ' selected' : ''}>${tr(['Published in situ series (default)', 'Series in situ publicadas (por defecto)'])}</option><option value="none"${S.calib === 'none' ? ' selected' : ''}>${tr(['Nothing: the uncalibrated defaults', 'Nada: los valores por defecto sin calibrar'])}</option><option value="user"${S.calib === 'user' ? ' selected' : ''}${user ? '' : ' disabled'}>${user ? tr([`Mine: ${escH(user.name)}`, `La mía: ${escH(user.name)}`]) : tr(['Mine (fit or load a profile first)', 'La mía (ajusta o carga un perfil primero)'])}</option></select>
    ${cal.length ? `<table class="data caltab"><thead><tr><th>${tr(['Parameter', 'Parámetro'])}</th><th>${tr(['Value', 'Valor'])}</th><th>±</th><th>${tr(['From', 'De'])}</th></tr></thead><tbody>${cal.map(([k, e]) => { const d = ds[prof?.params?.[k]?.dataset]; return `<tr title="${escH(e.src)}"><td>${k}</td><td>${(+e.v).toPrecision(3)} ${escH(e.unit)}</td><td>${pct(e.unc)}</td><td>${escH(shortRef(d))}${d?.kind === 'user' ? tr([' (yours)', ' (tuya)']) : ''}</td></tr>`; }).join('')}</tbody></table>` : `<p class="note">${tr(['No calibrated parameters: every process runs on its literature or trend values.', 'Sin parámetros calibrados: cada proceso corre con sus valores de la literatura o de tendencia.'])}</p>`}
    <p class="note">${tr(['Still at trend, to calibrate with your own data: ', 'Aún en tendencia, para calibrar con tus propios datos: '])}${trend.join(', ')}.</p>
    <div class="row"><label>${tr(['Your own measurements (the digital twin)', 'Tus propias medidas (el gemelo digital)'])}</label></div>
    <p class="note">${tr(['Set up the experiment as you ran it (cell, precursor, gas, holder, timeline), download the template, put your measured values in it (t_s and the observable columns; T_K, if present, drives the model), then fit.', 'Configura el experimento tal como lo ejecutaste (celda, precursor, gas, portamuestras, línea de tiempo), descarga la plantilla, pon ahí tus valores medidos (las columnas t_s y el observable; T_K, si está, gobierna el modelo) y luego ajusta.'])}</p>
    <div class="row"><label>${tr(['Parameters to fit', 'Parámetros a ajustar'])}</label></div><input class="calKeys" type="text" placeholder="${tr(['empty: suggested from your columns (e.g. sinter_A, sinter_Ea)', 'vacío: se sugieren a partir de tus columnas (p. ej. sinter_A, sinter_Ea)'])}" value="${escH(keys)}">
    <div class="ctl buttons"><button class="btn calTpl">${tr(['Template CSV', 'Plantilla CSV'])}</button><button class="btn calFit">${tr(['Fit my series…', 'Ajustar mi serie…'])}</button><button class="btn calLoad">${tr(['Load profile…', 'Cargar perfil…'])}</button>${user ? `<button class="btn calSave">${tr(['Save my profile', 'Guardar mi perfil'])}</button>` : ''}</div>
    ${calFit ? `<canvas class="ivplot calplot" width="560" height="220" aria-label="${tr(['Your measured series against the calibrated model', 'Tu serie medida frente al modelo calibrado'])}"></canvas><p class="note">${calFitNote()}</p>` : ''}`;
  el.querySelector('.calSel').addEventListener('change', (e) => { S.calib = e.target.value; ICAL.syncCalibration(S); sim.invalidate('env'); refreshControls(); });
  el.querySelector('.calKeys').addEventListener('input', (e) => { el.dataset.keys = e.target.value; });
  el.querySelector('.calTpl').addEventListener('click', () => download(new Blob([ICAL.templateCSV(S)], { type: 'text/csv' }), `tem-view-series-template-${stamp()}.csv`));
  el.querySelector('.calLoad').addEventListener('click', () => pickFile('.json', (txt) => {
    try { const o = JSON.parse(txt); if (!KIN.isProfile(o)) throw new Error(tr(['not a temview-calibration profile', 'no es un perfil temview-calibration'])); S.calibProfile = o; S.calib = 'user'; ICAL.syncCalibration(S); sim.invalidate('env'); el.dataset.sig = ''; refreshControls(); voice.flash(`<b>${tr(['Calibration loaded', 'Calibración cargada'])}</b><p>${escH(o.name)}: ${Object.keys(o.params).length} ${tr(['parameters', 'parámetros'])}.</p>`, 4000); }
    catch (err) { voice.flash(`<b>${tr(['Could not load the profile', 'No se pudo cargar el perfil'])}</b><p>${escH(err.message ?? err)}</p>`, 5000); }
  }));
  el.querySelector('.calSave')?.addEventListener('click', () => download(new Blob([JSON.stringify(user, null, 2)], { type: 'application/json' }), `tem-view-calibration-${stamp()}.json`));
  el.querySelector('.calFit').addEventListener('click', () => pickFile('.csv,.tsv,.txt', (txt, name) => {
    let ser;
    try { ser = ICAL.parseSeriesCSV(txt); } catch (err) { voice.flash(`<b>${tr(['Could not read', 'No se pudo leer'])} ${escH(name)}</b><p>${escH(err.message ?? err)}</p>`, 5000); return; }
    const cols = ICAL.seriesColumns(ser.rows), typed = (el.dataset.keys ?? '').split(/[\s,]+/).filter(Boolean);
    const fitKeys = typed.length ? typed : ICAL.suggestFit(S, cols);
    if (!cols.length || !fitKeys.length) { voice.flash(`<b>${tr(['Nothing to fit', 'Nada que ajustar'])}</b><p>${cols.length ? tr(['Name the parameters to fit.', 'Nombra los parámetros a ajustar.']) : tr([`No observable columns (${ser.ignored.join(', ') || 'only time'}).`, `Sin columnas de observable (${ser.ignored.join(', ') || 'solo tiempo'}).`])}</p>`, 5000); return; }
    const bad = fitKeys.filter((k) => !KIN.P[k]);
    if (bad.length) { voice.flash(`<b>${tr(['Unknown parameters', 'Parámetros desconocidos'])}</b><p>${escH(bad.join(', '))}</p>`, 5000); return; }
    voice.flash(`<b>${tr(['Fitting', 'Ajustando'])}</b><p>${fitKeys.join(', ')} ${tr(['to', 'a'])} ${ser.rows.length} ${tr(['points of', 'puntos de'])} ${cols.join(', ')}…</p>`, 3000);
    setTimeout(() => {
      try {
        const d = ICAL.userDataset(S, { rows: ser.rows, fitKeys, title: `${S.expName || tr(['My series', 'Mi serie'])} (${name})` });
        const base = S.calib === 'none' ? null : S.calib === 'user' && user ? user : ICAL.PUBLISHED;
        const { profile } = ICAL.fit([d], { base, name: S.expName || tr([`My calibration (${name})`, `Mi calibración (${name})`]) });
        S.calibProfile = profile; S.calib = 'user'; ICAL.syncCalibration(S); sim.invalidate('env');
        const model = ICAL.simulateSeries(S, ser.rows.map((r) => r.t), { inputs: ser.rows });
        calFit = { rows: ser.rows, model, col: cols[0], cols, keys: fitKeys, profile };
        el.dataset.sig = ''; refreshControls();
      } catch (err) { voice.flash(`<b>${tr(['The fit failed', 'El ajuste falló'])}</b><p>${escH(err.message ?? err)}</p>`, 6000); }
    }, 30);
  }));
  const cv = el.querySelector('.calplot');
  if (cv) drawCalFit(cv);
}
function calFitNote() {
  const f = calFit.profile.fit, p = calFit.profile.params;
  return tr([`Fitted ${calFit.keys.map((k) => `${k} = ${(+p[k].v).toPrecision(3)} ± ${pct(p[k].unc)}`).join(', ')} to ${f.points} points (${calFit.cols.join(', ')}); reduced χ² ${f.reduced_chi2}${f.points < 3 * calFit.keys.length ? `: too few points to judge the fit (${f.points} for ${calFit.keys.length} parameter${calFit.keys.length > 1 ? 's' : ''}; aim for at least ${3 * calFit.keys.length})` : f.reduced_chi2 > 3 ? ': the model does not describe these data well (or the σ is too small)' : ''}. Applied as “Mine”; it saves with the session. Points: your data; line: the calibrated model.`,
  `Se ajustaron ${calFit.keys.map((k) => `${k} = ${(+p[k].v).toPrecision(3)} ± ${pct(p[k].unc)}`).join(', ')} a ${f.points} puntos (${calFit.cols.join(', ')}); χ² reducido ${f.reduced_chi2}${f.points < 3 * calFit.keys.length ? `: demasiados pocos puntos para juzgar el ajuste (${f.points} para ${calFit.keys.length} parámetro${calFit.keys.length > 1 ? 's' : ''}; apunta al menos a ${3 * calFit.keys.length})` : f.reduced_chi2 > 3 ? ': el modelo no describe bien estos datos (o la σ es demasiado pequeña)' : ''}. Se aplicó como «La mía»; se guarda con la sesión. Puntos: tus datos; línea: el modelo calibrado.`]);
}
function drawCalFit(cv) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, { rows, model, col } = calFit, pad = 34;
  g.clearRect(0, 0, W, H); g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(0, 0, W, H);
  const pts = rows.filter((r) => Number.isFinite(r[col])), vs = [...pts.map((r) => r[col]), ...model.map((r) => r[col]).filter(Number.isFinite)];
  if (!pts.length) return;
  const t0 = rows[0].t, t1 = rows.at(-1).t || 1, lo = Math.min(...vs), hi = Math.max(...vs), sp = hi - lo || 1;
  const X = (t) => pad + ((t - t0) / (t1 - t0 || 1)) * (W - pad - 8), Y = (v) => H - 20 - ((v - lo) / sp) * (H - 34);
  g.strokeStyle = '#6fd6ff'; g.lineWidth = 2; g.beginPath();
  model.forEach((r, i) => { if (Number.isFinite(r[col])) (i ? g.lineTo : g.moveTo).call(g, X(r.t), Y(r[col])); }); g.stroke();
  g.fillStyle = '#ffb45e';
  for (const r of pts) { g.beginPath(); g.arc(X(r.t), Y(r[col]), 2.5, 0, 2 * Math.PI); g.fill(); }
  g.fillStyle = '#c9d1d9'; g.font = '11px system-ui';
  g.fillText(`${OBSX.OBSERVABLES[col]?.label ?? col} (${OBSX.OBSERVABLES[col]?.unit ?? ''}): ${lo.toPrecision(3)} – ${hi.toPrecision(3)}`, pad, 13);
  g.fillText(`${t0.toFixed(0)} s`, pad, H - 5); g.fillText(`${t1.toFixed(0)} s`, W - 50, H - 5);
}
// the observables against time while the movie records (each scaled to its own range)
const OBS_COLORS = ['#6fd6ff', '#ffb45e', '#b59bff', '#7ee08a', '#ff7a90', '#e9edf2'];
function drawObs(cv) {
  const M = sim.movie, g = cv.getContext('2d'), W = cv.width, H = cv.height;
  g.clearRect(0, 0, W, H); g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(0, 0, W, H);
  if (!M?.meta.length) return;
  const keys = Object.keys(M.meta[0].obs ?? {}).slice(0, 6), t1 = Math.max(M.plan.duration_s, 1e-6), X = (t) => 10 + (t / t1) * (W - 20);
  g.font = '16px system-ui, sans-serif';
  keys.forEach((k, i) => {
    const v = M.meta.map((m) => m.obs?.[k]).filter((x) => x != null && isFinite(x)), lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || Math.abs(hi) || 1, Y = (x) => H - 24 - ((x - lo) / span) * (H - 48);
    g.strokeStyle = OBS_COLORS[i]; g.lineWidth = 2; g.beginPath();
    M.meta.forEach((m, j) => { const x = m.obs?.[k]; if (x == null || !isFinite(x)) return; j ? g.lineTo(X(m.t), Y(x)) : g.moveTo(X(m.t), Y(x)); });
    g.stroke();
    const lab = `${OBSX.OBSERVABLES[k].label}: ${lo.toPrecision(3)}–${hi.toPrecision(3)} ${OBSX.OBSERVABLES[k].unit}`;
    g.fillStyle = 'rgba(5,7,11,0.75)'; g.fillRect(8, 4 + 18 * i, g.measureText(lab).width + 8, 18);
    g.fillStyle = OBS_COLORS[i]; g.fillText(lab, 12, 18 + 18 * i);
  });
  g.fillStyle = '#8a94a3'; g.fillText(`t = 0–${t1} s`, W - 110, H - 6);
}
// the movie's timeline: the ramps, each removable, and a row to add one
function renderTimeline(el) {
  const tl = S.timeline ?? [], q = Object.entries(INSITU.QUANTITIES);
  el.innerHTML = `<div class="row"><label>${tr(["Timeline (from the movie's start)", 'Línea de tiempo (desde el inicio de la película)'])}</label></div>${tl.length ? tl.map((s, i) => `<div class="tlRow"><span>${INSITU.QUANTITIES[s.key].label} → ${s.to} ${INSITU.QUANTITIES[s.key].unit}, ${s.t0}–${s.t1} s</span><button class="btn tlDel" data-i="${i}" aria-label="${tr(['Remove this ramp', 'Quitar esta rampa'])}">✕</button></div>`).join('') : `<p class="note">${tr(['No changes: the environment holds.', 'Sin cambios: el entorno se mantiene.'])}</p>`}
    <div class="tlAddRow"><select class="tlKey">${q.map(([k, v]) => `<option value="${k}">${v.label} (${v.unit})</option>`).join('')}</select><input class="tlTo" type="number" step="any" value="${q[0][1].def}" aria-label="${tr(['Target value', 'Valor objetivo'])}"><input class="tlT0" type="number" min="0" step="any" value="0" aria-label="${tr(['Start (s)', 'Inicio (s)'])}"><input class="tlT1" type="number" min="0" step="any" value="${Math.round(S.movDur / 2)}" aria-label="${tr(['End (s)', 'Fin (s)'])}"><button class="btn" data-act="tlAdd">${tr(['Add ramp', 'Añadir rampa'])}</button></div>`;
  const setTo = (key) => { const Q = INSITU.QUANTITIES[key], old = el.querySelector('.tlTo'), nw = document.createElement(Q.choices ? 'select' : 'input'); nw.className = 'tlTo'; nw.setAttribute('aria-label', tr(['Target value', 'Valor objetivo'])); if (Q.choices) nw.innerHTML = Q.choices.map((g) => `<option value="${g}">${g}</option>`).join(''); else { nw.type = 'number'; nw.step = 'any'; } nw.value = Q.def; old.replaceWith(nw); };
  el.querySelector('.tlKey').addEventListener('change', (e) => setTo(e.target.value));
  el.querySelector('[data-act="tlAdd"]').addEventListener('click', (e) => action('tlAdd', e.target));
  el.querySelectorAll('.tlDel').forEach((b) => b.addEventListener('click', () => { S.timeline = tl.filter((_, i) => i !== +b.dataset.i); renderTimeline(el); }));
}
// the movie: progress, what is kept, the environment and the drift now
function movieNote() {
  const M = sim.movie, p = INSITU.moviePlan(S.movDur, S.movFps);
  const plan = tr([`${p.frames} frames (${S.movDur} s at ${S.movFps} fps)${p.every > 1 ? `; the browser keeps every ${p.every}th (${p.kept}), the estimate covers all` : ''}. Timeline: ${INSITU.describe(S.timeline)}.${S.timeline?.some((x) => x.key === 'tempSet') && S.holder !== 'heat' ? ' Temperature ramps need the heating holder (or a cryo holder within its range).' : ''}`, `${p.frames} fotogramas (${S.movDur} s a ${S.movFps} fps)${p.every > 1 ? `; el navegador conserva cada ${p.every}º (${p.kept}), la estimación los cubre todos` : ''}. Línea de tiempo: ${INSITU.describe(S.timeline)}.${S.timeline?.some((x) => x.key === 'tempSet') && S.holder !== 'heat' ? ' Las rampas de temperatura necesitan el portamuestras calefactor (o uno criogénico dentro de su rango).' : ''}`]);
  if (!M) return `${plan} ${tr(['Recording runs in simulated time, one frame interval per step; export it with Export data.', 'La grabación corre en tiempo simulado, un intervalo de fotograma por paso; expórtala con Exportar datos.'])}`;
  const m = M.meta.at(-1), d = m ? Math.hypot(...m.drift_A) : 0;
  return `${M.rec ? tr(['Recording', 'Grabando']) : tr(['Recorded', 'Grabado'])} ${M.frames.length} ${tr(['of', 'de'])} ${M.plan.kept} ${tr(['frames', 'fotogramas'])}${m ? tr([` (t = ${m.t.toFixed(1)} s, ${m.T_K.toFixed(0)} K${S.envCell === 'gas' ? `, ${m.gcP.toPrecision(3)} mbar` : ''}${m.V_specimen !== undefined ? `, ${m.V_specimen.toFixed(2)} V on the specimen` : ''}; drifted ${d.toFixed(1)} Å, now ${m.drift_speed_A_s.toFixed(2)} Å/s)`, ` (t = ${m.t.toFixed(1)} s, ${m.T_K.toFixed(0)} K${S.envCell === 'gas' ? `, ${m.gcP.toPrecision(3)} mbar` : ''}${m.V_specimen !== undefined ? `, ${m.V_specimen.toFixed(2)} V en la muestra` : ''}; deriva de ${d.toFixed(1)} Å, ahora ${m.drift_speed_A_s.toFixed(2)} Å/s)`]) : ''}. ${M.rec ? '' : tr(['Export data writes the frames with each frame\'s time, environment and true drift.', 'Exportar datos escribe los fotogramas con su hora, su entorno y su deriva real.'])}`;
}
// the biasing chip (bias.js): operating point, where the source limits, failures, heating, the field at the beam
const fmtA = (a) => { const v = Math.abs(a); return v === 0 ? '0 A' : v >= 1e-3 ? `${(a * 1e3).toPrecision(3)} mA` : v >= 1e-6 ? `${(a * 1e6).toPrecision(3)} µA` : v >= 1e-9 ? `${(a * 1e9).toPrecision(3)} nA` : `${(a * 1e12).toPrecision(3)} pA`; };
const fmtOhm = (r) => (r >= 1e9 ? `${(r / 1e9).toPrecision(3)} GΩ` : r >= 1e6 ? `${(r / 1e6).toPrecision(3)} MΩ` : r >= 1e3 ? `${(r / 1e3).toPrecision(3)} kΩ` : `${(+r).toPrecision(3)} Ω`);
function biasNote() {
  const B = sim.biasSt, o = B?.op;
  if (!o) return '';
  const parts = [];
  if (B.open) parts.push(tr([`The circuit is open (${B.events.filter((e) => /burn|opened/.test(e.event)).map((e) => e.event).join(', ') || 'failed'}): no current flows. Load a new chip.`, `El circuito está abierto (${B.events.filter((e) => /burn|opened/.test(e.event)).map((e) => e.event).join(', ') || 'falló'}): no circula corriente. Carga un chip nuevo.`]));
  parts.push(tr([`Source ${o.Vsrc.toFixed(3)} V, ${fmtA(o.I)}${o.limited === 'compliance' ? ' (in compliance: the source holds the current at its limit)' : o.limited === 'voltage' ? ` (at the ${BIASX.MAX_V} V limit)` : ''}. Specimen ${fmtOhm(o.R)}: ${o.Vspec.toFixed(3)} V across it; the ${BIASX.LAYOUTS[S.bsLayout].sense ? 'sense contacts read' : 'two-terminal readback (contacts included) reads'} ${o.Vmeas.toFixed(3)} V.`,
  `Fuente ${o.Vsrc.toFixed(3)} V, ${fmtA(o.I)}${o.limited === 'compliance' ? ' (en cumplimiento: la fuente mantiene la corriente en su límite)' : o.limited === 'voltage' ? ` (en el límite de ${BIASX.MAX_V} V)` : ''}. Muestra ${fmtOhm(o.R)}: ${o.Vspec.toFixed(3)} V a través de ella; la ${BIASX.LAYOUTS[S.bsLayout].sense ? 'lectura por contactos de medida' : 'lectura en dos terminales (contactos incluidos)'} da ${o.Vmeas.toFixed(3)} V.`]));
  parts.push(tr([`Field ${(Math.abs(o.Vspec) / S.bsGap).toPrecision(3)} V/µm in the gap, ${(o.Epk / 1e6).toPrecision(3)} MV/m at its peak (breakdown at ${S.bsEbd} MV/m)${B.broken ? ': it broke down, and a conducting filament now shorts the gap' : ''}.`,
  `Campo ${(Math.abs(o.Vspec) / S.bsGap).toPrecision(3)} V/µm en el hueco, ${(o.Epk / 1e6).toPrecision(3)} MV/m en su pico (ruptura a ${S.bsEbd} MV/m)${B.broken ? ': se rompió el dieléctrico y un filamento conductor ahora cortocircuita el hueco' : ''}.`]));
  if (o.P > 1e-7) parts.push(tr([`Joule heating ${(o.P * 1e3).toPrecision(2)} mW: +${B.dT.toFixed(1)} K.`, `Calentamiento de Joule ${(o.P * 1e3).toPrecision(2)} mW: +${B.dT.toFixed(1)} K.`]));
  const g = sim.biasGrad(), b = sim.biasBeta();
  parts.push(tr([`At the beam: phase gradient ${(Math.hypot(...g) * 1e4).toPrecision(2)} mrad/nm, deflection ${(Math.hypot(...b) * 1e6).toPrecision(2)} µrad${S.bsStray ? ' (mostly the stray field around the chip)' : ''}. Off-axis holography, Lorentz and DPC (4D-STEM centre of mass) read it; images move by Δf·β, patterns by β.`,
  `En el haz: gradiente de fase ${(Math.hypot(...g) * 1e4).toPrecision(2)} mrad/nm, desviación ${(Math.hypot(...b) * 1e6).toPrecision(2)} µrad${S.bsStray ? ' (sobre todo por el campo parasitario alrededor del chip)' : ''}. La holografía fuera de eje, Lorentz y DPC (centro de masa del 4D-STEM) lo leen; las imágenes se mueven por Δf·β, los patrones por β.`]));
  if (B.echem) parts.push(tr([`Under liquid the working electrode sits at ${(o.Vspec / 2).toFixed(2)} V: ${B.echem.rate > 0.01 ? 'gold deposits' : B.echem.rate < -0.01 ? 'gold dissolves' : 'no net reaction'} (${B.echem.rate.toFixed(2)} Å/s) [${KIN.LABEL_TEXT[KIN.PROCESS.electrochemistry.label]}].`,
  `Bajo líquido el electrodo de trabajo está a ${(o.Vspec / 2).toFixed(2)} V: ${B.echem.rate > 0.01 ? 'se deposita oro' : B.echem.rate < -0.01 ? 'el oro se disuelve' : 'sin reacción neta'} (${B.echem.rate.toFixed(2)} Å/s) [${KIN.LABEL_TEXT[KIN.PROCESS.electrochemistry.label]}].`]));
  const ev = B.events.at(-1);
  if (ev) parts.push(tr([`Last event: ${ev.event} at t = ${ev.t.toFixed(1)} s.`, `Último evento: ${ev.event} en t = ${ev.t.toFixed(1)} s.`]));
  parts.push(tr([`Tilt up to ±${ENVW.maxTilt(S)}°.`, `Inclinación hasta ±${ENVW.maxTilt(S)}°.`]));
  return parts.join(' ');
}
// the I–V trace (readback voltage against current) on a small canvas
function drawIV(cv) {
  const B = sim.biasSt, g = cv.getContext('2d'), W = cv.width, H = cv.height, tr = B?.trace ?? [];
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(0, 0, W, H);
  const vm = Math.max(0.1, ...tr.map((p) => Math.abs(p[0]))), im = Math.max(1e-9, ...tr.map((p) => Math.abs(p[1])));
  const X = (v) => W / 2 + (v / vm) * (W / 2 - 24), Y = (i) => H / 2 - (i / im) * (H / 2 - 18);
  g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.stroke();
  g.strokeStyle = '#6fd6ff'; g.lineWidth = 2; g.beginPath();
  tr.forEach((p, k) => (k ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))));
  g.stroke();
  if (tr.length) { const p = tr.at(-1); g.fillStyle = '#ffb45e'; g.beginPath(); g.arc(X(p[0]), Y(p[1]), 4, 0, 2 * Math.PI); g.fill(); }
  g.fillStyle = '#8a94a3'; g.font = '18px system-ui, sans-serif';
  g.fillText(`I (±${fmtA(im)})`, W / 2 + 6, 18); g.fillText(`V (±${vm.toPrecision(2)} V)`, W - 150, H / 2 - 6);
}
// the window type in effect: the liquid cell's own, else the chosen one (sinx when none is chosen, for the slider)
function winKey() { return ENVW.windowsOf(S)?.key ?? 'sinx'; }
// the liquid cell's state: bulge, burst margin, the liquid here, radiolysis, resolution (liquid.js)
function liquidNote() {
  const c = LIQ.cellOf(S), L = sim.liq, n = sim.liquidNow();
  if (!c) return '';
  if (L?.burst) return tr([`The window burst at ${L.burst.dP_bar.toFixed(2)} bar (it holds ${L.burst.burst_bar.toFixed(2)} bar): the column protection blanked the beam and the event is logged. Load a new cell.`, `La ventana reventó a ${L.burst.dP_bar.toFixed(2)} bar (aguantaba ${L.burst.burst_bar.toFixed(2)} bar): la protección de la columna apagó el haz y el evento quedó registrado. Carga una celda nueva.`]);
  const parts = [];
  if (c.pockets) parts.push(tr([`Graphene traps the liquid in pockets ~${S.lcPocket} nm across and ~${Math.round(S.lcPocket / 4)} nm high: ${c.inPocket ? `${(c.thicknessA / 10).toFixed(0)} nm of liquid here` : 'no pocket here: move the stage to find one'}. No bulging; the best resolution, and graphene scavenges radicals.`,
  `El grafeno atrapa el líquido en bolsas de ~${S.lcPocket} nm de ancho y ~${Math.round(S.lcPocket / 4)} nm de alto: ${c.inPocket ? `${(c.thicknessA / 10).toFixed(0)} nm de líquido aquí` : 'no hay bolsa aquí: mueve el platino para encontrar una'}. Sin abultamiento; la mejor resolución, y el grafeno atrapa los radicales.`]));
  else parts.push(tr([`Each window bows ${(c.w * 1e6).toFixed(2)} µm at its centre (stress ${(c.stress / 1e9).toFixed(2)} GPa; it bursts at ${(c.burstP / 1e5).toFixed(1)} bar). ${c.onWin ? `Liquid here: ${(c.thicknessA / 1e4).toFixed(2)} µm (spacer ${S.lcGap} nm + bulge).` : 'The stage is on the silicon frame: move onto the window.'}`,
  `Cada ventana se abomba ${(c.w * 1e6).toFixed(2)} µm en su centro (tensión ${(c.stress / 1e9).toFixed(2)} GPa; reventaría a ${(c.burstP / 1e5).toFixed(1)} bar). ${c.onWin ? `Líquido aquí: ${(c.thicknessA / 1e4).toFixed(2)} µm (separador de ${S.lcGap} nm + abombamiento).` : 'El platino está sobre el marco de silicio: muévelo sobre la ventana.'}`]));
  const rn = LIQ.radiolysisNow(S, S.kV, L?.res ?? 0), sat = rn.sat, thr = LIQ.bubbleThresholdGy(S, S.kV) / LIQ.doseRateGy(1, S.kV);
  const fill = LIQ.reservoirRate(S, S.kV, L?.res ?? 0, n?.tA), toSat = fill > 0 && (L?.res ?? 0) < sat ? (sat - (L?.res ?? 0)) / fill : Infinity;
  parts.push(tr([`Radiolysis (${+(rn.D / 1e6).toPrecision(2)} MGy/s): H₂ in the beam ${+(1e6 * rn.ss.H2).toPrecision(2)} µM, ${(100 * rn.ss.H2 / sat).toFixed(0)} % of its solubility; pH ${(-Math.log10(rn.ss.Hp)).toFixed(1)}, H₂O₂ ${+(1e6 * rn.ss.H2O2).toPrecision(2)} µM.${c.pockets ? ' The pocket is closed: its products stay in it.' : ` The rest of the cell holds ${+(1e6 * (L?.res ?? 0)).toPrecision(2)} µM H₂${S.lcClass === 'sinxFlow' ? ', flushed by the flow' : isFinite(toSat) ? `, saturated in ~${toSat > 120 ? `${(toSat / 60).toFixed(0)} min` : `${toSat.toFixed(0)} s`} at this dose rate` : ''}. Bubbles at once above ${+thr.toPrecision(2)} e⁻/Å²/s.`}${(L?.ratio ?? 0) > 1 ? ` Supersaturated: bubbles form (${L?.bubbles.length ?? 0} in view).` : ''}${S.lcPrecursor ? ` The particles have grown ${(L?.grow ?? 0).toFixed(1)} Å.` : ''} [${KIN.LABEL_TEXT[KIN.PROCESS.radiolysis.label]}${S.lcPrecursor ? `; growth: ${KIN.LABEL_TEXT[KIN.PROCESS.growth.label]}` : ''}]`,
  `Radiólisis (${+(rn.D / 1e6).toPrecision(2)} MGy/s): H₂ en el haz ${+(1e6 * rn.ss.H2).toPrecision(2)} µM, ${(100 * rn.ss.H2 / sat).toFixed(0)} % de su solubilidad; pH ${(-Math.log10(rn.ss.Hp)).toFixed(1)}, H₂O₂ ${+(1e6 * rn.ss.H2O2).toPrecision(2)} µM.${c.pockets ? ' La bolsa está cerrada: sus productos se quedan dentro.' : ` El resto de la celda contiene ${+(1e6 * (L?.res ?? 0)).toPrecision(2)} µM H₂${S.lcClass === 'sinxFlow' ? ', arrastrado por el flujo' : isFinite(toSat) ? `, saturado en ~${toSat > 120 ? `${(toSat / 60).toFixed(0)} min` : `${toSat.toFixed(0)} s`} a esta tasa de dosis` : ''}. Burbujas de inmediato por encima de ${+thr.toPrecision(2)} e⁻/Å²/s.`}${(L?.ratio ?? 0) > 1 ? ` Supersaturado: se forman burbujas (${L?.bubbles.length ?? 0} a la vista).` : ''}${S.lcPrecursor ? ` Las partículas han crecido ${(L?.grow ?? 0).toFixed(1)} Å.` : ''} [${KIN.LABEL_TEXT[KIN.PROCESS.radiolysis.label]}${S.lcPrecursor ? `; crecimiento: ${KIN.LABEL_TEXT[KIN.PROCESS.growth.label]}` : ''}]`]));
  if (S.lcPrecursor) {
    const nt = LIQ.nucleationThreshold(S, S.kV), ind = LIQ.induction(S, S.kV), Mt = KIN.metalOf(S), [ck] = Mt.nuc;
    parts.push(tr([`Nucleation of ${Mt.name} (from ${Mt.salt}): none below ${isFinite(nt) ? `${+nt.toPrecision(2)} e⁻/Å²/s` : 'any dose rate here'}; ${isFinite(ind.t_s) ? `at this dose rate after ${+ind.t_s.toPrecision(2)} s (${+ind.dose_e_A2.toPrecision(3)} e⁻/Å²)` : 'not at this dose rate'}. ${L?.nucleated != null ? `Nucleated at ${L.nucleated.toFixed(1)} s.` : `Reduced metal at ${(100 * (L?.supersat ?? 0)).toFixed(0)} % of what it takes.`} [${KIN.P[ck].label === 'calibrated' ? `calibrated: ${shortRef(KIN.CAL.profile?.datasets?.find((d) => d.id === KIN.CAL.profile.params[ck]?.dataset))}` : KIN.LABEL_TEXT.trend}]`,
    `Nucleación de ${Mt.name} (a partir de ${Mt.salt}): ninguna por debajo de ${isFinite(nt) ? `${+nt.toPrecision(2)} e⁻/Å²/s` : 'cualquier tasa de dosis aquí'}; ${isFinite(ind.t_s) ? `a esta tasa de dosis después de ${+ind.t_s.toPrecision(2)} s (${+ind.dose_e_A2.toPrecision(3)} e⁻/Å²)` : 'no a esta tasa de dosis'}. ${L?.nucleated != null ? `Nucleó en ${L.nucleated.toFixed(1)} s.` : `Metal reducido al ${(100 * (L?.supersat ?? 0)).toFixed(0)} % de lo necesario.`} [${KIN.P[ck].label === 'calibrated' ? `calibrado: ${shortRef(KIN.CAL.profile?.datasets?.find((d) => d.id === KIN.CAL.profile.params[ck]?.dataset))}` : KIN.LABEL_TEXT.trend}]`]));
  }
  if (n?.tA > 0) {
    const tb = LIQ.temBlur(n.tA, n.below, S.kV, { Cc: (S.profile.Cc ?? 1.4) * 1e7, lambdaA: 10 * P.imfp(S.kV, 7.4) });
    parts.push(tr([`Resolution: STEM ≈ ${Math.max(0.1, LIQ.stemBlur(n.above, S.kV)).toFixed(1)} nm (probe broadening above the particle), TEM ≈ ${S.lcFilter ? tb.elastic.toFixed(1) : Math.max(tb.elastic, tb.chromatic * tb.inelasticShare).toFixed(1)} nm (${S.lcFilter ? 'zero loss only' : `${Math.round(100 * tb.inelasticShare)} % of the electrons lost energy: chromatic blur`}). Tilt up to ±${ENVW.maxTilt(S)}°.`,
    `Resolución: STEM ≈ ${Math.max(0.1, LIQ.stemBlur(n.above, S.kV)).toFixed(1)} nm (ensanchamiento de la sonda sobre la partícula), TEM ≈ ${S.lcFilter ? tb.elastic.toFixed(1) : Math.max(tb.elastic, tb.chromatic * tb.inelasticShare).toFixed(1)} nm (${S.lcFilter ? 'solo pérdida cero' : `${Math.round(100 * tb.inelasticShare)} % de los electrones perdió energía: desenfoque cromático`}). Inclinación hasta ±${ENVW.maxTilt(S)}°.`]));
  }
  return parts.join(' ');
}
// the environment in one line: holder, windows and what they add (environment.js)
function envNote() {
  const W = ENVW.windowsOf(S), e = ENVW.envOf(S);
  if (!W) return tr([`${e.short}: tilts to ±${e.maxTilt}°${e.cryo ? ', cools the specimen' : ''}. Add windows to see what a cell's membranes do to every technique.`, `${e.short}: se inclina hasta ±${e.maxTilt}°${e.cryo ? ', enfría la muestra' : ''}. Añade ventanas para ver qué hacen las membranas de una celda con cada técnica.`]);
  const tau = ENVW.inelastic(S)[0].tau, f = ENVW.scatteredFraction(S);
  return tr([`${W.w.label} windows, 2 × ${(W.each / 10).toFixed(W.w.unit === 'layers' ? 2 : 0)} nm in the beam path: they add t/λ ≈ ${tau.toFixed(2)} (EELS plural scattering, ${Object.keys(W.w.frac).join(' and ')} edges, EDS lines), scatter ${Math.round(100 * f)} % of the beam into a diffuse background, and add amorphous phase noise to images. Tilting lengthens the path through them. ${e.short} tilts to ±${e.maxTilt}°.`,
  `Ventanas de ${W.w.label}, 2 × ${(W.each / 10).toFixed(W.w.unit === 'layers' ? 2 : 0)} nm en el camino del haz: añaden t/λ ≈ ${tau.toFixed(2)} (dispersión múltiple en EELS, bordes ${Object.keys(W.w.frac).join(' y ')}, líneas EDS), dispersan el ${Math.round(100 * f)} % del haz hacia un fondo difuso y añaden ruido de fase amorfo a las imágenes. Inclinar alarga el camino a través de ellas. ${e.short} se inclina hasta ±${e.maxTilt}°.`]);
}

// ------------------------------------------------------------------ Tier 3: job bundles and results (bundle.js)
async function exportBundle() {
  try {
    const runner = await fetch(new URL('../tools/hpc/run_job.py', import.meta.url)).then((r) => (r.ok ? r.text() : ''));
    const v = new URL(import.meta.url).searchParams.get('v') ?? 'dev';
    const { files, job } = await buildBundle(S, sim, { runner, abtemRequest, version: v });
    const { zip } = await import('./npy.js');
    download(new Blob([zip(files)], { type: 'application/zip' }), `tem-view-job-${S.mode}-${stamp()}.zip`);
    voice.flash(tr([`<b>HPC bundle</b><p>${job.technique}: ${job.engine.kind === 'insitu' ? `in situ movie (${job.data.arrays.movie[0]} frames), drift correction` : job.engine.name}${job.data && job.engine.kind !== 'insitu' ? ', with the recorded tilt series' : ''}. Unzip on the cluster, build the image once, then <code>sbatch run.slurm</code>. Load results/result.npz back here.</p>`, `<b>Bundle HPC</b><p>${job.technique}: ${job.engine.kind === 'insitu' ? `película in situ (${job.data.arrays.movie[0]} fotogramas), corrección de deriva` : job.engine.name}${job.data && job.engine.kind !== 'insitu' ? ', con la serie de inclinaciones registrada' : ''}. Descomprime en el clúster, construye la imagen una vez y luego <code>sbatch run.slurm</code>. Carga aquí results/result.npz.</p>`]), 6000);
  } catch (e) { voice.flash(tr([`<b>No bundle</b><p>${String(e.message ?? e)}</p>`, `<b>Sin bundle</b><p>${String(e.message ?? e)}</p>`]), 5000); }
}
let lastImport = null;
function pickResults() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.npz,.zip';
  inp.onchange = async () => { const f = inp.files?.[0]; if (f) loadResults(await f.arrayBuffer(), f.name); };
  inp.click();
}
async function loadResults(buf, name) {
  try {
    const r = await readResults(buf), pv = r.meta.provenance ?? {};
    const vol = Object.entries(r.arrays).find(([, a]) => a.shape.length === 3 && a.shape[0] === a.shape[1] && a.shape[1] === a.shape[2]);
    lastImport = { name, kind: r.kind, technique: r.meta.technique ?? null, provenance: pv, arrays: Object.fromEntries(Object.entries(r.arrays).map(([k, a]) => [k, a.shape])) };
    if (vol) {
      if (S.mode !== 'tomo') setMode('tomo');
      const res = sim.importVolume(vol[1].data, vol[1].shape[0], r.meta);
      lastImport.shown = `${vol[0]} in the tomography viewer${res.resampled ? ` (resampled to ${res.N}³)` : ''}`;
    } else if (r.arrays.drift_measured_A || r.arrays.time_s) { // an in situ movie processed on a cluster (run_job.py insitu)
      const F = r.arrays.time_s?.shape[0] ?? 0;
      lastImport.shown = `in situ movie, ${F} frames${pv.drift_rms_error_A != null ? `, drift corrected (RMS ${pv.drift_rms_error_A} Å from the true drift)` : ''}: open the aligned frames, their sum and the per-frame environment in Python`;
    } else lastImport.shown = 'no volume to show (2D results: open them in Python)';
    // does the result come from this session?
    const mine = pv.session_sha256 ? await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(toSession(S), null, 1))).then((h) => [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('')) : null;
    lastImport.sameSession = mine && mine === pv.session_sha256;
    refreshControls();
    voice.flash(tr([`<b>Results loaded</b><p>${name}: ${lastImport.shown}. ${pv.engine ? `Engine ${pv.engine}` : ''}${pv.host ? ` on ${pv.host}` : ''}${pv.seconds != null ? `, ${pv.seconds} s` : ''}.</p>`, `<b>Resultados cargados</b><p>${name}: ${lastImport.shown}. ${pv.engine ? `Motor ${pv.engine}` : ''}${pv.host ? ` en ${pv.host}` : ''}${pv.seconds != null ? `, ${pv.seconds} s` : ''}.</p>`]), 6000);
  } catch (e) { voice.flash(tr([`<b>Could not load ${name}</b><p>${String(e.message ?? e)}</p>`, `<b>No se pudo cargar ${name}</b><p>${String(e.message ?? e)}</p>`]), 6000); }
}
function importNote() {
  if (!lastImport) return tr(['A bundle carries the session, the specimen, the full-scale parameters, a Slurm script and an Apptainer recipe; results (result.npz or result.zarr.zip) load back with their provenance.', 'Un bundle lleva la sesión, la muestra, los parámetros a escala completa, un script de Slurm y una receta de Apptainer; los resultados (result.npz o result.zarr.zip) se cargan de vuelta con su proveniencia.']);
  const p = lastImport.provenance;
  return tr([`Loaded ${lastImport.name} (${lastImport.kind === 'npz' ? 'TEM-view .npz' : 'OME-Zarr'}): ${lastImport.shown}. Made by ${p.engine ?? '?'}${p.host ? ` on ${p.host}` : ''}${p.finished ? ` (${p.finished})` : ''}${p.temview ? `, TEM-view ${p.temview}` : ''}; ${lastImport.sameSession ? 'from this session' : p.session_sha256 ? 'from a different session than the current one' : 'no session recorded'}.`, `Cargado ${lastImport.name} (${lastImport.kind === 'npz' ? 'TEM-view .npz' : 'OME-Zarr'}): ${lastImport.shown}. Hecho por ${p.engine ?? '?'}${p.host ? ` en ${p.host}` : ''}${p.finished ? ` (${p.finished})` : ''}${p.temview ? `, TEM-view ${p.temview}` : ''}; ${lastImport.sameSession ? 'de esta sesión' : p.session_sha256 ? 'de una sesión distinta de la actual' : 'sin sesión registrada'}.`]);
}
document.addEventListener('drop', (e) => { const f = e.dataTransfer?.files?.[0]; if (f && /\.(npz|zip)$/i.test(f.name) && /result/i.test(f.name)) { e.preventDefault(); f.arrayBuffer().then((b) => loadResults(b, f.name)); } });

// the SPA status and what the numbers mean
function spaNote() {
  const A = sim.spa, o = A?.out;
  if (!o) return '';
  const m = o.mic, parts = [];
  const smp = SAMPLES[A.o.sample];
  parts.push(lang === 'es' ? `${dict(TXT_ES, smp.name)} (${smp.kDa} kDa, ${dict(TXT_ES, smp.size)}, simetría ${dict(TXT_ES, smp.symmetry)}): útil para ${dict(TXT_ES, smp.use)}. El ajuste de grosor es su hielo.` : `${smp.name} (${smp.kDa} kDa, ${smp.size}, ${smp.symmetry} symmetry): used for ${smp.use}. The thickness setting is its ice.`);
  if (sim.temp() > 150) parts.push(tr([`The grid is at ${Math.round(sim.temp())} K: proteins lose their fine detail about five times faster than at liquid-nitrogen temperature (and real ice would sublime). Choose the liquid-N₂ cryo holder.`, `La rejilla está a ${Math.round(sim.temp())} K: las proteínas pierden su detalle fino unas cinco veces más rápido que a temperatura de nitrógeno líquido (y el hielo real sublimaría). Elige el portamuestras criogénico de N₂ líquido.`]));
  if (m?.dfEst != null) parts.push(tr([`Micrograph: underfocus ${(-m.dfTrue / 1e4).toFixed(2)} µm, fitted ${(-m.dfEst / 1e4).toFixed(2)} µm from the Thon rings; ${m.picks?.length ?? 0} picks, ${Math.round(100 * (m.precision ?? 0))} % real, ${Math.round(100 * (m.recall ?? 0))} % of the particles found.`, `Micrografía: subenfoque ${(-m.dfTrue / 1e4).toFixed(2)} µm, ajustado ${(-m.dfEst / 1e4).toFixed(2)} µm a partir de los anillos de Thon; ${m.picks?.length ?? 0} selecciones, ${Math.round(100 * (m.precision ?? 0))} % reales, ${Math.round(100 * (m.recall ?? 0))} % de las partículas encontradas.`]));
  if (A.full && !A.done) parts.push(tr([`Collecting: ${o.made?.toLocaleString() ?? 0} of ${o.count?.toLocaleString()} particles (${o.micrographs ?? 0} micrographs)${o.accepted ? `, ${o.accepted.toLocaleString()} kept after 2D classification` : ''}…`, `Recolectando: ${o.made?.toLocaleString() ?? 0} de ${o.count?.toLocaleString()} partículas (${o.micrographs ?? 0} micrografías)${o.accepted ? `, ${o.accepted.toLocaleString()} conservadas tras la clasificación 2D` : ''}…`]));
  if (o.fsc) parts.push(tr([`${o.accepted.toLocaleString()} particles kept (${o.rejected.junk + o.rejected.good} rejected in 2D classification${o.junkMade ? `, ${o.rejected.junk} of ${o.junkMade} false picks` : ''}). Resolution ${o.fsc.res.toFixed(1)} Å (FSC = 0.143 between the half maps); along the preferred axis ${o.fscZ.res.toFixed(1)} Å, across it ${o.fscXY.res.toFixed(1)} Å.${S.spaPref > 0.3 ? ' With most particles lying flat the global FSC can look better while the map is stretched along the beam: the directional FSC shows it.' : ''}`, `${o.accepted.toLocaleString()} partículas conservadas (${o.rejected.junk + o.rejected.good} descartadas en la clasificación 2D${o.junkMade ? `, ${o.rejected.junk} de ${o.junkMade} selecciones falsas` : ''}). Resolución ${o.fsc.res.toFixed(1)} Å (FSC = 0.143 entre los medios mapas); a lo largo del eje preferente ${o.fscZ.res.toFixed(1)} Å, a través de él ${o.fscXY.res.toFixed(1)} Å.${S.spaPref > 0.3 ? ' Con la mayoría de las partículas acostadas, el FSC global puede parecer mejor mientras el mapa está estirado a lo largo del haz: el FSC direccional lo muestra.' : ''}`]));
  else if (!A.full) parts.push(tr(['Press Collect to record the particles and reconstruct.', 'Pulsa Recolectar para registrar las partículas y reconstruir.']));
  parts.push(tr(['Orientations come from the simulation plus the alignment error (no projection-matching search).', 'Las orientaciones vienen de la simulación más el error de alineación (sin búsqueda de proyecciones coincidentes).']));
  return parts.join(' ');
}
// the SPA result as MRC files (RELION, cryoSPARC, ChimeraX): the map, the two half maps, the class averages, the FSC
async function exportSPA() {
  const o = sim.spa?.out;
  if (!o?.maps) { $('#change').hidden = false; $('#change').innerHTML = tr(['<small>Nothing to export</small><p>Collect and process the particles first.</p>', '<small>Nada que exportar</small><p>Primero recolecta y procesa las partículas.</p>']); return; }
  const N = o.N, files = [];
  files.push({ name: 'map.mrc', bytes: TOMO.mrc(o.mapAvg, N, N, N, o.px, { label: 'TEM-view SPA map' }) });
  o.maps.forEach((m, i) => files.push({ name: `half${i + 1}.mrc`, bytes: TOMO.mrc(m, N, N, N, o.px, { label: `TEM-view SPA half map ${i + 1}` }) }));
  if (o.gallery) { const g = o.gallery, st = new Float32Array(g.length * N * N); g.forEach((c, k) => st.set(c.img, k * N * N)); files.push({ name: 'class_averages.mrcs', bytes: TOMO.mrc(st, N, N, g.length, o.px, { stack: true, label: 'TEM-view 2D classes' }) }); }
  const fscTxt = 'k_per_A\tresolution_A\tfsc\tfsc_along_z\tfsc_across_z\n' + o.fsc.curve.map((c, i) => `${c.k.toFixed(5)}\t${(1 / c.k).toFixed(2)}\t${c.fsc.toFixed(4)}\t${o.fscZ.curve[i].fsc.toFixed(4)}\t${o.fscXY.curve[i].fsc.toFixed(4)}`).join('\n') + '\n';
  files.push({ name: 'fsc.txt', bytes: new TextEncoder().encode(fscTxt) });
  const p = sim.spa.o, readme = `TEM-view simulated single-particle cryo-EM (${SAMPLES[p.sample].name}, ${SAMPLES[p.sample].kDa} kDa; no symmetry imposed)\n${o.accepted} particles kept of ${o.made} (+${o.junkMade} false picks), ${p.dose} e⁻/Å² per micrograph, underfocus ${p.df} µm${p.zpp ? ', Zernike phase plate' : ''}, ${p.kV} kV\nbox ${N} px of ${o.px} Å; preferred orientation ${Math.round(p.pref * 100)} %, alignment error ${p.angErr}° rms\nresolution ${o.fsc.res.toFixed(2)} Å at FSC 0.143 (masked); along z ${o.fscZ.res.toFixed(2)} Å, across ${o.fscXY.res.toFixed(2)} Å\nOrientations come from the simulation plus the alignment error. Simulated data for teaching and pipeline tests.\n`;
  files.push({ name: 'README.txt', bytes: new TextEncoder().encode(readme) });
  const { zip } = await import('./npy.js');
  download(new Blob([zip(files)], { type: 'application/zip' }), `tem-view-spa-${stamp()}.zip`);
}
// where the heavy loops of this mode ran (M8: WebGPU where the browser has it, else the JS kernels in the worker)
function computeNote(mode) {
  const g = sim.compute?.gpu;
  if (g === undefined) return '';
  const where = (d) => (d?.startsWith('lab') ? tr([`your lab computer (${d.slice(6)})`, `tu ordenador de laboratorio (${d.slice(6)})`]) : d && d !== 'cpu' ? tr([`the GPU (${d})`, `la GPU (${d})`]) : tr(['the CPU (JavaScript, in a background thread)', 'la CPU (JavaScript, en un hilo de fondo)']));
  if (mode === 'tomo') {
    const T = sim.tomo, d = T?.rec?.device, t = T?.recMs;
    const done = d && T.taskDone ? tr([`Reconstructed on ${where(d)} in ${t < 1000 ? `${t.toFixed(0)} ms` : `${(t / 1000).toFixed(1)} s`}. `, `Reconstruido en ${where(d)} en ${t < 1000 ? `${t.toFixed(0)} ms` : `${(t / 1000).toFixed(1)} s`}. `]) : d ? tr([`Reconstructing on ${where(d)}… `, `Reconstruyendo en ${where(d)}… `]) : '';
    return done + (g ? (S.gpu === 'off' ? tr(['WebGPU is available: choose GPU for 256³ volumes.', 'WebGPU está disponible: elige GPU para volúmenes de 256³.']) : tr(['WebGPU: the projector, back-projector and SIRT run on the GPU (the WBP filter in JavaScript).', 'WebGPU: el proyector, el retroproyector y SIRT se ejecutan en la GPU (el filtro WBP en JavaScript).'])) : tr(['This browser has no WebGPU, so reconstructions run in JavaScript; 256³ volumes need WebGPU.', 'Este navegador no tiene WebGPU, así que las reconstrucciones van en JavaScript; los volúmenes de 256³ necesitan WebGPU.']));
  }
  const d = sim.fdTask?.device;
  if (!g) return d ? tr([`The 4D scan runs on ${where(d)}; this browser has no WebGPU.`, `El barrido 4D va en ${where(d)}; este navegador no tiene WebGPU.`]) : '';
  return `${d ? tr([`The 4D scan runs on ${where(d)}. `, `El barrido 4D va en ${where(d)}. `]) : ''}${S.pedOn && S.gpu !== 'off' ? tr(['Precessed scans (SPED) run in JavaScript: the GPU kernels do the unprecessed multislice.', 'Los barridos precesados (SPED) van en JavaScript: los kernels de la GPU hacen el multislice sin precesar.']) : ''}`;
}
const scene = new Scene3D($('#gl'), $('#labels'));
const mainCv = $('#detMain'), secCv = $('#detSec');

// ------------------------------------------------------------------ controls definition
// [id, name, subtitle, group] in display order, from the technique registry (js/registry.js)
const MODES = DISPLAY.map((t) => [t.id, t.name, t.sub, t.group]);
// optional VR view: the button only appears where the browser can start an immersive session
let vrNote = null, xrLoop = false; // xrLoop: the page's own frame loop paused while a headset session drives the frames
const vr = new VR(scene, {
  modes: MODES, getMode: () => S.mode, setMode: (m) => setMode(m), getS: () => S,
  component: (name) => renderComponent(name, S, sim),
  screens: () => [{ canvas: mainCv, ver: () => lastDraw }, { canvas: secCv, ver: () => lastDraw }],
  acquire: () => acquireNow(),
  panel: () => hwPanel,
  ide: () => ide, examples: IDE_EXAMPLES,
  gallery: { list: () => acq.list, remove: (id) => acq.remove(id) },
  clarity: { real: () => S.clarity === 'real', toggle: () => { S.clarity = S.clarity === 'edu' ? 'real' : 'edu'; sim.invalidate('clarity'); refreshControls(); explainChange('clarity'); } },
  data: () => {
    const a = acq.list[0], m = MODES.find((x) => x[0] === S.mode);
    return {
      lines: [`${m ? m[1] : S.mode} on ${sim.spec.short}`, `${S.kV} kV · defocus ${Math.round(S.df)} nm · field ${S.fov} nm`, `dose ${S.dose < 10 ? S.dose.toFixed(1) : Math.round(S.dose)} e⁻/Å² per exposure · ${acq.list.length} acquired`],
      n: acq.list.length, last: a ? { id: a.id, mode: a.mode, summary: a.summary, png: a.png } : null,
    };
  },
  // alignment tasks: started unrecorded (the recording consent lives on the desktop page), result read back as text
  training: {
    list: () => Object.entries(SCENARIOS).map(([id, t]) => ({ id, title: t.title, short: t.short })),
    start: (id) => { if (scn.active) scn.finish('abandoned'); const m = $('#scnModal'); if (m) m.hidden = true; scn.begin(id, false, 'novice', false); },
    state: () => scn.active ? { active: true, title: SCENARIOS[scn.active.id].title, brief: document.querySelector('#scnCard .scnbrief')?.textContent ?? '', secs: (performance.now() - scn.active.t0) / 1000 } : { active: false },
    finish: (outcome, rating) => {
      if (!scn.active) return { head: '', body: '' };
      scn.finish(outcome, rating);
      const m = $('#scnModal'), head = m.querySelector('h2')?.textContent ?? '';
      const body = [...m.querySelectorAll('.card > p:not(.eyebrow):not(.muted)')].map((p) => p.textContent).join(' ');
      m.hidden = true;
      return { head, body };
    },
  },
  narr: { on: () => autoNarrate, toggle: () => setAutoNarrate(!autoNarrate), speak: (id) => N.speak(id), toggleId: (id) => N.toggle(id), stop: () => N.stop(), playing: () => N.playing() },
  // voice: the first-use consent has to be given on the desktop page (its buttons are not in the headset)
  talk: (on) => {
    let ok = false; try { ok = localStorage.getItem('tem-voice-ok') === '1'; } catch { /* no storage */ }
    if (on && !ok) { vrNote = [tr(['Voice needs a one-time OK on the desktop page first (hold M there).', 'La voz necesita un permiso único en la página de escritorio primero (mantén M ahí).']), performance.now()]; return false; }
    on ? voice.start() : voice.stop();
    return on;
  },
  listening: () => !!voice.listening,
  caption: () => {
    if (vrNote && performance.now() - vrNote[1] < 6000) return vrNote[0];
    const b = document.getElementById('voiceBubble');
    return b && !b.hidden ? b.textContent.replace(/\s+/g, ' ').trim() : null;
  },
  // the sliders the control panel shows right now, as plain {label, value text, 0..1 position, setter} for the VR panel
  sliders: () => bound.filter((b) => b.input && !b.el.hidden).map((b) => {
    const lo = +b.input.min, hi = +b.input.max;
    return {
      key: b.c.slider + (b.c.stig ?? ''), label: b.el.querySelector('label').textContent, val: b.val.textContent, frac: hi > lo ? (+b.input.value - lo) / (hi - lo) : 0,
      set: (f) => { b.input.value = lo + f * (hi - lo); b.input.dispatchEvent(new Event('input', { bubbles: true })); },
    };
  }),
  onChange: (on) => { document.body.classList.toggle('inVR', on); $('#btnVR')?.setAttribute('aria-pressed', on); if (!on) { resize(); if (xrLoop) { xrLoop = false; requestAnimationFrame(frame); } } },
});
vr.attach((t) => frame(t));
let vrReal = false;
VR.supportedAR().then((ok) => { const b = $('#btnAR'); if (b && ok) b.hidden = false; });
window.temVR = vr;
VR.supported().then((ok) => {
  vrReal = ok;
  const b = $('#btnVR'), demo = new URLSearchParams(location.search).has('vrdemo');
  if (b && (ok || demo)) b.hidden = false;
  if (b && !ok) b.title = tr(['VR preview: look at the VR scene on screen (no headset needed). Drag to orbit, click the floating menu, Esc to leave', 'Vista previa VR: mira la escena VR en pantalla (sin casco). Arrastra para orbitar, pulsa el menú flotante, Esc para salir']);
});
// keyboard shortcuts (Ronchigram keeps 8; the holography modes were added later as 9 and 0)
// keyboard shortcuts: from the registry (the original twelve keep their keys)
const logMap = (min, max) => ({ to: (v) => (Math.log(v / min) / Math.log(max / min)) * 1000, from: (t) => min * Math.pow(max / min, t / 1000) });

const NOT_RONCH = 'tem stem 4d diff eds eels cbed oah ilh';
const TILTABLE = 'tem stem 4d diff eds eels cbed oah ilh ltem lstem';
// the atomic-scale specimens and the objective lens: not in the Lorentz modes (objective off, magnetic specimens)
const NOT_LOR = 'tem stem 4d diff cbed eds eels ronch oah ilh ed3d tomo spa';
const LOR = 'ltem lstem';
// acquisition plan (footprint.js): the current technique's plan, and the chip options for one field
const curPlan = () => { try { return footprintFor(S, sim).plan; } catch { return {}; } };
const PLAN_LABEL = { scan: 'Scan (pixels per side)', det: 'Detector / camera (pixels per side)', bits: 'Bit depth', dwell_us: 'Dwell per position', exposure_s: 'Exposure per frame', frames: 'Frames', format: 'Recording', analysis: 'Analysis', current_pA: 'Probe current' };
// the labels are translated at render time: the row above keeps the English identity, this map is read in build()
const PLAN_LABEL_TR = { scan: ['Scan (pixels per side)', 'Barrido (píxeles por lado)'], det: ['Detector / camera (pixels per side)', 'Detector / cámara (píxeles por lado)'], bits: ['Bit depth', 'Profundidad de bits'], dwell_us: ['Dwell per position', 'Posada por posición'], exposure_s: ['Exposure per frame', 'Exposición por fotograma'], frames: ['Frames', 'Fotogramas'], format: ['Recording', 'Grabación'], analysis: ['Analysis', 'Análisis'], current_pA: ['Probe current', 'Corriente de la sonda'] };
function planOpts(k) {
  const fmt = { current_pA: (v) => `${v} pA`, dwell_us: (v) => (v >= 1000 ? `${v / 1000} ms` : `${v} µs`), exposure_s: (v) => `${v} s`, bits: (v) => `${v}-bit`, format: (v) => ({ frames: tr(['Frames', 'Fotogramas']), events: tr(['Event counting', 'Recuento de eventos']) })[v], analysis: (v) => ({ virtual: tr(['Virtual detectors', 'Detectores virtuales']), ptycho: tr(['Ptychography', 'Pticografía']) })[v] }[k] ?? ((v) => `${v}`);
  if (k === 'det' && PLAN_KINDS[S.mode] === 'camera') return [1024, 2048, 4096].map((v) => [v, `${v}`]);
  if (k === 'dwell_us' && S.mode === '4d') return [10, 100, 1000, 10000].map((v) => [v, fmt(v)]);
  if (k === 'dwell_us' && S.mode === 'eels') return [1000, 10000, 100000].map((v) => [v, fmt(v)]);
  if (k === 'dwell_us') return [0.5, 1, 5, 10, 50].map((v) => [v, fmt(v)]);
  if (k === 'scan' && S.mode === '4d') return [64, 128, 256, 512, 1024].map((v) => [v, `${v}`]);
  if (k === 'scan') return [128, 256, 512, 1024, 2048].map((v) => [v, `${v}`]);
  if (k === 'det') return [64, 128, 256, 512].map((v) => [v, `${v}`]);
  if (k === 'frames') return [1, 10, 40, 100].map((v) => [v, `${v}`]);
  return PLAN_FIELDS[k].map((v) => [v, fmt(v)]);
}
// A function, not a constant: build() runs again on a language switch, so tr() inside this array
// is re-evaluated instead of being frozen at module load. Section headers (sec) stay in English —
// they are the identity the folded-set logic compares against; build() translates them for display.
const controls = () => [
  { sec: 'The specimen' },
  { specView: true },
  { specGrid: true, modes: NOT_LOR },
  { chips: 'zone', label: tr(['Zone axis (along the beam)', 'Eje de zona (a lo largo del haz)']), small: true, modes: NOT_LOR, show: () => hasZones(S.spec), get: () => (S.zone ? S.zone.join(',') : 'built'),
    dynOpts: () => { const b = canonZone(asBuilt(S.spec)); return [['built', tr([`As built ${zoneLabel(b)}`, `Tal como viene ${zoneLabel(b)}`])], ...STANDARD_ZONES.filter((z) => z.join() !== b.join()).map((z) => [z.join(','), zoneLabel(z)]), ['custom', S.zone && !STANDARD_ZONES.some((z) => z.join() === S.zone.join()) ? tr([`Custom ${zoneLabel(S.zone)}`, `Personalizado ${zoneLabel(S.zone)}`]) : tr(['Custom…', 'Personalizado…'])]]; } },
  { pFn: () => (S.zone ? tr([`A single crystal cut from the unit cell with ${zoneLabel(S.zone)} along the beam (${sim.spec.slabT / 10} nm thick, the thickness setting). The as-built specimen's features (boundary, oxide, defects) are not in it. Tilt up to ±30°: the atoms rotate, so off-axis projections are real.`, `Un monocristal cortado de la celda unitaria con ${zoneLabel(S.zone)} a lo largo del haz (${sim.spec.slabT / 10} nm de grosor, el ajuste de grosor). Las características de la muestra tal como viene (frontera, óxido, defectos) no están en él. Inclínala hasta ±30°: los átomos giran, así que las proyecciones fuera de eje son reales.`]) : ''), modes: NOT_LOR, show: () => !!S.zone && hasZones(S.spec) },
  { specInfo: true },
  { modes: NOT_LOR, pFn: () => sim.spec.status?.(sim.temp()) ?? '', show: () => !!sim.spec.status },
  { buttons: [['restore', tr(['Fresh as-implanted sample', 'Muestra nueva recién implantada'])]], modes: NOT_LOR, show: () => !!sim.spec.reset },
  { modes: NOT_LOR, pFn: () => { const ij = ML.nearest(S.cx / 1e4, S.cy / 1e4); return tr([`Stage at (${(S.cx / 1e4).toFixed(3)}, ${(S.cy / 1e4).toFixed(3)}) µm: ${ij ? `particle (${ij[0]}, ${ij[1]}) of 1000 × 1000, pen block (${Math.floor(ij[0] / 100)}, ${Math.floor(ij[1] / 100)}). ${ML.describe(ML.particle(...ij))}` : 'outside the library'}. Thickness is the Si₃N₄ membrane. Script a screen with goto(i, j) in Python.`, `Platino en (${(S.cx / 1e4).toFixed(3)}, ${(S.cy / 1e4).toFixed(3)}) µm: ${ij ? `partícula (${ij[0]}, ${ij[1]}) de 1000 × 1000, bloque pen (${Math.floor(ij[0] / 100)}, ${Math.floor(ij[1] / 100)}). ${ML.describe(ML.particle(...ij))}` : 'fuera de la biblioteca'}. El grosor es la membrana de Si₃N₄. Programa un barrido con goto(i, j) en Python.`]); }, show: () => S.spec === 'lib' },
  { modes: NOT_LOR, pFn: () => tr([`${sim.spec.name.replace(/[<>&]/g, '')}. Tilt the stage to turn it; the thickness setting is the carbon support underneath.`, `${sim.spec.name.replace(/[<>&]/g, '')}. Inclina el platino para girarla; el ajuste de grosor es el soporte de carbono que hay debajo.`]), show: () => S.spec === 'xyz' },
  { modes: NOT_LOR, pFn: () => tr([`${sim.spec.name}: the particle single-particle cryo-EM uses, as a structure for every technique. Tilt the stage to turn it (±30°); the thickness setting is the ice. Its pseudo-atoms carry the shape and mass to ~5 Å, not an atomic model.`, `${sim.spec.name}: la partícula que usa el cryo-EM de partícula única, como estructura para todas las técnicas. Inclina el platino para girarla (±30°); el ajuste de grosor es el hielo. Sus pseudoátomos llevan la forma y la masa hasta ~5 Å, no un modelo atómico.`]), show: () => !!sim.spec.particle },
  { buttons: [['libPrev', tr(['← Particle', '← Partícula'])], ['libNext', tr(['Particle →', 'Partícula →'])], ['libRow', tr(['Next row', 'Fila siguiente'])]], modes: NOT_LOR, show: () => S.spec === 'lib' },
  { buttons: [['libRand', tr(['Random particle', 'Partícula aleatoria'])], ['libAuCo', tr(['Au–Co, phase-separated', 'Au–Co, separada en fases'])], ['libChip', tr(['Whole chip', 'Chip entero'])]], modes: NOT_LOR, show: () => S.spec === 'lib' },
  { chips: 'holder', label: tr(['Specimen holder', 'Portamuestras']), opts: Object.entries(HOLDERS).map(([k, v]) => [k, v.short]) },
  // the environment (environment.js): window membranes above and below the specimen, seen by every technique
  { chips: 'envCell', label: tr(['Cell around the specimen', 'Celda alrededor de la muestra']), small: true, opts: [['none', tr(['None (grid)', 'Ninguna (rejilla)'])], ['liquid', tr(['Liquid cell', 'Celda líquida'])], ['gas', tr(['Gas cell / ETEM', 'Celda de gas / ETEM'])]] },
  { chips: 'envWin', label: tr(['Windows (one above, one below the specimen)', 'Ventanas (una arriba y otra debajo de la muestra)']), small: true, opts: Object.entries(ENVW.WINDOWS).map(([k, v]) => [k, v.label]), show: () => S.envCell === 'none' },
  { slider: 'envWinT', label: tr(['Window thickness, each', 'Grosor de cada ventana']), show: () => S.envCell === 'liquid' || (S.envCell === 'gas' && S.gcGeom !== 'open') || (S.envCell === 'none' && S.envWin !== 'none'), dyn: () => { const w = ENVW.WINDOWS[winKey()]; return { min: w.range[0], max: w.range[1], step: 1 }; },
    fmt: (v) => (winKey() === 'graphene' ? `${Math.round(v)} ${tr(['layer', 'capa'])}${Math.round(v) > 1 ? 's' : ''} (${(Math.round(v) * 0.335).toFixed(2)} nm)` : `${(+v).toFixed(0)} nm`) },
  { pFn: () => envNote(), show: () => S.envCell === 'none' },
  // the liquid cell (liquid.js)
  { liqMap: true, show: () => S.envCell === 'liquid' && S.lcClass !== 'graphene' },
  { chips: 'lcClass', label: tr(['Liquid cell', 'Celda líquida']), small: true, show: () => S.envCell === 'liquid', opts: [['sinx', tr(['SiNₓ static', 'SiNₓ estática'])], ['sinxFlow', tr(['SiNₓ flow', 'SiNₓ con flujo'])], ['graphene', tr(['Graphene pockets', 'Bolsas de grafeno'])]] },
  { slider: 'lcA', label: tr(['Window short side', 'Lado corto de la ventana']), min: 10, max: 500, step: 5, fmt: (v) => `${v} µm`, show: () => (S.envCell === 'liquid' && S.lcClass !== 'graphene') || (S.envCell === 'gas' && S.gcGeom !== 'open') },
  { slider: 'lcB', label: tr(['Window long side', 'Lado largo de la ventana']), min: 10, max: 2000, step: 10, fmt: (v) => `${v} µm`, show: () => (S.envCell === 'liquid' && S.lcClass !== 'graphene') || (S.envCell === 'gas' && S.gcGeom !== 'open') },
  { slider: 'lcGap', label: tr(['Spacer (liquid at the window edge)', 'Espaciador (líquido en el borde de la ventana)']), min: 20, max: 5000, log: true, fmt: (v) => `${Math.round(v)} nm`, show: () => S.envCell === 'liquid' && S.lcClass !== 'graphene' },
  { slider: 'lcDP', label: tr(['Pressure difference (liquid − vacuum)', 'Diferencia de presión (líquido − vacío)']), min: 0, max: 30, step: 0.05, fmt: (v) => `${(+v).toFixed(2)} bar`, show: () => S.envCell === 'liquid' && S.lcClass !== 'graphene', ends: ['', tr(['atmosphere', 'atmósfera']), tr(['burst?', '¿revienta?'])] },
  { slider: 'lcFlow', label: tr(['Flow', 'Flujo']), min: 0, max: 5, step: 0.05, fmt: (v) => `${(+v).toFixed(2)} µL/min`, show: () => S.envCell === 'liquid' && S.lcClass === 'sinxFlow' },
  { slider: 'lcPocket', label: tr(['Pocket size', 'Tamaño de la bolsa']), min: 5, max: 500, log: true, fmt: (v) => `${Math.round(v)} nm`, show: () => S.envCell === 'liquid' && S.lcClass === 'graphene' },
  { slider: 'lcRate', label: tr(['Dose rate', 'Tasa de dosis']), min: 0.01, max: 1000, log: true, fmt: (v) => `${(+v).toPrecision(2)} e⁻/Å²/s · ${(LIQ.doseRateGy(+v, S.kV) / 1e6).toPrecision(2)} MGy/s`, show: () => S.envCell === 'liquid' },
  { chips: 'lcDepth', label: tr(['The particle sits', 'La partícula está']), small: true, show: () => S.envCell === 'liquid', opts: [['top', tr(['On the entrance window', 'En la ventana de entrada'])], ['middle', tr(['In the liquid', 'En el líquido'])], ['bottom', tr(['On the exit window', 'En la ventana de salida'])]] },
  { toggles: [['lcPrecursor', tr(['Metal precursor in the liquid (particles grow; new ones nucleate)', 'Precursor metálico en el líquido (las partículas crecen; se nucleán otras nuevas)'])], ['lcFilter', tr(['Energy filter (TEM: zero loss only)', 'Filtro de energía (TEM: solo pérdida cero)'])]], show: () => S.envCell === 'liquid' },
  { chips: 'lcMetal', label: tr(['Precursor (1 mM)', 'Precursor (1 mM)']), small: true, show: () => S.envCell === 'liquid' && S.lcPrecursor, opts: Object.entries(KIN.METALS).map(([k, v]) => [k, v.label]) },
  // the gas cell / environmental column (gas.js)
  { chips: 'gcGeom', label: tr(['Gas geometry', 'Geometría del gas']), small: true, show: () => S.envCell === 'gas', opts: [['windowed', tr(['Windowed cell (to ~1 bar)', 'Celda con ventanas (hasta ~1 bar)'])], ['open', tr(['Open column (to 20 mbar)', 'Columna abierta (hasta 20 mbar)'])]] },
  { chips: 'gcGas', label: tr(['Gas', 'Gas']), small: true, show: () => S.envCell === 'gas', opts: Object.entries(GASX.GASES).map(([k, v]) => [k, v.label]) },
  { slider: 'gcP', label: tr(['Pressure at the specimen', 'Presión en la muestra']), min: 0.01, max: 2000, log: true, dyn: () => ({ max: GASX.GEOMETRIES[S.gcGeom].maxP }), fmt: (v) => (v >= 100 ? `${(v / 1000).toFixed(2)} bar` : `${(+v).toPrecision(2)} mbar`), show: () => S.envCell === 'gas' },
  { slider: 'gcGap', label: tr(['Gas gap between the windows', 'Espacio de gas entre las ventanas']), min: 1, max: 100, step: 0.5, fmt: (v) => `${v} µm`, show: () => S.envCell === 'gas' && S.gcGeom !== 'open' },
  { slider: 'gcPath', label: tr(['Gas path through the pole-piece gap', 'Recorrido de gas por el entrehierro de las piezas polares']), min: 0.1, max: 10, step: 0.1, fmt: (v) => `${(+v).toFixed(1)} mm`, show: () => S.envCell === 'gas' && S.gcGeom === 'open' },
  { pFn: () => gasNote(), show: () => S.envCell === 'gas' },
  { buttons: [['newCell', tr(['Load a new cell', 'Cargar una celda nueva'])]], show: () => S.envCell === 'liquid' || (S.envCell === 'gas' && S.gcGeom !== 'open') },
  { pFn: () => liquidNote(), show: () => S.envCell === 'liquid' },
  // the biasing chip (bias.js): electrodes, the source and the circuit; combines with heating and with the liquid cell
  { toggles: [['bsOn', tr(['Biasing chip (electrodes across the specimen)', 'Chip de polarización (electrodos a ambos lados de la muestra)'])]] },
  { chips: 'bsLayout', label: tr(['Electrode layout', 'Disposición de los electrodos']), small: true, show: () => S.bsOn, opts: Object.entries(BIASX.LAYOUTS).map(([k, v]) => [k, v.label]) },
  { chips: 'bsMat', label: tr(['Specimen between the electrodes', 'Muestra entre los electrodos']), small: true, show: () => S.bsOn, opts: Object.entries(BIASX.MATERIALS).map(([k, v]) => [k, v.label]) },
  { slider: 'bsGap', label: tr(['Electrode gap', 'Separación entre electrodos']), min: 2, max: 10, step: 0.5, fmt: (v) => `${(+v).toFixed(1)} µm`, show: () => S.bsOn },
  { chips: 'bsMode', label: tr(['Source', 'Fuente']), small: true, show: () => S.bsOn, opts: [['V', tr(['Voltage source', 'Fuente de voltaje'])], ['I', tr(['Current source', 'Fuente de corriente'])]] },
  { chips: 'bsWave', label: tr(['Waveform', 'Forma de onda']), small: true, show: () => S.bsOn && S.bsMode === 'V', opts: [['dc', 'DC'], ['sweep', tr(['Triangular sweep (I–V)', 'Barrido triangular (I–V)'])]] },
  { slider: 'bsV', label: tr(['Voltage', 'Voltaje']), min: -20, max: 20, step: 0.05, fmt: (v) => `${(+v).toFixed(2)} V${S.bsWave === 'sweep' ? ` ${tr(['(sweep ±)', '(barrido ±)'])}` : ''}`, show: () => S.bsOn && S.bsMode === 'V' },
  { slider: 'bsRate', label: tr(['Sweep rate', 'Velocidad de barrido']), min: 0.01, max: 20, log: true, fmt: (v) => `${(+v).toPrecision(2)} V/s`, show: () => S.bsOn && S.bsMode === 'V' && S.bsWave === 'sweep' },
  { slider: 'bsI', label: tr(['Current', 'Corriente']), min: -10000, max: 10000, step: 1, fmt: (v) => fmtA(v * 1e-6), show: () => S.bsOn && S.bsMode === 'I' },
  { slider: 'bsLimit', label: tr(['Compliance', 'Compliance (límite)']), min: 1, max: 10000, log: true, fmt: (v) => fmtA(v * 1e-6), show: () => S.bsOn && S.bsMode === 'V' },
  { slider: 'bsRc', label: tr(['Contact resistance, each', 'Resistencia de contacto, cada una']), min: 1, max: 1e6, log: true, fmt: (v) => fmtOhm(v), show: () => S.bsOn },
  { slider: 'bsRs', label: tr(['Series resistance', 'Resistencia en serie']), min: 1, max: 1e6, log: true, fmt: (v) => fmtOhm(v), show: () => S.bsOn },
  { slider: 'bsLeak', label: tr(['Substrate leakage', 'Fuga del sustrato']), min: 1e5, max: 1e12, log: true, fmt: (v) => fmtOhm(v), show: () => S.bsOn },
  { slider: 'bsEbd', label: tr(['Breakdown field', 'Campo de ruptura']), min: 1, max: 1000, log: true, fmt: (v) => `${(+v).toPrecision(2)} MV/m`, show: () => S.bsOn },
  { toggles: [['bsStray', tr(['Stray field in the vacuum above and below the chip', 'Campo parásito en el vacío por encima y por debajo del chip'])]], show: () => S.bsOn },
  { ivPlot: true, show: () => S.bsOn },
  { pFn: () => biasNote(), show: () => S.bsOn },
  { buttons: [['newChip', tr(['Load a new chip', 'Cargar un chip nuevo'])]], show: () => S.bsOn },
  // an in situ movie (insitu.js): frames over time with drift, and a timeline of environment changes
  { toggles: [['movOn', tr(['In situ experiment (design it, record a movie; the estimate covers the full movie)', 'Experimento in situ (diséñalo, graba una película; la estimación cubre la película completa)'])]], modes: 'tem stem diff cbed ronch oah ltem lstem' },
  { expDesign: true, modes: 'tem stem diff cbed ronch oah ltem lstem', show: () => S.movOn },
  { slider: 'movDur', label: tr(['Movie length', 'Duración de la película']), min: 1, max: 600, log: true, fmt: (v) => `${Math.round(v)} s`, modes: 'tem stem diff cbed ronch oah ltem lstem', show: () => S.movOn },
  { chips: 'movFps', label: tr(['Frames per second', 'Fotogramas por segundo']), small: true, modes: 'tem stem diff cbed ronch oah ltem lstem', show: () => S.movOn, opts: INSITU.FPS.map((f) => [f, `${f}`]) },
  { obsPick: true, modes: 'tem stem diff cbed ronch oah ltem lstem', show: () => S.movOn },
  { timeline: true, modes: 'tem stem diff cbed ronch oah ltem lstem', show: () => S.movOn },
  { buttons: [['movRec', tr(['Record movie', 'Grabar película'])], ['movStop', tr(['Stop', 'Detener'])], ['movDiscard', tr(['Discard movie', 'Descartar la película'])]], modes: 'tem stem diff cbed ronch oah ltem lstem', show: () => S.movOn },
  { obsPlot: true, modes: 'tem stem diff cbed ronch oah ltem lstem', show: () => S.movOn && !!sim.movie?.meta.length },
  { pFn: () => movieNote(), modes: 'tem stem diff cbed ronch oah ltem lstem', show: () => S.movOn },
  // the kinetics' calibration (insitu-cal.js): the published profile, the defaults, or the user's own data
  { calib: true, show: () => S.envCell !== 'none' || S.bsOn || S.holder === 'heat' },
  { slider: 'tempSet', label: tr(['Temperature setpoint', 'Consigna de temperatura']), dyn: () => { const H = HOLDERS[S.holder]; return { min: H.min, max: H.max, step: H.step, log: H.log }; }, fmt: (v) => fmtT(v), show: () => S.holder !== 'room' },
  { pFn: () => tr([`Specimen at ${fmtT(sim.temp())}${S.holder === 'room' ? '' : ` (setpoint ${fmtT(S.tempSet)}; the grid runs ${S.holder === 'heat' ? 'about 1 % hotter than the reading' : 'warmer than the holder tip'} and fluctuates by ±${HOLDERS[S.holder].jitter} K)`}. Drift ${sim.driftSpeed().toFixed(2)} Å/s.`, `Muestra a ${fmtT(sim.temp())}${S.holder === 'room' ? '' : ` (consigna ${fmtT(S.tempSet)}; la rejilla va ${S.holder === 'heat' ? 'aproximadamente un 1 % más caliente que la lectura' : 'más caliente que la punta del portamuestras'} y fluctúa ±${HOLDERS[S.holder].jitter} K)`}. Deriva ${sim.driftSpeed().toFixed(2)} Å/s.`]) },
  { buttons: [['newGrid', tr(['Load a fresh grid', 'Cargar una rejilla nueva'])]], modes: NOT_LOR, show: () => !!sim.spec.bio },
  { modes: NOT_LOR, p: tr(['Thickness here is the ice layer. Proteins scatter only slightly more than the ice around them, so they are weak phase objects: use 1–3 µm underfocus in TEM, or the Zernike phase plate near focus.', 'Aquí el grosor es la capa de hielo. Las proteínas dispersan solo un poco más que el hielo que las rodea, así que son objetos de fase débiles: usa 1–3 µm de subenfoque en TEM, o la placa de fase de Zernike cerca del foco.']), show: () => !!sim.spec.bio },
  { modes: NOT_LOR, pFn: () => (sim.ice().t <= 0 ? tr(['The vitreous ice has sublimed in the vacuum and the proteins have dried out. Cool the grid below ~140 K and load a fresh grid.', 'El hielo vítreo se ha sublimado en el vacío y las proteínas se han secado. Enfría la rejilla por debajo de ~140 K y carga una rejilla nueva.']) : sim.devitrified ? tr(['The ice has crystallized (it went above ~140 K): crystallites now diffract and add patchy contrast. Only a fresh grid brings vitreous ice back.', 'El hielo ha cristalizado (pasó de ~140 K): ahora los cristalitos difractan y añaden contraste irregular. Solo una rejilla nueva devuelve el hielo vítreo.']) : ''), show: () => !!sim.spec.bio && (sim.ice().t <= 0 || sim.devitrified) },
  { slider: 'thick', label: tr(['Thickness', 'Grosor']), min: 3, max: 150, step: 1, fmt: (v) => `${v} nm`, ends: [tr(['thin', 'delgada']), '', tr(['thick', 'gruesa'])], modes: NOT_RONCH, show: () => S.spec !== 'gr' },
  { p: tr(['Graphene is one atom (0.335 nm) thick, so there is no thickness to set. Above ~86 kV the beam knocks carbon atoms out: watch in TEM or STEM at 200–300 kV, then compare 60–80 kV.', 'El grafeno tiene un átomo (0.335 nm) de grosor, así que no hay grosor que ajustar. Por encima de ~86 kV el haz arranca átomos de carbono: míralo en TEM o STEM a 200–300 kV y compara después con 60–80 kV.']), modes: NOT_RONCH, show: () => S.spec === 'gr' },
  { buttons: [['restore', tr(['Restore pristine graphene', 'Restaurar el grafeno prístino'])]], modes: 'tem stem', show: () => S.spec === 'gr' },
  { modes: NOT_LOR, p: tr(['UiO-66 is destroyed by radiolysis after ~10 e⁻/Å² at 300 kV, and sooner at lower voltage. The dose per image accumulates while the beam is on: watch the high-order diffraction spots fade first.', 'El UiO-66 se destruye por radiólisis tras ~10 e⁻/Å² a 300 kV, y antes a menor voltaje. La dosis por imagen se acumula mientras el haz está encendido: observa cómo los puntos de difracción de orden alto se desvanecen primero.']), show: () => S.spec === 'mof' },
  { modes: NOT_LOR, p: tr(['CsPbBr₃ is beam-sensitive: bromine leaves under the beam and the lead gathers into Pb nanoparticles (bright dots in HAADF) after a few hundred e⁻/Å². Use the heating or cryo holder to cross its phase transitions at 361 K and 403 K and watch the twin walls appear and vanish.', 'El CsPbBr₃ es sensible al haz: el bromo se va bajo el haz y el plomo se agrupa en nanopartículas de Pb (puntos brillantes en HAADF) tras unos cientos de e⁻/Å². Usa el portamuestras calefactor o criogénico para cruzar sus transiciones de fase a 361 K y 403 K y observa aparecer y desaparecer las paredes de macla.']), show: () => S.spec === 'cspb' },
  { modes: NOT_LOR, p: tr(['MAPbBr₃ is very beam-sensitive (the methylammonium goes first, then bromine; lead gathers into nanoparticles), so it opens at low dose. It is cubic at room temperature: put in the liquid-nitrogen holder to cross its transitions near 237 K and 150 K, and watch twin walls form and the cations order.', 'El MAPbBr₃ es muy sensible al haz (primero se va el metilamonio, luego el bromo; el plomo se agrupa en nanopartículas), así que ábrelo a baja dosis. Es cúbico a temperatura ambiente: ponlo en el portamuestras de nitrógeno líquido para cruzar sus transiciones cerca de 237 K y 150 K, y observa cómo se forman las paredes de macla y se ordenan los cationes.']), show: () => S.spec === 'mapb' },
  { buttons: [['fresh', tr(['Move to a fresh area', 'Mover a una zona nueva'])]], modes: NOT_LOR, show: () => S.spec === 'mof' || S.spec === 'cspb' || S.spec === 'mapb' },
  { chips: 'magSpec', modes: LOR, opts: Object.entries(MAGSPECS).map(([k, v]) => [k, lang === 'es' ? v.shortEs : v.short]) },
  { modes: LOR, pFn: () => lang === 'es' ? MAGSPECS[S.magSpec].aboutEs : MAGSPECS[S.magSpec].about },
  { slider: 'lorThick', label: tr(['Film thickness', 'Grosor de la película']), min: 10, max: 150, step: 1, fmt: (v) => `${v} nm`, modes: LOR, ends: [tr(['thin', 'delgada']), '', tr(['thick', 'gruesa'])] },
  { slider: 'lorFov', label: tr(['Field of view', 'Campo de visión']), min: 0.3, max: 10, log: true, fmt: (v) => `${v < 1 ? Math.round(v * 1000) + ' nm' : v.toFixed(2) + ' µm'}`, modes: LOR, note: tr(['Scroll on the image to zoom.', 'Rueda sobre la imagen para acercar.']) },
  { buttons: [['lorReset', tr(['Saturate and relax', 'Saturar y relajar'])]], modes: LOR, show: () => S.magSpec !== 'fege' },
  { slider: 'fov', label: tr(['Field of view', 'Campo de visión']), dyn: () => ({ min: 1.5, max: fovMax(S) }), log: true, fmt: (v) => fmtFov(v), modes: 'tem stem 4d eds eels oah ilh', note: tr(['Drag the detector image to move the stage; scroll to zoom.', 'Arrastra la imagen del detector para mover el platino; rueda para acercar.']) },
  { slider: 'tiltX', inv: 'tilt', label: tr(['Tilt α', 'Inclinación α']), dyn: () => ({ min: -tiltLimit(S), max: tiltLimit(S), step: tiltLimit(S) > 3 ? 0.5 : 0.02 }), fmt: (v) => `${v.toFixed(2)}°`, modes: TILTABLE },
  { slider: 'tiltY', inv: 'tilt', label: tr(['Tilt β', 'Inclinación β']), dyn: () => ({ min: -tiltLimit(S), max: tiltLimit(S), step: tiltLimit(S) > 3 ? 0.5 : 0.02 }), fmt: (v) => `${v.toFixed(2)}°`, ends: ['', tr(['zone axis', 'eje de zona']), ''], modes: TILTABLE },
  { buttons: [['zone', tr(['Return to zone axis', 'Volver al eje de zona'])]], modes: TILTABLE },

  { sec: 'The electron gun' },
  { slider: 'kV', label: tr(['Accelerating voltage', 'Voltaje de aceleración']), min: 60, max: 300, step: 10, fmt: (v) => `${v} kV` },
  { chips: 'kV', small: true, opts: [[80, tr(['80 kV · gentle', '80 kV · suave'])], [200, '200 kV'], [300, tr(['300 kV · max', '300 kV · máx.'])]] },
  { slider: 'dose', label: tr(['Electron dose', 'Dosis de electrones']), min: 0.5, max: 20000, log: true, fmt: (v) => `${Math.round(v).toLocaleString()} e⁻/Å²`, ends: [tr(['cryo-gentle', 'suave (crio)']), '', tr(['brutal', 'brutal'])] },

  { sec: 'The lenses' },
  { chips: 'corrector', modes: NOT_LOR, opts: [[false, tr(['Uncorrected', 'Sin corregir'])], [true, tr(['Aberration corrector', 'Corrector de aberraciones'])]] },
  { slider: 'cs', label: tr(['Spherical aberration Cₛ', 'Aberración esférica Cₛ']), modes: NOT_LOR, dyn: () => S.corrector ? { key: 'csCor', min: -CORR_RANGE.cs, max: CORR_RANGE.cs, step: 0.5, fmt: (v) => `${v} µm` } : { key: 'csUnc', min: 0.5, max: 2.5, step: 0.05, fmt: (v) => `${v.toFixed(2)} mm` } },
  { slider: 'df', label: tr(['Defocus', 'Desenfoque']), dyn: () => (S.spec === 'hesi' ? { min: -1500, max: 1500, step: 10 } : S.corrector ? { min: -CORR_RANGE.df, max: CORR_RANGE.df, step: 0.1 } : !!sim.spec.bio ? { min: -4000, max: 500, step: 10 } : { min: -150, max: 150, step: 1 }), fmt: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} nm`, ends: [tr(['under', 'subenfoque']), tr(['focus', 'foco']), tr(['over', 'sobreenfoque'])], modes: 'tem stem 4d eds eels ronch oah ilh' },
  { buttons: [['optfocus', tr(['Optimal focus', 'Foco óptimo'])]], modes: 'tem stem 4d eds eels ronch oah ilh' },
  { chips: 'objAp', label: tr(['Objective aperture', 'Diafragma objetivo']), modes: 'tem', opts: [['none', tr(['Open', 'Abierto'])], ['40', '40 µm'], ['20', '20 µm'], ['10', '10 µm'], ['df', tr(['Dark field', 'Campo oscuro'])], ['zpp', tr(['Zernike phase plate', 'Placa de fase de Zernike'])]] },
  { slider: 'stigX', stig: 0, label: tr(['Objective stigmator X', 'Estigmador objetivo X']), min: -60, max: 60, step: 0.5, fmt: (v) => `${v.toFixed(1)} nm`, modes: 'tem stem 4d eds eels oah ilh' },
  { slider: 'stigY', stig: 1, label: tr(['Objective stigmator Y', 'Estigmador objetivo Y']), min: -60, max: 60, step: 0.5, fmt: (v) => `${v.toFixed(1)} nm`, modes: 'tem stem 4d eds eels oah ilh' },
  { slider: 'alpha', label: tr(['Convergence semi-angle', 'Semiángulo de convergencia']), dyn: () => ({ key: S.mode === '4d' ? 'alpha4d' : 'alpha' }), min: 3, max: 40, step: 0.5, fmt: (v) => `${v} mrad`, modes: 'stem 4d eds eels', ends: [tr(['parallel-ish', 'casi paralelo']), '', tr(['wide cone', 'cono ancho'])] },

  { sec: 'Off-axis holography', modes: 'oah' },
  { chips: 'holoView', label: tr(['Show', 'Mostrar']), modes: 'oah', opts: [['holo', tr(['Hologram', 'Holograma'])], ['phase', tr(['Phase', 'Fase'])], ['amp', tr(['Amplitude', 'Amplitud'])], ['contour', tr(['Phase contours', 'Contornos de fase'])]] },
  { slider: 'biprism', label: tr(['Biprism voltage', 'Voltaje del biprisma']), min: 20, max: 250, step: 1, fmt: (v) => `${v} V`, modes: 'oah', ends: [tr(['coarse fringes', 'franjas anchas']), '', tr(['fine, low contrast', 'finas, poco contraste'])] },
  { slider: 'sbR', label: tr(['Sideband aperture', 'Diafragma de banda lateral']), min: 0.12, max: 0.5, step: 0.01, fmt: (v) => `${Math.round(v * 100)} % of carrier`, modes: 'oah', ends: [tr(['smooth', 'suave']), '', tr(['sharp, noisy', 'nítido, con ruido'])] },
  { toggles: [['numCorr', tr(['Remove aberrations numerically', 'Quitar las aberraciones numéricamente'])]], modes: 'oah' },
  { p: tr(['The reference wave passes through vacuum beside the specimen. A positive wire voltage pulls the two waves together; where they overlap they interfere.', 'La onda de referencia pasa por el vacío al lado de la muestra. Un voltaje positivo en el hilo acerca las dos ondas; donde se solapan, interfieren.']), modes: 'oah' },

  { sec: 'In-line holography', modes: 'ilh' },
  { chips: 'ilhView', label: tr(['Show', 'Mostrar']), modes: 'ilh', opts: [['phase', tr(['Exit-wave phase', 'Fase de la onda de salida'])], ['amp', tr(['Amplitude', 'Amplitud'])], ['series', tr(['Focal series', 'Serie de focos'])]] },
  { slider: 'nFocal', label: tr(['Images in the series', 'Imágenes en la serie']), min: 3, max: 16, step: 1, fmt: (v) => `${v}`, modes: 'ilh' },
  { slider: 'focalStep', label: tr(['Focal step', 'Paso de foco']), min: 0.5, max: 20, step: 0.5, fmt: (v) => `${v.toFixed(1)} nm`, modes: 'ilh', ends: [tr(['fine', 'fino']), '', tr(['wide range', 'rango amplio'])] },
  { buttons: [['refocus', tr(['Record a new series', 'Grabar una serie nueva'])]], modes: 'ilh' },
  { p: tr(['The series is centered on the defocus set above. The dose is split between the images.', 'La serie está centrada en el desenfoque fijado arriba. La dosis se reparte entre las imágenes.']), modes: 'ilh' },

  { sec: 'Lorentz microscopy', modes: LOR },
  { p: tr(['The objective lens is off, so its field does not magnetize the specimen; a weak Lorentz lens forms the image. Exciting the objective lens applies a field along the beam.', 'La lente objetivo está apagada, así que su campo no magnetiza la muestra; una lente de Lorentz débil forma la imagen. Excitar la lente objetivo aplica un campo a lo largo del haz.']), modes: LOR },
  { slider: 'lorField', label: tr(['Objective-lens field', 'Campo de la lente objetivo']), min: 0, max: 600, step: 5, fmt: (v) => `${v} mT`, modes: LOR, ends: [tr(['off (field-free)', 'apagado (sin campo)']), '', tr(['strong', 'fuerte'])] },
  { chips: 'lorView', label: tr(['Show', 'Mostrar']), modes: 'ltem', opts: [['fresnel', 'Fresnel'], ['foucault', 'Foucault'], ['tie', tr(['Induction (TIE)', 'Inducción (TIE)'])], ['phase', tr(['Phase', 'Fase'])]] },
  { slider: 'lorDf', label: tr(['Lorentz-lens defocus', 'Desenfoque de la lente de Lorentz']), min: -3000, max: 3000, step: 10, fmt: (v) => `${v > 0 ? '+' : ''}${v} µm`, modes: 'ltem', ends: [tr(['under', 'subenfoque']), tr(['focus', 'foco']), tr(['over', 'sobreenfoque'])], show: () => S.lorView !== 'foucault' && S.lorView !== 'phase' },
  { slider: 'lorDiv', label: tr(['Illumination divergence', 'Divergencia de la iluminación']), min: 0.5, max: 30, log: true, fmt: (v) => `${v.toFixed(1)} µrad`, modes: 'ltem', ends: [tr(['coherent', 'coherente']), '', tr(['incoherent', 'incoherente'])] },
  { chips: 'lorFouc', label: tr(['Aperture passes the beams deflected', 'El diafragma deja pasar los haces desviados']), modes: 'ltem', show: () => S.lorView === 'foucault', opts: [['+x', tr(['right', 'derecha'])], ['-x', tr(['left', 'izquierda'])], ['+y', tr(['up', 'arriba'])], ['-y', tr(['down', 'abajo'])]] },
  { slider: 'lorApR', label: tr(['Foucault aperture', 'Diafragma de Foucault']), min: 2, max: 40, step: 0.5, fmt: (v) => `${v} µrad`, modes: 'ltem', show: () => S.lorView === 'foucault' },
  { chips: 'lstemView', label: tr(['Show', 'Mostrar']), modes: 'lstem', opts: [['color', tr(['Induction map', 'Mapa de inducción'])], ['x', tr(['Right − left', 'Derecha − izquierda'])], ['y', tr(['Top − bottom', 'Arriba − abajo'])], ['sum', tr(['Sum (BF)', 'Suma (BF)'])]] },
  { slider: 'lorAlpha', label: tr(['Lorentz probe semi-angle', 'Semiángulo de la sonda de Lorentz']), min: 20, max: 3000, log: true, fmt: (v) => `${Math.round(v)} µrad`, modes: 'lstem', ends: [tr(['wide probe, strong signal', 'sonda ancha, señal fuerte']), '', tr(['fine probe, weak signal', 'sonda fina, señal débil'])] },

  { sec: 'Aberration corrector', modes: 'ronch' },
  { p: tr(['Tune on amorphous carbon: make the flat central "sweet spot" of the Ronchigram as large and round as possible. C1 and C3 are the defocus and Cₛ controls above.', 'Ajusta sobre carbono amorfo: haz que el "punto dulce" central y plano del Ronchigram sea lo más grande y redondo posible. C1 y C3 son los controles de desenfoque y Cₛ de arriba.']), modes: 'ronch' },
  { buttons: [['scramble', tr(['Scramble aberrations', 'Desordenar las aberraciones'])], ['autotune', tr(['Auto-tune', 'Autoajuste'])]], modes: 'ronch' },
  { slider: 'ronchAp', label: tr(['Ronchigram aperture', 'Diafragma del Ronchigram']), min: 20, max: 70, step: 1, fmt: (v) => `${v} mrad`, modes: 'ronch' },
  { slider: 'A1', ab: true, label: tr(['A1 · 2-fold astigmatism', 'A1 · astigmatismo de 2 pliegues']), min: 0, max: CORR_RANGE.A1, step: 0.5, fmt: (v) => `${v.toFixed(1)} nm`, modes: 'ronch' },
  { slider: 'A1a', ab: true, label: tr(['A1 angle', 'Ángulo de A1']), min: 0, max: 180, step: 0.1, fmt: (v) => `${+v.toFixed(1)}°`, modes: 'ronch' },
  { slider: 'B2', ab: true, label: tr(['B2 · axial coma', 'B2 · coma axial']), min: 0, max: CORR_RANGE.B2, step: 2, fmt: (v) => `${v} nm`, modes: 'ronch' },
  { slider: 'B2a', ab: true, label: tr(['B2 angle', 'Ángulo de B2']), min: 0, max: 360, step: 0.1, fmt: (v) => `${+v.toFixed(1)}°`, modes: 'ronch' },
  { slider: 'A2', ab: true, label: tr(['A2 · 3-fold astigmatism', 'A2 · astigmatismo de 3 pliegues']), min: 0, max: CORR_RANGE.A2, step: 2, fmt: (v) => `${v} nm`, modes: 'ronch' },
  { slider: 'A2a', ab: true, label: tr(['A2 angle', 'Ángulo de A2']), min: 0, max: 120, step: 0.1, fmt: (v) => `${+v.toFixed(1)}°`, modes: 'ronch' },
  { slider: 'A3', ab: true, label: tr(['A3 · 4-fold astigmatism', 'A3 · astigmatismo de 4 pliegues']), min: 0, max: CORR_RANGE.A3, step: 0.1, fmt: (v) => `${v.toFixed(1)} µm`, modes: 'ronch' },
  { slider: 'A3a', ab: true, label: tr(['A3 angle', 'Ángulo de A3']), min: 0, max: 90, step: 0.1, fmt: (v) => `${+v.toFixed(1)}°`, modes: 'ronch' },

  { sec: 'Convergent-beam diffraction', modes: 'cbed' },
  { chips: 'cbedKind', modes: 'cbed', opts: [['cbed', tr(['CBED (focused probe)', 'CBED (sonda enfocada)'])], ['lacbed', tr(['LACBED (large angle)', 'LACBED (ángulo grande)'])]] },
  { slider: 'alphaCB', label: tr(['Convergence semi-angle', 'Semiángulo de convergencia']), min: 0.5, max: 15, step: 0.1, fmt: (v) => `${v.toFixed(1)} mrad`, modes: 'cbed', show: () => S.cbedKind === 'cbed', ends: [tr(['separate disks', 'discos separados']), '', tr(['overlapping', 'solapados'])] },
  { slider: 'alphaLA', label: tr(['Convergence semi-angle', 'Semiángulo de convergencia']), min: 15, max: 70, step: 1, fmt: (v) => `${v} mrad`, modes: 'cbed', show: () => S.cbedKind === 'lacbed' },
  { slider: 'strain', label: tr(['Lattice strain', 'Deformación de la red']), min: -1, max: 1, step: 0.02, fmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)} %`, modes: 'cbed', ends: [tr(['compressed', 'comprimida']), '', tr(['expanded', 'expandida'])] },
  { toggles: [['holz', tr(['HOLZ lines', 'Líneas HOLZ'])]], modes: 'cbed' },
  { p: tr(['Drag the pattern to move the probe across the specimen. In LACBED the shadow image shows where each line comes from.', 'Arrastra el patrón para mover la sonda por la muestra. En LACBED la imagen de sombra muestra de dónde viene cada línea.']), modes: 'cbed' },

  { sec: 'Detectors', modes: 'tem stem diff 4d eds eels' },
  { chips: 'camera', label: tr(['Camera', 'Cámara']), modes: 'tem diff', opts: [['screen', tr(['Fluorescent screen', 'Pantalla fluorescente'])], ['ded', tr(['Direct electron detector', 'Detector directo de electrones'])]] },
  { chips: 'detPreset', modes: 'stem', opts: [['bf', 'BF'], ['abf', 'ABF'], ['adf', 'ADF'], ['haadf', 'HAADF']] },
  { slider: 'detIn', inv: 'det', label: tr(['Inner angle', 'Ángulo interno']), min: 0, max: 150, step: 1, fmt: (v) => `${v} mrad`, modes: 'stem' },
  { slider: 'detOut', inv: 'det', label: tr(['Outer angle', 'Ángulo externo']), min: 5, max: 250, step: 1, fmt: (v) => `${v} mrad`, modes: 'stem' },
  { slider: 'camL', label: tr(['Camera length', 'Longitud de cámara']), min: 80, max: 6000, log: true, fmt: (v) => `${Math.round(v)} mm`, modes: 'diff cbed ed3d', show: () => S.mode !== 'cbed' || S.cbedKind === 'cbed', ends: [tr(['wide angle', 'ángulo amplio']), '', tr(['zoomed', 'con zoom'])] },
  { slider: 'sa', label: tr(['Selected area', 'Área seleccionada']), min: 2, max: 12, step: 0.2, fmt: (v) => `${v.toFixed(1)} nm`, modes: 'diff' },
  { toggles: [['beamStop', tr(['Beam stop', 'Tapón de haz'])]], modes: 'diff' },
  { sec: '3D ED / MicroED', modes: 'ed3d' },
  { buttons: [['edCollect', tr(['Collect the series', 'Recolectar la serie'])], ['edExport', tr(['Export frames (.img)', 'Exportar fotogramas (.img)'])]], modes: 'ed3d' },
  { chips: 'edMethod', label: tr(['Collection', 'Recolección']), small: true, modes: 'ed3d', opts: [['cred', tr(['Continuous (cRED)', 'Continua (cRED)'])], ['step', tr(['Stepwise stills', 'Imágenes por pasos'])], ['pedt', tr(['Precession stills (PEDT)', 'Imágenes con precesión (PEDT)'])]] },
  { slider: 'edStart', label: tr(['Tilt range: start', 'Rango de inclinación: inicio']), min: -70, max: 0, step: 1, fmt: (v) => `${v}°`, modes: 'ed3d' },
  { slider: 'edEnd', label: tr(['Tilt range: end', 'Rango de inclinación: fin']), min: 0, max: 70, step: 1, fmt: (v) => `+${v}°`, modes: 'ed3d' },
  { slider: 'edSpeed', label: tr(['Rotation speed', 'Velocidad de rotación']), min: 0.1, max: 10, log: true, fmt: (v) => `${(+v).toFixed(2)}°/s`, modes: 'ed3d', show: () => S.edMethod === 'cred' },
  { chips: 'edFps', label: tr(['Frame rate', 'Frecuencia de fotogramas']), small: true, opts: [1, 2, 4, 10, 20, 40].map((v) => [v, `${v}/s`]), modes: 'ed3d', show: () => S.edMethod === 'cred' },
  { slider: 'edStep', label: tr(['Tilt step', 'Paso de inclinación']), min: 0.1, max: 5, step: 0.1, fmt: (v) => `${(+v).toFixed(1)}°`, modes: 'ed3d', show: () => S.edMethod !== 'cred' },
  { slider: 'edExp', label: tr(['Exposure per still', 'Exposición por imagen']), min: 0.05, max: 5, log: true, fmt: (v) => `${(+v).toFixed(2)} s`, modes: 'ed3d', show: () => S.edMethod !== 'cred' },
  { slider: 'pedPhi', label: tr(['Precession angle φ', 'Ángulo de precesión φ']), min: 2, max: 50, step: 0.5, fmt: (v) => `${v} mrad`, modes: 'ed3d', show: () => S.edMethod === 'pedt' },
  { slider: 'edDoseRate', label: tr(['Dose rate', 'Tasa de dosis']), min: 0.001, max: 2, log: true, fmt: (v) => `${(+v).toPrecision(2)} e⁻/Å²/s`, modes: 'ed3d', ends: [tr(['low dose', 'dosis baja']), '', tr(['fast damage', 'daño rápido'])] },
  { slider: 'edAxis', label: tr(['Rotation axis (in the image)', 'Eje de rotación (en la imagen)']), min: 0, max: 180, step: 1, fmt: (v) => `${v}°`, modes: 'ed3d' },
  { chips: 'edMerge', label: tr(['Merge equivalent reflections', 'Combinar reflexiones equivalentes']), small: true, modes: 'ed3d', opts: [['friedel', tr(['Friedel pairs', 'Pares de Friedel'])], ['laue', tr(['Cubic Laue class', 'Clase de Laue cúbica'])]], show: () => sim.ed?.cubic !== false && !sim.ed?.diffuse },
  { chips: 'edSlice', label: tr(['Reciprocal space', 'Espacio recíproco']), small: true, modes: 'ed3d', opts: [['hk0', 'hk0'], ['h0l', 'h0l'], ['0kl', '0kl'], ['3d', tr(['3D · drag to turn', '3D · arrastra para girar'])]] },
  { slider: 'edLayer', label: tr(['Layer index', 'Índice de capa']), min: -3, max: 3, step: 1, fmt: (v) => `${v}`, modes: 'ed3d', show: () => S.edSlice !== '3d' },
  { slider: 'edYaw', label: tr(['Turn about the vertical', 'Girar sobre la vertical']), min: -180, max: 180, step: 1, fmt: (v) => `${v}°`, modes: 'ed3d', show: () => S.edSlice === '3d' },
  { slider: 'edPitch', label: tr(['Turn about the horizontal', 'Girar sobre la horizontal']), min: -90, max: 90, step: 1, fmt: (v) => `${v}°`, modes: 'ed3d', show: () => S.edSlice === '3d' },
  { pFn: () => { const e = sim.ed; if (!e || e.none) return tr(['Choose a crystal (SrTiO₃, Au, Si or a perovskite), or load any structure as XYZ or CIF: its lattice is found from the atoms. Set the orientation with the zone axis, or with Align to zone in the structure preview.', 'Elige un cristal (SrTiO₃, Au, Si o una perovskita), o carga cualquier estructura como XYZ o CIF: su red se deduce de los átomos. Fija la orientación con el eje de zona, o con Align to zone en la vista previa de la estructura.']); if (e.diffuse) return tr([`${e.series.plan.frames} frames over ${e.series.plan.range}°. No lattice was found in this structure, so the frames show its diffuse scattering (a molecule or amorphous material): there are no reflections to index.`, `${e.series.plan.frames} fotogramas a lo largo de ${e.series.plan.range}°. No se encontró red en esta estructura, así que los fotogramas muestran su dispersión difusa (una molécula o material amorfo): no hay reflexiones que indexar.`]); if (e.lattice) return tr([`Lattice found from the atoms: ${e.name.split('· ')[1]} (${e.lattice.basis.length} atoms per cell, ${e.refl.length} reflections to ${(1 / e.gMax).toFixed(2)} Å). Indices refer to this primitive cell; equivalents merged as Friedel pairs. ${e.series.plan.frames} frames of ${e.series.plan.wedge.toFixed(2)}°: ${(100 * e.full.completeness).toFixed(1)} % complete over ${e.series.plan.range}°.`, `Red deducida de los átomos: ${e.name.split('· ')[1]} (${e.lattice.basis.length} átomos por celda, ${e.refl.length} reflexiones hasta ${(1 / e.gMax).toFixed(2)} Å). Los índices se refieren a esta celda primitiva; los equivalentes se combinan como pares de Friedel. ${e.series.plan.frames} fotogramas de ${e.series.plan.wedge.toFixed(2)}°: ${(100 * e.full.completeness).toFixed(1)} % completo a lo largo de ${e.series.plan.range}°.`]); const p = e.series.plan, f = e.full; return tr([`${p.frames} frames of ${p.wedge.toFixed(2)}° over ${p.range}°: ${p.time_s.toFixed(0)} s, ${p.totalDose.toPrecision(3)} e⁻/Å² in total${Number.isFinite(e.o.Dc) ? ` (critical dose ≈ ${e.o.Dc.toFixed(0)} e⁻/Å²)` : ''}. Detector edge ${(1 / e.gMax).toFixed(2)} Å. Full series: ${(100 * f.completeness).toFixed(1)} % complete${f.dLimit ? `, ⟨I/σ⟩ ≥ 2 to ${f.dLimit.toFixed(2)} Å` : ''}. With Friedel symmetry only, a range Φ covers Φ/180° of reciprocal space; more range, or a higher-symmetry crystal, fills the rest.`, `${p.frames} fotogramas de ${p.wedge.toFixed(2)}° a lo largo de ${p.range}°: ${p.time_s.toFixed(0)} s, ${p.totalDose.toPrecision(3)} e⁻/Å² en total${Number.isFinite(e.o.Dc) ? ` (dosis crítica ≈ ${e.o.Dc.toFixed(0)} e⁻/Å²)` : ''}. Borde del detector ${(1 / e.gMax).toFixed(2)} Å. Serie completa: ${(100 * f.completeness).toFixed(1)} % completa${f.dLimit ? `, ⟨I/σ⟩ ≥ 2 hasta ${f.dLimit.toFixed(2)} Å` : ''}. Con solo simetría de Friedel, un rango Φ cubre Φ/180° del espacio recíproco; más rango, o un cristal de mayor simetría, llena el resto.`]); }, modes: 'ed3d' },
  { sec: 'Single-particle cryo-EM', modes: 'spa' },
  { buttons: [['spaCollect', tr(['Collect and process', 'Recolectar y procesar'])], ['spaExport', tr(['Export maps + classes (.mrc)', 'Exportar mapas + clases (.mrc)'])]], modes: 'spa' },
  { chips: 'spaSample', label: tr(['Particle', 'Partícula']), small: true, modes: 'spa', opts: [['apo', tr(['Apoferritin · 480 kDa, octahedral', 'Apoferritina · 480 kDa, octaédrica'])], ['bgal', tr(['β-Galactosidase · 465 kDa, D2', 'β-Galactosidasa · 465 kDa, D2'])]] },
  { chips: 'spaView', label: tr(['View', 'Vista']), small: true, modes: 'spa', opts: [['mic', tr(['Micrograph + picks', 'Micrografía + selecciones'])], ['ctf', tr(['CTF fit', 'Ajuste de CTF'])], ['classes', tr(['2D classes', 'Clases 2D'])], ['map', tr(['3D map', 'Mapa 3D'])]] },
  { slider: 'spaN', label: tr(['Particles', 'Partículas']), min: 100, max: 20000, log: true, dyn: () => ({ max: Math.min(20000, limitCap('spaN')) }), fmt: (v) => `${Math.round(v).toLocaleString()}`, modes: 'spa', ends: [tr(['a first look', 'un primer vistazo']), '', tr(['a high-resolution data set', 'un conjunto de alta resolución'])] },
  { slider: 'spaDose', label: tr(['Dose per micrograph', 'Dosis por micrografía']), min: 2, max: 300, log: true, fmt: (v) => `${(+v).toFixed(0)} e⁻/Å²`, modes: 'spa', ends: [tr(['too noisy', 'demasiado ruido']), '', tr(['burnt', 'quemada'])] },
  { slider: 'spaDf', label: tr(['Underfocus (mean)', 'Subenfoque (media)']), min: 0, max: 4, step: 0.05, fmt: (v) => `${(+v).toFixed(2)} µm`, modes: 'spa' },
  { toggles: [['spaZpp', tr(['Zernike phase plate (use near focus)', 'Placa de fase de Zernike (úsala cerca del foco)'])]], modes: 'spa' },
  { slider: 'spaPref', label: tr(['Preferred orientation', 'Orientación preferente']), min: 0, max: 0.95, step: 0.05, fmt: (v) => `${Math.round(v * 100)} % ${tr(['lie flat (top views)', 'acostadas (vistas desde arriba)'])}`, modes: 'spa', ends: [tr(['random', 'aleatoria']), '', tr(['air–water interface', 'interfaz aire–agua'])] },
  { slider: 'spaAngErr', label: tr(['Alignment error', 'Error de alineación']), min: 0, max: 10, step: 0.5, fmt: (v) => `${(+v).toFixed(1)}° rms`, modes: 'spa' },
  { chips: 'spaBin', label: tr(['Pixel size', 'Tamaño de píxel']), small: true, modes: 'spa', dynOpts: () => { const px = S.spaSample === 'bgal' ? 4 : 3.2; return [[1, `${px.toFixed(1)} Å`], [2, `${(2 * px).toFixed(1)} Å ${tr(['(binned ×2)', '(binning ×2)'])}`]]; } },
  { pFn: () => spaNote(), modes: 'spa' },
  { sec: 'Tomography', modes: 'tomo' },
  { buttons: [['tomoCollect', tr(['Collect the tilt series', 'Recolectar la serie de inclinaciones'])], ['tomoExport', tr(['Export volume + series (.mrc)', 'Exportar volumen + serie (.mrc)'])]], modes: 'tomo' },
  { chips: 'tomoPhantom', label: tr(['Object', 'Objeto']), small: true, modes: 'tomo', opts: [['specimen', tr(['This specimen', 'Esta muestra'])], ['beads', tr(['Gold test beads', 'Perlas de oro de prueba'])]] },
  { chips: 'tomoSignal', label: tr(['Signal', 'Señal']), small: true, modes: 'tomo', opts: [['haadf', 'HAADF-STEM'], ['bf', 'BF-TEM']] },
  { chips: 'tomoScheme', label: tr(['Tilt scheme', 'Esquema de inclinación']), small: true, modes: 'tomo', opts: [['linear', tr(['Linear', 'Lineal'])], ['saxton', tr(['Saxton (finer at high tilt)', 'Saxton (más fino a inclinación alta)'])]] },
  { slider: 'tomoMax', label: tr(['Maximum tilt', 'Inclinación máxima']), min: 20, max: 80, step: 1, fmt: (v) => `±${v}°`, modes: 'tomo', ends: [tr(['in situ holder', 'portamuestras in situ']), '', tr(['tomography holder', 'portamuestras de tomografía'])], dyn: () => ({ max: ENVW.maxTilt(S) }) },
  { slider: 'tomoStep', label: tr(['Tilt step', 'Paso de inclinación']), min: 0.5, max: 10, step: 0.5, fmt: (v) => `${(+v).toFixed(1)}°`, modes: 'tomo' },
  { slider: 'tomoDose', label: tr(['Dose for the whole series', 'Dosis para toda la serie']), min: 1, max: 1e7, log: true, fmt: (v) => `${(+v).toExponential(1)} e⁻/Å²`, modes: 'tomo', ends: ['cryo-ET', '', tr(['robust metal', 'metal robusto'])] },
  { slider: 'tomoJitter', label: tr(['Stage jitter between tilts', 'Temblique del platino entre inclinaciones']), min: 0, max: 5, step: 0.1, fmt: (v) => `${(+v).toFixed(1)} px rms`, modes: 'tomo' },
  { toggles: [['tomoAlign', tr(['Align the projections (centre of mass)', 'Alinear las proyecciones (centro de masas)'])]], modes: 'tomo' },
  { chips: 'tomoRecon', label: tr(['Reconstruction', 'Reconstrucción']), small: true, modes: 'tomo', opts: [['wbp', tr(['WBP (filtered back-projection)', 'WBP (retroproyección filtrada)'])], ['sirt', tr(['SIRT (iterative)', 'SIRT (iterativa)'])]] },
  { chips: 'tomoFilter', label: tr(['WBP filter', 'Filtro WBP']), small: true, modes: 'tomo', opts: [['ramp', tr(['Ramp', 'Rampa'])], ['hann', tr(['Hann (less noise)', 'Hann (menos ruido)'])]], show: () => S.tomoRecon === 'wbp' },
  { slider: 'tomoIter', label: tr(['SIRT iterations', 'Iteraciones de SIRT']), min: 1, max: 100, step: 1, fmt: (v) => `${v}`, modes: 'tomo', show: () => S.tomoRecon === 'sirt', dyn: () => ({ max: Math.min(100, limitCap('tomoIter')) }) },
  { chips: 'tomoN', label: tr(['Volume', 'Volumen']), small: true, modes: 'tomo', dynOpts: () => [[64, '64³'], [96, '96³'], [128, '128³'], ...(sim.compute?.gpu || sim.remote || S.tomoN === 256 ? [[256, sim.remote ? '256³' : tr(['256³ (GPU)', '256³ (GPU)'])]] : [])].filter(([v]) => v <= limitCap('tomoN') || v === S.tomoN) },
  { chips: 'gpu', label: tr(['Compute on', 'Calcular en']), small: true, modes: 'tomo 4d', opts: [['auto', 'GPU (WebGPU)'], ['off', 'CPU (JavaScript)']], show: () => !!sim.compute?.gpu },
  { pFn: () => computeNote('tomo'), modes: 'tomo' },
  { chips: 'tomoView', label: tr(['View', 'Vista']), small: true, modes: 'tomo', opts: [['series', tr(['Tilt series', 'Serie de inclinaciones'])], ['xy', 'XY'], ['xz', 'XZ'], ['yz', tr(['YZ (across the axis)', 'YZ (a través del eje)'])], ['3d', tr(['3D · drag to turn', '3D · arrastra para girar'])]] },
  { slider: 'tomoDepth', label: tr(['Slice position', 'Posición del corte']), min: -0.5, max: 0.5, step: 0.01, fmt: (v) => `${(+v * 100).toFixed(0)} % ${tr(['of the box', 'del cubo'])}`, modes: 'tomo', show: () => S.tomoView !== 'series' && S.tomoView !== '3d' },
  { slider: 'tomoYaw', label: tr(['Turn about the vertical', 'Girar sobre la vertical']), min: -180, max: 180, step: 1, fmt: (v) => `${v}°`, modes: 'tomo', show: () => S.tomoView === '3d' },
  { slider: 'tomoPitch', label: tr(['Turn about the horizontal', 'Girar sobre la horizontal']), min: -90, max: 90, step: 1, fmt: (v) => `${v}°`, modes: 'tomo', show: () => S.tomoView === '3d' },
  { chips: 'tomoRender', label: tr(['Rendering', 'Renderizado']), small: true, modes: 'tomo', show: () => S.tomoView === '3d', opts: [['mip', tr(['Brightest voxel', 'Vóxel más brillante'])], ['sum', tr(['Sum (a projection)', 'Suma (una proyección)'])]] },
  { pFn: () => { const T = sim.tomo; if (!T) return ''; const F = T.angles?.length ?? 0, st = T.stats; return tr([`${F} projections from −${S.tomoMax}° to +${S.tomoMax}°. The holder cannot tilt to 90°, so a ${180 - 2 * S.tomoMax}° wedge of Fourier space is never measured and every feature is stretched along the beam by about ${T.pred?.toFixed(2)}× (a point; larger objects stretch less).${st?.meas ? ` Measured on the smallest beads: ${st.meas.toFixed(2)}×.` : ''} HAADF intensity grows with mass and thickness only, so its projections can be reconstructed; bright-field diffraction contrast changes with the tilt and breaks that.${T.o?.Dc ? ` This specimen is beam-sensitive (critical dose ≈ ${T.o.Dc.toFixed(0)} e⁻/Å²): it loses mass during the series, so the projections disagree.` : ''}`, `${F} proyecciones de −${S.tomoMax}° a +${S.tomoMax}°. El portamuestras no puede inclinar hasta 90°, así que una cuña de ${180 - 2 * S.tomoMax}° del espacio de Fourier nunca se mide y cada rasgo se estira a lo largo del haz unas ${T.pred?.toFixed(2)}× (un punto; los objetos grandes se estiran menos).${st?.meas ? ` Medido en las perlas más pequeñas: ${st.meas.toFixed(2)}×.` : ''} La intensidad HAADF crece solo con la masa y el grosor, así que sus proyecciones se pueden reconstruir; el contraste de difracción de campo claro cambia con la inclinación y lo impide.${T.o?.Dc ? ` Esta muestra es sensible al haz (dosis crítica ≈ ${T.o.Dc.toFixed(0)} e⁻/Å²): pierde masa durante la serie y las proyecciones se contradicen.` : ''}`]); }, modes: 'tomo' },
  { sec: 'Precession (PED)', modes: 'diff cbed 4d' },
  { toggles: [['pedOn', tr(['Precess the beam (hollow cone)', 'Precesar el haz (cono hueco)'])]], modes: 'diff cbed 4d' },
  { slider: 'pedPhi', label: tr(['Precession angle φ', 'Ángulo de precesión φ']), min: 0, max: 50, step: 0.5, fmt: (v) => `${v} mrad (${(v * 0.0573).toFixed(2)}°)`, modes: 'diff cbed 4d', show: () => S.pedOn, ends: ['', '', tr(['wide cone', 'cono ancho'])] },
  { chips: 'pedSteps', label: tr(['Azimuth steps around the cone', 'Pasos de acimut alrededor del cono']), small: true, opts: [8, 16, 32, 64].map((v) => [v, `${v}`]), modes: 'diff cbed 4d', show: () => S.pedOn },
  { slider: 'pedDescan', label: tr(['Descan error', 'Error de desbarrido']), min: 0, max: 10, step: 0.5, fmt: (v) => `${v} % de φ`, modes: 'diff cbed 4d', show: () => S.pedOn, ends: [tr(['matched', 'acoplado']), '', tr(['spots smear into rings', 'los puntos se difuminan en anillos'])] },
  { pFn: () => (S.pedOn ? tr([`The beam is tilted by φ and rotated on a cone, then brought back on axis below the specimen. Each spot is integrated through its rocking curve: intensities oscillate less with thickness and many more reflections appear. Each reflection here uses two-beam dynamical theory${sim.pedInfo ? ` (${Math.round(100 * sim.pedInfo.powerInReflections)} % of the diffracted signal is in crystal reflections)` : ''}; try the thickness slider with φ = 0 and with φ = 30 mrad.`, `El haz se inclina φ y gira sobre un cono, y luego se vuelve a traer al eje debajo de la muestra. Cada punto se integra a través de su curva de balanceo: las intensidades oscilan menos con el grosor y aparecen muchas más reflexiones. Cada reflexión aquí usa teoría dinámica de dos haces${sim.pedInfo ? ` (${Math.round(100 * sim.pedInfo.powerInReflections)} % de la señal difractada está en reflexiones del cristal)` : ''}; prueba el deslizador de grosor con φ = 0 y con φ = 30 mrad.`]) : tr(['Precession (PED): rock the beam on a hollow cone to get near-kinematical, mistilt-tolerant intensities.', 'Precesión (PED): balancea el haz sobre un cono hueco para conseguir intensidades casi cinemáticas y tolerantes a errores de inclinación.'])), modes: 'diff cbed' },
  { pFn: () => (S.pedOn ? tr([`Scanning precession (SPED): every pattern of the scan is precessed (up to 12 azimuths here), which makes the orientation and phase maps reliable. Use a nearly parallel probe (convergence ≈ 1–3 mrad) so the spots do not overlap, and keep φ ≲ 20 mrad: the simulated patterns hold reflections out to ≈ ${(1.85 - (S.pedPhi * 1e-3) / sim.lam).toFixed(1)} Å⁻¹ at this angle.`, `Precesión en barrido (SPED): cada patrón del barrido se precesa (hasta 12 acimuts aquí), lo que hace fiables los mapas de orientación y fase. Usa una sonda casi paralela (convergencia ≈ 1–3 mrad) para que los puntos no se solapen, y mantén φ ≲ 20 mrad: los patrones simulados aguantan reflexiones hasta ≈ ${(1.85 - (S.pedPhi * 1e-3) / sim.lam).toFixed(1)} Å⁻¹ con este ángulo.`]) : tr(['Scanning precession (SPED) precesses every pattern of the scan; choose the Orientation or Phase map virtual view to index the grains.', 'La precesión en barrido (SPED) precesa cada patrón del barrido; elige la vista virtual Orientation o Phase map para indexar los granos.'])), modes: '4d' },
  { pFn: () => computeNote('4d'), modes: '4d' },
  { chips: 'vdet', label: tr(['Virtual detector', 'Detector virtual']), modes: '4d', opts: [['bf', 'BF'], ['abf', 'ABF'], ['adf', 'ADF'], ['disk', tr(['Disk (DF)', 'Disco (DF)'])], ['dpc', 'DPC'], ['com', tr(['Center of mass', 'Centro de masas'])], ['ptycho', tr(['Ptychography', 'Pticografía'])], ['mptycho', tr(['Multislice ptycho', 'Pticografía multislice'])], ['orient', tr(['Orientation', 'Orientación'])], ['phase', tr(['Phase map', 'Mapa de fase'])]] },
  { chips: 'edsSel', label: tr(['Map element', 'Elemento a mapear']), modes: 'eds', dynOpts: () => [['all', tr(['All', 'Todos'])]].concat(sim.si ? [...new Set(sim.si.els.map((e) => e.sym))].map((s) => [s, s]) : []) },
  { chips: 'eelsRange', label: tr(['Spectrum range (preset)', 'Rango del espectro (preajuste)']), modes: 'eels', opts: [['zlp', tr(['Zero loss', 'Pérdida cero'])], ['low', tr(['Low loss', 'Pérdida baja'])], ['core', tr(['Core loss', 'Pérdida alta'])], ['high', tr(['High loss', 'Pérdida muy alta'])]] },
  { chips: 'eelsDisp', label: tr(['Dispersion (eV per channel)', 'Dispersión (eV por canal)']), small: true, modes: 'eels', opts: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1].map((v) => [v, `${v}`]) },
  { slider: 'eelsOffset', label: tr(['Energy offset (drift tube)', 'Desplazamiento de energía (tubo de deriva)']), min: -50, max: 3000, step: 0.5, fmt: (v) => `${v} eV`, modes: 'eels', ends: [tr(['zero loss', 'pérdida cero']), '', tr(['high loss', 'pérdida alta'])] },
  { pFn: () => { const [a, b] = sim.eelsRangeBounds(), z = sim.eels?.zlp; return tr([`2048 channels: ${a.toFixed(1)} to ${b.toFixed(1)} eV. Energy resolution ${sim.eelsRes().toFixed(2)} eV (gun ${S.profile.dE} eV + spectrometer), sampled by ${(sim.eelsRes() / S.eelsDisp).toFixed(1)} channels${sim.eelsRes() / S.eelsDisp < 3 ? ' (too coarse: the zero loss and edge fine structure are blurred by the channels)' : ''}.${z ? ` Zero loss measured: ${z.fwhm.toFixed(2)} eV wide at ${z.center >= 0 ? '+' : ''}${z.center.toFixed(2)} eV.` : ' The zero-loss peak is outside this range.'}`, `2048 canales: ${a.toFixed(1)} a ${b.toFixed(1)} eV. Resolución en energía ${sim.eelsRes().toFixed(2)} eV (cañón ${S.profile.dE} eV + espectrómetro), muestreada por ${(sim.eelsRes() / S.eelsDisp).toFixed(1)} canales${sim.eelsRes() / S.eelsDisp < 3 ? ' (demasiado grueso: la pérdida cero y la fina estructura del borde quedan borrosas por los canales)' : ''}.${z ? ` Pérdida cero medida: ${z.fwhm.toFixed(2)} eV de ancho a ${z.center >= 0 ? '+' : ''}${z.center.toFixed(2)} eV.` : ' El pico de pérdida cero está fuera de este rango.'}`]); }, modes: 'eels' },
  { buttons: [['alignZLP', tr(['Align zero loss', 'Alinear la pérdida cero'])]], modes: 'eels' },
  { chips: 'eelsSource', label: tr(['Source (zero-loss width)', 'Fuente (ancho de pérdida cero)']), small: true, modes: 'eels', opts: Object.entries(ZLP_SOURCES).map(([k, v]) => [k, v.label.replace(/ \(.*\)/, '')]) },
  { slider: 'eelsBeta', label: tr(['Collection semi-angle β', 'Semiángulo de colección β']), min: 1, max: 100, log: true, fmt: (v) => `${v < 10 ? (+v).toFixed(1) : Math.round(v)} mrad`, modes: 'eels', ends: [tr(['small: steep background', 'pequeño: fondo empinado']), '', tr(['large', 'grande'])] },
  { chips: 'eelsDet', label: tr(['Detector', 'Detector']), small: true, modes: 'eels', opts: [['ccd', tr(['Scintillator CCD', 'CCD con centelleador'])], ['direct', tr(['Direct electron', 'Electrón directo'])]] },
  { slider: 'eelsCurrent', label: tr(['Probe current', 'Corriente de la sonda']), min: 5, max: 2000, log: true, fmt: (v) => `${Math.round(v)} pA`, modes: 'eels' },
  { slider: 'eelsExp', label: tr(['Exposure per readout', 'Exposición por lectura']), dyn: () => ({ label: S.dualEels ? tr(['Core-loss exposure', 'Exposición de pérdida alta']) : tr(['Exposure per readout', 'Exposición por lectura']) }), min: 1e-4, max: 10, log: true, fmt: fmtS, modes: 'eels', ends: [tr(['short', 'corta']), '', tr(['long', 'larga'])] },
  { toggles: [['dualEels', tr(['Dual EELS: low loss + core loss together', 'EELS dual: pérdida baja + pérdida alta a la vez'])]], modes: 'eels' },
  { slider: 'eelsExpLow', label: tr(['Low-loss exposure', 'Exposición de pérdida baja']), min: 1e-5, max: 0.1, log: true, fmt: fmtS, modes: 'eels', show: () => S.dualEels },
  { pFn: () => {
    const e = sim.eels; if (!e) return '';
    const fw = Math.round(EELS_FULL_WELL).toLocaleString(), sat = (r, what) => (r.sat ? `${what}: <b>${tr([`${r.sat} channels saturated`, `${r.sat} canales saturados`])}</b> ${tr([`peak ${Math.round(r.peak).toLocaleString()} e⁻ per channel per readout, full well ${fw}`, `pico ${Math.round(r.peak).toLocaleString()} e⁻ por canal por lectura, pozo completo ${fw}`])}` : `${what}: ${tr([`peak ${Math.round(r.peak).toLocaleString()} e⁻ per channel per readout (full well ${fw})`, `pico ${Math.round(r.peak).toLocaleString()} e⁻ por canal por lectura (pozo completo ${fw})`])}`);
    return [sat(e.ro, S.dualEels ? tr(['Core loss', 'Pérdida alta']) : tr(['Spectrum', 'Espectro'])), e.low ? sat(e.low.ro, tr(['Low loss', 'Pérdida baja'])) : '', e.low?.tau != null ? tr([`Thickness from the low loss: t/λ = ${e.low.tau.toFixed(2)}${e.low.ro.sat ? ' (wrong: the zero loss is saturated)' : ''}`, `Grosor a partir de la pérdida baja: t/λ = ${e.low.tau.toFixed(2)}${e.low.ro.sat ? ' (mal: la pérdida cero está saturada)' : ''}`]) : ''].filter(Boolean).join('. ').replace(/<\/?b>/g, '') + '.';
  }, modes: 'eels' },
  { slider: 'eelsWin', inv: 'eelsWin', label: tr(['Energy window center', 'Centro de la ventana de energía']), dyn: () => { const [a, b] = sim.eelsRangeBounds(); return { min: Math.max(0, a), max: b, step: b - a > 500 ? 1 : b - a > 50 ? 0.5 : 0.05 }; }, fmt: (v) => `${v < 20 ? v.toFixed(2) : v.toFixed(0)} eV`, modes: 'eels' },
  { slider: 'eelsWidth', inv: 'eelsWin', label: tr(['Window width', 'Ancho de la ventana']), min: 0.5, max: 80, step: 0.5, fmt: (v) => `${v} eV`, modes: 'eels' },
  { toggles: [['bgsub', tr(['Subtract background', 'Restar el fondo'])]], modes: 'eels' },
  { chips: 'eelsYScale', label: tr(['Spectrum y axis', 'Eje y del espectro']), small: true, modes: 'eels', opts: [['log', 'Log₁₀'], ['lin', tr(['Linear', 'Lineal'])], ['split', tr(['Split gain', 'Ganancia dividida'])]] },
  { toggles: [['eelsFit', tr(['Fit the background (A·E⁻ʳ)', 'Ajustar el fondo (A·E⁻ʳ)'])], ['eelsLine', tr(['Line-scan preview', 'Vista previa de barrido lineal'])]], modes: 'eels', grid: true },
  { toggles: [['eelsDeconv', tr(['Fourier-ratio deconvolution', 'Deconvolución por razón de Fourier'])]], modes: 'eels', show: () => S.dualEels && S.eelsFit },
  { pFn: () => (S.eelsFit ? tr([`Drag the orange pre-edge window (or its handles) to fit the background; the blue window is the integration window.${R2.layout.eelsStats ? ` r = ${R2.layout.eelsStats.r.toFixed(2)}, S/B = ${R2.layout.eelsStats.SB.toPrecision(2)}, S/N = ${R2.layout.eelsStats.SN.toPrecision(3)}.` : ' Place the windows on an edge with some background before it.'}`, `Arrastra la ventana naranja de pre-borde (o sus tiradores) para ajustar el fondo; la ventana azul es la ventana de integración.${R2.layout.eelsStats ? ` r = ${R2.layout.eelsStats.r.toFixed(2)}, S/B = ${R2.layout.eelsStats.SB.toPrecision(2)}, S/N = ${R2.layout.eelsStats.SN.toPrecision(3)}.` : ' Coloca las ventanas sobre un borde con algo de fondo delante.'}`]) : ''), show: () => S.eelsFit, modes: 'eels' },
  { buttons: [['eelsWhole', tr(['Whole field', 'Campo completo'])], ['eelsMSA', tr(['Export spectrum (.msa)', 'Exportar espectro (.msa)'])]], modes: 'eels' },
  // spectrum-image acquisition (specimage.js): a full spectrum at every pixel of a scan
  { sec: 'Spectrum image', modes: 'eds eels' },
  { chips: 'siN', label: tr(['Scan', 'Barrido']), small: true, modes: 'eds eels', opts: SPI.SCAN_SIZES.map((n) => [n, `${n} × ${n}`]) },
  { slider: 'siDwell', label: tr(['Dwell per pixel', 'Posada por píxel']), min: 0.1, max: 1000, log: true, fmt: (v) => (v < 1 ? `${(+v * 1000).toFixed(0)} µs` : `${(+v).toPrecision(3)} ms`), modes: 'eds eels', ends: [tr(['fast, noisy', 'rápido, ruidoso']), '', tr(['slow, more dose', 'lento, más dosis'])] },
  { slider: 'siCurrent', label: tr(['Probe current', 'Corriente de la sonda']), min: 5, max: 5000, log: true, fmt: (v) => `${Math.round(v)} pA`, modes: 'eds' },
  { buttons: [['siStart', tr(['Acquire spectrum image', 'Adquirir imagen espectral'])], ['siStop', tr(['Stop', 'Detener'])], ['siExport', tr(['Export cube (.rpl + .raw)', 'Exportar cubo (.rpl + .raw)'])]], modes: 'eds eels' },
  { chips: 'siView', label: tr(['Show', 'Mostrar']), small: true, modes: 'eds eels', show: () => sim.siAcq?.plan.mode === S.mode, opts: [['live', tr(['Live spectrum and maps', 'Espectro y mapas en vivo'])], ['si', tr(['The spectrum image', 'La imagen espectral'])]] },
  { toggles: [['bgsub', tr(['Subtract background', 'Restar el fondo'])]], modes: 'eds', show: () => S.siView === 'si' && sim.siAcq?.plan.mode === 'eds' },
  { pFn: () => siNote(), modes: 'eds eels' },

  { sec: 'Time' },
  { slider: 'speed', inv: 'none', label: tr(['Simulation speed', 'Velocidad de simulación']), min: 0.1, max: 3, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
  { buttons: [['pause', tr(['Pause', 'Pausa'])], ['resetView', tr(['Reset view', 'Restablecer vista'])]] },
  { sec: 'Show' },
  { toggles: [['showLabels', tr(['Labels', 'Etiquetas'])], ['showElectrons', tr(['Electrons', 'Electrones'])], ['showGlass', tr(['Glass column', 'Columna de cristal'])], ['autoRotate', tr(['Slow orbit', 'Órbita lenta'])]], grid: true },
  { sec: 'Experiments' },
  { exp: 'single', title: tr(['One electron at a time', 'Un electrón cada vez']), desc: tr(['Dim the beam until electrons arrive singly. Watch the pattern emerge from random dots.', 'Atenua el haz hasta que los electrones lleguen de uno en uno. Observa cómo el patrón emerge de puntos aleatorios.']), icon: 'dots' },
  { exp: 'tour', title: tr(['Fly down the column', 'Vuela por la columna']), desc: tr(['Follow an electron from the gun to the detector, one component at a time.', 'Sigue a un electrón desde el cañón hasta el detector, componente a componente.']), icon: 'path' },
  { sec: 'Training scenarios' },
  { p: tr(['Alignment tasks with a hidden answer, as on a real microscope: the knob readings are not the true aberrations. With your consent the session is recorded (no personal data, nothing sent anywhere) to study how people align and judge an instrument.', 'Tareas de alineación con respuesta oculta, como en un microscopio real: las lecturas de los mandos no son las aberraciones verdaderas. Con tu consentimiento se graba la sesión (sin datos personales, nada se envía a ningún sitio) para estudiar cómo la gente alinea y juzga un instrumento.']) },
  { buttons: [['scn:tem-direct-align', tr(['TEM: direct alignments', 'TEM: alineaciones directas'])], ['scn:tem-focus-stig', tr(['TEM: focus and stigmate', 'TEM: enfocar y corregir astigmatismo'])], ['scn:corrector-ronch', tr(['Corrector: tune the Ronchigram', 'Corrector: ajustar el Ronchigram'])]] },
  { buttons: [['replayFile', tr(['Replay a session file…', 'Reproducir un fichero de sesión…'])], ['lastSession', tr(['Download last session', 'Descargar la última sesión'])]] },
  { sec: 'Voice and agent' },
  { p: tr(['Turn on AI mode with the brain button at the top of the controls (or <kbd>/</kbd>) and type a command, or hold <kbd>M</kbd> and say it: "switch to STEM", "defocus minus fifty", "load graphene", "acquire", "fit the CTF", "index the rings". Close misses are confirmed before they run. Connect an AI agent (temview-mcp, for example with emskills) to answer questions and run the microscope with you.', 'Activa el modo IA con el botón del cerebro arriba en los controles (o <kbd>/</kbd>) y escribe un comando, o mantén <kbd>M</kbd> y dilo: "switch to STEM", "defocus minus fifty", "load graphene", "acquire", "fit the CTF", "index the rings". Los errores cercanos se confirman antes de ejecutarse. Conecta un agente de IA (temview-mcp, por ejemplo con emskills) para responder preguntas y manejar el microscopio contigo.']) },
  { buttons: [['voiceHelp', tr(['What can I say?', '¿Qué puedo decir?'])], ['agent', tr(['Connect agent', 'Conectar agente'])]] },
  { sec: 'Python scripting' },
  { p: tr(['Script the microscope in Python: set the optics, acquire NumPy data, run analyses, and test automation against a hidden misalignment (challenges). The IDE runs Python in this browser; the same scripts run on a desktop with <code>tools/temview-py</code>, headless or driving this exhibit. Shortcut <kbd>P</kbd>.', 'Programa el microscopio en Python: ajusta la óptica, adquiere datos NumPy, ejecuta análisis y prueba automatizaciones contra una desalineación oculta (retos). El IDE ejecuta Python en este navegador; los mismos scripts corren en un escritorio con <code>tools/temview-py</code>, sin cabeza o manejando este exhibit. Atajo <kbd>P</kbd>.']) },
  { buttons: [['ide', tr(['Open the Python IDE', 'Abrir el IDE de Python'])]] },
  { sec: 'Data, dose and compute' },
  { p: tr(['What this acquisition would be on a real instrument: data size, time, dose, the memory its analysis needs, and where that analysis can run. Choose the scan, detector and timing; the estimate updates with every setting and is written into exported data.', 'Lo que esta adquisición sería en un instrumento real: tamaño de datos, tiempo, dosis, la memoria que su análisis necesita y dónde puede ejecutarse ese análisis. Elige barrido, detector y tiempos; la estimación se actualiza con cada ajuste y se escribe en los datos exportados.']) },
  ...['scan', 'det', 'bits', 'dwell_us', 'current_pA', 'exposure_s', 'frames', 'format', 'analysis'].map((k) => ({ chips: `plan.${k}`, label: tr(PLAN_LABEL_TR[k]), small: true, get: () => curPlan()[k], dynOpts: () => planOpts(k), show: () => k in curPlan() && planOpts(k).length > 1 })),
  { footprint: true },
  // Tier 3 (bundle.js): a job bundle for a cluster, and its results back into the viewers
  { buttons: [['hpcBundle', tr(['Export HPC bundle (Slurm, Apptainer)', 'Exportar paquete HPC (Slurm, Apptainer)'])], ['loadResults', tr(['Load results…', 'Cargar resultados…'])]] },
  { pFn: () => importNote() },
  { sec: 'Digital twin' },
  { p: tr(['The instrument profile holds what belongs to one particular microscope (energy spread, Cc, Cs, illumination). Calibrate it from your own data, save the whole session, and export what the detectors record.', 'El perfil del instrumento guarda lo que pertenece a un microscopio concreto (ensanchamiento de energía, Cc, Cs, iluminación). Calíbralo con tus propios datos, guarda la sesión completa y exporta lo que registran los detectores.']) },
  { chips: 'profile', label: tr(['Instrument profile', 'Perfil del instrumento']), get: () => S.profile.preset, dynOpts: () => Object.entries(PRESETS).map(([k, v]) => [k, v.name.split(',')[0]]) },
  { twin: true },
  { buttons: [['calib', tr(['Calibrate from data…', 'Calibrar a partir de datos…'])]] },
  { buttons: [['saveSession', tr(['Save session', 'Guardar sesión'])], ['loadSession', tr(['Load session', 'Cargar sesión'])]] },
  { buttons: [['exportData', tr(['Export data (.npz)', 'Exportar datos (.npz)'])], ['exportProfile', tr(['Export profile', 'Exportar perfil'])]] },
  { buttons: [['abtem', tr(['Simulate with abTEM…', 'Simular con abTEM…'])], ['connect', tr(['Connections…', 'Conexiones…'])]] },
  { sec: 'Instrument readout' },
  { table: true },
  // last, at the bottom of the controls: this computer's resources and the limits they set (resources.js)
  { sec: 'Status of this computer' },
  { pFn: () => statusLine() },
  { buttons: [['status', tr(['Resources, limits and lab computers…', 'Recursos, límites y ordenadores del laboratorio…'])]] },
];

const ICONS = {
  dots: '<svg viewBox="0 0 32 32"><g fill="currentColor"><circle cx="8" cy="10" r="1.6"/><circle cx="15" cy="7" r="1.2"/><circle cx="22" cy="12" r="1.8"/><circle cx="11" cy="18" r="1.3"/><circle cx="19" cy="21" r="1.6"/><circle cx="25" cy="24" r="1.1"/><circle cx="7" cy="25" r="1"/><circle cx="16" cy="14" r="2.3" opacity=".9"/></g></svg>',
  path: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M16 3v5M10 10h12M16 8c-5 5 5 9 0 14M9 22h14M16 22v7"/><circle cx="16" cy="29" r="1.6" fill="currentColor"/></svg>',
};

// ------------------------------------------------------------------ build controls
// the specimen section: cards, 3D structure viewer, details, preview of uploaded structures (specui.js)
let specUI = null;
function specimenUI() {
  return (specUI ??= createSpecimenUI({
    S, get sim() { return sim; }, setSpec, setMode, download,
    isLor: () => LOR.split(' ').includes(S.mode),
    explain: (html) => { $('#change').hidden = false; $('#change').innerHTML = html; },
    usage: (k) => usage.count(k),
    showInResults: (on) => setStructView(on),
  }));
}
// the results panel shows the 3D structure instead of the detector (button in its header)
function setStructView(on) {
  document.body.classList.toggle('detStruct', on);
  $('#btnStruct')?.setAttribute('aria-pressed', on);
  specimenUI().showInResults(on);
}
const panel = $('#controlsBody');
const bound = [];
// on narrow screens, control sections fold; these start folded
const folded = new Set(['Time', 'Show', 'Instrument readout']);
function build() {
  let secName = null;
  for (const c of controls()) {
    let el;
    if (c.sec) {
      el = document.createElement('h3');
      el.className = 'sec';
      el.textContent = dict(SEC_ES, c.sec);
      secName = c.sec;
      const name = c.sec;
      el.addEventListener('click', () => {
        if (!document.body.classList.contains('stacked')) return;
        folded.has(name) ? folded.delete(name) : folded.add(name);
        refreshControls();
      });
      bound.push({ c, el });
    } else if (c.slider) {
      el = document.createElement('div');
      el.className = 'ctl slider';
      el.innerHTML = `<div class="row"><label>${c.label}</label><span class="val"></span></div><input type="range"><div class="ends">${(c.ends || ['', '', '']).map((e) => `<span>${e}</span>`).join('')}</div>${c.note ? `<p class="note">${c.note}</p>` : ''}`;
      if (!c.ends) el.querySelector('.ends').remove();
      const input = el.querySelector('input');
      input.addEventListener('input', () => {
        const d = sliderDef(c);
        const v = d.log ? logMap(d.min, d.max).from(+input.value) : +input.value;
        if (c.ab) { S.ab[c.slider] = +v; sim.invalidate('ab'); refreshControls(); explainChange('ab'); return; }
        if (c.stig !== undefined) { // the stigmator pair sets the two-fold astigmatism A1 as an (X, Y) vector
          const xy = stigXY(); xy[c.stig] = +v;
          S.ab.A1 = +Math.hypot(xy[0], xy[1]).toFixed(2); S.ab.A1a = Math.round(((Math.atan2(xy[1], xy[0]) * 90) / Math.PI + 180) % 180);
          sim.invalidate('ab'); refreshControls(); explainChange('ab'); return;
        }
        set(d.key, d.log ? v : +v.toFixed(4), c.inv ?? (c.slider === 'cs' ? 'cs' : c.slider === 'alpha' ? 'alpha' : d.key));
      });
      bound.push({ c, el, input, val: el.querySelector('.val') });
    } else if (c.chips) {
      el = document.createElement('div');
      el.className = 'ctl';
      el.innerHTML = `${c.label ? `<div class="row"><label>${c.label}</label></div>` : ''}<div class="chips${c.small ? ' small' : ''}"></div>`;
      const box = el.querySelector('.chips');
      bound.push({ c, el, box });
      renderChips({ c, box });
    } else if (c.buttons) {
      el = document.createElement('div');
      el.className = 'ctl buttons';
      for (const [id, text] of c.buttons) {
        const b = document.createElement('button');
        b.className = 'btn'; b.dataset.act = id; b.textContent = text;
        b.addEventListener('click', () => action(id, b));
        el.appendChild(b);
      }
      bound.push({ c, el });
    } else if (c.toggles) {
      el = document.createElement('div');
      el.className = 'ctl toggles' + (c.grid ? ' grid' : '');
      for (const [key, text] of c.toggles) {
        const b = document.createElement('button');
        b.className = 'tog'; b.dataset.key = key;
        b.innerHTML = `<i></i>${text}`;
        b.addEventListener('click', () => set(key, !S[key], key));
        el.appendChild(b);
      }
      bound.push({ c, el });
    } else if (c.exp) {
      el = document.createElement('button');
      el.className = 'exp';
      el.dataset.exp = c.exp;
      el.innerHTML = `<span class="ico">${ICONS[c.icon]}</span><span><b>${c.title}</b><small>${c.desc}</small></span>`;
      el.addEventListener('click', () => action(c.exp, el));
      bound.push({ c, el });
    } else if (c.p || c.pFn) {
      el = document.createElement('p');
      el.className = 'ctl note';
      el.innerHTML = c.p ?? '';
      bound.push({ c, el });
    } else if (c.specGrid || c.specView || c.specInfo) {
      el = document.createElement('div');
      const ui = specimenUI();
      if (c.specGrid) ui.grid(el); else if (c.specView) ui.card(el); else ui.info(el);
      bound.push({ c, el });
    } else if (c.expDesign) {
      el = document.createElement('div');
      el.className = 'ctl expdesign';
      el.innerHTML = `<div class="row"><label>${tr(['Start from', 'Empezar desde'])}</label></div><select class="expPreset"><option value="">${tr(['Your own design (keep the current settings)', 'Tu propio diseño (conserva los ajustes actuales)'])}</option>${INSITU.PRESETS.map(([f, t]) => `<option value="${f}">${t}</option>`).join('')}</select>
        <div class="row"><label>${tr(['Experiment name', 'Nombre del experimento'])}</label></div><input class="expName" type="text" maxlength="80" placeholder="${tr(['e.g. Pt sintering in 10 mbar O₂', 'p. ej. Sinterizado de Pt en 10 mbar de O₂'])}">
        <div class="row"><label>${tr(['The question it answers', 'La pregunta que responde'])}</label></div><textarea class="expGoal" rows="2" maxlength="400" placeholder="${tr(['e.g. At what temperature do the particles start to coarsen?', 'p. ej. ¿A qué temperatura empiezan a engordar las partículas?'])}"></textarea>`;
      const nm = el.querySelector('.expName'), gl = el.querySelector('.expGoal');
      nm.value = S.expName; gl.value = S.expGoal;
      nm.addEventListener('input', () => { S.expName = nm.value; });
      gl.addEventListener('input', () => { S.expGoal = gl.value; });
      el.querySelector('.expPreset').addEventListener('change', async (e) => {
        const f = e.target.value; if (!f) return;
        try { const txt = await fetch(new URL(`../tools/insitu/sessions/${f}.json`, import.meta.url)).then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); }); loadSessionFile(txt); S.movOn = true; sim.discardMovie?.(); nm.value = S.expName; gl.value = S.expGoal; refreshControls(); }
        catch (err) { voice.flash(tr([`<b>Could not load ${f}</b><p>${String(err.message ?? err)}</p>`, `<b>No se pudo cargar ${f}</b><p>${String(err.message ?? err)}</p>`]), 5000); }
      });
      bound.push({ c, el });
    } else if (c.obsPick) {
      el = document.createElement('div');
      el.className = 'ctl obspick';
      bound.push({ c, el });
    } else if (c.liqMap) {
      el = document.createElement('canvas');
      el.className = 'ctl liqmap';
      el.setAttribute('aria-label', tr(['The liquid cell window seen from above: liquid thickness and the stage position', 'La ventana de la celda líquida vista desde arriba: grosor del líquido y posición del platino']));
      bound.push({ c, el });
    } else if (c.calib) {
      el = document.createElement('div');
      el.className = 'ctl calib';
      bound.push({ c, el });
    } else if (c.obsPlot) {
      el = document.createElement('canvas');
      el.className = 'ctl ivplot obsplot'; el.width = 560; el.height = 220;
      el.setAttribute('aria-label', tr(['The experiment’s observables against time', 'Los observables del experimento frente al tiempo']));
      bound.push({ c, el });
    } else if (c.timeline) {
      el = document.createElement('div');
      el.className = 'ctl timeline';
      renderTimeline(el);
      bound.push({ c, el });
    } else if (c.ivPlot) {
      el = document.createElement('canvas');
      el.className = 'ctl ivplot'; el.width = 560; el.height = 220;
      el.setAttribute('aria-label', 'I–V trace of the biasing chip');
      bound.push({ c, el });
    } else if (c.footprint) {
      el = document.createElement('table');
      el.className = 'data footprint';
      el.innerHTML = '<tbody id="fpBody"></tbody>';
      bound.push({ c, el });
    } else if (c.twin) {
      el = document.createElement('table');
      el.className = 'data twin';
      el.innerHTML = '<tbody id="twinBody"></tbody>';
      bound.push({ c, el });
    } else if (c.table) {
      el = document.createElement('table');
      el.className = 'data';
      el.innerHTML = '<tbody id="dataBody"></tbody>';
      bound.push({ c, el });
    }
    if (c.modes) el.dataset.modes = c.modes;
    bound[bound.length - 1].sec = secName;
    panel.appendChild(el);
  }
  // section visibility is inherited: elements after a moded section header share its modes
  let secModes = null;
  for (const b of bound) if (b.c.sec) secModes = b.c.modes || null; else if (secModes && !b.c.modes) b.el.dataset.modes = secModes;
  document.querySelectorAll('h3.sec[data-modes]').forEach(() => {});
  for (const b of bound) if (b.c.sec && b.c.modes) b.el.dataset.modes = b.c.modes;
}
function sliderDef(c) {
  const d = { key: c.slider, min: c.min, max: c.max, step: c.step ?? 0.01, log: c.log, fmt: c.fmt };
  if (c.dyn) Object.assign(d, c.dyn());
  return d;
}
function chipOpts(c) { return c.dynOpts ? c.dynOpts() : c.opts; }
function renderChips({ c, box }) {
  const opts = chipOpts(c);
  const sig = JSON.stringify(opts);
  if (box.dataset.sig !== sig) {
    box.dataset.sig = sig;
    box.innerHTML = '';
    for (const [v, text] of opts) {
      const b = document.createElement('button');
      b.className = 'chip';
      b.textContent = text;
      b.dataset.v = JSON.stringify(v);
      b.addEventListener('click', () => chip(c.chips, v));
      box.appendChild(b);
    }
  }
  const cur = c.get ? c.get() : S[c.chips];
  box.querySelectorAll('.chip').forEach((b) => b.classList.toggle('on', JSON.stringify(cur) === b.dataset.v));
}

function refreshControls() {
  document.body.dataset.mode = S.mode;
  specUI?.update();
  for (const b of bound) {
    const stacked = document.body.classList.contains('stacked');
    if (b.c.sec) b.el.classList.toggle('closed', stacked && folded.has(b.c.sec));
    const vis = (!b.el.dataset.modes || b.el.dataset.modes.split(' ').includes(S.mode)) && (!b.c.show || b.c.show()) && !(stacked && !b.c.sec && folded.has(b.sec));
    b.el.hidden = !vis;
    if (!vis) continue;
    if (b.input) {
      const d = sliderDef(b.c);
      const lm = d.log ? logMap(d.min, d.max) : null;
      b.input.min = d.log ? 0 : d.min; b.input.max = d.log ? 1000 : d.max; b.input.step = d.log ? 1 : d.step;
      const v = b.c.ab ? S.ab[d.key] : b.c.stig !== undefined ? stigXY()[b.c.stig] : S[d.key];
      b.input.value = lm ? lm.to(v) : v;
      const p = ((+b.input.value - +b.input.min) / (+b.input.max - +b.input.min)) * 100;
      b.input.style.setProperty('--p', `${clamp(p, 0, 100)}%`);
      b.val.textContent = (d.fmt || b.c.fmt)(v);
      if (d.label) b.el.querySelector('label').textContent = d.label;
    }
    if (b.box) renderChips(b);
    if (b.c.pFn) b.el.textContent = b.c.pFn();
    if (b.c.toggles) b.el.querySelectorAll('.tog').forEach((t) => t.classList.toggle('on', !!S[t.dataset.key]));
  }
  document.querySelectorAll('[data-act="pause"]').forEach((b) => (b.textContent = S.paused ? tr(['Resume', 'Reanudar']) : tr(['Pause', 'Pausa'])));
  document.querySelectorAll('.exp').forEach((e) => e.classList.toggle('on', (e.dataset.exp === 'single' && !!sim.single) || (e.dataset.exp === 'tour' && !!scene.tour)));
  document.querySelectorAll('.modes button').forEach((b) => b.classList.toggle('on', b.dataset.mode === S.mode));
  document.querySelectorAll('.clarity button').forEach((b) => b.classList.toggle('on', b.dataset.v === S.clarity));
  const singleOk = !['eds', 'eels', 'ilh', 'ltem', 'lstem'].includes(S.mode);
  const se = $('.exp[data-exp="single"]');
  if (se) se.classList.toggle('disabled', !singleOk);
  if ($('#infoTitle')) { renderInfo(); updateDetectorHeader(); }
}

// ------------------------------------------------------------------ state changes
function set(key, v, inv = key) {
  // the Status limits (resources.js): heavy settings stay within what this computer handles
  const c = limitCap(key);
  if (typeof v === 'number' && v > c) { v = c; voice.flash(tr([`<b>Limited to ${LIMIT_TEXT[key][1](c)}</b><p>The most this computer handles comfortably (Status, at the bottom of the controls). Switch the limits off there.</p>`, `<b>Limitado a ${LIMIT_TEXT[key][1](c)}</b><p>Lo máximo que este ordenador maneja con holgura (Estado, al final de los controles). Ahí puedes apagar los límites.</p>`]), 3500); }
  inv = setState(S, sim, key, v, inv);
  if (inv === null) return;
  refreshControls();
  explainChange(inv === 'cs' ? 'cs' : ['tiltX', 'tiltY'].includes(key) ? 'tilt' : ['detIn', 'detOut'].includes(key) ? 'det' : ['alpha', 'alpha4d'].includes(key) ? 'alpha' : ['eelsWin', 'eelsWidth'].includes(key) ? 'eelsWin' : key);
}

// a zone written with its first non-zero index positive ([1̅1̅0] → [110])
const canonZone = (z) => { const f = z.find((v) => v !== 0); return f < 0 ? z.map((v) => -v) : z; };
function setZone(v) {
  lorSet(S, set, { op: 'set', k: 'zone', v });
  sim.invalidate('stage');
  refreshControls();
  explainChange('spec');
}
function chip(key, v) {
  if (key === 'spec') return setSpec(v);
  if (key === 'zone') {
    if (v === 'built') return setZone(null);
    if (v === 'custom') {
      const t = prompt(tr(['Zone axis [u v w] along the beam (three integers, e.g. 1 1 0 or 1 -1 2):', 'Eje de zona [u v w] a lo largo del haz (tres enteros, p. ej. 1 1 0 o 1 -1 2):']), S.zone ? S.zone.join(' ') : '1 1 0');
      if (t == null) return;
      const z = t.trim().split(/[\s,]+/).map(Number);
      if (z.length !== 3 || !z.every((x) => Number.isInteger(x) && Math.abs(x) <= 9) || !z.some((x) => x)) { $('#change').hidden = false; $('#change').innerHTML = tr(['<small>Zone axis</small><p>Three integers from −9 to 9, not all zero, e.g. 1 1 0.</p>', '<small>Eje de zona</small><p>Tres enteros de −9 a 9, no todos cero, p. ej. 1 1 0.</p>']); return; }
      const g = z.reduce((a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; });
      return setZone(canonZone(z.map((x) => x / g)));
    }
    return setZone(v.split(',').map(Number));
  }
  if (key.startsWith('plan.')) { S.plan = { ...S.plan, [S.mode]: { ...(S.plan[S.mode] ?? {}), [key.slice(5)]: v } }; refreshControls(); return updateFootprint(); }
  if (key === 'profile') return setProfile(newProfile(v), 'profile');
  const why = chipState(S, sim, key, v);
  if (why) { refreshControls(); return explainChange(why); }
  set(key, v, key === 'kV' ? 'kV' : key);
}

const resetVdet = () => resetVdetState(S, sim);

function setSpec(v) {
  specState(S, sim, v);
  refreshControls();
  explainChange('spec');
}

function setMode(m) {
  if (m === S.mode) return;
  if (scn?.recorder.active) scn.recorder.event('mode', { from: S.mode, to: m });
  modeState(S, sim, m);
  infoOpen = false;
  refreshControls();
  renderInfo();
  explainChange(null);
  updateDetectorHeader();
  if (autoNarrate) N.speak('mode-' + m);
  else if (N.playing()?.startsWith('mode-')) N.stop();
}

function action(id, el) {
  if (id.startsWith('scn:')) { usage.count(`task_${id.slice(4)}`); return scn.start(id.slice(4)); }
  if (id === 'voiceHelp') { setAI(true); return voice.handle('help'); }
  if (id === 'ide') { usage.count('python'); return ide.toggle(); }
  if (id === 'agent') { if (agent.connected || agent.status === 'connecting') return agent.disconnect(); usage.count('agent'); usage.input('agent'); return agent.connect(); }
  if (id === 'replayFile') return $('#fileReplay').click();
  if (id === 'lastSession') { if (scn.lastSession) scn.downloadSession(scn.lastSession); else { $('#change').hidden = false; $('#change').innerHTML = tr(['<small>No recorded session yet</small><p>Run a training scenario with recording on, then download it here.</p>', '<small>Aún no hay sesión grabada</small><p>Ejecuta un escenario de entrenamiento con la grabación activada y descárgalo aquí.</p>']); } return; }
  if (scn.blocked(id)) { scn.recorder.event('blocked', { id }); $('#change').hidden = false; $('#change').innerHTML = tr(['<small>Not in this task</small><p>Automatic tuning is disabled in this scenario: the point is to see how people do it by hand.</p>', '<small>No está en esta tarea</small><p>El ajuste automático está deshabilitado en este escenario: la gracia es ver cómo se hace a mano.</p>']); return; }
  if (scn.recorder.active) scn.recorder.event('button', { id });
  if (id === 'zone') { S.tiltX = 0; S.tiltY = 0; sim.invalidate('tilt'); refreshControls(); explainChange('tilt'); }
  if (id === 'optfocus') set('df', optimalDefocus(S, sim), 'df');
  if (id === 'pause') { S.paused = !S.paused; refreshControls(); }
  if (id === 'alignZLP') { sim.alignZLP(); explainChange('alignZLP'); }
  if (id === 'refocus') { sim.invalidate('series'); explainChange('series'); }
  if (id === 'newGrid') { sim.newGrid(); sim.invalidate('spec'); refreshControls(); explainChange('newGrid'); }
  if (id === 'calib') openCalibration({ S, sim, onApply: applyCalibration });
  if (id === 'saveSession') saveSession();
  if (id === 'loadSession') $('#fileSession').click();
  if (id === 'exportData') exportData();
  if (id === 'hpcBundle') return exportBundle();
  if (id === 'loadResults') return pickResults();
  if (id === 'abtem') openAbTEM({ S, sim, mainCv, download });
  if (id === 'connect') openConnect({ S, sim, download });
  if (id === 'status') return openStatus();
  if (id === 'movRec') { sim.startMovie(); refreshControls(); return; }
  if (id === 'movStop') { sim.stopMovie(); refreshControls(); return; }
  if (id === 'movDiscard') { sim.discardMovie(); refreshControls(); return; }
  if (id === 'tlAdd') { const r = el.closest('.timeline'), q = (s) => r.querySelector(s).value; const key = q('.tlKey'), t0 = Math.max(0, +q('.tlT0')), t1 = Math.max(t0, +q('.tlT1')), Q = INSITU.QUANTITIES[key]; const to = Q.choices ? q('.tlTo') : Math.min(Q.max, Math.max(Q.min, +q('.tlTo'))); if (Q.choices || isFinite(to)) S.timeline = [...(S.timeline ?? []), { key, t0, t1, to }].sort((a, b) => a.t0 - b.t0); renderTimeline(r); return; }
  if (id === 'newChip') { sim.resetBias(); refreshControls(); return; }
  if (id === 'newCell') { sim.resetLiquid(); sim.resetGas(); S.paused = false; refreshControls(); return; }
  if (id === 'exportProfile') download(new Blob([JSON.stringify(S.profile, null, 1)], { type: 'application/json' }), `instrument-profile-${S.profile.preset}.json`);
  if (id === 'restore') { sim.restoreSpecimen(); explainChange('restore'); }
  if (id === 'lorReset') {
    // saturate and relax: the vortex (or the Landau pattern) comes back with a random sense, and a random core
    S.lorChir = Math.random() < 0.5 ? -1 : 1; S.lorPol = Math.random() < 0.5 ? -1 : 1;
    sim.invalidate('magnet'); explainChange('lorReset');
  }
  if (id === 'edCollect') { sim.startED3D(); return; }
  if (id === 'spaCollect') { sim.startSPA(); return; }
  if (id === 'spaExport') return exportSPA();
  if (id === 'tomoCollect') { sim.startTomo(); return; }
  if (id === 'tomoExport') return exportMRC();
  if (id === 'edExport') return exportSMV();
  if (id === 'siStart') { sim.startSI(); refreshControls(); explainChange('siStart'); return; }
  if (id === 'siStop') { sim.stopSI(); refreshControls(); return; }
  if (id === 'siExport') return exportSI();
  if (id === 'eelsWhole') { S.eelsPx = null; sim.invalidate('eelsPx'); return; }
  if (id === 'eelsMSA') return exportMSA();
  if (id === 'loadXYZ') specimenUI().pickFile(); // preview first: check, orient and load from the structure card
  if (id.startsWith('lib')) {
    const [i, j] = ML.nearest(S.cx / 1e4, S.cy / 1e4) ?? [0, 0], n = ML.LIB.n;
    const to = { libPrev: [Math.max(0, i - 1), j], libNext: [Math.min(n - 1, i + 1), j], libRow: [i, Math.min(n - 1, j + 1)], libRand: [Math.floor(Math.random() * n), Math.floor(Math.random() * n)], libAuCo: [945, 49] }[id]; // libAuCo: in the Au–Co pen's block
    // from a wide view, a particle button zooms back in to the particle
    if (to) { libGoto(S, sim, ...to, true); if (S.fov > 2000) set('fov', P.SPECIMENS.lib.fov, 'fov'); refreshControls(); explainChange('stage'); }
    if (id === 'libChip') { S.cx = S.cy = ((n - 1) / 2) * ML.LIB.pitch_um * 1e4; sim.invalidate('stage'); set('fov', fovMax(S), 'fov'); refreshControls(); explainChange('stage'); }
  }
  if (id === 'fresh') { S.cx += 6 * (Math.random() - 0.5); sim.freshArea(); sim.invalidate('stage'); explainChange('fresh'); }
  if (id === 'scramble') {
    const r = () => Math.random();
    S.ab = { A1: 15 + 45 * r(), A1a: Math.round(180 * r()), B2: 150 + 500 * r(), B2a: Math.round(360 * r()), A2: 100 + 500 * r(), A2a: Math.round(120 * r()), A3: 2 + 6 * r(), A3a: Math.round(90 * r()) };
    for (const k of ['A1', 'B2', 'A2']) S.ab[k] = Math.round(S.ab[k]);
    S.ab.A3 = +S.ab.A3.toFixed(1);
    if (S.corrector) { S.csCor = Math.round(-25 + 50 * r()); }
    S.df = S.dfFam.probe = +(-40 + 80 * r()).toFixed(1);
    sim.invalidate('ab'); refreshControls(); explainChange('scramble');
  }
  if (id === 'autotune') autoTune();
  if (id === 'resetView') scene.resetView();
  if (id === 'single') {
    if (['eds', 'eels', 'ilh', 'ltem', 'lstem'].includes(S.mode)) return;
    sim.startSingle(!sim.single);
    refreshControls();
    explainChange('single');
  }
  if (id === 'tour') {
    if (scene.tour) { scene.stopTour(); return; }
    scene.startTour(tourStops(), (s, i, n) => {
      const cap = $('#tourCap');
      if (!s) { cap.hidden = true; refreshControls(); return; }
      cap.hidden = false;
      cap.innerHTML = `<small>${i + 1} / ${n}</small><b>${s.title}</b><p>${s.text}</p>`;
      cap.classList.remove('in'); void cap.offsetWidth; cap.classList.add('in');
      refreshControls();
    });
    refreshControls();
  }
}

// Corrector software: measure, then null aberrations order by order (as real correctors do).
let tuning = null;
function autoTune() {
  if (tuning) return;
  if (!S.corrector) chip('corrector', true);
  const steps = [
    [tr(['Measuring aberrations from Ronchigram…', 'Midiendo las aberraciones a partir del Ronchigram…']), {}],
    [tr(['1st order: defocus C1 and 2-fold astigmatism A1', '1er orden: desenfoque C1 y astigmatismo de 2 pliegues A1']), { df: 0, A1: 0 }],
    [tr(['2nd order: axial coma B2 and 3-fold astigmatism A2', '2º orden: coma axial B2 y astigmatismo de 3 pliegues A2']), { B2: 0, A2: 0 }],
    [tr(['3rd order: spherical aberration C3 and 4-fold A3', '3er orden: aberración esférica C3 y A3 de 4 pliegues']), { csCor: 1, A3: 0 }],
    [tr(['Fine-tuning residuals', 'Ajuste fino de los residuos']), { df: 0, A1: 0, B2: 0, A2: 0, A3: 0, csCor: 1 }],
  ];
  let i = 0;
  const log = [];
  const next = () => {
    if (i >= steps.length) { tuning = null; explainChange('autotuned'); return; }
    const [msg, target] = steps[i++];
    log.push(msg);
    $('#change').hidden = false;
    $('#change').innerHTML = tr([`<small>Corrector software</small><p>${log.map((l, k) => `${k === log.length - 1 ? '▸' : '✓'} ${l}`).join('<br>')}</p>`, `<small>Software del corrector</small><p>${log.map((l, k) => `${k === log.length - 1 ? '▸' : '✓'} ${l}`).join('<br>')}</p>`]);
    const from = { df: S.df, csCor: S.csCor, ...S.ab }, t0 = performance.now();
    const anim = () => {
      const f = Math.min(1, (performance.now() - t0) / 900), e = 1 - Math.pow(1 - f, 3);
      for (const [k, v] of Object.entries(target)) {
        const res = (Math.random() - 0.5) * (k === 'df' ? 0.4 : k === 'csCor' ? 0.6 : k === 'A3' ? 0.1 : 2);
        const goal = v + (f === 1 ? res * 0.3 : 0);
        const val = from[k] + (goal - from[k]) * e;
        if (k === 'df') { S.df = S.dfFam.probe = +val.toFixed(1); }
        else if (k === 'csCor') S.csCor = Math.round(val);
        else S.ab[k] = k === 'A3' ? +Math.max(0, val).toFixed(1) : Math.max(0, Math.round(val));
      }
      sim.invalidate('ab'); refreshControls();
      if (f < 1) requestAnimationFrame(anim); else setTimeout(next, 350);
    };
    tuning = requestAnimationFrame(anim);
  };
  next();
}

function tourStops() {
  const b = P.betaOf(S.kV);
  const st = [
    { y: 5.3, pos: [2.4, 5.9, 3.8], title: tr(['The electron gun', 'El cañón de electrones']), text: tr([`A needle of tungsten, sharpened to a ~100 nm tip and heated, sheds electrons that are then accelerated through ${S.kV},000 volts. They leave at ${b.toFixed(2)} × the speed of light.`, `Una aguja de tungsteno, afilada hasta una punta de ~100 nm y calentada, desprende electrones que luego se aceleran a través de ${S.kV},000 voltios. Salen a ${b.toFixed(2)} × la velocidad de la luz.`]) },
    { y: 3.35, pos: [3.2, 3.9, 4.8], title: tr(['Condenser lenses', 'Lentes condensadoras']), text: tr(['There’s no glass here: these are copper coils in iron shrouds. Their magnetic field bends each electron via the Lorentz force. Lens strength is set by current, so the beam is focused and zoomed without moving parts. Watch it cross over between them.', 'Aquí no hay cristal: son bobinas de cobre dentro de carcasas de hierro. Su campo magnético curva cada electrón mediante la fuerza de Lorentz. La fuerza de la lente se fija con corriente, así que el haz se enfoca y se amplia sin piezas móviles. Mira cómo cruza entre ellas.']) },
    { y: 2.15, pos: [2.8, 2.6, 4.2], title: tr(['Apertures & scan coils', 'Diafragmas y bobinas de barrido']), text: tr(['A platinum disk with a tiny hole trims the beam. In STEM mode, pairs of scan coils tilt the beam back and forth so it pivots about the specimen and rasters across it.', 'Un disco de platino con un agujero diminuto recorta el haz. En modo STEM, pares de bobinas de barrido inclinan el haz hacia adelante y hacia atrás para que pivote sobre la muestra y la barrida punto a punto.']) },
    { y: 0.78, pos: [1.7, 1.25, 2.9], title: tr(['Objective lens & specimen', 'Lente objetivo y muestra']), text: tr(['This is the heart of the microscope. The sample sits in a ~5 mm gap inside a field of about 2 tesla. The aberrations of this one lens set the resolution of the whole instrument.', 'Este es el corazón del microscopio. La muestra descansa en un entrehierro de ~5 mm dentro de un campo de unos 2 tesla. Las aberraciones de esta única lente fijan la resolución de todo el instrumento.']) },
    { y: -0.2, pos: [2.2, 0.1, 3.2], title: tr(['Back focal plane', 'Plano focal posterior']), text: tr(['Every electron leaving the sample in the same direction meets at one point here, so a diffraction pattern forms naturally inside every TEM. Apertures placed here choose which beams form the image.', 'Todos los electrones que salen de la muestra en la misma dirección se encuentran aquí en un punto, así que un patrón de difracción se forma de manera natural dentro de todo TEM. Los diafragmas colocados aquí eligen qué haces forman la imagen.']) },
    { y: -1.9, pos: [3.1, -1.3, 4.9], title: tr(['Intermediate & projector lenses', 'Lentes intermedias y proyector']), text: tr(['By choosing which plane to focus on, these lenses magnify either the image or the diffraction pattern, up to about a million times.', 'Eligiendo en qué plano enfocar, estas lentes amplían la imagen o el patrón de difracción, hasta cerca de un millón de veces.']) },
    { y: -3.5, pos: [3.4, -2.3, 5.6], title: tr(['Detectors', 'Detectores']), text: tr(['A phosphor screen or direct-electron camera for images and patterns. Ring-shaped detectors for STEM. A pixel camera that records a whole diffraction pattern per probe position for 4D-STEM.', 'Una pantalla fosforescente o una cámara de electrón directo para imágenes y patrones. Detectores con forma de anillo para STEM. Una cámara de píxeles que registra un patrón de difracción completo por posición de la sonda para 4D-STEM.']) },
  ];
  if (S.mode === 'eels') st.push({ y: -4.7, pos: [4.4, -3.4, 5.6], title: tr(['The spectrometer', 'El espectrómetro']), text: tr(['A magnetic prism bends electrons that lost energy more strongly, fanning the beam into a spectrum. It resolves differences of a fraction of an electron-volt out of 200,000.', 'Un prisma magnético curva más fuertemente los electrones que perdieron más energía, abriendo el haz en abanico hasta formar un espectro. Resuelve diferencias de una fracción de electrovoltio entre 200,000.']) });
  st.push({ y: 0.75, pos: scene.home.pos.toArray(), title: tr(['Gun → lenses → specimen → lenses → detector', 'Cañón → lentes → muestra → lentes → detector']), text: tr(['Every image in this exhibit is produced by this chain. Change any part of it in the controls and the physics recomputes.', 'Cada imagen de este exhibit la produce esta cadena. Cambia cualquier parte de ella en los controles y la física se recalcula.']), dur: 6 });
  return st;
}

// ------------------------------------------------------------------ text panels
let infoOpen = false;
function renderInfo() {
  const stacked = document.body.classList.contains('stacked');
  $('.explain').classList.toggle('folded', stacked && !infoOpen);
  $('#infoMore').hidden = !stacked;
  $('#infoMore').textContent = infoOpen ? tr(['Show less', 'Mostrar menos']) : tr(['Read more', 'Leer más']);
  const inf = modeInfo(S, sim);
  $('#infoTitle').innerHTML = inf.title;
  $('#infoBody').innerHTML = inf.body;
  $('#infoStats').innerHTML = inf.stats.map(([k, v, s]) => `<div><small>${k}</small><b>${v}</b><span>${s}</span></div>`).join('');
}
let changeTimer = 0;
function explainChange(key) {
  const box = $('#change');
  const t = key ? changeText(key, S, sim) : null;
  if (!t) { box.hidden = true; return; }
  box.hidden = false;
  box.innerHTML = tr([`<small>What just changed · ${t[0]}</small><p>${t[1]}</p>`, `<small>Qué acaba de cambiar · ${t[0]}</small><p>${t[1]}</p>`]);
  box.classList.remove('flash'); void box.offsetWidth; box.classList.add('flash');
  clearTimeout(changeTimer);
  box.dataset.key = key;
  changeTimer = setTimeout(() => { if (box.dataset.key === key) refreshChange(); }, 400);
}
function refreshChange() {
  const box = $('#change'), key = box.dataset.key;
  if (box.hidden || !key) return;
  const t = changeText(key, S, sim);
  if (t) box.querySelector('p').innerHTML = t[1];
}

function updateDetectorHeader() {
  const names = {
    tem: [S.camera === 'screen' ? tr(['Fluorescent screen · image', 'Pantalla fluorescente · imagen']) : tr(['Direct electron detector · image', 'Detector directo de electrones · imagen']), tr(['Diffractogram & contrast transfer', 'Difractograma y transferencia de contraste'])],
    stem: [`${stemDetType(S.detIn, S.detOut, S.alpha)} ${tr(['detector · scanned image', 'detector · imagen barrida'])}`, tr(['Probe & detector geometry', 'Geometría de sonda y detector'])],
    '4d': [({ bf: tr(['Virtual BF image', 'Imagen BF virtual']), abf: tr(['Virtual ABF image', 'Imagen ABF virtual']), adf: tr(['Virtual ADF image', 'Imagen ADF virtual']), disk: tr(['Virtual dark-field image', 'Imagen de campo oscuro virtual']), dpc: tr(['DPC · beam deflection', 'DPC · desviación del haz']), com: tr(['Center-of-mass · electric field', 'Centro de masas · campo eléctrico']), ptycho: tr(['Ptychography · reconstructed phase', 'Pticografía · fase reconstruida']), mptycho: tr(['Multislice ptychography · slice phases', 'Pticografía multislice · fases por cortes']), orient: tr(['Orientation map (template matching)', 'Mapa de orientación (comparación de plantillas)']), phase: tr(['Phase map (crystal / amorphous / vacuum)', 'Mapa de fase (cristal / amorfo / vacío)']) })[S.vdet], tr(['Direct electron detector · pattern at probe', 'Detector directo de electrones · patrón en la sonda'])],
    diff: [S.camera === 'screen' ? tr(['Fluorescent screen · pattern', 'Pantalla fluorescente · patrón']) : tr(['Direct electron detector · pattern', 'Detector directo de electrones · patrón']), tr(['Ring profile & d-spacings', 'Perfil de anillos y espaciados d'])],
    eds: [tr(['EDS element map', 'Mapa elemental EDS']), tr(['X-ray spectrum', 'Espectro de rayos X'])],
    eels: [tr(['Energy-filtered map', 'Mapa filtrado en energía']), tr(['Electron energy-loss spectrum', 'Espectro de pérdidas de energía de electrones'])],
    ed3d: [tr(['Diffraction frame · rotation series', 'Fotograma de difracción · serie de rotación']), tr(['Reciprocal space · completeness by shell', 'Espacio recíproco · completitud por capa'])],
    tomo: [`${S.tomoSignal === 'bf' ? 'BF-TEM' : 'HAADF-STEM'} ${tr(['tilt series · tomogram', 'serie de inclinaciones · tomograma'])}`, tr(['Across the tilt axis · missing wedge', 'A lo largo del eje de inclinación · cuña perdida'])],
    spa: [{ mic: tr(['Cryo-EM micrograph · picks', 'Micrografía cryo-EM · selecciones']), ctf: tr(['Power spectrum · CTF fit', 'Espectro de potencia · ajuste CTF']), classes: tr(['2D class averages', 'Promedios de clases 2D']), map: tr(['3D reconstruction', 'Reconstrucción 3D']) }[S.spaView] ?? 'Cryo-EM', tr(['FSC · angular distribution', 'FSC · distribución angular'])],
    ronch: [tr(['Ronchigram · direct electron detector', 'Ronchigram · detector directo de electrones']), tr(['Aberration phase & budget', 'Fase y presupuesto de aberraciones'])],
    oah: [`${tr(['Off-axis hologram', 'Holograma fuera de eje'])} · ${({ holo: tr(['raw hologram', 'holograma en bruto']), phase: tr(['reconstructed phase', 'fase reconstruida']), amp: tr(['reconstructed amplitude', 'amplitud reconstruida']), contour: tr(['phase contours', 'contornos de fase']) })[S.holoView]}`, tr(['Sideband selection & phase profile', 'Selección de banda lateral y perfil de fase'])],
    ilh: [`${tr(['In-line holography', 'Holografía en línea'])} · ${({ phase: tr(['exit-wave phase', 'fase de la onda de salida']), amp: tr(['exit-wave amplitude', 'amplitud de la onda de salida']), series: tr(['focal series', 'serie de focos']) })[S.ilhView]}`, tr(['Focal series & convergence', 'Serie de focos y convergencia'])],
    cbed: [S.cbedKind === 'lacbed' ? tr(['LACBED pattern', 'Patrón LACBED']) : tr(['CBED pattern', 'Patrón CBED']), S.cbedKind === 'lacbed' ? tr(['HOLZ lines & strain sensitivity', 'Líneas HOLZ y sensibilidad a la deformación']) : tr(['Kossel–Möllenstedt thickness fit', 'Ajuste de grosor Kossel–Möllenstedt'])],
    ltem: [`${tr(['Lorentz TEM', 'Lorentz TEM'])} · ${({ fresnel: tr(['Fresnel image', 'Imagen de Fresnel']), foucault: tr(['Foucault image', 'Imagen de Foucault']), tie: tr(['induction map (TIE)', 'mapa de inducción (TIE)']), phase: tr(['phase', 'fase']) })[S.lorView]}`, tr(['Back focal plane & magnetic state', 'Plano focal posterior y estado magnético'])],
    lstem: [`${tr(['Lorentz STEM', 'Lorentz STEM'])} · ${({ color: tr(['DPC induction map', 'Mapa de inducción DPC']), x: tr(['DPC x', 'DPC x']), y: tr(['DPC y', 'DPC y']), sum: tr(['bright field', 'campo claro']) })[S.lstemView]}`, tr(['Segmented detector & probe', 'Detector segmentado y sonda'])],
  }[S.mode];
  $('#detTitle').textContent = names[0];
  $('#secTitle').textContent = names[1];
}

// ------------------------------------------------------------------ hardware control panel (panel.js)
const hwPanel = new Panel({
  S, sim,
  set, explain: (k) => explainChange(k), refresh: () => refreshControls(), action: (id) => action(id),
  // quiet change for the wobbler: no explanation, no control rebuild
  setRaw: (k, v, inv) => { S[k] = v; if (k === 'df') S.dfFam[fam(S.mode)] = v; sim.invalidate(inv); },
  moveStage: (dx, dy) => { S.cx += dx; S.cy += dy; sim.invalidate('stage'); },
  noteSource: (s) => { scn.recorder.noteSource(s); usage.input(s === 'controller' ? 'gamepad' : 'panel'); },
  openVirtual: (where) => (where === 'window' ? vPanel.openWindow() : vPanel.openDock()),
  talk: (down) => (down ? voice.start() : voice.stop()),
  mfOverride: () => scn?.mfOverride() ?? null,
  cycleMode: (d) => { const i = MODES.findIndex((m) => m[0] === S.mode); setMode(MODES[(i + d + MODES.length) % MODES.length][0]); },
  toggle: (k) => {
    if (k === 'pause') action('pause');
    else if (k === 'clarity') { S.clarity = S.clarity === 'edu' ? 'real' : 'edu'; sim.invalidate('clarity'); refreshControls(); explainChange('clarity'); }
    else if (k === 'labels') set('showLabels', !S.showLabels);
    else if (k === 'narrate') setAutoNarrate(!autoNarrate);
    else if (k === 'expand') setExpanded(!document.body.classList.contains('detBig'));
    else if (k === 'calib') action('calib');
    else if (k === 'acquire') acquireNow();
  },
});

const vPanel = new VirtualPanel(hwPanel);

// ------------------------------------------------------------------ acquisitions (acquire.js)
const acq = new Acquisitions({
  S, sim, mainCv, secCv, download: (b, n) => download(b, n),
  onChange: (a) => {
    const c = $('#acqCount');
    c.hidden = !acq.list.length; c.textContent = acq.list.length;
    if (!a) return;
    const d = $('.detector');
    d.classList.remove('shot'); void d.offsetWidth; d.classList.add('shot');
    hwPanel.say(tr([`Acquired #${a.id}`, `Adquirida #${a.id}`]));
    $('#change').hidden = false;
    $('#change').innerHTML = tr([`<small>Acquired #${a.id}</small><p>${a.mode.toUpperCase()} on ${sim.spec.short}: ${a.summary}. Open the acquisitions (the stacked-frames button next to Acquire) to download the picture or the data.${sim.spec.beamSensitive ? ` This exposure added ${S.dose < 10 ? S.dose.toFixed(1) : Math.round(S.dose)} e⁻/Å² to the specimen's dose.` : ''}</p>`, `<small>Adquirida #${a.id}</small><p>${a.mode.toUpperCase()} sobre ${sim.spec.short}: ${a.summary}. Abre las adquisiciones (el botón de fotogramas apilados junto a Adquirir) para descargar la imagen o los datos.${sim.spec.beamSensitive ? ` Esta exposición añadió ${S.dose < 10 ? S.dose.toFixed(1) : Math.round(S.dose)} e⁻/Å² a la dosis de la muestra.` : ''}</p>`]);
  },
});
function acquireNow() { usage.count('acquire'); redraw = true; R2.draw(sim, S, mainCv, secCv); acq.acquire(); if (scn.recorder.active) scn.recorder.event('acquire'); }

// ------------------------------------------------------------------ training scenarios and telemetry (scenarios.js, telemetry.js)
// ------------------------------------------------------------------ voice commands and the agent bridge
let setAI = () => {}; // AI mode (command bar) on/off, wired up with the controls
// one executor for both: the same operations a visitor can speak, an agent can send
const dfLimits = () => dfLimitsOf(S);
function runOp(op) {
  switch (op.op) {
    case 'mode': if (KEYS[op.v]) setMode(op.v); break;
    case 'spec': if (P.SPECIMENS[op.v]) setSpec(op.v); break;
    case 'set':
      if (op.k === 'df') { set('df', +clamp(op.v, ...dfLimits()).toFixed(1), 'df'); op.v = S.df; }
      else if (op.k === 'fov') { set('fov', +clamp(op.v, 1.5, fovMax(S)).toFixed(2), 'fov'); op.v = S.fov; }
      else if (op.k === 'dose') { set('dose', +clamp(op.v, 0.5, 20000).toFixed(2), 'dose'); op.v = S.dose; }
      else if (op.k === 'clarity' && ['edu', 'real'].includes(op.v)) { S.clarity = op.v; sim.invalidate('clarity'); refreshControls(); explainChange('clarity'); }
      else if (op.k === 'camL') { set('camL', Math.round(clamp(op.v, 80, 6000)), 'camL'); op.v = S.camL; }
      else if (op.k === 'alpha') { const k = S.mode === '4d' ? 'alpha4d' : 'alpha'; set(k, +clamp(op.v, 3, 40).toFixed(1), 'alpha'); op.v = S[k]; }
      else if (op.k === 'tiltX' || op.k === 'tiltY') { set(op.k, +clamp(op.v, -tiltLimit(S), tiltLimit(S)).toFixed(2), 'tilt'); op.v = S[op.k]; }
      else if (lorSet(S, set, op)) refreshControls();
      else if (op.k === 'showLabels') set('showLabels', !!op.v);
      break;
    case 'chip':
      if (op.k === 'kV' && [80, 200, 300].includes(op.v)) chip('kV', op.v);
      else if (op.k === 'corrector') chip('corrector', !!op.v);
      else if (op.k === 'magSpec' && MAGSPECS[op.v]) chip('magSpec', op.v);
      else if (op.k === 'holder' && HOLDERS[op.v]) chip('holder', op.v);
      else if (op.k === 'detPreset' && ['bf', 'abf', 'adf', 'haadf'].includes(op.v)) chip('detPreset', op.v);
      else if (op.k === 'eelsRange' && ['zlp', 'low', 'core', 'high'].includes(op.v)) { if (S.mode !== 'eels') setMode('eels'); chip('eelsRange', op.v); }
      break;
    case 'nudge': { const st = S.corrector ? 2 : !!sim.spec.bio ? 100 : 10; set('df', +clamp(S.df + op.d * st, ...dfLimits()).toFixed(1), 'df'); break; }
    case 'zoom': set('fov', +clamp(S.fov * op.f, 1.5, fovMax(S)).toFixed(2), 'fov'); break;
    case 'scale': set(op.k, +clamp(S[op.k] * op.f, 0.5, 20000).toFixed(2), op.k); break;
    case 'temp': {
      // pick a holder that reaches the temperature, then set it
      let h = S.holder;
      if (op.v < HOLDERS[h].min || op.v > HOLDERS[h].max) h = op.v <= 60 ? 'lhe' : op.v < 250 ? 'ln2' : op.v > 320 ? 'heat' : 'room';
      if (h !== S.holder) chip('holder', h);
      set('tempSet', +clamp(op.v, HOLDERS[h].min, HOLDERS[h].max).toFixed(1), 'tempSet'); op.v = S.tempSet;
      break;
    }
    case 'action': if (['optfocus', 'autotune', 'pause', 'zone'].includes(op.v)) action(op.v); break;
    case 'astig': {
      S.ab.A1 = +clamp(op.v, 0, S.corrector ? CORR_RANGE.A1 : 100).toFixed(2); op.v = S.ab.A1;
      if (op.a != null) S.ab.A1a = +(((op.a % 180) + 180) % 180).toFixed(1);
      sim.invalidate('ab'); refreshControls(); explainChange('ab');
      break;
    }
    case 'cycle': hwPanel.api.cycleMode(op.d > 0 ? 1 : -1); break;
    case 'export': exportData(); break;
    case 'analyze':
      // the detectors may not have computed this mode yet (a mode just changed): advance the simulation first
      try { for (let i = 0; i < 3; i++) sim.update(0.05); op.result = analyze(sim, S, op.v ?? undefined); op.v = op.result.analysis; } catch (e) { op.error = e.message; }
      break;
    case 'beam': if (S.paused === !!op.v) action('pause'); break;
    case 'acquire': acquireNow(); break;
    case 'wobbler': hwPanel.toggleWobbler(); break;
    case 'narrate': N.speak('mode-' + S.mode); break;
    case 'training': $('#btnTrain')?.click(); break;
    case 'stopSpeech': N.stop(); break;
    default: break;
  }
}
const stateSummary = () => ({
  mode: S.mode, specimen: S.spec, specimen_name: sim.spec.name, kV: S.kV, defocus_nm: S.df, fov_nm: S.fov, dose: S.dose,
  corrector: S.corrector, Cs_um: +(sim.CsA() / 1e4).toFixed(2), aberrations: { ...S.ab }, holder: S.holder, temperature_K: +sim.temp().toFixed(1),
  clarity: S.clarity, beam: S.paused ? 'blanked' : 'on', wavelength_pm: +(sim.lam * 100).toFixed(4),
  scherzer_defocus_nm: +(P.scherzerDefocus(sim.CsA(), sim.lam) / 10).toFixed(1), training_task: scn?.active?.id ?? null,
});
const voice = new Voice({
  ctx: () => ({ mode: S.mode, paused: S.paused, corrector: S.corrector }),
  run: (op) => { if (scn?.recorder.active) scn.recorder.noteSource('voice'); runOp(op); },
  agent: { get connected() { return agent.connected; }, utterance: (t) => agent.utterance(t) },
  onEvent: (kind, data) => {
    if (kind === 'voice' && scn?.recorder.active) scn.recorder.event('voice', data);
    $('#btnMic')?.classList.toggle('on', kind === 'listening' && data === true);
  },
});
let agentStatus = 'off';
const setAgentButton = (status) => {
  const b = document.querySelector('[data-act="agent"]');
  if (b) b.textContent = status === 'on'
    ? tr(['Agent connected · Disconnect', 'Agente conectado · Desconectar'])
    : status === 'connecting' ? tr(['Connecting…', 'Conectando…']) : tr(['Connect agent', 'Conectar agente']);
};
const agent = new AgentBridge({
  urls: AGENT.urls ?? [AGENT.url],
  state: stateSummary,
  busy: () => (scn?.active ? tr(['A training task is running in the exhibit; the agent cannot change settings until it ends.', 'Hay una tarea de entrenamiento en marcha en el exhibit; el agente no puede cambiar ajustes hasta que termine.']) : scn?.replay ? tr(['A session replay is playing.', 'Se está reproduciendo una sesión.']) : null),
  run: (ops) => ops.filter((op) => op.op !== 'export').map((op) => { runOp(op); return op.op === 'analyze' ? (op.result ?? { error: op.error }) : describe(op); }),
  analyze: (name) => { for (let i = 0; i < 3; i++) sim.update(0.05); return analyze(sim, S, name ?? undefined); },
  // desktop Python (tools/temview-py, connect("live")): the same calls as the IDE; bytes travel as base64
  script: (call, args) => { const enc = (v) => (v instanceof Uint8Array ? { $bytes: b64(v) } : Array.isArray(v) ? v.map(enc) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) : v); return enc(scriptCore.call(call, args)); },
  command: (text) => {
    const r = parseCommand(text, { paused: S.paused, mode: S.mode });
    if (!r.ops) return { understood: false, text };
    return { understood: true, done: r.ops.filter((op) => op.op !== 'export').map((op) => { runOp(op); return op.op === 'analyze' ? (op.result ?? { error: op.error }) : describe(op); }) };
  },
  acquire: (withData) => {
    acquireNow();
    const a = acq.list[0];
    if (!a) throw new Error(tr(['nothing to acquire in this mode', 'nada que adquirir en este modo']));
    let npz;
    if (withData) { const b = npzBytes(a.data); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); npz = btoa(s); }
    return { id: a.id, mode: a.mode, spec: a.spec, summary: a.summary, png: a.png, png2: a.png2, npz };
  },
  say: (text) => { voice.flash(`<span class="mic agent"></span><b>${tr(['Agent', 'Agente'])}</b><p>${text.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c])}</p>`, Math.max(5000, text.length * 70)); N.sayText(text); },
  onStatus: (status, msg) => {
    agentStatus = status;
    setAgentButton(status);
    document.querySelector('[data-act="agent"]')?.classList.toggle('on', status === 'on');
    if (msg) voice.flash(tr([`<b>Agent</b><p>${msg}</p>`, `<b>Agente</b><p>${msg}</p>`]), 7000);
    else if (status === 'on') voice.flash(tr(['<span class="mic agent"></span><b>Agent connected</b><p>Ask a question with the microphone (hold M); the agent can also run the microscope.</p>', '<span class="mic agent"></span><b>Agente conectado</b><p>Haz una pregunta con el micrófono (mantén M); el agente también puede manejar el microscopio.</p>']), 5000);
  },
});

const scn = new Scenarios({
  S, sim, version: document.querySelector('script[src*="main.js"]')?.getAttribute('src')?.split('v=')[1] ?? 'dev',
  setSpec: (v) => setSpec(v), setMode: (m) => setMode(m), download: (b, n) => download(b, n),
  invalidateAll: () => { sim.invalidate('all'); refreshControls(); renderInfo(); },
  // replay: set the recorded settings
  applyFlat: (st) => {
    if (st.mode && st.mode !== S.mode) setMode(st.mode);
    for (const [k, v] of Object.entries(st)) { if (k === 'mode') continue; if (k.startsWith('ab.')) S.ab[k.slice(3)] = v; else if (k in S && k !== 'paused') S[k] = v; }
    sim.invalidate('all'); refreshControls();
  },
  snapshotState: () => structuredClone(Object.fromEntries(SESSION_KEYS.map((k) => [k, S[k]]))),
  restoreState: (st) => { const m = st.mode; Object.assign(S, structuredClone(st)); S.mode = ''; setMode(m); sim.invalidate('all'); refreshControls(); },
});
window.addEventListener('pagehide', () => scn.flushOnExit());

// ------------------------------------------------------------------ Python scripting (js/scripting.js, js/ide.js)
const scriptCore = new ScriptCore({
  name: 'exhibit', S, sim,
  run: (op) => { runOp(op); return op.op === 'analyze' ? (op.result ?? { error: op.error }) : describe(op); },
  busy: () => (scn?.active ? tr(['A training task is running in the exhibit; scripts cannot change settings until it ends.', 'Hay una tarea de entrenamiento en marcha en el exhibit; los scripts no pueden cambiar ajustes hasta que termine.']) : scn?.replay ? tr(['A session replay is playing.', 'Se está reproduciendo una sesión.']) : null),
  refresh: () => { refreshControls(); renderInfo(); updateDetectorHeader(); },
  get scenarioApi() { return scn.api; },
});
const ide = new PythonIDE({ core: scriptCore, onRun: () => { refreshControls(); renderInfo(); updateDetectorHeader(); } });
$('#btnScript')?.addEventListener('click', () => { usage.count('python'); ide.toggle(); });
// which input caused each change
window.addEventListener('pointerdown', (e) => scn.recorder.noteSource(e.pointerType === 'touch' ? 'touch' : e.pointerType === 'pen' ? 'pen' : 'mouse'), true);
window.addEventListener('wheel', () => scn.recorder.noteSource('mouse'), true);
window.addEventListener('keydown', () => scn.recorder.noteSource('keyboard'), true);

// ------------------------------------------------------------------ results panel: enlarge or pop out
function setExpanded(on) {
  document.body.classList.toggle('detBig', on);
  $('#btnExpand').setAttribute('aria-pressed', on);
  redraw = true;
}
let pop = null;
function openPopout() {
  if (pop && !pop.closed) { pop.focus(); return; }
  pop = window.open('', 'tem-results', 'popup,width=1320,height=760');
  if (!pop) { setExpanded(true); return; } // pop-ups blocked: enlarge in place instead
  pop.document.title = tr(['Seeing with Electrons · results', 'Ver con electrones · resultados']);
  pop.document.body.innerHTML = `<style>
    html, body { margin: 0; height: 100%; background: #05070a; color: #e9edf2; font: 500 11px "IBM Plex Mono", ui-monospace, monospace; letter-spacing: 0.08em; text-transform: uppercase; }
    body { display: flex; flex-direction: column; padding: 12px; box-sizing: border-box; gap: 8px; }
    header { display: flex; gap: 16px; } header span:last-child { color: #8a94a3; margin-left: auto; }
    main { flex: 1; display: flex; gap: 12px; min-height: 0; }
    canvas { border-radius: 8px; background: #06080b; height: 100%; }
    #m { aspect-ratio: 1; max-width: 58%; } #s { flex: 1; min-width: 0; }
    @media (max-aspect-ratio: 4/3) { main { flex-direction: column; } #m { height: auto; width: 100%; max-width: none; } #s { height: 40%; flex: none; } }
  </style><header><span id="t1"></span><span id="t2"></span></header><main><canvas id="m"></canvas><canvas id="s"></canvas></main>`;
  // same guard as in render2d: narrow panels must never pass a negative arc radius
  const proto = pop.CanvasRenderingContext2D.prototype, arc = proto.arc;
  proto.arc = function (x, y, r, ...rest) { return arc.call(this, x, y, Math.max(0, r), ...rest); };
  pop.addEventListener('resize', () => (redraw = true));
  pop.addEventListener('keydown', (e) => { if (e.key === 'Escape') pop.close(); });
  redraw = true;
}
function drawPopout() {
  if (!pop) return;
  if (pop.closed) { pop = null; return; }
  const d = pop.document, m = d.getElementById('m'), sc = d.getElementById('s');
  if (!m) return;
  d.getElementById('t1').textContent = $('#detTitle').textContent;
  d.getElementById('t2').textContent = $('#secTitle').textContent;
  R2.draw(sim, S, m, sc);
}

// ------------------------------------------------------------------ digital twin: profile, calibration, sessions, export
function setProfile(pr, why) {
  S.profile = pr;
  S.csUnc = pr.CsUnc;
  if (why === 'profile') S.corrector = pr.corrector;
  sim.invalidate('profile');
  refreshControls();
  explainChange(why);
}
function applyCalibration(r) {
  const pr = structuredClone(S.profile), when = new Date().toISOString();
  if (r.type === 'ctf') {
    // defocus and astigmatism are the state of the instrument today; they set the twin's current optics
    pr.calibrated.ctf = { df: r.df, A1: r.A1, A1a: r.A1a, fitRes: r.fitRes, kV: r.kV, CsA: r.CsA, pixA: r.pixA, source: r.source, when };
    if (!S.corrector) pr.CsUnc = r.CsA / 1e7;
    if (r.kV !== S.kV) S.kV = r.kV;
    if (S.corrector) S.csCor = Math.round(r.CsA / 1e4);
    S.dfFam.tem = +(r.df / 10).toFixed(1);
    if (fam(S.mode) === 'tem') S.df = S.dfFam.tem;
    S.ab.A1 = +(r.A1 / 10).toFixed(1); S.ab.A1a = Math.round(r.A1a);
  } else if (r.type === 'zlp') {
    pr.dE = +r.dE.toFixed(3);
    pr.calibrated.zlp = { fwhm: r.fwhm, dE: r.dE, source: r.source, when };
  } else if (r.type === 'lattice') {
    pr.magCal = +r.magCal.toFixed(5);
    if (r.scanAspect != null) { pr.scanAspect = +r.scanAspect.toFixed(5); pr.scanShear = +r.scanShear.toFixed(3); }
    pr.calibrated.lattice = { magCal: r.magCal, scanAspect: r.scanAspect, scanShear: r.scanShear, d: r.d, source: r.source, when };
  } else if (r.type === 'rings') {
    Object.assign(pr, { camLCal: +r.camLCal.toFixed(5), ellip: +r.ellip.toFixed(5), ellipAng: +r.ellipAng.toFixed(1) });
    pr.calibrated.rings = { camLCal: r.camLCal, ellip: r.ellip, ellipAng: r.ellipAng, source: r.source, when };
  } else if (r.type === 'disk') {
    pr.camLCal = +r.camLCal.toFixed(5);
    pr.calibrated.disk = { camLCal: r.camLCal, mradPx: r.mradPx, source: r.source, when };
  } else if (r.type === 'eds') {
    pr.edsFWHM = +r.fwhmMn.toFixed(1);
    pr.calibrated.eds = { fwhmMn: r.fwhmMn, gain: r.gain, offset: r.offset, source: r.source, when };
  } else if (r.type === 'holo') {
    pr.holoMu0 = +r.mu0.toFixed(4);
    pr.calibrated.holo = { mu0: r.mu0, mu: r.mu, U: r.U, source: r.source, when };
  } else if (r.type === 'profile') {
    Object.assign(pr, r.profile, { calibrated: pr.calibrated });
  }
  setProfile(pr, 'calibrated');
  sim.invalidate('ab');
  refreshControls();
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
function saveSession() {
  download(new Blob([JSON.stringify(toSession(S), null, 1)], { type: 'application/json' }), `tem-view-session-${stamp()}.json`);
  explainChange('session');
}
// a saved session (v1 or v2, session.js), or an instrument profile on its own
function loadSessionFile(text) {
  const o = JSON.parse(text);
  if (o.format?.startsWith('tem-view-profile')) { setProfile(sanitizeProfile(o), 'calibrated'); return; }
  if (!isSession(o)) throw new Error(tr(['not a TEM-view session or profile', 'no es una sesión o perfil de TEM-view']));
  const { state, warnings } = readSession(o, S);
  if (warnings.length) console.warn('session:', warnings.join('; '));
  const mode = state.mode;
  for (const k of [...SESSION_KEYS, 'mods', 'plan']) if (k !== 'mode') S[k] = state[k];
  sim.freshArea();
  resetVdet();
  sim.invalidate('spec');
  S.mode = '';
  setMode(mode);
  refreshControls();
  explainChange('loaded');
}
// a 3D ED series as SMV frames (DIALS, XDS, PETS) in a zip, with the geometry
async function exportSMV() {
  const e = sim.ed;
  if (!e || e.none) return;
  const { zip } = await import('./npy.js');
  const p = e.series.plan, files = [], real = S.clarity === 'real';
  for (let f = 0; f < p.frames; f++) {
    const img = ED.frameImage(e.refl, e.series, f, { W: e.det.W, pix: e.det.pix, L: e.det.L, lam: sim.lam, axis: S.edAxis, start: e.o.start, noise: real ? (v) => P.poisson(v) : null });
    files.push({ name: `frames/frame_${String(f + 1).padStart(4, '0')}.img`, bytes: ED.smvFrame(img, e.det.W, { pix: e.det.pix, L: e.det.L, lam: sim.lam, oscStart: e.o.start + f * p.wedge, oscRange: p.wedge, axis: S.edAxis, exposure: p.exposure }) });
  }
  const readme = `TEM-view simulated 3D ED series (${e.name})\n${p.frames} frames, ${p.wedge}° each from ${e.o.start}°, rotation axis ${S.edAxis}° from x in the image plane\nwavelength ${sim.lam.toFixed(6)} Å, camera length ${e.det.L.toFixed(1)} mm, ${e.det.W}×${e.det.W} pixels of ${e.det.pix} mm, beam centre at the middle\nmethod: ${ED.METHODS[S.edMethod]}; dose ${p.totalDose.toPrecision(3)} e⁻/Å² in total. Simulated (kinematical) data for teaching and pipeline tests.\n`;
  files.push({ name: 'README.txt', bytes: new TextEncoder().encode(readme) });
  download(new Blob([zip(files)], { type: 'application/zip' }), `tem-view-3ded-${S.spec}-${stamp()}.zip`);
  explainChange('exported');
}
// a tomogram as MRC files (IMOD, tomopy, napari, Chimera): the reconstruction, the aligned tilt series and the angles
async function exportMRC() {
  const T = sim.tomo;
  if (!T || T.ser.proj.length < T.angles.length) return;
  const { zip } = await import('./npy.js');
  const N = T.ph.N, F = T.angles.length, stack = new Float32Array(N * N * F);
  T.ser.proj.forEach((p, i) => stack.set(p, i * N * N));
  const files = [{ name: 'tilt-series.mrc', bytes: TOMO.mrc(stack, N, N, F, [T.ph.vox, T.ph.vox, 1], { stack: true, label: `TEM-view tilt series ${S.spec}` }) },
    { name: 'tilt-series.tlt', bytes: new TextEncoder().encode(T.angles.map((a) => a.toFixed(2)).join('\n') + '\n') }];
  if (sim.tomoVolume()) files.push({ name: 'reconstruction.mrc', bytes: TOMO.mrc(sim.tomoVolume(), N, N, N, T.ph.vox, { label: `TEM-view ${T.rec.method} ${S.spec}` }) });
  const readme = `TEM-view simulated electron tomography (${T.ph.name})\n${F} projections, ${S.tomoScheme} scheme to ±${S.tomoMax}°, ${S.tomoSignal === 'bf' ? 'bright-field TEM' : 'HAADF-STEM'}, tilt axis along x (the image rows)\n${N}×${N} pixels of ${T.ph.vox.toFixed(3)} Å; ${T.o.dose.toPrecision(3)} e⁻/Å² for the series\nreconstruction: ${T.rec?.method === 'sirt' ? `SIRT, ${T.rec.iter} iterations` : `WBP (${S.tomoFilter})`}${S.tomoAlign ? ', projections aligned by centre of mass' : ''}\nThe tilt series is as recorded (not aligned); angles in tilt-series.tlt (IMOD convention).\nSimulated data for teaching and pipeline tests.\n`;
  files.push({ name: 'README.txt', bytes: new TextEncoder().encode(readme) });
  download(new Blob([zip(files)], { type: 'application/zip' }), `tem-view-tomo-${S.spec}-${stamp()}.zip`);
  explainChange('exported');
}
// the recorded EELS spectrum (and the low-loss one with Dual EELS) as EMSA/MSA, readable by HyperSpy and DM
// the spectrum image: what the scan will cost, then its progress and what it holds
function siNote() {
  const p = SPI.siPlan(sim), A = sim.siAcq?.plan.mode === S.mode ? sim.siAcq : null, nm = (a) => (a / 10).toPrecision(3);
  const Dc = sim.spec.beamSensitive ? sim.critDose() : null, parts = [];
  parts.push(tr([`${p.n} × ${p.n} pixels of ${nm(p.px)} nm, ${p.nch} channels (${p.mode === 'eels' ? `${p.E0.toFixed(0)}–${(p.E0 + p.nch * p.dE).toFixed(0)} eV, ${p.dE} eV each` : `0–${(p.nch * p.dE).toFixed(1)} keV, ${(1000 * p.dE).toFixed(0)} eV each`}). ${p.total_s < 120 ? `${p.total_s.toFixed(1)} s` : `${(p.total_s / 60).toFixed(1)} min`} of scanning; ${p.electrons.toExponential(1)} electrons and ${p.dosePerPx.toPrecision(2)} e⁻/Å² per pixel${Dc ? ` (critical dose ≈ ${Dc.toFixed(0)} e⁻/Å²${p.dosePerPx > Dc ? ': the specimen is damaged before each spectrum ends' : ''})` : ''}. ${(p.bytes / 2 ** 20).toFixed(0)} MB as float32.`, `${p.n} × ${p.n} píxeles de ${nm(p.px)} nm, ${p.nch} canales (${p.mode === 'eels' ? `${p.E0.toFixed(0)}–${(p.E0 + p.nch * p.dE).toFixed(0)} eV, ${p.dE} eV cada uno` : `0–${(p.nch * p.dE).toFixed(1)} keV, ${(1000 * p.dE).toFixed(0)} eV cada uno`}). ${p.total_s < 120 ? `${p.total_s.toFixed(1)} s` : `${(p.total_s / 60).toFixed(1)} min`} de barrido; ${p.electrons.toExponential(1)} electrones y ${p.dosePerPx.toPrecision(2)} e⁻/Å² por píxel${Dc ? ` (dosis crítica ≈ ${Dc.toFixed(0)} e⁻/Å²${p.dosePerPx > Dc ? ': la muestra se daña antes de que termine cada espectro' : ''})` : ''}. ${(p.bytes / 2 ** 20).toFixed(0)} MB como float32.`]));
  if (A?.running) parts.push(tr([`Recording: row ${A.rows} of ${A.plan.n}.`, `Grabando: fila ${A.rows} de ${A.plan.n}.`]));
  else if (A?.rows) {
    const mean = SPI.meanSpectrum(A); let tot = 0; for (const v of mean) tot += v;
    parts.push(tr([`${A.rows === A.plan.n ? 'Recorded' : `Stopped after ${A.rows} rows`}: ${Math.round(tot).toLocaleString()} counts per pixel on average${A.sat ? `; ${A.sat} pixels saturated the detector (shorter dwell or lower current)` : ''}. Click the map for a pixel's spectrum. ${A.plan.mode === 'eds' ? 'Choose the element under Map element.' : 'The map is the energy window set above (and its background, if subtracted).'}`, `${A.rows === A.plan.n ? tr(['Recorded', 'Grabado']) : tr([`Stopped after ${A.rows} rows`, `Detenido tras ${A.rows} filas`])}: ${Math.round(tot).toLocaleString()} cuentas por píxel de media${A.sat ? `; ${A.sat} píxeles saturaron el detector (posada más corta o corriente menor)` : ''}. Haz clic en el mapa para ver el espectro de un píxel. ${A.plan.mode === 'eds' ? tr(['Choose the element under Map element.', 'Elige el elemento bajo «Elemento a mapear».']) : tr(['The map is the energy window set above (and its background, if subtracted).', 'El mapa es la ventana de energía fijada arriba (y su fondo, si se restó).'])}`]));
  } else parts.push(tr(['Acquire records a full spectrum at every pixel: maps for any element or energy window afterwards, and a datacube to export.', 'Adquirir registra un espectro completo en cada píxel: después, mapas de cualquier elemento o ventana de energía, y un cubo de datos para exportar.']));
  return parts.join(' ');
}
async function exportSI() {
  const A = sim.siAcq;
  if (!A?.rows) { $('#change').hidden = false; $('#change').innerHTML = tr(['<small>Nothing to export</small><p>Acquire a spectrum image first.</p>', '<small>Nada que exportar</small><p>Primero adquiere una imagen espectral.</p>']); return; }
  const name = `tem-view-${A.plan.mode}-si-${stamp()}`, { zip } = await import('./npy.js');
  download(new Blob([zip(SPI.rippleFiles(A, name))], { type: 'application/zip' }), `${name}.zip`);
}
function exportMSA() {
  const e = sim.eels, a = sim.accE;
  if (!e) return;
  const realMode = S.clarity === 'real', k = (t) => e.dE * S.eelsCurrent * 1e-12 / 1.602e-19 * t;
  const one = (sp, acc, fr, t, tag) => {
    const y = realMode && fr ? Float32Array.from(acc, (v) => v / fr) : Float32Array.from(sp.ro?.ro ?? sp.spec.map((v) => v * k(t)));
    const txt = toMSA(y, { title: `TEM-view ${sim.spec.short ?? S.spec} EELS ${tag}`, offset: +(sp.E0 + e.dE / 2).toFixed(4), dispersion: e.dE, kV: S.kV, alpha_mrad: S.alpha, beta_mrad: S.eelsBeta, exposure_s: t, yunits: realMode ? 'counts per readout (mean)' : 'counts per readout (expected)', comment: `${sim.eelsDet().label}; source ${S.eelsSource}; ${realMode ? `${fr} readouts` : 'noise-free'}` });
    download(new Blob([txt], { type: 'text/plain' }), `tem-view-eels-${S.spec}-${tag}-${stamp()}.msa`);
  };
  one(e, a?.spec, a?.frames, S.eelsExp, e.low ? 'core-loss' : 'spectrum');
  if (e.low) one(e.low, a?.low, a?.framesLow, S.eelsExpLow, 'low-loss');
  explainChange('exported');
}
function exportData() {
  const data = collectData(sim, S);
  if (!Object.keys(data.arrays).length) return;
  download(new Blob([toNpz(data)], { type: 'application/zip' }), `tem-view-${S.mode}-${S.spec}-${stamp()}.npz`);
  explainChange('exported');
}

function updateTwin() {
  const tb = $('#twinBody');
  if (!tb || tb.closest('[hidden]')) return;
  // what the current mode depends on; ✓ marks a value measured from data
  const pr = S.profile, cal = pr.calibrated || {}, m = S.mode, ok = (k) => (cal[k] ? ' ✓' : ''), rows = [];
  if (['tem', 'ilh', 'oah', 'diff'].includes(m)) rows.push([tr(['Gun', 'Cañón']), `${pr.gun}, ΔE ${pr.dE.toFixed(2)} eV${ok('zlp')}`], [tr(['Focal spread / info limit', 'Dispersión focal / límite de información']), `${sim.focalSpread().toFixed(0)} Å / ${sim.infoLimit().toFixed(2)} Å`]);
  if (['tem', 'ilh', 'oah'].includes(m)) rows.push([tr(['Cc / Cs (uncorrected)', 'Cc / Cs (sin corregir)']), `${pr.Cc} / ${pr.CsUnc} mm`]);
  if (['tem', 'ilh', 'oah', 'stem', '4d', 'eds', 'eels'].includes(m)) rows.push([tr(['Magnification calibration', 'Calibración del aumento']), `×${pr.magCal.toFixed(4)}${ok('lattice')}`]);
  if (['stem', 'eds', 'eels'].includes(m)) rows.push([tr(['Scan aspect / shear', 'Relación de aspecto / cizalla del barrido']), `${pr.scanAspect.toFixed(4)} / ${pr.scanShear.toFixed(2)}°${ok('lattice')}`], [tr(['Source size', 'Tamaño de la fuente']), `${pr.sourceSize} Å`]);
  if (['diff', 'stem', '4d', 'cbed', 'ronch'].includes(m)) rows.push([tr(['Camera-length calibration', 'Calibración de la longitud de cámara']), `×${pr.camLCal.toFixed(4)}${ok('rings') || ok('disk')}`]);
  if (m === 'diff') rows.push([tr(['Projector ellipticity', 'Elipticidad del proyector']), `${(pr.ellip * 100).toFixed(2)} % ${tr(['at', 'a'])} ${pr.ellipAng}°${ok('rings')}`]);
  if (m === 'eds') rows.push([tr(['EDS resolution (Mn Kα)', 'Resolución EDS (Mn Kα)']), `${pr.edsFWHM.toFixed(0)} eV${ok('eds')}`]);
  if (m === 'eels') rows.push([tr(['Energy spread / resolution', 'Dispersión / resolución en energía']), `${pr.dE.toFixed(2)} / ${sim.eelsRes().toFixed(2)} eV${ok('zlp')}`]);
  if (m === 'oah') rows.push([tr(['Fringe contrast μ₀ / coherence', 'Contraste de franjas μ₀ / coherencia']), `${pr.holoMu0.toFixed(2)} / ${pr.holoCoh} nm${ok('holo')}`]);
  if (cal.ctf && ['tem', 'ilh'].includes(m)) rows.push([tr(['Last Thon-ring fit', 'Último ajuste de anillos de Thon']), `${(cal.ctf.df / 10).toFixed(0)} nm, A1 ${(cal.ctf.A1 / 10).toFixed(1)} nm (${cal.ctf.fitRes.toFixed(1)} Å)`]);
  rows.push([tr(['Measured from data', 'Medido a partir de datos']), `${Object.keys(cal).length ? Object.keys(cal).map((k) => ({ ctf: tr(['Thon rings', 'anillos de Thon']), zlp: tr(['zero loss', 'pérdida cero']), lattice: tr(['lattice', 'red']), rings: tr(['rings', 'anillos']), disk: tr(['disk', 'disco']), eds: 'EDS', holo: tr(['hologram', 'holograma']) })[k]).join(', ') : tr(['nothing yet', 'nada aún'])}`]);
  tb.innerHTML = rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('');
}
// the data, dose and compute estimate for the current technique and plan (footprint.js)
function updateFootprint() {
  const tb = $('#fpBody');
  if (!tb || tb.closest('[hidden]')) return;
  let f;
  try { f = footprintFor(S, sim); } catch { tb.innerHTML = ''; return; }
  const e = (x) => String(x).replace(/[<>&]/g, ''), sig = (x) => (x >= 1e4 || x < 0.01 ? x.toExponential(1).replace('e+', 'e') : ((t) => (t.includes('.') ? t.replace(/\.?0+$/, '') : t))(x.toPrecision(3)));
  const rows = [
    [tr(['Data', 'Datos']), `${fmtBytes(f.raw.bytes)} · ${f.shape.join(' × ')} ${f.raw.dtype}`],
    [tr(['Compressed (lossless)', 'Comprimido (sin pérdida)']), `${fmtBytes(f.compressed.bytes[0])} – ${fmtBytes(f.compressed.bytes[1])} (${f.compressed.ratio[0]}–${f.compressed.ratio[1]}×, ${f.compressed.sparse ? tr(['sparse counts', 'cuentas dispersas']) : tr(['dense', 'denso'])})`],
    [tr(['Acquisition time', 'Tiempo de adquisición']), fmtTime(f.time.acquire_s)],
    [tr(['Dose', 'Dosis']), `${sig(f.dose.total)} e⁻/Å² ${tr(['at', 'a'])} ${sig(f.dose.rate)} e⁻/Å²/s · ${tr(['pixel', 'píxel'])} ${sig(f.dose.pixel_A)} Å${!f.dose_from ? '' : f.dose_from.startsWith('dose') ? tr([' · low dose: the current is solved for the set dose', ' · baja dosis: la corriente se deduce de la dosis fijada']) : tr([` · from the ${f.dose_from}`, ` · a partir de ${dict(TXT_ES, f.dose_from)}`])}`],
  ];
  if (f.dose.current_pA !== undefined) rows.push([tr(['Probe current', 'Corriente de sonda']), f.dose.current_pA < 1 ? `${sig(f.dose.current_pA * 1000)} fA` : `${sig(f.dose.current_pA)} pA`]);
  if (f.dose.Dc) rows.push([tr(['Critical dose', 'Dosis crítica']), `${sig(f.dose.Dc)} e⁻/Å² (${f.dose.ratio > 1 ? '<b class="warn">' : ''}${sig(f.dose.ratio)}× ${tr(['used', 'usada'])}${f.dose.ratio > 1 ? '</b>' : ''})`]);
  rows.push([tr(['Analysis memory', 'Memoria de análisis']), `${fmtBytes(f.working.bytes)}: ${f.working.parts.map((p) => `${e(lang === 'es' ? (p.es ?? dict(TXT_ES, p.name)) : p.name)} ${fmtBytes(p.bytes)}`).join(', ')}`]);
  rows.push([tr(['Runs', 'Ejecución']), `<b class="tier tier-${f.badge.tier}">${f.badge.les ?? f.badge.label}</b> ${e(f.badge.res ?? f.badge.reason)}`]);
  for (const [i, n] of f.notes.entries()) rows.push([tr(['Note', 'Nota']), e(f.notesEs?.[i] ?? n)]);
  tb.innerHTML = rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('');
}
function updateTable() {
  updateTwin();
  updateFootprint();
  const rows = dataRows(S, sim);
  $('#dataBody').innerHTML = rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('');
}

// ------------------------------------------------------------------ static UI wiring
function buildNav() {
  const nav = $('.modes');
  nav.innerHTML = '';
  let grp = null;
  MODES.forEach(([m, name, sub, g], i) => {
    if (!grp || grp.dataset.g !== g) {
      grp = document.createElement('div');
      grp.className = 'grp'; grp.dataset.g = g;
      grp.innerHTML = `<small>${dict(TXT_ES, g)}</small><div></div>`;
      nav.appendChild(grp);
    }
    const b = document.createElement('button');
    b.dataset.mode = m;
    const dsub = dict(TXT_ES, sub);
    b.title = KEYS[m] ? `${dsub} (key ${KEYS[m]})` : dsub;
    b.innerHTML = KEYS[m] ? `${dict(TXT_ES, name)}<kbd>${KEYS[m]}</kbd>` : dict(TXT_ES, name);
    b.addEventListener('click', () => setMode(m));
    grp.lastChild.appendChild(b);
  });
}
function wire() {
  buildNav();
  document.querySelectorAll('.clarity button').forEach((b) => b.addEventListener('click', () => { S.clarity = b.dataset.v; sim.invalidate('clarity'); refreshControls(); explainChange('clarity'); }));
  $('#btnLabels').addEventListener('click', () => set('showLabels', !S.showLabels));
  $('#btnVR').addEventListener('click', async () => {
    try { if (vrReal) await vr.enter('vr'); else vr.startPreview(); } catch (e) { console.warn('VR could not start', e); $('#btnVR').title = 'VR could not start: ' + (e.message || e); }
  });
  $('#btnAR').addEventListener('click', async () => {
    try { await vr.enter('ar'); } catch (e) { console.warn('AR could not start', e); $('#btnAR').title = 'AR could not start: ' + (e.message || e); }
  });
  $('#btnFull').addEventListener('click', () => { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.(); });
  $('#btnHelp').addEventListener('click', () => ($('#help').hidden = false));
  // the explanation panel grows up from the bottom: stop it below the hero, so the support buttons stay visible
  { const hero = $('.hero'), fit = () => document.documentElement.style.setProperty('--heroB', `${Math.round(hero.getBoundingClientRect().bottom)}px`);
    new ResizeObserver(fit).observe(hero); addEventListener('resize', fit); fit(); }
  // support and news (top left)
  if (SUPPORT.coffee) { $('#btnCoffee').href = SUPPORT.coffee; $('#btnCoffee').hidden = false; }
  $('#btnNews').addEventListener('click', () => {
    $('#newsBody').innerHTML = tr([`<p>New modes, training tasks, guides and the TEM-view Console: get an email when they ship.</p>
      ${SUPPORT.subscribe ? `<form id="newsForm" class="newsform" novalidate>
        <label>Name<input name="name" autocomplete="name" required maxlength="100"></label>
        <label>Email<input type="email" name="email" placeholder="you@example.org" autocomplete="email" required></label>
        <label><span>Institution <small>(optional)</small></span><input name="institution" autocomplete="organization" maxlength="160"></label>
        <fieldset><legend>I am a</legend>${['student', 'staff', 'faculty', 'hobbyist'].map((r) => `<label class="role"><input type="radio" name="role" value="${r}" required>${r[0].toUpperCase() + r.slice(1)}</label>`).join('')}</fieldset>
        <input type="text" name="website" tabindex="-1" autocomplete="off" class="hp" aria-hidden="true">
        <button class="btn primary" type="submit">Subscribe</button>
      </form>
      <p class="muted" id="newsMsg">Only used for TEM-view news, a few emails a year. Reply to any of them to unsubscribe.</p>`
      : SUPPORT.newsletter ? `<p><a class="btn primary" href="${SUPPORT.newsletter}" target="_blank" rel="noopener">Subscribe by email</a></p>` : ''}
      <p class="muted">Or follow the release notes on <a href="${SUPPORT.repo}/releases" target="_blank" rel="noopener">GitHub</a>.</p>`, `<p>Modos nuevos, tareas de entrenamiento, guías y la consola TEM-view: recibe un correo cuando salgan.</p>
      ${SUPPORT.subscribe ? `<form id="newsForm" class="newsform" novalidate>
        <label>Nombre<input name="name" autocomplete="name" required maxlength="100"></label>
        <label>Correo<input type="email" name="email" placeholder="tu@ejemplo.org" autocomplete="email" required></label>
        <label><span>Institución <small>(opcional)</small></span><input name="institution" autocomplete="organization" maxlength="160"></label>
        <fieldset><legend>Soy</legend>${['student', 'staff', 'faculty', 'hobbyist'].map((r) => `<label class="role"><input type="radio" name="role" value="${r}" required>${dict({ Student: 'Estudiante', Staff: 'Personal', Faculty: 'Profesorado', Hobbyist: 'Aficionado' }, r[0].toUpperCase() + r.slice(1))}</label>`).join('')}</fieldset>
        <input type="text" name="website" tabindex="-1" autocomplete="off" class="hp" aria-hidden="true">
        <button class="btn primary" type="submit">Suscribirme</button>
      </form>
      <p class="muted" id="newsMsg">Solo para novedades de TEM-view, unos pocos correos al año. Responde a cualquiera de ellos para darte de baja.</p>`
      : SUPPORT.newsletter ? `<p><a class="btn primary" href="${SUPPORT.newsletter}" target="_blank" rel="noopener">Suscribirse por correo</a></p>` : ''}
      <p class="muted">O sigue las notas de versión en <a href="${SUPPORT.repo}/releases" target="_blank" rel="noopener">GitHub</a>.</p>`]);
    $('#newsModal').hidden = false;
    const f = $('#newsForm');
    if (!f) return;
    f.name.focus();
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = $('#newsMsg'), btn = f.querySelector('button[type=submit]'), email = f.email.value.trim(), name = f.name.value.trim(), role = f.role.value;
      const bad = (text, el) => { msg.textContent = text; msg.className = 'err'; el?.focus(); };
      if (!name) return bad(tr(['Please enter your name.', 'Escribe tu nombre.']), f.name);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return bad(tr(['Please enter a valid email address.', 'Escribe una dirección de correo válida.']), f.email);
      if (!role) return bad(tr(['Please choose student, staff, faculty or hobbyist.', 'Elige estudiante, personal, profesor o aficionado.']), f.querySelector('[name=role]'));
      btn.disabled = true; btn.textContent = tr(['Subscribing…', 'Suscribiendo…']);
      try {
        const r = await fetch(SUPPORT.subscribe, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ email, name, institution: f.institution.value.trim(), role, website: f.website.value, source: 'exhibit' }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.detail || `error ${r.status}`);
        $('#newsBody').innerHTML = tr([`<p class="thanks"><b>Thanks for subscribing${j.already ? '' : `, ${name.split(' ')[0].replace(/[<>&"]/g, '')}`}!</b></p><p>${j.already ? 'This address is already on the list' : 'TEM-view news will go to'} <b>${email.replace(/[<>&"]/g, '')}</b>.</p>`, `<p class="thanks"><b>Gracias por suscribirte${j.already ? '' : `, ${name.split(' ')[0].replace(/[<>&"]/g, '')}`}!</b></p><p>${j.already ? 'Esta dirección ya está en la lista' : 'Las novedades de TEM-view irán a'} <b>${email.replace(/[<>&"]/g, '')}</b>.</p>`]);
      } catch (err) {
        msg.textContent = tr([`Could not subscribe: ${err.message}. Please try again later.`, `No se pudo suscribir: ${err.message}. Inténtalo de nuevo más tarde.`]); msg.className = 'err';
        btn.disabled = false; btn.textContent = tr(['Subscribe', 'Suscribirme']);
      }
    });
  });
  $('#newsModal .close').addEventListener('click', () => ($('#newsModal').hidden = true));
  $('#newsModal').addEventListener('click', (e) => { if (e.target.id === 'newsModal') $('#newsModal').hidden = true; });
  const openTraining = () => { usage.count('training'); scn.menu({ replay: () => action('replayFile'), last: () => action('lastSession') }); };
  $('#btnTrain').addEventListener('click', openTraining);
  const bar = $('#cmdBar'), inp = $('#cmdInput'), hist = []; let hi = 0;
  setAI = (on) => {
    if (on) usage.count('ai');
    bar.hidden = !on;
    $('#btnAI').classList.toggle('on', on); $('#btnAI').setAttribute('aria-pressed', String(on));
    if (on) inp.focus(); else { inp.blur(); voice.escape(); }
  };
  $('#btnAI').addEventListener('click', () => setAI(bar.hidden));
  $('#cmdList').innerHTML = EXAMPLES.map((e) => `<option value="${e}"></option>`).join('');
  bar.addEventListener('submit', (e) => { e.preventDefault(); const v = inp.value.trim(); if (!v) return; hist.push(v); hi = hist.length; inp.value = ''; if (scn?.recorder.active) scn.recorder.noteSource('keyboard'); voice.handle(v, true); });
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' && hist.length) { e.preventDefault(); hi = Math.max(0, hi - 1); inp.value = hist[hi]; }
    else if (e.key === 'ArrowDown' && hist.length) { e.preventDefault(); hi = Math.min(hist.length, hi + 1); inp.value = hist[hi] ?? ''; }
    else if (e.key === 'Escape') setAI(false);
  });
  const mic = $('#btnMic');
  mic.addEventListener('pointerdown', (e) => { e.preventDefault(); mic.setPointerCapture(e.pointerId); usage.count('voice'); usage.input('voice'); voice.start(); });
  for (const ev of ['pointerup', 'pointercancel']) mic.addEventListener(ev, () => voice.stop());
  document.querySelectorAll('[data-fold]').forEach((b) => b.addEventListener('click', () => fold(b.dataset.fold)));
  for (const k of ['L', 'R']) if (store(`tem-fold${k}`) === '1') document.body.classList.add(`fold${k}`);
  $('#fileSession').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try { loadSessionFile(await f.text()); }
    catch (err) { $('#change').hidden = false; $('#change').innerHTML = tr([`<small>Could not load ${f.name.replace(/[<>&]/g, '')}</small><p>${String(err.message).replace(/[<>&]/g, '')}</p>`, `<small>No se pudo cargar ${f.name.replace(/[<>&]/g, '')}</small><p>${String(err.message).replace(/[<>&]/g, '')}</p>`]); }
  });
  $('#infoMore').addEventListener('click', () => { infoOpen = !infoOpen; renderInfo(); });
  $('#btnAcquire').addEventListener('click', acquireNow);
  $('#fileReplay').addEventListener('change', async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { scn.loadReplay(await f.text()); } catch (err) { $('#change').hidden = false; $('#change').innerHTML = tr([`<small>Could not replay ${f.name.replace(/[<>&]/g, '')}</small><p>${String(err.message).replace(/[<>&]/g, '')}</p>`, `<small>No se pudo reproducir ${f.name.replace(/[<>&]/g, '')}</small><p>${String(err.message).replace(/[<>&]/g, '')}</p>`]); } });
  $('#btnGallery').addEventListener('click', () => { $('#gallery').hidden = false; acq.render($('#gallery .gBody')); });
  $('#gallery').addEventListener('click', (e) => { if (e.target.id === 'gallery' || e.target.closest('.close')) $('#gallery').hidden = true; });
  $('#btnPanel').addEventListener('click', () => { usage.count('panel_setup'); $('#panelCfg').hidden = false; hwPanel.renderConfig($('#panelCfg .pBody')); });
  $('#panelCfg').addEventListener('click', (e) => { if (e.target.id === 'panelCfg' || e.target.closest('.close')) $('#panelCfg').hidden = true; });
  $('#btnExpand').addEventListener('click', () => setExpanded(!document.body.classList.contains('detBig')));
  $('#btnStruct')?.addEventListener('click', () => setStructView(!document.body.classList.contains('detStruct')));
  $('#btnPopout').addEventListener('click', openPopout);
  $('#help').addEventListener('click', (e) => { if (e.target.id === 'help' || e.target.closest('.close')) $('#help').hidden = true; });

  // detector interactions
  const drive = new Drive({
    canvas: mainCv,
    allowed: () => ['tem', 'stem', 'eds', 'eels', 'oah', 'ilh'].includes(S.mode),
    fovA: () => sim.fovA(),
    move: (dx, dy) => { S.cx += dx; S.cy += dy; sim.invalidate('stage'); },
    done: () => explainChange('stage'),
    readouts: () => ({ mode: S.mode, kV: S.kV, fov: S.fov, defocus: S.df, dose: S.dose, x: S.cx, y: S.cy }),
  });
  window.temDrive = drive;
  $('#btnDrive')?.addEventListener('click', () => { usage.count('drive'); drive.toggle(); });
  if (new URLSearchParams(location.search).has('drive')) drive.set(true);
  let drag = null;
  const rel = (e, cv) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top, r.width, r.height]; };
  mainCv.addEventListener('pointerdown', (e) => {
    if ((S.mode === 'eds' || S.mode === 'eels') && S.siView === 'si' && sim.siAcq?.plan.mode === S.mode && R2.layout.si) { // pick a pixel of the spectrum image
      const L = R2.layout.si, [x, y] = rel(e, mainCv), d = mainCv.width / mainCv.getBoundingClientRect().width, i = Math.floor(((x * d - L.x0) / L.side) * L.n), j = Math.floor(((y * d - L.y0) / L.side) * L.n);
      if (i >= 0 && j >= 0 && i < L.n && j < L.n) { S.siPx = [i, j]; sim.version++; }
      return;
    }
    if (S.mode === 'ltem' || S.mode === 'lstem') return; drag = { x: e.clientX, y: e.clientY, cx: S.cx, cy: S.cy, tx: S.tiltX, ty: S.tiltY, yaw: S.tomoYaw, pitch: S.tomoPitch }; mainCv.setPointerCapture(e.pointerId); });
  mainCv.addEventListener('pointermove', (e) => {
    const [x, y, w, h] = rel(e, mainCv);
    if (S.mode === '4d' && sim.fd) {
      const N = sim.fd.N, i = clamp(Math.floor((x / w) * N), 0, N - 1), j = clamp(Math.floor((y / h) * N), 0, N - 1);
      const k = j * N + i;
      if (k < sim.fd.done && k !== S.fdSel) { S.fdSel = k; sim.version++; }
      return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (S.mode === 'tomo') { // the 3D view turns; other views have nothing to drag
      if (S.tomoView !== '3d') return;
      S.tomoYaw = Math.round(((drag.yaw + dx * 0.5 + 540) % 360) - 180); S.tomoPitch = Math.round(clamp(drag.pitch + dy * 0.5, -90, 90));
      sim.version++; refreshControls(); return;
    }
    if (S.mode === 'ed3d' || S.mode === 'spa') return;
    if (S.mode === 'diff' || S.mode === 'ronch') {
      if (S.mode !== 'diff') return;
      S.tiltX = clamp(+(drag.tx - dx * 0.006).toFixed(2), -3, 3); S.tiltY = clamp(+(drag.ty - dy * 0.006).toFixed(2), -3, 3);
      sim.invalidate('tilt'); refreshControls(); explainChange('tilt');
      return;
    }
    const sc = (S.mode === 'cbed' ? (S.cbedKind === 'lacbed' ? 440 : 60) : sim.fovA()) / w;
    S.cx = drag.cx - dx * sc; S.cy = drag.cy - dy * sc;
    sim.invalidate('stage');
  });
  const end = () => { if (drag && !['diff', '4d', 'tomo', 'ed3d', 'spa'].includes(S.mode) && (drag.cx !== S.cx || drag.cy !== S.cy)) explainChange('stage'); drag = null; };
  mainCv.addEventListener('pointerup', end);
  mainCv.addEventListener('pointercancel', end);
  mainCv.addEventListener('pointerleave', () => { if (S.mode === '4d' && S.fdSel >= 0) { S.fdSel = -1; sim.version++; } });
  mainCv.addEventListener('wheel', (e) => {
    if (S.mode === 'diff') { e.preventDefault(); set('camL', clamp(S.camL * Math.pow(1.0015, -e.deltaY), 80, 2000), 'camL'); return; }
    if (S.mode === 'ltem' || S.mode === 'lstem') { e.preventDefault(); set('lorFov', +clamp(S.lorFov * Math.pow(1.0015, e.deltaY), 0.3, 10).toFixed(3), 'lorFov'); return; }
    if (!['tem', 'stem', '4d', 'eds', 'eels'].includes(S.mode)) return;
    e.preventDefault();
    set('fov', clamp(S.fov * Math.pow(1.0015, e.deltaY), 1.5, fovMax(S)), 'fov');
  }, { passive: false });

  let sdrag = null;
  secCv.addEventListener('pointerdown', (e) => {
    const [x, y] = rel(e, secCv);
    if (S.mode === 'ed3d' && S.edSlice === '3d') { sdrag = { rot: true, x: e.clientX, y: e.clientY, yaw: S.edYaw, pitch: S.edPitch }; secCv.setPointerCapture(e.pointerId); return; }
    if (S.mode === 'eds') {
      const L = R2.layout.eds;
      if (!L) return;
      const E = ((x - L.x0) / L.w) * L.Emax;
      let best = null, bd = 0.25;
      const present = new Set(sim.si.els.map((q) => q.sym));
      for (const l of P.XRAY) if (present.has(l.el) && Math.abs(l.E - E) < bd) { bd = Math.abs(l.E - E); best = l.el; }
      set('edsSel', best ?? 'all', 'edsSel');
      return;
    }
    if (S.mode === 'eels') {
      const L = R2.layout.eels;
      if (!L) return;
      // a click on an edge label puts that edge in the middle of the detector
      const hit = L.labels?.find((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1);
      if (hit) { const span = 2048 * S.eelsDisp; set('eelsOffset', +clamp(hit.E - span / 2, -50, 3000).toFixed(1), 'eelsOffset'); R2.eelsUI.zoom = null; refreshControls(); return; }
      const XE = (E) => L.x0 + ((E - L.Va) / (L.Vb - L.Va)) * L.w, Ex = L.Va + ((x - L.x0) / L.w) * (L.Vb - L.Va);
      if (S.eelsFit && L.pre) {
        const near = [0, 1].find((i) => Math.abs(x - XE(L.pre[i])) < 7);
        if (near !== undefined) { sdrag = { mode: 'eelsPre', which: near }; secCv.setPointerCapture(e.pointerId); return; }
        if (Ex > L.pre[0] && Ex < L.pre[1]) { sdrag = { mode: 'eelsPre', which: 'move', E: Ex, pre: [...L.pre] }; secCv.setPointerCapture(e.pointerId); return; }
      }
      sdrag = { mode: 'eels' }; secCv.setPointerCapture(e.pointerId); moveSec(x, y); return;
    }
    if (S.mode === '4d' && R2.layout.cbed) {
      const L = R2.layout.cbed;
      if (x > L.sz) return;
      const mp = L.sz / (L.n4 * L.mradPx);
      const tx = (x - L.sz / 2) / mp, ty = (y - L.sz / 2) / mp, r = Math.hypot(tx, ty);
      sdrag = { mode: '4d', which: S.vdet === 'disk' ? 'disk' : Math.abs(r - S.vdIn) < Math.abs(r - S.vdOut) ? 'in' : 'out' };
      secCv.setPointerCapture(e.pointerId);
      moveSec(x, y);
    }
  });
  function moveSec(x, y) {
    if (sdrag.mode === 'eelsPre') {
      const L = R2.layout.eels, E = L.Va + ((x - L.x0) / L.w) * (L.Vb - L.Va), pre = [...(L.pre ?? R2.eelsPreWindow(S, L.E0))];
      if (sdrag.which === 'move') { const d = E - sdrag.E; pre[0] = sdrag.pre[0] + d; pre[1] = sdrag.pre[1] + d; }
      else pre[sdrag.which] = E;
      if (pre[1] - pre[0] < 2) return;
      S.eelsPre = [+Math.max(L.E0, pre[0]).toFixed(2), +Math.min(L.E1, pre[1]).toFixed(2)]; redraw = true;
      return;
    }
    if (sdrag.mode === 'eels') {
      const L = R2.layout.eels;
      const E = L.Va + ((x - L.x0) / L.w) * (L.Vb - L.Va);
      set('eelsWin', +clamp(E, Math.max(0, L.E0), L.E1).toFixed(1), 'eelsWin');
      return;
    }
    const L = R2.layout.cbed, mp = L.sz / (L.n4 * L.mradPx);
    const tx = (x - L.sz / 2) / mp, ty = (y - L.sz / 2) / mp, r = Math.hypot(tx, ty);
    if (S.vdet === 'com') return;
    if (sdrag.which === 'disk') { S.vdX = tx; S.vdY = ty; }
    else if (sdrag.which === 'in') S.vdIn = clamp(r, 0, S.vdOut - 1);
    else S.vdOut = clamp(r, S.vdIn + 1, 32 * L.mradPx);
    sim.invalidate('vdet');
  }
  secCv.addEventListener('pointermove', (e) => {
    const [x, y] = rel(e, secCv);
    if (sdrag?.rot) { S.edYaw = Math.round(((sdrag.yaw + (e.clientX - sdrag.x) * 0.5 + 540) % 360) - 180); S.edPitch = Math.round(clamp(sdrag.pitch + (e.clientY - sdrag.y) * 0.5, -90, 90)); sim.version++; refreshControls(); return; }
    if (sdrag) moveSec(x, y);
    else if (S.mode === 'eels') { R2.eelsUI.hover = { x, y }; redraw = true; }
  });
  secCv.addEventListener('pointerleave', () => { if (R2.eelsUI.hover) { R2.eelsUI.hover = null; redraw = true; } });
  // the spectrum: wheel zooms the energy axis about the pointer, double-click shows the whole detector again
  secCv.addEventListener('wheel', (e) => {
    if (S.mode !== 'eels' || !R2.layout.eels) return;
    e.preventDefault();
    const L = R2.layout.eels, [x] = rel(e, secCv), Ex = L.Va + clamp((x - L.x0) / L.w, 0, 1) * (L.Vb - L.Va), f = e.deltaY > 0 ? 1.25 : 0.8;
    let a = Ex - (Ex - L.Va) * f, b = Ex + (L.Vb - Ex) * f;
    if (b - a >= L.E1 - L.E0) { R2.eelsUI.zoom = null; } else { if (a < L.E0) { b += L.E0 - a; a = L.E0; } if (b > L.E1) { a -= b - L.E1; b = L.E1; } R2.eelsUI.zoom = [a, Math.max(b, a + 20 * S.eelsDisp)]; }
    redraw = true;
  }, { passive: false });
  secCv.addEventListener('dblclick', () => { if (S.mode === 'eels') { R2.eelsUI.zoom = null; redraw = true; } });
  // the map: double-click places the probe there (the spectrum then comes from that pixel)
  mainCv.addEventListener('dblclick', (e) => {
    if (S.mode !== 'eels' || !sim.si) return;
    const [x, y] = rel(e, mainCv), r = mainCv.getBoundingClientRect(), n = sim.si.n;
    S.eelsPx = [Math.floor((x / r.width) * n), Math.floor((y / r.height) * n)]; sim.invalidate('eelsPx'); refreshControls();
  });
  secCv.addEventListener('pointerup', () => { if (sdrag?.mode === '4d') explainChange('vdet'); if (sdrag?.mode === 'eelsPre') refreshControls(); sdrag = null; });

  window.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    const km = Object.keys(KEYS).find((k) => KEYS[k] === e.key);
    if (km && !e.metaKey && !e.ctrlKey) setMode(km);
    else if (e.key === ' ') { e.preventDefault(); action('pause'); }
    else if (e.key === 'l' || e.key === 'L') set('showLabels', !S.showLabels);
    else if (e.key === 'e' || e.key === 'E') set('showElectrons', !S.showElectrons);
    else if (e.key === 'r' || e.key === 'R') scene.resetView();
    else if (e.key === 'c' || e.key === 'C') { S.clarity = S.clarity === 'edu' ? 'real' : 'edu'; sim.invalidate('clarity'); refreshControls(); explainChange('clarity'); }
    else if ((e.key === 'd' || e.key === 'D') && !e.metaKey && !e.ctrlKey) { usage.count('drive'); drive.toggle(); }
    else if (e.key === 'v' || e.key === 'V') vPanel.openDock();
    else if (e.key === 'i' || e.key === 'I') acquireNow();
    else if ((e.key === 't' || e.key === 'T') && !e.metaKey && !e.ctrlKey) openTraining();
    else if ((e.key === 'p' || e.key === 'P') && !e.metaKey && !e.ctrlKey) ide.toggle();
    else if ((e.key === 'm' || e.key === 'M') && !e.repeat && !e.metaKey && !e.ctrlKey) voice.start();
    else if (e.key === '/' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); setAI(true); }
    else if (e.key === '[') fold('L');
    else if (e.key === ']') fold('R');
    else if (e.key === 'x' || e.key === 'X') setExpanded(!document.body.classList.contains('detBig'));
    else if (e.key === 'Escape') { setExpanded(false); $('#help').hidden = true; if (scene.tour) scene.stopTour(); setAI(false); $('#newsModal').hidden = true; if (agent.connected || agent.status === 'connecting') { agent.disconnect(); voice.flash('<b>Agent disconnected</b><p>Press Connect agent (Controls → Voice and agent) to reconnect.</p>', 3500); } }
  });
  window.addEventListener('keyup', (e) => { if ((e.key === 'm' || e.key === 'M') && !['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) voice.stop(); });
  window.addEventListener('resize', resize);
}

let lastBottom = 0;
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* private mode */ } return null; };
// collapse the explanation (L) or controls (R) panel to a tab at the edge, giving the view more room
function fold(side, on = !document.body.classList.contains(`fold${side}`)) {
  document.body.classList.toggle(`fold${side}`, on);
  store(`tem-fold${side}`, on ? '1' : '0');
  resize();
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  const wide = w >= 1100;
  if (document.body.classList.contains('stacked') === wide) {
    document.body.classList.toggle('stacked', !wide);
    if (bound.length) refreshControls();
  }
  let off = { left: 0, right: 0, bottom: 0, top: 0 };
  let cw = w, ch = h;
  if (wide) {
    const L = $('.explain').getBoundingClientRect(), Rr = $('.controls').getBoundingClientRect(), D = $('.detector').getBoundingClientRect();
    // while the results panel is enlarged it covers the column; keep the column framed as before
    const bc = document.body.classList;
    off = { left: bc.contains('foldL') ? 0 : L.right, right: bc.contains('foldR') ? 0 : w - Rr.left, bottom: document.body.classList.contains('detBig') ? lastBottom : h - D.top + 10, top: 70 };
    lastBottom = off.bottom;
  } else {
    const g = $('#gl').getBoundingClientRect();
    cw = g.width; ch = g.height;
    off = { left: 0, right: 0, bottom: 0, top: 0 };
  }
  scene.resize(cw, ch, off);
}

// ------------------------------------------------------------------ loop
let redraw = false;
let last = performance.now(), lastDraw = 0, lastVer = -1, lastSlow = 0, frames = 0, fpsT = 0, fps = 0;
const camCv = document.createElement('canvas');
camCv.width = camCv.height = 256;
let specPaused = false;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  try {
    hwPanel.poll(dt);
    window.temDrive?.tick(dt);
    scn.tick();
    sim.update(dt);
    const live = (S.clarity === 'real' && ['tem', 'stem', 'diff', 'ronch', 'cbed'].includes(S.mode) && !S.paused) || (S.mode === 'tomo' && (S.tomoView === 'series' || !sim.tomoVolume()) && sim.tomo?.ser?.proj.length === sim.tomo?.angles?.length); // a recorded tilt series plays on a loop
    if (sim.version !== lastVer || (live && now - lastDraw > 70) || redraw) {
      redraw = false;
      drawPopout(); // first, so the main canvases leave R2.layout set for their own interactions
      R2.draw(sim, S, mainCv, secCv);
      lastVer = sim.version;
      lastDraw = now;
      if ((S.mode === 'tem' || S.mode === 'diff') && S.camera === 'screen') { scene.screenTex.image = mainCv; scene.screenTex.needsUpdate = true; }
      if (((S.mode === 'tem' || S.mode === 'diff') && S.camera === 'ded') || ['ronch', 'cbed', 'oah', 'ilh', 'ltem', 'lstem'].includes(S.mode)) { scene.camTex.image = mainCv; scene.camTex.needsUpdate = true; }
      if (S.mode === '4d' && R2.layout.cbed) {
        const L = R2.layout.cbed;
        camCv.getContext('2d').drawImage(secCv, 0, 0, L.sz, L.sz, 0, 0, 256, 256);
        scene.camTex.image = camCv; scene.camTex.needsUpdate = true;
      }
      if (S.mode === 'eels') { scene.specTex.image = secCv; scene.specTex.needsUpdate = true; }
    }
    vr.update(dt);
    scene.update(dt, S, sim);
  } catch (err) {
    console.error(err);
  }
  frames++;
  if (now - fpsT > 1000) { fps = Math.round((frames * 1000) / (now - fpsT)); frames = 0; fpsT = now; }
  if (specUI && scene.renderer.xr.isPresenting !== specPaused) { specPaused = scene.renderer.xr.isPresenting; specUI.pause(specPaused); } // one WebGL context in a headset
  if (now - lastSlow > 300 && !scene.renderer.xr.isPresenting) { // the page's readouts are not visible in a headset
    lastSlow = now;
    updateTable();
    specUI?.update();
    hwPanel.hud($('#panelHud'));
    vPanel.update();
    if (!$('#panelCfg').hidden) { if (hwPanel.pad && !$('#pLive')) hwPanel.renderConfig($('#panelCfg .pBody')); hwPanel.renderLive($('#pLive')); }
    // live readouts (temperature, drift, ice) change by themselves
    const stk = document.body.classList.contains('stacked');
    for (const b of bound) if (b.c.pFn && (!b.el.dataset.modes || b.el.dataset.modes.split(' ').includes(S.mode)) && !(stk && folded.has(b.sec))) {
      const vis = !b.c.show || b.c.show();
      b.el.hidden = !vis;
      if (vis) b.el.textContent = b.c.pFn();
    }
    for (const b of bound) if (b.c.ivPlot && !b.el.hidden) drawIV(b.el);
    for (const b of bound) if (b.c.obsPlot) { const vis = (!b.el.dataset.modes || b.el.dataset.modes.split(' ').includes(S.mode)) && b.c.show(); b.el.hidden = !vis; if (vis) drawObs(b.el); }
    for (const b of bound) if (b.c.obsPick && !b.el.hidden) renderObsPick(b.el);
    for (const b of bound) if (b.c.calib && !b.el.hidden) renderCalib(b.el);
    for (const b of bound) if (b.c.liqMap) { const vis = b.c.show(); b.el.hidden = !vis; if (vis) R2.windowMap(b.el, sim, S); }
    if (['eds', '4d', 'eels', 'stem', 'ronch', 'cbed', 'oah', 'ilh', 'ltem', 'lstem', 'ed3d', 'tomo', 'spa'].includes(S.mode)) renderInfo();
    $('#status').textContent = `· ${fps} fps`;
  }
  if (!scene.renderer.xr.isPresenting) requestAnimationFrame(frame); else xrLoop = true; // in a headset the XR session drives the frames
}

// ------------------------------------------------------------------ component cards
let openComp = null;
function showComponent(name, el) {
  const card = $('#comp');
  document.querySelectorAll('.lbl.active').forEach((l) => l.classList.remove('active'));
  if (openComp === name && !card.hidden) { closeComponent(); return; }
  openComp = name;
  el.classList.add('active');
  card.querySelector('.compBody').innerHTML = renderComponent(name, S, sim);
  card.hidden = false;
  card.scrollTop = 0;
  if (autoNarrate) N.speak(name);
  if (!document.body.classList.contains('stacked')) {
    const r = el.getBoundingClientRect(), W = 360, H = Math.min(card.offsetHeight, window.innerHeight - 40);
    const right = r.right + 14 + W < window.innerWidth - 360;
    const x = right ? r.right + 14 : Math.max(16, r.left - W - 14);
    const y = Math.max(16, Math.min(window.innerHeight - H - 16, r.top - 40));
    card.style.left = `${x}px`; card.style.top = `${y}px`;
  }
}
function closeComponent() {
  $('#comp').hidden = true;
  if (openComp && N.playing() === openComp) N.stop();
  openComp = null;
  document.querySelectorAll('.lbl.active').forEach((l) => l.classList.remove('active'));
}
scene.onLabel = showComponent;
$('#comp .close').addEventListener('click', closeComponent);
document.addEventListener('pointerdown', (e) => { if (openComp && !e.target.closest('#comp') && !e.target.closest('.lbl')) closeComponent(); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeComponent(); });
// keep "Right now" values current while a card is open
setInterval(() => {
  if (!openComp) return;
  const body = $('#comp .compBody'), st = body.parentElement.scrollTop;
  body.innerHTML = renderComponent(openComp, S, sim);
  body.parentElement.scrollTop = st;
}, 700);

// ------------------------------------------------------------------ narration
let autoNarrate = false;
try { autoNarrate = localStorage.getItem('tem-narrate') === '1'; } catch {}
function setAutoNarrate(on) {
  autoNarrate = on;
  $('#btnNarrate').setAttribute('aria-pressed', on);
  try { localStorage.setItem('tem-narrate', on ? '1' : '0'); } catch {}
  if (on) N.speak(openComp || 'mode-' + S.mode); else N.stop();
}
$('#btnNarrate').addEventListener('click', () => setAutoNarrate(!autoNarrate));
$('#btnNarrate').setAttribute('aria-pressed', autoNarrate);
$('#infoSpeak').addEventListener('click', () => N.toggle('mode-' + S.mode));
$('#compSpeak').addEventListener('click', () => openComp && N.toggle(openComp));
window.addEventListener('keydown', (e) => { if ((e.key === 'n' || e.key === 'N') && !e.target.closest('input, textarea')) setAutoNarrate(!autoNarrate); });
function renderNarr() {
  const st = N.getSettings();
  const chips = (sel, opts, cur, k) => {
    $(sel).innerHTML = opts.map(([v, l]) => `<button class="chip${v === cur ? ' on' : ''}" data-v="${v}">${l}</button>`).join('');
    $(sel).querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { N.setSettings({ [k]: b.dataset.v }); renderNarr(); }));
  };
  chips('#narrLevel', N.LEVELS.map(([v, l]) => [v, dict(TXT_ES, l)]), st.level, 'level');
  chips('#narrVoice', Object.entries(N.VOICES).map(([v, o]) => [v, dict(TXT_ES, o.label)]), st.voice, 'voice');
}
renderNarr();
N.onNarration((id) => {
  $('#infoSpeak').classList.toggle('on', id === 'mode-' + S.mode);
  $('#compSpeak').classList.toggle('on', !!id && id === openComp);
});

applyStatic(); // swap the static page text before the JS-built UI is laid out
build();
wire();
refreshControls();
renderInfo();
updateDetectorHeader();
explainChange('spec');
// The exhibit builds its UI once, so switching language rebuilds everything that carries text.
// wire() is not repeated: its listeners are on the static HTML, which survives the rebuild.
onLang(() => {
  panel.innerHTML = '';
  bound.length = 0;
  build();
  buildNav();
  refreshControls(); // control labels and chips, then renderInfo() + updateDetectorHeader()
  renderNarr();
  $('#cmdList').innerHTML = EXAMPLES.map((e) => `<option value="${e}"></option>`).join('');
  scene.labelLayer.innerHTML = '';
  scene.buildLabels();
  const box = $('#change');
  if (!box.hidden && box.dataset.key) explainChange(box.dataset.key);
  if (openComp) $('#comp .compBody').innerHTML = renderComponent(openComp, S, sim);
  setAgentButton(agentStatus);
});
resize();
requestAnimationFrame(() => { resize(); requestAnimationFrame(frame); });
window.__tem = { S, sim, scene, vr, panel: hwPanel, vpanel: vPanel, scn, voice, agent, runOp, get specUI() { return specUI; } };
// deep link from the printed guides: ?train=<scenario id> opens that training task's intro
// ?mode=spa&spec=apo opens a technique on a specimen (links and QR codes in the procedures)
{ const q = new URLSearchParams(location.search), sp = q.get('spec'), md = q.get('mode'); setTimeout(() => { if (sp && P.SPECIMENS[sp]) setSpec(sp); if (md && isMode(md)) setMode(md); }, 400); }
{ const id = new URLSearchParams(location.search).get('train'); if (id && /^[a-z0-9-]+$/.test(id)) setTimeout(() => { try { scn.start(id); } catch { /* unknown id */ } }, 600); }
// ?script=<example> opens the Python IDE with that example (tools/temview-py/examples/<example>.py); ?script alone opens it
{ const q = new URLSearchParams(location.search); if (q.has('script')) { const ex = q.get('script'); setTimeout(() => { ide.toggle(true); if (ex && /^[a-z0-9_]+$/.test(ex)) ide.loadExample(`${ex}.py`); }, 800); } }

// offline support (../sw.js): keeps the exhibit running when a museum's network drops; off on localhost unless ?sw
if ('serviceWorker' in navigator && (!/^(localhost|127\.|\[::1\])/.test(location.hostname) || new URLSearchParams(location.search).has('sw'))) navigator.serviceWorker.register('./sw.js').catch(() => { /* optional */ });
