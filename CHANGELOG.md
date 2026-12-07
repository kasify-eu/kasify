# Changelog

## [0.14.0](https://github.com/kasify-eu/kasify/compare/kasify-v0.13.0...kasify-v0.14.0) (2026-12-07)


### Features

* **dashboard:** redesign the account page with form-kit sections ([#19](https://github.com/kasify-eu/kasify/issues/19)) ([eb5f48d](https://github.com/kasify-eu/kasify/commit/eb5f48d7c4e4a18f38d99adad2a2cf043dce8144))
* **dashboard:** welcome page and empty states in the new style, consistent page padding and header alignment ([#22](https://github.com/kasify-eu/kasify/issues/22)) ([319e423](https://github.com/kasify-eu/kasify/commit/319e42305d233059f7d091225a302a800324169c))

## [0.13.0](https://github.com/kasify-eu/kasify/compare/kasify-v0.12.0...kasify-v0.13.0) (2026-12-05)


### Features

* **api:** manage the database schema with Flyway ([#8](https://github.com/kasify-eu/kasify/issues/8)) ([339d087](https://github.com/kasify-eu/kasify/commit/339d087fc17f9401f74ddcf654d9ce4e5dc75a1f))
* **bookings:** add owner stays ([#7](https://github.com/kasify-eu/kasify/issues/7)) ([eddc21c](https://github.com/kasify-eu/kasify/commit/eddc21c922eb5f3e6b1a3836c0b79326e2c7823f))
* **dashboard:** calendar redesign, shared list periods and remembered preferences ([#15](https://github.com/kasify-eu/kasify/issues/15)) ([360b4c8](https://github.com/kasify-eu/kasify/commit/360b4c8d217add8fbbf29fe9854f48c643058529))
* **dashboard:** new Kasify logo, side menu and brand styles ([#10](https://github.com/kasify-eu/kasify/issues/10)) ([4a07215](https://github.com/kasify-eu/kasify/commit/4a07215d49dda605bb254ef52bd98fe9c30bfe1c))
* **dashboard:** phone agenda, new mobile menu and integrations empty state ([#13](https://github.com/kasify-eu/kasify/issues/13)) ([9b33d96](https://github.com/kasify-eu/kasify/commit/9b33d96b5fbd5a1cbd94b334c43e40f81714c003))
* **dashboard:** redesign agenda and forms, handle the API rate limit ([#12](https://github.com/kasify-eu/kasify/issues/12)) ([ce04a1e](https://github.com/kasify-eu/kasify/commit/ce04a1e31e81039f15367fc9a53bfdbfc1433315))
* **dashboard:** redesign lists, properties and modals ([#14](https://github.com/kasify-eu/kasify/issues/14)) ([8118d32](https://github.com/kasify-eu/kasify/commit/8118d32c50b8a023ffc45d761b002f75b2e10e94))
* **dashboard:** redesign the pre-login welcome page ([#11](https://github.com/kasify-eu/kasify/issues/11)) ([943da0e](https://github.com/kasify-eu/kasify/commit/943da0ec1287fa5521d5b286e4c711e7b32cc577))
* **dashboard:** simplify the tasks list to period, property and type filters ([#17](https://github.com/kasify-eu/kasify/issues/17)) ([3f1c09d](https://github.com/kasify-eu/kasify/commit/3f1c09df08ecdf91ddf8bb87f255a8d0d5295840))
* **guests:** redesign the guests table and add stay dates to GET /guests ([#16](https://github.com/kasify-eu/kasify/issues/16)) ([992dd09](https://github.com/kasify-eu/kasify/commit/992dd09ccc8a0b00ebeaa64df6c964727d2a914f))

## [0.12.0](https://github.com/kasify-eu/kasify/compare/kasify-v0.11.0...kasify-v0.12.0) (2026-12-01)


### Features

* **ses:** notify owners of accepted and failed SES communications ([#5](https://github.com/kasify-eu/kasify/issues/5)) ([fb312b2](https://github.com/kasify-eu/kasify/commit/fb312b2134690bd1aa3735c64e24c976f50c188a))

## [0.11.0](https://github.com/kasify-eu/kasify/compare/kasify-v0.10.0...kasify-v0.11.0) (2026-11-30)


### Features

* **bookings:** let owners cancel bookings and protect Kasify data from the sync ([e1f5878](https://github.com/kasify-eu/kasify/commit/e1f5878e4a30872a1eccfaf77452ed236822711b))
* **bookings:** let owners cancel bookings that aren't synced ([70a25f9](https://github.com/kasify-eu/kasify/commit/70a25f9022ed4206fabfa7435aae3f8b4707a140))
* **dashboard:** show a cancelled badge in the bookings list ([17fb498](https://github.com/kasify-eu/kasify/commit/17fb4980e50369200dcb5506e17e56a3f87a47f7))


### Bug fixes

* **bookings:** only cancel bookings the calendar sync has seen ([1799a9f](https://github.com/kasify-eu/kasify/commit/1799a9f91478ea5c363e466c55c6e1e247a11de5))
* **bookings:** reject edits to channel-owned fields of synced bookings ([ed845b7](https://github.com/kasify-eu/kasify/commit/ed845b70115feb0af05fee99e2b0976d8c36041d))
* **bookings:** stop calendar sync from overwriting Kasify-owned data ([89c1346](https://github.com/kasify-eu/kasify/commit/89c1346050604079a94a6a459f055f44f825365e))

## [0.10.0](https://github.com/kasify-eu/kasify/compare/kasify-v0.9.1...kasify-v0.10.0) (2026-11-13)


### Features

* initial release ([62f924e](https://github.com/kasify-eu/kasify/commit/62f924ee49f95cd80fb6173af41a51083dcc79cb))

## [0.9.1](https://github.com/kasify-eu/kasify/compare/kasify-v0.9.0...kasify-v0.9.1) (2026-10-25)


### Bug fixes

* **api:** report the build version instead of hardcoded values ([9db6c8d](https://github.com/kasify-eu/kasify/commit/9db6c8d455b51c01acab21282542ccaeeefc9772))

## 0.9.0 (2026-10-25)


### Features

* initial release ([263562d](https://github.com/kasify-eu/kasify/commit/263562dd744322468716810ab0ae236efc9f5870))
