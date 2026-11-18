# Remaining work

## Before a public pilot

- Register Yandex/VK/Google/X applications, supply credentials as secrets, validate real consent screens and callbacks for each. Code is present; live-provider behavior is not certified by mocked protocol tests.
- Recruit actual professionals in one neighbourhood. Demo profiles are browser-side read-only examples and never populate production reviews.
- Finish Google OAuth client setup using README, then use the owner's verified Google account to review users, profiles, reports and disputes through `/admin`. Define dispute contact and retention/deletion policies. The operator can resume or cancel a disputed task, never manufacture customer-confirmed completion. No automatic arbitration or payments.
- Add public-facing legal/privacy text approved for the pilot's jurisdiction and account deletion/export. Define identity-verification policy before adding any identity badges.
- Establish production monitoring, D1 backup/restore practice and rate controls at the edge. The MVP already bounds tasks/reports/messages and validates request size; distributed abuse/Sybil resistance needs real traffic evidence.

## Product follow-ups

- Full address selection remains optional future work; exact private addresses stay in participant conversations. Public portfolio uploads with separate photo consent, task editing before any bid, bid editing/irreversible withdrawal, explicit service radius, preferred time, city search and pre-bid task photos are implemented.
- Verify opt-in Web Push delivery on actual iOS/Android devices. Browser subscription and encrypted delivery/outbox are implemented; OS permissions and background behavior still require device QA.
- Repeat the [search benchmark](search-performance.md) on the selected VPS with disk-backed data and concurrent HTTP traffic before adding aggregate caches or a dedicated spatial index. Local production-query measurements cover 1k/10k synthetic profiles with completed work/reviews. Keyset pagination, viewport filters, bounded marker clustering and supporting indexes are implemented. Rankings remain live, not snapshot-isolated.
- Structured preparation checklists. Favorites and editable repeat-order invitations are implemented; private chat photos/receipts, accepted quotes and lifecycle notification events are implemented.
- Measure suitable-response rate, time to agreement, confirmed completion rate, repeat users, and actual travel/acquisition savings. Do not infer savings from registrations alone.

## Verification limits

Automated tests cover SQL/auth boundaries and localisation. Loopback HTTP scripts exercise Worker/D1 task lifecycles. Responsive CSS and installable PWA assets are implemented. Desktop browser checks covered discovery, language switching, login and task publication. An iPhone16e/iOS26 Safari simulator run covered discovery, denial of location, paging40→80, local test login and saved-list filtering; further checks were interrupted by CUA window loss. Physical devices and live OAuth remain unverified. The native Expo client is implemented in `mobile/`, with independent checks and iOS/Android Hermes exports; store signing, physical devices, native push/camera and the remaining release gates are in [mobile/README.md](../mobile/README.md). A web deployment does not publish the native apps.

## Before admitting real users on RU infrastructure

- Owner chooses operator (physical person/IP), supplies real details, verifies RKN notification, legal bases, processors, physical RU locations, cross-border flows, retention and incident/remediation processes. LEGAL_READY remains false until these are resolved; code is not a legal certification.
- Account deletion in active storage is implemented with blocked-active-work checks, session revocation, PII cleanup, resumable file cleanup, upload reservations and administrative holds. Define and execute necessary evidence retention, contractor/backup cleanup and deletion-ledger replay after restore; active-storage completion does not certify external erasure.
- Verify actual HTTPS/DNS, OAuth and SMTP on the purchased/approved server. None exists yet; no purchase/send was authorized/executed.
- Third-party crawling requires source terms/license/processing basis and allowed fields; Zoon could not be verified. Only owner-provided own-file imports are implemented. There are no scraped ad-consent records.
- Real-device QA for new legal/import/subscription forms remains pending.
