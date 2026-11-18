# Blizko agent rules

Adapted from `/private/var/www/shogun/pit-shogun-app/AGENTS.md`.

- Read README.md, docs/product.md, docs/api.md and applicable instructions before editing.
- Inspect the worktree; preserve other agents’ and unrelated edits. Agree file ownership before parallel work.
- Turn important requirements into observable checks, validate contracts and ownership on the server.
- Run typecheck, relevant tests and build. Do not run ESLint unless requested. Register every new API route/method in `tests/api-route-manifest.ts`, test success plus applicable auth/ownership/validation/state/retry/race cases, and run `npm run test:api:3` for API changes. Route coverage is not exhaustive branch/input coverage.
- Keep secrets, OAuth codes, tokens, personal addresses and raw coordinates out of logs/source/docs.
- Log failures once at their owning boundary using operation, safe status, request ID. Do not log full request URLs/bodies.
- Instrument new or changed user journeys according to the user-funnel logging rule below; agree event definitions before enabling collection. A written rule is not evidence that telemetry is implemented or collecting data.
- Reference docs describe current behavior. Unfinished work belongs in docs/backlog.md.
- Completed work is recorded in commits/PRs and release records. Do not maintain a central progress log.
- Changes go through PRs to master. Never push production directly. No Co-Authored-By trailers or generated-by session links.
- Keep design and implementation proportional. No abstractions without a current need.
- Map locations are approximate; never claim a GPS pin proves completed work or verified identity.
- A review requires a completed assigned task and the owning customer; one per task.
- Organic ranking is independent of promotion. Ten free replies per UTC day are enforced atomically server-side.

## User-funnel logging

Purpose: let an analyst or AI identify where a customer or professional stops progressing, without recording their private content. Apply the same event contract to web/PWA and native clients.

- Cover meaningful transitions, not every click or keystroke: discovery opened → search/filter submitted → results received → anonymous profile viewed → task preparation opened/copied → sign-in started/result → task publication started/result. Professional journey: tasks viewed → task viewed → profile setup started/result → bid submitted/result → conversation opened → agreement → completion. Include explicit back/cancel, validation rejection, unavailable capability and request failure where relevant.
- Record one structured JSON event per transition, with a versioned allowlist: `schema_version`, random `event_id`, UTC `occurred_at`, monotonic per-journey `sequence`, temporary `journey_id`, `funnel`, `step`, `event`, `outcome`, optional enumerated `reason`, `duration_ms`, coarse `device_class`, `language`, configured `release`, producer `source` and safe server `request_id`. Optional `action_id` is a random temporary attempt/retry key, never a business identifier; `category` and `result_bucket` use fixed enumerations. Outcomes are `started`, `succeeded`, `failed`, `cancelled` or `unavailable`; reasons are documented codes, never exception messages or user text.
- Use a random, short-lived, in-memory journey identifier; rotate it on logout/account change and after inactivity. It is a pseudonymous correlation key, not proof of anonymity or a distinct person. Never reuse authentication/session tokens, account IDs or device fingerprints. Reset sequence with the new journey. Correlate a client attempt with a server request only through a safe request ID.
- Never log names, email/phone, addresses, coordinates, user IDs, professional/task/chat IDs, free-text searches, task descriptions, messages, attachments, document names, OAuth data, tokens, full URLs/query strings, IP or full user-agent. Log route/screen names and allowlisted categories/error codes; use result-count buckets instead of returned records. Validate and strip unknown fields at collection boundaries.
- A click is an attempt, not success. Emit authoritative publication/bid/agreement/completion success only after the server confirms or commits it. Deduplicate retries by event ID, distinguish network uncertainty from a rejected action, and avoid counting both client and server events as two conversions. Backend failure still logs once at its existing owning boundary.
- Client events are untrusted hints and may be lost, blocked or fabricated. Bound payload size, event rate and retention. Do not change business state or permissions from analytics. Do not send private task text from local preparation to an event collector. Prefer existing owned infrastructure; do not add paid analytics or third-party SDKs without authorization.
- Collection must respect operator readiness, configured disclosure/consent, access restrictions and retention/deletion policy. Keep it disabled until those are explicitly configured; do not bypass `LEGAL_READY` for analytics. Never claim that instrumentation alone establishes legal compliance. Exports for AI must contain only the approved minimized fields and stay within the approved processing environment.
- Verify instrumentation when implementing a journey: expected step order, success vs failure/cancel/unavailable, no events after opt-out, no forbidden content, retry deduplication and account-boundary rotation. Document event names, producer, success authority and schema changes with the feature.
- Analyse cohorts by funnel/version, language and coarse device class. Report step-to-step conversion, time to next step, cancellation/unavailability/error rates and last observed step. A missing next event is an observed drop-off candidate, not a proven reason for leaving; delayed/offline events and multiple sessions must not be presented as distinct users or a causal UX conclusion.

---

# Engineering Guidelines for Agents

Use this guide when working on applications, services, user interfaces, command-line tools, scripts, background jobs, data pipelines, or reusable packages. Its purpose is to help an agent make sound implementation decisions across projects and languages.

**Apply a concept only where it solves a concrete problem in the current project. Never add a pattern, abstraction, dependency, configuration option, or architectural layer merely to follow this guide. Choosing a direct implementation is often the correct decision.**

The examples use TypeScript to make contracts concrete. Translate the principles into the project's language and conventions. This guide does not prescribe a framework, directory structure, programming paradigm, or package layout. Explicit task requirements and established project rules take precedence.

## 1. Make each design choice earn its place

Before introducing a technique, identify:

1. **The current problem:** What requirement, repeated mistake, duplication, or operational constraint does it address?
2. **The simpler alternative:** Would a function, object, conditional, or direct call solve the problem adequately?
3. **The benefit:** What becomes easier to understand, harder to misuse, cheaper to run, or safer to change?
4. **The cost:** What additional indirection, state, concepts, dependencies, or maintenance does it introduce?
5. **The evidence:** What example or check will show that the added complexity is useful?

Keep this proportional. A routine local change needs a short explanation, not a design document. If the benefit is speculative, use the simpler alternative. Do not build infrastructure for imagined future requirements.

For example: "Concurrent callers currently load the same large record twice. Share the pending read within this request and test that both callers receive the result of one read." That is a reason to deduplicate a promise. "We should have a caching layer" is not.

Defaults that usually travel well:

- Prefer explicit data and control flow.
- Keep related behavior together.
- Make ownership and side effects visible.
- Represent real constraints in names, types, and runtime checks.
- Reuse behavior that must stay consistent.
- Verify observable behavior at the boundary where it matters.

Techniques that require a specific reason include builders, inheritance, middleware, dependency injection containers, plugin systems, generic repositories, runtime adapters, conditional type machinery, caching, lazy loading, and automatic retries. None is a baseline requirement.

## 2. Understand the existing path before changing it

Read the applicable project instructions, relevant documentation, callers, implementation, and tests. Inspect the worktree and preserve unrelated changes.

Trace the actual flow: input, validation, transformation, state access, external effects, result, and cleanup. In a screen, this may be an interaction followed by a request and a state update. In a job, it may be a record followed by a write and an acknowledgment. A short script may have this entire flow in one function.

Identify the behavior that must remain true. Examples include preserving input order, allowing only one response, keeping one user's state separate from another's, or never persisting an invalid result. State important assumptions before implementing.

Read tests as evidence of intended contracts, then check the implementation. A test suite can have gaps, obsolete descriptions, and untested combinations. Passing tests alone do not establish that every behavior is correct.

Match the surrounding style unless changing it is part of the task. Do not turn a feature request into a repository-wide rewrite, renaming exercise, or architecture migration.

## 3. Name things by their role and behavior

Use domain words consistently. If the project calls something a `Draft`, do not introduce `Document`, `Payload`, and `Item` for the same concept without a meaningful distinction.

| What is being named | Useful convention | Example or constraint |
| --- | --- | --- |
| Operation | A verb that describes its effect | `loadDraft`, `validateInput`, `deleteRecord` |
| Data or state | A noun describing what the value represents | `draft`, `pendingRequest`, `retryDelayMs` |
| Boolean predicate | A question that reads clearly in a condition | `isExpired`, `hasPermission`, `canRetry` |
| Conversion | Name the destination or representation | `toJson`, `encodePayload`, `parseConfig` |
| Factory | Say what it creates | `createSession`, `createRequestHandler` |
| Lifecycle operation | Use distinct verbs for distinct guarantees | `initialize`, `start`, `stop`, `close` |
| Units | Include units when they could be confused | `timeoutSeconds`, `delayMs`, `sizeBytes` |
| Identifier | Name the entity it identifies | `workspaceId`, `requestId`; use `id` when scope is obvious |
| Options | Name the operation they configure | `ExportOptions`, `RequestOptions` |
| Callback | Name the event or transformation | `onError`, `onStart`, `transformRecord` |
| Type parameter | Name its relationship when not obvious | `TInput`, `TResult`; short names are fine in small familiar scopes |
| Internal helper | Describe the actual work | `normalizeHeaders`, not `processData` or `handleStuff` |

For JavaScript and TypeScript projects without an established style, use `camelCase` for values and functions, `PascalCase` for types and classes, and uppercase names for shared constants when that distinction helps. Do not uppercase every local `const`.

Use short names for short, obvious scopes. Use descriptive names when values cross functions, files, or asynchronous boundaries. Avoid adding redundant words such as `Manager`, `Helper`, `Service`, or `Base` unless they explain a real responsibility.

Keep related methods predictable: consistent argument order, suffixes, return behavior, and option names matter more than clever individual names. Do not give two operations similar names if one performs I/O and the other only reads local state.

Preserve names required by external protocols, database schemas, or file formats at their boundaries. A remote `created_at` field does not justify renaming all local variables, and local casing preferences do not justify changing a wire contract.

Use the project's file naming style. Choose names that reveal the feature or responsibility. Name test files so the implementation they cover is easy to find. Do not enforce one filename separator across unrelated languages and frameworks.

## 4. Make formatting and local control flow easy to scan

Let the repository's formatter settle indentation, quotes, semicolons, wrapping, and trailing commas. In a new TypeScript project, one coherent baseline is four-space indentation, double quotes, semicolons, and trailing commas in multiline constructs. These are style choices, not universal quality requirements.

Use blank lines to separate logical phases. Group related imports and distinguish type imports where the language supports it. Follow the existing import ordering instead of repeatedly reorganizing unrelated code.

Prefer early returns for invalid input, missing optional work, and completed cases. Keep the normal path easy to follow. Use a conditional expression when it clearly selects a value; use statements when branches perform several effects.

Use `const` until reassignment is necessary. Keep mutable variables close to the code that changes them. Give a compound condition a name or helper when doing so explains the domain rule.

Extract a function when it gives a meaningful operation a name, centralizes an invariant, or makes a complicated step independently understandable. Do not extract every expression or split functions solely to meet an arbitrary line limit.

Keep straightforward forwarding code straightforward. Ten explicit, readable wrappers can be easier to maintain than a proxy or generated dispatcher with hidden behavior. Conversely, when duplicated code enforces the same rule, centralize that rule so fixes cannot drift.

## 5. Organize around responsibilities and real boundaries

Keep code together when it changes for the same reason. Separate it when it has distinct ownership, contracts, side effects, or dependencies. A feature can contain its UI, request handling, validation, and tests without being split into universal layers.

Useful separations, when the project needs them, include:

- Business decisions from framework-specific request and response handling.
- Data transformation from network or filesystem access.
- Serialization from transport.
- State ownership from storage mechanics.
- Runtime-specific operations from portable behavior.

These can be functions in one file. They do not automatically require folders, interfaces, services, or separate packages.

Keep dependencies pointing toward the behavior being reused. A parser should not need to import a screen or web server just to understand its input. An adapter should translate its environment into the contract the application uses.

Expose only the surface callers need. Keep implementation helpers local until another real caller needs them. Explicit exports help make a deliberate module boundary, but adding barrel files everywhere can hide dependencies and create cycles.

Prefer functions for transformations and small operations. Use an object or class when it owns meaningful state, coordinates a lifecycle, or offers cohesive operations on the same data. Use inheritance only when the derived object can fulfill the base contract; composition often keeps unrelated concerns easier to change.

**Use an interface or adapter when** a real boundary, multiple implementations, or an important test seam needs a shared contract. **Keep a direct dependency when** only one implementation exists and the extra layer adds no useful separation. A small injected function is often sufficient; a container is not required.

## 6. Let types express useful constraints

Use the type system to connect inputs, outputs, and valid states. Favor models that make ordinary correct usage simple and common mistakes visible.

Use a discriminated union when different states require different data:

```ts
type ExportState =
    | { status: "idle" }
    | { status: "running"; startedAt: number }
    | { status: "complete"; downloadUrl: string }
    | { status: "failed"; error: Error };
```

This is useful when callers otherwise have to guess which optional fields exist. A single boolean is adequate when there are only two states and no associated data.

Derive related types from an authoritative model where practical. In TypeScript, `keyof`, indexed access, `Pick`, `Omit`, and small mapped types can prevent duplicated field definitions. Use `as const` to preserve meaningful literals and `satisfies` to check a value without unnecessarily widening it.

Do not reuse a storage or transport type merely because its current fields resemble an application model. Derivation should express a real shared contract; independent lifecycles may justify separate types and an explicit conversion.

Use generics when they preserve a relationship callers benefit from, such as a result depending on its input. Use overloads when supported call shapes differ in ways callers need to distinguish. Prefer an ordinary union or separate function when that is easier to understand.

Advanced conditional or recursive types have costs: compiler performance, error readability, and maintenance. Introduce them only when the prevented mistakes or improved call sites justify those costs. Do not turn a simple internal operation into a type-level framework.

Runtime checks and static guarantees must agree. A predicate claiming `value is ReadyJob` must check the properties that make that claim true. An assertion that hides uncertainty is not validation.

Treat external data as untrusted until the relevant boundary validates it. Static types do not validate JSON, environment variables, files, database contents, or input from an untyped caller. Validate what the boundary promises without repeatedly revalidating trusted internal data at every step.

Distinguish absence from valid falsy values. `undefined`, `null`, an empty string, zero, and `false` may have different meanings. Define those meanings in the contract instead of letting truthiness decide them accidentally.

Localize necessary casts around the boundary the compiler cannot represent. Explain the invariant that makes a non-obvious cast safe and test it. Do not spread `any`, non-null assertions, or double casts through callers to compensate for an unclear model.

## 7. Design call sites to be clear and hard to misuse

Think about the code a caller will write, whether the caller is a screen, a route, a job, a test, or another function in the same file.

- Put essential arguments where they are obvious. Use an options object when several optional arguments would be ambiguous.
- Keep argument order consistent across related operations.
- Avoid sequences of unlabeled booleans. A named option or small union often communicates intent better.
- Give an operation one stable return contract. Use sync-or-async results only when both are supported and callers normalize them consistently.
- Make mutation, ownership transfer, and I/O visible through names, documentation, or established conventions.
- Report a violated precondition at the narrowest useful boundary with a message that helps the caller correct it.

Convenience methods should delegate to the canonical operation. They can supply defaults or derive an identifier from local context, but they should not maintain a second implementation of validation, transport, or error handling.

Keep lower-level access available when a convenience layer intentionally covers only common cases and real callers need more control. Do not add an escape hatch to every function by default.

**Use a builder when** callers repeatedly assemble structured data and discoverable steps or staged validity improve correctness. Define whether chaining mutates the builder or returns a new value. **Use a plain object or function when** the data is small and already easy to construct.

If callers must complete a required step before using a value, represent that in the return type or validate completion at the boundary. Do not claim a partially assembled object is complete.

## 8. Resolve configuration deliberately

Choose useful defaults for actual supported behavior. Normalize configuration once at an appropriate entry point so downstream code does not repeatedly interpret missing values.

Use nullish defaults when zero, `false`, or an empty string is meaningful:

```ts
type JobOptions = { delayMs?: number; enabled?: boolean };

function resolveJobOptions(options: JobOptions) {
    return {
        delayMs: options.delayMs ?? 250,
        enabled: options.enabled ?? true,
    };
}
```

Defaulting and validation are separate. An explicit invalid value should not silently turn into a default unless that fallback is part of the contract.

Define override precedence. Object spread order changes behavior: `{ ...defaults, ...options }` permits overrides, while `{ ...options, requiredValue }` protects that final field. Test precedence when it matters, and do not rely solely on static types to prevent untrusted input from replacing protected values.

Read environment-specific configuration at the application's appropriate boundary. Pass the necessary values inward when that makes dependencies clear. Avoid having arbitrary helpers read global environment variables implicitly.

Add a configuration option only for a supported, meaningful variation. A constant is better than an unused setting. An option also creates documentation, validation, compatibility, and testing obligations.

## 9. Compose behavior when there is a real sequence to compose

**Use a pipeline or middleware model when** several independently useful steps repeatedly wrap or transform the same operation, and ordering matters. Examples include authentication around requests or common validation around jobs. A direct sequence of calls remains suitable for a small fixed flow.

Build higher-level operations from a few clear primitives. Keep their semantics explicit: continue, stop, branch, transform, recover, or run independent work. Similar-looking control-flow helpers must not hide different ordering or failure behavior.

For a continuation-based pipeline, define and enforce the important rules:

- A step may stop processing when that is part of the contract.
- A step calls its continuation at most once.
- Awaiting the continuation includes downstream work in the current scope.
- Code after that await runs after downstream completion, including only the error handling the contract specifies.
- Detached work needs a separate owner for completion and failure.

Keep error boundaries scoped. A local recovery handler should catch failures from the work it owns; it should not accidentally intercept unrelated work that runs after the branch has finished.

If a wrapper observes a result, returns a replacement, or short-circuits the operation, document that behavior and test its interaction with neighboring wrappers. Avoid hidden changes to ordering or exception propagation.

Skip a composition framework when there is only one handler and no recurring wrapping behavior. Reuse a small predicate or function directly instead.

## 10. Make state ownership and identity explicit

For each mutable value, know who creates it, who can change it, how long it lives, and who may share it. Prefer operation-local or instance-local state over ambient mutable globals.

Create fresh mutable initial state for each owner:

```ts
function createDraftState() {
    return { selectedIds: new Set<string>(), hasChanges: false };
}
```

A shared constant containing a mutable collection would make unrelated owners affect one another. A factory avoids that mistake when isolation is required.

Separate stable shared dependencies from per-request, per-screen, or per-job data. Do not mutate a shared options object to attach information for one operation.

Define copying honestly. A shallow copy creates a new outer object but may still share nested arrays, records, or class instances. A `readonly` annotation restricts certain assignments at compile time; it does not automatically provide deep runtime immutability. Copy only as deeply as the ownership contract requires.

If a builder or transformation returns a copy, test the level of isolation it promises. Do not assume a method named `clone` duplicates every nested object.

**Use lazy state loading when** many operations do not need the state and fetching it has a meaningful cost. Keep eager loading when it makes the flow simpler and the data is nearly always needed. Document access that can trigger I/O.

When concurrent accesses should share one load, retain the pending promise as well as the eventual value. Define whether failure permits a later retry. If a caller replaces the value while a read is pending, prevent the stale read from overwriting the newer value.

A cache needs a scope, key, lifetime, invalidation rule, and failure policy. Do not add one merely because a lookup could theoretically be faster.

## 11. Treat asynchronous work as a lifecycle

Initialize prerequisites before exposing operations that require them. If initialization is shared across callers, coordinate it so concurrent starts do not perform duplicate setup or observe partial readiness.

Represent lifecycle state explicitly when invalid transitions are possible. A small flag may be enough. Use distinct states when several flags would allow contradictory combinations. Define whether repeated initialization, start, or stop calls share work, do nothing, or report an error. Do not create a state machine for a stateless helper.

An asynchronous task needs an owner. Await it, return it to a caller that awaits it, or register it with an existing mechanism that handles completion and failure. A deliberately detached operation still needs an error policy and a shutdown policy.

Propagate cancellation through the operations that can act on it: network calls, stream reads, delays, and retry waits. Check cancellation before starting another expensive step. Cancellation should not be reclassified as a transient error and retried automatically.

Release resources in `finally` or the language's equivalent scoped cleanup. Clear timers, remove listeners, release locks, and close owned resources on success, failure, and cancellation. Do not close a borrowed resource that belongs to the caller.

Define what `stop` means. Stopping new work, interrupting a current wait, aborting in-flight work, and waiting for completion are separate guarantees. A method returning successfully does not prove all background work has finished unless its contract says so.

For long-running processes, consider graceful shutdown only to the extent the actual workload needs it. For a short script, ordinary awaited completion and cleanup may be sufficient.

## 12. Choose ordering and concurrency deliberately

Preserve sequential execution when later work depends on earlier effects or shares mutable state. Parallelize independent operations when the reduced latency or increased throughput is useful.

Before adding concurrency, identify shared keys, storage writes, external limits, ordering requirements, and failure behavior. Requests for different entities may be independent while requests for the same entity must be ordered.

When work can grow with input size, consider a bound on concurrent tasks. Do not create unlimited promises over a large collection just because the language makes it easy. Small fixed sets of independent operations may need no scheduler.

Know what a join operation guarantees. In JavaScript, `Promise.all` can reject while other work continues; it does not cancel its siblings. Partial side effects therefore need an explicit policy when they matter.

Keep output order stable if callers depend on it, even when processing occurs concurrently. If completion order is intentionally exposed, make that contract visible.

Test important races with controlled promises or explicit barriers. Test that an older result cannot overwrite newer state where that is a requirement. Avoid using timing guesses as proof of correctness.

## 13. Make failure behavior part of the contract

Distinguish failures when the distinction changes the response:

| Failure | Appropriate decision |
| --- | --- |
| Invalid input or configuration | Explain what must be corrected; retrying the same input will not help |
| Failed precondition or programming error | Fail clearly near the violated assumption |
| External service rejects an operation | Preserve the useful service code and safe diagnostic context |
| Transport fails before a clear result | Preserve the cause; decide whether the outcome is unknown |
| Operation times out | Explain which deadline expired and what may still be running |
| Caller cancels | Follow the cancellation contract and release owned resources |
| Background work fails | Report to the component that owns that work |

Use custom error types when callers need to distinguish and handle categories. A local descriptive error is enough when nobody benefits from a taxonomy. Preserve causes when wrapping an error, and add useful context rather than replacing it with a generic message.

Choose the layer responsible for handling a failure. Catch locally when the code can recover, add necessary context, or translate an error across a boundary. Otherwise, let it propagate. Avoid logging the same failure repeatedly at every layer.

An error handler that intentionally continues must define what happens next. It may skip one record, return a response, retry, or stop processing. Silent swallowing makes the apparent success misleading.

Document partial effects. An exception does not undo network calls, in-memory mutations, or storage writes that already happened. If atomicity matters, use a mechanism that actually provides it.

### Timeouts

A timeout bounds how long a caller waits. It does not, by itself, stop the underlying work. In particular, racing a promise against a timer does not cancel the losing promise.

When cancellation is supported, connect the deadline to it. When work may continue, prevent inappropriate late effects such as a second response or stale state update. Ensure late failures are still observed. Clear the timeout resource after completion.

Choose a timeout policy for the operation: fail, return a controlled response, or continue under a known owner. Do not leave it as an accidental consequence of promise ordering.

### Retries

**Use automatic retries when** the failure is plausibly transient and repeating the operation is safe or explicitly controlled. **Skip them when** the input is invalid, the caller has canceled, the service has permanently rejected the request, or repeating an uncertain side effect could cause harm.

For retries that are justified:

- Classify the failures that qualify.
- Respect service-provided retry delays where applicable.
- Bound attempts or elapsed time according to the workload.
- Cap backoff and make its waits cancelable; add jitter when synchronized clients are a real concern.
- Ensure request bodies or streams can be recreated for another attempt.
- Establish whether the previous attempt may already have succeeded.
- Use idempotency or deduplication when the operation requires it and the underlying system supports it.

A connection failure after sending a request can leave the outcome unknown. Treating that case as "nothing happened" can duplicate effects. Do not claim exactly-once behavior unless the complete path provides that guarantee.

## 14. Define persistence semantics before hiding storage

**Use persistent state when** information must survive an operation, process restart, or deployment. Keep transient state local when durability and sharing are unnecessary.

An in-memory implementation can be useful for local work, tests, or ephemeral data. It is not durable storage. Its sharing, eviction, and restart behavior must match the intended use.

If storage has a replaceable implementation, keep the contract narrow and behavioral. Define what reading a missing key returns, what writing does, how deletion works, and how failures are reported. Add transactions, queries, or locking only if the actual callers need them.

Specify the lifecycle of state:

- How its owner and storage key are selected.
- Whether loading is eager or lazy.
- Whether a missing value stays absent or receives a fresh initial value.
- What counts as a change and when it is persisted.
- Whether setting an absent value means deletion, no change, or invalid input.
- What is written when the operation fails.
- What simultaneous operations on the same key are allowed to do.

Keep these decisions explicit even when a wrapper makes access convenient. Do not introduce persistence machinery for every request merely because some requests need it.

Saving only after successful work is a useful policy in some flows, but it is not a transaction. An earlier external effect may already have occurred. An in-memory store may have returned a shared object that was mutated before any explicit write. Multiple writes can also succeed only partially.

If lost updates are possible, choose a mechanism appropriate to the store and workload: serialization by key, conditional writes, a transaction, or another established concurrency control. Do not add distributed locking without a demonstrated requirement.

### Expiration

Use expiration when stale values should stop being usable or retained. Define whether the deadline is based on creation, the latest write, or the latest access. Define the boundary precisely, including what happens at the expiration instant.

Lazy deletion on read does not necessarily reclaim untouched expired entries. If memory growth matters, the cache or storage system needs an appropriate retention policy. Avoid claiming that a time-to-live field alone bounds memory.

### Migration

Introduce migrations when previously persisted data must remain usable after a format change. Do not build a versioning framework for disposable values with no compatibility requirement.

Record the data version where needed. Apply migrations in a defined order and update the version only after the relevant transformation succeeds. Cover missing legacy versions, already-current data, intermediate versions, and migration failures.

Keep migration logic near the storage boundary so ordinary callers see the current model. Define what happens when data has a newer or unsupported version. Do not silently reinterpret it as an older shape.

## 15. Keep representations and transport responsibilities clear

Choose a simple internal representation, then translate at the boundary that needs another format. Keep JSON encoding, multipart construction, URL conversion, and runtime stream handling out of unrelated business decisions.

Normalize equivalent input forms in one place when supporting them improves usability. For example, a path, byte buffer, and stream may all be valid upload inputs. A small application that accepts only byte buffers should not implement every possible input form.

Make content metadata explicit where the receiver needs it: encoding, content type, filename, length, or identifier. Escape and encode according to the target format. Do not treat strings from different domains as interchangeable just because they share a language type.

Avoid mutating caller-owned input during serialization unless mutation is an explicit contract. Reusing an input value should not unexpectedly send a different payload the second time.

**Use streaming when** payload size, memory use, or latency makes buffering unsuitable. **Use a buffer when** data is small and streaming would complicate the implementation without a practical gain.

For streaming code, handle chunk order, backpressure where the APIs expose it, source failures, cancellation, and resource cleanup. A stream error must reach the operation consuming it; it must not appear only as a log while the caller waits indefinitely.

State whether an input can be consumed more than once. A stream is often single-use. A supplier that opens a fresh source can support replay, but only if that promise is real. Retry logic must respect this distinction.

Check an HTTP response's status before treating its body as successful input. Receiving bytes does not mean those bytes are the requested file; they may be an error document.

Test exact serialization when the byte or object shape is the contract. Include omitted fields, optional values, encoding, nested attachments, and source errors where those cases exist.

## 16. Put security checks at the boundary they protect

Validate credentials, request authenticity, or authorization before the protected effect. Where practical, reject an unauthorized request before expensive parsing or state loading. Keep authentication and permission decisions clear enough to trace.

Use established platform or dependency primitives for security-sensitive operations. If comparing secret material requires timing-resistant behavior, use a vetted primitive appropriate to that representation. Do not copy a bespoke cryptographic or comparison routine simply because it appears compact.

Keep secrets out of logs, thrown messages, fixtures, and documentation. Request URLs can contain credentials; logging an entire URL or transport error may expose them. Prefer safe operation names, request identifiers, status codes, and redacted context.

Decide which diagnostic details can cross a boundary. Internal causes may help operators but may not belong in a response shown to an end user.

Keep these checks proportional to the actual trust boundary. An internal pure function does not need an authentication system. A privileged network action cannot rely on a type annotation or UI visibility as authorization.

## 17. Add portability and extension points only for supported needs

**Use runtime adapters when** the project actually supports environments with different filesystem, networking, streaming, or module behavior. Keep the shared contract small and the runtime-specific implementation at the edge.

An adapter should normalize differences between environments and delegate shared behavior to the application. Prefer importing the appropriate implementation through the project's build or module mechanism over scattering environment checks across the codebase.

Preserve the common semantic contract: result values, errors, cancellation, ownership, and completion must mean the same thing on each supported path. Matching method names alone is insufficient.

Verify adapters against the real framework or runtime shape. An integration can compile while mishandling a response, callback, body reader, or stream at runtime.

Skip multi-runtime packaging when deployment targets one runtime. Do not introduce shims, conditional exports, or a compatibility matrix for platforms the project does not claim to support.

**Use an extension point when** multiple real behaviors must vary independently of stable core behavior. A callback, injected function, or small structural interface often suffices. A plugin registry or inheritance hierarchy needs a stronger reason.

Specify extension ordering, supported inputs, return values, errors, and any short-circuit behavior. Preserve invariants that extensions must not bypass. Restrict late registration only when changing the configuration during execution would actually be unsafe or ineffective.

Keep compatibility promises deliberate. If a contract changes, update affected callers, tests, examples, and adapters together. Deprecate or bridge old behavior only where existing consumers need a transition.

## 18. Optimize work that matters

Start with a clear correct implementation. Look for expensive repeated work, avoidable I/O, unbounded allocation, or a demonstrated hot path before introducing optimization machinery.

Useful opportunities include compiling a reused predicate once, normalizing configuration once, sharing one pending initialization, avoiding a state read when no state is used, or streaming a large payload.

Each optimization must preserve semantics. Caching a result can make it stale. Reusing an object can expose shared mutation. Skipping a write can change durability. Performing work in parallel can change order and partial failure behavior.

Scope caches to the lifetime that needs them and consider key growth. A module-level map with an unlimited set of user-derived keys can grow indefinitely even when each individual lookup is cheap.

Measure when the cost or improvement is uncertain. Include memory and complexity in the tradeoff. A cheaper operation that makes common changes difficult may not be a useful optimization.

Avoid building a performance subsystem for a short script or tiny fixed workload. The useful lesson is to eliminate relevant waste, not to maximize the number of optimization techniques used.

## 19. Document the behavior a caller cannot safely guess

Place documentation close to the contract when callers need it while coding. Use project documentation for setup, broader flow, cross-component ownership, and operational decisions.

For a non-obvious operation, explain the parts that matter:

- What it does and the assumptions it requires.
- What its arguments and options mean, including units and defaults.
- What it returns and when it completes.
- Whether it mutates input, performs I/O, or shares state.
- How errors, timeout, cancellation, or partial completion behave.
- A small realistic example when usage is otherwise unclear.

Simple private helpers do not need a template full of empty sections. Documentation should add information rather than repeat the signature.

Write comments for reasoning: why an order matters, why a seemingly simpler approach fails, which platform constraint requires a workaround, or what invariant justifies a cast. Delete comments made stale by your change.

Document surprising boundaries precisely. "Shallow copy," "stops accepting new work," and "loads on first access" communicate useful guarantees. Broad claims such as "safe," "immutable," or "graceful" need concrete meaning.

Keep examples aligned with actual behavior. A convenience function's example should demonstrate its benefit without concealing prerequisites. Do not let copied comments or test descriptions retain names and claims from a different operation.

Record current behavior in its owning reference. Keep unresolved work where the project tracks it. Avoid duplicate documents that can disagree about the same contract.

## 20. Test the promises the implementation makes

Choose tests based on the behavior and risk of the change. A regression needs a case that would fail with the bug present. A contract change needs checks at affected boundaries. A wording-only edit usually needs review, not new runtime tests.

Prefer observable behavior over private structure. Assert a returned value, stored result, emitted payload, state transition, thrown category, or interaction that forms part of the contract.

Verify important non-events too: no duplicate request, no storage read for unused lazy state, no write after a failed operation when that is the policy, no second response, no downstream call after a deliberate short-circuit, and no reuse of a consumed input.

Select relevant cases from this table; do not generate every row for every function:

| Contract | Cases worth considering |
| --- | --- |
| Defaults | Omitted value, explicit override, valid zero or `false`, invalid explicit value |
| Optional data | Missing, empty, present, wrong external shape |
| Transformation | Representative input, boundaries, stable order, caller input ownership |
| Composition | Execution order, short-circuit, continuation misuse, scoped failure |
| State | Fresh owners, repeated access, replacement during a pending read, key isolation |
| Lifecycle | Concurrent initialization, failure, cancellation, stop and completion behavior |
| Persistence | Missing value, deletion, failed write, conflicting updates, migration order |
| Retry | Qualifying and permanent errors, attempt limit, cancellation during delay, uncertain outcome |
| Serialization | Exact fields or bytes, encoding, stream failure, repeated consumption |
| Integration | Real request and response shapes, credentials, status handling, supported runtime |

Use deterministic controls for nondeterministic behavior. Fake time for expiration and delays. Use controlled promises for races. Fix randomness only when a stable generated identifier or boundary is necessary to inspect output.

Restore stubs, global state, listeners, clocks, and temporary resources reliably, including when an assertion fails. Prefer scoped cleanup or `finally`. Tests should not depend on execution order or leak state into neighboring tests.

Keep fixtures small and relevant. Use realistic boundary shapes where integration matters. A mock that accepts anything cannot prove that a real dependency accepts the call.

Use snapshots when reviewing the complete output is valuable, such as an exact serialized payload. Do not replace targeted assertions with large snapshots of incidental structure. Inspect snapshot changes rather than approving them automatically.

When static typing is a substantial part of the contract, test it separately from runtime behavior. Include valid inference, expected narrowing, and rejected invalid calls. A compile-time check cannot prove runtime validation, and a runtime assertion cannot prove a type relationship.

Test representative interactions between optional features. Lazy loading with replacement, expiration with migration, or timeout with a late response may reveal more than another isolated happy-path case.

Use integration or consumer checks when compatibility depends on another component. Do not create broad end-to-end infrastructure for a small isolated change whose meaningful behavior is already covered.

## 21. Keep verification and delivery reproducible

Use the project's established formatter, compiler, tests, and build commands. Run them from the correct project directory. Follow explicit restrictions on tools and commands.

Make checks easy to reproduce. Prefer checked-in commands and configuration over undocumented local steps. Keep dependency updates and unrelated formatting separate unless the task requires them.

When the project produces generated code, transformed modules, bundles, or packages, verify the artifact that consumers actually use. A successful source typecheck does not establish that the emitted artifact imports, runs, or contains the right files.

Test each environment the project promises to support, using a relevant matrix or targeted checks. Add consumer compatibility checks where external usage is part of the contract. Avoid multiplying platforms and jobs without a supported need.

Use the same authoritative definitions for production and tests where appropriate, while keeping assertions capable of detecting a broken implementation. A test that computes its expected result with the function under test proves little.

Run focused checks first and the required broader checks afterward. Once those pass, repeat or broaden testing when new changes, failures, or unresolved concerns justify it.

Review the final diff. Remove accidental changes, stale imports, obsolete helpers introduced by your work, and unrelated formatting. Confirm that every change serves the request.

Report the resulting behavior, what was checked, and material limitations. Distinguish a check that passed from one that was skipped or could not run. Do not describe a build, merge, or local success as a deployed result.

## 22. Choose the smallest useful form for the project

The same principles can lead to very different implementations:

| Situation | A proportionate implementation | Add more only when |
| --- | --- | --- |
| One-off file conversion | A parser, transformation, and writer in one script | Repeated use or additional formats need shared components |
| A screen that loads and edits a record | Clear loading states, owned draft state, predictable request handling | Several screens actually share behavior or conflicting requests need coordination |
| A small HTTP endpoint | Boundary validation, a direct operation, explicit response mapping | Multiple endpoints repeat rules or integrations need separation |
| A background worker | Defined completion, failure, and shutdown behavior | Throughput requires bounded concurrency or durable retry coordination |
| A data import | Explicit input schema, deterministic conversion, a write policy | Volume calls for streaming or partial failure requires recovery |
| A multi-runtime application | A stable shared contract with narrow platform implementations | The application supports those runtimes |

Do not retrofit every project into the most elaborate row. Reconsider a design when requirements change; do not prepay every possible future cost.

Before completing a task, the agent should be able to answer:

1. What concrete requirement did this change satisfy?
2. Which behavior had to remain unchanged, and how was that checked?
3. Are names and call sites understandable in this project's language?
4. Are state ownership, side effects, ordering, and failure behavior clear where they matter?
5. Does each added abstraction or option solve a present problem?
6. Would a simpler implementation preserve the same useful guarantees?
7. Are affected callers, tests, and documentation consistent?
8. Does the final report accurately describe the evidence and remaining limits?

**Success is a change whose complexity matches the problem. The number of patterns used is not a measure of quality.**
