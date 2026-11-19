import { parseInput, type PluginRoute } from '@shadestack/plugin-sdk/server'
import { AddressAnswer, AddressQuery, CompanyGetAnswer, CompanyGetInput, CompanySearchAnswer, CompanySearchInput, StatusAnswer } from '../shared/routes.ts'
import { addressLookup, companyGet, companySearch, statusOf } from './service.ts'

/**
 * The plugin's routes, served at `/api/v1/account/nl/*`. The address lookup and the status are public (PDOK costs
 * nobody anything), limited per IP. The company lookup costs the operator money at KvK: only for a signed-in account
 * (the site's checkout), `POST` so another site cannot trigger it with a link, limited per account (and, as for every
 * account route, per IP), and by the daily limit in the settings.
 */
export const routes: PluginRoute[] = [
  {
    method: 'GET',
    path: '/status',
    auth: 'public',
    rateLimit: { limit: 120, windowMs: 60_000, key: 'ip' },
    // A switch an admin flips shows on the site within five minutes.
    cache: { maxAgeSeconds: 300 },
    doc: { summary: 'Which lookups are switched on, so a page shows them or not' },
    answer: StatusAnswer,
    handler: ctx => statusOf(ctx)
  },
  {
    method: 'GET',
    path: '/address',
    auth: 'public',
    rateLimit: { limit: 60, windowMs: 60_000, key: 'ip' },
    cache: { maxAgeSeconds: 300 },
    doc: { summary: 'The street and town of a postcode and house number (PDOK), when the lookup is switched on', query: AddressQuery },
    answer: AddressAnswer,
    handler: async (ctx, request): Promise<AddressAnswer> => {
      const { postcode, number, language } = parseInput(AddressQuery, request.query)
      if (!(await statusOf(ctx)).address) return { enabled: false, found: false, street: null, houseNumber: null, postcode: null, town: null, municipality: null }
      const address = await addressLookup(ctx, postcode, number, language)
      return { enabled: true, found: address !== null, street: address?.street ?? null, houseNumber: address?.houseNumber ?? null, postcode: address?.postcode ?? null, town: address?.town ?? null, municipality: address?.municipality ?? null }
    }
  },
  {
    method: 'POST',
    path: '/company/search',
    auth: 'account',
    rateLimit: { limit: 30, windowMs: 10 * 60_000, key: 'account' },
    doc: { summary: 'Companies in the KvK register by name or KvK number, for a signed-in account in a business checkout', body: CompanySearchInput },
    answer: CompanySearchAnswer,
    handler: async (ctx, request) => {
      const { query, language } = parseInput(CompanySearchInput, request.body)
      if (!(await statusOf(ctx)).company) return { enabled: false, companies: [] }
      return { enabled: true, companies: await companySearch(ctx, query, language) }
    }
  },
  {
    method: 'POST',
    path: '/company/get',
    auth: 'account',
    rateLimit: { limit: 30, windowMs: 10 * 60_000, key: 'account' },
    doc: { summary: 'One company by KvK number, with its address, for a signed-in account in a business checkout', body: CompanyGetInput },
    answer: CompanyGetAnswer,
    handler: async (ctx, request) => {
      const { kvkNumber, language } = parseInput(CompanyGetInput, request.body)
      if (!(await statusOf(ctx)).company) return { enabled: false, company: null }
      return { enabled: true, company: await companyGet(ctx, kvkNumber, language) }
    }
  }
]
