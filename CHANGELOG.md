# Changelog

## [Unreleased]

## [2.9.1] - 2026-12-30

- fix(plugins,sdks): harden webhook env parity, retry storms, SSRF, redirects & release scripts (Waves 3-10)

## [2.9.0] - 2026-12-27

- fix(merchant-api,sdks): close estimate platform-address oracle, add 429 no-store, fix SDK release gates and stale MCP counts
- feat(merchant-api): add discovery, rates, payout estimate/controls, project payment window, SDK/MCP/docs/Elsa parity

## [2.8.1] - 2026-12-08

- fix(wave4b1): connect poll recovery, SDK redirect/HTTPS/cursor-cycle guards, release provenance & ops docs (BUG-1180, BUG-1215, BUG-1216, BUG-1226)
- docs(plugins): add 6-language READMEs (EN/zh-CN/ru/es/de/tr) and YouTube walkthrough previews across all 25 Paymos-labs repos

## [2.8.0] - 2026-11-23

- feat(platform): integrate pending main WIP — drop fiat_exchange_rates/VES, blockchain/worker fix batches 1-7, compact auth email layout, status-worker, plugins, forge and docs

## [2.7.1] - 2026-11-17

- refactor(checkout): remove product images from invoice products

## [2.7.0] - 2026-11-16

- docs(sdk,drupal): document invoice products[] and update OpenAPI snapshot
- feat(sdk): support invoice products in TypeScript and Python SDKs (7.2)
- feat(sdk): add products wire conformance fixtures (7.1)

## [2.6.1] - 2026-11-13

- fix(plugins,publicweb): SDK webhook credit recipes, CMS recovery, redirects and CSP logs (audit 2026-11-13)
- docs(sdk): backfill published mirror changelogs across SDKs and MCP

## [2.6.0] - 2026-11-02

- feat(refunds): finalize clean merchant refunds spec, SDKs, CMS plugins, and targeted test scripts

- **403 is no longer reported as an authentication failure.** `PermissionError` (a subclass of `AuthenticationError`, so existing catch-blocks keep working) now carries every 403. A 403 means the credential was accepted and something else refused — a wrong key type, a blocked IP, or plain account state such as `whitelist_required`. Reporting an unwhitelisted payout address as an authentication error sent integrators to rotate perfectly good keys.
- **Base URL must use HTTPS.** Plain HTTP is accepted only against a loopback host, which is what a local integration test points at. The API secret signs every request, so a plaintext base URL put that credential on the wire.

## [2.5.2] - 2026-11-02

- wip: snapshot shared working tree before merging main
- fix(merge): keep both sides for 126 conflicting files (union / semantic JSON merge); Balance.razor keeps ClickToCopy ID column
- wip(refunds): merchant refund plugin work (CMS adapters, PHP SDK, tests) - unverified WIP snapshot

- **403 is no longer reported as an authentication failure.** `PermissionError` (a subclass of `AuthenticationError`, so existing catch-blocks keep working) now carries every 403. A 403 means the credential was accepted and something else refused — a wrong key type, a blocked IP, or plain account state such as `whitelist_required`. Reporting an unwhitelisted payout address as an authentication error sent integrators to rotate perfectly good keys.
- **Base URL must use HTTPS.** Plain HTTP is accepted only against a loopback host, which is what a local integration test points at. The API secret signs every request, so a plaintext base URL put that credential on the wire.

## [2.5.1] - 2026-11-01

- refactor(invoices): remove the multiple-payment toggle

- **403 is no longer reported as an authentication failure.** `PermissionError` (a subclass of `AuthenticationError`, so existing catch-blocks keep working) now carries every 403. A 403 means the credential was accepted and something else refused — a wrong key type, a blocked IP, or plain account state such as `whitelist_required`. Reporting an unwhitelisted payout address as an authentication error sent integrators to rotate perfectly good keys.
- **Base URL must use HTTPS.** Plain HTTP is accepted only against a loopback host, which is what a local integration test points at. The API secret signs every request, so a plaintext base URL put that credential on the wire.

## [2.5.0] - 2026-10-29

- fix(sdk): preserve current refund contracts in TON conformance
- fix(ton): return friendly addresses with existing webhook schema
- feat(sdk-typescript): add refund create, list and get

- **403 is no longer reported as an authentication failure.** `PermissionError` (a subclass of `AuthenticationError`, so existing catch-blocks keep working) now carries every 403. A 403 means the credential was accepted and something else refused — a wrong key type, a blocked IP, or plain account state such as `whitelist_required`. Reporting an unwhitelisted payout address as an authentication error sent integrators to rotate perfectly good keys.
- **Base URL must use HTTPS.** Plain HTTP is accepted only against a loopback host, which is what a local integration test points at. The API secret signs every request, so a plaintext base URL put that credential on the wire.

## [2.4.1] - 2026-10-24

- fix: remediate all 28 platform-wide audit findings (2026-10-23)

- **403 is no longer reported as an authentication failure.** `PermissionError` (a subclass of `AuthenticationError`, so existing catch-blocks keep working) now carries every 403. A 403 means the credential was accepted and something else refused — a wrong key type, a blocked IP, or plain account state such as `whitelist_required`. Reporting an unwhitelisted payout address as an authentication error sent integrators to rotate perfectly good keys.
- **Base URL must use HTTPS.** Plain HTTP is accepted only against a loopback host, which is what a local integration test points at. The API secret signs every request, so a plaintext base URL put that credential on the wire.

## [2.4.0] - 2026-10-14

- Make the SDK CI tier green
- Fix invoice-late-payment audit findings (tasks 4.1-4.8)
- feat(invoices): accept full late payments without reopening invoices

- **403 is no longer reported as an authentication failure.** `PermissionError` (a subclass of `AuthenticationError`, so existing catch-blocks keep working) now carries every 403. A 403 means the credential was accepted and something else refused — a wrong key type, a blocked IP, or plain account state such as `whitelist_required`. Reporting an unwhitelisted payout address as an authentication error sent integrators to rotate perfectly good keys.
- **Base URL must use HTTPS.** Plain HTTP is accepted only against a loopback host, which is what a local integration test points at. The API secret signs every request, so a plaintext base URL put that credential on the wire.

## [2.3.1] - 2026-09-13

- fix(sdk-conformance): восемь копий контракта разошлись с каноном — 403 снова permission
- docs(sdk): quickstart mints the idempotency key once and persists it — a rerun must not create a second operation
- fix(sdk): HTTPS обязателен, а 403 перестал притворяться ошибкой ключа

- **403 is no longer reported as an authentication failure.** `PermissionError` (a subclass of `AuthenticationError`, so existing catch-blocks keep working) now carries every 403. A 403 means the credential was accepted and something else refused — a wrong key type, a blocked IP, or plain account state such as `whitelist_required`. Reporting an unwhitelisted payout address as an authentication error sent integrators to rotate perfectly good keys.
- **Base URL must use HTTPS.** Plain HTTP is accepted only against a loopback host, which is what a local integration test points at. The API secret signs every request, so a plaintext base URL put that credential on the wire.

## [2.3.0] - 2026-08-28

- ci: the runner script joins the repo it tests
- release: the changelog rot had a cause, and it was not the one I named
- docs(sdk): the READMEs say static wallets, not payment channels
- feat(sdk): payment-channel webhooks and the flow in every README
- feat(typescript-sdk): payment channels, and a feed reader that cannot stop early
- feat(sdk-conformance): declare the payment-channel operations
- docs(api): pin the empty-body signing rule and fix the published POST vector
- ci(dependabot): track SDK dependencies at source

## [2.2.0] - 2026-08-28

- ci: the runner script joins the repo it tests
- release: the changelog rot had a cause, and it was not the one I named
- docs(sdk): the READMEs say static wallets, not payment channels
- feat(sdk): payment-channel webhooks and the flow in every README
- feat(typescript-sdk): payment channels, and a feed reader that cannot stop early
- feat(sdk-conformance): declare the payment-channel operations
- docs(api): pin the empty-body signing rule and fix the published POST vector
- ci(dependabot): track SDK dependencies at source

## [2.1.1] - 2026-08-02

- fix(ecosystem): recover SDK releases

## [2.1.0] - 2026-07-21

- feat(docs): make the developer surface consumable by LLM agents

## [2.0.3] - 2026-07-19

- fix: align SDK problem details semantics

## [2.0.2] - 2026-07-12

- fix(typescript-sdk): retry trusted npm publication

## [2.0.1] - 2026-07-12

- fix(release): align Ruby metadata and retry npm publication

## [2.0.0] - 2026-07-12

- feat(sdk): harden official package release gates
- feat(typescript-sdk): harden typed merchant contracts
- test(sdks): align webhook conformance envelope
- refactor(sdk): expose idiomatic camelCase contracts
- feat(sdk): add official Merchant API clients
- feat(ecosystem): automate SDK and plugin releases

## 1.0.0

- Initial official TypeScript and JavaScript SDK.
- Invoice create, get, list, iterate, cancel, confirm, and sandbox simulation.
- Withdrawal create, get, list, iterate, cancel, and sandbox simulation.
- Balance retrieval.
- HMAC-SHA256 request signing, typed RFC 9457 errors, bounded retries, and webhook verification.
