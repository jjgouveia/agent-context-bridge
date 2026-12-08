<p align="center">
  <img src="assets/logo.png" alt="Agent Context Bridge" width="256" />
</p>

# Agent Context Bridge

**English** | [Português (Brasil)](#português-brasil)

A bridge between coding agents (Claude Code, Codex, OpenCode, Devin, Cursor,
Windsurf, Antigravity…) and ADEs (like Orca): **one canonical source of context**
— bootstrap, napkins, rules — delivered to every agent through each harness's
native mechanism.

## How it works

You edit a single file (`~/.agents/agent-bootstrap.md`, with the bundled
`src/context/bootstrap.md` as fallback). The plugin delivers that content
through **four complementary mechanisms**, covering every path an agent can be
born through:

```
~/.agents/agent-bootstrap.md          ← canonical source (edit only here)
        │
        ├─ 1. Native bindings (sync)       → auto-loaded rules, SessionStart
        │                                     hooks, instructions and MCP configs
        │                                     for each harness (~/.cursor, ~/.claude,
        │                                     ~/.codex, ~/.gemini, opencode.json…)
        │
        ├─ 2. Orca hooks                   → agent.prompt.before: bootstrap
        │                                     envelope at the top of the prompt
        │                                   → agent.launch.before: short pointer
        │                                     in the CLI's --prompt + env
        │                                     AGENT_CONTEXT_BOOTSTRAP=<path>
        │                                   → terminal.send: fallback for launch
        │                                     prompts delivered over the PTY
        │
        ├─ 3. MCP server (src/mcp-server.mjs) → read_agent_context tool +
        │                                        context://canonical resource;
        │                                        delivered by Orca to every
        │                                        session it launches (terminal
        │                                        AND structured chat) and
        │                                        registered in global configs
        │                                        for manually-run CLIs
        │
        └─ 4. Workspace (opt-in)           → .agents/agent-context.md written into
                                             new worktrees/folders, pointing at
                                             the canonical bootstrap
```

### Why four, not one

Each mechanism covers a path the others can't reach:

| How the agent is born | How the context arrives |
|---|---|
| `orca agent launch` (terminal) | MCP in the session + pointer in `--prompt` + env var |
| `orca agent launch` (structured chat) | MCP in the session (no hook exists in that pipeline) |
| Dispatch / issue→prompt / `orca terminal send` | Prompt envelope via `agent.prompt.before` |
| Manually-run CLI (`agy`, `opencode`, `claude`…) | MCP registered in the harness's global config |
| Any session, any harness | File bindings (the agent reads the bootstrap itself) |

Rules the plugin follows:

- **Never wraps text a human typed** — hooks only see prompts submitted by
  Orca, and `terminal.send` only touches freshly-launched terminals.
- **Idempotent** — sync only repairs what's missing; re-running never
  duplicates anything.
- **No network dependencies** — the MCP server is pure stdio JSON-RPC,
  zero dependencies.
- **WSL/SSH** — env injection and file writes are skipped when the path isn't
  local (a Windows path would be garbage in a remote runtime).

### The MCP server

`src/mcp-server.mjs` exposes, re-reading the canonical bootstrap on every call:

- **Tool `read_agent_context`** — the agent calls it and receives the full
  markdown (instructed to call once at session start).
- **Resource `context://canonical`** — the same content as an MCP resource.

In Orca, the manifest declares `contributes.mcpServers` and the host delivers
the server to every launched session. The sync writes the same server
(self-located path via `import.meta.url`) into the `mcpServers` of global
configs — so even a manually-run `agy` or `opencode` gets the tool.

## Install (Orca)

```bash
orca plugin install jjgouveia/agent-context-bridge --json
```

Requires approval (`trusted-worker`): it intercepts agent prompts/launches and
runs binding sync on your machine. Review `orca plugin inspect` output first.
Requires Orca ≥ 1.4.276 (`contributes.mcpServers`) and Node.js + npm on PATH —
the MCP server ships as `npx -y github:jjgouveia/agent-context-bridge`, which
downloads the package from this repo on first spawn (cached afterwards).

On first sync the plugin seeds `~/.agents/agent-bootstrap.md` if the file
doesn't exist — and it doesn't start blank: it **harvests the instruction
files already on your machine** (CLAUDE.md, GEMINI.md, cursor rules, AGENTS.md
copies), dedupes them, strips self-referential pointers, and composes a
review-ready draft with provenance sections. Small fragments are migrated by
copy (breaking the circularity, since those same files become pointers);
living documents (RTK, skills, repo napkins) stay pointed-to, never copied.
If nothing exists yet, a minimal template is used instead. Sync never
overwrites an existing bootstrap.

**Verify it works:** launch any agent (terminal or chat) and ask *"do you have
a tool called `read_agent_context`?"* — or make it call the tool and check the
returned content is your bootstrap. In a terminal agent you can also look for
the absence of an "MCP server failed" chip in the UI.

## Install (no Orca)

```bash
git clone https://github.com/jjgouveia/agent-context-bridge
cd agent-context-bridge
python cli/sync-agent-context.py        # writes all bindings, seeds the bootstrap
```

Then edit `~/.agents/agent-bootstrap.md` — it's the deployed canonical file.
The CLI is standalone (stdlib only), idempotent, and safe to re-run: it repairs
missing pointers, registers the MCP server in each harness's global config
(pointing at the repo's `src/mcp-server.mjs`), and backs up every JSON file to
`.bak-agent-context-bridge` before writing.

## UI

- **Status bar `ACB N/M`** — N live bindings out of M; hover lists each binding
  with its status (✓/–/!); click re-runs the sync.
- **"Context Bridge" panel** (right sidebar) — full detail: each binding's
  path, context source and size, injection mode, terminals already injected.
  Updates live on every injection.
- **Commands** — `Agent Context Bridge: Sync bindings` and `Show status` in the
  command palette.

## Settings (Settings → Plugins → Agent Context Bridge)

| Key | Default | What it does |
|---|---|---|
| `injectPrompts` | `first-per-terminal` | when to inject: first prompt per terminal, launches only, every automated prompt, or never |
| `writeWorkspaceFile` | `false` | writes `.agents/agent-context.md` into new worktree/folder workspaces |
| `contextPath` | _(empty)_ | absolute path to your bootstrap; empty = `~/.agents/agent-bootstrap.md` → bundled fallback |

## What does NOT go through a hook

- Prompts **a person types** (chat or terminal) — hooks only see prompts
  submitted by Orca (launch, dispatch, issue→prompt, `orca terminal send`).
- Launches on WSL/SSH/`runtime:` — env injection and file writes are skipped
  when the path isn't local.

## Bindings (what `sync` writes)

| Harness | Mechanism | Target |
|---|---|---|
| Cursor + Devin | global rules + MCP | `~/.cursor/rules/agent-bootstrap.mdc`, `~/.cursor/mcp.json` |
| Windsurf | global rules + MCP | `~/.codeium/windsurf/memories/global_rules.md`, `~/…/mcp_config.json` |
| Claude Code | `SessionStart` hook + `CLAUDE.md` + MCP | `~/.claude/settings.json`, `~/.claude.json` |
| Codex | `SessionStart` hook + `AGENTS.md` | `~/.codex/hooks.json` |
| OpenCode | `instructions` + `AGENTS.md` + MCP | `~/.config/opencode/opencode.json` |
| Antigravity/Gemini | global instructions + MCP | `~/.gemini/GEMINI.md`, `~/.gemini/config/mcp_config.json` |

Every MCP binding points at the bundled `src/mcp-server.mjs` (self-located
path via `import.meta.url`) — serving `read_agent_context` +
`context://canonical` to any manually-run harness, no Orca required.

## Development

```bash
orca plugin dev watch . --json   # hot-reload + logs
orca plugin test . --json        # worker tests (hooks)
orca plugin validate . --json    # manifest check
npx tsc -p .                     # typecheck
```

## Publish

Bump `version` in `orca-plugin.json`, commit, `git tag v<x.y.z>`, push, and
keep the `orca-plugin` topic on the repo.

---

## Português (Brasil)

Ponte entre agentes de coding (Claude Code, Codex, OpenCode, Devin, Cursor,
Windsurf, Antigravity…) e ADEs (como o Orca): **uma fonte canônica de contexto**
— bootstrap, napkins, regras — entregue a qualquer agente pelo mecanismo nativo
de cada harness.

### Como funciona

Você edita um arquivo só (`~/.agents/agent-bootstrap.md`, ou o bundled
`src/context/bootstrap.md` como fallback). O plugin entrega esse conteúdo por
**quatro mecanismos complementares**, cobrindo todos os caminhos pelos quais um
agente pode nascer:

```
~/.agents/agent-bootstrap.md          ← fonte canônica (edite só aqui)
        │
        ├─ 1. Bindings nativos (sync)      → regras auto-carregadas, SessionStart
        │                                     hooks, instructions e MCP configs
        │                                     de cada harness (~/.cursor, ~/.claude,
        │                                     ~/.codex, ~/.gemini, opencode.json…)
        │
        ├─ 2. Hooks do Orca                → agent.prompt.before: envelope com o
        │                                     bootstrap no topo do prompt
        │                                   → agent.launch.before: ponteiro curto
        │                                     no --prompt do CLI + env
        │                                     AGENT_CONTEXT_BOOTSTRAP=<path>
        │                                   → terminal.send: fallback p/ launch
        │                                     prompts entregues via PTY
        │
        ├─ 3. MCP server (src/mcp-server.mjs) → tool read_agent_context +
        │                                        resource context://canonical;
        │                                        entregue pelo Orca a toda sessão
        │                                        que ele lança (terminal E chat
        │                                        structured) e registrado nos
        │                                        configs globais p/ CLIs manuais
        │
        └─ 4. Workspace (opt-in)           → .agents/agent-context.md escrito em
                                             worktree/folder novo, apontando pro
                                             bootstrap canônico
```

#### Por que quatro, e não um

Cada mecanismo cobre um caminho que os outros não alcançam:

| Como o agente nasce | Como o contexto chega |
|---|---|
| `orca agent launch` (terminal) | MCP na sessão + ponteiro no `--prompt` + env var |
| `orca agent launch` (chat structured) | MCP na sessão (não há hook nesse pipeline) |
| Dispatch / issue→prompt / `orca terminal send` | Envelope no prompt via `agent.prompt.before` |
| CLI rodado à mão (`agy`, `opencode`, `claude`…) | MCP registrado no config global do harness |
| Qualquer sessão, qualquer harness | Bindings de arquivo (o agente lê o bootstrap sozinho) |

Regras que o plugin segue:

- **Nunca envelopa texto que uma pessoa digitou** — os hooks só veem prompts
  submetidos pelo Orca, e `terminal.send` só toca terminais recém-lançados.
- **Idempotente** — o sync só repara o que falta; re-rodar não duplica nada.
- **Sem deps de rede** — o MCP server é stdio JSON-RPC puro, zero dependências.
- **WSL/SSH** — injeção de env e escrita de arquivo são puladas quando o path
  não é local (um path Windows seria lixo num runtime remoto).

#### O MCP server

`src/mcp-server.mjs` expõe, lendo o bootstrap canônico a cada chamada:

- **Tool `read_agent_context`** — o agente chama e recebe o markdown inteiro
  (instrução: chamar uma vez no início da sessão).
- **Resource `context://canonical`** — o mesmo conteúdo como resource MCP.

No Orca, o manifest declara `contributes.mcpServers` e o host entrega o server
a todas as sessões lançadas. O sync escreve o mesmo server (path auto-localizado
via `import.meta.url`) nos `mcpServers` dos configs globais — então até um `agy`
ou `opencode` rodado manualmente ganha a tool.

### Instalação (Orca)

```bash
orca plugin install jjgouveia/agent-context-bridge --json
```

Exige aprovação (`trusted-worker`): intercepta prompts/launches de agentes e
roda o sync de bindings na sua máquina. Confira `orca plugin inspect` antes.
Requer Orca ≥ 1.4.276 (`contributes.mcpServers`) e Node.js + npm no PATH — o
MCP server é distribuído como `npx -y github:jjgouveia/agent-context-bridge`,
que baixa o pacote deste repo no primeiro spawn (cacheado depois).

No primeiro sync o plugin semeia `~/.agents/agent-bootstrap.md` se o arquivo
não existir — e não começa em branco: ele **colhe os arquivos de instrução que
já existem na sua máquina** (CLAUDE.md, GEMINI.md, rules do Cursor, cópias de
AGENTS.md), deduplica, remove ponteiros auto-referentes e compõe um rascunho
pronto pra revisão com seções de proveniência. Fragmentos pequenos são
migrados por cópia (quebrando a circularidade, já que esses mesmos arquivos
viram ponteiros); documentos vivos (RTK, skills, napkins de repo) continuam
apontados, nunca copiados. Se não existir nada ainda, usa-se um template
mínimo. O sync nunca sobrescreve um bootstrap existente.

**Verificação:** lance qualquer agente (terminal ou chat) e pergunte *"você
tem uma tool chamada `read_agent_context`?"* — ou mande chamar a tool e confira
se o conteúdo retornado é o seu bootstrap. Num agente de terminal, também vale
procurar a ausência do chip "MCP server failed" na UI.

### Instalação (sem Orca)

```bash
git clone https://github.com/jjgouveia/agent-context-bridge
cd agent-context-bridge
python cli/sync-agent-context.py        # grava todos os bindings, semeia o bootstrap
```

Depois edite `~/.agents/agent-bootstrap.md` — é o arquivo canônico publicado.
O CLI é standalone (só stdlib), idempotente e seguro de re-rodar: repara
ponteiros faltantes, registra o MCP server nos configs globais de cada harness
(apontando para o `src/mcp-server.mjs` do repo) e faz backup de todo JSON em
`.bak-agent-context-bridge` antes de escrever.

### UI

- **Status bar `ACB N/M`** — N bindings vivos de M totais; hover lista cada
  binding com status (✓/–/!); clique re-roda o sync.
- **Painel "Context Bridge"** (sidebar direito) — detalhe completo: path de cada
  binding, fonte e tamanho do contexto, modo de injeção, terminais já injetados.
  Atualiza ao vivo a cada injeção.
- **Comandos** — `Agent Context Bridge: Sync bindings` e `Show status` na
  command palette.

### Settings (Settings → Plugins → Agent Context Bridge)

| Key | Default | O que faz |
|---|---|---|
| `injectPrompts` | `first-per-terminal` | quando injetar: primeiro prompt por terminal, só launches, todo prompt automatizado, ou nunca |
| `writeWorkspaceFile` | `false` | escreve `.agents/agent-context.md` em worktree/folder workspace novo |
| `contextPath` | _(vazio)_ | path absoluto pro bootstrap; vazio = `~/.agents/agent-bootstrap.md` → fallback bundled |

### O que NÃO passa pelo hook

- Prompts que **uma pessoa digita** (chat ou terminal) — o hook só vê prompts
  submetidos pelo Orca (launch, dispatch, issue→prompt, `orca terminal send`).
- Launches em WSL/SSH/`runtime:` — injeção de env e escrita de arquivo são
  puladas quando o path não é local.

### Bindings (o que `sync` escreve)

| Harness | Mecanismo | Alvo |
|---|---|---|
| Cursor + Devin | regras globais + MCP | `~/.cursor/rules/agent-bootstrap.mdc`, `~/.cursor/mcp.json` |
| Windsurf | global rules + MCP | `~/.codeium/windsurf/memories/global_rules.md`, `~/…/mcp_config.json` |
| Claude Code | `SessionStart` hook + `CLAUDE.md` + MCP | `~/.claude/settings.json`, `~/.claude.json` |
| Codex | `SessionStart` hook + `AGENTS.md` | `~/.codex/hooks.json` |
| OpenCode | `instructions` + `AGENTS.md` + MCP | `~/.config/opencode/opencode.json` |
| Antigravity/Gemini | global instructions + MCP | `~/.gemini/GEMINI.md`, `~/.gemini/config/mcp_config.json` |

Todos os bindings MCP apontam para o `src/mcp-server.mjs` bundled (path
auto-localizado via `import.meta.url`) — serve `read_agent_context` +
`context://canonical` a qualquer harness que rode à mão, sem passar pelo Orca.

### Desenvolvimento

```bash
orca plugin dev watch . --json   # hot-reload + logs
orca plugin test . --json        # testes do worker (hooks)
orca plugin validate . --json    # manifest check
npx tsc -p .                     # typecheck
```

### Publicar

Bump `version` em `orca-plugin.json`, commit, `git tag v<x.y.z>`, push, e o
tópico `orca-plugin` no repo.

## License / Licença

MIT
