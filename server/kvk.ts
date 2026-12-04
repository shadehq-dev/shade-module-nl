import type { Company } from '../shared/nl.ts'
import type { OutboundFetch } from './pdok.ts'

/*
 * KvK's Handelsregister APIs (https://developers.kvk.nl) over the module's own `fetch`, with the operator's own API
 * key in the `apikey` header. KvK charges the operator for some queries, so only what is needed is asked: the search
 * (Zoeken v2, which carries the address of each result) answers both a name and a number; the basic profile
 * (Basisprofiel v1) is asked only for a number whose search result has no Dutch address. The key is never put in an
 * error message.
 */

export const KVK_API = 'https://api.kvk.nl/api'
export const KVK_TIMEOUT_MS = 5000

interface KvkAddress {
  straatnaam?: unknown
  huisnummer?: unknown
  huisletter?: unknown
  postcode?: unknown
  plaats?: unknown
}

const text = (value: unknown): string | null => typeof value === 'string' && value.trim() ? value.trim() : null
const numberText = (value: unknown): string | null => typeof value === 'number' ? String(value) : text(value)

function companyOf(kvkNumber: string, name: string, address: KvkAddress | undefined): Company {
  const number = numberText(address?.huisnummer)
  const letter = text(address?.huisletter)
  return {
    kvkNumber,
    name,
    street: text(address?.straatnaam),
    houseNumber: number ? `${number}${letter ?? ''}` : null,
    postcode: text(address?.postcode)?.replace(/\s+/g, '') ?? null,
    town: text(address?.plaats)
  }
}

export interface KvkOptions {
  apiKey: string
  fetch: OutboundFetch
  /** Default `KVK_API`. */
  baseUrl?: string
}

export interface KvkClient {
  /** Companies by name, or the one with a KvK number: at most `limit`. */
  search(input: { name?: string, kvkNumber?: string }, limit: number): Promise<Company[]>
  /** The basic profile of a KvK number, or null. */
  profile(kvkNumber: string): Promise<Company | null>
}

/** KvK refused the key (wrong, expired or not for this API). */
export class KvkRejected extends Error {}

export function createKvkClient(options: KvkOptions): KvkClient {
  const base = (options.baseUrl ?? KVK_API).replace(/\/+$/, '')

  async function get(path: string): Promise<unknown> {
    const response = await options.fetch(`${base}${path}`, { headers: { accept: 'application/json', apikey: options.apiKey }, signal: AbortSignal.timeout(KVK_TIMEOUT_MS) })
    if (response.status === 404) return null
    if (response.status === 401 || response.status === 403) throw new KvkRejected('KvK did not accept the API key')
    if (!response.ok) throw new Error(`KvK answered ${response.status}`)
    return response.json()
  }

  return {
    async search({ name, kvkNumber }, limit) {
      const query = new URLSearchParams({ resultatenPerPagina: String(limit) })
      if (kvkNumber) query.set('kvkNummer', kvkNumber)
      else if (name) query.set('naam', name)
      const body = await get(`/v2/zoeken?${query}`) as { resultaten?: { kvkNummer?: unknown, naam?: unknown, adres?: { binnenlandsAdres?: KvkAddress } }[] } | null
      const found = new Map<string, Company>()
      for (const result of body?.resultaten ?? []) {
        const number = text(result.kvkNummer)
        const title = text(result.naam)
        if (number && title && !found.has(number)) found.set(number, companyOf(number, title, result.adres?.binnenlandsAdres))
      }
      return [...found.values()].slice(0, limit)
    },
    async profile(kvkNumber) {
      const body = await get(`/v1/basisprofielen/${encodeURIComponent(kvkNumber)}`) as { naam?: unknown, _embedded?: { hoofdvestiging?: { adressen?: (KvkAddress & { type?: unknown })[] } } } | null
      const name = text(body?.naam)
      if (!body || !name) return null
      const addresses = body._embedded?.hoofdvestiging?.adressen ?? []
      return companyOf(kvkNumber, name, addresses.find(address => address.type === 'bezoekadres') ?? addresses[0])
    }
  }
}
