import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import type { Feature, Features } from '../src/core/features'

// Declare entry points and their substitutes together. One rule may cover
// several related shell integrations, including lazy imports and styles.
type Boundary = {
  entries: [find: string | RegExp, substitute: string][]
  implementation: RegExp
}

const boundaries: Record<Feature, Boundary> = {
  agent: {
    entries: [
      [/^\.{1,2}\/(modules\/)?agent\/(workspace|settings|RelaySkillNotice)$/, 'modules/disabledAgent.ts'],
      [/^\.\/agent(Commands)?\.js$/, 'core/disabledAgent.ts'],
      ['./modules/agent/styles.css', 'modules/disabled.css'],
    ],
    implementation: /\/src\/(modules\/agent\/|core\/(agent|agentCommands|modelResponses)\.ts$)/,
  },
  relay: {
    entries: [
      [/^\.\.\/modules\/relay\/(feed|bindings|Relay|Settings)$/, 'modules/disabledRelay.ts'],
      ['./relayCommands.js', 'core/disabledRelay.ts'],
      ['./modules/relay/messenger.css', 'modules/disabled.css'],
    ],
    implementation: /\/src\/(modules\/relay\/|core\/(relayCommands|relayFiles)\.ts$)/,
  },
  procurement: {
    entries: [
      ['../modules/procurement', 'modules/disabledViews.ts'],
      ['./procurementCommands.js', 'core/disabledBusiness.ts'],
      ['./modules/procurement/styles.css', 'modules/disabled.css'],
    ],
    implementation: /\/src\/(modules\/procurement\/|core\/procurementCommands\.ts$)/,
  },
  finance: {
    entries: [
      ['../modules/finance', 'modules/disabledViews.ts'],
      ['./financeCommands.js', 'core/disabledBusiness.ts'],
    ],
    implementation: /\/src\/(modules\/finance\/|core\/financeCommands\.ts$)/,
  },
  people: {
    entries: [
      ['../modules/people', 'modules/disabledViews.ts'],
      ['./modules/people/styles.css', 'modules/disabled.css'],
    ],
    implementation: /\/src\/modules\/people\//,
  },
  orgChart: {
    entries: [
      ['./OrgChart', 'modules/disabledViews.ts'],
      ['./chart.css', 'modules/disabled.css'],
    ],
    implementation: /\/src\/modules\/people\/(OrgChart|OrgConnections|OrgSearch|orgCamera|useOrgViewport)\./,
  },
}

export function workspaceModules(features: Features): Plugin {
  const keys = Object.keys(boundaries) as Feature[]
  const omitted = keys.filter(key => !features[key]).map(key => boundaries[key])
  const alias = omitted.flatMap(rule => rule.entries.map(([find, path]) => ({
    find, replacement: fileURLToPath(new URL('../src/' + path, import.meta.url)),
  })))
  return {
    name: 'workspace-modules',
    enforce: 'pre',
    config() {
      return {define:{__CODENAME_FEATURES__:JSON.stringify(features)}, resolve:{alias}}
    },
    // Fail a release if a direct import bypasses an omitted public entry point.
    generateBundle(_, bundle) {
      if (!omitted.length) return
      for (const asset of Object.values(bundle)) {
        if (asset.type !== 'chunk') continue
        for (const id of Object.keys(asset.modules)) {
          if (omitted.some(rule => rule.implementation.test(id))) this.error('Excluded implementation in bundle ' + id)
        }
      }
    },
  }
}
