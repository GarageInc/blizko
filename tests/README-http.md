# Isolated local HTTP QA

These scripts create synthetic test accounts/tasks/photos in an already-running **loopback development Worker**. They require test login and a ready local legal configuration; they fail before login if either is unavailable. They do not modify runtime configuration, deploy, contact OAuth providers, or send email. Use a disposable checkout and fresh D1/R2 state. Do not reuse a database containing actual users.

In that disposable checkout only, create an ignored `.dev.vars` with deliberately fictitious test values (never copy these to production):

```dotenv
DATA_REGION=RU
LEGAL_READY=true
APP_ORIGIN=https://example.test
LEGAL_OPERATOR_NAME="LOCAL QA ONLY - NOT A SERVICE OPERATOR"
LEGAL_OPERATOR_ADDRESS="Synthetic test fixture, no actual address"
LEGAL_CONTACT_EMAIL=qa@example.test
LEGAL_POLICY_VERSION=local-qa-v1
SITES_AUTH_ENABLED=false
EMAIL_SUBSCRIPTIONS_ENABLED=false
```

Leave OAuth, SMTP and VAPID credentials unset. `example.test` is configuration for synthetic tests; requests still go to the HTTP loopback Worker, and these scripts do not execute actual OAuth. This setting must never be used to claim production operator readiness. Do not overwrite an existing `.dev.vars`; use another disposable checkout if one is present.

```sh
qa_state=$(mktemp -d /tmp/blizko-http-qa.XXXXXX)
BLIZKO_PREVIEW_STATE_DIR="$qa_state" npm run dev -- --host 127.0.0.1 --port 5192
```

`BLIZKO_PREVIEW_STATE_DIR` changes the local persisted Worker D1/R2 directory, **not** the environment-file path. The dev Worker still reads `.dev.vars` from its disposable checkout. The local Vite profile does not automatically initialize a fresh database. In that checkout, build once to produce `dist/server/wrangler.json`, then apply all migrations to the **same fresh state** before the smoke run:

```sh
npm run build
cat drizzle/*.sql > /tmp/blizko-qa-schema.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to "$qa_state" --file /tmp/blizko-qa-schema.sql
```

Apply this combined schema only once to a new disposable database. Never substitute a remote binding or an existing database.

In another terminal, using the same disposable checkout:

```sh
node tests/server-http.mjs http://127.0.0.1:5192
node tests/chat-http.mjs http://127.0.0.1:5192
node tests/pilot-http.mjs http://127.0.0.1:5192
node tests/catalog-http.mjs http://127.0.0.1:5192
BLIZKO_QA_CANONICAL=https://example.test node tests/seo-http.mjs http://127.0.0.1:5192
```

The mutating scripts explicitly submit consent for these synthetic accounts using the configured policy version. Bid submission uses the task revision returned at creation; selection reads the actual bid revision. They do not infer revisions inside a generic request wrapper, which would mask stale-intent bugs.

Run against fresh state if daily bid/task limits or old visit reservations interfere. After stopping the dev process, remove the disposable checkout's `.dev.vars` and archive or discard **only** the temporary directory you created. No production flags or stored data need to change.
