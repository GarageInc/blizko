# Remaining work

## Before a public pilot

- Register Yandex/VK/Google/X applications, supply credentials as secrets, validate real consent screens and callbacks for each. Code is present; live-provider behavior is not certified by mocked protocol tests.
- Recruit actual professionals in one neighbourhood. Demo profiles are browser-side read-only examples and never populate production reviews.
- Finish Google OAuth client setup using README, then use the owner's verified Google account to review users, profiles, reports and disputes through `/admin`. Define dispute contact and retention/deletion policies. The operator can resume or cancel a disputed task, never manufacture customer-confirmed completion. No automatic arbitration or payments.
- Add public-facing legal/privacy text approved for the pilot's jurisdiction and account deletion/export. Define identity-verification policy before adding any identity badges.
- Establish production monitoring, D1 backup/restore practice and rate controls at the edge. The MVP already bounds tasks/reports/messages and validates request size; distributed abuse/Sybil resistance needs real traffic evidence.

## Product follow-ups

- Connect a payment processor and verified idempotent webhook only for promotion and extra daily replies. There is no fake purchase or client-side grant. Keep organic distance/review ranking independent of promotion.
- Public portfolio uploads, editing tasks and full address selection. Explicit service radius, preferred time, city search and pre-bid task photos are implemented; exact private addresses stay in participant conversations.
- Verify opt-in Web Push delivery on actual iOS/Android devices. Browser subscription and encrypted delivery/outbox are implemented; OS permissions and background behavior still require device QA.
- Pagination, viewport queries/clustering and richer geographical matching once the bounded pilot exceeds the current response limits (200 professionals / 100 tasks / 100 reviews; chat history pages 100 messages). Current finder filters by spherical radius and sorts before the server limit; it still needs pagination and map viewport clustering at scale. No routing or live tracking.
- Favorites/repeat orders and structured preparation checklists. Private chat photos/receipts, accepted itemized quotes and lifecycle notification events are implemented.
- Bid editing and optional withdrawal without quota refunds. Current resubmission is idempotent and returns the existing offer.
- Measure suitable-response rate, time to agreement, confirmed completion rate, repeat users, and actual travel/acquisition savings. Do not infer savings from registrations alone.

## Verification limits

Automated tests cover SQL/auth boundaries and localisation. A loopback-only HTTP smoke script checks the real Worker/D1 task lifecycle. Native Chrome checks covered discovery, category/map sync, login and task publication. Responsive CSS and installable PWA assets are implemented. Native Chrome desktop verification covered discovery, language switching, login and task publication. Device emulation was blocked when the computer-use session stopped due to its current-URL restriction; physical mobile-device QA and live external OAuth accounts remain to be tested. Native Expo delivery is a subsequent release described in docs/mobile.md.

## Before admitting real users on RU infrastructure

- Owner chooses operator (physical person/IP), supplies real details, verifies RKN notification, legal bases, processors, physical RU locations, cross-border flows, retention and incident/remediation processes. LEGAL_READY remains false until these are resolved; code is not a legal certification.
- Execute full account-access/deletion procedures, including conversation participants, contractor copies, retention holds and backup lifecycle; current UI records a request and withdraws publication, it does not claim erasure completed.
- Verify actual HTTPS/DNS, OAuth and SMTP on the purchased/approved server. None exists yet; no purchase/send was authorized/executed.
- Third-party crawling requires source terms/license/processing basis and allowed fields; Zoon could not be verified. Only owner-provided own-file imports are implemented. There are no scraped ad-consent records.
- Real-device QA for new legal/import/subscription forms remains pending.
