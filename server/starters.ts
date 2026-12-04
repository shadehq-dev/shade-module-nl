import type { TreeNode } from '@shadestack/module-website/sdk'
import { asFlag, binary, bound, each, el, introHead, kw, labelledField, lit, literal, num, on, outcomes, path, px, rem, routeCall, show, sides, stack, style, t, themeButton, themeControl, themeIntroStyles, v, when, words } from '@shadestack/module-website/sdk'

/*
 * The module's starter components for the website editor (batch NL1b): the Dutch address lookup and the Dutch company
 * lookup, offered only while the website module is installed and on. A page's block reaches the other islands of the
 * page through kept state (SHADE's `kept: 'session'`: the browser's session storage, gone when it closes, because a
 * typed address is personal): the block fills in the states, a form that shows them (the shop's cart) fills in its
 * fields. The names are shared with the shop's cart (`SHARED_STATES` in its starters), so a page needs no more than
 * the block and the form. Where a lookup is switched off, the module is installed without the website module, or a
 * call fails, the block shows nothing more than a short line and the visitor types the details.
 */

const route = routeCall('nl')
const set = (state: string, value: Parameters<typeof binary>[1]) => ({ action: 'setState', state, value })

/** The states the address lookup fills in, shared with the cart: the address's four parts. */
export const ADDRESS_STATES = ['addrStreet', 'addrNumber', 'addrPostcode', 'addrTown'] as const
/** What the company lookup fills in besides the address: the company's name and KvK number. */
export const COMPANY_STATES = ['bizName', 'bizKvk'] as const

const shared = (names: readonly string[]) => Object.fromEntries(names.map(name => [name, { type: 'text', kept: 'session', initial: literal('') }]))

/** A form field showing one of the shared states, and writing to it as the visitor types. */
const sharedInput = (id: string, name: string, state: string, extra: Record<string, unknown> = {}, events: readonly unknown[] = []): TreeNode =>
  el(id, 'input', [], {
    ...Object.fromEntries(Object.entries({ name, ...extra }).map(([key, value]) => [key, literal(value)])),
    value: bound(path('state', state))
  }, [on('input', set(state, path('event', 'value'))), ...events])

const introProps = {
  headline: { type: 'text', label: t('starters.common.headline') },
  intro: { type: 'text', label: t('starters.common.intro') }
}

const fieldStyles = (...ids: string[]) => Object.fromEntries(ids.flatMap(id => [[id, style(stack('space-1'))], [`${id}-control`, style(themeControl())]]))

// ─── Dutch address lookup ────────────────────────────────────────────────────────────────

/** Asks the address of the postcode and house number typed, and keeps what was found where nothing was typed over it. */
const lookupAddress = [
  route('GET', '/address', { query: { postcode: path('state', 'addrPostcode'), number: path('state', 'addrNumber'), language: path('page', 'language') }, result: 'found', status: 'looking' }),
  set('addrStreet', binary('??', path('state', 'found', 'street'), path('state', 'addrStreet'))),
  set('addrTown', binary('??', path('state', 'found', 'town'), path('state', 'addrTown')))
]

const address = {
  name: 'nl-address-lookup',
  label: t('starters.address.label'),
  description: t('starters.address.description'),
  component: {
    tree: {
      version: 2,
      nodes: [{
        id: 'address-island',
        type: 'island',
        render: 'client',
        state: {
          found: { type: 'answer', route: { plugin: 'nl', method: 'GET', route: '/address' }, initial: literal(null) },
          looking: { type: 'text', initial: literal('') },
          ...shared(ADDRESS_STATES)
        },
        children: [el('address-root', 'div', [
          introHead('address'),
          el('address-form', 'div', [
            labelledField('address-postcode', t('starters.address.postcode'), sharedInput('address-postcode-control', 'lookupPostcode', 'addrPostcode', { maxlength: 20, autocomplete: 'postal-code' }, [on('change', ...lookupAddress)])),
            labelledField('address-number', t('starters.address.houseNumber'), sharedInput('address-number-control', 'lookupNumber', 'addrNumber', { maxlength: 10 }, [on('change', ...lookupAddress)]))
          ]),
          outcomes('address-status', 'looking', {
            sending: t('starters.address.sending'),
            refused: t('starters.address.refused'),
            busy: t('starters.address.busy'),
            failed: t('starters.address.failed')
          }),
          when('address-found-if', asFlag(path('state', 'found', 'found')), [
            el('address-found', 'p', [words('address-found-words', t('starters.address.done')), show('address-found-street', path('state', 'found', 'street')), words('address-found-gap', t('starters.address.gap')), show('address-found-number', path('state', 'found', 'houseNumber')), words('address-found-comma', t('starters.address.comma')), show('address-found-town', path('state', 'found', 'town'))])
          ])
        ])]
      }]
    },
    props: introProps,
    defaults: {
      headline: t('starters.address.defaultHeadline'),
      intro: t('starters.address.defaultIntro')
    }
  },
  local: {
    ...themeIntroStyles('address'),
    'address-root': style({ ...stack('space-4'), 'max-width': rem(28) }),
    'address-form': style(stack('space-3')),
    ...fieldStyles('address-postcode', 'address-number'),
    'address-status': style({ 'font-weight': num(600) }),
    'address-found': style({ 'color': v('color-muted') })
  },
  classes: []
}

// ─── Dutch company lookup ────────────────────────────────────────────────────────────────

/** What picking a company fills in: its name, number and address, each keeping what was typed where the register has none. */
const pickCompany = [
  set('bizName', path('company', 'name')),
  set('bizKvk', path('company', 'kvkNumber')),
  set('addrStreet', binary('??', path('company', 'street'), path('state', 'addrStreet'))),
  set('addrNumber', binary('??', path('company', 'houseNumber'), path('state', 'addrNumber'))),
  set('addrPostcode', binary('??', path('company', 'postcode'), path('state', 'addrPostcode'))),
  set('addrTown', binary('??', path('company', 'town'), path('state', 'addrTown')))
]

const company = {
  name: 'nl-company-lookup',
  label: t('starters.company.label'),
  description: t('starters.company.description'),
  component: {
    tree: {
      version: 2,
      nodes: [{
        id: 'company-island',
        type: 'island',
        render: 'client',
        state: {
          found: { type: 'answer', route: { plugin: 'nl', method: 'POST', route: '/company/search' }, initial: literal(null) },
          looking: { type: 'text', initial: literal('') },
          ...shared([...ADDRESS_STATES, ...COMPANY_STATES])
        },
        children: [el('company-root', 'div', [
          introHead('company'),
          labelledField('company-query', t('starters.company.query'), el('company-query-control', 'input', [], { name: literal('lookupCompany'), maxlength: literal(100) }, [
            on('change', route('POST', '/company/search', { body: { query: path('event', 'value'), language: path('page', 'language') }, result: 'found', status: 'looking' }))
          ])),
          outcomes('company-status', 'looking', {
            sending: t('starters.company.sending'),
            refused: t('starters.company.refused'),
            busy: t('starters.company.busy'),
            failed: t('starters.company.failed')
          }),
          when('company-found-if', asFlag(path('state', 'found', 'enabled')), [
            el('company-results', 'ul', [
              each('company-each', path('state', 'found', 'companies'), 'company', path('company', 'kvkNumber'), [
                el('company-item', 'li', [
                  el('company-pick', 'button', [show('company-pick-name', path('company', 'name')), words('company-pick-gap', t('starters.company.gap')), show('company-pick-town', binary('??', path('company', 'town'), lit('')))], { type: literal('button') }, [on('click', ...pickCompany)])
                ])
              ])
            ])
          ])
        ])]
      }]
    },
    props: introProps,
    defaults: {
      headline: t('starters.company.defaultHeadline'),
      intro: t('starters.company.defaultIntro')
    }
  },
  local: {
    ...themeIntroStyles('company'),
    'company-root': style({ ...stack('space-4'), 'max-width': rem(28) }),
    ...fieldStyles('company-query'),
    'company-results': style({ ...stack('space-2'), ...sides('padding', px(0)), 'list-style-type': kw('none') }),
    'company-pick': style(themeButton(false)),
    'company-status': style({ 'font-weight': num(600) })
  },
  classes: []
}

export const STARTERS = [address, company]
