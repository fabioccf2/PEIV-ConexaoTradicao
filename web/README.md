# Aplicação web responsiva e PWA — Conexão & Tradição

Versão web da solução, instalável no celular como **PWA (Progressive Web App)**. Consome a [API REST](../api/README.md) do projeto e compartilha a mesma base de dados do aplicativo Android (Cloud Firestore).

- **Tecnologia:** HTML, CSS e JavaScript (ES Modules), sem framework nem etapa de build
- **Autenticação:** Firebase Authentication (e-mail/senha e Google), via SDK modular pelo CDN
- **Dados:** API REST própria, hospedada na Vercel
- **Hospedagem:** Firebase Hosting, com deploy automático pelo GitHub Actions
- **Endereço:** https://conexao-e-tradicao.web.app

## Responsividade

Layout **mobile-first**, construído com CSS Grid e Flexbox e três pontos de quebra:

| Largura | Comportamento |
|---|---|
| até 639 px (celular) | Uma coluna de cards, barra de navegação fixa na base, busca empilhada, alvos de toque de no mínimo 44 px |
| 640 px a 899 px (tablet) | Duas colunas de cards, busca em linha única, ações lado a lado |
| 900 px ou mais (desktop) | Três colunas, menu no topo, barra inferior ocultada, conteúdo centralizado em 1100 px |

Outros cuidados: `viewport-fit=cover` e `env(safe-area-inset-*)` para aparelhos com entalhe, `prefers-reduced-motion` respeitado, foco visível em todos os controles e contraste conforme a paleta da identidade visual.

## Recursos de PWA

| Recurso | Onde está | O que faz |
|---|---|---|
| Manifesto | `manifest.webmanifest` | Nome, ícones (incluindo *maskable*), cor de tema, `display: standalone` e atalhos — permite instalar na tela inicial |
| Service worker | `sw.js` | Cache dos arquivos do app (*cache-first*), cache das respostas da API (*network-first*) e retorno ao `index.html` quando offline |
| Funcionamento offline | `app.js` | Última lista de eventos, perfil e participações ficam salvos no aparelho; uma faixa avisa quando os dados exibidos são do cache |
| Instalação | navegador | Chrome/Edge/Android mostram "Instalar app"; no iOS, "Adicionar à Tela de Início" |

## Telas

| Tela | Requisitos atendidos |
|---|---|
| Login e cadastro (e-mail/senha e Google) | RF01 |
| Lista de carneadas com busca por cidade e por corte | RF03, RF04 |
| Detalhe do evento, tabela de preços por kg e reserva de cortes | RF06, RF07 |
| Localização liberada só após confirmar presença | RF09, RNF05 |
| Cadastro de carneada pelo produtor | RF05 |
| Finalização do evento pelo produtor | RF10 |
| Perfil com reputação, próximas carneadas e histórico | RF02 |

## Arquivos

```
web/
├── index.html              estrutura das telas (aplicação de página única)
├── styles.css              estilo e responsividade
├── app.js                  autenticação, chamadas à API e navegação
├── config.js               configuração do Firebase e endereço da API
├── manifest.webmanifest    manifesto da PWA
├── sw.js                   service worker (offline)
└── icons/                  ícones do app (192, 512, maskable, apple-touch, favicon)
```

## Execução local

Como o app usa ES Modules e service worker, ele precisa de um servidor (não funciona abrindo o arquivo direto):

```bash
cd web
python -m http.server 8080
# abrir http://localhost:8080
```

## Publicação

O deploy é automático: cada push na branch `main` que altere a pasta `web/` dispara o workflow [`deploy-hosting.yml`](../.github/workflows/deploy-hosting.yml), que publica no Firebase Hosting. A configuração do site está em [`firebase.json`](../firebase.json).
