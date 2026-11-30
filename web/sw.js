/**
 * Service worker — Conexão & Tradição (PWA)
 *
 * Estratégias:
 *  - Arquivos do app (HTML, CSS, JS, ícones): cache-first, para abrir instantâneo e funcionar offline.
 *  - Chamadas à API: network-first com cópia no cache; sem internet, devolve a última resposta salva.
 *  - Navegação: cai no index.html quando offline (aplicação de página única).
 *
 * Ao publicar uma nova versão dos arquivos, basta mudar VERSION: o activate
 * apaga os caches antigos e todos os aparelhos passam a baixar os arquivos novos.
 * Os arquivos do install são buscados com cache "reload" para nunca pegarem
 * uma cópia velha do cache HTTP do navegador.
 */

const VERSION = "ct-v3";
const SHELL_CACHE = VERSION + "-shell";
const DATA_CACHE = VERSION + "-dados";

const SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./config.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL.map((u) => new Request(u, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // Autenticação do Firebase nunca é cacheada.
  if (/googleapis\.com|firebaseapp\.com|gstatic\.com\/firebasejs/.test(url.hostname + url.pathname)) return;

  // Navegação: tenta a rede, cai no index.html salvo.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(() => caches.match("./index.html", { ignoreSearch: true }))
    );
    return;
  }

  // API: rede primeiro, cache como reserva.
  if (url.pathname.startsWith("/events") || url.pathname.startsWith("/me") || url.pathname.startsWith("/users")) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(DATA_CACHE).then((c) => c.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Arquivos do app: cache primeiro.
  event.respondWith(
    caches.match(req).then((hit) =>
      hit || fetch(req).then((res) => {
        if (res.ok && url.origin === self.location.origin) {
          const copy = res.clone();
          caches.open(SHELL_CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
    )
  );
});
