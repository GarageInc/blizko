# Blizko native client

A separate Expo / React Native iOS + Android client using the same server API, not a WebView wrapper. SDK 58.0.26, React Native 0.88.1; dependencies are pinned and have their own lockfile. Backend authorization, quotas, visibility, quotes and task transitions remain server-owned. Shared server imports are **types only**, erased from the bundle.

## Run and verify

From this directory (Node 22.13+):

```sh
npm ci
cp .env.example .env.local
npm run typecheck
npm run lint
npm test
npx expo-doctor
npm run export:apps
npm run ios
# or npm run android
```

`EXPO_PUBLIC_API_URL` must be the HTTPS API origin without a path. It is public build configuration, not a secret. A running backend with native auth enabled and real OAuth configuration is needed for sign-in. With no configured providers, browsing stays available and the app explains that sign-in is unavailable. No demo credentials or simulated successful authentication are included.

Android maps need a Google Maps SDK key restricted to the Android application ID and signing certificates (`EXPO_PUBLIC_ANDROID_MAPS_KEY`). iOS uses Apple Maps. Change the provisional `app.blizko.mobile` application IDs to identifiers controlled by the operator before store submission. The API origin and Android key are bundled at build time.

Use a **native development/internal build**, not Expo Go, to verify the custom OAuth callback `blizko://auth/callback`. `eas.json` contains internal APK and production build configurations, but no paid service, account, credentials, native signing or store submission was invoked. Xcode/Android toolchains are required for local native builds. `expo export` verifies Metro/Hermes compilation, not signing or device behavior.

## Implemented flows

- Anonymous map/list search, explicit search-at-map-position, category/text/location filters, cursor paging; authenticated detail/review pagination and favorites.
- Task feed, own tasks, draft creation, professional profile editing, invitation, bid, selection, completion/confirmation, dispute/cancellation, repeat order and completed-task review.
- Inbox, manual message refresh, message bubbles, text and private JPEG/PNG/WebP/PDF attachments, quote creation/acceptance. Task photos use the OS photo library and JPEG conversion; HEIC library images are converted before upload. Files are capped at 8 MiB. Camera capture is not included.
- Task/profile editors require an unchecked processing-consent switch, exact live `/legal/config` policy text/version, and server persistence of the receipt. If legal setup is unavailable, saving stays disabled.
- Native browser OAuth with PKCE S256 and state validation. Opaque access/refresh tokens live in OS SecureStore only, tagged with their API origin; changing the build origin discards old tokens. A login started before logout cannot restore credentials afterward. Refresh is singleflight, rotating, and an uncertain refresh clears credentials instead of replaying an old refresh token. Logout and expiry reset private screen state and in-memory drafts.
- Data export uses the native share sheet. Deletion checks active work, requests the actual server workflow, stores the private receipt in SecureStore and allows status refresh after sign-out. Deletion is not represented as completed until the server says so; external backup erasure is not claimed.
- RU/EN/DE controls, safe-area container, keyboard-aware forms, native accessibility roles. Server-generated content and status/error codes retain the server's language.

Mutation UUIDs and immutable payload snapshots survive screen changes **in memory** for safe retry after uncertain responses. Text/task/profile/quote drafts and uploaded attachment IDs are memory-only; they are not durable across process termination. A close confirmation protects editor/chat navigation. Private downloads are temporarily cached for explicit OS sharing and deleted after the share sheet completes; uploaded selection copies are removed after successful upload. OS share targets and original photo-library files are outside app control. Abandoned picker cache files may remain until OS cache eviction.

## Verification and remaining release gates

TypeScript, the Expo ESLint configuration and seven mocked-network regression tests pass: concurrent refresh, uncertain refresh, immutable mutation retry, logout during refresh, logout during browser login, origin-bound credential restoration, and rejection of late requests from a previous account. Logout clears local credentials immediately; a previous account's pending mutation is never retried with a new account's token. Both iOS/Android Hermes bundles export. Expo Doctor: 20/20 checks passed. No real user actions, messages, device/simulator sessions, OAuth provider exchange or store builds were exercised.

`npm audit` currently reports 35 high transitive advisories propagated through Metro/Expo/ESLint tooling from picomatch glob handling (GHSA-fc5q-39xc-vjpf). Registry versions currently stop at affected picomatch 4.0.7, so no patched compatible release is available. A narrow `@expo/fingerprint` → `minimatch:11.0.9` override removes GHSA-g3hv-75wg-m249; its used `Minimatch` API and ignore-path matching were verified, along with exports/doctor. The suggested automatic fixes downgrade SDK/RN incompatibly; no forced downgrade was applied. Resolve compatible upstream fixes and revalidate before production release. Do not run development tooling on untrusted source/glob inputs.

Remaining native release work: physical iPhone/Android tests (keyboard, 320px widths, landscape, permission denial, background/kill, network loss), real OAuth/provider/store signing, Android map-key setup, camera capture, native push, message read-cursor visibility tracking and background synchronization. Chats deliberately refresh manually and do not claim delivered/read status. Quote scheduling currently uses an explicit ISO date/time field. Huge histories use simple scroll views and should move to virtualized/paginated chat lists before high-volume use. No offline writes or offline delivery guarantee. Web-only administration, public-profile publication/import/legal settings, neighborhood visits and portfolio editing remain in the web client.

Official references used: [Expo SDK](https://docs.expo.dev/versions/latest/), [SecureStore](https://docs.expo.dev/versions/latest/sdk/securestore/), [ImagePicker](https://docs.expo.dev/versions/latest/sdk/imagepicker/), [FileSystem](https://docs.expo.dev/versions/latest/sdk/filesystem/).
