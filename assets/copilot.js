/* ================================================================
   COPILOTO CONVERSACIONAL
   Servidor: beat_rl_stem/copilot_server.py (Ollama local, modelo configurable)
   ================================================================ */
const esc = s => String(s).replace(/[&<>"]/g, c =>
  ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const CHAT = {on: false, busy: false, model: ""};

function chatLog(kind, html) {
  const d = document.createElement("div");
  d.className = "msg " + kind;
  d.innerHTML = html;
  $("msgs").appendChild(d);
  $("msgs").scrollTop = $("msgs").scrollHeight;
  return d;
}

function chatBusy(on) {
  CHAT.busy = on;
  document.querySelectorAll(".quick button").forEach(b => (b.disabled = on));
  $("csend").disabled = on;
  let sp = document.getElementById("chatBusy");
  if (on && !sp) {
    sp = document.createElement("div");
    sp.className = "busy"; sp.id = "chatBusy";
    sp.innerHTML = '<span class="sp"></span> pensando con ' +
      (CHAT.model || "VLM local") + ' ' +
      ($("cimg").checked
        ? '(~7-12 s: razona sobre el rónchigram antes de decidir)…'
        : '(~3-13 s: sin imagen, más rápido)…');
    $("msgs").appendChild(sp);
  } else if (!on && sp) sp.remove();
  $("msgs").scrollTop = $("msgs").scrollHeight;
}

/* pie del mensaje: los 7 pernos tal como los reporta el twin */
function stateLine(st) {
  if (!st) return "";
  const pernos = KEYS.map(k =>
    `${k} ${st.params[k] >= 0 ? "+" : ""}${Math.round(st.params[k])}`).join("  ");
  const falta = KEYS.filter(k => Math.abs(st.params[k]) >= 50);
  const meta = st.goal ? "<b>META ✓</b>"
    : `<b>${falta.join(", ")}</b> fuera de la banda`;
  const lim = st.over_limit ? ' <span class="bad">⚠ >5000</span>' : "";
  return `<div class="st">t=${st.t} · Σ|v| <b>${fmt(st.total)}</b>/5000 · ` +
    `máx <b>${fmt(st.max)}</b>${lim} · ${meta}<br>${pernos}</div>`;
}

function setConn(on, st) {
  $("conn").classList.toggle("on", on);
  if (on) {
    if (st && st.modelo) CHAT.model = st.modelo;
    const m = st ? ` · ep${st.ep} · t=${st.t} · Σ|v|=${fmt(st.total)}` : "";
    $("connTxt").innerHTML = "copiloto en línea" +
      (st && st.modelo ? ` · <code>${esc(st.modelo)}</code>` : "") + m;
  } else {
    $("connTxt").textContent =
      "sin servidor: la página muestra la traza grabada (ep15)";
  }
}

/* la respuesta del servidor trae la traza completa: la carga y saltamos al final */
function applyServer(d) {
  if (d.traza) loadTrace(d.traza, true);   // también vacío tras un `reset`
  if (d.traza && d.traza.steps && d.traza.steps.length) goto(N - 1);
  if (d.estado) setConn(true, d.estado);
}

async function chatSend(text) {
  if (CHAT.busy || !text.trim()) return;
  chatLog("u", `<span class="who">operador</span>${esc(text)}`);
  chatBusy(true);
  try {
    const r = await fetch("/api/chat", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({mensaje: text, con_imagen: $("cimg").checked}),
    });
    const d = await r.json();
    if (d.error) { chatLog("sys", "⚠ " + esc(d.error)); return; }
    applyServer(d);
    const tool = d.herramienta && d.herramienta !== "responder"
      ? `<span class="tool">${esc(d.herramienta)}</span>` : "";
    chatLog("a", `<span class="who">copiloto · ${d.wall_s}s</span>` +
      `${tool}${esc(d.texto || "")}` + stateLine(d.estado));
  } catch (e) {
    chatLog("sys", "⚠ sin servidor del copiloto. Arráncalo desde " +
      "<code>beat_rl_stem/</code>: <code>OPENAI_BASE_URL=http://localhost:11434/v1 " +
      "OPENAI_API_KEY=ollama ../.venv/bin/python copilot_server.py</code> " +
      "y abre la página en <code>http://127.0.0.1:8766/copilot.html</code>.");
  } finally { chatBusy(false); }
}

/* botones rápidos: sin pasar por el VLM (respuesta instantánea) */
async function chatAction(herramienta, argumentos) {
  if (CHAT.busy) return;
  chatLog("u", `<span class="who">operador</span>` +
    `⌘ ${esc(herramienta)} ${esc(JSON.stringify(argumentos || {}))}`);
  chatBusy(true);
  try {
    const r = await fetch("/api/action", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({herramienta, argumentos: argumentos || {}}),
    });
    const d = await r.json();
    if (d.error) { chatLog("sys", "⚠ " + esc(d.error)); return; }
    applyServer(d);
    const img = d.metadatos && d.metadatos.imagen
      ? `<img src="${d.metadatos.imagen}" alt="rónchigram">` : "";
    chatLog("a", `<span class="who">servidor</span>${img}` +
      `<b>${esc(herramienta)}</b> · ${esc(d.texto || "")}` + stateLine(d.estado));
  } catch (e) {
    chatLog("sys", "⚠ sin servidor del copiloto (copilot_server.py)");
  } finally { chatBusy(false); }
}

$("cin").onsubmit = e => {
  e.preventDefault();
  const v = $("cmsg").value;
  $("cmsg").value = "";
  chatSend(v);
};
$("qState").onclick = () => chatAction("ver_estado");
$("qRun").onclick = () => chatAction("correr_agente", {n: 5});
$("qRun20").onclick = () => chatAction("correr_agente", {n: 20});
$("qFrame").onclick = () => chatAction("ver_ronchigram");
$("qReset").onclick = () => chatAction("reset", {ep: T.ep});

/* sondeo del servidor al cargar la página */
(async function probe() {
  try {
    const r = await fetch("/api/state", {cache: "no-store"});
    if (!r.ok) throw 0;
    const st = await r.json();
    CHAT.on = true;
    setConn(true, st);
    chatLog("sys",
      "Servidor del copiloto en línea. La traza de arriba es la <b>grabada</b> " +
      "(ep15); al actuar desde aquí la página la sustituye por la <b>sesión viva</b>. " +
      "Recuerda: los pernos los da el modelo físico, no se leen de la imagen.");
  } catch {
    setConn(false);
    chatLog("sys",
      "Modo <b>traza grabada</b> (ep15). Para activar el copiloto arranca el " +
      "servidor local: <code>cd beat_rl_stem &amp;&amp; OPENAI_BASE_URL=" +
      "http://localhost:11434/v1 OPENAI_API_KEY=ollama ../.venv/bin/python " +
      "copilot_server.py</code> y abre esta página en " +
      "<code>http://127.0.0.1:8766/copilot.html</code>.");
  }
})();
