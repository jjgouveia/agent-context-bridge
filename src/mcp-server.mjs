#!/usr/bin/env node
// Agent Context Bridge — MCP server over stdio (newline-delimited JSON-RPC 2.0).
// Exposes the canonical context to agents whose prompt path has no hook seam
// (structured/chat sessions). The agent reads context://canonical once and has
// the same bootstrap the envelope delivers elsewhere.
import { createInterface } from 'node:readline'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const CANONICAL = join(homedir(), '.agents', 'agent-bootstrap.md')
const URI = 'context://canonical'

function contextText() {
  if (!existsSync(CANONICAL)) {
    return `Canonical context file not found at ${CANONICAL}. Run the sync: python ${join(homedir(), '.agents', 'sync-agent-context.py')}`
  }
  return readFileSync(CANONICAL, 'utf-8')
}

function send(id, result, error) {
  const msg = error ? { jsonrpc: '2.0', id, error } : { jsonrpc: '2.0', id, result }
  process.stdout.write(JSON.stringify(msg) + '\n')
}

const rl = createInterface({ input: process.stdin })
rl.on('line', (line) => {
  let req
  try {
    req = JSON.parse(line)
  } catch {
    return
  }
  const { id, method, params } = req
  if (id === undefined) return // notification: nothing to answer

  switch (method) {
    case 'initialize':
      send(id, {
        protocolVersion: params?.protocolVersion ?? '2024-11-05',
        capabilities: { resources: {}, tools: {} },
        serverInfo: { name: 'agent-context-bridge', version: '0.1.0' }
      })
      return
    case 'ping':
      return send(id, {})
    case 'resources/list':
      return send(id, {
        resources: [
          {
            uri: URI,
            name: 'Agent bootstrap context',
            description: 'Canonical cross-harness context: napkins, cursor rules, conventions',
            mimeType: 'text/markdown'
          }
        ]
      })
    case 'resources/read':
      if (params?.uri === URI) {
        return send(id, {
          contents: [{ uri: URI, mimeType: 'text/markdown', text: contextText() }]
        })
      }
      return send(id, undefined, { code: -32002, message: `resource not found: ${params?.uri}` })
    case 'resources/templates/list':
      return send(id, { resourceTemplates: [] })
    case 'tools/list':
      return send(id, {
        tools: [
          {
            name: 'read_agent_context',
            description:
              'Reads the canonical agent context (bootstrap): repo napkins, cursor rules, and global conventions. Call once at session start.',
            inputSchema: { type: 'object', properties: {} }
          }
        ]
      })
    case 'tools/call':
      if (params?.name === 'read_agent_context') {
        return send(id, { content: [{ type: 'text', text: contextText() }] })
      }
      return send(id, undefined, { code: -32602, message: `unknown tool: ${params?.name}` })
    default:
      return send(id, undefined, { code: -32601, message: `method not found: ${method}` })
  }
})
