# Mobile delivery

## Current web MVP

The responsive client has separate map/list modes, persistent mobile navigation to discovery, open tasks, own tasks and professional profile, adaptive forms, a web manifest, Android/maskable icons and an Apple touch icon. Supported browsers can add it to the home screen. This is a PWA, not an App Store/Google Play binary.

The production service worker caches only the offline explanation and its icon. It never caches API responses, profile pages, addresses, messages or signed-in screens. Mutations require connectivity; there is no silent offline queue that could publish stale offers or confirmations later. The offline screen is RU/EN/DE.

Physical iOS/Android QA, install prompts, keyboard/safe-area behavior, geolocation permissions and production service-worker lifecycle must be checked before calling mobile delivery release-ready. Native Chrome desktop discovery, language switching, local login and task posting were inspected; the computer-use session was subsequently blocked by its current-URL restriction, so responsive device emulation was not completed.

## Recommended next client: Expo / React Native for iOS and Android

Keep the same domain model, lifecycle and server-side authorization. Reuse API contracts and locale dictionaries where they fit; implement navigation, forms, maps and accessibility natively. Do not wrap the desktop screen in a WebView or duplicate quotas/review rules on the device.

A proportionate first native release needs:

1. Map/list discovery and linked professional/work details, with clustering and approximate locations.
2. Customer and professional task flows, participant messages, optional foreground check-in and explicit consent withdrawal.
3. Browser-based OAuth with an app-owned universal link/app link and a short-lived single-use handoff code bound to the mobile request with PKCE. The existing web session cookie is not a native bearer-token protocol; add the exchange deliberately. Keep provider tokens server-side, app refresh credentials in OS secure storage, support revocation and logout. Never trust Sites identity headers on a directly exposed mobile API.
4. Notification permissions only after the user opts into replies/messages. Push is delivery assistance, not the authoritative task state.
5. Real-device tests on iOS and Android, screen-reader/large-text QA, signing and store listings, account deletion/export, privacy disclosures and appropriate provider consent settings.

No background tracking is needed for this product. A check-in is a single user-triggered operation; refusing location must not block task completion or a review. Native distribution and signing accounts require a separate release setup; no store publication is implied by the web deployment.
