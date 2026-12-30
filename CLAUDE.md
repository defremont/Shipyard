# Shipyard - Local Development Dashboard

Dashboard web local (localhost) para gerenciamento de projetos, tarefas, git, terminais e AI. Complementa o VS Code.

## Quick Start

```bash
pnpm dev          # client (5421) + server (5420)
devdash.cmd       # Windows: batch file na raiz
./devdash.sh      # Linux: server + browser
```

## Stack

| Camada | Tecnologia |
|--------|-----------|
| Frontend | React 18 + Vite + TypeScript + Tailwind CSS + shadcn/ui |
| Backend | Fastify 5 + TypeScript (via tsx) |
| Dados | Arquivos JSON em `data/` (sem banco de dados) |
| Monorepo | pnpm workspaces (client + server) |
| Desktop | Electron (opcional, `pnpm dist:win/mac/linux`) |

## Estrutura (resumo)

```
client/src/
  components/   # ui/ (shadcn), layout/, projects/, tasks/, git/, claude/, ai/,
                # terminals/, editor/, files/, sync/, mcp/, onboarding/
  hooks/        # useProjects, useTasks, useGit, useClaude, useAi, useTerminal,
                # useMilestones, useSheetSync, useFiles, useEditorTabs, useLogs, useMcp
  pages/        # Dashboard, Workspace, TasksPage, Settings, Help, LogsPage
  lib/          # api.ts (fetch wrapper), sync/ (provider pattern)

server/src/
  routes/       # projects, tasks, git, terminals, terminalWs, claude, ai, mcp,
                # files, logs, sync, settings
  services/     # projectDiscovery, gitService, taskStore, terminalLauncher,
                # terminalService, aiBackend, aiConfigStore, aiJson,
                # claudeService, claudeCliService, openaiService, geminiService,
                # cliDetect, cliRunner, sseStream, claudeContextBuilder,
                # aiResolvePrompt, aiManagePrompt, fileSearch,
                # mcpServer, mcpAuth, logService, settingsStore, dataDir

data/           # Persistencia (auto-criado)
  projects.json, settings.json, ai-config.json, .claude-key,   # claude.json = legado, migrado
  mcp-config.json, mcp-auth.json, server.log,
  claude-hooks/{sessionId}.json,   # settings de hooks por sessao Claude (efemero)
  sync-config.json,                # v3: providers (creds globais) + projects[id][provider][milestoneId]
  deploy-config.json,              # token Railway (cifrado) + link por projeto
  cloud-sync.json,                 # Shipyard Cloud: sessao cifrada + cursor/hashes do sync
  inbox-config.json,               # WhatsApp inbox: URL + token (cifrado) + demandas ja entregues
  claude-conversations.json,       # conversas do Claude que estavam numa aba (para o resume)
  tasks/{projectId}.json  # { milestones?: Milestone[], tasks: Task[] }

electron/       # main.ts, preload.ts (desktop wrapper)
```

## Modelos de Dados

```typescript
interface Task {
  id: string;               // nanoid(10)
  projectId: string;
  milestoneId?: string;     // undefined/'default' = milestone "General" (virtual)
  title: string;
  description: string;      // O QUE fazer (visao usuario/produto)
  prompt?: string;          // HOW/WHY tecnico (causas, arquivos, solucoes)
  context?: string;         // privado: nunca sai para Trello/ClickUp/Sheets (ver "Contexto privado")
  rootCause?: string;       // task done de bug/problema: por que aconteceu (ver "Resolucao da tarefa")
  resolution?: string;      // task done: o que foi feito
  blocker?: { questions: string; waitingOn?: string; message?: string; askedAt: string }; // o que falta
  agent?: string;           // qual CLI roda a task (id do agentRegistry; vazio = default)
  worktreePath?: string;    // worktree isolada onde o agente roda (worktree-per-task)
  worktreeBranch?: string;  // branch checada nessa worktree
  priority: 'urgent' | 'high' | 'medium' | 'low';
  effort?: 1 | 2 | 3 | 5 | 8;      // tamanho de implementacao (opcional, por compatibilidade)
  effortSource?: 'claude' | 'manual' | 'backfill';
  effortConfidence?: 'low' | 'medium' | 'high';
  status: 'backlog' | 'todo' | 'in_progress' | 'done';
  order: number;
  createdAt: string;
  updatedAt: string;
  inboxAt?: string;         // quando entrou em backlog/todo
  inProgressAt?: string;    // quando moveu para in_progress
  doneAt?: string;          // quando foi concluida
  needsReview?: boolean;    // marca "nao vista": IA terminou ou chegou complemento do cliente
  followUpAt?: string;      // ultimo complemento do cliente (WhatsApp inbox) anexado a task
  attachments?: TaskAttachment[];  // card do Trello (pull-only) + midia do WhatsApp inbox
  comments?: TaskComment[];        // vem do card do Trello (pull-only)
}

interface TaskAttachment {
  id: string;  name: string;  url: string;
  mimeType?: string;  bytes?: number;  isImage?: boolean;  date?: string;
  source: 'trello' | 'inbox';
}

interface TaskComment {
  id: string;  author?: string;  text: string;  date: string;  source: 'trello';
}

interface Milestone {
  id: string;  projectId: string;  name: string;
  description?: string;  status: 'active' | 'closed';
  createdAt: string;  updatedAt: string;  order: number;
}

interface Project {
  id: string;  name: string;  path: string;  category: string;
  isGitRepo: boolean;  techStack: string[];  favorite: boolean;
  gitBranch?: string;  gitAhead?: number;  gitBehind?: number;
  gitStaged?: number;  gitUnstaged?: number;  gitUntracked?: number;
  externalLink?: string;  lastOpenedAt?: string;
  subRepos?: string[];   // Relative paths to sub-directories with their own .git
}
```

## Rotas da API (padrao: `/api/projects/:id/...`)

**Projetos**: GET /api/projects, PATCH /:id, POST scan/add/remove/refresh
**Milestones**: GET/POST /:id/milestones, PUT/DELETE /:id/milestones/:mid
**Tarefas**: GET /api/tasks/all, GET/POST /:id/tasks, PUT/DELETE /:id/tasks/:tid, POST /:id/tasks/reorder, POST /:id/tasks/replace, POST /:id/tasks/:tid/note, PUT /:id/tasks/:tid/blocker, POST /:id/tasks/:tid/blocker/resolve, GET /:id/tasks/forecast, POST /:id/tasks/effort/apply
**Git**: GET /:id/git/pending (todos os repos do projeto), GET /:id/git/status|diff|log|branches|commit-diff|main-commit|task-review, POST /:id/git/stage|stage-all|unstage|commit|push|pull|discard|discard-all (all accept optional `subrepo` param for multi-repo projects)
**Files**: GET /:id/files/tree|content, PUT /:id/files/content, DELETE /:id/files, POST /:id/files/open-folder
**Terminais**: POST /api/terminals/launch|folder (nativos), POST /api/terminal/sessions/:id/open-path (caminho clicado no terminal), GET /api/terminal/previews (ultimas linhas de cada sessao), GET/POST/PATCH/DELETE /api/terminal/sessions (integrado; PATCH renomeia a aba; POST aceita `resume` + `resumeTitle`), GET /api/terminal/conversations?projectId= (conversas do Claude para retomar), POST /api/terminal/sessions/:id/clipboard-image, WS /ws/terminal/:id, GET /api/terminal/events (SSE: estado de todas as sessoes), POST /api/terminal/hook/:id (hooks do Claude Code)
**Claude AI**: GET /api/claude/status|usage, POST config|config/test|chat(SSE)|analyze-task|classify-task-effort|summarize, DELETE config
**AI (multi-provedor)**: GET /api/ai/status, POST /api/ai/preferred, POST/DELETE /api/ai/config/:provider, POST /api/ai/config/:provider/test
**MCP**: POST /mcp (JSON-RPC), GET /mcp (SSE), OAuth em /register, /authorize, /token
**Sync**:
  POST /api/sync/proxy|test (proxy stateless para Google Apps Script)
  GET/POST/DELETE /api/sync/providers/:providerId (creds globais Trello/ClickUp)
  GET /api/projects/:id/sync (lista integracoes desse projeto, uma por milestone)
  POST/DELETE /api/projects/:id/sync/:providerId (body/query: milestoneId — default 'default'/General)
  POST /api/projects/:id/sync/:providerId/push|pull|merge (body: { milestoneId? })
  POST /api/projects/:id/sync/{trello,clickup}/link (body: { milestoneId?, ... })
  GET /api/projects/:id/tasks/:tid/attachment/:aid?milestoneId=&preview=1
    (proxy autenticado — a URL do anexo no Trello exige header OAuth, um `<img>`
     apontando direto para ela recebe 401; anexo `inbox` vem do WhatsApp inbox,
     com Range para o player avancar)
**Deploys (Railway)**:
  GET /api/deploy/providers, POST/DELETE /api/deploy/providers/railway (token da conta;
    o POST ja devolve o que foi vinculado sozinho)
  GET /api/deploy/railway/projects (projetos/ambientes/servicos da conta)
  GET /api/deploy/railway/matches, POST /api/deploy/railway/autolink (`{ only?, relink? }`)
  GET /api/deploy/status (todos os deploys linkados, numa chamada)
  GET/PUT/DELETE /api/projects/:id/deploy (`?subrepo=` filtra por checkout;
    no DELETE, `?link=` remove um deploy, `?subrepo=` os daquele checkout e
    nenhum dos dois remove o projeto inteiro)
**Logs**: GET /api/logs|logs/stats, DELETE /api/logs
**Busca**: GET /api/search/files|content (`q`, `projectId?` restringe, `prefer?` = projeto aberto, ranqueia primeiro; content aceita `caseSensitive`, `wholeWord`, `regex`, `includeIgnored` e devolve `truncated`, `timedOut`, `elapsedMs`; regex invalida = 400)
**WhatsApp inbox**: GET/PUT/DELETE /api/inbox (`{ url, token }`; o PUT ja testa com um sync), POST /api/inbox/sync, POST /api/inbox/questions/:demandId/answer (resposta do agente a uma duvida do cliente), POST /api/inbox/portal-run/:actionId/result (`{ state: 'started'|'deferred' | error }`, resposta da janela a um pedido de execucao do cliente), GET /api/inbox/deliveries (`?since=`), GET /api/inbox/review (`?summary=1` = so a contagem), PATCH /api/inbox/review/:id, POST /api/inbox/review/:id/approve|discard
**Shipyard Cloud**: GET /api/cloud/status, POST /api/cloud/signup|login|logout|sync
**Agentes**: GET /api/agents (builtins + customizados + `available` por PATH), PUT /api/agents (`{ agents?, defaultAgent? }`)
**Worktrees**: GET /api/worktrees (config + lista), PUT /api/worktrees (`{ enabled?, basePath? }`),
  POST /api/worktrees/clean (`{ all? }`), DELETE /api/projects/:id/tasks/:tid/worktree
**Sistema**: GET/PATCH /api/settings (PATCH so aceita `terminalAiTitles`), POST /api/browse

## Portas

- Backend: **5420** (dev), **5430** (Electron prod)
- Frontend Vite: **5421** (proxy /api → 5420)

## Convencoes e Regras

### Design system (UI)
- Fonte: **Inter Variable** (`@fontsource-variable/inter`, importada em `main.tsx`;
  `fontFamily.sans` no tailwind config)
- Tokens de cor em `client/src/index.css` (CSS vars) mapeados no tailwind config.
  Alem dos padroes shadcn: `--success`, `--warning`, `--sidebar`.
  **A paleta e neutra de proposito** (decisao de 2026-10-02: poucas cores, sem
  cara de "design de IA"), agora em **neutros quentes, tinta e osso** (guia de
  marca de 2026-11-29; fundo #0E0E10, texto #D6D3CD, nada de matiz azulado):
  `--primary` e claro sobre escuro (botao principal osso apagado, nao azul),
  `--warning` e o unico tom quente (ambar apagado — "precisa de voce" e in
  progress) e `--destructive` fica para erro e delete. **`--success` e o verde da
  marca (#1D8A5A), so para concluido, entregue ou verificado** — decisao de
  2026-11-29 que revoga a regra antiga "success nao e verde". `text-success`
  usa `--success-text` (variante legivel, mapeada em `textColor` no tailwind
  config); `bg-`/`border-success` usam o verde exato. Estado, decoracao ou acao
  nao e verde: use `text-muted-foreground`/`bg-muted-foreground`. Nao
  reintroduzir matiz de marca nem azul/roxo saturados
- Terceiro nivel de texto: `text-subtle-foreground` (`--subtle-foreground`,
  4,5:1 sobre o card). **Proibido** `text-muted-foreground/40..70` — ficava
  abaixo de AA. Sombras: so `shadow-pop` (menus, popovers, cartao arrastado) e
  `shadow-modal` (dialogos, gaveta, paleta); cartao nao tem sombra, quem separa
  e a borda. Veu de dialogo: `bg-overlay/70`; fundo do terminal: `bg-terminal`
- Movimento: classes `anim-rise`/`anim-slide`/`anim-grow`/`anim-fade`/`anim-land`
  em `index.css`, mais `anim-pop` e `anim-overlay` (superficies Radix: entram e
  saem com fade; o projeto **nao** usa `tailwindcss-animate`, entao
  `animate-in`/`zoom-in-*` nao geram CSS), `anim-breathe` (unico laco: quem
  trabalha), `anim-sweep` (traco no cartao de agente) e `anim-stagger` (cascata
  com `--i`, teto 240 ms). Duracoes/curvas em `--dur-1..3`, `--ease-out/in`.
  So `opacity`/`transform`/`scale`; sem bounce, glow nem `animate-ping/pulse`;
  respeitam `prefers-reduced-motion`. Usar essas, nao inventar keyframes por componente
- Semantica de cor: inbox/todo = `primary` · in_progress = `warning` ·
  done = `success` (verde) · urgent/erro/delete = `destructive`. **NUNCA** usar classes
  literais de paleta (`text-purple-500`, `bg-yellow-500`...) para semantica de
  status/prioridade — use os tokens. Excecoes: cores de marca de terceiros
  (Trello/ClickUp em SyncMenu) e cores por tipo de arquivo (FileIcon)
- Aparencia de prioridade/status de tasks vem de `client/src/lib/taskVisuals.ts`
  (`PRIORITY_CONFIG`, `STATUS_CONFIG`, `priorityVisual()`, `statusVisual()`) —
  nao redefinir configs locais por componente. So urgent (vermelho) e high
  (ambar) tem cor; medium/low sao neutros
- Tasks done: **sem** `line-through` e **sem** `opacity` no card — titulo em
  `text-muted-foreground` + check verde. Legibilidade > decoracao
- **Cromo minimo**: toolbars mostram so as acoes do fluxo principal (Claude,
  New Task, milestone, toggle Tasks/Editor). Acoes secundarias (sort, view mode,
  import/export, report, dev server, shell, links, settings) vivem em menus "⋯"
  (`ui/dropdown-menu.tsx`) ou aparecem apenas no hover (acoes de coluna do kanban:
  `group/col` + `opacity-0 group-hover/col:opacity-100`). Nao adicionar botoes
  sempre-visiveis a toolbars sem justificativa de fluxo
- Abas de projetos compartilham toda a largura disponivel (`basis-0 flex-1 min-w-0`),
  permanecem todas visiveis e truncam os nomes; nao reintroduzir scroll horizontal
  nem menu de abas excedentes
- Painel lateral fecha automaticamente em rotas full-page (`/settings`, `/logs`,
  `/help`) e restaura a preferencia ao voltar — ver `FULL_PAGE_ROUTES` em
  `useActivity.tsx`

### Layout A: duas barras, tarefas a esquerda, agentes no centro
Decidido em 2026-10-02 a partir de uma gravacao de uso (68% do tempo num
terminal, 5 trocas Tasks <-> Terminal em 2 min, 160px de barras empilhadas e o
nome do cliente repetido 3 vezes). O que ja esta implementado:
- **Duas barras, nao quatro.** No app desktop a barra de titulo carrega as abas
  de projeto (`AppTitleBar` renderiza `<TabBar embedded />`; os menus File/Edit/
  View/Help viram submenus do logo e a busca vira um icone). No navegador a
  `TabBar` continua com barra propria. A segunda barra e a toolbar do Workspace
- **A toolbar do Workspace hospeda as abas de sessao**: ela publica um slot
  (`layoutStore.setTabSlot`) e o `TerminalPanel` desenha a fila la dentro com
  `createPortal` (so em layout focus, dentro de um projeto). Fora disso
  (Dashboard, split) o painel continua com a barra propria. O nome do projeto
  **nao** aparece na toolbar — a aba do projeto ja diz
- **Abas de sessao sao do projeto aberto** (`scoped` no TerminalPanel): dentro
  de `/project/` a fila lista so as sessoes daquele projeto, sem prefixo. Os
  terminais dos outros continuam montados e rodando, so nao aparecem. O pane
  nunca mostra terminal de outro projeto; "Close all"/"Kill" agem so na fila
  visivel. Fora de um projeto a fila e global e o prefixo volta
- **A aba do projeto mostra o que os agentes dele fazem**: `useTerminalTabs`
  (store externo publicado pelo TerminalPanel) + `worstStatus` — pergunta >
  terminou > rodando > parado — e a contagem quando ha mais de uma sessao
- **Um icone por estado, em todo lugar**: `SessionStatusIcon` (aba de sessao,
  aba de projeto, linha da task). Nao desenhar estado de sessao de outro jeito
- **`TaskRail`** (300px, `layoutStore.taskRail`, `shipyard:task-rail`, default
  ligado): lista In Progress / Inbox / Backlog / Done ao lado do terminal cheio
  (montada pelo Layout). Nao aparece ao lado do board (seria a mesma lista duas
  vezes) nem do editor (la a coluna esquerda e a arvore de arquivos). Task com sessao viva mostra o
  estado do agente e o clique leva ao terminal dela (`shipyard:focus-terminal`);
  sem sessao, abre o TaskViewer. "Run" usa o mesmo `AiResolveHost` da paleta.
  A ordem de In Progress / Inbox / Backlog vem do menu de ordenacao do
  cabecalho (`shipyard:task-rail-sort`: `updated` — default, ultima atualizada
  primeiro —, `priority` ou `board`, a ordem manual do kanban); Done e sempre
  a mais recente primeiro. Mover de coluna: no hover, a seta (→ In Progress,
  sem abrir agente) e o check (Done); o resto no botao direito ("Move to").
  Usa `useUpdateTask`, o mesmo caminho do board. Cada cartao traz a data da
  ultima mudanca (`lastChange`): Added, Updated ou Done. Por isso `reorderTasks`
  **nao** mexe em `updatedAt`: arrastar um cartao renumera o board inteiro
- A TaskRail tem **busca** (`TaskSearchBox`, mesma regra do board: `#97` casa
  so o numero). Com filtro, toda secao com resultado abre e o Done nao corta
- **Rodape de git da TaskRail** (`RailGitStatus`): responde "o agente fez
  commit e push?". Uma linha quando tudo esta limpo; senao uma linha por repo
  com arquivos sem commit, commits sem push ou branch sem upstream. Le
  `GET /:id/git/pending` (raiz + `subRepos` numa chamada, so o cache de
  `gitService.getStatus`, nunca fetch) a cada 20s e de novo quando um agente
  do projeto para. Clicar abre o Source Control naquele repo
  (`shipyard:select-git-repo`)
- **Abrir uma sessao para uma task move a task para In Progress**, no server
  (`POST /api/terminal/sessions` com `taskId`), seja qual for o botao que
  iniciou. Nao depender do agente chamar `start_task`
- O "+" da fila e um menu: abre Claude (YOLO ou nao), shell e dev, e guarda as
  acoes do painel (split, nativo, limpar, matar) que antes eram seis botoes
- **Nao existe mais ActivityBar.** A barra do topo (`AppTitleBar`, agora
  tambem no navegador) leva busca, lista de projetos, chat, medidor de uso e o
  menu de settings/logs/help. O `SidePanel` virou **gaveta sobreposta**
  (absoluta, com fundo escurecido; fecha com Esc, clique fora ou no X) e
  **sempre comeca fechada** — nao e mais coluna fixa nem volta sozinha depois
  de um reload
- **Git e uma etiqueta na toolbar** (branch + `N changed`/`clean`, a partir dos
  campos `git*` do projeto, sem poll proprio) que abre a gaveta de Source
  Control. Projeto multi-repo sem git na raiz mostra `N repos`
- Vistas do centro: **Agents** (terminal cheio + TaskRail), **Board** (kanban)
  e **Editor** (com a arvore de arquivos — `ExplorerView` — como coluna
  esquerda propria). "Agents" volta o layout para focus (sai do split) e emite
  `shipyard:show-terminal`; sem sessao no
  projeto o painel mostra o estado vazio com "Open Claude YOLO"
- **Grade de agentes** (`/agents`, `pages/AgentsPage.tsx`, botao de grade na
  barra do topo com a contagem de quem espera resposta): um cartao por sessao
  de **todos** os projetos, YOLO e shell incluidos, agrupados em Waiting for
  you / Finished / Working / Idle. Cada cartao: estado, rotulo da aba
  (`label` no `terminalTabsStore`, montado por `describeTab`), as ultimas
  linhas e o git do projeto (`['git-pending', id]`, mesma chave do rodape da
  TaskRail). Clique abre o terminal (`shipyard:focus-terminal`); sessao em
  `question` tem campo de resposta (texto, Enter 150 ms depois — junto, o Enter
  podia ser lido como paste)
- As linhas vem de `GET /api/terminal/previews`: o output watcher guarda as
  ultimas 5 linhas do texto que ele **ja limpou** a cada pausa
  (`setPreview`, sem a caixa de input, reguas e rodape do Claude Code). A rota
  so le um Map; a pagina consulta a cada 3 s e so enquanto esta aberta
- **Resume** na toolbar do projeto (`ResumePicker`, ao lado do Claude): as 25
  ultimas conversas do Claude Code do projeto (`?limit=` na rota de
  conversas), com titulo, ultimo pedido, YOLO e idade, filtro por texto
  (Enter retoma a primeira). Substitui abrir o Claude e digitar `/resume`. As
  conversas sao achadas pela pasta onde o Claude abriu — a pasta do cliente,
  que e o projeto
- **Alt+A** (`jumpToNextWaitingAgent` em `useGlobalShortcuts`): vai para o
  proximo agente que espera resposta, de qualquer projeto; sem nenhum, para o
  proximo que terminou. Apertar de novo passa para o seguinte. O terminal
  repassa a tecla (`attachCustomKeyEventHandler`) e o menu View tem o item.
  Usa `event.code` (no macOS Option+A digita "å"). O simulado de referencia
  esta em `~/Desktop/shipyard-novo-layout.html`

### Layout de paineis (foco vs split)
- `hooks/useLayoutMode.ts` e a fonte unica: `mode` (`focus` | `split`, em
  `shipyard:layout-mode`, default `focus`), `terminalFull` e `chatFull`
- **focus**: terminal aberto dentro de um projeto ocupa toda a area de trabalho;
  o Workspace encolhe ate a toolbar (`terminalFull` esconde o conteudo com
  `hidden`, sem desmontar board/editor). Clicar em Tasks/Editor emite
  `shipyard:focus-workspace` e o TerminalPanel fecha. As abas de sessao
  continuam listadas com o painel fechado — clicar numa abre o terminal cheio
- **split**: comportamento antigo — terminal embaixo, altura em
  `shipyard:terminal-height`. Arrastar a borda de um terminal cheio troca para
  split no primeiro movimento; o botao na barra do terminal alterna os modos
- Quem decide "cheio" e o TerminalPanel (`isVisible && focus && rota
  /project/`) e ele publica `terminalFull`; fora de um projeto (Dashboard,
  Settings) o terminal usa a altura do split para nao cobrir a pagina
- Em focus, trocar de projeto decide a vista: projeto com sessao viva abre em
  **Agents** (mesmo que o anterior estivesse no Board), projeto sem sessao
  fecha o painel. O efeito e um `useLayoutEffect` no TerminalPanel — roda antes
  dos efeitos do Workspace, entao pedido de Editor ainda vence: arquivo vindo
  da busca (`shipyard:pending-editor-file`) e o item "Editor" do menu de
  projeto (`PENDING_EDITOR_VIEW_KEY` no sessionStorage)
- Em focus, a recuperacao de sessoes no boot nao reabre o painel — "aberto" ali significa cobrir o workspace
- Chat: o botao no cabecalho da ClaudeView liga `chatFull` — o SidePanel vira
  `flex-1`, o `<main>` some e o ChatPanel (`expanded`) preenche a altura com
  coluna de leitura (`max-w-3xl`, `text-sm`). Nao e persistido e zera quando a
  view desmonta. Com `<main>` oculto os terminais recebem `isActive=false`:
  um fit contra caixa de tamanho zero encolheria o PTY

### Tarefas: description vs prompt
- **description**: O QUE fazer, visao usuario/produto, sem referencias a codigo
- **prompt**: Analise tecnica — causas, arquivos, solucoes, checklist de implementacao
- O desfecho de uma tarefa done NAO vai mais no prompt: mora em `rootCause` +
  `resolution` (secao abaixo)

### Resolucao da tarefa (`rootCause` + `resolution`)
- Padrao desde a v1.30: toda tarefa done registra **o que foi feito**
  (`resolution`, obrigatorio) e, se for bug ou problema, **por que aconteceu**
  (`rootCause`: a causa, nao o sintoma). O usuario le isso depois para entender
  a tarefa sem abrir o codigo
- Quem grava: `complete_task` do MCP (`resolution` e required no schema;
  `summary` virou alias legado; sem resolucao a task fecha mesmo assim e a
  resposta traz `warning`), `update_task`, o curl final do "Run with AI"
  (`aiResolvePrompt.ts`), os prompts de copiar (`promptBuilder.ts`, mesmas
  frases) e o TaskEditor (bloco "Why it happened / What was done", visivel
  quando status = done ou ja ha conteudo)
- Quem le: `TaskOutcomeCard` no topo do TaskViewer, antes da descricao. Task
  done sem nada mostra o aviso tracejado com "Add" (nao esconder a lacuna).
  `getTaskOutcome` (`lib/taskOutcome.ts`) cai no formato antigo — ultima secao
  `— Summary` do prompt ou `## What was done` da descricao — marcado "from the
  task notes". O feed de atividade usa a 1a linha de `resolution`
- Fica fora do sync (Trello/ClickUp/Sheets nao leem os campos; o parse do
  pull jogaria qualquer secao nova dentro do prompt). Shipyard Cloud leva a
  task inteira. `replaceTasks` copia os dois do `existing`
- A busca (board, All Tasks, Ctrl+K e `search_tasks`) tambem procura neles

### Historico da tarefa (aba History do TaskViewer)
- `lib/taskHistory.ts` (`buildTaskHistory`) monta a linha do tempo do mais novo
  para o mais antigo a partir do que a task ja guarda: `createdAt`, volta ao
  Inbox (`inboxAt` depois da criacao), `inProgressAt`, `doneAt` (com a 1a linha
  de `resolution`), cada `— Note` do prompt (complemento do WhatsApp vira
  "Client follow-up"), anexos do inbox e comentarios do board, e "Edited"
  quando `updatedAt` passa de tudo isso. Status movido duas vezes so mostra a
  ultima vez: a task guarda um timestamp por etapa
- A aba existe em toda task. Aberta com complemento ainda nao visto
  (`needsReview` + `followUpAt`), o viewer **comeca no History**
- Depende do mesmo formato `— Note YYYY-MM-DD HH:MM` do feed de atividade

### Busca de tarefas (filtro do board)
- `lib/taskSearch.ts` e a fonte unica do filtro por texto: `parseSearchTerms`
  quebra a query em termos e `taskMatchesTerms` casa **todos** eles (AND) contra
  titulo + description + rootCause + resolution + prompt + context (mais um
  campo `extra`, usado na TasksPage para o nome do projeto). Nao escrever um
  filtro proprio por tela
- **Numero da tarefa**: `#378` casa so a tarefa 378 (nunca texto); `378` puro
  casa o numero ou o texto. Combina com outros termos (`#378 login`). O
  `search_tasks` do MCP segue a mesma regra
- O minusculo de cada task e cacheado num `WeakMap` pelo objeto: o
  structural sharing do react-query mantem a task estavel entre polls, entao
  cada versao da task e baixada uma vez so — nao trocar por `toLowerCase` por
  tecla
- `TaskSearchBox` fica colapsado num icone de lupa na toolbar do board e so
  expande ao clicar; **nunca colapsa com texto dentro** — filtro ativo tem que
  estar visivel. Esc limpa e fecha, o X limpa e mantem o foco
- Filtrar nao pode alterar dados: o reorder por drag usa `groupedAll` (lista
  **sem** filtro), porque `POST /tasks/reorder` joga pro fim tudo que nao vier
  na lista enviada — mandar so os visiveis embaralharia as tarefas ocultas
- Com filtro ativo a coluna Done ignora o corte de lidas/nao lidas: um match
  nunca pode ficar escondido atras de "Show N read"
- A busca e efemera (nao vai pro localStorage) e zera ao trocar de projeto ou
  milestone

### Busca global (Ctrl+K) e no conteudo (Ctrl+Shift+F)
- **Contexto primeiro**: projeto aberto (aba ativa, `useTabs().activeTabId`),
  depois os outros projetos do **mesmo cliente** (`category` = pasta-pai = pasta
  do cliente) e por fim o resto. `lib/searchRanking.ts` (`makeContextRank`,
  `rankTasks`, `rankProjects`) e a fonte unica no cliente — a paleta e a busca
  do painel lateral (`SearchView`) usam as mesmas funcoes. No server,
  `projectRanks` em `services/fileSearch.ts` faz o mesmo com `prefer`
- Tarefas na paleta: sem query, so abertas do contexto, mais recentes; com
  query, **todos os status** (done incluso, abaixo das abertas), por relevancia
  (`scoreTask`: numero > titulo > descricao/resolucao > projeto > prompt) +
  contexto + status. `#N` esconde projetos e arquivos
- Enter numa tarefa abre a aba do projeto **e** a tarefa: evento
  `shipyard:open-task` → `TaskViewerHost` (montado no Layout, como o
  `AiResolveHost`, porque a paleta desmonta ao fechar; Viewer e Editor sao
  `lazy()`)
- Nomes de arquivo: indice em memoria por projeto (`fileSearch.ts`, profundidade
  6, teto 40 mil entradas), TTL 60s com stale-while-revalidate — so a primeira
  busca de um projeto espera o walk. Rotas de arquivo que criam/renomeiam/
  copiam/apagam chamam `invalidateFileIndex`. Score: nome exato > stem > prefixo
  > inicio de palavra/camelCase > contem > caminho; varios termos casam no
  caminho
- **`SEARCH_EXCLUDED_DIRS`** (`fileSearch.ts`) e a lista unica de pastas que
  busca nenhuma abre: `node_modules`, `dist`, `build`, `out`, `release`,
  `target`, `.next`, `vendor`, `.venv` etc. Vale para o indice do Ctrl+K, para
  o nome solto clicado no terminal e para o Ctrl+Shift+F (no `git grep` vira
  pathspec `:(exclude,glob)**/<pasta>/**`, que pega tambem o `node_modules`
  que um repo esqueceu de ignorar). A arvore de arquivos tem a sua, mais curta
  (`IGNORE_NAMES` em routes/files.ts)
- Conteudo (`searchContent`): cada projeto vira **raizes** — a pasta do projeto
  e cada `subRepos` — e cada raiz e um `git grep -F|-P -I --untracked
  --max-count 20 -z`. Raiz sem git (a pasta do cliente) e varrida **so fora
  dos sub-repos**, listando em paralelo e lendo 16 arquivos por vez; pasta com
  `.git` achada no caminho (repo dois niveis abaixo, que a descoberta nao
  lista) vai para o `git grep` em vez de ser lida arquivo a arquivo. Antes
  disso uma pasta de cliente era lida inteira e em serie: 4,2 s no xifix sem
  nenhum resultado, contra 0,8 s agora
- As raizes rodam 8 por vez na ordem de contexto; quando as primeiras ja
  enchem a pagina (50 arquivos ou 500 linhas) o resto e cancelado (`AbortSignal`
  mata o git). Requisicao abandonada pelo cliente tambem mata (`reply.raw`
  `close`). Teto de tempo: 10 s, 20 s com `includeIgnored`; estourou, responde
  o que tem com `timedOut`. Sem resultado, os 43 repos levam ~2 s: e o custo
  de abrir processo no Windows, nao muda com mais paralelismo (medido de 4 a
  16) nem com `grep.threads`
- `includeIgnored` (botao de pacote / `Alt+I`): `--no-exclude-standard` e sem
  a lista acima. O store do pnpm (`node_modules/.pnpm`) fica fora sempre: o
  git segue os links dele no Windows e uma busca levou 266 s
- Opcoes no padrao do VS Code: `Aa` (Alt+C), palavra inteira (Alt+W, `-w`),
  regex (Alt+R, `-P`), so o projeto aberto (Alt+P), incluir ignorados (Alt+I).
  Ficam em `shipyard:content-search-options`. `buildMatcher` monta a mesma
  regex no server (coluna e trecho) e no client (destaque); PCRE recusando um
  padrao que o JS aceita cai na varredura
- **Duas fases**: com todos os projetos no escopo, o client pede antes so o
  projeto aberto (~0,2 s) e mostra; a resposta completa substitui. Reabrir a
  paleta mantem a ultima busca selecionada
- **Abrir um resultado leva a linha**: `openFileForProject(..., { reveal })` →
  `EditorTab.reveal` (`line`, `column`, `length`, `nonce`) → o
  `CodeMirrorEditor` seleciona o trecho e centraliza. A view nasce no efeito
  da propria lib, por isso o `onCreateEditor` guarda a view em estado. Antes o
  `line` era gravado e ignorado
- **Moldura unica** (`SearchPalette.tsx`): `PaletteShell`, `PaletteInput`,
  `OptionToggle`, `PaletteFooter`, `Highlight`, `Kbd`. As duas paletas usam
  essas pecas; nao desenhar header, rodape ou linha de resultado de novo
- `usePaletteToggle`: o atalho e lido por `event.code` (Caps Lock e teclado
  nao americano nao atrapalham) e **na fase de captura** — sem isso o
  CodeMirror via o Ctrl+Shift+F primeiro e abria a propria barra de busca.
  Abrir uma paleta fecha a outra. `openContentSearch(query)` abre o
  Ctrl+Shift+F ja com o texto: e a ultima linha do Ctrl+K ("Search ... in
  file contents")
- Ctrl+K: sem texto e um lancador (comandos, projetos, tarefas abertas); com
  texto, respostas primeiro e comandos filtrados pelo nome no fim. Prioridade
  e status vem de `taskVisuals`. Chave de linha leva a posicao: ha tarefas com
  o mesmo id e a chave repetida confundia a selecao
- Ctrl+Shift+F busca **todos** os projetos, ranqueados; o botao de pasta /
  `Alt+P` restringe ao projeto aberto
- Os dois palettes cancelam a requisicao anterior (`AbortController`) — uma
  resposta lenta nunca sobrescreve uma nova. Debounce 120ms (nomes) e 200ms
  (conteudo). Resultado que chega depois para a mesma busca mantem a linha
  selecionada; busca nova volta ao topo. Passar o mouse seleciona

### Dialogo de tarefa (TaskEditor)
- Um unico componente serve New Task e Edit Task. O caminho comum e so titulo:
  titulo + descricao + a linha `Priority/Effort/Status` ficam sempre visiveis;
  **Details (prompt) e subtasks vivem atras do disclosure** "Technical details and
  subtasks" — colapsado em tarefa nova, aberto sozinho quando a tarefa ja tem
  prompt ou subtasks (contador no rotulo quando fechado)
- Prioridade e status usam os icones/cores de `taskVisuals.ts`. Nao redefinir
  labels ou cores aqui
- **Ctrl/Cmd+Enter salva de qualquer campo** (Enter sozinho salva no titulo).
  Registrado em `lib/shortcuts.ts`
- A subtask ainda digitada no input entra no save — nao dependa do Enter.
  `POST /api/projects/:id/tasks` aceita `subtasks` e descarta entradas sem titulo
  (`sanitizeSubtasks` em routes/tasks.ts)
- "Keep open for the next task" (`shipyard:quick-create` no localStorage) mantem
  o dialogo aberto apos criar e **preserva priority/status** — so os campos de
  texto, effort e subtasks sao limpos
- O milestone alvo aparece como badge no titulo quando nao e o General

### Timestamps de Status (cascading)
Os timestamps sao cascading — etapas posteriores preenchem as anteriores automaticamente:
- `todo`/`backlog` → define `inboxAt`
- `in_progress` → define `inboxAt` + `inProgressAt`
- `done` → define `inboxAt` + `inProgressAt` + `doneAt`

**NUNCA remova timestamps existentes** ao editar tarefas. Ao mover entre colunas, adicione o novo sem apagar anteriores. Formato: ISO 8601 (`new Date().toISOString()`). Implementado via `buildCascadingTimestamps()` em taskStore.ts.

### Previsao de tarefas
- `taskForecast.ts` calcula sob demanda usando timestamps; estimativas nao sao persistidas nas tasks.
- Duracao de desenvolvimento = `inProgressAt` -> `doneAt`; espera = `inboxAt`/`createdAt` -> `inProgressAt`.
- Usa mediana e quartis (P25-P75), preferindo mesmo projeto + mesmo `effort`; depois usa effort global e fallbacks por projeto/prioridade/historico global (cache de 60s).
- Duracoes instantaneas/invalidas e acima de 180 dias sao ignoradas; tarefas em andamento usam duracao residual condicional.
- Tasks antigas sem effort continuam validas. `POST /api/claude/classify-task-effort` gera sugestoes sem receber status/timestamps/duracao; o usuario revisa e `POST /api/projects/:id/tasks/effort/apply` grava somente as selecionadas com `effortSource: backfill`.
- Endpoint: `GET /api/projects/:id/tasks/forecast?milestone=...`; mutations invalidam `['task-forecast', projectId]`.
- A resposta do forecast inclui `breakdown` para `inbox` (`todo`), `backlog`,
  `inboxAndBacklog` e `inProgress`; cada recorte soma estimativa restante e faixa
  P25-P75. O kanban exibe esses totais nos cabecalhos e no popover geral.

### Aba Review da tarefa (o que a IA fez)
- `GET /:id/git/task-review?since=&until=` responde numa chamada tudo que a
  revisao precisa: branch atual, commits da janela (cada um com os arquivos que
  tocou, via um unico `git log --numstat`), o agregado por arquivo e a contagem
  do que ficou sem commit na working tree
- A janela vai de `inProgressAt` ate `doneAt` + 15min (a folga cobre o agente que
  faz commit logo depois de marcar done). Tarefa sem `inProgressAt` nao mostra a
  aba — nao ha janela para revisar
- O diff de um commit so e buscado quando o usuario expande (`useCommitDiff`, que
  ja cacheia por hash). Nunca carregar todos os diffs de uma vez
- Se o repo nao existir ou o git falhar, a rota devolve `available: false` e a aba
  mostra um aviso — nunca 500
- `DiffView.tsx` (`DiffBlock`, `parseDiffByFile`, `DiffFileEntry`) e a fonte unica
  de renderizacao de diff, compartilhada com o `CommitDetailDialog`
- "Needs changes" chama `POST /:id/tasks/:tid/note` — anexa uma secao datada ao
  prompt (mesmo formato do `log_task_progress` do MCP, via
  `taskStore.appendPromptSection`) e move a task de volta para in_progress

### Feed de atividade no Dashboard (o que os agentes fizeram)
- `lib/activityFeed.ts` deriva a linha do tempo das ultimas 24h a partir da
  lista de tasks que o Dashboard ja busca: `inProgressAt` vira **started**,
  `doneAt` vira **completed**, e cada secao `— Note` do prompt vira uma
  entrada propria. Nao ha rota nova nem segunda cadencia sobre
  `['tasks','all']` — a query mais cara do app continua com o poll de 30s
- As notas so existem porque `appendPromptSection` grava
  `— Note YYYY-MM-DD HH:MM` (UTC) e, nas tasks antigas, `— Summary` (desde a
  v1.30 o "completed" mostra a 1a linha de `resolution`). **Mudar esse formato no
  server quebra o feed** — os dois lados tem que andar juntos. A task guarda
  um unico `updatedAt`, entao ler o prompt e a unica forma de ver uma nota
  como evento
- Task nao tocada desde o inicio da janela pula a varredura do prompt
  (`updatedAt < since`) — sem isso o build percorre o arquivo inteiro
- Ids de evento sao deduplicados: um arquivo de tasks ja veio com o mesmo id
  duas vezes e chave repetida quebra a lista do React
- `ActivityFeed.tsx` some sozinho quando o dia foi silencioso, mostra 6 linhas
  com "Show N more", e nomeia o agente **so quando nao e o default** (mesma
  regra das abas de terminal)
- Clicar numa linha abre o `TaskViewer` no proprio Dashboard. Ele e o
  `TaskEditor` entram por `lazy()`: o Dashboard e a rota inicial e nao pode
  carregar o painel de review e o diff no chunk de entrada

### Multi-repo Git (sub-repositorios)
- Projeto pode conter sub-pastas com `.git` proprio (ex: `client/` e `server/` dentro de `Sistema01/`)
- `detectSubRepos()` em projectDiscovery.ts escaneia 1 nivel de profundidade
- `subRepos` armazena caminhos relativos dos sub-repos encontrados
- Todas rotas git aceitam parametro opcional `subrepo` (query para GET, body para POST)
- O seletor de repo no Source Control e um **dropdown com filtro**
  (`RepoSelector` em GitPanel.tsx) — uma fila de tabs era ilegivel num painel de
  280px com 12 sub-repos. A escolha e lembrada por projeto em
  `shipyard:git-repo:{projectId}` e restaurada ao voltar pro projeto
- Cada linha do seletor mostra o que o repo ainda segura (`RepoPending`:
  arquivos sem commit e commits sem push, em `warning`; repo limpo nao mostra
  nada). So monta com o dropdown aberto e usa a chave do `useGitStatus` — o
  seletor fechado nao faz poll de 12 repos
- Query keys incluem `subrepo`: `['git-status', projectId, subrepo]`
- **Git fala em caminho relativo ao repo; editor e rotas de arquivo, relativo
  ao projeto.** `lib/repoPath.ts` (`toProjectPath` / `toRepoPath`) converte, e
  o `SingleRepoPanel` e quem traduz na saida para o editor. A aba do editor
  guarda o caminho **do projeto**; o `DiffTabContent` volta ao do repo para
  pedir o ref ao git. Sem isso, arquivo de sub-repo abria vazio: a leitura
  falhava e aba de diff engole o erro como "sem conteudo"

### Editor: preview
- `PREVIEW_KINDS` em EditorPanel: markdown (`.md`, `.mdx`, `.markdown`), HTML
  (iframe `sandbox="allow-scripts"`, sem same-origin) e SVG (como `<img>`,
  que nao roda script). Sempre a partir do texto do editor, entao mudanca nao
  salva aparece. Aba em diff nao tem preview; "Edit file" sai do diff

### MCP (servidor de ferramentas para agentes)
- `mcpServer.ts` expoe 29 tools. Cobertura: projetos, milestones (CRUD),
  tarefas (incl. `create_tasks`/`bulk_update_tasks`/`bulk_delete_tasks`/`reorder_tasks`),
  git (status/log/diff) e sync (`list_sync_integrations`/`sync_push`/`sync_pull`)
- `get_task` devolve tambem os comentarios e os metadados de anexo
  (`next_task` e `start_task` tambem levam os metadados);
  `get_task_attachment` abre **qualquer** anexo, de qualquer origem: grava o
  arquivo em `data/task-attachments/{projeto}/{task}/` (`taskAttachments.ts`) e
  devolve `path`. Imagem PNG/JPEG/GIF/WebP de ate 3,7 MB vem tambem inline
  (bloco `image`); outro tipo nesse bloco derrubaria a requisicao seguinte do
  agente, entao HEIC/BMP/SVG ficam so no caminho. Audio e video trazem `hint`:
  a transcricao e a descricao ja estao em `context`, sob `[id=...]`
- `data/task-attachments/` e cache: o original continua no Trello ou no inbox.
  Arquivo sai depois de 7 dias (varredura a cada download novo) e volta quando
  pedirem. Baixa em `.part` e renomeia, para download cortado nao passar por
  arquivo. Fora do Shipyard Cloud (`WATCHED`) e do `workspace-export`
- **Toda mutacao de task no MCP DEVE chamar `afterTaskMutation(projectId)`**
  (= `triggerAutoSync`). Sem isso o agente altera tarefas e o Trello/ClickUp
  fica desatualizado ate o usuario mexer na UI
- `complete_task` grava `resolution` (+ `rootCause` em bug) — ver "Resolucao
  da tarefa". Nao volta a anexar `— Summary` ao prompt
- `create_task`/`create_tasks`/`update_task`/`bulk_update_tasks` aceitam `effort`
  Fibonacci (1/2/3/5/8). Agentes DEVEM sempre atribuir/revisar effort pelo tamanho
  tecnico, nunca inferi-lo da prioridade
- `update_task`/`bulk_update_tasks` aceitam `milestoneId` (`'default'` = General)
- Tools read-only levam `annotations.readOnlyHint`; destrutivas, `destructiveHint`
- Ao adicionar tool: registrar em `MCP_TOOLS` **e** no `handleToolCall`, e atualizar
  a lista de permissoes da tela de consentimento OAuth em `routes/mcp.ts`

### Cache e Invalidacao (react-query)
- `staleTime` default: 3s (`main.tsx`) — evita refetch de tudo a cada foco de janela
- refetchInterval: 5s (git status, tasks do board), 30s (`['tasks','all']`, projects)
- `['tasks','all']` le TODOS os arquivos de tasks — e a query mais cara. Componentes
  sempre montados (GlobalSearch, CommandPalette) passam `useAllTasks({ enabled: open })`
- Mutations de tarefas DEVEM invalidar `['tasks', projectId]` E `['tasks', 'all']`
- Auto-pull so invalida quando houve mudanca real (created/updated), nunca a cada tick

### Performance (regras que nao podem regredir)
- `syncStore`: leituras vem do cache em memoria (`cachedStore`); o processo e o
  unico escritor. Nunca voltar a ler o JSON do disco por chamada
- `taskStore`: caminho de leitura NAO escreve. O backfill de `number` persiste
  uma unica vez, sob lock, e retorna a lista ja autoritativa
- `projectDiscovery`: o timer de git continua em 15s, mas cada repo decide se
  esta na vez (`gitPoll` em `refreshGitStatus`). Resultado identico 4 vezes
  seguidas → 60s; 8 vezes → 120s. Volta a 15s quando o resultado muda, quando
  o repo e usado pelo app (`gitService.touch`: toda mutacao via
  `invalidateStatus`, o fim de um `fetch` e a rota `git/status`), quando
  `.git` muda no disco (mtime/tamanho de `HEAD`, `logs/HEAD` e `index`) ou
  enquanto houver terminal aberto no projeto (agente editando nao deixa rastro
  em `.git`). **O sinal de disco so acorda mais cedo, nunca prova que nada
  mudou** — o `git status` de verdade sempre roda no fim da espera. Projeto
  sem `.git` so e rechecado a cada 180s (pega `git init` posterior).
  `git log -1` so roda quando `HEAD`/`logs/HEAD` mudam (`getLastCommit`); com
  `.git` arquivo (worktree, submodule) ou sem reflog roda sempre. Usa
  `gitService` (instancia compartilhada por repo = fila serializada).
  `status.current` ja da o branch — nao chamar `git.branch()`. Remote URL e
  sub-repos sao cacheados. Rota ou mutacao de git nova tem que passar por
  `invalidateStatus`/`touch`, senao o repo fica no poll lento
- `cliDetect`: CLI encontrado fica em cache por 6h; CLI ausente, 60s (instalar
  com o app aberto aparece em um minuto). Cada sondagem sobe `where` + o
  proprio CLI — nao voltar a TTL curto para o caso encontrado
- `gitService`: **`fetch` nunca bloqueia uma rota**. Ele fala com a rede (um
  remote lento ou um prompt de credencial travava `git/status` por dezenas de
  segundos — medido em 80s num sub-repo), roda numa instancia SimpleGit propria
  (fila separada da de leitura), com `GIT_TERMINAL_PROMPT=0` e dedupe por repo.
  A rota de status dispara com `void` e o poll de 5s pega o novo ahead/behind
- `gitService.getStatus`: cache de 2,5s por repo + dedupe de chamadas em voo —
  o painel (5s), o refresh de projetos (15s) e o task review pediam o mesmo
  `git status` e enfileiravam no mesmo repo. **Toda mutacao chama
  `invalidateStatus`** (senao a UI mostra estado velho depois de um stage)
- `lib/prefetch.ts`: passar o mouse numa aba/linha de projeto ja busca tasks e
  git status daquele projeto (cooldown de 10s). As chaves tem que espelhar
  `useTasks`/`useGitStatus` — chave diferente enche cache que ninguem le
- `logService`: escritas em disco sao bufferizadas (flush 200ms / 64 linhas)
- **Aviso que se repete a cada ciclo usa `log.warnThrottled(chave, ...)`**:
  uma linha por chave a cada 10 min (push ao Trello, 5 min). Ate 2026-11, 58%
  do `server.log` eram as mesmas falhas do Trello e do medidor de uso
- Medidor de uso: depois de um 429, 10 min sem perguntar (`backoffUntil`),
  servindo a ultima leitura como `stale`
- Comentarios do Trello: no maximo uma busca a cada 2 min por board
  (`boardComments`, cache por `boardId`, compartilhado entre projetos que
  apontam para o mesmo board); falha reaproveita a ultima lista
- Componentes de lista (`TaskItem`, `SortableTaskItem`, `TaskRow`) sao `React.memo` —
  o structural sharing do react-query mantem `task` estavel entre polls
- Editor (CodeMirror), terminal (xterm) e markdown sao `lazy()`. **Nao** usar
  `manualChunks`: agrupar vendors puxa modulos compartilhados para o entry chunk

### Acesso local (seguranca)
- A API le arquivos e abre terminal: alcancar o server equivale a rodar codigo na
  maquina. **A fronteira e a propria maquina**: `SHIPYARD_HOST` default
  `127.0.0.1`, e o server recusa subir em host que nao seja loopback. Nao ha
  login nem token na API: processo do mesmo usuario ja le `data/`
- Sobra uma porta de entrada, a pagina aberta no navegador. `localAccess.ts`
  (`rejectionReason`) fecha, num hook `onRequest` registrado antes das rotas e do
  CORS, entao vale para preflight e upgrade de WebSocket:
  **Host** so loopback (DNS rebinding), **Origin** so a da propria porta (mais
  a do Vite quando a porta e 5420; `null`, do iframe sandbox do preview, cai
  aqui) e **Sec-Fetch-Site** so `same-origin`/`none`, com excecao de navegacao
  de topo (`<img src>` nao manda Origin). Sem Origin passa: agente, hook e curl
- Nao reabrir o CORS para cliente MCP de navegador nem por rota: a spec do MCP
  exige checar Origin. Cliente MCP em Node nao manda Origin
- `POST /authorize` e a tela de consentimento so aceitam `redirect_uri`
  registrado (`isRegisteredRedirect`; porta loopback pode variar, RFC 8252), e a
  tela escapa tudo que o cliente declarou

### Terminais (multiplataforma)
- **Windows**: `wt.exe` + `cmd.exe /k` (NAO bash — causa erro WSL)
- **Linux**: `gnome-terminal --title --working-directory` + `bash -c "cmd; exec bash"`
- **macOS**: `osascript` (Terminal.app)
- Terminal integrado: xterm.js + node-pty (optional dep) + WebSocket

### Terminal integrado — copiar/colar e performance
- **Colar SEMPRE via `term.paste()`** (client). Ele converte `\n` → `\r` e aplica
  os marcadores de bracketed paste (`\x1b[200~`…`\x1b[201~`) quando o programa os
  pediu. Enviar o texto cru pelo WebSocket faz o Claude CLI ler cada `\n` como
  Enter e submeter linha a linha
- **Caminho de arquivo impresso e clicavel** (`lib/terminalLinks.ts`,
  `registerLinkProvider`): `C:\x\y.ts`, `src/a.ts:12`, `./x`, `~/x`, `file://` e
  nome solto com linha (`TaskRail.tsx:121`). Linhas quebradas pela largura
  sao juntadas antes de procurar; URL web fica com o `WebLinksAddon`. O clique
  chama `POST /api/terminal/sessions/:id/open-path`: relativo parte do `cwd`
  da sessao, nome solto e procurado no indice do projeto da sessao, arquivo
  dentro de um projeto conhecido (o mais fundo vence) volta como `editor` e
  abre no Editor (`openFileForProject`); pasta, arquivo fora de projeto ou
  **Ctrl/Cmd+clique** abrem no app do sistema (`openFolder`). **Arquivo que
  executa** (`RUNNABLE_EXT`: exe, bat, cmd, ps1, js, vbs, lnk, msi...) so e
  mostrado na pasta (`revealInFolder`), nunca aberto: um link OSC 8 pode
  esconder um `setup.exe` atras de "README". Caminho de rede (`\\servidor`)
  e recusado antes do `stat` (o Windows mandaria o hash NTLM). Hyperlink OSC 8
  passa pelo `linkHandler` do xterm: `file://` vai pela mesma rota, http no
  navegador. Ainda nao pula para a linha
- Botao direito: copia se ha selecao, senao cola. Botao do meio cola.
  Com mouse tracking ligado (Claude CLI), selecionar exige **Shift**+arrastar
- Imagens coladas com Ctrl+V sao salvas temporariamente em `data/terminal-clipboard/`
  e o caminho absoluto e inserido no prompt; limite de 10 MB e limpeza oportunista
  apos 24h
- `safeChunks()` (server) nunca corta um par surrogate nem uma sequencia de escape.
  Cortar `\x1b[201~` ao meio prende o CLI em bracketed-paste e engole o prompt
- Toda escrita no PTY passa por uma **fila por sessao** — sem ela uma tecla
  digitada cai no meio de um paste em andamento
- Saida do PTY e agrupada por ~8ms antes de ir pro WebSocket (um redraw de TUI
  gera centenas de chunks minusculos)
- Renderer WebGL com fallback automatico para DOM (`attachRenderer`)
- **O xterm e o dono do scrollback e dos modos do terminal** (tela alternativa,
  mouse tracking, bracketed paste): o programa liga uma vez e nao repete. Por
  isso o TerminalPanel **esconde** o conteudo quando fecha (`hidden`), nunca
  desmonta — um xterm novo nascia sem mouse tracking e a roda parava de rolar o
  Claude Code em `tui: fullscreen` depois de uma ida ao Board (a tela parecia
  certa porque o ConPTY repinta no resize). Para xterm criado depois (reload),
  `trackTerminalModes` (terminalService) guarda os modos ligados e o WS manda
  `terminalModePreamble` antes de qualquer saida

### Indicador de "esperando resposta" no terminal Claude
- `startOutputWatcher` (terminalService.ts) roda em **toda** sessao e classifica
  em `busy` / `awaiting-input` / `idle` / `finished`. So **observa**: nunca
  escreve no PTY, nunca toca na fila de escrita nem no flag `injecting` —
  escrever ali corromperia um paste em andamento
- **Quem decide que ha Claude ali e a tela, nao o tipo da sessao**: o usuario
  abre um shell e digita `claude`. Duas fontes: o **titulo do terminal** (o CLI
  escreve `OSC 0` com `✳ Claude Code`) e `CLAUDE_SCREEN_RE` (marcas na tela). O
  watcher fica **mudo** ate uma delas aparecer — terminal comum nunca pisca
- **O titulo tambem diz se ha execucao**: o glifo na frente e `✳` em repouso e
  um spinner (`◐`, `◑`...) enquanto trabalha. Spinner = `busy` + `working`
- `finished` e o `idle` que interessa: o CLI voltou ao prompt vazio **depois de
  receber trabalho**. Quem separa os dois e `session.working`, ligado pela
  injecao de prompt, pelo spinner do titulo e por input do usuario com Enter, e
  desligado ao anunciar. O anuncio e unico: o proximo so vem com trabalho novo
- **`awaiting-input` e `finished` sao pegajosos**: so input de verdade ou uma
  execucao nova os tira. Saida sozinha **nao** volta para `busy` — o TUI
  repinta parado, e tratar isso como "voltou a trabalhar" apagava o aviso antes
  de alguem ver. Pelo mesmo motivo `noteSessionInput` ignora as respostas
  automaticas do xterm (foco, posicao do cursor, device attributes, mouse):
  ninguem digitou aquilo
- **Pergunta em prosa conta como pergunta**: uma execucao que termina com `?`
  nas ultimas linhas acima da caixa vira `awaiting-input`, nao `finished`
  (`asksSomething`). Dialogo de permissao e opcoes numeradas continuam em
  `DECISION_RE`
- A classificacao roda sobre a saida **limpa** (`cleanTerminalOutput`) e so
  sobre as ultimas 15 linhas. **Vale a marca desenhada por ultimo, nao a
  presenca**: um pedaco assentado guarda todos os frames desde o anterior, e
  uma execucao curta cabe inteira nele (`esc to interrupt` e o prompt final
  juntos). Testar so presenca prendia a sessao em `busy`
- `IDLE_PROMPT_RE` aceita a regua colada na frente do prompt
  (`────────❯ Try "..."`): a regua tem a largura do terminal, que quebra a
  linha sozinho sem emitir quebra. Sem isso um CLI recem-aberto nunca era lido
  como parado
- Sessao com prompt injetado: o watcher e ligado **na criacao** com
  `watchHold` (para ver o titulo que o CLI escreve assim que o prompt cai) e so
  comeca a julgar a tela em `releaseOutputWatcher`, quando a injecao termina —
  durante a espera o CLI mostra prompt ocioso e daria falso `idle`. Bug
  antigo: o reconhecimento da tela zerava `working` tambem nessas sessoes, e
  task rodada pelo "Run with AI" nunca avisava que tinha terminado
- **Remote Control** (`claudeRemoteControl` em settings, desligado por padrao): sessoes do Claude
  nascem com `--remote-control "<projeto> #N"` e aparecem em claude.ai/code e no app, de onde se
  acompanha e responde. O Shipyard nao repassa terminal pela internet
- Digitar `claude` e dar Enter conta como input e ligaria `working`, entao o
  reconhecimento do CLI **zera `working`** (fora de `watchHold`): subir o CLI
  nao e trabalho
- **So o que submete conta como resposta** (`noteSessionInput`): Enter, ou,
  num dialogo, digito e Esc. Seta e rascunho digitado nao tiram o aviso — antes
  cada tecla virava `busy` e a pergunta piscava. `session.asking`
  (`dialog` | `prose`) diz de que tipo e a espera
- `DECISION_RE` casa tambem o **rodape** do dialogo (`Enter to confirm`,
  `Enter to select`, `Esc to cancel`): ele e a ultima linha de todo dialogo,
  entao continua a vista quando a lista e mais alta que as 15 linhas lidas, e
  ha dialogo sem numero nenhum ("Yes, I trust this folder"). Era assim que uma
  pergunta pendente aparecia como "trabalhando"
- **O titulo e a melhor testemunha de "nada rodando"** (`session.resting`):
  um Esc devolve o prompt enviado para a caixa, entao a tela nao mostra prompt
  vazio, e um pedaco pode terminar num `esc to interrupt` velho
- Titulo **vazio** = o CLI saiu (`markCliGone`): estado volta a `null` (shell
  comum). `goneUntil` ignora por 5s os ultimos frames, que ainda trazem as
  marcas do CLI
- Sessao de outro agente (Codex, Aider...) **nao recebe estado**: nada do que
  lemos vale para a tela deles e a aba ficava em `busy` para sempre
- Tudo sai por **um fluxo SSE**, `GET /api/terminal/events`
  (`onSessionEvent`): `snapshot` ao conectar, depois `state` / `label` /
  `exit`. O socket de um terminal so existe com ele montado, e timer de janela
  minimizada e estrangulado pelo Chromium ate 1 tick por minuto — por isso nao
  ha mais poll nem frame de estado no WS. O `EventSource` reconecta sozinho e
  cada conexao recomeca do snapshot
- O `pty.onExit` do **service** fecha a sessao e emite `exit`; antes so o WS
  ouvia, e processo que morria com o painel fechado ficava zumbi
- No client: `state` no `GlobalTab` (o que o CLI faz) + `awaitingInput` /
  `finished` (ainda nao visto). `tabStatus()` reduz a um `SessionStatus`.
  Pergunta fica acesa ate ser respondida, mesmo na aba aberta; "terminou" some
  quando a aba e vista

### Hooks do Claude Code (fonte primaria do estado)
- Ler a tela e inferencia. Sessao Claude aberta pelo Shipyard sobe com
  `--settings data/claude-hooks/{sessionId}.json` (`claudeHooks.ts`): hooks
  `type: http` que postam em `POST /api/terminal/hook/:sessionId`. Nada em
  `~/.claude` nem no projeto e tocado; o arquivo some com a sessao e a pasta e
  varrida no boot
- Eventos e o que viram (`handleClaudeHook`): `UserPromptSubmit` → `busy`;
  `PreToolUse` de `AskUserQuestion|ExitPlanMode`, `PermissionRequest` e
  `Elicitation` → `awaiting-input` (dialog); `Stop` → `finished`, ou
  `awaiting-input` (prose) quando `last_assistant_message` termina em `?`
  (`endsWithQuestion`, ultimas 3 linhas); `StopFailure` → `finished`;
  `SessionEnd` (menos `reason: clear`) → sem estado
- **So esses eventos**: cada hook e um request que o CLI espera. Nao registrar
  `PostToolUse` nem `PreToolUse` geral — tool de subagente em paralelo
  apagaria uma pergunta pendente. `Notification: permission_prompt` chega 6s
  depois do dialogo e marcaria pergunta ja respondida
- A rota responde `{}` na hora: qualquer corpo seria lido como decisao sobre a
  tool
- **Hook e titulo chegam por canais diferentes** (HTTP e PTY) e em qualquer
  ordem: spinner no titulo ate 1,5s depois de um hook de parada
  (`HOOK_TITLE_GRACE_MS`) e o frame anterior, nao trabalho novo
- Com `session.hooked` o leitor de tela so cobre o que hook nenhum anuncia:
  dialogo desconhecido (so enquanto a aba diz `busy`), Esc e comando de barra
  (titulo em repouso + `busy` → `idle`). Enter nao vira `busy` ali — quem diz
  e o `UserPromptSubmit`
- `claude` digitado a mao num shell nao tem `--settings`: segue so pela tela
- Verificado no CLI 2.1.289. `SessionStart` nao chega por hook http

### Avisos de sessao (som, notificacao, barra de tarefas)
- `lib/sessionAlerts.ts` + cartao em Settings > Preferences. Por evento
  (`question` / `finished`) tres canais: som, notificacao e barra de tarefas.
  Fica em `shipyard:session-alerts` (localStorage — e desta maquina)
- Quem dispara e um efeito no TerminalPanel que compara o `state` de cada aba
  com o anterior. **Vale a mudanca**: estado que ja estava la no load e aba
  vista pela primeira vez nao sao noticia (`alertsArmedRef`)
- "Olhando" = aba no pane **e** painel aberto **e** `document.hasFocus()`
  (`isWatching`). Janela minimizada ou atras de outra nao conta — a aba
  ativa tambem ganha o "terminou" e o aviso sai. Voltar o foco limpa
- Olhando: nada, ou so o som se `whenWatching`
- Desktop: IPC `session-alert` → `Notification` do Electron (`silent`, o som
  e nosso) + `flashFrame`; o clique manda `session-alert-click` e o renderer
  emite `shipyard:focus-terminal`. Navegador: Web Notification (pede
  permissao ao ligar) e `●` no titulo da aba
- Sons em `lib/sounds.ts` (`playSessionSound`): pergunta = a mesma nota duas
  vezes; terminou = tres notas subindo. Tem que dar para distinguir sem olhar
- `backgroundThrottling: false` na janela: agente trabalha com ela minimizada

### Ultimo terminal por projeto
- `shipyard:terminal-last-by-project` (`{ projectId: sessionId }`), gravado
  quando a aba ativa muda. Voltar a um projeto reabre a sessao que estava
  aberta nele; sem lembranca (ou sessao fechada), a primeira viva

### Retomar conversas do Claude depois de reiniciar
- Depois de um reboot nenhum terminal sobrevive. `claudeConversations.ts` le
  os transcripts do proprio Claude Code (`~/.claude/projects/<cwd com todo
  nao-alfanumerico virando ->/<id>.jsonl`): titulo (`custom-title` vence
  `ai-title`), `last-prompt` e `permission-mode` (`bypassPermissions` = YOLO),
  lendo so os ultimos 256KB e com cache por mtime. Nao guardamos copia
- O que guardamos e **quais conversas estavam numa aba**
  (`data/claude-conversations.json`): todo hook traz `session_id`, e
  `handleClaudeHook` mantem `session.claudeSessionId` (muda no `/clear`). A
  entrada so sai quando o usuario fecha a aba (`DELETE` da sessao) — desligar
  o PC mata os PTYs sem passar por essa rota, entao a lista sobrevive
- `POST /api/terminal/sessions` com `resume` roda `claude [--dangerously-skip-permissions] --resume <id>`
  no cwd onde a conversa rodou (o Claude so acha a conversa a partir dele),
  ja com o titulo na aba e sem mover a task para In Progress
- `ResumeConversations` aparece no Dashboard (todos os projetos, "Reopen N
  tabs") e no estado vazio do painel de agentes. Em focus o painel fecha em
  projeto sem sessao; por isso, uma vez por projeto apos o boot, ele abre se
  houver conversa "open at close"

### Abas do terminal: nome, ordem e split
- O nome de uma aba nao e uma string so: o server guarda `projectName`,
  `typeLabel`, `taskTitle`/`taskNumber`, `customTitle` e `summary` na sessao, e
  `describeTab()` (TerminalPanel) escolhe nessa ordem —
  **customTitle > task > summary > tipo**. O `title` antigo
  (`[Projeto] Shell`) so serve de fallback para sessao velha
- Aba de task abre com o numero: `#12 Titulo` (com `Projeto ·` so fora de um
  projeto, onde a fila e global). O truncamento come o fim do rotulo, nunca o
  numero
- **Aba de Claude sem task usa o titulo que o proprio Claude Code da ao
  terminal** (`OSC 0`, lido em `readTitles`): o assunto da conversa, um segundo
  depois do primeiro prompt, na lingua do usuario e sem chamada de IA. So vale
  depois que o terminal se apresentou como `Claude Code` (`session.titled`) —
  qualquer programa pode por um simbolo na frente do titulo. Com `titled` o
  resumo por IA nao roda: ele so via o banner e escrevia "Claude Code session
  started"
- Rotulo novo vai por WS (`{ type: 'label', summary }`, `setLabelListener`) e
  cai na aba na hora; o poll de sessoes cobre o terminal desmontado
- Sessao aberta para uma task recebe titulo e numero da task **no server**
  (`POST /api/terminal/sessions` le a task) — sobrevive a refresh sem o client
  carregar nada
- Shell e dev sem task ganham um rotulo escrito pela IA a partir da saida do
  proprio terminal (`terminalSummary.ts` + `startSummaryWatcher`). Regras que nao podem
  cair: so tipos `shell`/`dev`/`claude`/`claude-yolo` (aba de Claude tambem —
  "Claude" diz tao pouco quanto "Shell" quando ha tres abertas), so depois de
  3s de silencio e 120 chars novos,
  no maximo uma chamada a cada 45s por sessao, **uma chamada por vez no
  processo inteiro** (fila em terminalSummary) e a sessao sai do watcher depois
  de 2 falhas. Desliga em Settings > AI (`terminalAiTitles`)
- `cleanTerminalOutput` transforma `ESC[nC` (mover para a direita) em n
  espacos: a TUI do Claude Code desenha **todo** espaco assim, e descartar a
  sequencia gruda a tela inteira numa palavra so (`fixlinterrors`) — era isso
  que estragava o rotulo escrito pela IA
- `cleanTerminalOutput` existe porque o ConPTY **move o cursor** em vez de
  escrever `
`: sem transformar `ESC[linha;colH` em quebra de linha, um
  `git status` inteiro vira uma linha so. E o `
` do CRLF tem que sair antes
  do split de redraw, senao o texto da linha some com ele
- Renomear: duplo clique na aba ou "Rename tab" no menu. Campo vazio devolve a
  aba ao nome automatico. O nome vai pro server (sobrevive a refresh)
- O tooltip da aba e o `title` nativo, como nas abas de projeto: um Tooltip do
  Radix em volta do trigger **engole o clique direito** que abre o menu
- Abas dividem a largura (`basis-0 flex-1`), truncam e sao reordenaveis por
  drag (mesmo gesto das abas de projeto)
- A aba aberta tem que ser achada num relance numa fila de oito: fundo aceso,
  `font-medium` e uma regua neutra de 2px no topo (`before:`). Neutra de
  proposito — cor ali brigaria com o numero do pane no split
- Fechar uma aba leva o workspace para o projeto da aba vizinha
  (`followTabProject`) — antes o terminal trocava e o projeto ficava para tras
- No split, a cor vive **so** no numero do pane (1 azul / 2 verde) e na regua
  do topo do pane focado. Nada de anel colorido em volta da aba: ao lado das
  abas de projeto, neutras, aquilo virava ruido

### Atalhos globais e comportamento das abas
- `useGlobalShortcuts` (chamado em `LayoutInner`) e a casa dos atalhos que valem
  para o app inteiro: **Ctrl+W** (fecha aba), **Ctrl+N** (nova tarefa) e **?**
  (overlay de atalhos). Atalhos de um componente continuam com o dono
  (Ctrl+K, Ctrl+Shift+F, Ctrl+`, Ctrl+S) — registrar duas vezes dispara duplo
- Ctrl+W com o terminal em foco **nao** e capturado: no shell essa tecla e
  delete-word e roubá-la quebra a edicao da linha
- Ctrl+W dispara `shipyard:close-editor-tab` como evento **cancelavel**: o
  EditorPanel cancela quando fecha um arquivo (passando pela confirmacao de
  alteracoes nao salvas); se ninguem cancelar, fecha a aba de projeto
- Ctrl+N deixa `shipyard:pending-new-task` no sessionStorage alem de emitir o
  evento — o TaskBoard so monta no modo tasks e sem a flag o evento se perde
- Fonte unica dos atalhos exibidos: `client/src/lib/shortcuts.ts` (`SHORTCUTS`)
- As tres barras de abas (projeto, editor, terminal) seguem as mesmas regras:
  botao do meio fecha, botao direito abre menu de contexto, e ao fechar a aba
  ativa a **adjacente** assume
- Ctrl+W / Ctrl+N sao reservados pelo navegador: so funcionam no app desktop.
  Itens de menu no Electron usam `registerAccelerator: false` (o renderer e quem
  trata) e no macOS o `role: 'close'` foi trocado por item proprio, senao o
  Cmd+W fecharia a janela antes de chegar no renderer

### Menus de contexto de projeto
- `ProjectContextMenu` e o menu unico de projeto, usado no card do Dashboard, na
  linha da sidebar, na aba de projeto e no botao Claude da toolbar. Ordem fixa:
  Workspace · Editor · Claude (+ variante skip permissions) · Dev · Shell ·
  Pasta · Repositorio · Cloud · Favorito · Settings
- `useProjectLaunch` e o unico caminho de launch: prefere o terminal integrado
  (evento `shipyard:open-terminal`), cai para o nativo, compartilha a preferencia
  `shipyard:skipPermissions` entre todos os pontos e padroniza os toasts.
  Nao duplicar essa logica por componente

### AI Backend (multi-provider, CLI-first)
- `aiBackend.ts` e o UNICO ponto de entrada para features de IA server-side
  (chat, commit message, analyze-task, bulk-organize, manage-tasks)
- Tres provedores: **claude**, **openai**, **gemini**. O usuario escolhe o
  preferido em Settings > AI (`preferredProvider`); a cadeia e
  `[preferido, ...demais na ordem de AI_PROVIDERS]`. Se o preferido nao tem
  backend usavel (ou falha), o proximo assume — features nunca dependem de um so
- Dentro de cada provedor a ordem e sempre **CLI primeiro** (roda na assinatura,
  custo zero por token), API key como fallback pago:
  - claude: token OAuth (`~/.claude/.credentials.json`, `Authorization: Bearer` +
    `anthropic-beta: oauth-2025-04-20`, NUNCA `x-api-key`) → `claude -p` → key
  - openai: `codex exec --json` → key (`api.openai.com/v1/chat/completions`)
  - gemini: `gemini -p` → key (`generativelanguage.googleapis.com`, header
    `x-goog-api-key` — nunca a key na URL)
- 429 nao aborta a cadeia: fica guardado e so e relancado se **nenhum** provedor
  responder. `options.provider` forca um provedor e desliga o fallback
- NUNCA ler API key de env var (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`,
  `GEMINI_API_KEY`) — pertencem a outras ferramentas
- `generateText()` para one-shot, `streamText()` para chat SSE. Novas features de
  IA DEVEM usar aiBackend, nunca chamar um provedor direto
- Modelos: `FAST_MODELS` (one-shot) e `CHAT_MODELS` (chat / default ao salvar
  key) em `aiConfigStore.ts`. O modelo salvo so vale para o caminho da API key —
  CLI usa o modelo da conta
- OpenAI: modelos `gpt-5*`/`o*` exigem `max_completion_tokens`; os demais,
  `max_tokens`. `isReasoningModel()` decide

### Credenciais de IA (`ai-config.json`)
- `aiConfigStore.ts` guarda `{ preferredProvider, providers[p] = { apiKey, model,
  maxTokens } }` cifrado com AES-256-GCM (`data/.claude-key`), cache em memoria +
  escrita serializada e atomica (tmp + rename), como os outros stores JSON
- Migracao automatica do `claude.json` antigo na primeira leitura (mesma chave de
  cifra, entao o ciphertext e reaproveitado). O arquivo legado so e apagado
  quando o usuario remove a key do Claude — senao ela ressuscitaria no proximo
  boot frio
- `claudeService.ts` virou so o cliente Anthropic; as credenciais vivem no store

### Deteccao de CLIs (`cliDetect.ts` / `cliRunner.ts`)
- `detectCli(bin)` resolve **como** lancar o CLI e cacheia por 6h (60s se nao achou), devolvendo
  `{ command, prefixArgs }`
- **Windows**: npm instala CLI como shim `.cmd` e o Node se recusa a spawnar
  `.cmd` sem shell; passar pelo shell estragaria prompt multilinha. Entao o shim
  e lido e o entry JS que ele aponta e chamado direto (`node <entry>`), o que
  mantem os argumentos verbatim. Sem isso, `codex` e `gemini` ficam invisiveis
- `runCli`/`streamCli` centralizam spawn, timeout por inatividade, hard timeout,
  stdin e cwd. `claudeCliService` tambem passa por eles
- Prompt do codex vai por **stdin** (`codex exec ... -`); `--skip-git-repo-check`
  cai fora automaticamente se a versao instalada nao conhecer a flag

### Parsing de resposta estruturada (`aiJson.ts`)
- `parseJsonResponse()` e compartilhado por todas as rotas de IA. Cada provedor
  erra diferente: Claude poe prosa antes, OpenAI cerca em ```json, Gemini as
  vezes abre com `<thinking>`. A funcao vai do estrito ao tolerante (parse direto
  → tira fences → tira bloco de raciocinio → extracao por profundidade de chaves
  → conserta virgula sobrando e chave sem aspas)
- Rota de IA nova DEVE usar essa funcao, nao um `JSON.parse` proprio

### Medidor de uso da assinatura
- `claudeUsage.ts` le `GET https://api.anthropic.com/api/oauth/usage` com o token
  OAuth do CLI (mesmo endpoint que o `/usage` do proprio CLI usa)
- **Endpoint nao documentado**: pode mudar de forma ou sumir. Toda falha degrada
  para `{ available: false }` e o widget some — nunca quebra a UI
- So expoe **percentual** de utilizacao (`limit_dollars`/`used_dollars` vem `null`
  em planos de assinatura). Nao ha contagem de tokens nem de dolares
- Ler o array generico `limits[]` (kinds: `session`, `weekly_all`, `weekly_scoped`),
  nao os campos nomeados de topo — junto deles vem codinomes internos (`tangelo`,
  `iguana_necktie`…) que chegam `null` e nao tem significado estavel
- 429 nesse endpoint = throttle do medidor, **nao** limite do plano estourado.
  Nesse caso serve a ultima leitura boa (`stale: true`) por ate 10min
- Cache de 60s no server + `refetchInterval` de 60s no client. A janela de 5h
  anda devagar; nao vale poll mais agressivo
- `ClaudeUsageBadge` na barra do topo: anel = janela de 5h (a que trava a
  sessao de trabalho); popover abre o detalhe. Cor por severidade: <75% neutro,
  75-89% `warning`, >=90% `destructive`

### AI Task Management (Claude CLI)
- `claudeCliService.ts`: detecta e executa Claude CLI (`claude`) como subprocess
- `aiResolvePrompt.ts`: monta prompt para Claude resolver UMA tarefa (inclui contexto do projeto + task + MCP tools disponiveis)
- `aiManagePrompt.ts`: monta prompt para Claude gerenciar MULTIPLAS tarefas a partir de texto livre
- Auto-close: TerminalPanel detecta quando sessao AI termina e marca task como done se Claude nao o fez
- Prompt reforça que Claude DEVE atualizar status da task via MCP ao concluir
- **"Run" roda direto** (desde a v1.34: na gravacao de 2026-11-03 o usuario
  disse que quase nunca usa contexto extra). **Shift+clique** abre o
  `AiResolveDialog`, onde se escreve uma decisao ou contexto so para aquela
  execucao e se escolhe o agente. O texto vai no corpo de
  `POST /:id/tasks/:tid/ai-resolve` e vira a secao `## User decision feedback`
  do prompt, declarada como instrucao que prevalece sobre a descricao. Vale no
  board, na TaskRail e na paleta
- `useAiResolve` e o unico caminho que monta o prompt e dispara
  `shipyard:open-terminal`. A paleta (Ctrl+K) desmonta ao fechar, entao manda
  evento para o `AiResolveHost` (montado no Layout): `shipyard:run-task` roda,
  `shipyard:run-task-with-agent` abre o dialogo
- No cartao do board o **Run fica embaixo a esquerda**, ao lado do numero, e
  aparece no hover para tarefas `todo` e `in_progress`. Nao volta para a barra
  de icones do canto (copiar/duplicar/editar/apagar): rodar move a tarefa e abre
  um agente, e nao pode estar a um clique errado de "copiar"

### Agentes de codigo (qual CLI roda a task)
- `agentRegistry.ts` e a fonte unica: 6 builtins (Claude Code, Codex, Aider,
  Gemini CLI, OpenCode, Cursor CLI) + os que o usuario cadastra em Settings
  (guardados em `settings.json` como `customAgents`, com `defaultAgent`)
- `task.agent` guarda o id escolhido; vazio = `defaultAgent` = `claude`.
  `replaceTasks` copia o campo do `existing` — sem isso todo pull de sync apaga
- `buildAgentLaunch()` monta a linha de comando. O template de args aceita
  `{cwd}`, `{taskFile}` (arquivo com o prompt inteiro, em `data/agent-prompts/`,
  limpo apos 24h) e `{task}` (prompt em uma linha, entre aspas do shell)
- **Claude Code recebe o prompt como argumento** (`claude [opcoes] -- <prompt>`,
  `promptAsArgument`): o proprio CLI envia quando sobe, a sessao continua
  interativa e nao ha o que adivinhar pela tela. O prompt vai para um arquivo em
  `data/agent-prompts/` e o shell o le de volta como um argumento so
  (`(Get-Content -Raw ...)` no PowerShell, `"$(cat ...)"` no resto). Antes ele
  era colado no CLI ja aberto, e um palpite errado sobre "pronto" deixava a
  tarefa colada sem enviar, ou nem colada
- No Windows o arquivo ja vai escapado (`escapeForPowerShellArg`): o PowerShell
  5.1 nao escapa aspas ao chamar um .exe e so poe aspas em volta quando acha
  espaco fora de um par de `"` — dai o espaco na frente. Testado com aspas,
  barra antes de aspas, barra no fim e prompt que comeca com hifen (o `--`
  existe por isso). **Nao trocar o shell do terminal sem refazer esse teste**
- Esse caminho exige o `claude.exe` nativo e prompt de ate 20 mil caracteres
  (o Windows limita a linha de comando a 32.767). CLI instalado por npm (shim
  `.cmd`, que passa pelo cmd.exe e corta o argumento na primeira quebra de
  linha) ou prompt maior caem na injecao
- **Os outros builtins sobem vazios e o prompt e digitado neles**
  (`injectPromptWhenReady`), que preserva quebras de linha. Com
  `{task}`/`{taskFile}` a sessao e one-shot e nao ha injecao
- Sessao que sobe com o prompt no argumento comeca em `watchHold`; o hook
  `UserPromptSubmit` solta, e um timer de 10s (`LAUNCH_HOLD_MS`) cobre o CLI que
  nao chega la — o dialogo "trust this folder?" aparece antes do prompt e vira
  `awaiting-input`
- Aspas por shell (PowerShell no Windows, sh no resto). Comando com espaco no
  caminho vira `& 'caminho'` no PowerShell
- Escolha do agente: `AgentSelect` no TaskViewer (grava na task) e no
  `AiResolveDialog` (so aquela execucao). O id viaja no evento
  `shipyard:open-terminal` → `POST /api/terminal/sessions` → `createSession`
- A aba do terminal leva o nome do agente quando nao e o default
- Nao criar um segundo lugar que decida comando de agente: passe pelo registry

### Worktree por tarefa (agentes em paralelo)
- Desligado por padrao. Settings > AI & Integrations > Task worktrees liga
  (`worktreePerTask`) e escolhe a pasta base (`worktreeBasePath`, default
  `data/worktrees`); ambos vivem no `settings.json`
- `worktreeService.ts` e o unico dono do assunto: `ensureTaskWorktree` (cria ou
  reusa), `removeTaskWorktree`, `listWorktrees`, `cleanupWorktrees`. Ele grava
  `task.worktreePath` / `task.worktreeBranch`; `replaceTasks` copia os dois do
  `existing`, senao todo pull de sync os apaga
- Branch e pasta: `shipyard/task-{numero}-{slug}` e
  `{projectId}-task-{numero}-{slug}`. **A unicidade vem do numero da task** — o
  git recusa checar a mesma branch em duas worktrees, entao o slug e so leitura
- Tres portas de entrada, todas passando por `ensureTaskWorktree` (idempotente):
  `start_task` do MCP (devolve `cwd` na resposta), `POST /:id/tasks/:tid/ai-resolve`
  (o prompt ja cita a worktree) e `POST /api/terminal/sessions` com `taskId`
  (a sessao roda la dentro, via o parametro `cwd` do `createSession`)
- Falhar criando a worktree **nunca** bloqueia o lancamento: `ensureTaskWorktree`
  loga e devolve `project.path` com o motivo
- Limpeza: worktree de task `done` ha mais de 7 dias sai sozinha (varredura no
  boot e a cada 6h). **A varredura automatica pula worktree com mudanca nao
  commitada**; so o botao "Clean worktrees" (`all: true`) e o delete da task
  removem a forca
- O sweep de pastas orfas so apaga diretorio cujo nome casa com `-task-` **e**
  que tem `.git` dentro — a pasta base e escolha do usuario e pode ter outras
  coisas
- Deletar task (HTTP e MCP, individual e bulk) le a task antes de apagar: sem
  isso ninguem mais aponta para a worktree

### Stores JSON (concorrencia)
- `taskStore.ts` e `syncStore.ts` serializam toda mutacao com mutex (promise chain)
  e gravam pelo `writeJsonAtomic` de `atomicJson.ts` (tmp + rename). Leitura
  corrompida usa ultima copia boa em memoria + backup `.corrupt-*.bak` — nunca
  retorna store vazio sobre dados existentes
- **Escrever direto por cima do arquivo trunca antes de gravar**: se o processo
  morre nessa janela, o que fica no disco e meio JSON e a leitura seguinte
  falha. Quanto maior o arquivo, maior a janela — um `tasks/*.json` de 1,3 MB
  gerou sozinho 855 `.corrupt-*.bak` (1,4 GB) antes de o taskStore passar a
  usar tmp + rename. `settingsStore` e `mcpAuth` tinham o mesmo furo
- Novos stores JSON DEVEM seguir esse padrao (read-modify-write sem lock corrompe
  dados; escrita nao atomica corrompe arquivo)

### Electron
- Server roda como child process via spawn (`ELECTRON_RUN_AS_NODE=1`)
- Menu de aplicacao em `createApplicationMenu()` (main.ts) envia acoes via IPC
  `menu-action` → preload expoe `electronAPI.onMenuAction` → hook `useElectronMenu`
  roteia (`navigate:<path>`) ou redispara CustomEvents (`shipyard:toggle-search`,
  `shipyard:toggle-file-search`, `shipyard:toggle-terminal`)
- Atalhos Ctrl+K / Ctrl+Shift+F / Ctrl+` sao do renderer; itens de menu usam
  `registerAccelerator: false` para mostrar o hint sem duplicar o handler
- Terminal integrado (xterm) repassa esses atalhos globais via
  `attachCustomKeyEventHandler` (return false) em IntegratedTerminal.tsx
- Data path: `SHIPYARD_DATA_DIR` env var → AppData em prod, ./data em dev
- Centralizado em `server/src/services/dataDir.ts`
- asar desabilitado, afterPack reinstala deps via npm (pnpm symlinks nao sobrevivem)
- O main process so tem uma dep de runtime, `electron-updater`. O afterPack a
  instala num manifest descartavel e copia para `resources/app/node_modules`:
  `npm install` contra o `package.json` da raiz resolve a arvore de dev inteira
  (electron-builder junto) e estoura o timeout

### Relatorios: presets e cursor (localStorage)
O ReportDialog guarda tres chaves por projeto, todas lidas e escritas por
`client/src/lib/reportPresets.ts` (try/catch em tudo; JSON invalido vira vazio):
- `shipyard:report-presets:{projectId}` -> `{ [nomeDoPreset]: { title, clientName,
  usePeriod, sections, includeCommits, includeTech } }`. As datas from/to nao
  entram no preset. "Save" sobrescreve o preset selecionado, "Save as…" pede um
  nome (mesmo nome sobrescreve) e apagar pede confirmacao
- `shipyard:report-presets:{projectId}:last` -> nome do ultimo preset usado; e
  aplicado sozinho quando o dialogo abre, se o preset ainda existir
- `shipyard:report-cursor:{projectId}` -> timestamp ISO do ultimo "Mark as
  reported" (acao do toast que aparece depois de exportar PDF, HTML ou TXT).
  Com cursor, ao carregar as tasks so entram marcadas as `in_progress` e as
  `done` com `doneAt > cursor`; `todo`, `backlog`, `done` antigas e `done` sem
  `doneAt` entram desmarcadas. A pill "New since last report" filtra as `done`
  posteriores ao cursor e so aparece quando ele existe. Sem cursor, tudo entra
  marcado como antes
- Nao usar `window.prompt`/`confirm` aqui: nome e confirmacao usam `ui/dialog` e
  `ui/alert-dialog`. O toast de export leva `className: 'pointer-events-auto'`
  porque o dialogo modal desliga os cliques no `<body>`

### Atualizacao automatica (app desktop)
- `electron-updater` com provider GitHub (`publish` em electron-builder.yml).
  O build escreve `latest*.yml` + `.blockmap`; o workflow de release sobe os
  dois junto dos instaladores. Sem eles o app instalado nao ve versao nova
- Lancar versao = subir `version` no package.json, commit, push e tag `v*`.
  O workflow publica a release direto (sem draft — o updater ignora draft) e
  os apps instalados atualizam em ate 4h ou no proximo boot
- Confere no boot e a cada 4h, baixa em segundo plano. O Shipyard vive na
  bandeja e quase nunca fecha, entao "instalar ao sair" nao basta: o renderer
  mostra um toast persistente (`useAppUpdate`) e a bandeja ganha
  "Restart to update"
- A bandeja tem "Check for updates" para nao depender do ciclo de 4h. O item
  mostra o andamento no proprio menu (`Checking…`, `Downloading vX — N%`) e,
  so quando o clique foi manual, avisa "up to date" ou o erro num dialogo — o
  ciclo automatico continua silencioso. O menu e trocado com
  `refreshTrayMenu()`; recriar o `Tray` faria o icone piscar
- macOS atualiza pelo `.zip` (Squirrel.Mac), nao pelo dmg, e exige app
  assinado. Linux so pelo AppImage; o `.deb` nao se atualiza sozinho
- So vale no app empacotado (`app.isPackaged`). Quem roda do codigo-fonte
  atualiza com `git pull`

### Shipyard Cloud (sync entre maquinas — servico pago)
- Servico hospedado em repositorio **privado** (`C:\Code\shipyard-cloud`,
  Railway: workspace Amachains, projeto Personal Projects, servico
  `shipyard-cloud` + `Postgres-bqxs`). Aqui fica so o cliente, desligado ate o
  usuario entrar em Settings > Cloud sync. `DEFAULT_CLOUD_URL` aponta para o
  servico; `SHIPYARD_CLOUD_URL` e o campo "Server" trocam
- **Criptografia ponta a ponta**: a senha nunca sai da maquina. scrypt → HKDF
  gera `authKey` (o servidor so confere isso) e `kek`, que embrulha uma chave
  de dados aleatoria. O servidor guarda a chave embrulhada e blobs AES-GCM
  (com a chave do registro como AAD). Sem reset de senha: perdeu, perdeu a
  copia na nuvem — as maquinas continuam com os dados
- Modelo: cada coisa e um registro com chave (`task/{p}/{id}`,
  `milestone/{p}/{id}`, `project/{id}`, `settings`, `ai`, `deploy`,
  `integration/{provider}`, `integration/{provider}/{p}/{milestone}`). O
  servidor numera cada escrita (`rev` por conta) e a maquina puxa "o que mudou
  depois do rev N"
- **Os stores nao avisam o que mudou**: `cloudSync.ts` observa a data dir
  (chokidar), le tudo por `collectLocal()` e compara hash com o ultimo estado
  combinado com o servidor (`synced`). Hash diferente vira `pending` com a hora
  em que foi notado; chave que sumiu vira tombstone. Por isso delete fisico no
  taskStore continua valendo
- Conflito: vence a mudanca mais recente, por registro. O servidor responde
  `stale` com o registro vencedor e a maquina aplica na hora
- **Varredura antes do pull, sempre**: edicao local que o watcher ainda nao
  notou nao tem relogio, e um registro puxado nessa janela a sobrescreveria sem
  disputa (bug medido no teste de duas maquinas)
- **Dado sincronizado tem que ser igual em toda maquina**. Caminho, worktree,
  `lastSync*` e `updatedAt` da integracao ficam fora — se entrassem, cada
  maquina veria o valor da outra como mudanca e devolveria para sempre. Pelo
  mesmo motivo o hash gravado apos um pull e o do que ficou no disco, nao o do
  que veio pela rede (os stores normalizam na entrada)
- Primeira conexao de uma maquina que ja tem dados (`joined: false`): puxa
  tudo antes, a nuvem vence, exceto task/milestone com `updatedAt` local mais
  novo. So depois sobe o que a nuvem nao tinha
- Projeto que chega de outra maquina e procurado pelo nome da pasta ao lado dos
  projetos que esta maquina ja tem (e um nivel dentro dos pais). Nao achou:
  entra em `missingProjects`, as tasks ficam gravadas e aparecem quando a pasta
  for adicionada
- Gatilhos: watcher (debounce 1,5s), eventos SSE do servidor (outra maquina
  escreveu) e poll de 60s. Tudo passa pela mesma fila (`run`)
- Plano: `free` (padrao; `TRIAL_DAYS` no servidor da teste), `trial`, `pro`.
  Plano inativo recusa push com 402 e o pull continua — nada fica refem.
  Cobranca ainda e manual: `POST /v1/admin/plan` com o `ADMIN_TOKEN` do servico

### Sync — milestone-scoped (Google Sheets, Trello, ClickUp)
Toda integracao de tasks e por **(projectId, providerId, milestoneId)**. Cada milestone tem
sua propria sheet/board/list. O milestone "General" usa o id literal `'default'`.

**Google Sheets** (cliente-only via Apps Script proxy):
- Config em localStorage por milestone: `shipyard:sync:m:{projectId}:{milestoneId}`
- URL validada: so permite `https://script.google.com/macros/s/...`
- Auto-push: debounce 2s; auto-pull: polling 30s com merge bidirecional
- Anti-loop: `lastPushAt` guard impede pull nos 10s apos push

**Trello / ClickUp** (server-side, schema v3 em `data/sync-config.json`):
- **Toda espera por um provedor tem teto** (incidente de 2026-10-09: a janela
  parou de carregar tasks, projetos e Settings). O auto-pull e uma rota que o
  renderer espera, e o Chromium so abre 6 conexoes por origem: 6 merges
  pendurados e mais nada carrega. Regras em `trelloRequest`: timeout de 20s
  por chamada, `Retry-After` limitado a 5s entre tentativas e, se o 429
  persistir, o **token** fica pausado (2 a 10 min, `pausedUntil`) e as chamadas
  seguintes falham na hora — o limite do Trello e por token, nao por board.
  ClickUp tem o mesmo timeout. No client, `useIntegrationAutoPull` roda **um
  ciclo por vez** (`ticking`) e `mergeIntegration` tem timeout de 120s. Nao
  voltar a esperar um `Retry-After` inteiro nem a empilhar ciclos
- Creds globais em `providers[providerId]` (apiKey/token), config em `projects[id][provider][milestoneId]`
- Push: server-side debounce 2.5s em mutations de task — empurra TODOS os milestones
  habilitados do projeto, cada um para sua propria board/list

**Ordenacao dos cards no Trello** (`computePositions` em trelloSync.ts):
- O Trello so ordena lista por data de criacao ou alfabeticamente, e o agente MCP
  cria as tarefas todas no mesmo segundo — logo a ordem de criacao nao diz nada.
  Por isso o Shipyard controla o `pos` de cada card e o reescreve a cada push:
  - **Done** → concluidas mais recentes no topo (`doneAt` desc)
  - **In Progress** → iniciadas mais recentes no topo (`inProgressAt` desc)
  - **To Do / Backlog** → ordem do kanban (prioridade, depois `order`)
- Cards `done` recebem `due = doneAt` + `dueComplete: true` → badge de data visivel
  no card (e permite ordenar por data no proprio Trello)
- Push envia **so os campos que mudaram** (diff contra snapshot do board). Se nada
  mudou, zero requests. Requisicoes em paralelo (limite 6) com retry/backoff em 429
- Edicao feita no Trello nao e sobrescrita (comparamos `dateLastActivity` vs
  `updatedAt`) — a unica excecao e `pos`, que e derivado do estado do Shipyard
- Pull: cliente faz merge a cada 30s via `useIntegrationAutoPull` (key inclui milestoneId)
- Tasks novas vindas do remoto recebem `milestoneId` automaticamente no merge
- Board/list e nomeada `Shipyard · {project} · {milestone}` (ou so `Shipyard · {project}`
  para General)

**Anexos e comentarios do Trello** (pull-only — o cliente escreve no card, o
Shipyard so le):
- `pullCards` pede `attachments=true` na propria chamada de cards (zero requests
  extras) e busca os comentarios em UMA chamada de board
  (`/boards/{id}/actions?filter=commentCard`, teto de 1000). Se essa chamada
  falhar, o pull segue sem comentarios em vez de quebrar
- Teto por card: 20 anexos, 50 comentarios (os mais recentes, reordenados do mais
  antigo para o mais novo)
- **Nunca** renderize esses campos no `desc` do card (`renderDesc`): o parser do
  pull faz round-trip do desc e qualquer assimetria vira diff fantasma que
  re-envia todos os cards a cada push
- `fieldsChanged` (syncMerge) compara por ids ordenados — dado identico nao pode
  contar como mudanca, senao o par pull/push entra em loop a cada 30s
- `replaceTasks` reconstroi a task a partir de uma lista fixa de campos e e o
  caminho de escrita de **todo** pull. Campo novo que nao for copiado do
  `existing` la e apagado a cada ciclo (era assim que `subtasks` e `needsReview`
  se perdiam)
- Ver imagem: proxy `GET /api/projects/:id/tasks/:tid/attachment/:aid`
  (`fetchAttachmentBytes` em trelloSync.ts monta o header
  `Authorization: OAuth ...`). A URL crua do Trello devolve 401
- O merge so substitui os anexos do proprio board: `source: 'inbox'` nunca
  esteve no card e nao pode ser lido como apagado a cada pull

**Migracao v2 → v3**: integracoes Trello/ClickUp pre-existentes sao descartadas (creds
globais sao mantidas) — usuarios reconectam cada milestone manualmente.

### Fila (tela inicial, `/`)
- `pages/QueuePage.tsx`: uma lista só com o que espera o dono, de todos os
  projetos. O Dashboard passou para `/dashboard`; sem projeto nenhum, a `/`
  ainda mostra o Dashboard (é onde vive o primeiro uso). O app não reabre mais
  na última aba de projeto.
- A fila **não guarda itens**. `lib/queue.ts` (puro, sem React) deriva tudo das
  sessões, das tarefas e do inbox: agente perguntando, bloqueio ou aviso ao
  cliente, demanda em revisão, entrega não vista. Entrega só entra se veio de
  cliente e tem até 14 dias; o resto fica em "Other finished work". Projeto fora
  da lista do Shipyard não aparece.
- `data/queue-state.json` (`queueStore.ts`, `/api/queue/marks`) guarda só as
  marcas: adiado até uma data, cliente perguntado. Demanda com mensagem nova
  depois da marca volta sozinha.
- **Toda ação espera 6 s antes de acontecer** (`lib/pendingActions.ts`): desfazer
  (Z) é ela nunca ter ocorrido. Fechar a janela nesse intervalo descarta a ação e
  o item continua na fila. Ação nova na fila passa por `actions.act`.
- **Mensagem a cliente sai uma por vez, depois de lida**, nunca em lote nem por
  timer. A chave de `/api/inbox/send` é o hash de item, contato e texto:
  repetir não envia de novo. O contato só vem escolhido
  quando o pedido o identifica (`namedContact`); senão, o dono escolhe.
- Rotas do inbox: `/api/inbox/queue`, `/send`, `/queue/asks`, `/queue/deliveries`,
  `/queue/notices`. Inbox sem essa versão responde 404 e `features` vem vazio: a
  tela troca Enviar por Copiar. A resposta do cliente no portal é aplicada em
  `settlePortalAnswers` (`inboxService.ts`), gravada em `settled` antes do ack; vira o item
  "the client answered" (marca `answeredAt`). Criar pergunta ou entrega refaz o
  catálogo na hora: o portal só mostra tarefa que está nele.
- `task.internal`: vai no catálogo e o portal esconde a tarefa.
- **Leitura antecipada** (`queuePrep.ts`, `data/queue-prep.json`): um `claude -p`
  por demanda nova, só com Read/Grep/Glob, sem shell, rede nem MCP, porque o texto
  do cliente entra no prompt. Um por vez, teto por dia, liga e desliga no rodapé.
  Só sugere; `cleanResult` descarta tarefa que não existe. `--setting-sources`,
  `--permission-mode` e `--disallowedTools` barram arquivo fora do projeto e `.env`.
- `GET /git/delivery`: commits de uma tarefa em todos os sub-repos. Vale o hash
  citado na resolução; sem ele, a janela da tarefa. "Enviado" é perguntado ao git.

### WhatsApp inbox (demandas de clientes → tarefas)
- Servico proprio em `C:\Code\dcoder\whatsapp-inbox` (Railway, projeto Personal Projects,
  servico `whatsapp-inbox` + `Postgres-hBRV` + volume `/data`), ao lado do
  `Evolution API`. Ele recebe o webhook do WhatsApp, grava so as conversas
  vigiadas, transcreve/descreve midia com Gemini, agrupa em demandas e segura
  **tudo** para revisao numa area web com senha. Tem `CLAUDE.md` proprio
- O Shipyard roda local e nao recebe webhook, entao **ele pergunta**:
  `inboxService.ts` faz `POST {url}/api/shipyard/sync` a cada 60s mandando a
  lista de projetos (+ milestones ativos) e o status das tasks que ja criou, e
  recebe as demandas aprovadas. Depois cria as tasks e manda `/api/shipyard/ack`
- **Canal ao vivo**: alem do ciclo de 60s, fica aberto `GET
  {url}/api/shipyard/events` (SSE, mesmo Bearer). Evento `approved` = sincroniza
  agora, entao a demanda aprovada chega em segundos. Silencio de 70s (o inbox
  pinga a cada 25s) derruba e reconecta com espera ate 60s; `configure` e
  `disconnect` reabrem. Aviso que chega no meio de um sync marca `rerun`
- Complemento entregue como nota volta no ack com `asNote: true`; o inbox
  mostra "nota na tarefa #N" em vez de "tarefa #N"
- **Aviso de chegada**: cada entrega fica numa lista em memoria
  (`getDeliveries`, as 30 ultimas: tarefa, numero, titulo, cliente lido do
  `Cliente:` do context, nota ou tarefa nova). `useInboxArrivals` (no Layout)
  le `GET /api/inbox/deliveries` a cada 10s e mostra um toast "Follow-up on #97
  · Canoe" com **Open**, que abre a aba do projeto e a tarefa. O que ja estava
  na lista quando a janela abriu nao vira toast. Antes, achar onde a demanda
  entrou exigia voltar a area web, abrir "Enviadas" e procurar o numero
- Do outro lado a demanda levada fica `claimed` e so vira `sent` com o ack (sem
  ack, volta a `approved` em 10 min). Aqui `imported` (demandId → task) e
  gravado **antes** do ack: um ack perdido reenvia a demanda, e ela so e
  re-confirmada, nunca criada duas vezes
- Complemento de demanda ja entregue (`parentTaskId`) vira `— Note` na task
  existente (formato do feed de atividade) e reabre a task se estava done
- **Complemento tem que aparecer como atualizacao**: `deliver` grava
  `followUpAt` e `needsReview: true` junto com a nota (o `updateTask` ja renova
  `updatedAt`, que poe a task no topo de "Recently updated" e manda o push ao
  Trello). O cartao, a linha da lista e a TaskRail mostram "updated ha X" em
  `primary` e o ponto de "nao vista" ate a task ser aberta; o TaskViewer
  mostra "Client follow-up ha X". `latestFollowUp` (`lib/taskFollowUp.ts`)
  so troca a data da coluna pela do complemento quando ele e o fato mais novo
- Abrir a task limpa `needsReview` **sem** renovar `updatedAt` (no server, em
  `updateTask`, e na atualizacao otimista do `useUpdateTask`): ler nao e
  editar, e antes cada abertura jogava a task para o topo da ordenacao
- `replaceTasks` copia `followUpAt` do `existing` (senao todo pull apaga)
- **Midia vira anexo da task** (`source: 'inbox'`): audio, foto, video e arquivo
  vem na demanda como `attachments` e os bytes sao pedidos a
  `GET {url}/api/shipyard/media/:id` (Bearer, com Range) por `openMedia`. O link
  do registro exige o login da area web, que o agente nao tem. O id do anexo e
  o id da mensagem, o mesmo do `[id=...]` em `context`. Complemento soma os
  anexos na task-mae (`taskStore.addAttachments`, que preserva `updatedAt`: a
  comparacao com o card usa esse campo). Task importada antes disso recebe os
  seus uma vez (`backfillAttachments`, marca `attachmentsBackfilledAt`), dentro
  do sync: se o inbox ainda nao tem a rota, tenta de novo no ciclo seguinte
- Task criada entra em `todo`, com `effortSource: 'manual'` (passou por revisao
  humana) e `effortConfidence: 'low'` (a triagem nao ve o codigo), e chama
  `triggerAutoSync`
- **Catalogo**: o inbox nao ve codigo; o Shipyard manda cada projeto com
  `techStack`, `notes` e as tasks abertas ou concluidas ha ate 30 dias (ate 120
  por projeto). Montado no maximo a cada 5 min (le todos os arquivos de tasks)
  e enviado via `POST /api/shipyard/catalog` so quando o hash difere do
  `catalogHash` que o sync devolve. E com ele que a IA do inbox liga um pedido a
  task #N que ja existe (vira nota nela) em vez de duplicar
- **Revisao dentro do Shipyard** (`/inbox`, `pages/InboxReviewPage.tsx`,
  botao de caixa na barra do topo com a contagem, so com o inbox conectado):
  cada demanda em revisao com o que o cliente disse, projeto, prioridade,
  esforco, codigo/administrativo e destino ("a new task" ou "a note on #N",
  pelas tasks do projeto daqui), aviso de repetida e duvidas abertas (essas
  se respondem na area web, link no cartao). Send/Discard. O server repassa
  (`review` em inboxService; `GET/PATCH /api/inbox/review[/:id]`,
  `POST .../approve|discard`) para `/api/shipyard/review` e
  `/api/shipyard/demands/:id` do inbox, que usam os mesmos handlers da area
  web. O PATCH so deixa passar os campos da revisao. Contagem a cada 60 s,
  lista a cada 30 s com a pagina aberta. Layout compacto: cada demanda e uma
  linha (titulo, projeto, avisos, idade, Send) que abre no clique; o que o
  cliente disse rola dentro do cartao (`max-h-60`). Cliente recolhido fica em
  `shipyard:inbox-review-closed`; "Expand all"/"Collapse all" no topo
- **Portal do cliente** (v1.39): o sync manda `accepts: ['context', 'portal']` e a
  resposta pode trazer `portalActions` (`comment`, `create`, `update`, `move`),
  aplicadas por `applyPortalAction` com `needsReview: true`. Comentario vai para
  o `context` (nunca o `prompt`, que segue ao Trello); criada nasce em `backlog`;
  `move` so aceita backlog/todo/in_progress/done. Idempotencia por
  `portalApplied` (actionId → tarefa) em `inbox-config.json`, gravado antes do
  ack; o ack leva `portalResults`. Erro de uma acao nao derruba o lote. Depois de
  aplicar, o catalogo e reenviado na hora. O catalogo ganhou `milestones`
  (`active`/`completed`) e, por tarefa, `milestoneId`, `summary` (so
  `description`, ate 280 chars, sem markdown) e `updatedAt`; teto de 300 tarefas
  e 90 dias de concluidas
- Token cifrado com `.claude-key`, nunca volta ao client. Card em
  Settings > AI & Integrations (`InboxSettingsCard`)

### Work on tasks (fila de tarefas com agentes)
- **Sessao que o app abre sozinho nao toma a tela** (`background: true` em
  `shipyard:open-terminal`: fila, "Triage", "Questions" e execucao pedida pelo cliente): a
  aba entra na fila de abas sem virar a ativa, sem abrir o painel e sem foco —
  quem digita em outro terminal nao e interrompido. So um pane vazio do mesmo
  projeto a mostra. Clique do usuario (Run, "+", Resume) continua indo para ela
- Botao "Work on tasks" na TaskRail ("Work"), no cabecalho do quadro, no da
  grade de agentes e na paleta (`shipyard:work-on-tasks`, `detail.projectId?`).
  O dialogo (`WorkOnTasksDialog`, host no Layout) escolhe projetos, agentes em
  paralelo (1 a 4, padrao 2), "Also reorder the list" e o agente (o padrao de
  `/api/agents`; se os args tiverem flag sem confirmacao — `--dangerously-skip-permissions`,
  `--full-auto`, `--yolo`... — uma linha de aviso diz isso: o builtin Claude ja e YOLO)
- A fila vive **no cliente** (`hooks/useWorkQueue.ts`, store + `localStorage`
  `shipyard:work-queue`; o motor `useWorkQueueEngine` roda no Layout). Fechar o
  Shipyard pausa a fila; as sessoes seguem no server
- **Triagem sempre** (decisao de 2026-12-02): sessao `ai-manage` com aba
  "Triage" olha ate 20 tarefas `todo` e marca com `blocker` as que um agente nao
  termina sozinho (decisao do dono, dado/acesso de terceiro, acao humana);
  reordenar e estimar esforco e opcional. Termina quando a sessao chega a
  `finished`; so entao a fila e montada, so com as tarefas olhadas. Agente que
  nao informa estado segura a fila ate fechar a aba ou 20 min
- **Um agente de perguntas por projeto** (aba "Questions"): pergunta tudo junto,
  grava com `blocker/resolve` e, no que depende de terceiros, deixa a mensagem
  pronta (nunca envia). Tarefa desbloqueada entra na fila sozinha. Estado do
  chip `blocked` ("N waiting for answers") quando so restam essas; um novo Work
  pode substituir essa execucao
- `task.blocker` so muda pelas rotas `blocker` (o PUT da task ignora o campo),
  some quando a task vira done e `replaceTasks` o copia do `existing`. A resposta
  vai para o `context` como `— Answer` (nunca para o `prompt`, que segue ao
  Trello). No app: selo no cartao e na TaskRail, e `TaskBlockerCard` no
  TaskViewer (responder, copiar a mensagem, desbloquear). Prompts em
  `lib/workPrompts.ts`
- Limites: so inicia tarefa `todo` sem `blocker` e com descricao (a triagem
  pergunta sobre as sem descricao), 10 por execucao, 6 agentes **trabalhando** no total (`countActiveAgents`: `busy`,
  `question`, ou tarefa de agente sem estado; sessao `finished`/`idle` nao conta).
  Sessao em `question` ocupa a vaga e nunca e respondida sozinha. Worktree
  por tarefa desligado, projeto sem git ou com `subRepos` → N travado em 1.
  Mudanca nao commitada: aviso e "Start anyway" libera o Start
- Estados do chip (`WorkQueueChip`, toolbar do Workspace e cabecalho da grade):
  organizing, starting, running, waiting, blocked, review, paused, stopped, error.
  Menu: Open grid, Pause/Resume, Stop. Parar **nunca fecha terminal**. O cartao
  da grade mostra `#123 · 2 of 7` no lugar do rotulo "git"

### Duvidas do cliente (portal → sessao somente leitura)
- O sync manda `accepts: [..., 'investigate']`; a resposta pode trazer
  `investigations` (`id`, `demandId`, `projectId`, `question`, `notes`,
  `clientName`). **Duvida nao vira tarefa**: nada vai ao quadro, Trello ou
  ClickUp. `inboxService` guarda em `inbox-config.json` (`investigations`, por
  id: idempotente) e abre **uma** sessao `investigate` por duvida, aba
  "Question #n", no maximo 2 ao mesmo tempo e dentro do teto de 6 agentes
  (fila `queued` e `pumpInvestigations` a cada sync, tick e saida de sessao)
- A sessao roda Claude Code **sem YOLO**, com `--allowedTools` (Read, Grep, Glob,
  git log/show/diff/blame/status, ls e um unico curl: o POST de resposta dela) e
  `--disallowedTools Edit,Write,MultiEdit,NotebookEdit`. Qualquer outro comando
  pede permissao e aparece na grade como pergunta. Limite: so o Claude tem
  essas flags, entao o tipo nao usa o agente padrao; o resto da restricao ("nao
  rodar comando que altere estado") e do prompt. `POST /api/terminal/sessions`
  recusa `type: 'investigate'`
- O agente responde com `POST /api/inbox/questions/:demandId/answer`
  (`{ text, evidence? }`), que repassa a `{inbox}/api/shipyard/questions/:demandId/answer`
  com o Bearer. So responde duvida que o Shipyard guarda. Se falhar, o prompt
  manda imprimir o texto no terminal
- A aba chega ao cliente pelo evento SSE `opened` de `/api/terminal/events`
  (e pelo snapshot, para quem estava desconectado). Settings > card do inbox
  mostra "Questions investigated: N" so com N > 0

### Execucao pedida pelo cliente (portal → sessao de agente)
- **Capacidade perigosa**: e um agente rodando nesta maquina. O inbox so envia
  pedido ja **aprovado pelo Andre**, e mesmo assim o Shipyard revalida tudo. O
  sync manda `accepts: [..., 'portal-run']`; `portalActions` pode trazer
  `{ id, kind: 'run', projectId, taskId, author, approvedAt }` e o ack devolve
  `portalResults` `{ actionId, ok, state?, error? }`: `state: 'started'` (sessao
  aberta) ou `'deferred'` (nao deu agora; o inbox reenvia no proximo sync e o id
  **nao** vai para `portalApplied`). Recusa definitiva = `ok: false` + erro curto
  em ingles
- Recusas do server (`refuseRun` em inboxService, repetidas na hora de abrir a
  sessao): projeto desconhecido, tarefa inexistente, tarefa fora de `todo`/
  `backlog`, tarefa que ja tem sessao, repositorio raiz do projeto (sub-repos nao contam: uma pasta de cliente tem varios e qualquer um sujo bloqueava) com
  mudancas nao commitadas. Fora disso valem as regras do botao Run
- `deferred`: terminal indisponivel, nenhuma janela conectada em
  `/api/terminal/events` (`eventClientCount`), 6 agentes vivos ou 2 sessoes de
  cliente vivas (`requestedBy`), ou nenhuma resposta em 15 s
- Fluxo: o sync revalida e publica o evento SSE `portal-run`
  `{ actionId, projectId, taskId, author }` (o server nao cria abas); o
  `TerminalPanel` o repassa como `shipyard:portal-run` e `usePortalRunEngine`
  (Layout) abre a sessao por `runAiResolve` (mesmo caminho do Run: prompt do
  `ai-resolve`, agente da tarefa ou o padrao, nunca YOLO forcado; se o agente
  roda sem confirmacao — `NO_CONFIRM_FLAGS` — um toast de aviso diz isso). Um por
  vez. `POST /api/terminal/sessions` recebe `portalActionId` e chama
  `claimPortalRun`: so abre para um pedido que o server espera, daquela tarefa,
  uma vez, dentro dos tetos; a sessao guarda `requestedBy` (autor). A janela
  responde em `POST /api/inbox/portal-run/:id/result`; `started` grava
  `portalApplied[id] = { run: true }` na hora (resposta tardia ainda barra uma
  segunda sessao). O sync espera ate 15 s a resposta e reporta no ack; passou
  disso, `deferred` e o reenvio acha o resultado (ou nao reenvia o evento ate 2
  min, para nao abrir duas sessoes)
- **O prompt nao ganha nada e perde o texto do cliente**: e o do botao Run, mas com `omitClientComments` (`stripClientComments` em aiResolvePrompt.ts corta as secoes `— Client comment` do contexto). Antes: esse prompt ja incluia
  `task.context`, e comentario do cliente do portal vai para o `context`
  (`— Client comment`). Texto do cliente chega ao agente por ai-resolve, como
  chegava no Run manual
- **Publicar ou so commit**: o item `run` traz `publish` (opcao do portal "Publicar ao concluir", desligada por padrao). O evento `portal-run` leva o valor ate `usePortalRunEngine` → `getAiResolvePrompt(..., publish)` → `buildAiResolvePrompt`: `true` acrescenta "Publishing (authorized by the owner)" (publicar seguindo o CLAUDE.md do projeto, ou alterar o site direto, verificar e listar o que foi publicado em `resolution`); `false` acrescenta "not authorized" (commit local, nao fazer push nem deploy nem mexer em sistema no ar; descrever e esperar a revisao). Sem sessao de cliente (Run normal) o prompt nao muda
- UI: selo discreto "Requested by client" (`ClientRequestedBadge`) no cartao do
  board, na linha da TaskRail e no cartao da grade, enquanto a sessao vive
  (`requestedBy` em `TerminalTabInfo`; `useTaskRequestedBy`). Settings > card do
  inbox mostra "Client-requested runs: N" so com N > 0
- Catalogo: cada tarefa leva `createdAt`, `doneAt` (se houver) e `running`
  (ha sessao viva ligada a tarefa). `running` entra no hash: reconstrucao por
  isso so depois de 60 s da anterior, e so quando o conjunto mudou; sem
  mudanca vale o teto de 5 min. Pedido iniciado reenvia o catalogo na hora

### Contexto privado da tarefa (`task.context`)
- O quadro do Trello/ClickUp e lido pelo cliente, e `prompt` vai inteiro para o
  card. O que o cliente nao deve ler mora em `context`: duvidas, origem, link do
  inbox e a transcricao das mensagens. **Nenhum provider de sync, relatorio ou
  export le esse campo** — nao adicionar a `renderDesc`, ao Sheets nem aos
  exports
- Quem le: TaskViewer ("Private context"), `get_task`/`next_task`/`start_task`
  do MCP, o prompt do "Run with AI" e do "Copy" (`promptBuilder`), e a busca
- O sync do inbox manda `accepts: ['context']`; so entao o inbox separa as duas
  partes. Shipyard antigo nao manda e recebe tudo junto no `prompt`, como antes
- Complemento (`parentTaskId`): o resumo vira `— Note` no `prompt` e a parte
  privada vira `— Follow-up` no `context`
- `replaceTasks` copia `context` do `existing` (senao todo pull apaga)
- Migracao unica no boot (`splitExistingContext`, marca `contextSplitAt` em
  `inbox-config.json`): tarefas antigas tem o `prompt` cortado a partir de
  `## Duvidas...`/`## Origem: WhatsApp`, secao por secao, e o push seguinte
  limpa os cards

### Indicador de deploy (Railway)
- Responde uma pergunta so: **o ultimo build subiu?** `deployService.getStatus`
  dobra os estados do Railway em quatro — `success` / `failed` / `building` /
  `idle` — e a UI nunca inventa um quinto
- `railwayService.ts` **so le** (`deployments(first: 1)` e a lista de projetos).
  Nao redeploy, nao rollback — nada que mexa em producao a partir daqui
- O input do GraphQL vai inline (`input: { projectId: $projectId, ... }`) para
  nao depender do nome do tipo de input do Railway: tipo renomeado do outro lado
  derruba a query inteira
- **A unidade e o link, nao o projeto nem o checkout**: uma pasta de cliente
  guarda uma duzia de repositorios, e um mesmo repositorio sobe varias vezes —
  um servico por cidade num marketplace, por exemplo. `deploy-config.json` v3
  guarda `projects[projectId]` como **lista** de links; cada um tem `id`
  (`provider:railwayProjectId:serviceId:environmentId`, via `linkId()`) e
  `subrepo?` como rotulo do checkout. Salvar o mesmo alvo duas vezes e upsert,
  nao duplicata. As migracoes do v1 (link solto) e do v2 (mapa por scope)
  entram na lista sozinhas — ninguem reconecta
- Token da conta fica cifrado em `deploy-config.json` (mesma chave
  `.claude-key` do ai-config) e **nunca volta pro client**
- Cache por projeto no server: 60s parado, 15s enquanto ha build rodando, 30s
  depois de erro. Falha de rede vira `error` no payload — o badge diz que nao
  sabe, nunca mostra verde por engano
- Projeto sem link **nao desenha nada** (`configured: false`). O Dashboard usa
  `GET /api/deploy/status` (uma chamada para todos) — um `useDeployStatus` por
  card abriria uma dezena de requests por minuto
- Onde aparece: badge na toolbar do Workspace, que fala por **todos** os
  deploys do projeto (o pior estado vence — uma falha nao pode se esconder
  atras de quatro verdes — e o popover lista um por um), badge do repo
  selecionado no Source Control (`DeployScopeBadge`, que tambem agrega quando o
  checkout tem mais de um deploy) e um icone no card do Dashboard. Configuracao
  do token em Settings > AI & Integrations; vinculo manual em
  Project settings > Launch, onde a lista de servicos fica aberta para marcar
  varios seguidos
- Cada linha do popover diz o que o checkout ainda segura: `N uncommitted`,
  `N to push`, falta de upstream e branch local diferente da que o deploy
  constroi (`PendingGit` em DeployBadge.tsx). Usa `useGitStatus` com a mesma
  chave do Source Control e so monta com o popover aberto — nao ha poll de git
  por badge fechado
- **Vinculo automatico pelo repositorio**: os dois lados ja sabem de qual repo
  do GitHub constroem — o Shipyard pelo `git remote`, o Railway pelo
  `source.repo` do servico. `deployService.findMatches/autoLink` cruzam os dois
  e o `POST /deploy/providers/railway` ja vincula tudo no mesmo clique. So o
  caso ambiguo (um repo, varios servicos) volta como pergunta — e la a escolha
  nao e exclusiva: cada servico e um toggle, `linkedServiceIds` marca os ja
  vigiados e "Watch all" pega a linha inteira. O autolink continua vinculando
  so o caso 1:1, para nao arrastar staging junto sem ninguem pedir
- `repoKey()` normaliza `https://github.com/Owner/Repo.git` e
  `git@github.com:Owner/Repo` para `owner/repo`. Remote que nao e GitHub nao casa
- Projeto multi-repo entra tambem pelos **sub-repositorios**: `projectRepos` le o
  remote de cada sub-repo (cacheado por sessao) — sao justamente os projetos que
  nao tem remote proprio na raiz
- A query com `serviceInstances { source { repo } }` tem fallback: se o Railway
  renomear esses campos, `listProjects` cai na query simples, `sourceAvailable`
  vem `false` e a UI avisa que o vinculo tera de ser manual — nunca quebra
- **Projeto chega a uma conta por dois caminhos** e `listProjects` pergunta os
  dois, unindo por id: `me.projects` (pessoal) e
  `me.workspaces[].team.projects` (workspace/time). So o primeiro deixaria de
  fora quem trabalha dentro de um time
- `me { name email }` e query de **account token**; um token de workspace nao
  tem conta pessoal atras e o Railway recusa o campo. Por isso `connect()` nao
  trata essa recusa como veredito: ele salva o token e tenta listar os projetos,
  so removendo o token se isso tambem falhar

### Milestones
- "General" e virtual (nao armazenado) — tasks sem milestoneId pertencem a ele
- Deletar milestone move tasks para "General"
- Milestone ativo em localStorage: `shipyard:milestone:{projectId}`

### Migracao entre maquinas (`scripts/workspace-*.mjs`)
- O par export/import move a **configuracao**, nunca as pastas de codigo:
  repositorio com remote e clonado do lado de la, repositorio sem remote
  nenhum viaja como `git bundle` (historico inteiro num arquivo, sem
  `node_modules`). Copiar working tree seria mais pesado e brigaria com o `.git`
- O bundle leva tres coisas que o git nao leva: a data dir do Shipyard, os
  `.env` **ignorados pelo git** (`git check-ignore` decide — `.env.example` ja
  esta no repo e nao entra) e o `manifest.json` dizendo de onde clonar cada um
- **A unidade e o checkout, nao o projeto**: uma pasta de cliente sem `.git`
  na raiz guarda uma duzia de repositorios. O export varre 1 nivel atras de
  `.git` (mesmo criterio de `detectSubRepos`) e trata cada um como repo proprio
- O id do projeto e `slugify(nome da pasta)`, entao o import preserva o nome
  exatamente e re-enraiza o resto com `--root`. Caminho diferente nao quebra o
  vinculo com as tasks; nome de pasta diferente quebra
- O import **reescreve** os caminhos absolutos de `projects.json` e
  `settings.json` e move a data dir anterior para `.bak-<timestamp>` antes de
  escrever. Rodar de novo e seguro: checkout que ja existe fica como esta
- `.claude-key` viaja junto com os JSON cifrados — sem ela, Trello/ClickUp e
  Railway sobem ilegiveis do outro lado. Por isso o bundle tem segredo dentro:
  `--no-secrets` corta, e `shipyard-workspace*` esta no `.gitignore`
- O export descarta o que e local da maquina: `server.log`,
  `terminal-clipboard/`, `worktrees/`, `agent-prompts/` e os `.corrupt-*.bak`
- Zip: o `tar` do Git Bash e MSYS e nao escreve zip. No Windows o arquivo passa
  por `Compress-Archive`/`Expand-Archive`; fora dele, `tar -czf`
- `--only a,b,c` exporta so esses projetos (por nome de pasta). A data dir vai
  **inteira** mesmo assim: o arquivo de tasks de um projeto que ficou de fora
  nao custa nada e perde-lo custaria
- O export escreve `PROMPT.md` dentro do bundle: o briefing pronto para colar
  no agente da outra maquina, ja com os numeros reais, o remote do Shipyard, a
  raiz de origem e o que ficou sem push. Texto condicional — sem repo em bundle
  nao aparece aviso de bundle
- **O bundle e autossuficiente**: `workspace-import.mjs` viaja dentro dele. A
  outra maquina pode clonar um Shipyard mais velho que o script, e ai o bundle
  chegaria sem porta de entrada
- Por isso o import **nao adivinha** a data dir a partir de onde o arquivo
  esta: `--data-dir` manda, senao `SHIPYARD_DATA_DIR`, senao a `data/` do repo
  — e so quando ha um `package.json` um nivel acima. Sem nenhum dos tres ele
  recusa em vez de escrever no lugar errado
- Com `--zip` o bundle e montado em `tmpdir()` e so o arquivo pronto vai para o
  destino: o OneDrive abre cada arquivo novo do Desktop para upload e o
  `Compress-Archive` morre com "arquivo em uso"

## Regras para Contribuicao

1. **SEMPRE atualize este CLAUDE.md** quando mudar arquitetura, rotas, modelos ou convencoes
2. Dados persistem em JSON — nao introduza banco de dados sem discutir
3. Novos hooks seguem padrao de `useTasks.ts` (react-query + api.ts wrapper)
4. Componentes UI usam shadcn/ui (`npx shadcn@latest add <component>`)
5. Todas mutations de tarefas devem invalidar `['tasks', 'all']`
6. Terminal no Windows: SEMPRE cmd.exe, nunca bash
7. Novos services devem importar data path de `dataDir.ts`
