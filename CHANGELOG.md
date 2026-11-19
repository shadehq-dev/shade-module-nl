# @shadestack/plugin-nl

The Dutch services plugin's package has a version line of its own (SHADE decision 0009 point 7): a release says which
SHADE versions it supports (its peer range on `@shadestack/plugin-sdk`, and the plugin's `shade` range) and what changed
for the plugins that call it (`./shared`).

## 0.1.0

Not released yet.

- The first release (batch NL1, 19 November 2026), for SHADE `^0.1.0`. PDOK address lookup and KvK company lookup, each
  off until an admin switches it on, as public routes (`/api/v1/account/nl/*`), calls for the plugins that require it
  (`NL_CALLS` in `./shared`) and `lookupAddressInBrowser` for a page's script. The KvK key is a secret setting, with a
  daily limit on its queries.
- The starter components **Dutch address lookup** and **Dutch company lookup** for the website editor (batch NL1b), sharing
  session-kept states with the shop's cart. Needs SHADE's `kept: 'session'` state.
