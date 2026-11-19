import { fileURLToPath } from 'node:url'
import { loadPlugins } from '@shadestack/plugin-sdk/testing'
import { checkComponent } from '@shadestack/plugin-website/sdk/testing'
import { beforeAll, describe, expect, it } from 'vitest'
import plugin from '../../plugin.ts'
import { ADDRESS_STATES, COMPANY_STATES, STARTERS } from '../../server/starters.ts'

// Each starter is a component the website editor takes as it is: checked here, not first when an admin adds it. The
// routes they call (`/address`, `/company/search`) come from this plugin's own manifest.
describe('the starter components', () => {
  beforeAll(async () => {
    // No database: the registry is all the check reads.
    await loadPlugins([plugin], { db: undefined as never, migrate: false, pluginDirs: { [plugin.name]: fileURLToPath(new URL('../..', import.meta.url)) } })
  })

  for (const starter of STARTERS) {
    it(`${starter.name} is a component the editor takes`, () => {
      expect(checkComponent(starter as never, { uses: STARTERS as never })).toEqual([])
    })
  }

  it('shares its states with the shop\'s cart under the same names, for the session only', () => {
    // The shop's cart (`SHARED_STATES` in its starters) declares these six; the lookups fill them in.
    expect([...ADDRESS_STATES, ...COMPANY_STATES]).toEqual(['addrStreet', 'addrNumber', 'addrPostcode', 'addrTown', 'bizName', 'bizKvk'])
    for (const starter of STARTERS) {
      const island = (starter.component.tree.nodes as { state: Record<string, { kept?: unknown }> }[])[0]!
      const kept = Object.entries(island.state).filter(([, declared]) => declared.kept !== undefined)
      expect(kept.length).toBeGreaterThan(0)
      expect(kept.every(([, declared]) => declared.kept === 'session')).toBe(true)
    }
  })

  it('is contributed to the website plugin, which takes starters from plugins', () => {
    expect(plugin.contributes).toEqual({ website: { starters: STARTERS } })
  })
})
