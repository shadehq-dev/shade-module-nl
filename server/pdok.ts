import type { Address } from '../shared/nl.ts'

/*
 * PDOK's Locatieserver (https://api.pdok.nl, free, no key) over the module's own `fetch` (`moduleFetch`: https to the
 * declared host only, with SHADE's breaker): the street and town of a postcode and house number. Only the fields
 * asked for are read; nothing of the visitor's goes out but a postcode and a house number.
 */

export const PDOK_API = 'https://api.pdok.nl/bzk/locatieserver/search/v3_1'

/** A call must answer in this long, or the form shows nothing (the visitor types the address by hand). */
export const PDOK_TIMEOUT_MS = 3000

export type OutboundFetch = (url: string, init: RequestInit) => Promise<Response>

interface PdokDoc {
  straatnaam?: unknown
  woonplaatsnaam?: unknown
  gemeentenaam?: unknown
  postcode?: unknown
}

const text = (value: unknown): string | null => typeof value === 'string' && value.trim() ? value.trim() : null

/** The address at a postcode and house number, or null when PDOK knows none. Throws when PDOK cannot be reached. */
export async function lookupAddress(outbound: OutboundFetch, postcode: string, houseNumber: string, baseUrl: string = PDOK_API): Promise<Address | null> {
  const query = new URLSearchParams({ q: `postcode:${postcode}`, rows: '1', fl: 'straatnaam,woonplaatsnaam,gemeentenaam,postcode,huisnummer' })
  query.append('fq', 'type:adres')
  query.append('fq', `huisnummer:${houseNumber}`)
  const response = await outbound(`${baseUrl.replace(/\/+$/, '')}/free?${query}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(PDOK_TIMEOUT_MS) })
  if (!response.ok) throw new Error(`PDOK answered ${response.status}`)
  const body = await response.json() as { response?: { docs?: PdokDoc[] } }
  const doc = body.response?.docs?.[0]
  const street = text(doc?.straatnaam)
  const town = text(doc?.woonplaatsnaam)
  if (!doc || !street || !town) return null
  return { street, houseNumber, postcode: text(doc.postcode) ?? postcode, town, municipality: text(doc.gemeentenaam) }
}
