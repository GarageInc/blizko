# Authentication

Provider login runs at `/auth/:provider/start` and `/auth/:provider/callback`. Supported provider IDs are `yandex`, `vk`, `google`, `x`. `/api/auth/providers` reports actual configuration availability. Missing credentials remain unavailable; there is no production fake login.

## Guest and signed-in boundaries

No login is needed to browse anonymous map/list teasers, service filters, aggregate ratings, prices, availability and approximate locations. Guest profile responses contain no name, photograph, biography, free-form area or userId value. Guest search never searches those private fields. Full profile identity, individual reviews and work history require a real session or trusted platform identity.

The public profile ID supports shared-link/login continuation without revealing a person's name. After successful login the UI must refetch profile data; after logout it must discard or anonymize previously loaded identity fields. Server responses use `Cache-Control: no-store`, and the PWA worker does not cache API responses.

Private invitations are visible only to their customer/invitee through normal task APIs; an unrelated signed-in account does not gain access merely by knowing the task ID. Existing allowlisted operator endpoints retain their explicit moderation permissions.

## Configure

1. Set `APP_ORIGIN` to the exact external origin (scheme, host, optional development port), without a path. Production authentication must have a canonical origin; callback requests on a different origin are rejected.
2. Register a provider application with callback `${APP_ORIGIN}/auth/<provider>/callback`.
3. Supply credentials as Worker secrets/runtime bindings. `.env.example` names the variables; local Wrangler reads `.dev.vars`. Never commit filled secret files.
4. Google, Yandex and X require client ID and secret; VK ID uses client ID and PKCE. Provider approval and X API access depend on the provider account. These cannot be validated without actual credentials.

The frontend orders providers Yandex/VK/Google/X for Russian and Google/X/Yandex/VK for English/German. Browser language chooses interface language, not physical location or user nationality.

## Protocol and session contract

Every flow generates cryptographic state, a browser-binding cookie and a PKCE verifier/challenge. D1 retains state hashes, browser-cookie hashes and the verifier for ten minutes. The callback atomically consumes the matching unexpired state before exchanging the code. Provider tokens remain on the server, are used to fetch the provider profile, and are not stored or returned to the browser. Login identities are scoped to `(provider, subject)` and never silently merged by email.

The server uses an opaque random session cookie; D1 holds its SHA-256 hash and a 30-day expiry. Logout deletes the matching session and expires the cookie. No secret, OAuth code/token, raw coordinates, address or message body is logged. API failures log operation, request ID, safe error code and status once at their boundary.

Current direct endpoints and protocols were checked against these primary references:

- [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect): authorization code exchange and provider UserInfo.
- [Yandex authorization code flow](https://yandex.ru/dev/id/doc/ru/codes/screen-code) and [user information](https://yandex.ru/dev/id/doc/en/user-information).
- [VK ID official SDK authentication source](https://github.com/VKCOM/vkid-web-sdk/blob/master/src/auth/auth.ts): PKCE, device ID, token exchange and user_info.
- [X authorization code flow with PKCE](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code).

Live provider consent screens, account permissions and callbacks remain an integration validation step requiring registered applications. The automated test exercises the code exchange boundary using a mocked Google response, not a live account.

## ChatGPT Sites fallback

The gateway provides `oai-authenticated-user-id`, optional `oai-authenticated-user-full-name` and the optional encoding marker `oai-authenticated-user-full-name-encoding: percent-encoded-utf-8`.

Set `SITES_AUTH_ENABLED=true` only when the serving Sites gateway removes incoming client-supplied identity headers and injects authenticated values. Leave it disabled for a directly reachable Worker that lacks that gateway. A normal app session takes precedence. ChatGPT sign-in/sign-out is managed by the platform's `/signin-with-chatgpt` and `/signout-with-chatgpt` endpoints; local API logout cannot invalidate the platform session, so a platform-authenticated user must also use platform sign-out.

During development the vendored Sites Vite middleware strips forged identity headers and injects its local identity only after the explicit local sign-in. It checks loopback host and connection address. The application's separate demo customer/pro endpoint additionally requires compile-time development mode and a loopback URL; it is unavailable in a production build.

## Admin

`ADMIN_USER_IDS` is a comma-separated allowlist of internal IDs from `/api/me`. Clients cannot set the admin role. The `/admin` console loads reports and disputes only after the server confirms allowlist membership; API endpoints independently enforce the same authorization. Regular customers can create a professional profile, after which their display role becomes `pro`; they can still create tasks. Authorization is based on task ownership and assignment, not this display role.
