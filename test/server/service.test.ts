import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { callModule, moduleKv, type ServiceContext, type ShadeModule } from '@shadestack/module-sdk/server'
import { grantCapability, testInstance, updateModuleSettings, type TestInstance } from '@shadestack/module-sdk/testing'
import nl from '../../module.ts'
import { NL_CALLS } from '../../shared/calls.ts'
import { addressLookup, companyGet, companySearch, statusOf } from '../../server/service.ts'
import { routes } from '../../server/routes.ts'
import { fakeDutchServices, TEST_KVK_KEY, type FakeDutchServices } from '../../testing/index.ts'

const moduleDirs = { nl: fileURLToPath(new URL('../..', import.meta.url)) }

/** A module that requires this one, as commerce or forms would. */
const shop: ShadeModule = { name: 'shop', version: '1.0.0', description: 'Calls the lookups', requires: { nl: '^0.1.0' } }

describe('nl services', () => {
  let test: TestInstance
  let fake: FakeDutchServices

  beforeAll(async () => {
    test = await testInstance([nl, shop], { moduleDirs })
    await grantCapability(test.db, 'nl', 'network', { hosts: ['api.pdok.nl', 'api.kvk.nl'] })
    await grantCapability(test.db, 'nl', 'kv', {})
  }, 60_000)
  afterAll(() => test.close())
  beforeEach(async () => {
    fake = fakeDutchServices()
    fake.addresses.set('1012AB:1', { straatnaam: 'Voorbeeldstraat', woonplaatsnaam: 'Amsterdam', gemeentenaam: 'Amsterdam' })
    fake.companies.set('12345678', { naam: 'Voorbeeld B.V.', address: { straatnaam: 'Voorbeeldlaan', huisnummer: 5, huisletter: 'A', postcode: '1012 AB', plaats: 'Amsterdam' } })
    fake.companies.set('87654321', { naam: 'Zonder Adres B.V.', address: null, profileAddress: { straatnaam: 'Profielweg', huisnummer: 2, postcode: '3511AA', plaats: 'Utrecht' } })
    await settings({ pdokEnabled: false, kvkEnabled: false, kvkApiKey: null, kvkDailyLimit: 200 })
    await clearCache()
  })
  afterEach(() => fake.restore())

  const as = (): ServiceContext => test.ctx(null, { plugin: 'nl' })
  const settings = (values: Record<string, unknown>) => updateModuleSettings(test.ctx('admin'), 'nl', { values })
  const clearCache = async () => {
    const kv = moduleKv(as())
    for (const { key } of (await kv.list({ limit: 1000 })).keys) await kv.delete(key)
  }
  const route = (path: string) => routes.find(candidate => candidate.path === path)!
  const request = (input: { query?: Record<string, string>, body?: unknown }) => ({ query: input.query ?? {}, body: input.body ?? {}, headers: {}, ip: '203.0.113.9' }) as never

  it('is off until an admin switches it on: nothing is asked of PDOK or KvK', async () => {
    expect(await statusOf(as())).toEqual({ address: false, company: false })
    await expect(addressLookup(as(), '1012AB', '1')).rejects.toMatchObject({ code: 'CONFLICT' })
    await expect(companySearch(as(), 'Voorbeeld')).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(await route('/address').handler(as(), request({ query: { postcode: '1012 ab', number: '1' } }))).toMatchObject({ enabled: false, found: false })
    expect(fake.pdokRequests).toEqual([])
    expect(fake.kvkRequests).toEqual([])
  })

  describe('address lookup (PDOK)', () => {
    beforeEach(() => settings({ pdokEnabled: true }))

    it('gives the street and town of a postcode and house number, asking PDOK once for the same address', async () => {
      expect(await statusOf(as())).toEqual({ address: true, company: false })
      const answer = await route('/address').handler(as(), request({ query: { postcode: '1012 ab', number: '1' } }))
      expect(answer).toEqual({ enabled: true, found: true, street: 'Voorbeeldstraat', houseNumber: '1', postcode: '1012AB', town: 'Amsterdam', municipality: 'Amsterdam' })
      await addressLookup(as(), '1012AB', '1')
      expect(fake.pdokRequests).toHaveLength(1)
      const url = new URL(fake.pdokRequests[0]!)
      expect(url.hostname).toBe('api.pdok.nl')
      expect(url.searchParams.get('q')).toBe('postcode:1012AB')
    })

    it('says "not found" for an unknown address, and remembers it for a short while', async () => {
      const answer = await route('/address').handler(as(), request({ query: { postcode: '9999ZZ', number: '9' } }))
      expect(answer).toMatchObject({ enabled: true, found: false, street: null, town: null })
      await addressLookup(as(), '9999ZZ', '9')
      expect(fake.pdokRequests).toHaveLength(1)
    })

    it('is UNAVAILABLE when PDOK is down, in the page\'s language, and does not remember the failure', async () => {
      fake.pdokStatus = 503
      await expect(addressLookup(as(), '1012AB', '1', 'nl')).rejects.toMatchObject({ code: 'UNAVAILABLE', message: 'Opzoeken lukt nu niet. Vul de gegevens zelf in.' })
      fake.pdokStatus = null
      expect(await addressLookup(as(), '1012AB', '1')).toMatchObject({ street: 'Voorbeeldstraat' })
    })

    it('refuses a postcode that is none, before asking anybody', async () => {
      await expect(Promise.resolve().then(() => route('/address').handler(as(), request({ query: { postcode: '12', number: '1' } })))).rejects.toMatchObject({ code: 'VALIDATION' })
      expect(fake.pdokRequests).toEqual([])
    })
  })

  describe('company lookup (KvK)', () => {
    beforeEach(() => settings({ kvkEnabled: true, kvkApiKey: TEST_KVK_KEY }))

    it('needs the key as well as the switch', async () => {
      await settings({ kvkEnabled: true, kvkApiKey: null })
      expect(await statusOf(as())).toEqual({ address: false, company: false })
      await expect(companyGet(as(), '12345678')).rejects.toMatchObject({ code: 'CONFLICT' })
    })

    it('finds a company by name with its address, sending the key as KvK asks and keeping the answer', async () => {
      expect(await statusOf(as())).toEqual({ address: false, company: true })
      const answer = await route('/company/search').handler(as(), request({ body: { query: 'voorbeeld' } }))
      expect(answer).toEqual({ enabled: true, companies: [{ kvkNumber: '12345678', name: 'Voorbeeld B.V.', street: 'Voorbeeldlaan', houseNumber: '5A', postcode: '1012AB', town: 'Amsterdam' }] })
      await companySearch(as(), 'Voorbeeld')
      expect(fake.kvkRequests).toHaveLength(1)
      expect(fake.kvkRequests[0]!.apikey).toBe(TEST_KVK_KEY)
      expect(new URL(fake.kvkRequests[0]!.url).hostname).toBe('api.kvk.nl')
    })

    it('finds one company by its number, from the search; a number with no address in it asks the basic profile', async () => {
      expect(await companyGet(as(), '12345678')).toMatchObject({ name: 'Voorbeeld B.V.', postcode: '1012AB' })
      expect(fake.kvkRequests).toHaveLength(1)
      const second = await companyGet(as(), '87654321')
      expect(second).toMatchObject({ name: 'Zonder Adres B.V.', street: 'Profielweg', houseNumber: '2', postcode: '3511AA', town: 'Utrecht' })
      expect(fake.kvkRequests.map(call => new URL(call.url).pathname)).toEqual(['/api/v2/zoeken', '/api/v2/zoeken', '/api/v1/basisprofielen/87654321'])
      expect(await companyGet(as(), '00000000')).toBeNull()
    })

    it('takes a name query of eight digits for a number', async () => {
      expect(await companySearch(as(), '12345678')).toHaveLength(1)
      expect(new URL(fake.kvkRequests[0]!.url).searchParams.get('kvkNummer')).toBe('12345678')
    })

    it('stops at the daily limit, counting only what went to KvK', async () => {
      await settings({ kvkEnabled: true, kvkDailyLimit: 2 })
      await companySearch(as(), 'Voorbeeld')
      await companySearch(as(), 'Voorbeeld')
      await companySearch(as(), 'Voorbeeld B')
      await expect(companySearch(as(), 'Voorbeeld BV', 'en')).rejects.toMatchObject({ code: 'UNAVAILABLE', message: expect.stringContaining('used up') })
      expect(fake.kvkRequests).toHaveLength(2)
    })

    it('says so when KvK refuses the key, without the key in the message', async () => {
      fake.kvkStatus = 401
      const failure = await companySearch(as(), 'Voorbeeld').catch(error => error as Error)
      expect(failure).toMatchObject({ code: 'CONFLICT' })
      expect(JSON.stringify(failure)).not.toContain(TEST_KVK_KEY)
    })

    it('is UNAVAILABLE when KvK is down', async () => {
      fake.kvkStatus = 500
      await expect(companySearch(as(), 'Voorbeeld')).rejects.toMatchObject({ code: 'UNAVAILABLE' })
    })
  })

  describe('calls from a plugin that requires it', () => {
    it('answers status, and the lookups once switched on', async () => {
      const caller = test.ctx(null, { plugin: 'shop' })
      expect(await callModule(caller, 'nl', NL_CALLS, 'status', {})).toEqual({ address: false, company: false })
      await settings({ pdokEnabled: true })
      expect(await callModule(caller, 'nl', NL_CALLS, 'addressLookup', { postcode: '1012 ab', houseNumber: '1' })).toMatchObject({ street: 'Voorbeeldstraat', town: 'Amsterdam' })
    })
  })
})
