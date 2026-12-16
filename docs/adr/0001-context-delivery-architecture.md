# ADR 0001 — Arquitetura de entrega de contexto a agentes

Status: **aceito** (v0.1.0; `contributes.mcpServers` implementado e provado e2e)
Data: 2025 (dev em andamento)

## Contexto

Objetivo: um único arquivo canônico de contexto (`~/.agents/agent-bootstrap.md` —
napkins, `.cursor/rules`, convenções globais) deve chegar a todo agente que o
Orca lança, **independente do harness** (Claude, Codex, OpenCode, Devin, Cursor,
Windsurf, Antigravity, Gemini).

Descoberta inicial: o Orca não injeta contexto — cada harness lê seus próprios
entrypoints. Mas `contributes.hooks` oferece interceptação upstream:
`agent.prompt.before`, `agent.launch.before`, `terminal.send`,
`workspace.create.after`.

## Decisão

Três camadas complementares, não uma:

```
agent-bootstrap.md (canônico, editável pelo usuário)
  │
  ├─ Camada 1 — bindings nativos por harness (sync-agent-context.py / src/sync.ts)
  │    opencode.json instructions, codex/claude SessionStart hooks,
  │    .cursor/rules/*.mdc, windsurf global_rules, CLAUDE/AGENTS/GEMINI.md
  │
  ├─ Camada 2 — plugin Orca (este repo): interceptação upstream
  │    agent.prompt.before → envelopa prompts submetidos a agentes em terminal
  │    agent.launch.before → env AGENT_CONTEXT_BOOTSTRAP + rewrite do command
  │    terminal.send      → fallback correlacionado a launches
  │    workspace.create.after → .agents/agent-context.md (opt-in)
  │
  └─ Camada 3 — backstop por repo: seção "Contexto para agentes" no AGENTS.md
```

Camada 1 cobre o que nenhum hook alcança (prompt digitado pela pessoa, chat
structured). Camada 2 é a única que entrega o **conteúdo** do bootstrap dentro
do prompt, sem depender do agente obedecer um ponteiro.

## Seams encontrados (o que cada caminho de prompt faz de verdade)

| Entrega do prompt | Caminho no Orca | Interceptação |
|---|---|---|
| `terminal send`, dispatch, issue→prompt | submit pipeline | `agent.prompt.before` (envelope multilinha) |
| Launch `--prompt` em surface=terminal | embutido no `event.command` como arg (`opencode2 --prompt "..."`) | rewrite do command em `agent.launch.before` com **ponteiro curto** (envelope completo é inviável na aspa: newline quebra o comando e metacaracteres do markdown — backticks, `$` — são especiais pro shell; verificado ao vivo: envelope de 3KB fez o CLI cuspir USAGE). O agente lê o canônico — prova e2e: `1 read` + respondeu o path |
| Launch prompt via PTY cru (agente ainda não reconhecido) | `terminal.send` inputKind "launch" | correlação launch→send via `pendingLaunch` |
| Sessão structured/chat | pipeline próprio, fora de terminal | **nenhum hook existe** (API ≤1.9) |
| Prompt digitado pela pessoa | nunca hookado (design do Orca) | só Camada 1 |

## Armadilhas documentadas (custaram debug)

- **`statusBar.update` tooltip: máx 256 chars** — acima disso rejeita; erro
  silencioso se engolido em `.catch`. Tooltip usa labels curtos.
- **Transporte painel↔worker é JSON estrito**: `detail: undefined` em campo de
  objeto → "answered with a non-JSON value". Omitir chaves em vez de enviar
  `undefined`.
- **`workspaceId` do evento é composto** `<id>::<path>`; `workspace.list` usa
  outro formato de `id` — match por path normalizado.
- **`plugin dev reload` nem sempre reinicia o worker**; `orca plugin restart`
  força spawn fresco no próximo evento/hook/request.
- **Consent de dev-load é frágil**: mudar contribuições (novo hook/painel)
  pode exigir re-aprovação; `settings.get`/`storage.get` rejeitam com
  "not enabled with current consent" — o worker assume defaults.
- **`engines.orca` gate por contribuição**: `contributes.mcpServers` exige
  `>=1.4.276`.
- **Claude Code com `CLAUDE_CONFIG_DIR`** (PR #2): com a variável setada, o Claude
  Code lê `settings.json`, `CLAUDE.md` e o estado `.claude.json` de
  `$CLAUDE_CONFIG_DIR` (o `.claude.json` nasce em `$CLAUDE_CONFIG_DIR/.claude.json`). Na
  2.1.347, com o repo dentro do `$HOME`, o `~/.claude/CLAUDE.md` e as regras globais
  deixaram de chegar sem erro (exit 0, stderr vazio). O sync agora segue a
  variável; `~/.claude/rules/` segue fora do escopo (issue #3). O sync precisa
  rodar com o mesmo `CLAUDE_CONFIG_DIR` do `claude`.

## O buraco de structured chat — FECHADO via `contributes.mcpServers`

Sessões `kind: "structured"` (surface=chat) não rodam CLI de agente em terminal
→ `agent.launch.before`/`agent.prompt.before`/`terminal.send` não disparam.
A resposta é a **Camada 4**: o plugin declara um MCP server (`src/mcp-server.mjs`,
stdio JSON-RPC sem deps) que expõe `read_agent_context` e `context://canonical`.
O Orca registra o server no registry (`mcp-servers/.orca/bot-tools.json`,
`pluginKey` linkado) e entrega a **todos** os agentes que lança — terminal e
structured, verificado ao vivo: a sessão structured chamou a tool e recebeu o
bootstrap real.

Schema verificado no código do Orca: `{name, url | command, args?, env?}`,
**sem `cwd` e sem placeholder `${pluginDir}`** — `command`/`args` vão verbatim.
O agente spawna o command com **cwd = workspace**, então path relativo em `args`
morre com `Cannot find module` (o spawn falha silencioso na UI: só aparece
"MCP server failed" e o agente reporta não ter a tool). Solução adotada: o
manifest usa `npx -y github:jjgouveia/agent-context-bridge` — o pacote declara
`bin` em `package.json` e o npx executa direto do GitHub, sem publicar no npm
(no Windows o Orca wrapa `npx`/`npm`/`pnpm`/`yarn` em `cmd /c` automaticamente).
Verificado e2e: sessão lançada pelo Orca conectou o server via npx e a tool
retornou o bootstrap real. Exige Node.js + npm no PATH da máquina host.

Desde v0.3.1 (requisito do review do catálogo): a ref é **pinada em SHA de
commit imutável** (`github:jjgouveia/agent-context-bridge#<sha>`), não no
branch default — uma ref flutuante baixaria commits futuros não revisados
depois da aprovação. O pin aponta pro commit da release anterior porque um
commit não pode referenciar a si mesmo. Regra de manutenção: quando
`src/mcp-server.mjs` mudar, o pin precisa ser atualizado pra um commit que
contenha o server novo (release em dois passos se necessário); quando só o
worker/painel mudam, o pin pode ficar onde está.

**CLIs rodados à mão** (fora do `orca agent launch`, ex.: `agy` num terminal):
o Orca não escreve o server nos configs globais dos harnesses — ele injeta só
na config da sessão que lança. Cobertura: a Camada 1 também registra o server
bundled (path auto-localizado via `import.meta.url` em `src/sync.ts`) nos
`mcpServers` de `~/.cursor/mcp.json`, windsurf, `~/.gemini/config/mcp_config.json`,
`~/.claude.json` e no `mcp` do `opencode.json`. E o ponteiro dos bindings de
arquivo já faz o agente ler o bootstrap diretamente — verificado: um `agy`
manual leu `agent-bootstrap.md` por conta própria.

Alternativas avaliadas e descartadas:
- Reescrever prompt arg com envelope multilinha — newline dentro de aspa quebra
  o comando (mantido o flattened).
- Env var sozinha — nenhum harness lê `AGENT_CONTEXT_BOOTSTRAP` por si; é
  complemento, não substituto.
- `terminal.send` sem correlação — enveloparia texto de shells e orchestration
  sends arbitrários. A correlação com `agent.launch.before` fecha o falso
  positivo.
