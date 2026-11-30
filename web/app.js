/**
 * Conexão & Tradição — aplicação web / PWA
 * Prática Extensionista IV — UNOESC
 *
 * Autenticação: Firebase Authentication (e-mail/senha e Google).
 * Dados: API REST própria (pasta /api deste repositório), publicada na Vercel.
 * Offline: service worker (sw.js) + cache das últimas respostas em localStorage.
 */

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signInWithPopup, GoogleAuthProvider, signOut, updateProfile
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { firebaseConfig, API_BASE_URL } from "./config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

const $ = (sel) => document.querySelector(sel);
const el = (id) => document.getElementById(id);

let currentUser = null;
let perfil = null;

/* ============================================================ utilidades */

const fmtDate = (ms) =>
  new Date(Number(ms)).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });

const fmtMoney = (v) =>
  Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const stars = (n) => {
  const v = Math.round(Number(n) || 0);
  return "★".repeat(v) + "☆".repeat(5 - v);
};

const escape = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function toast(msg, ms = 3200) {
  const t = el("toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add("hidden"), ms);
}

/** Guarda a última resposta boa para a tela funcionar sem internet (offline-first). */
const cache = {
  set(key, data) { try { localStorage.setItem("ct:" + key, JSON.stringify(data)); } catch (_) {} },
  get(key) { try { return JSON.parse(localStorage.getItem("ct:" + key) || "null"); } catch (_) { return null; } },
};

/* ============================================================ API */

async function api(path, { method = "GET", body, auth: needsAuth = false } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (needsAuth) {
    if (!currentUser) throw new Error("Faça login para continuar.");
    headers.Authorization = "Bearer " + (await currentUser.getIdToken());
  }
  const res = await fetch(API_BASE_URL.replace(/\/$/, "") + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Falha na requisição (${res.status}).`);
  return data;
}

/* ============================================================ login */

let authMode = "login";

function setAuthMode(mode) {
  authMode = mode;
  const isRegister = mode === "register";
  el("tab-login").classList.toggle("is-active", !isRegister);
  el("tab-register").classList.toggle("is-active", isRegister);
  el("tab-login").setAttribute("aria-selected", String(!isRegister));
  el("tab-register").setAttribute("aria-selected", String(isRegister));
  el("label-name").classList.toggle("hidden", !isRegister);
  el("label-role").classList.toggle("hidden", !isRegister);
  el("btn-auth").textContent = isRegister ? "Criar conta" : "Entrar";
  el("input-password").autocomplete = isRegister ? "new-password" : "current-password";
  el("auth-error").classList.add("hidden");
}

function authError(err) {
  const map = {
    "auth/invalid-credential": "E-mail ou senha incorretos.",
    "auth/invalid-email": "E-mail inválido.",
    "auth/weak-password": "A senha precisa de pelo menos 6 caracteres.",
    "auth/email-already-in-use": "Já existe uma conta com esse e-mail.",
    "auth/network-request-failed": "Sem conexão com a internet.",
    "auth/popup-closed-by-user": "Janela do Google fechada antes de concluir.",
  };
  const box = el("auth-error");
  box.textContent = map[err?.code] || err?.message || "Não foi possível entrar.";
  box.classList.remove("hidden");
}

el("tab-login").onclick = () => setAuthMode("login");
el("tab-register").onclick = () => setAuthMode("register");

el("form-auth").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = el("input-email").value.trim();
  const senha = el("input-password").value;
  const btn = el("btn-auth");
  btn.disabled = true;
  try {
    if (authMode === "register") {
      const nome = el("input-name").value.trim();
      if (!nome) throw new Error("Informe seu nome.");
      const cred = await createUserWithEmailAndPassword(auth, email, senha);
      await updateProfile(cred.user, { displayName: nome });
    } else {
      await signInWithEmailAndPassword(auth, email, senha);
    }
  } catch (err) {
    authError(err);
  } finally {
    btn.disabled = false;
  }
});

el("btn-google").onclick = async () => {
  try {
    await signInWithPopup(auth, new GoogleAuthProvider());
  } catch (err) {
    authError(err);
  }
};

el("btn-logout").onclick = () => signOut(auth);

/* ============================================================ navegação */

const views = ["eventos", "detalhe", "novo", "perfil"];

function showView(name) {
  views.forEach((v) => el("view-" + v).classList.toggle("hidden", v !== name));
  document.querySelectorAll("[data-nav]").forEach((a) =>
    a.classList.toggle("is-active", a.dataset.nav === name)
  );
  window.scrollTo({ top: 0 });
}

async function router() {
  if (!currentUser) return;
  const hash = location.hash || "#/eventos";
  const [, rota, param] = hash.split("/");

  if (rota === "evento" && param) { showView("detalhe"); return renderDetalhe(param); }
  if (rota === "novo") { showView("novo"); return; }
  if (rota === "perfil") { showView("perfil"); return renderPerfil(); }
  showView("eventos");
  return carregarEventos();
}

window.addEventListener("hashchange", router);

/* ============================================================ lista de eventos */

function cardEvento(ev, agendados) {
  const icone = ev.animal === "PORCO" ? "🐖" : "🐄";
  const marcado = agendados.has(ev.id);
  return `
    <button class="card event-card ${marcado ? "is-scheduled" : ""}" data-id="${escape(ev.id)}">
      <div class="event-top">
        <div class="animal" aria-hidden="true">${icone}</div>
        <div>
          <div class="event-date">${fmtDate(ev.dateMillis)}</div>
          <div class="event-city">${escape(ev.city)}/${escape(ev.state)} · ${ev.animal === "PORCO" ? "Porco" : "Gado"}</div>
        </div>
        ${marcado ? '<span class="badge" style="margin-left:auto">Agendado</span>' : ""}
      </div>
      <div class="event-cuts">${escape(ev.mainCutsSummary || "Cortes a definir")}</div>
      <div class="event-foot">
        <span>${escape(ev.producerName || "Produtor")}</span>
        <span class="stars" title="Avaliação do produtor">${stars(ev.producerRatingAverage)}</span>
      </div>
    </button>`;
}

async function carregarEventos() {
  const alvo = el("lista-eventos");
  const cidade = el("busca-cidade").value.trim();
  const produto = el("busca-produto").value.trim();
  const qs = new URLSearchParams();
  if (cidade) qs.set("city", cidade);
  if (produto) qs.set("product", produto);

  alvo.innerHTML = '<p class="empty">Carregando carneadas…</p>';

  let eventos = [];
  let agendados = new Set();
  try {
    const data = await api("/events" + (qs.toString() ? "?" + qs : ""));
    eventos = data.events || [];
    cache.set("eventos", eventos);
    el("offline").classList.add("hidden");
  } catch (err) {
    eventos = cache.get("eventos") || [];
    if (!eventos.length) {
      alvo.innerHTML = `<p class="empty">Não foi possível carregar as carneadas.<br><small>${escape(err.message)}</small></p>`;
      return;
    }
    el("offline").classList.remove("hidden");
  }

  try {
    const minhas = await api("/me/participations", { auth: true });
    agendados = new Set((minhas.participations || []).filter((p) => p.status === "AGENDADO").map((p) => p.eventId));
    cache.set("agendados", [...agendados]);
  } catch (_) {
    agendados = new Set(cache.get("agendados") || []);
  }

  alvo.innerHTML = eventos.length
    ? eventos.map((ev) => cardEvento(ev, agendados)).join("")
    : '<p class="empty">Nenhuma carneada encontrada com esses filtros.</p>';

  alvo.querySelectorAll(".event-card").forEach((c) => {
    c.onclick = () => { location.hash = "#/evento/" + c.dataset.id; };
  });
}

el("form-busca").addEventListener("submit", (e) => { e.preventDefault(); carregarEventos(); });
el("btn-limpar").onclick = () => {
  el("busca-cidade").value = "";
  el("busca-produto").value = "";
  carregarEventos();
};

/* ============================================================ detalhe do evento */

async function renderDetalhe(id) {
  const alvo = el("view-detalhe");
  alvo.innerHTML = '<p class="empty">Carregando evento…</p>';

  let ev;
  try {
    ev = await api("/events/" + encodeURIComponent(id));
  } catch (err) {
    alvo.innerHTML = `<p class="empty">${escape(err.message)}</p>`;
    return;
  }

  let minha = null;
  try {
    const r = await api("/me/participations", { auth: true });
    minha = (r.participations || []).find((p) => p.eventId === id && p.status !== "CANCELADO") || null;
  } catch (_) {}

  const souProdutor = perfil && perfil.id === ev.producerId;
  const agendado = !!minha && minha.status === "AGENDADO";
  const cortes = ev.cuts || [];

  alvo.innerHTML = `
    <button class="btn btn-ghost btn-sm" id="btn-voltar" type="button">← Voltar</button>
    <div class="page-head" style="margin-top:12px">
      <h2>Carneada de ${ev.animal === "PORCO" ? "porco" : "gado"} — ${fmtDate(ev.dateMillis)}</h2>
      <p class="muted">${escape(ev.city)}/${escape(ev.state)} · Produtor ${escape(ev.producerName || "")}
        <span class="stars">${stars(ev.producerRatingAverage)}</span>
        ${ev.finalized ? '<span class="badge badge-done" style="margin-left:8px">Carneação realizada</span>' : ""}
      </p>
    </div>

    <div class="card">
      <h3 style="margin:0 0 4px">Cortes disponíveis</h3>
      <p class="muted" style="margin:0 0 6px;font-size:.9rem">Marque o que você quer reservar.</p>
      <table class="table">
        <thead><tr><th>Corte</th><th>Preço por kg</th></tr></thead>
        <tbody>
          ${cortes.map((c) => `
            <tr>
              <td><label class="check-row">
                <input type="checkbox" class="corte" value="${escape(c.id)}"
                  ${minha && (minha.selectedCutIds || []).includes(c.id) ? "checked" : ""}
                  ${ev.finalized ? "disabled" : ""}>
                <span>${escape(c.name)}</span>
              </label></td>
              <td>${fmtMoney(c.pricePerKg)}</td>
            </tr>`).join("") || '<tr><td colspan="2" class="muted">Nenhum corte cadastrado.</td></tr>'}
        </tbody>
      </table>

      <div class="actions">
        ${ev.finalized ? "" : agendado
          ? `<button class="btn btn-secondary" disabled>Carneação agendada ✓</button>
             <button class="btn btn-danger" id="btn-cancelar" type="button">Cancelar agendamento</button>`
          : `<button class="btn btn-primary" id="btn-agendar" type="button">Agendar carneação</button>`}
        ${(agendado || souProdutor) && (ev.address || ev.latitude)
          ? `<a class="btn btn-ghost" target="_blank" rel="noopener"
               href="${ev.latitude ? `https://www.google.com/maps/search/?api=1&query=${ev.latitude},${ev.longitude}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent((ev.address || "") + " " + ev.city + " " + ev.state)}`}">
               Ver localização</a>`
          : `<p class="muted" style="font-size:.88rem;margin:0">📍 O endereço exato aparece depois de confirmar a presença.</p>`}
        ${souProdutor && !ev.finalized ? `<button class="btn btn-secondary" id="btn-finalizar" type="button">Finalizar evento</button>` : ""}
      </div>
    </div>`;

  el("btn-voltar").onclick = () => { location.hash = "#/eventos"; };

  const selecionados = () => [...alvo.querySelectorAll(".corte:checked")].map((c) => c.value);

  const btnAgendar = el("btn-agendar");
  if (btnAgendar) btnAgendar.onclick = async () => {
    btnAgendar.disabled = true;
    try {
      await api(`/events/${encodeURIComponent(id)}/participations`, {
        method: "POST", auth: true, body: { selectedCutIds: selecionados() },
      });
      toast("Carneação agendada! O endereço já está liberado.");
      renderDetalhe(id);
    } catch (err) { toast(err.message); btnAgendar.disabled = false; }
  };

  const btnCancelar = el("btn-cancelar");
  if (btnCancelar) btnCancelar.onclick = async () => {
    btnCancelar.disabled = true;
    try {
      await api(`/events/${encodeURIComponent(id)}/participations`, { method: "DELETE", auth: true });
      toast("Agendamento cancelado.");
      renderDetalhe(id);
    } catch (err) { toast(err.message); btnCancelar.disabled = false; }
  };

  const btnFinalizar = el("btn-finalizar");
  if (btnFinalizar) btnFinalizar.onclick = async () => {
    if (!confirm("Finalizar o evento? Isso conclui os agendamentos e não pode ser desfeito.")) return;
    btnFinalizar.disabled = true;
    try {
      await api(`/events/${encodeURIComponent(id)}/finalize`, { method: "POST", auth: true });
      toast("Evento finalizado.");
      renderDetalhe(id);
    } catch (err) { toast(err.message); btnFinalizar.disabled = false; }
  };
}

/* ============================================================ cadastro de evento */

function linhaCorte(nome = "", preco = "") {
  const div = document.createElement("div");
  div.className = "cut-row";
  div.innerHTML = `
    <label class="field"><span>Corte</span><input type="text" class="corte-nome" placeholder="Picanha" value="${escape(nome)}"></label>
    <label class="field"><span>R$ / kg</span><input type="number" class="corte-preco" min="0" step="0.01" placeholder="60" value="${escape(preco)}"></label>
    <button class="btn btn-ghost btn-sm" type="button" title="Remover corte" aria-label="Remover corte">✕</button>`;
  div.querySelector("button").onclick = () => div.remove();
  return div;
}

el("btn-add-corte").onclick = () => el("ev-cortes").appendChild(linhaCorte());

el("form-evento").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button[type="submit"]');
  const cortes = [...document.querySelectorAll(".cut-row")]
    .map((r) => ({
      name: r.querySelector(".corte-nome").value.trim(),
      pricePerKg: Number(r.querySelector(".corte-preco").value || 0),
    }))
    .filter((c) => c.name);

  if (!cortes.length) return toast("Cadastre ao menos um corte.");
  const data = el("ev-data").value;
  if (!data) return toast("Informe a data da carneada.");

  btn.disabled = true;
  try {
    const ev = await api("/events", {
      method: "POST", auth: true,
      body: {
        animal: el("ev-animal").value,
        dateMillis: new Date(data + "T08:00:00").getTime(),
        city: el("ev-cidade").value.trim(),
        state: el("ev-estado").value.trim().toUpperCase(),
        address: el("ev-endereco").value.trim() || null,
        cuts: cortes,
      },
    });
    toast("Carneada publicada!");
    e.target.reset();
    el("ev-cortes").innerHTML = "";
    el("ev-cortes").appendChild(linhaCorte());
    location.hash = "#/evento/" + ev.id;
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
});

/* ============================================================ perfil */

async function renderPerfil() {
  const alvo = el("view-perfil");
  alvo.innerHTML = '<p class="empty">Carregando perfil…</p>';

  let dados = perfil;
  let participacoes = [];
  try {
    dados = await api("/me", { auth: true });
    perfil = dados;
    cache.set("perfil", dados);
    const r = await api("/me/participations", { auth: true });
    participacoes = r.participations || [];
    cache.set("participacoes", participacoes);
  } catch (_) {
    dados = dados || cache.get("perfil");
    participacoes = cache.get("participacoes") || [];
  }
  if (!dados) { alvo.innerHTML = '<p class="empty">Não foi possível carregar o perfil.</p>'; return; }

  const proximas = participacoes.filter((p) => p.status === "AGENDADO");
  const historico = participacoes.filter((p) => p.status === "CONCLUIDO");

  const item = (p) => `
    <div class="list-item">
      <div>
        <strong>${p.event ? fmtDate(p.event.dateMillis) : "Evento"}</strong>
        <div class="muted" style="font-size:.9rem">
          ${p.event ? escape(p.event.city + "/" + p.event.state) : ""}
          ${(p.cutNames || []).length ? " · " + escape(p.cutNames.join(", ")) : ""}
        </div>
      </div>
      <a class="btn btn-ghost btn-sm" href="#/evento/${escape(p.eventId)}">Abrir</a>
    </div>`;

  alvo.innerHTML = `
    <div class="page-head"><h2>Meu perfil</h2></div>
    <div class="card">
      <h3 style="margin:0">${escape(dados.name || currentUser.displayName || "Usuário")}</h3>
      <p class="muted" style="margin:2px 0 8px">${escape(dados.email || currentUser.email || "")}</p>
      <p style="margin:0">
        <span class="badge ${dados.role === "PRODUTOR" ? "" : "badge-done"}">${dados.role === "PRODUTOR" ? "Produtor rural" : "Comprador"}</span>
        <span class="stars" style="margin-left:8px">${stars(dados.ratingAverage)}</span>
        <span class="muted" style="font-size:.9rem">${Number(dados.ratingAverage || 0).toFixed(1)} (${dados.ratingCount || 0} avaliações)</span>
      </p>
    </div>

    <div class="card" style="margin-top:14px">
      <h3 style="margin:0 0 6px">Minhas próximas carneadas</h3>
      ${proximas.length ? proximas.map(item).join("") : '<p class="muted" style="margin:0">Você ainda não agendou nenhuma carneada.</p>'}
    </div>

    <div class="card" style="margin-top:14px">
      <h3 style="margin:0 0 6px">Histórico de participações</h3>
      ${historico.length ? historico.map(item).join("") : '<p class="muted" style="margin:0">Nenhuma carneada concluída ainda.</p>'}
    </div>`;
}

/* ============================================================ sessão */

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  el("splash").classList.add("hidden");
  el("view-auth").classList.toggle("hidden", !!user);
  el("app").classList.toggle("hidden", !user);

  if (!user) { perfil = null; return; }

  try { perfil = await api("/me", { auth: true }); cache.set("perfil", perfil); }
  catch (_) { perfil = cache.get("perfil"); }

  if (!location.hash) location.hash = "#/eventos";
  router();
});

/* ============================================================ PWA */

window.addEventListener("online", () => { el("offline").classList.add("hidden"); router(); });
window.addEventListener("offline", () => el("offline").classList.remove("hidden"));

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch((err) => console.warn("SW não registrado:", err));
  });
}

// Estado inicial do formulário de cadastro de evento.
el("ev-cortes").appendChild(linhaCorte());
setAuthMode("login");
