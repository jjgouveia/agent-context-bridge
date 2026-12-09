// Command wiring tests. The v0.3.1 review caught agent-context-bridge.unsync
// declared in the manifest but never registered in the worker. This test
// exists so that class of bug can never ship again: every manifest command
// must actually run.
import './test-home-setup'
import { TEST_HOME } from './test-home-setup'
import { assert, mountWorker, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as main from './worker'

test('all three manifest commands are registered and invocable', async () => {
  const worker = await mountWorker(main)
  for (const id of ['agent-context-bridge.sync', 'agent-context-bridge.status', 'agent-context-bridge.unsync']) {
    try {
      await worker.command(id)
    } catch (e) {
      assert.fail(`command ${id} is not registered or threw: ${e}`)
    }
  }
  await worker.deactivate()
})

test('sync provisions and unsync reverts, end to end through the commands', async () => {
  const worker = await mountWorker(main)
  const claudeMd = join(TEST_HOME, '.claude', 'CLAUDE.md')

  await worker.command('agent-context-bridge.sync')
  assert.ok(
    readFileSync(claudeMd, 'utf-8').includes('agent-bootstrap.md'),
    'sync command writes the pointer'
  )
  assert.ok(
    readFileSync(claudeMd, 'utf-8').includes('# my own rules'),
    'pre-existing content survives sync'
  )

  await worker.command('agent-context-bridge.unsync')
  const after = readFileSync(claudeMd, 'utf-8')
  assert.ok(!after.includes('agent-bootstrap.md'), 'unsync command removes the pointer')
  assert.ok(after.includes('# my own rules'), 'pre-existing content survives unsync')

  await worker.deactivate()
})
