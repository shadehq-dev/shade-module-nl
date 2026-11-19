import { fileURLToPath } from 'node:url'
import { checkPluginTexts, validatePlugin } from '@shadestack/plugin-sdk/testing'
import { describe, expect, it } from 'vitest'
import nl from '../plugin.ts'
import { NL_CALLS } from '../shared/calls.ts'
import { AddressQuery } from '../shared/routes.ts'
import { normalisePostcode } from '../shared/nl.ts'

describe('nl manifest', () => {
  it('passes the loader checks: only PDOK and KvK over https, the KvK key a secret, nothing required', () => {
    expect(() => validatePlugin(nl)).not.toThrow()
    expect(nl.capabilities?.network).toEqual({ hosts: ['api.pdok.nl', 'api.kvk.nl'] })
    // The company lookup's routes are for signed-in accounts: the manifest declares the (optional) accounts capability.
    expect(nl.capabilities?.accounts).toEqual({ need: 'optional' })
    expect(nl.settings?.secrets).toEqual(['kvkApiKey'])
    expect(nl.requires).toBeUndefined()
    // Both lookups are off until an admin switches them on.
    expect(nl.settings?.fields.filter(field => field.kind === 'toggle').map(field => (field as { defaultValue?: boolean }).defaultValue)).toEqual([false, false])
    // The calls it offers are exactly its published contract.
    expect(Object.keys(nl.provides ?? {})).toEqual(Object.keys(NL_CALLS))
  })

  it('has public lookups of addresses limited per IP, and a company lookup for signed-in accounts only', () => {
    const routes = nl.server?.routes ?? []
    expect(routes.find(route => route.path === '/address')).toMatchObject({ method: 'GET', auth: 'public', rateLimit: { key: 'ip' } })
    for (const path of ['/company/search', '/company/get']) {
      expect(routes.find(route => route.path === path)).toMatchObject({ method: 'POST', auth: 'account', rateLimit: { key: 'account' } })
    }
  })

  it('has its texts in English and Dutch', () => {
    expect(checkPluginTexts(nl, fileURLToPath(new URL('..', import.meta.url)))).toEqual([])
  })
})

describe('postcodes and house numbers', () => {
  it('writes a postcode as 1234AB however it was typed', () => {
    expect(normalisePostcode(' 1012 ab ')).toBe('1012AB')
    expect(AddressQuery.parse({ postcode: '1012ab', number: '12' })).toMatchObject({ postcode: '1012AB', number: '12' })
  })

  it('refuses what is no Dutch postcode or house number', () => {
    expect(AddressQuery.safeParse({ postcode: '0123AB', number: '1' }).success).toBe(false)
    expect(AddressQuery.safeParse({ postcode: '1012A', number: '1' }).success).toBe(false)
    expect(AddressQuery.safeParse({ postcode: '1012AB', number: '0' }).success).toBe(false)
    expect(AddressQuery.safeParse({ postcode: '1012AB', number: '12a' }).success).toBe(false)
  })
})
