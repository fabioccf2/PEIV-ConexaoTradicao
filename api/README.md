# API — Conexão & Tradição

API REST que expõe os dados da solução (eventos de carneamento, agendamentos, avaliações e perfis) para a aplicação web/PWA. É a mesma base de dados consumida pelo aplicativo Android: **Cloud Firestore**, no projeto Firebase `conexao-e-tradicao`.

- **Tecnologia:** Node.js 18+, Express 4 e Firebase Admin SDK
- **Hospedagem:** Vercel (funções serverless), com deploy automático a cada push na branch `main`
- **Autenticação:** token (ID token) do Firebase Authentication, enviado no cabeçalho `Authorization: Bearer <token>`
- **URL de produção:** `https://<seu-projeto>.vercel.app`

## Endpoints

| Método | Rota | Autenticação | Descrição | RF |
|---|---|---|---|---|
| GET | `/` | não | Informações da API e lista de rotas | — |
| GET | `/health` | não | Verificação de disponibilidade | — |
| GET | `/events` | não | Lista os eventos. Filtros: `?city=`, `?product=`, `?includeFinalized=true` | RF03, RF04 |
| GET | `/events/:id` | não | Detalhe do evento com os cortes e preços por kg | RF06 |
| POST | `/events` | sim | Cadastra um evento de carneamento | RF05 |
| DELETE | `/events/:id` | sim (produtor dono) | Exclui o evento, seus cortes e agendamentos | — |
| POST | `/events/:id/finalize` | sim (produtor dono) | Marca o evento como realizado e conclui os agendamentos | RF10 |
| GET | `/events/:id/participations` | sim (produtor dono) | Lista os compradores inscritos | RF10 |
| POST | `/events/:id/participations` | sim | Agenda a carneação e reserva os cortes escolhidos | RF07 |
| DELETE | `/events/:id/participations` | sim | Cancela o próprio agendamento | RF07 |
| POST | `/events/:id/ratings` | sim | Avalia em estrelas e recalcula a média do avaliado | RF10 |
| GET | `/me` | sim | Perfil do usuário autenticado | RF02 |
| GET | `/me/participations` | sim | Histórico de participações, com evento e cortes resolvidos | RF02 |
| GET | `/users/:id` | não | Perfil público (nome e reputação) | RF02 |

### Exemplos

```bash
# Lista pública de eventos
curl https://<seu-projeto>.vercel.app/events

# Busca por cidade
curl "https://<seu-projeto>.vercel.app/events?city=Ipumirim"

# Agendamento (requer token do Firebase Authentication)
curl -X POST https://<seu-projeto>.vercel.app/events/ID_DO_EVENTO/participations \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"selectedCutIds":["id-corte-1","id-corte-2"]}'
```

### Cadastro de evento (corpo da requisição)

```json
{
  "animal": "PORCO",
  "dateMillis": 1765065600000,
  "city": "Ipumirim",
  "state": "SC",
  "address": "Linha Boa Vista, s/n",
  "latitude": -27.0,
  "longitude": -52.1,
  "cuts": [
    { "name": "Picanha", "pricePerKg": 60 },
    { "name": "Costela Ripa", "pricePerKg": 20 }
  ]
}
```

## Códigos de resposta

| Código | Significado |
|---|---|
| 200 / 201 | Sucesso |
| 400 | Dados inválidos no corpo da requisição |
| 401 | Token ausente, inválido ou expirado |
| 403 | Usuário autenticado sem permissão sobre o recurso |
| 404 | Recurso não encontrado |
| 409 | Conflito (evento já finalizado, agendamento duplicado) |
| 503 | Credenciais do Firebase não configuradas no servidor |

## Variáveis de ambiente

| Variável | Conteúdo |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | JSON da chave de conta de serviço do Firebase, em uma única linha |

No Vercel, a variável é cadastrada em **Settings → Environment Variables**; o arquivo da chave nunca é versionado no Git (ver `.gitignore`).

## Execução local

```bash
cd api
npm install
# PowerShell (Windows):
$env:FIREBASE_SERVICE_ACCOUNT = Get-Content serviceAccount.json -Raw
npm start
# http://localhost:3000/health
```

## Modelo de dados (Cloud Firestore)

| Coleção | Campos principais |
|---|---|
| `users/{uid}` | name, email, photoUrl, role, ratingAverage, ratingCount |
| `events/{id}` | producerId, producerName, producerRatingAverage, animal, dateMillis, city, state, address, latitude, longitude, mainCutsSummary, finalized, photoBase64List |
| `events/{id}/cuts/{id}` | name, pricePerKg |
| `participations/{id}` | eventId, userId, selectedCutIds, status, scheduledAtMillis, alreadyRated, producerRated |
| `ratings/{id}` | eventId, raterUserId, targetUserId, stars, comment, createdAtMillis |

Os nomes de campos e os valores dos enums (`GADO`/`PORCO`, `AGENDADO`/`CONCLUIDO`/`CANCELADO`) são idênticos aos usados pelo aplicativo Android, de modo que web e app operam sobre os mesmos documentos.
