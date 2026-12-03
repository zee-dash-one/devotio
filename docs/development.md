# Ambiente de Desenvolvimento e Scripts

Guia para executar o monorepo na máquina local ou apontando para a homologação. Local é a máquina; dev é o desenvolvimento nela; homol é o ambiente no ar; prod ainda não existe. Respeite sempre as regras de execução definidas em [`../AGENTS.md`](../AGENTS.md).

## 1. Requisitos e execução local (SQLite)

- **Runtime:** Node.js `24.19.0` (fixado em `.node-version`) e npm `11.6.2`.
- Quando `VITE_CONVEX_URL` e `VITE_CONVEX_SITE_URL` **não** estão definidas, `npm run dev` sobe a SPA junto com o servidor local `packages/backend/local` em `http://127.0.0.1:3000` (apenas loopback; nunca usar `--host 0.0.0.0` no modo local).

```sh
npm ci
npm run setup:local
npm run dev
```

- **Arquivos locais gerados (ignorados pelo Git):**
  - `.data/devotio.sqlite` (e `-wal`/`-shm`): contas simuladas, sessões, devocionais, favoritos, comunidades, amizades, notificações e corpus AA. Bloqueado contra leitura direta pelo servidor de arquivos do Vite (`403`).
  - `.data/bible/`: arquivos baixados uma única vez por `setup:local` para importação atômica e idempotente da AA (66 livros, 1.189 capítulos, 31.104 versículos).
  - `.data/bibles/corpus.sqlite` e `apps/web/public/bibles/`: corpus padronizado e pacotes estáticos da `alm1911` gerados por `scripts/prepare-bible.mjs` a partir de `docs/bibles/ALM1911.json`.
  - `.data/devotional-images/` e `.data/image-preview/`: PNGs renderizados localmente.
- Para reiniciar o banco local do zero sem perder estado anterior, pare o servidor e renomeie `.data/devotio.sqlite*`; uma nova base com seed inicial será criada na próxima subida.

## 2. Perfis fictícios do modo local

| Perfil | Papel inicial no seed | Uso principal em testes |
|---|---|---|
| **Daniel Almeida** | `owner` da comunidade *Esperança* (cota de criação: 1, já em uso) | Gestão comunitária, aprovação de pedidos, mural, rascunhos e listas |
| **Marina Oliveira** | `member` de *Esperança* | Leitura diária, favoritos, marcação de listas e troca de recados |
| **Lucas Santos** | Leitor sem comunidade | Fluxo de entrada por código (`ESPERANC`) e estados vazios |
| **Ester Costa** | Capacidade `editorial` + `owner` da comunidade *Caminho* (cota: 2) | Cadastro/edição/retirada de devocionais e envio multi-comunidade |

Para testar interações simultâneas entre duas contas locais (como convites de amizade, pedidos comunitários ou SSE de notificações), utilize janelas anônimas ou perfis distintos do navegador, pois abas comuns compartilham o mesmo cookie `HttpOnly`.

## 2.2 Peregrino simulado no ambiente local

Para usar o Peregrino sem chave do OpenRouter e sem rede, inicie o servidor local com `PEREGRINO_SIMULATED=1`:

```powershell
$env:PEREGRINO_SIMULATED = "1"
npm run dev
```

Só a **chamada ao modelo** é trocada: prompts, leitura da resposta, verificações de estilo, retentativas, pausa e mensagens de falha são os reais. A resposta simulada reaproveita o gabarito de abordagem de `packages/domain/peregrino-style.ts`, então as ideias **não são conteúdo novo**. A tela de chave continua dizendo "Nenhuma chave salva", porque a chave real não existe; o painel do Peregrino fica disponível e o status mostra o modelo "simulado (sem rede)". Sem a variável nada muda: sem chave, o Peregrino segue indisponível.

Escreva marcadores no campo **Enfoque** do painel para ensaiar problemas:

| Marcador | Efeito | Para ver |
|---|---|---|
| `falhar:3` | as próximas 3 chamadas falham | a retentativa sozinha ("tentativa 2 de 3") e a pausa com **Tentar mais uma vez**, **Voltar às ideias** e **Recomeçar** |
| `falhar:5` | as próximas 5 chamadas falham | a pausa e **Tentar mais uma vez** falhando duas vezes antes de passar |
| `formato:2` | as próximas 2 respostas quebram as regras (voz devocional, sem a pergunta) | as verificações recusando a resposta e a correção automática |
| `lento:1500` | cada chamada espera 1500 ms (no máximo 5000) | "Pensando nas ideias" andando no painel |

Os marcadores podem ser combinados (`falhar:2 lento:800`). A contagem vale para aquele trecho e enfoque e é gasta uma única vez: para ensaiar de novo, mude qualquer palavra do enfoque. As ideias simuladas mudam a cada rodada.

## 2.2 Avaliação do Peregrino

`npm run peregrino:eval` roda o pipeline real do Peregrino (os mesmos prompts, exemplos e verificações do servidor) com a **sua** chave do OpenRouter, para comparar modelos e prompts antes de publicar. A chave vem só da variável de ambiente e nunca é impressa nem gravada.

```powershell
$env:OPENROUTER_API_KEY = "sk-or-..."
npm run peregrino:eval -- --passages 4
```

- Compara por padrão o modelo Baidu gratuito e as duas reservas (Nemotron e `openrouter/free`); use `--model <id>` (repetível) para escolher outros. Cada modelo vai **sozinho**, sem a lista de reserva, para uma falha não ser escondida por outro.
- Usa trechos que não estão entre os exemplos aprovados, para a cópia aparecer. `--fields reflection|prayer|both`, `--focus "<enfoque>"` e `--pause <ms>` (padrão 3500, para respeitar o limite do plano gratuito) ajustam a rodada. São 3 pedidos por texto, mais retentativas; com 4 trechos e 2 textos em 2 modelos, são uns 48.
- Grava em `.peregrino-eval/` (ignorado pelo git) um relatório `.md` e os dados `.json`. A nota de 0 a 100 mede só o que o código mede: limite de caracteres, as verificações de voz, o contraste "não é X, mas Y", o vocabulário reformado, a abertura e o "Amém" da oração e a cópia dos exemplos. **Ela não julga a teologia**: leia os textos do relatório.
- `--ideas` avalia o **modo mentor** (primeira rodada de ideias, orações e pergunta) em vez dos textos prontos. A nota mede variedade entre as ideias, vocabulário reformado, Cristo e graça presentes, tamanho dos parágrafos e a pergunta, e o relatório (`ideias-*.md`) lista todas as ideias para você ler. Funciona junto com `--show-prompt` e `--dry`.
- `--show-prompt` mostra as mensagens exatas do pedido para o primeiro trecho, sem chave. `--dry` roda sem rede com um modelo de mentira, só para testar o script.

## 2.1 Entrada por e-mail no ambiente local

Na tela `/entrar` do servidor local, abaixo dos perfis, informe qualquer e-mail e peça o código. Nenhum e-mail é enviado: o código aparece na própria tela ("Ambiente local: o código é …") e no terminal do servidor. O e-mail de um perfil existente entra nele; um e-mail novo cria um cadastro pendente, que um superusuário aprova em Gerenciar usuários.

## 3. Ambiente conectado (Convex + Google OAuth)

1. Selecionar o deployment Convex de desenvolvimento (`convex.json` aponta para `packages/backend/convex/`).
2. No deployment Convex, garantir as variáveis privadas: `SITE_URL` (origem exata da web), `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` (com callback `https://<deployment>.convex.site/api/auth/callback/google` autorizado no Google Cloud), além das variáveis administrativas descritas em [`operations.md`](operations.md) quando usar `/gestao-acesso`. Para a entrada por e-mail, defina também `GMAIL_USER` e `GMAIL_APP_PASSWORD` (veja [`operations.md`](operations.md)); sem elas o botão de enviar código responde que a entrada por e-mail não foi configurada.
3. Copiar `apps/web/.env.example` para `apps/web/.env.local` preenchendo ambos os endpoints públicos HTTPS do mesmo deployment:
   ```dotenv
   VITE_CONVEX_URL=https://<deployment>.convex.cloud
   VITE_CONVEX_SITE_URL=https://<deployment>.convex.site
   ```
   *(Configuração parcial bloqueia o acesso em vez de cair silenciosamente no modo fictício; nunca usar prefixo `VITE_` para segredos.)*
4. Rodar `npm run dev --workspace=backend` e `npm run dev --workspace=web` em sessões separadas.

## 4. Referência de scripts na raiz

| Comando | O que faz |
|---|---|
| `npm run dev` | Inicia `apps/web` (com backend SQLite local se sem variáveis Convex) |
| `npm run setup:local` | Baixa e prepara a fonte oficial da Bíblia AA em `.data/bible/` |
| `npm run verify:local` | Exercita sessão, consultas, escrita negada e bloqueio do SQLite contra o servidor local ativo |
| `npm run lint` | Executa ESLint nos workspaces e na pasta `scripts/` |
| `npm run typecheck` | Executa `tsc --noEmit` em todos os workspaces via Turborepo |
| `npm run test` | Executa todas as suítes Vitest (`domain`, `backend` e `web`) |
| `npm run build` | Compila pacotes compartilhados, gera corpus estático `alm1911` e gera `apps/web/dist` |
| `npm run verify:web` | Compila e audita manifest PWA, ícones, licenças OFL, corpus `alm1911`, service worker e ausência de fixtures |
| `npm run build:ready` | Portão completo pré-PR: `lint` + `typecheck` + `verify:web` (sem publicar nada) |
| `node scripts/preview-devotional-images.mjs` | Renderiza localmente exemplos das 6 variantes PNG em `.data/image-preview/` |
