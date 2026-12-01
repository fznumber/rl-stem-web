/* RL_STEM++ · interacciones del sitio — vanilla JS, sin dependencias */
(function () {
  "use strict";

  /* ---------- tema (claro/oscuro, persistente) ---------- */
  var root = document.documentElement;
  var stored = null;
  try { stored = localStorage.getItem("theme"); } catch (e) {}
  var prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  var theme = stored || (prefersDark ? "dark" : "light");
  root.setAttribute("data-theme", theme);

  function toggleTheme() {
    theme = theme === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", theme);
    try { localStorage.setItem("theme", theme); } catch (e) {}
    var b = document.getElementById("theme-toggle");
    if (b) b.textContent = theme === "dark" ? "☀️" : "🌙";
  }
  var tbtn = document.getElementById("theme-toggle");
  if (tbtn) {
    tbtn.textContent = theme === "dark" ? "☀️" : "🌙";
    tbtn.addEventListener("click", toggleTheme);
  }

  /* ---------- menú móvil ---------- */
  var sidebar = document.querySelector(".sidebar");
  var backdrop = document.querySelector(".sidebar-backdrop");
  function closeNav() {
    if (sidebar) sidebar.classList.remove("open");
    if (backdrop) backdrop.classList.remove("show");
  }
  var ham = document.getElementById("hamburger");
  if (ham && sidebar) {
    ham.addEventListener("click", function () {
      sidebar.classList.toggle("open");
      if (backdrop) backdrop.classList.toggle("show");
    });
    if (backdrop) backdrop.addEventListener("click", closeNav);
    sidebar.addEventListener("click", function (e) {
      if (e.target.tagName === "A") closeNav();
    });
  }

  /* ---------- tablas con scroll horizontal ---------- */
  document.querySelectorAll(".prose table").forEach(function (t) {
    if (t.parentElement.classList.contains("table-wrap")) return;
    var w = document.createElement("div");
    w.className = "table-wrap";
    t.parentNode.insertBefore(w, t);
    w.appendChild(t);
  });

  /* ---------- botón copiar en bloques de código ---------- */
  document.querySelectorAll(".prose pre").forEach(function (pre) {
    var btn = document.createElement("button");
    btn.className = "copy-btn";
    btn.type = "button";
    btn.textContent = "copiar";
    btn.addEventListener("click", function () {
      var code = pre.querySelector("code");
      var text = (code || pre).innerText;
      function done() {
        btn.textContent = "¡copiado!";
        setTimeout(function () { btn.textContent = "copiar"; }, 1400);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, done);
      } else {
        var ta = document.createElement("textarea");
        ta.value = text; document.body.appendChild(ta); ta.select();
        try { document.execCommand("copy"); } catch (e) {}
        document.body.removeChild(ta); done();
      }
    });
    pre.appendChild(btn);
  });

  /* ---------- scrollspy del índice lateral derecho ---------- */
  var tocLinks = Array.prototype.slice.call(document.querySelectorAll(".toc a"));
  if (tocLinks.length && "IntersectionObserver" in window) {
    var byId = {};
    tocLinks.forEach(function (a) { byId[a.getAttribute("href").slice(1)] = a; });
    var current = null;
    var obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          var a = byId[en.target.id];
          if (!a) return;
          if (current) current.classList.remove("active");
          a.classList.add("active");
          current = a;
        }
      });
    }, { rootMargin: "-70px 0px -75% 0px", threshold: 0 });
    Object.keys(byId).forEach(function (id) {
      var el = document.getElementById(id);
      if (el) obs.observe(el);
    });
  }

  /* ---------- buscador (Ctrl/Cmd+K) ---------- */
  var overlay = document.getElementById("search-overlay");
  var input = document.getElementById("search-input");
  var results = document.getElementById("search-results");
  var INDEX = [];

  function openSearch() {
    if (!overlay) return;
    overlay.classList.add("open");
    if (input) { input.value = ""; input.focus(); }
    render("");
    document.body.style.overflow = "hidden";
  }
  function closeSearch() {
    if (!overlay) return;
    overlay.classList.remove("open");
    document.body.style.overflow = "";
  }
  function score(entry, q) {
    var t = entry.title.toLowerCase();
    var b = entry.body.toLowerCase();
    if (t === q) return 1000;
    if (t.indexOf(q) === 0) return 500;
    if (t.indexOf(q) > -1) return 300;
    var heads = (entry.heads || []).join(" ").toLowerCase();
    if (heads.indexOf(q) > -1) return 150;
    var idx = b.indexOf(q);
    if (idx > -1) return 100 - Math.min(idx / 40, 50);
    return -1;
  }
  function snippet(body, q) {
    var i = body.toLowerCase().indexOf(q);
    if (i < 0) return body.slice(0, 120) + "…";
    var s = Math.max(0, i - 45);
    return (s > 0 ? "…" : "") + body.slice(s, i + 75).replace(/\s+/g, " ") + "…";
  }
  function render(q) {
    if (!results) return;
    if (!INDEX.length) {
      results.innerHTML = '<div class="empty">Índice no disponible (abre el sitio desde el servidor local o el disco).</div>';
      return;
    }
    q = q.trim().toLowerCase();
    if (q.length < 2) {
      results.innerHTML = '<div class="empty">Escribe al menos 2 letras para buscar en la documentación…</div>';
      return;
    }
    var hits = INDEX.map(function (e) { return { e: e, s: score(e, q) }; })
      .filter(function (h) { return h.s > 0; })
      .sort(function (a, b) { return b.s - a.s; })
      .slice(0, 10);
    if (!hits.length) {
      results.innerHTML = '<div class="empty">Sin resultados para “' + q.replace(/</g, "&lt;") + '”</div>';
      return;
    }
    results.innerHTML = hits.map(function (h, i) {
      return '<a href="' + h.e.url + '"' + (i === 0 ? ' class="sel"' : '') + '>' +
        '<div class="r-crumb">' + h.e.crumb + '</div>' +
        '<div class="r-title">' + h.e.title + '</div>' +
        '<div class="r-snippet">' + snippet(h.e.body, q) + '</div></a>';
    }).join("");
  }

  if (overlay) {
    overlay.addEventListener("click", function (e) { if (e.target === overlay) closeSearch(); });
    if (input) input.addEventListener("input", function () { render(input.value); });
    var sbtn = document.getElementById("search-button");
    if (sbtn) sbtn.addEventListener("click", openSearch);
    document.addEventListener("keydown", function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openSearch(); }
      if (e.key === "Escape") closeSearch();
      if (e.key === "Enter" && overlay.classList.contains("open")) {
        var sel = results && results.querySelector("a.sel, a");
        if (sel) window.location.href = sel.getAttribute("href");
      }
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && overlay.classList.contains("open")) {
        var links = results ? Array.prototype.slice.call(results.querySelectorAll("a")) : [];
        if (!links.length) return;
        e.preventDefault();
        var cur = links.findIndex(function (a) { return a.classList.contains("sel"); });
        links.forEach(function (a) { a.classList.remove("sel"); });
        var next = e.key === "ArrowDown"
          ? Math.min(cur + 1, links.length - 1)
          : Math.max(cur - 1, 0);
        links[next < 0 ? 0 : next].classList.add("sel");
        links[next < 0 ? 0 : next].scrollIntoView({ block: "nearest" });
      }
    });
    // carga perezosa del índice
    var idxScript = document.createElement("script");
    idxScript.src = (window.__BASE__ || "") + "assets/search-index.js";
    idxScript.onload = function () { if (window.__SEARCH_INDEX__) INDEX = window.__SEARCH_INDEX__; };
    document.head.appendChild(idxScript);
  }
})();
