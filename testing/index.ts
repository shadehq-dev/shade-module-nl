import { stubPluginNetwork, type OutboundRequest } from '@shadestack/plugin-sdk/testing'

/*
 * Stand-ins for PDOK and KvK in a plugin's tests (`@shadestack/plugin-nl/testing`): the plugin's calls to api.pdok.nl
 * and api.kvk.nl reach these instead (`stubPluginNetwork`), nothing leaves the machine. For tests only.
 */

/** A test key for the plugin's settings. */
export const TEST_KVK_KEY = 'kvk-test-key'

const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })

interface KvkTestAddress { straatnaam: string, huisnummer: number, huisletter?: string, postcode: string, plaats: string }

export interface FakeDutchServices {
  /** The addresses PDOK knows, by `postcode:houseNumber` (`1012AB:1`). */
  addresses: Map<string, { straatnaam: string, woonplaatsnaam: string, gemeentenaam: string }>
  /** The companies KvK knows, by KvK number; `address: null` has none in the search result (only the basic profile does). */
  companies: Map<string, { naam: string, address: KvkTestAddress | null, profileAddress?: KvkTestAddress }>
  /** The requests that reached each host, in order (url and, for KvK, whether the key was sent). */
  pdokRequests: string[]
  kvkRequests: { url: string, apikey: string | null }[]
  /** Instead of answering: a status for every call (PDOK or KvK down, a key refused). Null: answer as usual. */
  pdokStatus: number | null
  kvkStatus: number | null
  /** Puts the real network back. */
  restore: () => void
}

/** Starts the stand-ins; `restore()` it in `afterEach`. */
export function fakeDutchServices(): FakeDutchServices {
  const fake: FakeDutchServices = {
    addresses: new Map(),
    companies: new Map(),
    pdokRequests: [],
    kvkRequests: [],
    pdokStatus: null,
    kvkStatus: null,
    restore: () => {}
  }
  const send = async (url: URL, request: OutboundRequest): Promise<Response> => {
    if (url.hostname === 'api.pdok.nl') {
      fake.pdokRequests.push(url.href)
      if (fake.pdokStatus) return json(fake.pdokStatus, {})
      const postcode = /^postcode:(.+)$/.exec(url.searchParams.get('q') ?? '')?.[1]
      const number = url.searchParams.getAll('fq').map(filter => /^huisnummer:(\d+)$/.exec(filter)?.[1]).find(Boolean)
      const found = fake.addresses.get(`${postcode}:${number}`)
      return json(200, { response: { numFound: found ? 1 : 0, docs: found ? [{ ...found, postcode, huisnummer: Number(number) }] : [] } })
    }
    if (url.hostname === 'api.kvk.nl') {
      fake.kvkRequests.push({ url: url.href, apikey: request.headers.get('apikey') })
      if (fake.kvkStatus) return json(fake.kvkStatus, {})
      const profile = /\/v1\/basisprofielen\/(\d{8})$/.exec(url.pathname)
      if (profile) {
        const company = fake.companies.get(profile[1]!)
        if (!company) return json(404, {})
        const address = company.profileAddress ?? company.address
        return json(200, { kvkNummer: profile[1], naam: company.naam, _embedded: { hoofdvestiging: { adressen: address ? [{ type: 'bezoekadres', ...address }] : [] } } })
      }
      if (url.pathname.endsWith('/v2/zoeken')) {
        const number = url.searchParams.get('kvkNummer')
        const name = url.searchParams.get('naam')?.toLowerCase()
        const results = [...fake.companies].filter(([kvk, company]) => number ? kvk === number : name ? company.naam.toLowerCase().includes(name) : false)
        return json(200, { resultaten: results.map(([kvkNummer, company]) => ({ kvkNummer, naam: company.naam, ...(company.address ? { adres: { binnenlandsAdres: company.address } } : {}) })) })
      }
    }
    return json(404, {})
  }
  fake.restore = stubPluginNetwork({ resolve: async () => ['8.8.8.8'], send })
  return fake
}
