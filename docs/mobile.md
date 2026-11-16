# Mobile delivery

## Current web MVP

The mobile design developed with Astra uses a map that fills the available phone viewport, a compact search and area selector, horizontally scrollable categories, expandable filters and a rail of professional cards above the map. A separate list view shares the same selection and filters. Five bottom actions lead to discovery, tasks, task creation, own tasks and chats. The professional setup action remains explicitly labelled for customers and guests. Short phones and landscape use a scrollable layout with persistent navigation; desktop retains its existing layout. RU/EN/DE, anonymous guest discovery and visible demo labels remain available.

The web manifest, Android/maskable icons and Apple touch icon support home-screen installation. A card in My tasks is available to guests and signed-in users. Supported browsers show their native installation prompt only after the user taps Install. The pending prompt is retained when switching app screens and consumed once. An accepted prompt is not reported as completed installation; the `appinstalled` event or standalone display confirms it. Standalone windows hide the install card. Other browsers receive short localized installation instructions; dismissing a browser prompt leaves the online app usable. This is a PWA, not an App Store/Google Play binary.

Installation follows the browser's capabilities: [MDN installation event](https://developer.mozilla.org/en-US/docs/Web/API/BeforeInstallPromptEvent), [Apple's home-screen web app guide](https://support.apple.com/ru-ru/guide/iphone/iphea86e5236/27/ios/27). Browser support varies; no installation or notification prompt is opened automatically.

The viewport uses device width, safe-area insets and an initial scale of 1 without restricting zoom. Dialogs follow the visible viewport when the keyboard opens, including landscape phones, and retain the browser's panning during pinch zoom. Closing a dialog restores the page's scroll position and focus. Focus traversal excludes hidden/disabled controls, and cancelling a discard confirmation returns focus to editing. Installation help closes on browser history navigation to avoid stacking route and local dialogs. There is no background location tracking.

The production service worker caches only the offline explanation and its icon. It never caches API responses, profile pages, addresses, messages or signed-in screens. Mutations require connectivity; there is no silent offline queue that could publish stale offers or confirmations later. The offline screen is RU/EN/DE.

Automated tests cover one-use prompt handling, concurrent clicks, late installation outcomes, failure fallback, visible viewport metrics and the existing offline-cache privacy boundary. TypeScript and the production Worker build cover the integrated UI. The browser access host remains unavailable, so fresh mobile screenshots and real-device installation, keyboard/safe-area, accessibility, OAuth, geolocation and service-worker lifecycle checks are not claimed. These must be checked on iOS and Android before calling physical-device QA complete.

## Recommended next client: Expo / React Native for iOS and Android

Keep the same domain model, lifecycle and server-side authorization. Reuse API contracts and locale dictionaries where they fit; implement navigation, forms, maps and accessibility natively. Do not wrap the desktop screen in a WebView or duplicate quotas/review rules on the device.

A proportionate first native release needs:

1. Map/list discovery and linked professional/work details, with clustering and approximate locations.
2. Customer and professional task flows, participant messages, optional foreground check-in and explicit consent withdrawal.
3. Browser-based OAuth with an app-owned universal link/app link and a short-lived single-use handoff code bound to the mobile request with PKCE. The existing web session cookie is not a native bearer-token protocol; add the exchange deliberately. Keep provider tokens server-side, app refresh credentials in OS secure storage, support revocation and logout. Never trust Sites identity headers on a directly exposed mobile API.
4. Notification permissions only after the user opts into replies/messages. Push is delivery assistance, not the authoritative task state.
5. Real-device tests on iOS and Android, screen-reader/large-text QA, signing and store listings, account deletion/export, privacy disclosures and appropriate provider consent settings.

No background tracking is needed for this product. A check-in is a single user-triggered operation; refusing location must not block task completion or a review. Native distribution and signing accounts require a separate release setup; no store publication is implied by the web deployment.


## Mobile reliability

Push clicks message an existing app window for internal navigation instead of reloading it. An editing guard offers to keep the current screen; if no app receiver acknowledges, a separate window opens and the editing window remains intact. Service-worker registration is retried explicitly and push setup times out after eight seconds. iPhone push requires a Home Screen installation; real-device permission delivery still needs manual verification.

Chat text/quote drafts use private server autosave (see `docs/api.md`). Photo queues persist in app memory across task-card closure, with per-file retry/removal and stable upload IDs. Closing the browser or OS termination can discard unuploaded bytes. HEIC support depends on the browser's native decoder; unsupported devices receive JPEG export instructions. Native iOS/Android store applications remain separate future work.
