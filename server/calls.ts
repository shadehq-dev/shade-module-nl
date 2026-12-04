import { defineModuleCalls } from '@shadestack/module-sdk/server'
import { NL_CALLS } from '../shared/calls.ts'
import { addressLookup, companyGet, companySearch, statusOf } from './service.ts'

/** What the modules that require this one may call (SHADE decision 0012 point 25): the same lookups as the public routes. */
export const provides = defineModuleCalls(NL_CALLS, {
  status: ctx => statusOf(ctx),
  addressLookup: (ctx, { postcode, houseNumber, language }) => addressLookup(ctx, postcode, houseNumber, language),
  companySearch: (ctx, { query, language }) => companySearch(ctx, query, language),
  companyGet: (ctx, { kvkNumber, language }) => companyGet(ctx, kvkNumber, language)
})
