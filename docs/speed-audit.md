# Speed audit

Source review of the speed suggestions in both sets of screenshots. Findings about deployed CDN, compression, connection limits and query performance require production verification; this review did not access hosting dashboards or run production load tests.

| Suggestion | Finding and action |
| --- | --- |
| Redis caching | Existing browser, in-memory and Supabase caches already cover several paths. No measured need for an additional Redis service; defer until profiling identifies a bottleneck and an invalidation plan. |
| Debounce search | PYQ and mistakes searches filter local data rather than sending a request on every keystroke. The PYQ list is now sorted once, filtering is memoized, and local attempt history is parsed once per page render rather than once per card; keep immediate search feedback unless profiling shows slow filtering. |
| Lazy-load images | Question, option and solution images in long result views already use lazy loading; the current exam question intentionally loads eagerly. Added lazy loading to PDF draft question and option images. |
| Convert images to WebP | The public assets examined contain 5,770 WebP images and 134 JSON files. PDF uploads and generated images are user data and should not be converted blindly. |
| Paginate API results | Paper bank and mistakes views paginate locally. Cloud attempts and custom tests currently cap queries at 100 and 50, without a next-page flow. Fixing this needs coordinated UI, ordering and history semantics; do not silently change the limits. |
| N+1 queries | No specific N+1 issue was established in the inspected request paths. Use production query logs and representative profiles before changing queries. |
| Brotli compression | Verify production response headers and hosting settings. The standalone Node static server does not configure compression; adding it without knowing deployment and cache behavior may duplicate platform compression. |
| CDN | The app supports a configured PYQ CDN and includes Vercel configuration. Verify actual asset delivery, cache headers and invalidation on the live host. |
| Database indexes | Existing schema indexes cover user/time access for attempts, custom tests, mistakes and notebooks. Check actual query plans before adding indexes, which also increase write cost. |
| Split code by page | Implemented route-level lazy loading, a loading state and a recoverable page error screen. The landing page remains eager. Measure the production build and real network conditions. |
| Connection pooling | Database access is via Supabase APIs in inspected client/server code. Check provider connection and pool limits with hosting access; do not introduce a separate pool without evidence. |
| Browser caching | Static PYQ chunks use browser caching; hosted paper and solution JSON revalidate and are cached in memory after load. Preserve revalidation because these unversioned paths can change. Verify host cache headers before changing them. |
| Parallel API calls | Some independent paper and solution requests already run in parallel. AI extraction batches and model fallbacks have ordering and provider-cost implications; measure before parallelizing further. |
| Virtual scrolling | The paper bank and mistakes views already paginate. Defer virtualization unless profiling large lists shows a problem; variable-height questions and keyboard navigation need careful handling. |
| Prevent duplicate requests | Profile and benchmark requests had some in-flight deduplication. Added it for concurrent hosted paper and solution reads, with retry after failure. Benchmark deduplication now distinguishes all request inputs. |

The changes were chosen to avoid new services, changes to exam submission, and unversioned long-lived caching. They should still be checked on a deployed build, including slow networks and a deployment while an older browser tab remains open.

Local Vite build comparison: the entry JavaScript went from about 400 kB gzipped before route splitting to about 139 kB gzipped afterward. The removed bytes are loaded as separate chunks when their pages are visited; this is a bundle-size comparison, not a measured page-load time.
