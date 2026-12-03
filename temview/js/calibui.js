// The "Calibrate from data" dialog: fit the twin to measured data, one tab per modality, plus an editor
// for the instrument profile. Every tab can also generate simulated data from a "mystery" instrument with
// hidden miscalibrations, so the fits can be tried (and checked) without a microscope.
import * as P from './physics.js';
import { Sim } from './sim.js';
import { biprism } from './holography.js';
import { FIELDS, sanitizeProfile } from './profile.js';
import { readImageFile, parseSpectrum, fitCTF, fitZLP, fitLattice, fitRings, fitDisk, fitEDS, fitHologram, STANDARDS, synthRings } from './calibrate.js';
import { paint, LUT, range } from './render2d.js';
import { tr } from './i18n.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (t) => String(t).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
const SPECTROMETER = 0.15; // eV: spectrometer and detector broadening removed from a measured zero-loss width
const rnd = (a, b) => a + Math.random() * (b - a);

export const TABS = [
  ['profile', tr(['Instrument profile', 'Perfil del instrumento'])],
  ['ctf', tr(['TEM · Thon rings', 'TEM · Anillos de Thon'])],
  ['lattice', tr(['TEM/STEM · lattice scale', 'TEM/STEM · escala de red'])],
  ['rings', tr(['Diffraction · camera length', 'Difracción · distancia cámara'])],
  ['disk', tr(['4D-STEM/CBED · detector angles', '4D-STEM/CBED · ángulos de detector'])],
  ['eds', tr(['EDS · resolution', 'EDS · resolución'])],
  ['zlp', tr(['EELS · energy spread', 'EELS · dispersión de energía'])],
  ['holo', tr(['Holography · fringe contrast', 'Holografía · contraste de franjas'])],
];
export const TAB_FOR_MODE = { tem: 'ctf', ilh: 'ctf', stem: 'lattice', diff: 'rings', '4d': 'disk', cbed: 'disk', ronch: 'disk', eds: 'eds', eels: 'zlp', oah: 'holo' };

let ctx = null; // { S, sim, onApply }
let tab = 'ctf';
const data = {}, res = {}; // loaded data and fit results, per tab

export function openCalibration(c, which) {
  ctx = c;
  tab = which ?? TAB_FOR_MODE[c.S.mode] ?? 'ctf';
  const m = $('#calib');
  m.hidden = false;
  if (!m.dataset.wired) {
    m.dataset.wired = 1;
    m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('.close')) m.hidden = true; });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') m.hidden = true; });
  }
  render();
}

// a separate simulator with a copy of the state, so generating data never disturbs the exhibit
function scratchSim(over = {}, prof = {}) {
  const S = structuredClone(ctx.S);
  Object.assign(S, over);
  Object.assign(S.profile, prof);
  return new Sim(S);
}
const noisy = (a, N) => { let m = 0; for (const v of a) m += v; m /= a.length; return a.map((v) => P.poisson((v / m) * N)); };

// ---------------------------------------------------------------- shell
function render() {
  const body = $('#calib .calibBody');
  body.innerHTML = `
    <p class="eyebrow">${tr(['Digital twin · calibration', 'Gemelo digital · calibración'])}</p>
    <h2>${tr(['Fit the twin to <em>your instrument</em>', 'Ajusta el gemelo a <em>tu instrumento</em>'])}</h2>
    <div class="ctabs">${TABS.map(([k, l]) => `<button data-t="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div id="cTab"></div>`;
  body.querySelectorAll('.ctabs button').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.t; render(); }));
  ({ profile: tabProfile, ctf: tabCTF, lattice: tabLattice, rings: tabRings, disk: tabDisk, eds: tabEDS, zlp: tabZLP, holo: tabHolo })[tab]($('#cTab'));
}
const fileRow = (label, accept, simLabel) => `<div class="crow"><label class="file">${label}<input type="file" id="cFile" accept="${accept}"></label><button class="btn" id="cSim">${simLabel}</button></div>`;
const num = (id, label, value, step = 'any') => `<label>${label}<input id="${id}" type="number" step="${step}" value="${value ?? ''}"></label>`;
const val = (id) => +$(`#${id}`).value;
const info = (d) => `<p class="muted" id="cInfo">${d ? esc(`${d.name}${d.w ? `: ${d.w} × ${d.h} px` : d.E ? `: ${d.E.length} ${tr(['channels', 'canales'])}` : ''}${d.note ? ` · ${d.note}` : ''}`) : tr(['No data loaded.', 'Sin datos cargados.'])}</p>`;
function wireFile(kind, onSim) {
  $('#cFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      if (kind === 'image') { const r = await readImageFile(f); data[tab] = { ...r, name: f.name, source: f.name }; }
      else data[tab] = { ...parseSpectrum(await f.text(), val('cDisp') || 0.01), name: f.name, source: f.name };
      delete res[tab]; render();
    } catch (err) { $('#cInfo').textContent = `${tr(['Could not read', 'No se pudo leer'])} ${f.name}: ${err.message}`; }
  });
  $('#cSim').addEventListener('click', () => { onSim(); delete res[tab]; render(); });
}
function applyRow(text, payload) {
  return { html: `<div class="crow"><button class="btn primary" id="cApply">${tr(['Apply to the twin', 'Aplicar al gemelo'])}</button><span class="muted">${text}</span></div>`, wire: () => $('#cApply').addEventListener('click', () => { ctx.onApply(payload()); $('#cApply').textContent = tr(['Applied ✓', 'Aplicado ✓']); $('#cApply').disabled = true; }) };
}
const table = (rows) => `<table class="data">${rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table>`;
const truth = (d) => (d?.truth ? `<p class="muted">${tr(['Hidden values used to simulate these data:', 'Valores ocultos usados para simular estos datos:'])} ${esc(d.truth)}</p>` : '');

// ---------------------------------------------------------------- instrument profile
function tabProfile(el) {
  const pr = ctx.S.profile;
  el.innerHTML = `
    <p>${tr(['Enter what you know about your microscope. Every mode uses these values: the optics (TEM, holography, in-line), magnification and scan (TEM, STEM, maps), camera length and distortion (diffraction, STEM detectors, 4D-STEM, CBED, Ronchigram), the EDS detector and the gun\'s energy spread (EELS). The other tabs measure them from data.', 'Introduce lo que sepas de tu microscopio. Todos los modos usan estos valores: la óptica (TEM, holografía, línea), el aumento y el barrido (TEM, STEM, mapas), la distancia cámara y la distorsión (difracción, detectores STEM, 4D-STEM, CBED, ronchigrama), el detector EDS y la dispersión de energía del cañón (EELS). Las otras pestañas los miden a partir de datos.'])}</p>
    <div class="cgrid">
      <label>${tr(['Name', 'Nombre'])}<input id="pName" type="text" value="${esc(pr.name)}"></label>
      <label>${tr(['Gun', 'Cañón'])}<input id="pGun" type="text" value="${esc(pr.gun)}"></label>
      ${FIELDS.map(([k, l, u]) => num(`p_${k}`, `${l}${u ? ` (${u})` : ''}`, pr[k])).join('')}
    </div>
    <p class="muted" id="cInfo"></p>
    <div class="crow"><button class="btn primary" id="cApply">${tr(['Apply to the twin', 'Aplicar al gemelo'])}</button><span class="muted">${tr(['Values outside a sensible range are refused.', 'Se rechazan los valores fuera de un rango razonable.'])}</span></div>`;
  $('#cApply').addEventListener('click', () => {
    try {
      const o = { ...structuredClone(pr), name: $('#pName').value, gun: $('#pGun').value };
      for (const [k] of FIELDS) o[k] = val(`p_${k}`);
      ctx.onApply({ type: 'profile', profile: sanitizeProfile(o) });
      $('#cApply').textContent = 'Applied ✓';
    } catch (err) { $('#cInfo').textContent = err.message; }
  });
}

// ---------------------------------------------------------------- TEM: Thon rings
function tabCTF(el) {
  const S = ctx.S, d = data.ctf, csMm = S.corrector ? S.csCor / 1000 : S.csUnc;
  el.innerHTML = `
    <p>${tr(['An image of a thin <b>amorphous</b> film (carbon, ice) a few hundred nm to a few µm out of focus. The fit finds defocus and two-fold astigmatism from the Thon rings in its power spectrum, as CTFFIND and Gctf do. Files stay in your browser.', 'Una imagen de una película fina <b>amorfa</b> (carbono, hielo) de unos cientos de nm a unos µm fuera de foco. El ajuste obtiene el desenfoque y el astigmatismo de dos ejes a partir de los anillos de Thon de su espectro de potencia, como hacen CTFFIND y Gctf. Los archivos se quedan en tu navegador.'])}</p>
    ${fileRow(tr(['Image (.mrc, .npy, .png, .jpg, .tif)', 'Imagen (.mrc, .npy, .png, .jpg, .tif)']), '.mrc,.mrcs,.map,.npy,.png,.jpg,.jpeg,.tif,.tiff', tr(['Use a simulated image', 'Usar una imagen simulada']))}
    <div class="cgrid">${num('cPix', tr(['Pixel size (Å)', 'Tamaño de píxel (Å)']), d?.pixA)}${num('cKV', tr(['Voltage (kV)', 'Tensión (kV)']), d?.kV ?? S.kV)}${num('cCs', 'Cₛ (mm)', d?.csMm ?? csMm)}</div>
    ${info(d)}${truth(d)}<button class="btn primary" id="cFit" ${d ? '' : 'disabled'}>${tr(['Fit', 'Ajustar'])}</button><div id="cOut"></div>`;
  wireFile('image', () => {
    // a mystery state: thin amorphous carbon at a hidden defocus and astigmatism, with the twin's Cs and voltage
    // defocus kept where 1.34 Å pixels still resolve the rings near Nyquist (larger defocus aliases them)
    const df = -Math.round(rnd(200, 600)), A1 = +rnd(2, 15).toFixed(1), A1a = Math.round(rnd(0, 180));
    const sim = scratchSim({ mode: 'tem', spec: 'au', fov: 30, cx: -180, cy: 160, df, objAp: 'none', holder: 'room', tempSet: 293, ab: { A1, A1a, B2: 0, B2a: 0, A2: 0, A2a: 0, A3: 0, A3a: 0 } });
    sim.computeTEM();
    const t = sim.tem;
    data.ctf = { data: noisy(t.img, 400), w: t.c, h: t.c, pixA: +t.dx.toFixed(4), kV: S.kV, name: tr(['simulated image of amorphous carbon', 'imagen simulada de carbono amorfo']), source: 'simulated', truth: `${tr(['defocus', 'desenfoque'])} ${df} nm, A1 ${A1} nm ${tr(['at', 'a'])} ${A1a}°` };
  });
  $('#cFit').addEventListener('click', () => run(() => {
    d.pixA = val('cPix'); d.kV = val('cKV'); d.csMm = val('cCs');
    if (!(d.pixA > 0) || !(d.kV >= 60)) throw new Error(tr(['enter the pixel size (Å at the specimen) and the voltage', 'introduce el tamaño de píxel (Å en la muestra) y la tensión']));
    res.ctf = { ...fitCTF(d.data, d.w, d.h, { pixA: d.pixA, kV: d.kV, CsA: d.csMm * 1e7 }), pixA: d.pixA, kV: d.kV, CsA: d.csMm * 1e7 };
  }, showCTF));
  if (res.ctf) showCTF();
}
function showCTF() {
  const r = res.ctf, good = r.score > 0.2;
  const ap = applyRow(tr([`Sets the twin's defocus and astigmatism${ctx.S.corrector ? '' : ' and Cₛ'}, and records the fit in the profile.`, `Fija el desenfoque y el astigmatismo del gemelo${ctx.S.corrector ? '' : ' y la Cₛ'}, y registra el ajuste en el perfil.`]), () => ({ type: 'ctf', df: r.df, A1: r.A1, A1a: r.A1a, fitRes: r.fitRes, kV: r.kV, CsA: r.CsA, pixA: r.pixA, source: data.ctf.source }));
  $('#cOut').innerHTML = `<div class="cres"><canvas id="cA" title="${tr(['left: measured · right: fitted', 'izq.: medido · der.: ajustado'])}"></canvas><canvas id="cB"></canvas></div>
    ${table([[tr(['Defocus', 'Desenfoque']), `<b>${(r.df / 10).toFixed(1)} nm</b> ${r.df < 0 ? tr(['(underfocus)', '(subenfoque)']) : tr(['(overfocus)', '(sobreenfoque)'])}`], [tr(['Two-fold astigmatism A1', 'Astigmatismo de dos ejes A1']), `${(r.A1 / 10).toFixed(1)} nm ${tr(['at', 'a'])} ${r.A1a.toFixed(0)}°`], [tr(['Fit score', 'Puntuación del ajuste']), `${r.score.toFixed(2)}${good ? '' : tr([' · weak: check pixel size and voltage, or use a thinner amorphous area', ' · débil: revisa el tamaño de píxel y la tensión, o usa una zona amorfa más fina'])}`], [tr(['Rings fitted to', 'Anillos ajustados a']), `${r.fitRes.toFixed(1)} Å (Nyquist ${r.nyquist.toFixed(1)} Å)`]])}
    ${good ? ap.html : ''}`;
  const q = fitCanvas($('#cA')), B = r.B, half = new Float32Array(B * B), [lo, hi] = range(r.meas, 0.02, 0.98);
  for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) { const i = y * B + x; half[i] = x < B / 2 ? (r.meas[i] - lo) / (hi - lo || 1) : 0.5 + 0.45 * r.model[i]; }
  paint(q.ctx, half, B, B, [0, 0, q.W, q.H], { lo: 0, hi: 1, lut: LUT.ice });
  label(q, tr(['measured', 'medido']), 6, 14); label(q, tr(['fitted', 'ajustado']), q.W / q.dpr / 2 + 6, 14);
  plot(fitCanvas($('#cB')), [{ pts: r.profile, color: '#e9edf2' }, { pts: r.modelProfile, color: '#ffb45e' }], tr(['rotational average (white), fit (orange) · 1/Å', 'promedio rotacional (blanco), ajuste (naranja) · 1/Å']));
  if (good) ap.wire();
}

// ---------------------------------------------------------------- TEM/STEM: lattice scale and scan distortion
function tabLattice(el) {
  const S = ctx.S, d = data.lattice;
  el.innerHTML = `
    <p>${tr(['An atomic-resolution image of a <b>single crystal</b> with a known spacing. The Bragg peaks in its power spectrum give the true pixel size, so the <b>magnification calibration</b>. For STEM, comparing the peaks in different directions also measures the scan\'s <b>aspect ratio and shear</b>. Square lattices need two directions 90° apart, hexagonal ones 60°.', 'Una imagen de resolución atómica de un <b>monocristal</b> con una distancia conocida. Los picos de Bragg de su espectro de potencia dan el tamaño de píxel real, y con ello la <b>calibración de aumento</b>. Para STEM, comparar los picos en distintas direcciones también mide la <b>relación de aspecto y la cizalla</b> del barrido. Las redes cuadradas necesitan dos direcciones separadas 90°, las hexagonales 60°.'])}</p>
    ${fileRow(tr(['Image (.mrc, .npy, .png, .jpg, .tif)', 'Imagen (.mrc, .npy, .png, .jpg, .tif)']), '.mrc,.mrcs,.map,.npy,.png,.jpg,.jpeg,.tif,.tiff', tr(['Use a simulated mystery instrument', 'Usar un instrumento misterioso simulado']))}
    <div class="cgrid">${num('cPix', tr(['Nominal pixel size (Å)', 'Tamaño de píxel nominal (Å)']), d?.pixA)}${num('cD', tr(['Known spacing d (Å)', 'Distancia d conocida (Å)']), d?.dSp ?? 2.761)}
      <label>${tr(['Lattice', 'Red'])}<select id="cLat"><option value="square">${tr(['square (90°)', 'cuadrada (90°)'])}</option><option value="hex">${tr(['hexagonal (60°)', 'hexagonal (60°)'])}</option><option value="any">${tr(['any (3+ directions)', 'cualquiera (3+ direcciones)'])}</option></select></label>
      <label>${tr(['Image type', 'Tipo de imagen'])}<select id="cKind"><option value="stem">${tr(['STEM (scale + scan)', 'STEM (escala + barrido)'])}</option><option value="tem">${tr(['TEM (scale only)', 'TEM (solo escala)'])}</option></select></label></div>
    <p class="muted">${tr(['Examples: SrTiO₃ [001] {110} 2.761 Å (square); graphene {10̄10} 2.13 Å (hexagonal).', 'Ejemplos: SrTiO₃ [001] {110} 2.761 Å (cuadrada); grafeno {10̄10} 2.13 Å (hexagonal).'])}</p>
    ${info(d)}${truth(d)}<button class="btn primary" id="cFit" ${d ? '' : 'disabled'}>${tr(['Fit', 'Ajustar'])}</button><div id="cOut"></div>`;
  if (d?.lattice) $('#cLat').value = d.lattice;
  $('#cKind').value = d?.kind ?? (S.mode === 'tem' ? 'tem' : 'stem');
  wireFile('image', () => {
    const kind = $('#cKind').value, mys = { magCal: +rnd(0.96, 1.04).toFixed(4), scanAspect: kind === 'stem' ? +rnd(0.97, 1.03).toFixed(4) : 1, scanShear: kind === 'stem' ? +rnd(-2.5, 2.5).toFixed(2) : 0 };
    const sim = scratchSim({ mode: kind, spec: 'sto', fov: 8, cx: -70, cy: 0, tiltX: 0, tiltY: 0, holder: 'room', tempSet: 293, corrector: true, csCor: 5, alpha: 22, objAp: 'none', ab: { A1: 0, A1a: 0, B2: 0, B2a: 0, A2: 0, A2a: 0, A3: 0, A3a: 0 }, df: kind === 'tem' ? -4 : 0 }, mys);
    let img;
    if (kind === 'tem') { sim.computeTEM(); img = sim.tem; } else { sim.computeSTEM(); img = sim.stemImg; }
    data.lattice = { data: noisy(img.img, 300), w: img.c, h: img.c, pixA: +(80 / img.c).toFixed(4), dSp: 2.761, lattice: 'square', kind, name: tr([`simulated ${kind.toUpperCase()} image of SrTiO₃ [001], one grain`, `imagen simulada de SrTiO₃ [001] (${kind.toUpperCase()}), un grano`]), source: 'simulated', truth: `${tr(['magnification', 'aumento'])} ${mys.magCal}${kind === 'stem' ? `, ${tr(['scan aspect', 'aspecto del barrido'])} ${mys.scanAspect}, ${tr(['shear', 'cizalla'])} ${mys.scanShear}°` : ''}` };
  });
  $('#cFit').addEventListener('click', () => run(() => {
    d.pixA = val('cPix'); d.dSp = val('cD'); d.lattice = $('#cLat').value; d.kind = $('#cKind').value;
    if (!(d.pixA > 0 && d.dSp > 0)) throw new Error(tr(['enter the nominal pixel size and the known spacing', 'introduce el tamaño de píxel nominal y la distancia conocida']));
    res.lattice = { ...fitLattice(d.data, d.w, d.h, { pixA: d.pixA, d: d.dSp, lattice: d.lattice }), kind: d.kind };
  }, showLattice));
  if (res.lattice) showLattice();
}
function showLattice() {
  const r = res.lattice, stem = r.kind === 'stem';
  const ap = applyRow(stem ? tr(['Sets the magnification calibration and the STEM scan aspect and shear.', 'Fija la calibración de aumento y la relación de aspecto y la cizalla del barrido STEM.']) : tr(['Sets the magnification calibration.', 'Fija la calibración de aumento.']), () => ({ type: 'lattice', magCal: stem ? r.magCal : r.magIso, scanAspect: stem ? r.aspect : null, scanShear: stem ? r.shear : null, d: data.lattice.dSp, source: data.lattice.source }));
  $('#cOut').innerHTML = `<div class="cres"><canvas id="cA"></canvas><div>${table([
    [tr(['Magnification calibration', 'Calibración de aumento']), `<b>${(stem ? r.magCal : r.magIso).toFixed(4)}</b> ${tr(['(true pixel', '(píxel real'])} ${(data.lattice.pixA * (stem ? r.magCal : r.magIso)).toFixed(4)} Å)`],
    ...(stem ? [[tr(['Scan aspect (y / x)', 'Aspecto del barrido (y / x)']), r.aspect.toFixed(4)], [tr(['Scan shear', 'Cizalla del barrido']), `${r.shear.toFixed(2)}°`]] : [[tr(['Anisotropy of the peaks', 'Anisotropía de los picos']), `${(r.spread * 100).toFixed(1)} %`]]),
    [tr(['Peaks used', 'Picos usados']), `${r.dirs.used} ${tr(['of', 'de'])} ${r.dirs.length} ${tr(['directions', 'direcciones'])}`]])}</div></div>${ap.html}`;
  const q = fitCanvas($('#cA')), ps = r.ps, [lo, hi] = range(ps.arr, 0.3, 0.999);
  paint(q.ctx, ps.arr, ps.n, ps.n, [0, 0, q.W, q.H], { lo, hi, lut: LUT.ice });
  const sc = q.W / ps.n, c = q.W / 2;
  q.ctx.strokeStyle = '#ffb45e'; q.ctx.lineWidth = 1.5 * q.dpr;
  for (const g of r.dirs) for (const sg of [1, -1]) { q.ctx.beginPath(); q.ctx.arc(c + (sg * g.kx / r.dk) * sc, c + (sg * g.ky / r.dk) * sc, 6 * q.dpr, 0, 7); q.ctx.stroke(); }
  q.ctx.setLineDash([3 * q.dpr, 3 * q.dpr]); q.ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  q.ctx.beginPath(); q.ctx.arc(c, c, r.r0 * sc, 0, 7); q.ctx.stroke(); q.ctx.setLineDash([]);
  label(q, tr(['power spectrum · expected radius dashed', 'espectro de potencia · radio esperado discontinuo']), 6, 14);
  ap.wire();
}

// ---------------------------------------------------------------- diffraction: camera length and ellipticity
function tabRings(el) {
  const S = ctx.S, d = data.rings;
  el.innerHTML = `
    <p>${tr(['A ring pattern of a <b>polycrystalline standard</b> (evaporated gold or aluminum). Matching its rings to the known spacings gives the true <b>camera length</b>, which also sets the STEM detector angles and the 4D-STEM angular scale; the shape of the strongest ring gives the <b>elliptical distortion</b> of the projector lenses.', 'Un patrón de anillos de un <b>estándar policristalino</b> (oro o aluminio evaporado). Identificar sus anillos con las distancias conocidas da la <b>distancia cámara</b> real, que fija también los ángulos de los detectores STEM y la escala angular de 4D-STEM; la forma del anillo más intenso da la <b>distorción elíptica</b> de las lentes proyectoras.'])}</p>
    ${fileRow(tr(['Pattern (.mrc, .npy, .png, .tif)', 'Patrón (.mrc, .npy, .png, .tif)']), '.mrc,.mrcs,.npy,.png,.jpg,.jpeg,.tif,.tiff', tr(['Use a simulated mystery instrument', 'Usar un instrumento misterioso simulado']))}
    <div class="cgrid">${num('cPixMM', tr(['Detector pixel size (mm)', 'Tamaño de píxel del detector (mm)']), d?.pixMM ?? 0.1)}${num('cL', tr(['Nominal camera length (mm)', 'Distancia cámara nominal (mm)']), d?.Lnom ?? S.camL)}${num('cKV', tr(['Voltage (kV)', 'Tensión (kV)']), d?.kV ?? S.kV)}
      <label>${tr(['Standard', 'Estándar'])}<select id="cStd">${Object.entries(STANDARDS).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('')}</select></label></div>
    ${info(d)}${truth(d)}<button class="btn primary" id="cFit" ${d ? '' : 'disabled'}>${tr(['Fit', 'Ajustar'])}</button><div id="cOut"></div>`;
  if (d?.std) $('#cStd').value = d.std;
  wireFile('image', () => {
    const mys = { camLCal: +rnd(0.95, 1.05).toFixed(4), ellip: +rnd(0.005, 0.04).toFixed(4), ellipAng: Math.round(rnd(-90, 90)) };
    const W = 512, pixMM = 0.1, L = S.camL;
    data.rings = { data: synthRings({ W, pixMM, L: L * mys.camLCal, kV: S.kV, d: STANDARDS.Au.d, ellip: mys.ellip, ellipAng: mys.ellipAng }), w: W, h: W, pixMM, Lnom: L, kV: S.kV, std: 'Au', name: tr(['simulated ring pattern of an evaporated gold standard', 'patrón de anillos simulado de un estándar de oro evaporado']), source: 'simulated', truth: `${tr(['camera length', 'distancia cámara'])} ×${mys.camLCal}, ${tr(['ellipticity', 'elipticidad'])} ${mys.ellip} ${tr(['at', 'a'])} ${mys.ellipAng}°` };
  });
  $('#cFit').addEventListener('click', () => run(() => {
    d.pixMM = val('cPixMM'); d.Lnom = val('cL'); d.kV = val('cKV'); d.std = $('#cStd').value;
    res.rings = fitRings(d.data, d.w, d.h, { pixMM: d.pixMM, Lnom: d.Lnom, kV: d.kV, d: STANDARDS[d.std].d });
  }, showRings));
  if (res.rings) showRings();
}
function showRings() {
  const r = res.rings, d = data.rings;
  const ap = applyRow(tr(['Sets the camera-length calibration (diffraction, STEM detectors, 4D-STEM, CBED) and the projector ellipticity.', 'Fija la calibración de distancia cámara (difracción, detectores STEM, 4D-STEM, CBED) y la elipticidad de las proyectoras.']), () => ({ type: 'rings', camLCal: r.camLCal, ellip: r.ellip, ellipAng: r.ellipAng, source: d.source }));
  $('#cOut').innerHTML = `<div class="cres"><canvas id="cA"></canvas><canvas id="cB"></canvas></div>
    ${table([[tr(['True camera length', 'Distancia cámara real']), `<b>${r.L.toFixed(1)} mm</b> (×${r.camLCal.toFixed(4)} ${tr(['of nominal', 'del nominal'])})`], [tr(['Camera constant λL', 'Constante de cámara λL']), `${(P.wavelength(d.kV) * r.L).toFixed(2)} Å·mm`], [tr(['Ellipticity', 'Elipticidad']), `${(r.ellip * 100).toFixed(2)} % ${tr(['at', 'a'])} ${r.ellipAng.toFixed(0)}°`], [tr(['Rings matched', 'Anillos identificados']), r.rings.map((g) => `${g.d} Å`).join(', ')]])}${ap.html}`;
  const q = fitCanvas($('#cA')), [lo, hi] = range(d.data, 0.02, 0.995, (v) => Math.log(1 + v));
  paint(q.ctx, d.data, d.w, d.h, [0, 0, q.W, q.H], { lo, hi, log: true, lut: LUT.ice });
  const sc = q.W / d.w;
  q.ctx.strokeStyle = 'rgba(255,180,94,0.8)'; q.ctx.lineWidth = 1 * q.dpr;
  for (const g of r.rings) { q.ctx.beginPath(); q.ctx.arc(r.center[0] * sc, r.center[1] * sc, g.r * sc, 0, 7); q.ctx.stroke(); }
  plot(fitCanvas($('#cB')), [{ pts: r.prof.map((v, i) => [i, Math.log(Math.max(v, 1e-9))]), color: '#e9edf2' }], tr(['radial profile (log) · matched rings in orange on the left', 'perfil radial (log) · anillos identificados en naranja a la izquierda']));
  ap.wire();
}

// ---------------------------------------------------------------- 4D-STEM / CBED / Ronchigram: angular calibration
function tabDisk(el) {
  const S = ctx.S, d = data.disk, nom = ctx.sim.fd?.mradPx ?? (P.wavelength(S.kV) * 1000) / (64 * 0.18);
  el.innerHTML = `
    <p>${tr(['A pattern recorded <b>through vacuum</b> (or the central disk of any pattern) with a known convergence semi-angle. The disk\'s radius in pixels gives the true <b>milliradians per pixel</b> of the camera, the angular scale of 4D-STEM, CBED and the Ronchigram, and with it the camera-length calibration.', 'Un patrón registrado <b>a través de vacío</b> (o el disco central de cualquier patrón) con un semiángulo de convergencia conocido. El radio del disco en píxeles da los <b>milirradiantes por píxel</b> reales de la cámara, la escala angular de 4D-STEM, CBED y el ronchigrama, y con ello la calibración de distancia cámara.'])}</p>
    ${fileRow(tr(['Pattern (.mrc, .npy, .png, .tif)', 'Patrón (.mrc, .npy, .png, .tif)']), '.mrc,.mrcs,.npy,.png,.jpg,.jpeg,.tif,.tiff', tr(['Use a simulated mystery instrument', 'Usar un instrumento misterioso simulado']))}
    <div class="cgrid">${num('cAlpha', tr(['Convergence semi-angle α (mrad)', 'Semiángulo de convergencia α (mrad)']), d?.alpha ?? S.alpha4d)}${num('cNom', tr(['Nominal mrad per pixel', 'mrad por píxel nominales']), (d?.nom ?? nom).toFixed(4))}</div>
    ${info(d)}${truth(d)}<button class="btn primary" id="cFit" ${d ? '' : 'disabled'}>${tr(['Fit', 'Ajustar'])}</button><div id="cOut"></div>`;
  wireFile('image', () => {
    // a camera with realistic sampling (the disk ~40 px across its radius), nominal scale α/40 mrad per pixel
    const cl = +rnd(0.94, 1.06).toFixed(4), n = 160, a = S.alpha4d, nomS = +(a / 40).toFixed(4), r = a / (nomS / cl), img = new Float32Array(n * n), cx = 80 + rnd(-4, 4), cy = 80 + rnd(-4, 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) img[y * n + x] = P.poisson(4 + 300 * Math.min(1, Math.max(0, r - Math.hypot(x - cx, y - cy) + 0.5)));
    data.disk = { data: img, w: n, h: n, alpha: a, nom: nomS, name: tr(['simulated vacuum pattern (bright-field disk)', 'patrón de vacío simulado (disco de campo claro)']), source: 'simulated', truth: `${tr(['camera length', 'distancia cámara'])} ×${cl}` };
  });
  $('#cFit').addEventListener('click', () => run(() => {
    d.alpha = val('cAlpha'); d.nom = val('cNom');
    res.disk = fitDisk(d.data, d.w, d.h, { alpha: d.alpha, mradPxNom: d.nom });
  }, showDisk));
  if (res.disk) showDisk();
}
function showDisk() {
  const r = res.disk, d = data.disk;
  const ap = applyRow(tr(['Sets the camera-length calibration, the angular scale of 4D-STEM, CBED, the Ronchigram and the STEM detectors.', 'Fija la calibración de distancia cámara, la escala angular de 4D-STEM, CBED, el ronchigrama y los detectores STEM.']), () => ({ type: 'disk', camLCal: r.camLCal, mradPx: r.mradPx, source: d.source }));
  $('#cOut').innerHTML = `<div class="cres"><canvas id="cA"></canvas><div>${table([[tr(['Disk radius', 'Radio del disco']), `${r.r.toFixed(2)} px`], [tr(['True angular scale', 'Escala angular real']), `<b>${r.mradPx.toFixed(4)} mrad/px</b>`], [tr(['Camera-length calibration', 'Calibración de distancia cámara']), `×${r.camLCal.toFixed(4)}`]])}</div></div>${ap.html}`;
  const q = fitCanvas($('#cA')), [lo, hi] = range(d.data, 0.01, 0.999);
  paint(q.ctx, d.data, d.w, d.h, [0, 0, q.W, q.H], { lo, hi, lut: LUT.ice });
  const sc = q.W / d.w;
  q.ctx.strokeStyle = '#ffb45e'; q.ctx.lineWidth = 1.5 * q.dpr; q.ctx.beginPath(); q.ctx.arc(r.center[0] * sc, r.center[1] * sc, r.r * sc, 0, 7); q.ctx.stroke();
  ap.wire();
}

// ---------------------------------------------------------------- EDS: resolution and energy scale
function tabEDS(el) {
  const S = ctx.S, d = data.eds, els = d?.els ?? [...new Set(ctx.sim.spec.elements.map((e) => P.EL[e].sym)), 'Cu'].join(', ');
  el.innerHTML = `
    <p>${tr(['A spectrum with known, well-separated peaks (a Mn or Cu standard, or your specimen). Peak widths give the detector\'s <b>resolution at Mn Kα</b> (FWHM² grows linearly with energy, the Fano law), and peak positions the <b>energy calibration</b>. Overlapping lines are skipped.', 'Un espectro con picos conocidos y bien separados (un estándar de Mn o Cu, o tu muestra). Las anchuras de los picos dan la <b>resolución del detector en Mn Kα</b> (el FWHM² crece linealmente con la energía, ley de Fano), y las posiciones de los picos la <b>calibración de energía</b>. Las líneas solapadas se omiten.'])}</p>
    ${fileRow(tr(['Spectrum (.csv, .txt, .msa: keV, counts)', 'Espectro (.csv, .txt, .msa: keV, cuentas)']), '.csv,.txt,.tsv,.msa,.emsa,.dat', tr(['Use a simulated mystery instrument', 'Usar un instrumento misterioso simulado']))}
    <div class="cgrid"><label>${tr(['Elements present', 'Elementos presentes'])}<input id="cEls" type="text" value="${esc(els)}"></label>${num('cDisp', tr(['Dispersion for one-column files (keV/channel)', 'Dispersión para archivos de una columna (keV/canal)']), 0.01)}</div>
    ${info(d)}${truth(d)}<button class="btn primary" id="cFit" ${d ? '' : 'disabled'}>${tr(['Fit', 'Ajustar'])}</button><div id="cOut"></div>`;
  wireFile('spectrum', () => {
    const fw = Math.round(rnd(118, 165));
    const sim = scratchSim({ mode: 'eds' }, { edsFWHM: fw });
    sim.computeSI();
    const e = sim.eds;
    data.eds = { E: Float64Array.from({ length: e.nb }, (_, i) => (i + 0.5) * e.dE), I: Float64Array.from(noisy(e.spec, 300)), name: tr([`simulated EDS spectrum of ${sim.spec.name}`, `espectro EDS simulado de ${sim.spec.name}`]), source: 'simulated', truth: `${tr(['resolution', 'resolución'])} ${fw} eV ${tr(['at', 'a'])} Mn Kα`, els: $('#cEls').value };
  });
  $('#cFit').addEventListener('click', () => run(() => {
    const syms = $('#cEls').value.split(/[\s,;]+/).filter(Boolean);
    d.els = syms.join(', ');
    const lines = P.XRAY.filter((l) => syms.includes(l.el)).map((l) => ({ E: l.E, w: l.w, label: `${l.el} ${l.line}` }));
    res.eds = fitEDS(d.E, d.I, lines);
  }, showEDS));
  if (res.eds) showEDS();
}
function showEDS() {
  const r = res.eds, d = data.eds;
  const ap = applyRow(tr(['Sets the EDS detector resolution used for every simulated spectrum and map.', 'Fija la resolución del detector EDS usada para cada espectro y mapa simulados.']), () => ({ type: 'eds', fwhmMn: r.fwhmMn, gain: r.gain, offset: r.offset, source: d.source }));
  $('#cOut').innerHTML = `<div class="cres"><canvas id="cA" class="wide"></canvas></div>
    ${table([[tr(['Resolution at Mn Kα', 'Resolución en Mn Kα']), `<b>${r.fwhmMn.toFixed(1)} eV</b>`], [tr(['Energy gain / offset', 'Ganancia / desplazamiento de energía']), `${r.gain.toFixed(4)} / ${(r.offset * 1000).toFixed(1)} eV`],
      ...r.found.map((f) => [f.label, `${f.Emeas.toFixed(3)} keV ${tr(['(expected', '(esperado'])} ${f.E.toFixed(3)}), FWHM ${(f.fwhm * 1000).toFixed(0)} eV`]),
      ...(r.found.skipped?.length ? [[tr(['Skipped (overlapping)', 'Omitidas (solapadas)']), r.found.skipped.join(', ')]] : [])])}${ap.html}`;
  plot(fitCanvas($('#cA')), [{ pts: Array.from(d.E, (e, i) => [e, Math.log10(1 + d.I[i])]), color: '#e9edf2' }], tr(['spectrum (log counts) vs keV', 'espectro (cuentas log) vs keV']), null, r.found.map((f) => f.Emeas));
  ap.wire();
}

// ---------------------------------------------------------------- EELS: energy spread
function tabZLP(el) {
  const S = ctx.S, d = data.zlp;
  el.innerHTML = `
    <p>${tr([`The <b>zero-loss peak</b> recorded through vacuum with a short exposure and fine dispersion. Its width is the gun's energy spread plus ~${SPECTROMETER} eV of spectrometer broadening, which is removed here. The energy spread sets the EELS resolution and, through chromatic aberration, the TEM information limit.`, `El <b>pico de pérdida cero</b> registrado a través de vacío con una exposición corta y dispersión fina. Su anchura es la dispersión de energía del cañón más ~${SPECTROMETER} eV de ensanchamiento del espectrómetro, que se elimina aquí. La dispersión de energía fija la resolución EELS y, por la aberración cromática, el límite de información del TEM.`])}</p>
    ${fileRow(tr(['Spectrum (.csv, .txt, .msa: eV, counts)', 'Espectro (.csv, .txt, .msa: eV, cuentas)']), '.csv,.txt,.tsv,.msa,.emsa,.dat', tr(['Use a simulated mystery instrument', 'Usar un instrumento misterioso simulado']))}
    <div class="cgrid">${num('cDisp', tr(['Dispersion for one-column files (eV/channel)', 'Dispersión para archivos de una columna (eV/canal)']), 0.01)}</div>
    ${info(d)}${truth(d)}<button class="btn primary" id="cFit" ${d ? '' : 'disabled'}>${tr(['Fit', 'Ajustar'])}</button><div id="cOut"></div>`;
  wireFile('spectrum', () => {
    const dE = +rnd(0.3, 1.0).toFixed(3), fw = Math.hypot(dE, SPECTROMETER), s = fw / 2.355, E = [], I = [];
    for (let i = 0; i < 300; i++) { const e = -1.5 + i * 0.01; E.push(e); I.push(P.poisson(4 + 2e4 * Math.exp(-0.5 * (e / s) ** 2) * (1 + 0.05 * Math.max(0, -e)))); }
    data.zlp = { E: Float64Array.from(E), I: Float64Array.from(I), name: tr(['simulated zero-loss peak', 'pico de pérdida cero simulado']), source: 'simulated', truth: `${tr(['energy spread', 'dispersión de energía'])} ${dE} eV` };
  });
  $('#cFit').addEventListener('click', () => run(() => { const f = fitZLP(d.E, d.I); res.zlp = { ...f, dE: Math.sqrt(Math.max(0.01, f.fwhm * f.fwhm - SPECTROMETER * SPECTROMETER)) }; }, showZLP));
  if (res.zlp) showZLP();
}
function showZLP() {
  const r = res.zlp, d = data.zlp;
  const ap = applyRow(tr(['Updates the energy spread, and with it the focal spread, the information limit and the EELS resolution.', 'Actualiza la dispersión de energía y, con ella, la dispersión focal, el límite de información y la resolución EELS.']), () => ({ type: 'zlp', fwhm: r.fwhm, dE: r.dE, source: d.source }));
  $('#cOut').innerHTML = `<div class="cres"><canvas id="cA" class="wide"></canvas></div>
    ${table([[tr(['Zero-loss FWHM', 'FWHM del pico de pérdida cero']), `<b>${r.fwhm.toFixed(3)} eV</b> ${tr(['(channel', '(canal'])} ${r.channel.toFixed(3)} eV${r.fwhm < 4 * r.channel ? tr([': undersampled', ': submuestreado']) : ''}`], [tr(['Gun energy spread ΔE', 'Dispersión de energía del cañón ΔE']), `${r.dE.toFixed(3)} eV`]])}${ap.html}`;
  plot(fitCanvas($('#cA')), [{ pts: Array.from(d.E, (e, i) => [e, d.I[i]]), color: '#e9edf2' }], tr([`zero-loss peak · FWHM ${r.fwhm.toFixed(3)} eV`, `pico de pérdida cero · FWHM ${r.fwhm.toFixed(3)} eV`]), [r.lo, r.hi]);
  ap.wire();
}

// ---------------------------------------------------------------- holography: fringe contrast
function tabHolo(el) {
  const S = ctx.S, d = data.holo;
  el.innerHTML = `
    <p>${tr(['A <b>vacuum hologram</b> (no specimen) at a known biprism voltage. Its fringe spacing and contrast μ measure the biprism geometry and the coherence of the illumination; with the coherence width from the profile, μ gives the instrument\'s <b>fringe contrast</b> at small overlap (μ₀), which sets the phase precision of every hologram.', 'Un <b>holograma de vacío</b> (sin muestra) a una tensión de biprisma conocida. Su separación y contraste de franjas miden la geometría del biprisma y la coherencia de la iluminación; con la anchura de coherencia del perfil, μ da el <b>contraste de franjas</b> del instrumento a solape pequeño (μ₀), que fija la precisión de fase de cada holograma.'])}</p>
    ${fileRow(tr(['Hologram (.mrc, .npy, .png, .tif)', 'Holograma (.mrc, .npy, .png, .tif)']), '.mrc,.mrcs,.npy,.png,.jpg,.jpeg,.tif,.tiff', tr(['Use a simulated mystery instrument', 'Usar un instrumento misterioso simulado']))}
    <div class="cgrid">${num('cPix', tr(['Pixel size (Å)', 'Tamaño de píxel (Å)']), d?.pixA)}${num('cU', tr(['Biprism voltage (V)', 'Tensión del biprisma (V)']), d?.U ?? S.biprism)}</div>
    ${info(d)}${truth(d)}<button class="btn primary" id="cFit" ${d ? '' : 'disabled'}>${tr(['Fit', 'Ajustar'])}</button><div id="cOut"></div>`;
  wireFile('image', () => {
    const mu0 = +rnd(0.5, 0.9).toFixed(3), U = S.biprism, bp = biprism(U, { ...S.profile, holoMu0: mu0 }), pix = +(bp.s / 4.3).toFixed(4), n = 256, th = rnd(0, Math.PI), img = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) img[y * n + x] = P.poisson(200 * (1 + bp.mu * Math.cos((2 * Math.PI * (x * Math.cos(th) + y * Math.sin(th)) * pix) / bp.s + 0.4)));
    data.holo = { data: img, w: n, h: n, pixA: pix, U, name: tr(['simulated vacuum hologram', 'holograma de vacío simulado']), source: 'simulated', truth: `μ₀ = ${mu0}` };
  });
  $('#cFit').addEventListener('click', () => run(() => {
    d.pixA = val('cPix'); d.U = val('cU');
    if (!(d.pixA > 0)) throw new Error(tr(['enter the pixel size', 'introduce el tamaño de píxel']));
    const f = fitHologram(d.data, d.w, d.h, { pixA: d.pixA }), bp = biprism(d.U, { ...ctx.S.profile, holoMu0: 1 });
    res.holo = { ...f, mu0: f.mu / bp.mu, W: bp.W };
  }, showHolo));
  if (res.holo) showHolo();
}
function showHolo() {
  const r = res.holo, d = data.holo;
  const ap = applyRow(tr(['Sets the fringe contrast μ₀ used for every simulated hologram.', 'Fija el contraste de franjas μ₀ usado para cada holograma simulado.']), () => ({ type: 'holo', mu0: Math.min(1, r.mu0), mu: r.mu, U: d.U, source: d.source }));
  $('#cOut').innerHTML = `<div class="cres"><canvas id="cA"></canvas><div>${table([[tr(['Fringe spacing', 'Separación de franjas']), `${r.spacing.toFixed(3)} Å`], [tr(['Fringe contrast μ', 'Contraste de franjas μ']), `<b>${(r.mu * 100).toFixed(1)} %</b> ${tr(['at', 'a'])} ${d.U} V ${tr(['(overlap', '(solape'])} ${r.W.toFixed(1)} nm)`], [tr(['Implied μ₀', 'μ₀ implícito']), `${Math.min(1, r.mu0).toFixed(3)}`]])}</div></div>${ap.html}`;
  const q = fitCanvas($('#cA')), [lo, hi] = range(d.data, 0.01, 0.99);
  paint(q.ctx, d.data, d.w, d.h, [0, 0, q.W, q.H], { lo, hi, lut: LUT.ice });
  ap.wire();
}

// ---------------------------------------------------------------- helpers
function run(fit, show) {
  $('#cOut').textContent = tr(['Fitting…', 'Ajustando…']);
  setTimeout(() => { try { fit(); show(); } catch (err) { $('#cOut').textContent = `${tr(['Fit failed:', 'Fallo del ajuste:'])} ${err.message}`; } }, 20);
}
function fitCanvas(cv) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(cv.clientWidth * dpr); cv.height = Math.round(cv.clientHeight * dpr);
  return { ctx: cv.getContext('2d'), W: cv.width, H: cv.height, dpr };
}
function label(q, t, x, y) {
  q.ctx.font = `${10 * q.dpr}px "IBM Plex Mono", monospace`; q.ctx.fillStyle = '#e9edf2'; q.ctx.fillText(t, x * q.dpr, y * q.dpr);
}
function plot(q, series, title, band, ticks) {
  const { ctx: c, W, H, dpr } = q, pad = 18 * dpr;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const s of series) for (const [x, y] of s.pts) { if (!Number.isFinite(y)) continue; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const X = (x) => pad + ((x - x0) / (x1 - x0 || 1)) * (W - 2 * pad), Yp = (y) => H - pad - ((y - y0) / (y1 - y0 || 1)) * (H - 2.2 * pad);
  c.fillStyle = '#06080b'; c.fillRect(0, 0, W, H);
  if (band) { c.fillStyle = 'rgba(255,180,94,0.18)'; c.fillRect(X(band[0]), pad, X(band[1]) - X(band[0]), H - 2 * pad); }
  if (ticks) { c.strokeStyle = 'rgba(255,180,94,0.7)'; for (const t of ticks) { c.beginPath(); c.moveTo(X(t), pad); c.lineTo(X(t), H - pad); c.stroke(); } }
  for (const s of series) {
    c.strokeStyle = s.color; c.lineWidth = 1.3 * dpr; c.beginPath();
    s.pts.forEach(([x, y], i) => (i ? c.lineTo(X(x), Yp(y)) : c.moveTo(X(x), Yp(y))));
    c.stroke();
  }
  c.font = `${9 * dpr}px "IBM Plex Mono", monospace`; c.fillStyle = '#8a94a3';
  c.fillText(title, pad, 12 * dpr);
  c.fillText(x0.toFixed(2), pad, H - 4 * dpr);
  c.textAlign = 'right'; c.fillText(x1.toFixed(2), W - pad, H - 4 * dpr); c.textAlign = 'left';
}
