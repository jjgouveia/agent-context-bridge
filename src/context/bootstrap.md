# Agent bootstrap — shared cross-agent context

This file is the canonical context every coding agent should follow.
The Agent Context Bridge injects it (or your local override) into agents.

Resolution order used by the bridge:

1. `contextPath` setting (absolute path you configure)
2. `~/.agents/agent-bootstrap.md` — your personal copy (edit this one)
3. This bundled default

## At session start

1. **Repo rules** — if `./.cursor/rules/` exists, read every `*.mdc` before
   working. (Cursor and Devin load them automatically.)
2. **Repo napkin** — read `.claude/napkin.md` if present. In a git worktree
   without the file, resolve the main checkout:
   `git rev-parse --path-format=absolute --git-common-dir` → the napkin is at
   `<common-dir>/../.claude/napkin.md`. If the napkin is a pointer to another
   napkin, follow it and read the destination. Write back to the final file —
   one napkin per workspace, shared across worktrees.
3. **Repo agent files** — read `AGENTS.md` / `CLAUDE.md` / `GEMINI.md` at the
   repo root when present; they hold project conventions and commands.
4. **Skills** — check `.agents/skills/`, `.claude/skills/`, `.cursor/skills/`,
   `.devin/skills/` and `~/.agents/skills/` before assuming a capability is
   missing.
