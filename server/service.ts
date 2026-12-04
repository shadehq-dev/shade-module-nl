import {
  conflict,
  getModuleSettings,
  messages,
  moduleFetch,
  moduleKv,
  providerUrl,
  ShadeError,
  type ServiceContext
} from '@shadestack/module-sdk/server'
import type { Address, Company, NlStatus } from '../shared/nl.ts'
import type { NlSettingValues } from '../shared/settings.ts'
import { createKvkClient, KVK_API, KvkRejected, type KvkClient } from './kvk.ts'
import { lookupAddress, PDOK_API } from './pdok.ts'

/*
 * The two services, each opt-in: off until an admin switches it on in the module's settings. Answers are cached in the
 * module's own kv (an address 24 hours, a company 1 hour, "nothing found" 5 minutes), so the same question reaches
 * PDOK or KvK once. KvK's queries cost the operator money: its daily limit counts only the queries that went out.
 * The texts of a refusal are the visitor's (`locales/<language>.json`), in the page's language.
 */

const DAY_MS = 24 * 60 * 60 * 1000
const ADDRESS_TTL_MS = DAY_MS
const COMPANY_TTL_MS = 60 * 60 * 1000
const MISS_TTL_MS = 5 * 60 * 1000
const SEARCH_RESULTS = 10

type Settings = Partial<NlSettingValues>

const settingsOf = (ctx: ServiceContext): Promise<Settings> => getModuleSettings<Settings>(ctx, 'nl')
const keyOf = (settings: Settings): string | null => typeof settings.kvkApiKey === 'string' && settings.kvkApiKey.trim() ? settings.kvkApiKey.trim() : null

export async function statusOf(ctx: ServiceContext): Promise<NlStatus> {
  const settings = await settingsOf(ctx)
  return { address: settings.pdokEnabled === true, company: settings.kvkEnabled === true && keyOf(settings) !== null }
}

/** A visitor's text in their language. */
async function textOf(ctx: ServiceContext, language: string | null | undefined, key: string): Promise<string> {
  return (await messages(ctx, language ?? null)).t(key)
}

/** A service that is off (or, for KvK, without its key): CONFLICT, so a caller asks `status` first. */
async function disabled(ctx: ServiceContext, service: 'address' | 'company', language?: string | null): Promise<ShadeError> {
  return conflict({ key: `nl.errors.${service}Disabled` }, await textOf(ctx, language, `errors.${service}Disabled`))
}

/** The service could not answer in time (or its breaker is open, or the daily limit is used): UNAVAILABLE, and the form lets the visitor type. */
async function unavailable(ctx: ServiceContext, error: unknown, language?: string | null, which: 'unavailable' | 'limit' = 'unavailable'): Promise<ShadeError> {
  const failure = new ShadeError('UNAVAILABLE', await textOf(ctx, language, `errors.${which}`), undefined, { key: `nl.errors.${which}` })
  Object.defineProperty(failure, 'cause', { value: error, enumerable: false })
  return failure
}

/** What is kept: `value` is null for "nothing found". */
interface Kept<T> { value: T | null }

async function cached<T>(ctx: ServiceContext, key: string, ttlMs: number, load: () => Promise<T | null>): Promise<T | null> {
  const kv = moduleKv(ctx)
  const known = await kv.get(key) as Kept<T> | null
  if (known && typeof known === 'object' && 'value' in known) return known.value
  const value = await load()
  await kv.set(key, { value } as never, { ttlMs: value ? ttlMs : MISS_TTL_MS })
  return value
}

/** The street and town at a postcode (as `1234AB`) and house number. Null when there is no such address. */
export async function addressLookup(ctx: ServiceContext, postcode: string, houseNumber: string, language?: string | null): Promise<Address | null> {
  const settings = await settingsOf(ctx)
  if (settings.pdokEnabled !== true) throw await disabled(ctx, 'address', language)
  return cached<Address>(ctx, `address:${postcode}:${houseNumber}`, ADDRESS_TTL_MS, async () => {
    try {
      return await lookupAddress((url, init) => moduleFetch(ctx, url, init), postcode, houseNumber, providerUrl(ctx, 'pdok') ?? PDOK_API)
    } catch (error) {
      throw await unavailable(ctx, error, language)
    }
  })
}

/** Counts a query KvK charges for against today's limit: UNAVAILABLE once the operator's daily limit is reached. */
async function spend(ctx: ServiceContext, limit: number, language?: string | null): Promise<void> {
  const day = new Date().toISOString().slice(0, 10)
  const count = ctx.counters
    ? (await ctx.counters.hit(`nl:kvk:${day}`, { limit, windowMs: DAY_MS })).count
    : await moduleKv(ctx).increment(`spend:${day}`)
  if (count > limit) throw await unavailable(ctx, null, language, 'limit')
}

async function kvkFor(ctx: ServiceContext, language?: string | null): Promise<{ client: KvkClient, limit: number }> {
  const settings = await settingsOf(ctx)
  const apiKey = keyOf(settings)
  if (settings.kvkEnabled !== true || !apiKey) throw await disabled(ctx, 'company', language)
  return { client: createKvkClient({ apiKey, fetch: (url, init) => moduleFetch(ctx, url, init), baseUrl: providerUrl(ctx, 'kvk') ?? KVK_API }), limit: settings.kvkDailyLimit ?? 200 }
}

/** Runs one of KvK's queries after counting it; a refused key is a CONFLICT, anything else UNAVAILABLE. */
async function queried<T>(ctx: ServiceContext, language: string | null | undefined, run: (kvk: KvkClient) => Promise<T>): Promise<T> {
  const { client, limit } = await kvkFor(ctx, language)
  await spend(ctx, limit, language)
  try {
    return await run(client)
  } catch (error) {
    if (error instanceof KvkRejected) throw conflict({ key: 'nl.errors.kvkKeyRejected' }, await textOf(ctx, language, 'errors.kvkKeyRejected'))
    throw await unavailable(ctx, error, language)
  }
}

/** Companies by name (at most ten); a query of eight digits is a KvK number. */
export async function companySearch(ctx: ServiceContext, query: string, language?: string | null): Promise<Company[]> {
  await kvkFor(ctx, language)
  if (/^\d{8}$/.test(query)) {
    const one = await companyGet(ctx, query, language)
    return one ? [one] : []
  }
  const key = `search:${query.toLowerCase().replace(/\s+/g, ' ')}`
  const found = await cached<{ companies: Company[] }>(ctx, key, COMPANY_TTL_MS, async () => ({ companies: await queried(ctx, language, kvk => kvk.search({ name: query }, SEARCH_RESULTS)) }))
  return found?.companies ?? []
}

/** One company by KvK number: the search result (it carries the address), else the basic profile. */
export async function companyGet(ctx: ServiceContext, kvkNumber: string, language?: string | null): Promise<Company | null> {
  await kvkFor(ctx, language)
  return cached<Company>(ctx, `company:${kvkNumber}`, COMPANY_TTL_MS, async () => {
    const [first] = await queried(ctx, language, kvk => kvk.search({ kvkNumber }, 1))
    if (first?.street && first.postcode) return first
    const profile = await queried(ctx, language, kvk => kvk.profile(kvkNumber))
    return profile ?? first ?? null
  })
}
