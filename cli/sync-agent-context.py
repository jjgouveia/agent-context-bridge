# sync-agent-context.py — camada de contexto cross-agent (standalone, sem Orca)
#
# Garante que todo harness de agente (Devin, Cursor, Windsurf, Claude Code,
# Codex, OpenCode, Antigravity) receba o bootstrap canônico
# `~/.agents/agent-bootstrap.md`, usando o mecanismo NATIVO de cada um
# (regras auto-load, SessionStart hook, campo `instructions`, AGENTS.md),
# e registra o MCP server do projeto nos configs globais dos harnesses.
#
# Idempotente: rode de novo a qualquer momento; só repara o que falta.
# Novo harness? Adicione um binding abaixo e rode o script.
#
# Uso: python cli/sync-agent-context.py   (na raiz deste repo)

import json
import os
import shlex
import shutil
import sys
from pathlib import Path

HOME = Path.home()


def claude_paths(home: Path, env=os.environ):
    """Onde o Claude Code lê a config de usuário.

    Com CLAUDE_CONFIG_DIR setado, settings.json, CLAUDE.md e o arquivo de
    estado .claude.json (que guarda os mcpServers de escopo user) ficam DENTRO
    dessa pasta — verificado na 2.1.346 e na 2.1.347: com a variável setada o
    .claude.json nasce em $CLAUDE_CONFIG_DIR/.claude.json, nunca em
    ~/.claude.json. Sem a variável (ou vazia): ~/.claude e ~/.claude.json,
    como sempre. ~ no começo é expandido; caminho relativo resolve contra o
    cwd, como o próprio Claude Code faz.
    """
    raw = (env.get("CLAUDE_CONFIG_DIR") or "").strip()
    if not raw:
        return home / ".claude", home / ".claude.json", False
    if raw == "~":
        p = home
    elif raw.startswith("~/") or raw.startswith("~\\"):
        p = home / raw[2:]
    else:
        p = Path(raw)
    d = Path(os.path.abspath(p))
    return d, d / ".claude.json", True


CLAUDE_DIR, CLAUDE_JSON, CLAUDE_CUSTOM = claude_paths(HOME)
BOOTSTRAP = HOME / ".agents" / "agent-bootstrap.md"
BOOTSTRAP_POSIX = str(BOOTSTRAP).replace("\\", "/")
POINTER = f"At the start of every session, read `{BOOTSTRAP}` and follow it.\n"

# O MCP server shipped no repo (src/mcp-server.mjs) — stdio JSON-RPC sem deps.
REPO_ROOT = Path(__file__).resolve().parent.parent
MCP_SERVER = REPO_ROOT / "src" / "mcp-server.mjs"
MCP_NAME = "agent-context-bridge"

BOOTSTRAP_SEED = """# agent-bootstrap.md — contexto global compartilhado

Este é o arquivo canônico de contexto cross-agent. Edite-o com as regras,
convenções e guardrails que todo agente deve seguir — independente de harness
(Cursor, Claude Code, Codex, OpenCode, Antigravity, Windsurf, Devin).

## Convenções de commit

- Conventional commits humanos, focados no *porquê*.
- Sem trailers de ferramenta de IA (Co-authored-by, Generated with…).

## Regras globais

- (escreva aqui as suas)
"""

# --- Seed híbrido: colhe o que já existe na máquina antes de cair no template -
# Copia fragmentos pequenos presos em arquivos de harness (quebra o ciclo de
# ponteiros); documentos vivos (RTK, skills, napkins) continuam apontados.

import re
from datetime import date

SELF_REFERENCE = re.compile(r"agent-bootstrap|agent-context-bridge", re.I)


def strip_noise(text: str) -> str:
    text = re.sub(r"^---\r?\n.*?\r?\n---\r?\n", "", text, flags=re.S)
    lines = [ln for ln in text.splitlines() if not SELF_REFERENCE.search(ln)]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def harvest_sources() -> list:
    out = []
    singles = [
        ("~/.claude/CLAUDE.md", HOME / ".claude" / "CLAUDE.md"),
        *([("$CLAUDE_CONFIG_DIR/CLAUDE.md", CLAUDE_DIR / "CLAUDE.md")]
          if CLAUDE_CUSTOM and CLAUDE_DIR != HOME / ".claude" else []),
        ("~/.codex/AGENTS.md", HOME / ".codex" / "AGENTS.md"),
        ("~/.config/opencode/AGENTS.md", HOME / ".config" / "opencode" / "AGENTS.md"),
        ("~/.gemini/GEMINI.md", HOME / ".gemini" / "GEMINI.md"),
        ("~/.codeium/windsurf/memories/global_rules.md",
         HOME / ".codeium" / "windsurf" / "memories" / "global_rules.md"),
    ]
    for label, path in singles:
        try:
            if path.exists():
                out.append((label, path.read_text(encoding="utf-8")))
        except Exception:
            pass
    rules_dir = HOME / ".cursor" / "rules"
    try:
        for f in sorted(rules_dir.glob("*.mdc")):
            out.append((f"~/.cursor/rules/{f.name}", f.read_text(encoding="utf-8")))
    except Exception:
        pass
    return out


def compose_bootstrap(sources) -> str:
    seen = set()
    sections = []
    for label, content in sources:
        cleaned = strip_noise(content)
        if len(cleaned) < 20:
            continue
        key = re.sub(r"\s+", " ", cleaned).strip().lower()
        if key in seen:
            continue
        seen.add(key)
        sections.append(f"## Migrado de {label}\n\n{cleaned}")
    if not sections:
        return ""
    today = date.today().isoformat()
    parts = [
        "# agent-bootstrap.md — contexto global compartilhado",
        "",
        f"> Rascunho gerado automaticamente em {today} a partir das instruções que",
        "> já existiam nesta máquina. **Revise**: apague o que não se aplica mais,",
        "> funda duplicatas e ordene por importância. As seções abaixo mantêm a",
        "> proveniência de cada trecho.",
        "",
    ]
    for s in sections:
        parts += [s, ""]
    parts += [
        "---",
        "",
        "## Instruções de manutenção",
        "",
        "Este arquivo é a fonte única de contexto cross-agent. Edite só ele; cada",
        "harness chega aqui pelo seu binding nativo. Não duplique o conteúdo nos",
        "arquivos originais — agora eles carregam apenas um ponteiro para cá.",
        "",
    ]
    return "\n".join(parts)


results = []


def report(binding, status, detail=""):
    results.append((binding, status, detail))


def backup(p: Path):
    shutil.copy2(p, str(p) + ".bak-agent-context-bridge")


# --- 0. O bootstrap canônico: semeia um template se não existir ---------------

if BOOTSTRAP.exists():
    report(str(BOOTSTRAP), "OK")
else:
    BOOTSTRAP.parent.mkdir(parents=True, exist_ok=True)
    harvested = compose_bootstrap(harvest_sources())
    BOOTSTRAP.write_text(harvested or BOOTSTRAP_SEED, encoding="utf-8")
    detail = ("bootstrap gerado colhendo instruções existentes — revise o rascunho"
              if harvested else "bootstrap inicial semeado do template — edite com suas regras")
    report(str(BOOTSTRAP), "CREATED", detail)


# --- 1. Bindings de arquivo simples: garantir que contenham o ponteiro --------

def ensure_file_binding(path: Path, create_content: str, needle="agent-bootstrap.md"):
    if path.exists():
        if needle in path.read_text(encoding="utf-8"):
            report(str(path), "OK")
        else:
            with path.open("a", encoding="utf-8") as f:
                f.write("\n" + create_content)
            report(str(path), "FIXED", "ponteiro adicionado")
    else:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(create_content, encoding="utf-8")
        report(str(path), "CREATED")


CURSOR_MDC = f"""---
description: Cross-agent context bootstrap (canonical rules file)
alwaysApply: true
---
# Agent bootstrap

{POINTER}"""

AGENTS_MD = f"""# Global instructions

{POINTER}"""

ensure_file_binding(HOME / ".cursor/rules/agent-bootstrap.mdc", CURSOR_MDC)
ensure_file_binding(CLAUDE_DIR / "CLAUDE.md", "\n" + POINTER)  # ~/.claude ou $CLAUDE_CONFIG_DIR
ensure_file_binding(HOME / ".codeium/windsurf/memories/global_rules.md", POINTER)
ensure_file_binding(HOME / ".codex/AGENTS.md", AGENTS_MD)
ensure_file_binding(HOME / ".config/opencode/AGENTS.md", AGENTS_MD)
ensure_file_binding(HOME / ".gemini/GEMINI.md", AGENTS_MD)


# --- 2. Bindings JSON (injeção de conteúdo, não só ponteiro) ------------------

def load_json(p: Path):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return None


def save_json(p: Path, data):
    if p.exists():
        backup(p)
    p.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


# opencode.json -> "instructions": [bootstrap]
oc = HOME / ".config/opencode/opencode.json"
if oc.exists():
    data = load_json(oc)
    if data is not None:
        instr = data.setdefault("instructions", [])
        if BOOTSTRAP_POSIX not in instr:
            instr.append(BOOTSTRAP_POSIX)
            save_json(oc, data)
            report(str(oc), "FIXED", "instructions += bootstrap")
        else:
            report(str(oc) + " (instructions)", "OK")
else:
    report(str(oc), "SKIPPED", "opencode.json não existe")

# codex hooks.json -> SessionStart hook que imprime o bootstrap
cx = HOME / ".codex/hooks.json"
cx_cmd = f"cat >/dev/null || true; cat '{BOOTSTRAP_POSIX}' 2>/dev/null || true"
cx_cmd_win = f'if exist "{BOOTSTRAP}" (type "{BOOTSTRAP}")'
if cx.exists():
    data = load_json(cx)
    if data is not None:
        hooks_root = data.setdefault("hooks", {})
        ss = hooks_root.setdefault("SessionStart", [{"matcher": "startup|resume", "hooks": []}])
        if "agent-bootstrap.md" not in json.dumps(ss):
            ss[0].setdefault("hooks", []).insert(0, {
                "type": "command",
                "command": cx_cmd,
                "commandWindows": cx_cmd_win,
                "timeout": 5,
                "statusMessage": "Loading agent bootstrap",
            })
            save_json(cx, data)
            report(str(cx), "FIXED", "SessionStart hook adicionado")
        else:
            report(str(cx), "OK")
else:
    report(str(cx), "SKIPPED", "hooks.json não existe")

# claude settings.json -> SessionStart hook que imprime o bootstrap
# (~/.claude/settings.json, ou $CLAUDE_CONFIG_DIR/settings.json quando setado)
IS_WIN = sys.platform == "win32"
WIN_CMD = "C:\\WINDOWS\\System32\\cmd.exe"


def claude_hook_entry():
    if IS_WIN:
        return {"type": "command", "command": WIN_CMD,
                "args": ["/d", "/c", "type", str(BOOTSTRAP)], "timeout": 5}
    # mesmo comando do plugin (src/sync.ts): cat silencioso, nunca falha
    return {"type": "command",
            "command": f"cat {shlex.quote(BOOTSTRAP_POSIX)} 2>/dev/null || true", "timeout": 5}


def repair_windows_only_hook(ss) -> bool:
    """Versões antigas deste script gravavam o hook cmd.exe também em Linux/macOS,
    onde ele nunca imprime nada. Troca, no lugar, pelo hook POSIX."""
    fixed = False
    if IS_WIN:
        return fixed
    for group in ss:
        hooks = group.get("hooks") if isinstance(group, dict) else None
        if not isinstance(hooks, list):
            continue
        for i, h in enumerate(hooks):
            if (isinstance(h, dict) and h.get("command") == WIN_CMD
                    and "agent-bootstrap.md" in json.dumps(h.get("args", []))):
                hooks[i] = claude_hook_entry()
                fixed = True
    return fixed


cl = CLAUDE_DIR / "settings.json"
if cl.exists():
    data = load_json(cl)
    if data is not None:
        hooks_root = data.setdefault("hooks", {})
        ss = hooks_root.setdefault("SessionStart", [])
        if "agent-bootstrap.md" not in json.dumps(ss):
            ss.insert(0, {"hooks": [claude_hook_entry()]})
            save_json(cl, data)
            report(str(cl), "FIXED", "SessionStart hook adicionado")
        elif repair_windows_only_hook(ss):
            save_json(cl, data)
            report(str(cl), "FIXED", "hook cmd.exe trocado pelo hook POSIX")
        else:
            report(str(cl), "OK")
else:
    report(str(cl), "SKIPPED", "settings.json não existe")


# --- 3. Bindings MCP: registra o server nos configs globais -------------------
# Assim até CLI rodado à mão (agy, opencode, claude…) ganha a tool
# read_agent_context — sem passar pelo Orca.

def mcp_entry_stdio():
    return {"command": "node", "args": [str(MCP_SERVER)]}


def mcp_entry_opencode():
    return {"type": "local", "command": ["node", str(MCP_SERVER)], "enabled": True}


def ensure_mcp_binding(target: Path, key: str, make, create_if_missing=True):
    data = load_json(target) if target.exists() else None
    if data is None:
        if not create_if_missing:
            report(str(target), "SKIPPED", "arquivo não existe")
            return
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(
            json.dumps({key: {MCP_NAME: make()}}, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )
        report(str(target), "CREATED")
        return
    servers = data.setdefault(key, {})
    wanted = make()
    current = servers.get(MCP_NAME)
    if current is None:
        servers[MCP_NAME] = wanted
        save_json(target, data)
        report(str(target), "FIXED", "MCP server registrado")
    elif current != wanted:
        servers[MCP_NAME] = wanted
        save_json(target, data)
        report(str(target), "FIXED", "MCP server repointed")
    else:
        report(str(target), "OK")


if MCP_SERVER.exists():
    ensure_mcp_binding(HOME / ".cursor/mcp.json", "mcpServers", mcp_entry_stdio)
    ensure_mcp_binding(HOME / ".codeium/windsurf/mcp_config.json", "mcpServers", mcp_entry_stdio)
    ensure_mcp_binding(HOME / ".gemini/config/mcp_config.json", "mcpServers", mcp_entry_stdio)
    # ~/.claude.json, ou $CLAUDE_CONFIG_DIR/.claude.json quando setado
    ensure_mcp_binding(CLAUDE_JSON, "mcpServers", mcp_entry_stdio, create_if_missing=False)
    if oc.exists():
        ensure_mcp_binding(oc, "mcp", mcp_entry_opencode, create_if_missing=False)
else:
    report(str(MCP_SERVER), "SKIPPED", "mcp-server.mjs não encontrado ao lado do script — bindings MCP pulados")


# --- Relatório -----------------------------------------------------------------

if CLAUDE_CUSTOM:
    print(f"\nCLAUDE_CONFIG_DIR ativo: bindings do Claude Code em {CLAUDE_DIR} (MCP em {CLAUDE_JSON})")
print(f"\nBootstrap canonico: {BOOTSTRAP} ({'existe' if BOOTSTRAP.exists() else 'FALTANDO!'})\n")
width = max((len(b) for b, *_ in results), default=0)
for binding, status, detail in results:
    print(f"[{status:7}] {binding.ljust(width)}  {detail}")
print("\nBindings de repo (por projeto, checar manualmente): "
      "secao 'Contexto para agentes' no AGENTS.md da raiz.")
