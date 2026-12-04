# Dutch services

A SHADE module (`nl`): two lookups that save visitors typing, each opt-in and **off until an admin switches it on** in
the module's settings. It uses SHADE through `@shadestack/module-sdk` and works with SHADE `^0.1.0`.

| Service | What it does | Key | Who may use it |
|---|---|---|---|
| Address lookup (PDOK) | A postcode and house number fill in the street and town | none, free | anybody, limited per IP |
| Company lookup (KvK) | A company's name or KvK number fills in its name and address | the operator's own KvK API key (a secret setting) | signed-in accounts in a business checkout, limited per account and per day |

Outbound calls go only to the two declared hosts, `api.pdok.nl` and `api.kvk.nl`, through SHADE's `moduleFetch` (https
only, SHADE's breaker, a timeout of three and five seconds). Only what is typed goes out: a postcode and house number to
PDOK, a company name or KvK number to KvK. Answers are kept in the module's own kv (an address 24 hours, a company
an hour, "nothing found" five minutes), so the same question reaches PDOK or KvK once. KvK charges for its queries, so
the settings hold a **daily limit** (200 by default) that counts only queries that really went to KvK. The search
(Zoeken v2) carries each result's address, so the basic profile (Basisprofiel v1) is asked only for a KvK number whose
search result has none.

Its package, `@shadestack/module-nl`, has a version line of its own (`versioning: 'own'`, `CHANGELOG.md`).

## For pages

The routes are served at `/api/v1/account/nl/*`. A page never shows an error for them: when a lookup is off, the module
is not installed (404) or the service does not answer, the visitor types the details.

- `GET /status` → `{ address, company }`: which lookups are on.
- `GET /address?postcode=1012AB&number=1` → `{ enabled, found, street, houseNumber, postcode, town, municipality }`.
  The postcode may be typed with a space or in lower case. Public, 60 a minute per IP, cached for five minutes.
- `POST /company/search` `{ query }` (a name of two letters or more, or a KvK number) → `{ enabled, companies }`, at most
  ten. Signed-in accounts only (`POST`, so another site cannot trigger it with a link), 30 per ten minutes per account.
- `POST /company/get` `{ kvkNumber }` → `{ enabled, company }`.

All of them take an optional `language` (`nl`, `en`) for the text of a refusal (`locales/<language>.json`).

`@shadestack/module-nl/shared` gives a page's script `lookupAddressInBrowser(postcode, houseNumber)`, which answers the
found address or `null` for anything else:

```ts
import { lookupAddressInBrowser } from '@shadestack/module-nl/shared'

const address = await lookupAddressInBrowser(postcodeInput.value, numberInput.value)
if (address) { streetInput.value = address.street; townInput.value = address.town }
```

## Starter components

While the website module is installed, the module gives its editor two starters (`server/starters.ts`): **Dutch address
lookup** (postcode and house number, `GET /address` when either changes) and **Dutch company lookup** (a name or KvK
number, `POST /company/search`, a list to pick from). A page tree that names a route of a module that is not installed
is refused, so the shop's cart cannot call these routes itself; the blocks and the cart share six text states instead,
`addrStreet`, `addrNumber`, `addrPostcode`, `addrTown`, `bizName` and `bizKvk`, each `kept: 'session'` (the browser's
session storage: personal, gone when the browser closes). A block fills them in, the cart's fields show and change
them, and the cart clears them when the order is placed. A form of your own can bind its fields to the same names.

## For modules that require it

A module that `requires: { nl: '^0.1.0' }` imports the contract from `@shadestack/module-nl/shared` (never this
module's server code; SHADE decision 0012 point 23) and calls it:

```ts
import { callModule } from '@shadestack/module-sdk/server'
import { NL_CALLS } from '@shadestack/module-nl/shared'

const { address } = await callModule(ctx, 'nl', NL_CALLS, 'status', {})
const found = address ? await callModule(ctx, 'nl', NL_CALLS, 'addressLookup', { postcode: '1012AB', houseNumber: '1' }) : null
```

The calls are `status`, `addressLookup`, `companySearch` and `companyGet`. A lookup that is switched off is a CONFLICT
(`nl.errors.addressDisabled`, `nl.errors.companyDisabled`): ask `status` first. A service that does not answer, or a
used-up daily limit, is UNAVAILABLE.

Forms and the shop do not require this module (they work without it): they ask the routes above, which answer 404
where it is not installed. SHADE has no optional `requires` yet.

## Settings

| Setting | Meaning |
|---|---|
| Address lookup (PDOK) | Off by default |
| Company lookup (KvK) | Off by default; needs the key below |
| KvK API key | The operator's own key from developers.kvk.nl; a secret, stored encrypted and never shown again |
| KvK queries per day | Default 200 |

## Tests

`pnpm test` and `pnpm typecheck`. The tests use stand-ins for PDOK and KvK (`@shadestack/module-nl/testing`), so nothing
leaves the machine.
