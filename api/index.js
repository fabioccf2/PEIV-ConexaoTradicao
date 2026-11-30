/**
 * API REST — Conexão & Tradição
 * Prática Extensionista IV — UNOESC
 *
 * Expõe os dados do Cloud Firestore (os mesmos consumidos pelo aplicativo Android)
 * para a aplicação web/PWA. Autenticação por token do Firebase Authentication.
 *
 * Hospedagem: Vercel (Node.js serverless).
 */

const express = require("express");
const cors = require("cors");
const admin = require("firebase-admin");

// ---------------------------------------------------------------- Firebase
let firebaseReady = false;
let firebaseError = null;

function initFirebase() {
  if (admin.apps.length) return;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error("Variável de ambiente FIREBASE_SERVICE_ACCOUNT não configurada.");
  const credentials = JSON.parse(raw);
  // A chave privada pode vir com \n escapado quando colada em variável de ambiente.
  if (credentials.private_key) {
    credentials.private_key = credentials.private_key.replace(/\\n/g, "\n");
  }
  admin.initializeApp({ credential: admin.credential.cert(credentials) });
}

try {
  initFirebase();
  firebaseReady = true;
} catch (err) {
  firebaseError = err.message;
}

const db = () => admin.firestore();

const COLLECTIONS = {
  users: "users",
  events: "events",
  cuts: "cuts",
  participations: "participations",
  ratings: "ratings",
};

// ---------------------------------------------------------------- App
const app = express();
app.use(cors());
app.use(express.json({ limit: "5mb" }));

const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function requireFirebase(req, res, next) {
  if (!firebaseReady) {
    return res.status(503).json({
      error: "Credenciais do Firebase não configuradas no servidor.",
      detail: firebaseError,
    });
  }
  next();
}

/** Autenticação: Authorization: Bearer <ID token do Firebase Authentication>. */
const requireAuth = asyncRoute(async (req, res, next) => {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : null;
  if (!token) {
    return res.status(401).json({ error: "Token de autenticação ausente." });
  }
  try {
    req.user = await admin.auth().verifyIdToken(token);
    next();
  } catch (err) {
    res.status(401).json({ error: "Token inválido ou expirado." });
  }
});

const newId = () => db().collection("_ids").doc().id;

async function loadCuts(eventId) {
  const snap = await db()
    .collection(COLLECTIONS.events)
    .doc(eventId)
    .collection(COLLECTIONS.cuts)
    .get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// ---------------------------------------------------------------- Raiz / saúde
app.get("/", (req, res) => {
  res.json({
    name: "API Conexão & Tradição",
    description:
      "API REST da Prática Extensionista IV — eventos de carneamento comunitário, agendamentos e avaliações.",
    version: "1.0.0",
    endpoints: [
      "GET    /health",
      "GET    /events?city=&product=&includeFinalized=",
      "GET    /events/:id",
      "POST   /events                      (autenticado)",
      "DELETE /events/:id                  (autenticado — produtor dono)",
      "POST   /events/:id/finalize         (autenticado — produtor dono)",
      "GET    /events/:id/participations   (autenticado — produtor dono)",
      "POST   /events/:id/participations   (autenticado)",
      "DELETE /events/:id/participations   (autenticado)",
      "POST   /events/:id/ratings          (autenticado)",
      "GET    /me                          (autenticado)",
      "GET    /me/participations           (autenticado)",
      "GET    /users/:id",
    ],
  });
});

app.get("/health", (req, res) => {
  res.json({
    status: firebaseReady ? "ok" : "sem credenciais",
    firebase: firebaseReady,
    timestamp: new Date().toISOString(),
  });
});

// ---------------------------------------------------------------- Eventos
/** RF03/RF04 — lista de eventos, com busca por cidade e por corte/produto. */
app.get(
  "/events",
  requireFirebase,
  asyncRoute(async (req, res) => {
    const { city, product, includeFinalized } = req.query;
    const snap = await db().collection(COLLECTIONS.events).get();

    let events = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

    if (includeFinalized !== "true") {
      events = events.filter((e) => !e.finalized);
    }
    if (city) {
      const term = String(city).toLowerCase();
      events = events.filter((e) =>
        `${e.city || ""} ${e.state || ""}`.toLowerCase().includes(term)
      );
    }
    if (product) {
      const term = String(product).toLowerCase();
      events = events.filter((e) => (e.mainCutsSummary || "").toLowerCase().includes(term));
    }

    events.sort((a, b) => (a.dateMillis || 0) - (b.dateMillis || 0));
    // A listagem não devolve as fotos em Base64 (payload grande e inútil no card).
    events = events.map(({ photoBase64List, ...rest }) => rest);

    res.json({ count: events.length, events });
  })
);

/** RF06 — detalhe do evento, com os cortes e preços. */
app.get(
  "/events/:id",
  requireFirebase,
  asyncRoute(async (req, res) => {
    const doc = await db().collection(COLLECTIONS.events).doc(req.params.id).get();
    if (!doc.exists) return res.status(404).json({ error: "Evento não encontrado." });
    const cuts = await loadCuts(doc.id);
    res.json({ id: doc.id, ...doc.data(), cuts });
  })
);

/** RF05 — cadastro de evento pelo produtor. */
app.post(
  "/events",
  requireFirebase,
  requireAuth,
  asyncRoute(async (req, res) => {
    const { animal, dateMillis, city, state, address, latitude, longitude, cuts } = req.body || {};

    if (!city || !state || !dateMillis) {
      return res.status(400).json({ error: "Campos obrigatórios: city, state e dateMillis." });
    }
    if (!Array.isArray(cuts) || cuts.length === 0) {
      return res.status(400).json({ error: "Informe ao menos um corte em 'cuts'." });
    }
    if (animal && !["GADO", "PORCO"].includes(animal)) {
      return res.status(400).json({ error: "animal deve ser GADO ou PORCO." });
    }

    const producer = await db().collection(COLLECTIONS.users).doc(req.user.uid).get();
    const producerData = producer.exists ? producer.data() : {};

    const eventId = newId();
    const event = {
      id: eventId,
      producerId: req.user.uid,
      producerName: producerData.name || req.user.name || "Produtor",
      producerRatingAverage: producerData.ratingAverage || 0,
      animal: animal || "GADO",
      dateMillis: Number(dateMillis),
      city: String(city),
      state: String(state),
      address: address || null,
      latitude: latitude != null ? Number(latitude) : null,
      longitude: longitude != null ? Number(longitude) : null,
      mainCutsSummary: cuts
        .map((c) => c.name)
        .filter(Boolean)
        .join(", "),
      photoUrl: null,
      exactLocationRevealed: false,
      finalized: false,
      photoBase64List: [],
    };

    const batch = db().batch();
    batch.set(db().collection(COLLECTIONS.events).doc(eventId), event);
    const savedCuts = cuts.map((c) => {
      const cutId = newId();
      const cut = {
        id: cutId,
        eventId,
        name: String(c.name || ""),
        pricePerKg: Number(c.pricePerKg || 0),
      };
      batch.set(
        db().collection(COLLECTIONS.events).doc(eventId).collection(COLLECTIONS.cuts).doc(cutId),
        cut
      );
      return cut;
    });
    await batch.commit();

    res.status(201).json({ ...event, cuts: savedCuts });
  })
);

/** Exclusão do evento pelo produtor dono. */
app.delete(
  "/events/:id",
  requireFirebase,
  requireAuth,
  asyncRoute(async (req, res) => {
    const ref = db().collection(COLLECTIONS.events).doc(req.params.id);
    const doc = await ref.get();
    if (!doc.exists) return res.status(404).json({ error: "Evento não encontrado." });
    if (doc.data().producerId !== req.user.uid) {
      return res.status(403).json({ error: "Apenas o produtor que criou o evento pode excluí-lo." });
    }

    const batch = db().batch();
    const cuts = await ref.collection(COLLECTIONS.cuts).get();
    cuts.docs.forEach((c) => batch.delete(c.ref));
    const parts = await db()
      .collection(COLLECTIONS.participations)
      .where("eventId", "==", req.params.id)
      .get();
    parts.docs.forEach((p) => batch.delete(p.ref));
    batch.delete(ref);
    await batch.commit();

    res.json({ deleted: true, id: req.params.id });
  })
);

/** RF10 — produtor finaliza o evento; as participações agendadas viram CONCLUIDO. */
app.post(
  "/events/:id/finalize",
  requireFirebase,
  requireAuth,
  asyncRoute(async (req, res) => {
    const ref = db().collection(COLLECTIONS.events).doc(req.params.id);
    const doc = await ref.get();
    if (!doc.exists) return res.status(404).json({ error: "Evento não encontrado." });
    if (doc.data().producerId !== req.user.uid) {
      return res.status(403).json({ error: "Apenas o produtor dono pode finalizar o evento." });
    }

    const parts = await db()
      .collection(COLLECTIONS.participations)
      .where("eventId", "==", req.params.id)
      .get();

    const batch = db().batch();
    batch.update(ref, { finalized: true });
    parts.docs
      .filter((p) => p.data().status === "AGENDADO")
      .forEach((p) => batch.update(p.ref, { status: "CONCLUIDO" }));
    await batch.commit();

    res.json({ finalized: true, participationsConcluded: parts.size });
  })
);

// ---------------------------------------------------------------- Participações
/** RF07 — agendar carneação (reserva dos cortes escolhidos). */
app.post(
  "/events/:id/participations",
  requireFirebase,
  requireAuth,
  asyncRoute(async (req, res) => {
    const eventDoc = await db().collection(COLLECTIONS.events).doc(req.params.id).get();
    if (!eventDoc.exists) return res.status(404).json({ error: "Evento não encontrado." });
    if (eventDoc.data().finalized) {
      return res.status(409).json({ error: "Este evento já foi realizado." });
    }

    const existing = await db()
      .collection(COLLECTIONS.participations)
      .where("eventId", "==", req.params.id)
      .where("userId", "==", req.user.uid)
      .get();
    const active = existing.docs.find((d) => d.data().status === "AGENDADO");
    if (active) {
      return res.status(409).json({
        error: "Você já tem uma carneação agendada neste evento.",
        participation: { id: active.id, ...active.data() },
      });
    }

    const participation = {
      id: newId(),
      eventId: req.params.id,
      userId: req.user.uid,
      selectedCutIds: Array.isArray(req.body?.selectedCutIds) ? req.body.selectedCutIds : [],
      status: "AGENDADO",
      scheduledAtMillis: Date.now(),
      alreadyRated: false,
      producerRated: false,
    };
    await db().collection(COLLECTIONS.participations).doc(participation.id).set(participation);

    res.status(201).json(participation);
  })
);

/** Cancelamento do próprio agendamento. */
app.delete(
  "/events/:id/participations",
  requireFirebase,
  requireAuth,
  asyncRoute(async (req, res) => {
    const snap = await db()
      .collection(COLLECTIONS.participations)
      .where("eventId", "==", req.params.id)
      .where("userId", "==", req.user.uid)
      .get();
    if (snap.empty) return res.status(404).json({ error: "Agendamento não encontrado." });

    const batch = db().batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();

    res.json({ canceled: true, removed: snap.size });
  })
);

/** Lista de compradores inscritos — visível ao produtor dono do evento. */
app.get(
  "/events/:id/participations",
  requireFirebase,
  requireAuth,
  asyncRoute(async (req, res) => {
    const eventDoc = await db().collection(COLLECTIONS.events).doc(req.params.id).get();
    if (!eventDoc.exists) return res.status(404).json({ error: "Evento não encontrado." });
    if (eventDoc.data().producerId !== req.user.uid) {
      return res.status(403).json({ error: "Apenas o produtor dono pode ver os participantes." });
    }

    const snap = await db()
      .collection(COLLECTIONS.participations)
      .where("eventId", "==", req.params.id)
      .get();

    const participations = await Promise.all(
      snap.docs.map(async (d) => {
        const data = d.data();
        const user = await db().collection(COLLECTIONS.users).doc(data.userId).get();
        return { ...data, userName: user.exists ? user.data().name : "Usuário" };
      })
    );

    res.json({ count: participations.length, participations });
  })
);

// ---------------------------------------------------------------- Avaliações
/** RF10 — avaliação em estrelas (comprador→produtor ou produtor→comprador). */
app.post(
  "/events/:id/ratings",
  requireFirebase,
  requireAuth,
  asyncRoute(async (req, res) => {
    const { targetUserId, stars, comment } = req.body || {};
    const value = Number(stars);
    if (!targetUserId) return res.status(400).json({ error: "Informe targetUserId." });
    if (!Number.isFinite(value) || value < 1 || value > 5) {
      return res.status(400).json({ error: "stars deve ser um número de 1 a 5." });
    }
    if (targetUserId === req.user.uid) {
      return res.status(400).json({ error: "Não é possível avaliar a si mesmo." });
    }

    const eventDoc = await db().collection(COLLECTIONS.events).doc(req.params.id).get();
    if (!eventDoc.exists) return res.status(404).json({ error: "Evento não encontrado." });
    if (!eventDoc.data().finalized) {
      return res.status(409).json({ error: "O evento ainda não foi finalizado pelo produtor." });
    }

    const rating = {
      id: newId(),
      eventId: req.params.id,
      raterUserId: req.user.uid,
      targetUserId,
      stars: value,
      comment: comment || null,
      createdAtMillis: Date.now(),
    };
    await db().collection(COLLECTIONS.ratings).doc(rating.id).set(rating);

    // Recalcula a média do avaliado (mesma fórmula incremental usada no app Android).
    const targetRef = db().collection(COLLECTIONS.users).doc(targetUserId);
    const target = await targetRef.get();
    if (target.exists) {
      const data = target.data();
      const count = (data.ratingCount || 0) + 1;
      const average = ((data.ratingAverage || 0) * (count - 1) + value) / count;
      await targetRef.update({ ratingCount: count, ratingAverage: average });

      // Mantém a nota do produtor atualizada nos cards de evento.
      const produced = await db()
        .collection(COLLECTIONS.events)
        .where("producerId", "==", targetUserId)
        .get();
      if (!produced.empty) {
        const batch = db().batch();
        produced.docs.forEach((d) => batch.update(d.ref, { producerRatingAverage: average }));
        await batch.commit();
      }
    }

    res.status(201).json(rating);
  })
);

// ---------------------------------------------------------------- Usuários
/** RF02 — perfil do usuário logado. */
app.get(
  "/me",
  requireFirebase,
  requireAuth,
  asyncRoute(async (req, res) => {
    const doc = await db().collection(COLLECTIONS.users).doc(req.user.uid).get();
    if (!doc.exists) {
      return res.json({
        id: req.user.uid,
        name: req.user.name || "",
        email: req.user.email || "",
        role: "COMPRADOR",
        ratingAverage: 0,
        ratingCount: 0,
        novo: true,
      });
    }
    res.json({ id: doc.id, ...doc.data() });
  })
);

/** RF02 — histórico de participações do usuário logado, com o evento já resolvido. */
app.get(
  "/me/participations",
  requireFirebase,
  requireAuth,
  asyncRoute(async (req, res) => {
    const snap = await db()
      .collection(COLLECTIONS.participations)
      .where("userId", "==", req.user.uid)
      .get();

    const participations = await Promise.all(
      snap.docs.map(async (d) => {
        const data = d.data();
        const eventDoc = await db().collection(COLLECTIONS.events).doc(data.eventId).get();
        const event = eventDoc.exists ? eventDoc.data() : null;
        let cutNames = [];
        if (event && Array.isArray(data.selectedCutIds) && data.selectedCutIds.length) {
          const cuts = await loadCuts(data.eventId);
          cutNames = cuts.filter((c) => data.selectedCutIds.includes(c.id)).map((c) => c.name);
        }
        return {
          ...data,
          cutNames,
          event: event ? { ...event, photoBase64List: undefined } : null,
        };
      })
    );

    participations.sort((a, b) => (b.scheduledAtMillis || 0) - (a.scheduledAtMillis || 0));
    res.json({ count: participations.length, participations });
  })
);

/** Perfil público de um usuário (nome e reputação). */
app.get(
  "/users/:id",
  requireFirebase,
  asyncRoute(async (req, res) => {
    const doc = await db().collection(COLLECTIONS.users).doc(req.params.id).get();
    if (!doc.exists) return res.status(404).json({ error: "Usuário não encontrado." });
    const { name, photoUrl, role, ratingAverage, ratingCount } = doc.data();
    res.json({ id: doc.id, name, photoUrl, role, ratingAverage, ratingCount });
  })
);

// ---------------------------------------------------------------- Erros
app.use((req, res) => res.status(404).json({ error: "Rota não encontrada.", path: req.path }));

app.use((err, req, res, next) => {
  console.error("[API]", err);
  res.status(500).json({ error: "Erro interno na API.", detail: err.message });
});

// Execução local: node index.js
if (require.main === module) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`API ouvindo em http://localhost:${port}`));
}

module.exports = app;
