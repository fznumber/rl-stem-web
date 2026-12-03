// English / Spanish for the main TEM-view exhibit.
//
// In scripts:  tr(['English', 'Español'])  picks the current language (index 1 when lang === 'es').
// In HTML:     data-i18n="key" swaps in ES[key]; the English original is captured from the page
//              the first time, so the HTML stays the source of English and ES only lists Spanish.
//              data-i18n-aria / data-i18n-title do the same for aria-label and title.
// Language:    ?lang=… , else this browser's last choice, else the browser's language.
// Node-safe:   tools/*.mjs import several js/ modules, so every DOM access is guarded.

const LANGS = ['en', 'es'];
const KEY = 'tem-lang';

const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* private mode */ } return null; };

function pick() {
  try { const q = new URLSearchParams(location.search).get('lang'); if (LANGS.includes(q)) return q; } catch { /* not a browser */ }
  const s = store(KEY); if (LANGS.includes(s)) return s;
  try { if (/^es\b/i.test(navigator.language || '')) return 'es'; } catch { /* not a browser */ }
  return 'en';
}

export let lang = pick();
export const locale = (l = lang) => (l === 'es' ? 'es-MX' : 'en-US');

const subs = new Set();
export const onLang = (f) => { subs.add(f); return () => subs.delete(f); };
export const tr = (o) => (Array.isArray(o) ? (o[lang === 'es' ? 1 : 0] ?? o[0]) : typeof o === 'function' ? o() : o);
// A plain English label with a Spanish equivalent in a dictionary. The key stays English, so
// lookups that use the label as an identity (folded.has(name)) keep working across languages.
export const dict = (d, en) => (lang === 'es' && d?.[en] != null ? d[en] : en);
export const num = (x, d = 0) => { const s = Number(x).toFixed(d); return lang === 'es' ? s.replace('.', ',') : s; };
export const fmtInt = (x) => Math.round(x).toLocaleString(lang === 'es' ? 'es-MX' : 'en-US');

// ---------------------------------------------------------------- static page text
const EN = new Map(); // English originals, captured from the page the first time
let wired = false;

export function applyStatic() {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
  const swap = (sel, attr, get, set) => document.querySelectorAll(sel).forEach((el) => {
    const k = el.dataset[attr]; const id = attr + k;
    if (!EN.has(id)) EN.set(id, get(el));
    set(el, lang === 'es' && ES[k] != null ? ES[k] : EN.get(id));
  });
  swap('[data-i18n]', 'i18n', (e) => e.innerHTML, (e, v) => { e.innerHTML = v; });
  swap('[data-i18n-aria]', 'i18nAria', (e) => e.getAttribute('aria-label'), (e, v) => e.setAttribute('aria-label', v ?? ''));
  swap('[data-i18n-title]', 'i18nTitle', (e) => e.getAttribute('title'), (e, v) => e.setAttribute('title', v ?? ''));
  swap('[data-i18n-ph]', 'i18nPh', (e) => e.getAttribute('placeholder'), (e, v) => e.setAttribute('placeholder', v ?? ''));
  document.title = tr(['Seeing with Electrons', 'Ver con electrones']);
  document.querySelectorAll('[data-lang]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
  if (!wired) {
    wired = true;
    document.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => setLang(b.dataset.lang)));
  }
}

export function setLang(l) {
  if (!LANGS.includes(l) || l === lang) return;
  lang = l;
  try { localStorage.setItem(KEY, l); } catch { /* private mode */ }
  applyStatic();
  subs.forEach((f) => f(l));
}

// Spanish for every data-i18n key in index.html.
export const ES = {
  'lang.aria': 'Idioma',
  'hero.eyebrow': 'Exhibit interactivo · Óptica de electrones',
  'hero.h1': 'Ver <em>con electrones</em>',
  'hero.lede': 'Un microscopio electrónico de transmisión en funcionamiento. Cada imagen del detector se calcula a partir de la física: una onda de electrones que atraviesa una disposición real de átomos. <span class="hint">Haz clic en cualquier etiqueta de la columna para ver la física del instrumento que hay detrás.</span>',
  'sup.coffee': 'Invítame un café',
  'sup.news': 'Suscribirse a noticias',
  'sup.guides': 'Guías de alineación (PDF)',
  'title.ruska': 'Maneja el primer microscopio electrónico: la columna de latón de Ernst Ruska de 1933',
  'title.scanning': 'Tres microscopios de barrido transmisivo, 1938–2002',

  'aria.close': 'Cerrar',
  'news.eyebrow': 'Noticias',
  'news.h2': 'Sigue <em>TEM-view</em>',

  'comp.listenT': 'Escuchar',
  'comp.listenA': 'Escuchar esta componente',

  'exp.hideT': 'Ocultar este panel ([)',
  'exp.hideA': 'Ocultar el panel de explicación',
  'exp.showRT': 'Mostrar la explicación ([)',
  'exp.showRA': 'Mostrar el panel de explicación',
  'exp.eyebrow': 'Lo que estás viendo',
  'exp.listenA': 'Escuchar este modo',
  'exp.more': 'Leer más',
  'tab.info': 'Info ›',
  'tab.controlsBtn': '‹ Controles',
  'tab.showRT': 'Mostrar los controles (])',
  'tab.showRA': 'Mostrar el panel de controles',
  'tab.hideRT': 'Ocultar los controles (])',
  'tab.hideRA': 'Ocultar el panel de controles',

  'cmd.aria': 'Comandos',
  'cmd.ph': 'Escribe un comando o una pregunta   ( / )',
  'cmd.inputA': 'Comando o pregunta',

  'det.acquireT': 'Adquirir (I)',
  'det.acquireA': 'Adquirir: registrar lo que muestra el detector',
  'det.acquireBtn': 'Adquirir',
  'det.galleryT': 'Adquisiciones',
  'det.galleryA': 'Adquisiciones',
  'det.structT': 'Mostrar la estructura de la muestra en 3D en lugar del detector',
  'det.structA': 'Mostrar la estructura de la muestra en 3D',
  'det.structBtn': 'Estructura',
  'det.expandT': 'Ampliar los resultados (X)',
  'det.expandA': 'Ampliar el panel de resultados',
  'det.popT': 'Abrir los resultados en una ventana aparte',
  'det.popA': 'Abrir los resultados en una ventana aparte',
  'det.mainA': 'Imagen del detector',
  'det.secA': 'Vista secundaria del detector',

  'ctl.eyebrow': 'Controles',
  'ctl.aiT': 'Modo IA: escribe o di comandos, pregunta al agente (/)',
  'ctl.aiA': 'Modo IA',
  'ctl.micT': 'Mantén pulsado para hablar (M)',
  'ctl.micA': 'Mantén pulsado para dar un comando de voz',
  'ctl.pyT': 'Scripting en Python (P)',
  'ctl.pyA': 'Scripting en Python',
  'ctl.trainT': 'Modo de entrenamiento (T)',
  'ctl.trainA': 'Modo de entrenamiento: tareas de alineación',
  'ctl.train': 'Entrenamiento',
  'ctl.labelsT': 'Etiquetas (L)',
  'ctl.labelsA': 'Mostrar u ocultar etiquetas',
  'ctl.panelT': 'Panel de control',
  'ctl.panelA': 'Panel de control y mandos de videojuego',
  'ctl.narrT': 'Narración automática (N)',
  'ctl.narrA': 'Narrar automáticamente',
  'ctl.driveT': 'Maneja el platino como un joystick (D): presiona sobre la imagen y arrastra',
  'ctl.driveA': 'Modo de manejo',
  'ctl.vrT': 'Ver en RV: coloca el microscopio en tu habitación (necesitas unas gafas)',
  'ctl.vrA': 'Ver en RV',
  'ctl.arT': 'Ver en RA: pon el microscopio en tu mesa, con la habitación visible (necesitas unas gafas con passthrough)',
  'ctl.arA': 'Ver en RA',
  'ctl.fullT': 'Pantalla completa',
  'ctl.fullA': 'Pantalla completa',
  'ctl.helpT': 'Acerca de',
  'ctl.helpA': 'Acerca de este exhibit',

  'clar.edu': 'Claridad educativa',
  'clar.eduS': 'Etiquetas, color, sin ruido',
  'clar.real': 'Físicamente realista',
  'clar.realS': 'Ruido de tiro, detectores reales',
  'narr.lbl': 'Narración',

  'foot.body': 'Parte de <b>Seeing with Electrons</b> · <span aria-current="page">TEM-view</span> · <a href="ruska/">Ruska 1933</a> · <a href="scanning/">Scanning 1938–2002</a> · <a href="kids/">TEM-view Kids</a> · <a href="privacy.html">Privacidad</a><br>Concebido y diseñado por <b>Roberto dos Reis</b> · <a href="https://doi.org/10.5281/zenodo.24124292">Citar: doi:10.5281/zenodo.24124292</a> · Copyright © 2026 by Northwestern University. All Rights Reserved.',

  'help.eyebrow': 'Acerca de este exhibit',
  'help.h2': 'Cómo <em>manejarlo</em>',
  'help.1': '<b>Haz clic en una etiqueta</b> de la columna para abrir su ficha de física del instrumento: cómo funciona, especificaciones típicas, cómo se calibra y valores en vivo.',
  'help.2': '<b>Arrastra</b> la columna 3D para orbitar, rueda para acercar. Las teclas <kbd>1</kbd>–<kbd>9</kbd> y <kbd>0</kbd> cambian de modo, <kbd>Space</kbd> pausa, <kbd>L</kbd> etiquetas, <kbd>C</kbd> claridad, <kbd>R</kbd> restablece la vista, <kbd>N</kbd> activa o desactiva la narración.',
  'help.3': '<b>Ruska 1933:</b> maneja el primer microscopio electrónico: bombea la columna de latón de Ernst Ruska, enciende su descarga de gas, enfoca sus bobinas y toma una placa que le gana al microscopio de luz. <a href="ruska/" target="_blank" rel="noopener">Abrir Ruska 1933</a>.',
  'help.4': '<b>Scanning 1938–2002:</b> maneja tres microscopios de barrido transmisivo: el instrumento de tambor de película de von Ardenne, el STEM de emisión de campo de Crewe que mostró por primera vez átomos individuales, y el VG HB501 corregido de IBM, construido del revés, que bajó de un ångström. <a href="scanning/" target="_blank" rel="noopener">Abrir Scanning 1938–2002</a>.',
  'help.5': '<b>Electron Explorer (K-12):</b> un microscopio de caricatura para estudiantes: haz zoom desde el polen hasta los virus y los átomos reales con tres perillas (enfoque, aumento, brillo), completa misiones con Zip el electrón y llena un álbum de pegatinas. Funciona con la Consola TEM-view. <a href="kids/" target="_blank" rel="noopener">Abrir Electron Explorer</a>.',
  'help.6': '<b>Panel de control:</b> pulsa <kbd>V</kbd> para la consola en pantalla y maneja el microscopio desde el teclado (Q/W enfoque, A/S aumento, Z/X intensidad, H/L y K/J perillas multifunción, flechas para el platino, Tab para cambiar las perillas multifunción entre estigmador, desplazamiento de imagen e inclinación, más los términos correctores B2, A2, A3 y C<sub>s</sub> en el Ronchigram), o arrastra y rueda sus perillas; sácalo a una ventana aparte. O conecta un panel TEM-view o un mando de videojuego y pulsa un botón. Las perillas y sticks manejan enfoque, aumento, intensidad, el estigmador y el platino; el icono del gamepad en la cabecera de Controles muestra la entrada en vivo y te permite reasignar todo.',
  'help.7': '<b>Panel de resultados:</b> los botones de su esquina superior derecha lo amplían en el sitio (<kbd>X</kbd>, <kbd>Esc</kbd> para cerrar) o lo abren en una ventana aparte, por ejemplo en una segunda pantalla.',
  'help.8': '<b>Arrastra la imagen del detector</b> para mover el platino de la muestra; rueda para cambiar el aumento. En difracción, arrastrar el patrón inclina el cristal. Intenta encontrar el eje de zona siguiendo las líneas de Kikuchi.',
  'help.9': '<b>4D-STEM:</b> pasa el cursor por la imagen virtual para leer patrones de difracción individuales; arrastra sobre el patrón para remodelar el detector virtual.',
  'help.10': '<b>EDS:</b> haz clic en un pico para mapear ese elemento. <b>EELS:</b> arrastra sobre el espectro para mover la ventana de energía; elige la dispersión (eV por canal) y el desplazamiento de energía, o el ajuste preestablecido de pérdida cero para ver la resolución energética del instrumento. Alarga la exposición hasta que la pérdida cero sature (rojo), luego enciende <b>Dual EELS</b> para registrar la pérdida baja y la pérdida del núcleo a la vez.',
  'help.11': '<b>Voz:</b> mantén <kbd>M</kbd> o el botón del micrófono y di un comando, como «cambia a STEM», «desenfoque menos cincuenta» o «adquiere». El reconocimiento de voz de tu navegador lo convierte en texto (en Chrome y Edge, en los servidores de Google o Microsoft). Con un agente de IA conectado (Controles → Voz y agente), las preguntas reciben respuestas habladas.',
  'help.12': '<b>Más espacio:</b> <kbd>[</kbd> y <kbd>]</kbd> (o los botones ‹ ›) ocultan la explicación y los controles; la pestaña en el borde de la pantalla los devuelve.',
  'help.13': '<b>Entrenamiento</b> (botón arriba de los controles, o <kbd>T</kbd>) oculta una desalineación para que la corrijas, pregunta qué tan bueno crees que es el resultado y luego revela la verdad. Con tu consentimiento, la sesión se registra localmente (sin datos personales, no se envía nada a ningún sitio) y se puede descargar o reproducir.',
  'help.14': '<b>Adquirir</b> (botón de cámara sobre el detector, o <kbd>I</kbd>) registra una exposición en la galería de adquisiciones, para descargarla como PNG o como datos.',
  'help.15': '<b>Ronchigram:</b> pulsa Scramble y luego anula las aberraciones con los deslizadores (observa crecer el círculo π/4), o pulsa Auto-tune. <b>CBED:</b> engrosa la muestra para leer el grosor a partir de las franjas; arrastra la deformación para mover las líneas HOLZ.',
  'help.16': '<b>Bundle HPC</b> (Datos, dosis y cómputo): exporta un trabajo para un clúster (la sesión, la muestra, los parámetros a escala completa, un script de Slurm, una receta de Apptainer y un ejecutor que solo necesita NumPy), ejecútalo con <code>sbatch run.slurm</code>, luego arrastra <code>results/result.npz</code> o <code>result.zarr.zip</code> sobre el exhibit para verlo con su procedencia.',
  'help.17': '<b>Estado</b> (la última sección de los controles) mide este ordenador (núcleos, memoria, WebGPU, una prueba rápida de FFT) y limita las simulaciones más pesadas a lo que soporta; allí se pueden desactivar los límites. También encuentra ordenadores de laboratorio ejecutando <code>temview-connect serve --adapter recon</code> y puede enviarles reconstrucciones de tomografía.',
  'help.18': '<b>Gemelo digital</b> (abajo de los controles): elige o edita un perfil de instrumento y luego calíbralo con tus propios datos en cualquier modo: anillos de Thon (TEM), una red cristalina (aumento, distorsión del barrido STEM), un estándar de anillos (longitud de cámara, elipticidad), un disco de vacío (ángulos 4D-STEM), picos de EDS conocidos, el pico de pérdida cero de EELS o un holograma de vacío. Guarda y carga sesiones y exporta los datos registrados como NumPy <code>.npz</code>.',
  'help.19': '<b>Proteínas en hielo:</b> prueba TEM a −1.5 µm de desenfoque, luego pasa a foco y selecciona la <b>placa de fase de Zernike</b>. Calienta el <b>portamuestras criogénico</b> más allá de 140 K y luego 170 K para ver primero cristalizar y luego sublimar el hielo.',
  'help.20': '<b>Temperatura:</b> elige un portamuestras (nitrógeno líquido, helio líquido hasta ~10 K, o un chip calefactor hasta 1200 °C) y fija la temperatura. Observa cómo responden la radiólisis, las vibraciones atómicas, la dilatación térmica (líneas HOLZ en CBED), el hielo, la contaminación y la deriva.',
  'help.21': '<b>Holografía:</b> en modo fuera de eje, sube el voltaje del biprisma para obtener franjas más finas y observa caer el contraste y la precisión de fase; cambia entre holograma, fase y contornos de fase. En modo en línea, amplía el paso de foco para recuperar características grandes y de variación lenta.',
  'help.calcEyebrow': 'Qué se calcula, y cómo',
  'help.calcP1': 'Las muestras se construyen a partir de estructuras reales: nanopartículas de Au (FCC, [110]) sobre carbono amorfo; Si [110] frente a SiO₂ amorfo; una frontera de inclinación Σ5 (310) de SrTiO₃; grafeno con defectos; el marco metálico-orgánico UiO-66 a lo largo de [110]; y apoferritina, ferritina y una vesícula lipídica en hielo vítreo, cuyo potencial proyectado proviene de longitudes exactas de cuerda a través de esferas y cáscaras. El potencial proyectado de los cristales se construye átomo por átomo.',
  'help.calcP2': '<b>TEM</b> y <b>difracción</b> tratan la muestra como un objeto de fase y luego aplican la función de transferencia completa del objetivo: desenfoque, C<sub>s</sub>, diafragma y envolventes de coherencia temporal y espacial. <b>STEM</b> convoluciona la sonda aberrada con un mapa de dispersión Z<sup>n</sup>. <b>4D-STEM</b> calcula un patrón real de haz convergente (sonda × función de transmisión, luego FFT) en cada una de las 1.600 posiciones de sonda. <b>EDS</b> usa energías de línea reales, una respuesta de detector limitada por Fano y bremsstrahlung de Kramers. <b>EELS</b> usa plasmones de Drude con dispersión múltiple de Poisson y umbrales de borde reales. El <b>Ronchigram</b> es |FFT(sonda × película amorfa)|² con la función de aberración axial completa. <b>CBED/LACBED</b> usan teoría dinámica de dos haces por reflexión con factores de estructura 3D y geometría HOLZ exacta. La <b>holografía fuera de eje</b> interfere la onda de imagen aberrada con una onda de referencia plana inclinada y luego la reconstruye filtrando en banda lateral; la <b>holografía en línea</b> simula una serie de focos a través de la misma función de transferencia y recupera la onda de salida de forma iterativa.',
  'help.calcMuted': 'Simplificaciones: la dispersión dinámica en cristal grueso (channeling) se aproxima por una fase saturante en lugar de multislice completo, y las secciones transversales son esquemáticas. Las tendencias y las escalas de longitud son correctas; las intensidades absolutas son ilustrativas.',
};

// The 24 control-section headers of main.js (CONTROLS). The English text is the identity used by
// the folded-set logic, so it stays the key and only the display text is swapped.
export const SEC_ES = {  'The specimen': 'La muestra',
  'The electron gun': 'El cañón de electrones',
  'The lenses': 'Las lentes',
  'Off-axis holography': 'Holografía fuera de eje',
  'In-line holography': 'Holografía en línea',
  'Lorentz microscopy': 'Microscopía de Lorentz',
  'Aberration corrector': 'Corrector de aberraciones',
  'Convergent-beam diffraction': 'Difracción de haz convergente',
  'Detectors': 'Detectores',
  '3D ED / MicroED': 'ED 3D / MicroED',
  'Single-particle cryo-EM': 'Cryo-EM de partícula única',
  'Tomography': 'Tomografía',
  'Precession (PED)': 'Precesión (PED)',
  'Spectrum image': 'Imagen de espectro',
  'Time': 'Tiempo',
  'Show': 'Mostrar',
  'Experiments': 'Experimentos',
  'Training scenarios': 'Escenarios de entrenamiento',
  'Voice and agent': 'Voz y agente',
  'Python scripting': 'Scripting en Python',
  'Data, dose and compute': 'Datos, dosis y cómputo',
  'Digital twin': 'Gemelo digital',
  'Instrument readout': 'Lectura del instrumento',
  'Status of this computer': 'Estado de este ordenador',
};

// Display strings that live inside data structures which must keep their English text as an
// identity (mode ids, the folded sections above, the 3D labels' COMPONENTS key). Keyed by the
// English source text, the way kids/lang/*.js are.
export const TXT_ES = {
  // UI groups (registry.js GROUPS)
  'Imaging': 'Imagen',
  'Diffraction': 'Difracción',
  '4D-STEM & Phase': '4D-STEM y fase',
  'Spectroscopy': 'Espectroscopía',
  '3D & Cryo Reconstruction': 'Reconstrucción 3D y criogénica',
  'Optics & Fields': 'Óptica y campos',
  // technique display names (registry.js TECHNIQUES.name)
  'Off-axis': 'Fuera de eje',
  'In-line': 'En línea',
  'Cryo-EM SPA': 'Cryo-EM SPA',
  'Tomography': 'Tomografía',
  'Ronchigram': 'Ronchigram',
  'Lorentz TEM': 'TEM de Lorentz',
  'Lorentz STEM': 'STEM de Lorentz',
  // technique subtitles (registry.js TECHNIQUES.sub)
  'parallel-beam imaging': 'imagen de haz paralelo',
  'scanned probe': 'sonda barrida',
  'selected-area diffraction': 'difracción de área seleccionada',
  'convergent beam': 'haz convergente',
  'pattern per pixel': 'patrón por píxel',
  'biprism holography': 'holografía de biprisma',
  'focal-series exit wave': 'onda de salida por serie de focos',
  'X-ray spectra': 'espectros de rayos X',
  'energy loss': 'pérdida de energía',
  'MicroED · rotation series': 'MicroED · serie de rotación',
  'single particles · FSC': 'partículas únicas · FSC',
  'tilt series · WBP / SIRT': 'serie de inclinación · WBP / SIRT',
  'corrector tuning': 'ajuste del corrector',
  'magnetic domains': 'dominios magnéticos',
  'DPC induction maps': 'mapas de inducción DPC',
  // modifiers (registry.js MODIFIERS.name)
  'Precession': 'Precesión',
  'Zernike phase plate': 'Placa de fase de Zernike',
  // 3D column labels (scene3d.js buildLabels) — the English text is also the COMPONENTS key
  'Electron gun': 'Cañón de electrones',
  'High-voltage accelerator': 'Acelerador de alto voltaje',
  'Condenser lens 1': 'Lente condensadora 1',
  'Condenser lens 2': 'Lente condensadora 2',
  'Condenser aperture': 'Diafragma condensador',
  'Scan coils': 'Bobinas de barrido',
  'Objective lens': 'Lente objetivo',
  'Specimen': 'Muestra',
  'EDS X-ray detector': 'Detector de rayos X EDS',
  'Objective aperture': 'Diafragma objetivo',
  'Precession cone': 'Cono de precesión',
  'Descan coils': 'Bobinas de desbarrido',
  'Cryo holder': 'Portamuestras criogénico',
  'Heating holder': 'Portamuestras calefactor',
  'Back focal plane': 'Plano focal posterior',
  'Lorentz lens · objective off': 'Lente de Lorentz · objetivo apagado',
  'Selected-area aperture': 'Diafragma de área seleccionada',
  'Electron biprism': 'Biprisma de electrones',
  'Intermediate lens': 'Lente intermedia',
  'Projector lens': 'Lente proyectora',
  'Fluorescent screen': 'Pantalla fluorescente',
  'Annular dark-field detector': 'Detector de campo oscuro anular',
  'Bright-field detector': 'Detector de campo claro',
  'Segmented (DPC) detector': 'Detector segmentado (DPC)',
  'Direct electron detector': 'Detector directo de electrones',
  'Magnetic prism': 'Prisma magnético',
  'Energy-loss spectrum': 'Espectro de pérdida de energía',
  // narration panel chips (narration.js LEVELS / VOICES labels)
  'Physics': 'Física',
  'Female': 'Femenino',
  'Male': 'Masculino',
  // dose_from values (footprint.js) and working-set part names (updateFootprint)
  'beam current': 'corriente del haz',
  'probe current': 'corriente de sonda',
  'dose (low-dose)': 'dosis (baja dosis)',
  'one movie as float32': 'una película como float32',
  'particle stack (float32)': 'pila de partículas (float32)',
  'two half volumes (complex, padded ×2)': 'dos medios volúmenes (complejos, con relleno ×2)',
  'frames as float32': 'fotogramas como float32',
  'FFT buffers': 'buffers FFT',
  'tilt series as float32': 'serie de inclinaciones como float32',
  'volume (float32)': 'volumen (float32)',
  'SIRT update and normalisation': 'actualización y normalización SIRT',
  'filter buffers': 'buffers de filtrado',
  'images as float32': 'imágenes como float32',
  'spectrum image as float32': 'imagen espectral como float32',
  'fit / PCA workspace': 'área de trabajo de ajuste / PCA',
  'diffraction stack as float32': 'pila de difracción como float32',
  'object, probe and gradients (complex64)': 'objeto, sonda y gradientes (complex64)',
  'diffraction stack as stored': 'pila de difracción tal como se guarda',
  'virtual images': 'imágenes virtuales',
  'drift correction (two frames, complex)': 'corrección de deriva (dos fotogramas, complejo)',
  // kinetics LABEL_TEXT values (kinetics.js; rendered via dict in main.js)
  'literature parameters': 'parámetros de literatura',
  'calibrated to data': 'calibrado con datos',
  'partly calibrated': 'parcialmente calibrado',
  'trend only': 'solo tendencia',
  // specui.js SPEC_CARDS display names/tags (render via dict; id stays identity)
  'Gold on carbon': 'Oro sobre carbono',
  'particles on a-C': 'partículas sobre C amorfo',
  'Si / SiO₂': 'Si / SiO₂',
  'crystal + oxide': 'cristal + óxido',
  'SrTiO₃ boundary': 'borde de grano SrTiO₃',
  'Σ5 bicrystal': 'bicristal Σ5',
  'Graphene': 'Grafeno',
  '2D crystal': 'cristal 2D',
  'UiO-66 (MOF)': 'UiO-66 (MOF)',
  'porous crystal': 'cristal poroso',
  'Proteins in ice': 'Proteínas en hielo',
  'continuum · cryo': 'continuo · crio',
  'Apoferritin': 'Apoferritina',
  'one particle · cryo': 'una partícula · crio',
  'β-Galactosidase': 'β-Galactosidasa',
  'NP megalibrary': 'Megalibrería de NP',
  '10⁶ alloy particles': '10⁶ partículas de aleación',
  'He bubbles in Si': 'Burbujas de He en Si',
  'crystal + voids': 'cristal + voids',
  'CsPbBr₃ nanocubes': 'Nanocubos de CsPbBr₃',
  'Graphitic carbon': 'Carbono grafítico',
  'Ti³⁺ (at the boundary)': 'Ti³⁺ (en el borde)',
  // lorentz.js VIEWS / SVIEWS / magnetic states
  'Fresnel image': 'Imagen de Fresnel',
  'Foucault image': 'Imagen de Foucault',
  'Induction map (TIE)': 'Mapa de inducción (TIE)',
  'Phase (magnetic + electrostatic)': 'Fase (magnética + electrostática)',
  'DPC induction map': 'Mapa de inducción DPC',
  'DPC: right − left segments': 'DPC: segmentos derecha − izquierda',
  'DPC: top − bottom segments': 'DPC: segmentos superior − inferior',
  'Sum of segments (bright field)': 'Suma de segmentos (campo claro)',
  'vortex': 'vórtice',
  'Landau flux closure': 'Cierre de flujo Landau',
  'single domain (vortex expelled by the in-plane field)': 'dominio único (vórtice expulsado por el campo en el plano)',
  'paramagnetic': 'paramagnético',
  'field-polarized': 'polarizado por campo',
  'skyrmion lattice': 'red de skyrmions',
  'helical': 'helicoidal',
  // spa.js SAMPLES
  'Apoferritin': 'Apoferritina',
  'β-Galactosidase': 'β-Galactosidasa',
  '12 nm shell': 'cáscara de 12 nm',
  'octahedral (O, 24 copies)': 'octaédrica (O, 24 copias)',
  'D2 (4 copies)': 'D2 (4 copias)',
  'high-resolution alignment, CTF and optics checks, fast benchmarking: stable, compact and highly symmetric': 'alineación de alta resolución, CTF y comprobaciones de óptica, benchmarking rápido: estable, compacto y muy simétrico',
  'a mid-sized complex: map quality and the whole data-collection pipeline': 'un complejo de tamaño medio: calidad del mapa y toda la tubería de recogida de datos',
  'nanocrystals': 'nanocristales',
  'MAPbBr₃ nanocubes': 'Nanocubos de MAPbBr₃',
  'hybrid nanocrystals': 'nanocristales híbridos',
  // resources.js PROFILES and LIMIT_TEXT (rendered via dict in main.js)
  'Basic': 'Básico',
  'Standard': 'Estándar',
  'Strong': 'Potente',
  'a phone, a tablet or an older laptop': 'un teléfono, una tableta o un portátil antiguo',
  'a recent laptop or desktop': 'un portátil o sobremesa reciente',
  'WebGPU with large buffers and a fast processor': 'WebGPU con buffers grandes y un procesador rápido',
  'Tomography volume': 'Volumen de tomografía',
  'SIRT iterations': 'Iteraciones SIRT',
  'Cryo-EM particles': 'Partículas de crio-EM',
};
