/* slides.js — navegación del deck «¿Qué es un LLM?» (web/slides.html)
   ←/→/Espacio/Home/End · clic en zonas laterales · swipe táctil ·
   barra de progreso · puntos para saltar · F pantalla fullscreen · T tema. */
(function () {
  var slides = Array.prototype.slice.call(document.querySelectorAll(".slide"));
  var n = slides.length;
  var i = 0;

  var bar = document.getElementById("bar");
  var counter = document.getElementById("counter");
  var dotsBox = document.getElementById("dots");
  var btnPrev = document.getElementById("prev");
  var btnNext = document.getElementById("next");
  var btnTheme = document.getElementById("btnTheme");

  // puntos (uno por diapositiva)
  var dots = slides.map(function (_, k) {
    var d = document.createElement("button");
    d.className = "dot";
    d.title = "Diapositiva " + (k + 1);
    d.setAttribute("aria-label", "Ir a la diapositiva " + (k + 1));
    d.addEventListener("click", function (e) { e.stopPropagation(); go(k); });
    dotsBox.appendChild(d);
    return d;
  });

  function pad(x) { return x < 10 ? "0" + x : String(x); }

  function go(k) {
    if (k < 0) k = 0;
    if (k > n - 1) k = n - 1;
    slides[i].classList.remove("active");
    i = k;
    slides[i].classList.add("active");
    slides[i].scrollTop = 0;
    dots.forEach(function (d, j) { d.classList.toggle("on", j === i); });
    bar.style.width = (((i + 1) / n) * 100).toFixed(2) + "%";
    counter.textContent = (i + 1) + " / " + n;
    btnPrev.disabled = i === 0;
    btnNext.disabled = i === n - 1;
    btnNext.textContent = i === n - 1 ? "¡Fin! 🎉" : "Siguiente →";
    if (history.replaceState) history.replaceState(null, "", "#" + (i + 1));
  }

  function next() { go(i + 1); }
  function prev() { go(i - 1); }

  btnNext.addEventListener("click", next);
  btnPrev.addEventListener("click", prev);

  // clic lateral: derecha = avanzar, izquierda = retroceder (fuera de enlaces/botones)
  document.getElementById("deck").addEventListener("click", function (e) {
    if (e.target.closest("a, button, .dots")) return;
    var x = e.clientX / window.innerWidth;
    if (x > 0.7) next();
    else if (x < 0.3) prev();
  });

  // teclado
  document.addEventListener("keydown", function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    switch (e.key) {
      case "ArrowRight":
      case "PageDown":
        e.preventDefault(); next(); break;
      case " ":
        if (e.target.closest("button, a, input, select, textarea")) return;
        e.preventDefault(); next(); break;
      case "ArrowLeft":
      case "PageUp":
        e.preventDefault(); prev(); break;
      case "Home":
        e.preventDefault(); go(0); break;
      case "End":
        e.preventDefault(); go(n - 1); break;
      case "f":
      case "F":
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen().catch(function () {});
        break;
      case "t":
      case "T":
        if (btnTheme) btnTheme.click();
        break;
      default:
        // dígitos 1-9 → salto directo (y 0 = última)
        if (/^[0-9]$/.test(e.key)) {
          var k = e.key === "0" ? n - 1 : parseInt(e.key, 10) - 1;
          if (k < n) go(k);
        }
    }
  });

  // swipe táctil
  var tx = 0, ty = 0;
  document.addEventListener("touchstart", function (e) {
    tx = e.changedTouches[0].clientX;
    ty = e.changedTouches[0].clientY;
  }, { passive: true });
  document.addEventListener("touchend", function (e) {
    var dx = e.changedTouches[0].clientX - tx;
    var dy = e.changedTouches[0].clientY - ty;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (dx < 0) next(); else prev();
    }
  }, { passive: true });

  // tema (mismo criterio que assets/app.js)
  function setTheme(t) {
    document.documentElement.setAttribute("data-theme", t);
    try { localStorage.setItem("theme", t); } catch (err) {}
    if (btnTheme) btnTheme.textContent = t === "dark" ? "☀️" : "🌙";
  }
  if (btnTheme) {
    setTheme(document.documentElement.getAttribute("data-theme") || "light");
    btnTheme.addEventListener("click", function () {
      setTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");
    });
  }

  // "#k" en la URL → diapositiva k
  var h = parseInt((location.hash || "").replace("#", ""), 10);
  go(isNaN(h) ? 0 : h - 1);
})();
