// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
export interface AcbBinding {
  label: string
  path: string
  status: string
  detail?: string
  mechanism?: string
}

export interface AcbState {
  ok: number
  total: number
  bindings: AcbBinding[]
  injectedTerminals: number
  contextPath: string | null
  contextBytes: number
  injectPrompts: string
}

declare module 'orca' {
  interface PluginRequests {
    /** Current bindings + injection state. */
    'acb.state': { output: AcbState }
    /** Re-runs the bindings sync and answers the new state. */
    'acb.sync': { output: AcbState }
  }
  interface PluginPanelEvents {
    /** Posted after an injection or a sync; panels re-request acb.state. */
    'acb.changed': Record<string, never>
  }
}
