# Changelog

All notable changes to this project are documented here. Released versions
are the git tags (`v<x.y.z>`); `orca-plugin.json` carries the current version.

## Unreleased

### Fixed

- **Sync honors `CLAUDE_CONFIG_DIR`** (plugin `src/sync.ts`/`src/seed.ts` and CLI
  `cli/sync-agent-context.py`, [#2](https://github.com/jjgouveia/agent-context-bridge/pull/2)).
  With the variable set, `CLAUDE.md`, the `SessionStart` hook (`settings.json`) and
  the MCP entry go to `$CLAUDE_CONFIG_DIR`, and the state file to
  `$CLAUDE_CONFIG_DIR/.claude.json` (verified on Claude Code 2.1.346 and 2.1.347).
  Unset or empty keeps `~/.claude` and `~/.claude.json`. A leading `~` is expanded.
  Sync stays idempotent. This restores the global `CLAUDE.md` content (via the
  bootstrap + hook), the `agent-bootstrap.md` pointer and `read_agent_context` on
  Claude Code 2.1.347, which silently stopped loading `~/.claude/CLAUDE.md` when
  `CLAUDE_CONFIG_DIR` was set and the repo lived inside `$HOME`.
- **CLI Claude hook on Linux/macOS**: off Windows the hook is now the POSIX
  `cat` command (it was `cmd.exe` on every OS, so it never ran); an old `cmd.exe`
  hook is repaired in place.

### Docs

- README (EN/PT): `CLAUDE_CONFIG_DIR` behavior, the 2.1.347 context, recommendations
  (same variable for sync and `claude`, pin the Claude Code version, canary) and
  known limits ([#3](https://github.com/jjgouveia/agent-context-bridge/issues/3)):
  `~/.claude/rules/` is not managed; `CLAUDE.md` content is only harvested when the
  bootstrap is created; `settings.json`/`.claude.json` are only edited if they exist.
