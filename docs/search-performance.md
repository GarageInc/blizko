# Search benchmark

Run `node --experimental-strip-types scripts/benchmark-search.ts` (Node 24+).
`BENCH_SIZES=1000,10000` and `BENCH_SAMPLES=30` are the defaults. The script creates only an in-memory database, applies every production migration, inserts deterministic synthetic profiles with 0–5 completed tasks/reviews per profile, and calls the actual guest API. It never contacts or changes the hosted service. Each measured scenario has five warm-up requests, then reports p50, p95 and maximum response time, including serialization.

17 November 2026 reference run: Node v26.7.0, macOS arm64, Apple M3 Max. These are warm, sequential, in-process SQLite results, **not VPS throughput, network latency or Cloudflare D1 measurements**. No latency guarantee is inferred.

| Profiles | Query | First page p95 | Next page p95 |
|---|---|---:|---:|
| 1,000 | National ranking | 3.09 ms | 7.26 ms |
| 1,000 | Map viewport | 0.51 ms | 0.50 ms |
| 1,000 | Category within 10 km | 0.31 ms | 0.34 ms |
| 10,000 | National ranking | 29.33 ms | 76.01 ms |
| 10,000 | Map viewport | 14.31 ms | 30.13 ms |
| 10,000 | Category within 10 km | 3.20 ms | 3.56 ms |

Pages contain at most 40 anonymous profiles. Cursor ranking recalculates live aggregates and gets more expensive across a large national candidate set. Viewport/category/radius filters reduce work before ranking. After selecting a VPS, repeat with its disk-backed database and representative history, then measure concurrent HTTP traffic. If national-query p95 or DB CPU is unacceptable, measure an aggregate review/completion table maintained transactionally before introducing a separate search service. Current pagination does not promise a snapshot while ratings change.
