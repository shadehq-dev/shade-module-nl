import { defineModule } from '@shadestack/module-sdk/server'
import { SECRET_SETTINGS, SETTINGS_FIELDS } from './shared/settings.ts'
import { provides } from './server/calls.ts'
import { routes } from './server/routes.ts'
import { STARTERS } from './server/starters.ts'

export * from './shared/index.ts'

/**
 * Dutch services (SHADE plan batch NL1): two lookups that save visitors typing, each opt-in and off until an admin
 * switches it on. PDOK's address lookup (postcode and house number give street and town; free, no key) and KvK's
 * company lookup (name or number give the company's name and address; the operator's own KvK API key). Pages reach
 * them through public routes (`/api/v1/account/nl/*`) and degrade silently when they are off; a module that requires
 * this one calls them (`provides`).
 */
export default defineModule({
  name: 'nl',
  version: '0.1.0',
  shade: '^0.1.0-next.0',
  description: 'Dutch address lookup (PDOK) and company lookup (KvK), each switched on separately.',

  // What it may do (SHADE decision 0011): its own routes, its cache, and these two hosts over https. The company lookup
  // answers signed-in accounts only (`auth: 'account'`), so it needs the optional accounts capability; the address
  // lookup is public and works without it.
  capabilities: {
    http: {},
    accounts: { need: 'optional' },
    kv: { data: { purpose: 'Answers of PDOK and KvK kept for a short while (a postcode and house number with their street and town, a company with its address), so the same question is asked once', personal: 'none' } },
    network: { hosts: ['api.pdok.nl', 'api.kvk.nl'] }
  },

  // The KvK key is a secret; nothing is required, so the module switches on and both lookups stay off until chosen.
  settings: { fields: SETTINGS_FIELDS, secrets: [...SECRET_SETTINGS] },

  server: { routes },

  provides,

  // The Dutch address and company lookup blocks for the website editor, only while the website module is installed and on.
  contributes: { website: { starters: STARTERS } },

  admin: {
    locales: 'admin/locales'
  }
})
