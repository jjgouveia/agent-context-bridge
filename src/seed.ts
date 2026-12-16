// Bootstrap seeding: harvests the instruction files the user ALREADY has
// scattered across harnesses (CLAUDE.md, GEMINI.md, cursor rules…) and
// composes a first canonical bootstrap from them — much better than a blank
// template, since most people installing this already wrote rules somewhere.
// What was never written anywhere can't be invented; the composed draft says
// so and asks for review.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export interface HarvestSource {
  label: string
  content: string
}

// Lines that are pointers back to the canonical file (or this plugin) must
// never be harvested into the bootstrap itself — they'd be circular.
const SELF_REFERENCE = /agent-bootstrap|agent-context-bridge/i

function stripFrontmatter(text: string): string {
  return text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
}

function stripNoise(text: string): string {
  return stripFrontmatter(text)
    .split(/\r?\n/)
    .filter((line) => !SELF_REFERENCE.test(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const normalize = (text: string): string => text.replace(/\s+/g, ' ').trim().toLowerCase()

// Pure composition — unit-tested. `sources` arrive pre-filtered by the caller.
export function composeBootstrap(sources: HarvestSource[], today: string): string {
  const seen = new Set<string>()
  const sections: string[] = []
  for (const src of sources) {
    const cleaned = stripNoise(src.content)
    if (cleaned.length < 20) continue // nothing real to migrate
    const key = normalize(cleaned)
    if (seen.has(key)) continue // same file copied to several harnesses
    seen.add(key)
    sections.push(`## Migrado de ${src.label}\n\n${cleaned}`)
  }
  if (sections.length === 0) return ''

  return [
    '# agent-bootstrap.md — contexto global compartilhado',
    '',
    `> Rascunho gerado automaticamente em ${today} a partir das instruções que`,
    '> já existiam nesta máquina. **Revise**: apague o que não se aplica mais,',
    '> funda duplicatas e ordene por importância. As seções abaixo mantêm a',
    '> proveniência de cada trecho.',
    '',
    ...sections.flatMap((s) => [s, '']),
    '---',
    '',
    '## Instruções de manutenção',
    '',
    'Este arquivo é a fonte única de contexto cross-agent. Edite só ele; cada',
    'harness chega aqui pelo seu binding nativo (regras auto-load, SessionStart',
    'hooks, `instructions`, MCP). Não duplique o conteúdo nos arquivos originais',
    '— agora eles carregam apenas um ponteiro para cá.',
    ''
  ].join('\n')
}

function readIfExists(path: string): string | undefined {
  try {
    if (existsSync(path)) return readFileSync(path, 'utf-8')
  } catch {
    /* unreadable — skip */
  }
  return undefined
}

// Scans the harness instruction files that exist on this machine. Must run
// BEFORE the binding sync writes pointers into those same files.
// claudeConfigDir: the resolved $CLAUDE_CONFIG_DIR when set. Its CLAUDE.md is
// what Claude Code loads then, so it is harvested too; ~/.claude/CLAUDE.md
// stays in the list because that is where the user's older rules usually are.
export function harvestSources(home: string, claudeConfigDir?: string): HarvestSource[] {
  const out: HarvestSource[] = []
  const singles: Array<[string, string]> = [
    ['~/.claude/CLAUDE.md', join(home, '.claude', 'CLAUDE.md')],
    ...(claudeConfigDir && claudeConfigDir !== join(home, '.claude')
      ? [['$CLAUDE_CONFIG_DIR/CLAUDE.md', join(claudeConfigDir, 'CLAUDE.md')] as [string, string]]
      : []),
    ['~/.codex/AGENTS.md', join(home, '.codex', 'AGENTS.md')],
    ['~/.config/opencode/AGENTS.md', join(home, '.config', 'opencode', 'AGENTS.md')],
    ['~/.gemini/GEMINI.md', join(home, '.gemini', 'GEMINI.md')],
    ['~/.codeium/windsurf/memories/global_rules.md', join(home, '.codeium', 'windsurf', 'memories', 'global_rules.md')]
  ]
  for (const [label, path] of singles) {
    const content = readIfExists(path)
    if (content) out.push({ label, content })
  }
  try {
    const rulesDir = join(home, '.cursor', 'rules')
    for (const file of readdirSync(rulesDir)) {
      if (!file.endsWith('.mdc')) continue
      const content = readIfExists(join(rulesDir, file))
      if (content) out.push({ label: `~/.cursor/rules/${file}`, content })
    }
  } catch {
    /* no cursor rules dir — fine */
  }
  return out
}
