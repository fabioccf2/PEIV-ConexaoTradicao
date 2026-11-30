# Configuração da infraestrutura — Entrega 2

**Projeto:** Conexão & Tradição
**Componente curricular:** Prática Extensionista IV — UNOESC
**Autores:** Ana Paula Hilgert Boff, Fábio Czechwoski Costa, Guilherme Gonsalves dos Santos, Jonas Cervelin Minati

Este documento descreve a infraestrutura em que a solução está publicada: quais serviços
foram contratados, como cada um está configurado, como o código chega até eles e por que
essa combinação foi escolhida em vez de um servidor próprio (*self-host*).

---

## 1. Visão geral da topologia

A solução é composta por quatro frentes publicadas em nuvem, todas alimentadas pela
**mesma base de dados**:

| # | Componente | Tecnologia | Onde está publicado |
|---|---|---|---|
| 1 | Aplicativo mobile nativo | Android / Kotlin | Firebase App Distribution (grupo `piloto-produtores`) |
| 2 | Aplicação web responsiva | HTML, CSS e JavaScript (ES Modules) | Firebase Hosting — `https://conexao-e-tradicao.web.app` |
| 3 | Versão mobile instalável (PWA) | Manifesto + *service worker* sobre a mesma aplicação web | Firebase Hosting (mesmo endereço) |
| 4 | API REST | Node.js + Express + firebase-admin | Vercel (*serverless functions*) |

```
            ┌──────────────────────┐        ┌──────────────────────┐
            │  App Android (APK)   │        │  Navegador / PWA     │
            │  Kotlin + Room       │        │  celular ou desktop  │
            └──────────┬───────────┘        └──────────┬───────────┘
                       │  SDK Firebase                 │  HTTPS + Bearer <idToken>
                       │                               ▼
                       │                   ┌──────────────────────────┐
                       │                   │  Firebase Hosting (CDN)  │
                       │                   │  arquivos estáticos      │
                       │                   └──────────┬───────────────┘
                       │                              │  fetch()
                       │                              ▼
                       │                   ┌──────────────────────────┐
                       │                   │  API REST — Vercel       │
                       │                   │  Express + firebase-admin│
                       │                   └──────────┬───────────────┘
                       │                              │  Admin SDK
                       ▼                              ▼
            ┌───────────────────────────────────────────────────────┐
            │                   Google Cloud / Firebase             │
            │  Authentication  ·  Cloud Firestore  ·  Cloud Messaging│
            │              projeto: conexao-e-tradicao              │
            └───────────────────────────────────────────────────────┘
```

O ponto central do desenho é que **o app Android e a aplicação web compartilham o mesmo
banco**: as coleções, os campos e os valores de *enum* do Cloud Firestore são idênticos nos
dois clientes. Um evento de carneamento cadastrado no celular aparece na web no mesmo
instante, e vice-versa.

---

## 2. Camada de dados e identidade — Firebase (Google Cloud)

**Projeto:** `conexao-e-tradicao` · **Região dos dados:** `southamerica-east1` (São Paulo)

### 2.1 Serviços ativados

| Serviço | Para que serve na solução | Configuração aplicada |
|---|---|---|
| **Authentication** | Login do produtor e do consumidor | Provedores habilitados: *E-mail/senha* e *Google*. Domínios autorizados: `conexao-e-tradicao.web.app`, `conexao-e-tradicao.firebaseapp.com`, `localhost` e o domínio da API na Vercel |
| **Cloud Firestore** | Banco de dados dos eventos, participações e avaliações | Modo nativo, regras de segurança por usuário autenticado; índices compostos para a busca por cidade e por corte |
| **Cloud Messaging (FCM)** | Avisos de nova carneada na região e de confirmação de reserva | Chave de servidor usada apenas pelo app Android |
| **Hosting** | Publicação da aplicação web / PWA | Detalhado no item 3 |
| **App Distribution** | Distribuição do APK ao grupo de teste | Grupo `piloto-produtores` |

### 2.2 Coleções do Firestore

| Coleção | Conteúdo |
|---|---|
| `users` | Perfil, tipo (produtor/consumidor), cidade e reputação |
| `events` | Carneadas: data, local, animal, situação; subcoleção `cuts` com os cortes e o preço por kg |
| `participations` | Reservas de corte feitas pelos consumidores |
| `ratings` | Avaliações após o evento ser finalizado |

### 2.3 Credenciais e segredos

Nenhuma credencial fica no repositório. Foram gerados dois tipos de credencial, com papéis
bem distintos:

- **Chave pública do app web** (`apiKey`, `authDomain`, `projectId`…): vive em `web/config.js`.
  É pública por natureza — o próprio Firebase a expõe no navegador; quem protege os dados
  são as regras de segurança do Firestore, não essa chave.
- **Conta de serviço** (*service account*, arquivo JSON do Admin SDK): usada pela API e pelo
  deploy automático. **Nunca** é versionada. Fica armazenada em dois cofres:
  - variável de ambiente `FIREBASE_SERVICE_ACCOUNT` no projeto da Vercel;
  - *secret* `FIREBASE_SERVICE_ACCOUNT` no repositório do GitHub (Settings → Secrets and
    variables → Actions), consumido pelo workflow de publicação.

---

## 3. Camada de apresentação — Firebase Hosting

A aplicação web e a PWA são arquivos estáticos servidos pela CDN global do Firebase
Hosting, com HTTPS e certificado automáticos.

### 3.1 `firebase.json`

```json
{
  "hosting": {
    "public": "web",
    "ignore": ["firebase.json", "**/.*", "**/node_modules/**"],
    "rewrites": [{ "source": "**", "destination": "/index.html" }],
    "headers": [
      { "source": "/sw.js",
        "headers": [{ "key": "Cache-Control", "value": "no-cache" }] },
      { "source": "/manifest.webmanifest",
        "headers": [{ "key": "Content-Type", "value": "application/manifest+json" }] },
      { "source": "**/*.@(png|jpg|jpeg|svg|webp)",
        "headers": [{ "key": "Cache-Control", "value": "public, max-age=604800" }] }
    ]
  }
}
```

Três decisões de configuração merecem explicação:

1. **`rewrites` para `/index.html`** — a aplicação é uma *single page application* com rotas
   em *hash* (`#/eventos`, `#/evento/:id`). O *rewrite* garante que qualquer endereço
   digitado direto, ou aberto a partir de um atalho da PWA, devolva a aplicação em vez de
   um erro 404.
2. **`sw.js` com `Cache-Control: no-cache`** — o *service worker* é o arquivo que decide o
   que fica em cache. Se ele mesmo fosse cacheado, uma versão antiga continuaria no ar
   depois do deploy. Com `no-cache`, o navegador sempre verifica se há um *service worker*
   novo e atualiza o restante.
3. **Ícones com cache de 7 dias** — os ícones da PWA praticamente não mudam; o cache longo
   economiza banda no celular do usuário.

### 3.2 `.firebaserc`

```json
{ "projects": { "default": "conexao-e-tradicao" } }
```

### 3.3 Recursos de PWA hospedados

| Arquivo | Papel na infraestrutura |
|---|---|
| `web/manifest.webmanifest` | Nome, ícones (inclusive *maskable*), cor de tema, `display: standalone` e atalhos — é o que permite instalar na tela inicial |
| `web/sw.js` | *Service worker*: cache dos arquivos do app (*cache-first*) e das respostas da API (*network-first* com retorno ao cache), além do retorno ao `index.html` quando offline |
| `web/icons/` | Ícones 192, 512, *maskable* 512, *apple-touch* e *favicon* |

---

## 4. Camada de aplicação — API REST na Vercel

A API foi publicada na Vercel em formato *serverless*: não existe servidor ligado
permanentemente; cada requisição levanta uma função, responde e encerra.

### 4.1 Configuração do projeto na Vercel

| Item | Valor |
|---|---|
| Repositório conectado | `fabioccf2/PEIV-ConexaoTradicao` (GitHub) |
| **Root Directory** | `api` |
| Framework Preset | *Other* |
| Runtime | Node.js 18+ |
| Variável de ambiente | `FIREBASE_SERVICE_ACCOUNT` = conteúdo do JSON da conta de serviço (em *Production*, *Preview* e *Development*) |
| Deploy | Automático a cada *push* na branch `main` |

### 4.2 `api/vercel.json`

```json
{
  "builds": [{ "src": "index.js", "use": "@vercel/node" }],
  "routes": [{ "src": "/(.*)", "dest": "/index.js" }]
}
```

O *route* "pega-tudo" encaminha qualquer caminho para o mesmo arquivo, que é a aplicação
Express completa — assim o Express continua cuidando do roteamento, como faria num servidor
tradicional.

### 4.3 Autenticação das chamadas

A API não tem usuário nem senha próprios. O cliente (web/PWA) obtém um *ID token* do
Firebase Authentication e o envia no cabeçalho:

```
Authorization: Bearer <idToken>
```

No servidor, o middleware `requireAuth` valida o token com
`admin.auth().verifyIdToken()` antes de qualquer operação de escrita. As consultas públicas
(lista de carneadas, por exemplo) seguem abertas; criar evento, reservar corte, finalizar e
avaliar exigem token válido. As respostas usam os códigos HTTP adequados — `401` para token
ausente ou inválido, `403` para quem não é o dono do evento, `409` para conflito de reserva.

### 4.4 Endereço de produção

```
https://<projeto>.vercel.app
```

O endereço efetivo é registrado na constante `API_BASE_URL`, em `web/config.js`, que é o
único ponto da aplicação web que conhece a URL da API.

---

## 5. Entrega contínua (CI/CD)

Todo o código das três frentes está no mesmo repositório Git, e a publicação é automática.

| Workflow / serviço | Gatilho | O que faz |
|---|---|---|
| `.github/workflows/android-ci.yml` | *push* e *pull request* | JDK 17, cache do Gradle, `lint`, testes JUnit e `assembleDebug`; publica o APK como artefato |
| `.github/workflows/deploy-hosting.yml` | *push* em `main` que altere `web/**`, `firebase.json` ou `.firebaserc` | Publica a aplicação web/PWA no Firebase Hosting com `FirebaseExtended/action-hosting-deploy@v0`, canal `live` |
| Vercel (integração nativa) | *push* em `main` | Rebuild e redeploy da API a partir da pasta `api/` |

```yaml
# .github/workflows/deploy-hosting.yml (trecho)
- uses: FirebaseExtended/action-hosting-deploy@v0
  with:
    repoToken: ${{ secrets.GITHUB_TOKEN }}
    firebaseServiceAccount: ${{ secrets.FIREBASE_SERVICE_ACCOUNT }}
    projectId: conexao-e-tradicao
    channelId: live
```

O resultado prático é que um `git push` publica simultaneamente a aplicação web e a API,
sem nenhum passo manual e sem ninguém precisar guardar senha de servidor.

---

## 6. Por que nuvem gerenciada e não *self-host*

A alternativa seria hospedar a solução em um servidor próprio (VPS ou máquina na
universidade) com Nginx, Node.js e um banco relacional. A comparação abaixo considera o
cenário real deste projeto: uma equipe de quatro alunos, sem orçamento e sem equipe de
operação.

| Critério | Nuvem gerenciada (escolhida) | *Self-host* (VPS / servidor local) |
|---|---|---|
| Custo inicial | R$ 0 — camadas gratuitas cobrem o piloto | R$ 30 a R$ 60 por mês, ou energia e internet do servidor local |
| HTTPS e certificado | Automático e renovado sozinho | Configuração manual do Let's Encrypt e renovação |
| Manutenção do sistema | Nenhuma | Atualizações de segurança do SO e dos serviços |
| Escalabilidade | Automática (CDN e *serverless*) | Manual, limitada ao hardware |
| Autenticação e login social | Pronto no Firebase Authentication | Implementar OAuth, armazenar e proteger senhas |
| Sincronização em tempo real | Nativa no Firestore | Exigiria WebSocket e código próprio |
| Notificações push | Nativas no FCM | Exigiria integração separada |
| Disponibilidade | SLA do Google Cloud e da Vercel | Depende de energia e link locais |
| Risco de ficar fora do ar | Baixo | Alto, sem redundância |

**Decisão:** a infraestrutura em nuvem gerenciada foi escolhida porque entrega HTTPS,
autenticação, banco em tempo real, notificações e CDN sem custo e sem administração de
servidor. Isso libera o tempo da equipe para o que o projeto extensionista realmente pede —
atender o produtor rural — em vez de manter sistema operacional. O público-alvo, além
disso, está em regiões com internet instável: a CDN global e o funcionamento offline da PWA
pesaram mais do que qualquer ganho de controle de um servidor próprio.

---

## 7. Custos

| Serviço | Plano | Limite relevante do plano gratuito | Situação do projeto |
|---|---|---|---|
| Firebase Authentication | Spark (gratuito) | Ilimitado para e-mail/senha e Google | Dentro do limite |
| Cloud Firestore | Spark | 1 GiB armazenados, 50 mil leituras/dia | Muito abaixo do limite |
| Firebase Hosting | Spark | 10 GB de tráfego/mês | Muito abaixo do limite |
| Cloud Messaging | Gratuito | Sem cobrança | — |
| App Distribution | Gratuito | Sem cobrança | — |
| Vercel | Hobby | 100 GB de banda/mês, 100 mil execuções | Muito abaixo do limite |
| GitHub Actions | Free (repositório público) | Minutos ilimitados | Dentro do limite |

**Custo total da infraestrutura no piloto: R$ 0,00.** Caso o projeto cresça, a migração é
gradual e sem reescrita: basta ativar o plano *Blaze* no Firebase (cobrança por uso) e o
plano *Pro* na Vercel.

---

## 8. Monitoramento

| O que é observado | Onde |
|---|---|
| Erros e latência da API | Painel de *Logs* e *Runtime Logs* da Vercel |
| Tráfego e versões publicadas da web | Firebase Hosting → histórico de releases (permite *rollback* com um clique) |
| Uso do banco e das leituras | Firebase Console → Firestore → Uso |
| Falhas de build e deploy | Aba *Actions* do GitHub (e-mail automático em caso de falha) |
| Instalações e versões do APK | Firebase App Distribution |

---

## 9. Riscos e mitigações

| Risco | Mitigação adotada |
|---|---|
| Dependência de um único fornecedor (*vendor lock-in*) | API própria em Express: trocar a Vercel por outro provedor Node exige apenas novo deploy, sem mudar o código. A lógica de negócio não está em *cloud functions* proprietárias |
| Vazamento da conta de serviço | Credencial somente em variável de ambiente e *secret*; `.gitignore` bloqueia arquivos `*.json` de credencial em `api/` |
| Primeira requisição lenta (*cold start*) na função *serverless* | PWA mostra os dados do cache enquanto a resposta nova não chega |
| Internet instável no meio rural | Funcionamento offline: Room no app Android e *service worker* + `localStorage` na PWA |
| Estouro da camada gratuita | Alertas de uso configuráveis no Firebase; migração para o plano pago sem alteração de código |

---

## 10. Como reproduzir esta infraestrutura

1. Criar um projeto no [Firebase Console](https://console.firebase.google.com) e ativar
   **Authentication** (e-mail/senha e Google), **Firestore**, **Hosting** e **Cloud Messaging**.
2. Registrar um app Web no projeto e copiar o bloco `firebaseConfig` para `web/config.js`.
3. Gerar uma conta de serviço em *Configurações do projeto → Contas de serviço → Gerar nova
   chave privada*.
4. No GitHub, em *Settings → Secrets and variables → Actions*, criar o *secret*
   `FIREBASE_SERVICE_ACCOUNT` com o conteúdo integral do JSON.
5. Na [Vercel](https://vercel.com), importar o repositório, definir **Root Directory = `api`**
   e criar a variável de ambiente `FIREBASE_SERVICE_ACCOUNT` com o mesmo JSON.
6. Copiar o endereço gerado pela Vercel para a constante `API_BASE_URL` em `web/config.js`.
7. Fazer `push` na branch `main`: o GitHub Actions publica a web/PWA no Firebase Hosting e a
   Vercel publica a API.
