// Must be imported FIRST in worker-commands.test.ts: redirects HOME to a
// throwaway dir before sync.ts captures it at module load. Without this the
// command tests would run sync/unsync against the developer's real machine.
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'acb-cmdhome-'))
process.env.USERPROFILE = home
process.env.HOME = home
// A CLAUDE_CONFIG_DIR inherited from the developer's shell would redirect the
// Claude bindings out of the throwaway home and into the real config dir.
delete process.env.CLAUDE_CONFIG_DIR

// Seed one harness so sync has something to provision.
mkdirSync(join(home, '.claude'), { recursive: true })
writeFileSync(join(home, '.claude', 'CLAUDE.md'), '# my own rules\n', 'utf-8')

export const TEST_HOME = home
