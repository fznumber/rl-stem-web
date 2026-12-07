/* Glosario inline — RL_STEM++
 *
 * Recorre el texto de la página y envuelve los términos conocidos en
 * <abbr class="gterm" data-def="…"> para mostrar su significado en un
 * tooltip CSS puro (ver .gterm en style.css). Diccionario = versión corta
 * de docs/10-glosario-acronimos.md (la referencia completa navegable).
 *
 * Reglas:
 *  - no toca bloques <pre>, enlaces <a>, cabecera <h1> ni la navegación;
 *  - los <code> inline SÍ se procesan (USER_GAMMA, C1… también con tooltip);
 *  - la palabra completa debe estar entre separadores (\w) — así "RL_STEM"
 *    no se parte en "RL" y "A1" no engancha dentro de "A100";
 *  - las variantes de licencia ("CC BY-SA 4.0", "CC BY4.0"…) se cubren con
 *    un patrón especial (sección SPECIALS).
 */
(function () {
  'use strict';

  /* ---------------------------------------------------------- diccionario */
  var TERMS = {
    /* — microscopía — */
    STEM: 'STEM · Scanning Transmission Electron Microscopy: microscopio de electrones de transmisión de BARRIDO — una sonda diminuta recorre la muestra punto a punto. Es el modo del reto.',
    TEM: 'TEM · Transmission Electron Microscopy: el haz de electrones atraviesa una lámina fina y ves la proyección interna de la muestra.',
    SEM: 'SEM · Scanning Electron Microscope: barre la SUPERFICIE y ves morfología 3D (pliegues, fracturas, texturas).',
    EM: 'EM · Electron Microscopy: microscopía electrónica (término general para TEM/SEM/STEM).',
    HAADF: 'HAADF · High-Angle Annular Dark Field: detector anular de alto ángulo — contraste por número atómico Z (los átomos pesados brillan más).',
    ADF: 'ADF · Annular Dark Field: detector anular de campo oscuro (familia del HAADF).',
    BF: 'BF · Bright Field: campo claro — recoge el haz directo (fondo claro).',
    DF: 'DF · Dark Field: campo oscuro — recoge solo los electrones dispersados (fondo oscuro).',
    EELS: 'EELS · Electron Energy Loss Spectroscopy: pérdida de energía de los electrones → composición y valencia en CADA píxel.',
    EDX: 'EDX · Energy-Dispersive X-ray spectroscopy: rayos X emitidos por la muestra → composición elemental por píxel.',
    EDS: 'EDS · Energy-Dispersive X-ray Spectroscopy: mismo nombre que EDX (otra grafía) → composición elemental.',
    AFM: 'AFM · Atomic Force Microscopy: microscopio de fuerza atómica — una sonda mecánica "toca" la superficie.',
    STM: 'STM · Scanning Tunneling Microscopy: microscopio de efecto túnel de barrido — resolución atómica sobre superficies conductoras.',
    SPM: 'SPM · Scanning Probe Microscopy: microscopía de sonda de barrido (familia de AFM y STM).',
    EBSD: 'EBSD · Electron Backscatter Diffraction: difracción de electrones retrodispersados → orientación de granos y textura.',
    GIWAXS: 'GIWAXS · Grazing-Incidence Wide-Angle X-ray Scattering: rayos X a incidencia rasante → estructura de películas finas.',
    RHEED: 'RHEED · Reflection High-Energy Electron Diffraction: difracción en reflexión — monitoriza el crecimiento de capas en tiempo real.',
    XRD: 'XRD · X-Ray Diffraction: difracción de rayos X → estructura cristalina del material.',
    CEOS: 'CEOS: fabricante (alemán) de correctores de aberraciones para microscopios de electrones — el arquetipo del corrector del reto.',
    OL: 'OL · Objective Lens: lente objetivo — la última antes de la muestra, donde actúan las aberraciones.',
    ROI: 'ROI · Region of Interest: región de interés — la zona concreta de la imagen o del espectro que se analiza.',

    /* — los 7 pernos — */
    C1: 'C1 · desenfoque (defocus): el foco adelanta/retrocede; todo el campo pierde contraste.',
    A1: 'A1 · astigmatismo de 2 pliegues: el foco es distinto en horizontal y vertical (el punto se vuelve elipse).',
    B2: 'B2 · coma: los puntos fuera del eje se estiran como una cola de cometa.',
    A2: 'A2 · astigmatismo de 3 pliegues: deformación triangular del punto.',
    C3: 'C3 · aberración esférica (Cs): halo alrededor del punto; crece rápido con el ángulo de convergencia.',
    S3: 'S3 · star: deformación en estrella de 2 lóbulos.',
    A3: 'A3 · astigmatismo de 4 pliegues: deformación cuadrada del punto.',
    /* notación Cn,m de la patente (orden n, pliegues m) */
    C10: 'Notación Cn,m de la patente US20250299903 para el desenfoque (= perno C1).',
    C12: 'Notación Cn,m de la patente US20250299903 para el astigmatismo 2 pliegues (= perno A1).',
    C21: 'Notación Cn,m de la patente US20250299903 para el coma (= perno B2).',
    C23: 'Notación Cn,m de la patente US20250299903 para el astigmatismo 3 pliegues (= perno A2).',
    C30: 'Notación Cn,m de la patente US20250299903 para la aberración esférica (= perno C3).',
    C32: 'Notación Cn,m de la patente US20250299903 para el star (= perno S3).',
    C34: 'Notación Cn,m de la patente US20250299903 para el astigmatismo 4 pliegues (= perno A3).',
    US20250299903: 'Patente US de la que RL_STEM toma la notación Cn,m (n = orden, m = pliegues) para nombrar los 7 pernos.',

    /* — ML y agentes — */
    ML: 'ML · Machine Learning: aprendizaje automático.',
    DL: 'DL · Deep Learning: aprendizaje profundo (redes neuronales).',
    RL: 'RL · Reinforcement Learning: aprendizaje por refuerzo — un agente actúa y recibe recompensa. Es la base de RL_STEM.',
    PPO: 'PPO · Proximal Policy Optimization: algoritmo de RL; el que entrena el baseline de RL_STEM (0-1% de éxito).',
    LLM: 'LLM · Large Language Model: modelo de lenguaje grande (Claude, GPT…).',
    LLMs: 'LLMs · plural de LLM: modelos de lenguaje grandes.',
    VLM: 'VLM · Vision-Language Model: modelo que "ve" imágenes y texto — aquí lee el rónchigram y decide el ajuste.',
    GenAI: 'GenAI · Generative AI: inteligencia artificial generativa.',
    RAG: 'RAG · Retrieval-Augmented Generation: generación aumentada por recuperación (busca documentos y los cita).',
    SINDy: 'SINDy · Sparse Identification of Nonlinear Dynamics: descubre ecuaciones dx/dt = f(x) a partir de datos — el módulo que restauramos de RL_STEM.',
    STLSQ: 'STLSQ · Sequential Thresholded Least Squares: mínimos cuadrados con umbral secuencial — el solver iterativo de SINDy.',
    NN: 'NN · Neural Network: red neuronal.',
    LSTM: 'LSTM · Long Short-Term Memory: red recurrente con memoria (series temporales).',
    VAE: 'VAE · Variational Autoencoder: autoencoder variacional (modelo generativo).',
    CNN: 'CNN · Convolutional Neural Network: red convolucional para imágenes — la percepción que supera a los VLM en tareas de microscopía (STEMGym, doc 11).',
    GP: 'GP · Gaussian Process: modelo probabilístico que predice valor E incertidumbre — el motor de MOBO.',
    MOBO: 'MOBO · Multi-Objective Bayesian Optimization: optimización bayesiana con varios objetivos + frentes de Pareto; estado del arte 2026 para corregir aberraciones (doc 11).',
    MPC: 'MPC · Model Predictive Control: control que simula el futuro con un modelo antes de actuar — nuestro experto lookahead con twin.',
    PCA: 'PCA · Principal Component Analysis: análisis de componentes principales.',
    HDBSCAN: 'HDBSCAN: clustering jerárquico basado en densidad — agrupa puntos sin decir cuántos grupos hay.',
    OOD: 'OOD · Out-of-Distribution: fuera de distribución — datos que el modelo no vio al entrenar.',
    CLIP: 'CLIP: modelo de contraste imagen–texto (OpenAI); se usa para pre-entrenar representaciones de micrografías.',
    DINOv3: 'DINOv3: modelo de visión auto-supervisado (Meta) que extrae características de imágenes sin etiquetas.',
    SAM: 'SAM · Segment Anything Model: modelo de Meta para segmentar objetos en imágenes.',
    YOLO: 'YOLO · You Only Look Once: detector de objetos en una sola pasada (detección rápida).',
    GPU: 'GPU · Graphics Processing Unit: tarjeta gráfica (paralelismo masivo; Colab L4/A100 para entrenar).',
    GPUs: 'GPUs · plural de GPU: tarjetas gráficas.',
    MCP: 'MCP · Model Context Protocol: protocolo para conectar modelos de lenguaje con herramientas y datos externos (el estándar de facto para instrumentos: asyncroscopy, EDMORE).',
    ZMQ: 'ZMQ · ZeroMQ: mensajería ligera entre procesos — la conexión REAL al microscopio de la rama exp_branch1 de RL_STEM usa ZMQ.',

    /* — métricas y estadística — */
    IC: 'IC · Intervalo de confianza: "IC 95%: 76-99%" = con esas semillas, el valor real cae ahí con 95% de probabilidad.',
    'R²': 'R²: coeficiente de determinación — 1 = el modelo lo explica todo; el SINDy restaurado da 0.675.',
    MAE: 'MAE · Mean Absolute Error: error medio absoluto (en las unidades de la magnitud).',
    RMSE: 'RMSE · Root Mean Square Error: raíz del error cuadrático medio (penaliza los errores grandes).',
    PSNR: 'PSNR · Peak Signal-to-Noise Ratio: relación pico señal/ruido — calidad de imagen en dB.',
    SNR: 'SNR · Signal-to-Noise Ratio: relación señal/ruido.',

    /* — unidades — */
    kV: 'kV · kilovoltio: energía de aceleración del haz (80-300 kV en TEM/STEM).',
    eV: 'eV · electronvoltio: energía — las pérdidas de EELS se miden en eV; la luz visible son 2-3 eV.',
    mrad: 'mrad · milirradian: unidad de ángulo — ángulo de convergencia/difracción del haz (5-50 mrad típicos).',
    'Å': 'Å · ångström = 0,1 nm — escala de distancias interatómicas (1.4-4 Å en una red cristalina).',

    /* — competición, licencias, proyectos — */
    TBA: 'TBA · To Be Announced: por anunciar.',
    FAQ: 'FAQ · Frequently Asked Questions: preguntas frecuentes de la hackathon.',
    'TL;DR': 'TL;DR · Too Long; Didn\'t Read: resumen ejecutivo.',
    EST: 'EST · Eastern Standard Time: huso horario de la costa este de EE. UU. (la entrega es 11:59 PM EST del día 3).',
    RL_STEM: 'RL_STEM: proyecto ganador del 1er puesto (2024 y 2025) de la hackathon — el baseline que queremos superar.',
    RONIN: 'RONIN · "Ronchigram based Optical Neural Inference for aberration detectioN": 3er puesto 2025; lee el rónchigram con un VLM.',
    DTMicroscope: 'DTMicroscope: repo/dataset oficial de digital twins de microscopía de los organizadores (pycroscopy) — ⚠ código congelado desde 2025-12-17 (doc 11).',
    TwinSpec: 'TwinSpec: ganador 2nd Covalent 2025 — twin digital para datos GIWAXS.',
    CC: 'CC · Creative Commons: familia de licencias abiertas (la hackathon exige "fully open").',
    'CC0': 'CC0: Creative Commons cero — sin derechos reservados (dominio público).',

    /* — código del entorno — */
    USER_GAMMA: 'USER_GAMMA: tabla de acoplamientos (18 pares Origen-Objetivo → factor): mover un perno arrastra a otros. En RL_STEM/evaluate_v4.py.',
    USER_SIGMA: 'USER_SIGMA: tabla de ruido por perno (σ de cada acción: 1/1/100/20/100/100/200).',
    INIT_RANGES: 'INIT_RANGES: rangos de valor inicial de cada perno al empezar un episodio (p.ej. C1 ∈ [-20, 20]).',

    /* — Colab — */
    L4: 'L4: GPU NVIDIA L4 de Google Colab (tier usado para entrenar el RL en ~2 h).',

    /* — Hackathon 3: EDMORE y el reto 2.4 — */
    EDMORE: 'EDMORE · Event-Driven Multi-agent Orchestration for Research Microscopy: la app oficial del hackathon, con gemelos TEM/SEM, MCP, AutoScript/SmartSEM y ground truth (Apache-2.0).',
    AutoScript: 'AutoScript · API de Thermo Fisher/FEI para controlar el TEM; en el gemelo, puerto 7524. El reto 2.4 se conduce con twin.column.',
    SmartSEM: 'SmartSEM · API de ZEISS para controlar el SEM; en el gemelo, puerto 8300.',
    'BM-Ceta': 'BM-Ceta · cámara CMOS del TEM twin: 4096 × 4096 px de 14 µm; las imágenes del reto 2.4 salen de aquí.',
    emtwin: 'emtwin · motor de trazado de rayos de EDMORE (Runge-Kutta, lentes Glaser, multipolos); base del fullsim y del oráculo del reto 2.4.',
    abTEM: 'abTEM · librería Python de simulación TEM/STEM (multislice); usada por TEM-view y el fullsim de EDMORE.',
    CRB: 'CRB · Cramér-Rao Bound: cota inferior de la desviación estándar de un estimador; en el reto, <0,1 = well, <0,5 = coarse, ≥0,5 = not.',
    Fisher: 'Fisher · información de Fisher: matriz JᵀWJ que mide cuánto cambia el observable al mover cada parámetro; con el prior da el CRB.',
    'as-built': 'as-built · geometría realmente construida de la columna (frente al diseño nominal); es lo que hay que estimar en el reto 2.4.',
    Glaser: 'Glaser · modelo de campo axial de lente en forma de campana; sus parámetros ocultos son z_mm y half_width_mm.',
    'histéresis': 'histéresis · dependencia del campo con la dirección del último cambio de excitación; solo en L3, 0,05-0,5 % del campo.',
    NeXus: 'NeXus · formato de descripción de instrumentos (YAML/NeXus) del gemelo; la columna nominal del reto está en titan_3217_tem.yaml.',
    FRC: 'FRC · Fourier Ring Correlation: correlación de anillos de Fourier entre dos mitades de los datos; mide la resolución efectiva en denoising/crio.',
    UQ: 'UQ · Uncertainty Quantification: cuantificación y calibración de la incertidumbre; que el intervalo ±2σ cubra la verdad ~95 %.',
    SBC: 'SBC · Simulation-Based Calibration: genera verdades del prior, simula datos y comprueba que el posterior las cubre; calibra las σ.',
    MAP: 'MAP · Maximum A Posteriori: estimación puntual que maximiza likelihood × prior.',
    MCMC: 'MCMC · Markov Chain Monte Carlo: muestreo del posterior para obtener σ y correlaciones.',
    'D-optimal': 'D-optimal · diseño D-óptimo: elige los experimentos que maximizan el determinante de la información de Fisher; base del diseño activo.',
    BO: 'BO · Bayesian Optimization: optimización de una función cara con un surrogate y una regla de adquisición; base de MOBO.',
    'TEM twin': 'TEM twin · gemelo digital del TEM de EDMORE; acepta AutoScript (7524), MCP (8000) y Workbench (8780). El reto 2.4 usa su control libre de lentes (twin.column).',
    'SEM twin': 'SEM twin · gemelo digital del SEM GeminiSEM 500; SmartSEM (8300), MCP (8001), Workbench (8320) y página (8310).',
    'free lens control': 'free lens control · modo del TEM twin que sustituye las ópticas de operador por el oráculo y permite mover cada lente/deflector; se activa con twin.column.',
    'interval score': 'interval score · regla de puntuación propia (Gneiting & Raftery, 2007) para intervalos; el reto usa IS = 4s + 40·max(0, abs(error)−2s), normalizado por el prior.'
  };

  /* patrones especiales (variantes con versión): [regexFuente, definición] */
  var SPECIALS = [
    ['CC BY-?SA(?: ?\\d(?:\\.\\d)?)?',
      'CC BY-SA · Creative Commons Atribución–CompartirIgual: cita al autor y comparte los derivados con la misma licencia.'],
    ['CC BY(?: ?\\d(?:\\.\\d)?)?',
      'CC BY · Creative Commons Atribución: cita al autor.']
  ];

  /* ------------------------------------------------------------- utilidades */
  function esc(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  var SKIP = [
    'pre', 'a', 'abbr', 'button', 'kbd', 'script', 'style', 'textarea',
    'select', 'input', 'svg', 'h1', 'nav', 'header',
    '.gterm', '.sidebar', '.topbar', '.toc', '.search-overlay', '.site',
    '.doc-meta', '.pager', '.badge', '.group', '.kicker', '.card',
    '.gterm-note'
  ].join(',');

  /* --------------------------------------------------------- regex del glosario
   * Alternancia con UN grupo capturante por parte: en el match, m[1] es el
   * texto coincidente y se resuelve a su definición con una prueba anclada
   * ^(parte)$ (caché por token). El orden garantiza que "CC BY-SA 4.0" gane
   * a "CC" y "RL_STEM" a "RL" (literales de mayor a menor longitud).
   */
  var parts = [];
  var defs = [];

  SPECIALS.forEach(function (sp) {
    parts.push(sp[0]);
    defs.push(sp[1]);
  });
  Object.keys(TERMS)
    .sort(function (a, b) { return b.length - a.length; })
    .forEach(function (k) {
      parts.push(esc(k));
      defs.push(TERMS[k]);
    });

  var rx = new RegExp(
    '(?<![\\w])(' +
    parts.map(function (p) { return '(?:' + p + ')'; }).join('|') +
    ')(?![\\w])', 'g');

  var defCache = Object.create(null);
  function defOf(tok) {
    if (defCache[tok] !== undefined) return defCache[tok];
    var d = '';
    for (var i = 0; i < parts.length; i++) {
      if (new RegExp('^(?:' + parts[i] + ')$').test(tok)) { d = defs[i]; break; }
    }
    defCache[tok] = d;
    return d;
  }

  /* ----------------------------------------------------------------- walker */
  function annotate(root) {
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        if (!n.nodeValue || !/\S/.test(n.nodeValue)) return NodeFilter.FILTER_REJECT;
        var p = n.parentElement;
        if (!p || p.closest(SKIP)) return NodeFilter.FILTER_REJECT;
        rx.lastIndex = 0;
        return rx.test(n.nodeValue)
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_REJECT;
      }
    });

    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);

    var count = 0;
    nodes.forEach(function (n) {
      var text = n.nodeValue;
      var frag = document.createDocumentFragment();
      var last = 0;
      var m;
      rx.lastIndex = 0;
      while ((m = rx.exec(text)) !== null) {
        frag.appendChild(document.createTextNode(text.slice(last, m.index)));
        var el = document.createElement('abbr');
        el.className = 'gterm';
        el.setAttribute('data-def', defOf(m[0]));
        el.textContent = m[0];
        frag.appendChild(el);
        last = m.index + m[0].length;
        count++;
        if (m[0].length === 0) rx.lastIndex++;   // red de seguridad
      }
      if (last === 0) return;
      frag.appendChild(document.createTextNode(text.slice(last)));
      n.parentNode.replaceChild(frag, n);
    });
    return count;
  }

  function run() {
    var root = document.querySelector('.prose') || document.body;
    annotate(root);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run);
  } else {
    run();
  }
})();
