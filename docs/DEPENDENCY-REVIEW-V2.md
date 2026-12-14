# Dependency review, 14 December 2026

The candidate inventory uses npm, Composer, uv, NuGet and Cargo locks, Go module requirements and the resolved Maven tree. OSV batch queries covered 1,665 distinct ecosystem, package and version combinations after the Rust update.

| CLI | Express | NestJS | Go | ASP.NET Core | FastAPI | Spring Boot | Laravel | Rust |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 40 | 511 | 494 | 61 | 126 | 94 | 265 | 131 | 348 |

The initial 1,660 combinations included two maintenance notices. Moving `object_store` from 0.14.2 to 0.14.3 removed [humantime](https://rustsec.org/advisories/RUSTSEC-2026-0542.html). The updated inventory still matches [chrono 0.4.46](https://rustsec.org/advisories/RUSTSEC-2026-0543.html). The advisory lists no patched release. The dependency remains in the 24 of 40 Rust lock profiles that include object storage. The other 16 omit it.

Before release, check upstream storage dependencies, refresh the affected lock profiles and repeat the scan. Avoid forcing an incompatible replacement. Package matching does not establish exploitability or inspect running services, OS images or unpublished advisories.

## 2.0.0 review

On 14 December 2026 the [upstream index](https://index.crates.io/ob/je/object_store) listed 0.14.3 as the latest object_store release. It requires chrono ^0.4.34 without a feature switch. RustSec classifies RUSTSEC-2026-0543 as informational and recommends jiff or time. Neither replaces the upstream API through a lockfile change. Keep the locked dependency for uploads, retain the advisory in audit output and review the next upstream release. No advisory suppression or forced fork was added.

Laravel now pins Predis 3.8.1 for [GHSA-wv76-v8xg-gx83](https://github.com/predis/predis/security/advisories/GHSA-wv76-v8xg-gx83). The inventory above predates this fix.
