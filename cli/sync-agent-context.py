# sync-agent-context.py — camada de contexto cross-agent
#
# Garante que todo harness de agente (Devin, Cursor, Windsurf, Claude Code,
# Codex, OpenCode, Antigravity) receba o bootstrap canônico
# `~/.agents/agent-bootstrap.md`, usando o mecanismo NATIVO de cada um
# (regras auto-load, SessionStart hook, campo `instructions`, AGENTS.md).
#
# Idempotente: rode de novo a qualquer momento; só repara o que falta.
# Novo harness? Adicione um binding abaixo e rode o script.
#
# Uso: python %USERPROFILE%\.agents\sync-agent-context.py

import json
import os
import shutil
import sys
from pathlib import Path

HOME = Path.home()
BOOTSTRAP = HOME / ".agents" / "agent-bootstrap.md"
BOOTSTRAP_POSIX = str(BOOTSTRAP).replace("\\", "/")
POINTER = (
    "No início de toda sessão, leia `C:\\Users\\gouvi\\.agents\\agent-bootstrap.md` "
    "e siga-o\n(napkin do repo, `.cursor/rules/*.mdc`, RTK, regras Windsurf, "
    "convenções de commit).\n"
)

results = []


def report(binding, status, detail=""):
    results.append((binding, status, detail))


# --- Bindings de arquivo simples: garantir que contenham o ponteiro ----------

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
description: Bootstrap de contexto cross-agent (napkin, rules do repo, RTK)
alwaysApply: true
---
# Agent bootstrap

{POINTER}
Resumo: leia `.claude/napkin.md` (em worktree sem o arquivo, resolva o checkout
principal via `git rev-parse --path-format=absolute --git-common-dir` ->
`<dir>\\..\\.claude\\napkin.md`), `.cursor/rules/*.mdc` do repo e o RTK
(`C:\\Users\\gouvi\\.claude\\RTK.md`).
"""

AGENTS_MD = f"""# Instruções globais

{POINTER}"""

ensure_file_binding(HOME / ".cursor/rules/agent-bootstrap.mdc", CURSOR_MDC)
ensure_file_binding(HOME / ".claude/CLAUDE.md", "\n" + POINTER)
ensure_file_binding(
    HOME / ".codeium/windsurf/memories/global_rules.md", POINTER
)
ensure_file_binding(HOME / ".codex/AGENTS.md", AGENTS_MD)
ensure_file_binding(HOME / ".config/opencode/AGENTS.md", AGENTS_MD)
ensure_file_binding(HOME / ".gemini/GEMINI.md", AGENTS_MD)

# --- Bindings JSON (injeção de conteúdo, não só ponteiro) --------------------

def backup(p: Path):
    shutil.copy2(p, str(p) + ".bak-agent-bootstrap")


# opencode.json -> "instructions": [bootstrap]
oc = HOME / ".config/opencode/opencode.json"
if oc.exists():
    data = json.loads(oc.read_text(encoding="utf-8"))
    instr = data.setdefault("instructions", [])
    if BOOTSTRAP_POSIX not in instr:
        backup(oc)
        instr.append(BOOTSTRAP_POSIX)
        oc.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        report(str(oc), "FIXED", "instructions += bootstrap")
    else:
        report(str(oc), "OK")

# codex hooks.json -> SessionStart hook que imprime o bootstrap
cx = HOME / ".codex/hooks.json"
cx_cmd = (
    "cat >/dev/null || true; "
    f"cat '{BOOTSTRAP_POSIX}' 2>/dev/null || true"
)
cx_cmd_win = (
    f'if exist "{BOOTSTRAP}" (type "{BOOTSTRAP}")'
)
if cx.exists():
    data = json.loads(cx.read_text(encoding="utf-8"))
    hooks_root = data.setdefault("hooks", {})
    ss = hooks_root.setdefault("SessionStart", [{"matcher": "startup|resume", "hooks": []}])
    if "agent-bootstrap.md" not in json.dumps(ss):
        backup(cx)
        ss[0].setdefault("hooks", []).insert(0, {
            "type": "command",
            "command": cx_cmd,
            "commandWindows": cx_cmd_win,
            "timeout": 5,
            "statusMessage": "Loading agent bootstrap",
        })
        cx.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        report(str(cx), "FIXED", "SessionStart hook adicionado")
    else:
        report(str(cx), "OK")

# claude settings.json -> SessionStart hook que imprime o bootstrap
cl = HOME / ".claude/settings.json"
if cl.exists():
    data = json.loads(cl.read_text(encoding="utf-8"))
    hooks_root = data.setdefault("hooks", {})
    ss = hooks_root.setdefault("SessionStart", [])
    if "agent-bootstrap.md" not in json.dumps(ss):
        backup(cl)
        ss.insert(0, {
            "hooks": [{
                "type": "command",
                "command": "C:\\WINDOWS\\System32\\cmd.exe",
                "args": ["/d", "/c", "type", str(BOOTSTRAP)],
                "timeout": 5,
            }]
        })
        cl.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        report(str(cl), "FIXED", "SessionStart hook adicionado")
    else:
        report(str(cl), "OK")

# --- Relatório ---------------------------------------------------------------

print(f"\nBootstrap canonico: {BOOTSTRAP} ({'existe' if BOOTSTRAP.exists() else 'FALTANDO!'})\n")
width = max(len(b) for b, *_ in results) if results else 0
for binding, status, detail in results:
    print(f"[{status:7}] {binding.ljust(width)}  {detail}")
print("\nBindings de repo (por projeto, checar manualmente): "
      "secao 'Contexto para agentes' no AGENTS.md da raiz.")
