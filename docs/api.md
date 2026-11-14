# API and storage

The Vinext route `app/api/[...path]/route.ts` passes the actual request to `handleApi` with the D1 binding. It does not use localStorage or seed production data. Shared response fields are in `lib/server/contracts.ts`. JSON errors are `{error:{code},requestId}`; the UI translates `code`. Responses use `Cache-Control: no-store`.

Mutation bodies are JSON objects, including `{}` for actions without fields. Same-origin checks reject foreign Origin and cross-site Fetch Metadata. Session cookies are HttpOnly, SameSite=Lax, and Secure on HTTPS. Missing authentication gives 401; ownership failures 403; invalid state 409; daily limits 429. Inputs have type/length/range validation and request bodies are capped at 16 KiB.

## Routes

| Method and path | Body/query | Response |
| --- | --- | --- |
| GET `/api/me` | — | `{user,bidsToday,dailyBidLimit,resetsAt,isAdmin}` |
| GET `/api/auth/providers` | — | `{providers,demoAvailable,chatgptAvailable}` |
| POST `/api/auth/demo` | `{role:"customer"\|"pro"}`; development + loopback only | `{user}` and session cookie |
| POST `/api/auth/logout` | `{}` | `{ok:true}` and expired session cookie |
| GET `/api/profiles` | `category`, `q`, `available=true`, `lat`, `lng`, `sort=distance\|rating` | `{profiles}`; at most 200 |
| GET `/api/profiles/:id` | — | `{profile,reviews,works}` |
| PATCH `/api/profile` | `{name,category,bio,priceFrom,lat,lng,area,available}` | `{id,user}`; creates/updates own profile, role becomes pro |
| GET `/api/tasks` | `category`, `mine=true` | `{tasks}`; at most 100; default open tasks, mine includes authored, assigned and bid-on tasks |
| POST `/api/tasks` | `{title,description,category,lat,lng,area,budget?}` | `{task}`, 201 |
| GET `/api/tasks/:id` | — | `{task,bids,messages,review,checkin}` |
| POST `/api/tasks/:id/bids` | `{message,price?}` | `{id,bidsToday,dailyBidLimit}`; 201 or 200 for existing bid |
| POST `/api/tasks/:id/select` | `{bidId}` | `{task}`; customer only |
| POST `/api/tasks/:id/complete` | `{}` | `{task}`; selected professional requests confirmation |
| POST `/api/tasks/:id/confirm` | `{shareApproximateLocation?:boolean}` | `{task}`; customer confirms, location sharing defaults false |
| POST `/api/tasks/:id/dispute` | `{reason}` | `{task}`; either participant |
| POST `/api/tasks/:id/cancel` | `{}` | `{task}`; customer can cancel open task |
| POST `/api/tasks/:id/review` | `{rating,comment}` | `{id}`, 201 |
| POST `/api/tasks/:id/messages` | `{body}` | `{message}`, 201; assigned participants only |
| POST `/api/tasks/:id/checkin` | `{lat,lng,consent:true}` | `{checkin}`, 201; selected professional only |
| DELETE `/api/tasks/:id/checkin` | — | `{ok:true}`; professional withdraws checkin and its public visibility |
| PATCH `/api/tasks/:id/location-consent` | `{shareApproximateLocation:boolean}` | `{ok:true}`; customer changes consent on a completed task |
| POST `/api/reports` | `{targetType:"profile"\|"task"\|"review",targetId,reason}` | `{id}`, 201 |
| GET `/api/admin/disputes` | admin user ID allowlist | `{disputes}`; task fields plus `disputeReason`, at most 100 |
| PATCH `/api/admin/disputes/:id` | `{resolution:"resume"\|"cancel"}` | `{id,status}`; `disputed → assigned` or `disputed → cancelled` |
| GET `/api/admin/reports` | admin user ID allowlist | `{reports}` |
| PATCH `/api/admin/reports/:id` | `{resolution:"dismiss"\|"hide"}` | `{ok:true}` |

Category IDs: `plumbing`, `electrical`, `handyman`. The pilot intentionally supports these three. Amounts are plain numbers in the pilot's displayed currency; currency conversion is not performed. Negative/non-finite values are rejected. Rating is an integer 1–5.

## State, atomicity and privacy

`open → assigned → completion_requested → completed`; `open → cancelled`; assigned/completion_requested can become `disputed`. Selection and state transitions use conditional SQL updates. Two selection requests cannot both assign different professionals. Allowlisted operators can resolve a disputed task by resuming the assignment or cancelling it. A conditional UPDATE permits only one resolution, and the dispute reason is cleared after resolution. An operator cannot mark work completed: a resumed task must still go through the professional’s completion request and the customer’s confirmation. Successful resolution logs only request ID, actor ID, task ID and resolution, never the dispute text. There is no automatic payout or arbitration; an operator must discuss the issue with participants before choosing a resolution.

Ten new bids per UTC day are free. A single conditional INSERT checks the day count and inserts the bid; requests cannot interleave a separate check and increment. One bid per professional/task is enforced by a unique index. Repeated submission returns the existing ID without consuming quota or changing text. Bids cannot be deleted to reclaim quota. Expiring server-managed entitlements may increase the limit or mark promotion; no public endpoint issues entitlements and no payment is simulated.

A review INSERT selects from the completed task owned by the author and its assigned professional. Database constraints prohibit self-reviews and a second review for the task. Public ratings count visible reviews only; promotion never changes organic order.

Only the customer sees every bid; each professional sees their own bid. Messages and private checkins are returned only to the customer and selected professional. Conversations return the newest 300 messages in chronological order; older-message pagination is not yet exposed. All stored locations are rounded to 0.01 degree. Exact addresses and raw GPS coordinates are not collected or persisted. A checkin requires explicit professional consent. Public works additionally require customer location-sharing consent on confirmation; default is private. Public work `taskTitle` is the category ID, not customer free text. A public work has `hasCheckin:true` and `customerConfirmed:true`; neither means independent verification or live location. No actual checkin/photo proof is fabricated.

Task creation and reports are capped at 20/user/UTC day. Messaging is capped at 60/user/minute. Profile moderation persists across profile edits. Access to admin endpoints is based on internal IDs in `ADMIN_USER_IDS`.

## Schema and migrations

`db/schema.ts` is the Drizzle schema. Run `npm run db:generate` after schema changes and review `drizzle/*.sql`. Generated migrations contain schema only, no invented users/jobs/reviews. Sites packaging copies the migration directory for hosting. Apply each migration exactly once using the deployment's migration mechanism.

For a fresh local database after a build, the generated Wrangler config can be used:

```sh
npx wrangler d1 execute DB --local --config dist/server/wrangler.json --file drizzle/0000_mute_hercules.sql
npx wrangler d1 execute DB --local --config dist/server/wrangler.json --file drizzle/0001_tidy_rattler.sql
```

These commands are first-time setup, not rerunnable migration tracking. Use the same local state directory as the development server; the default is `.wrangler/state`. Production database identity and migration application belong to the hosting control plane. Never use `--remote` against an unverified database.

## Validation

`npm test` runs the production SQL against SQLite with the generated migrations. It checks task/review ownership, session gating, cross-origin requests, quota under simultaneous requests, private messages, consent/rounding, moderation, and browser-bound one-use OAuth state with a mocked provider exchange. It does not claim a live OAuth provider test or a production deployment test. `npm run typecheck` and `npm run build` check the full app.

Optional actual Worker/D1 integration smoke: with an already-running, migrated local development server, run `node tests/server-http.mjs http://localhost:5173` (replace the local port). It exercises cookie sessions, profile/task/bid creation, assignment, ownership, private messaging, checkin consent, completion, review uniqueness, public work visibility, consent withdrawal and logout through HTTP. It intentionally creates one clearly labelled local QA task/review and, if absent, a local QA professional profile; it refuses remote hosts. This smoke passed against the running local Worker during implementation.
