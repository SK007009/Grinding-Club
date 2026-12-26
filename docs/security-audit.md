# Security audit

Source-code review of the security suggestions in both screenshot sets. This is not a penetration test, a review of deployed secrets or settings, or proof that the live database matches the repository. The changes below are local until deployed.

## Immediate findings requiring further work

1. **Shared difficulty audits:** `api/audit-difficulty.js` accepts anonymous client-provided paper content and can call the AI provider and permanently write shared tags with the service key. Neither `isPyq` nor the paper content is verified against a trusted server-side source. Protect generation with an appropriate authorization policy, verify the actual paper and solutions server-side, and add a distributed limit. Existing shared tags may also need review. Restricting this endpoint without a replacement would change the existing student-facing flow, so this pass does not claim to have fixed it.
2. **AI request costs and PDF quota:** `api/fetch-p99.js` can make upstream calls without authentication or an app-level distributed limit, including on refresh. The PDF endpoint authenticates, but accepts client-supplied batch flags; non-final batches do not consume quota, and concurrent quota updates are not atomic. This pass corrects tier limits and expiry checks, but a durable server-side job/usage design and atomic database changes are still needed to preserve multi-batch imports while enforcing cost limits. Do not rely on the present quota as an abuse control.
3. **Server-side entitlements:** Some Pro feature checks occur in the browser while the SQL policies for cloud records primarily enforce row ownership. Verify the deployed policies and decide which paid features need server-enforced plan checks; RLS ownership alone does not enforce billing tiers.
4. **Billing webhook replay and compatibility:** Signature and event-id checks exist, but the timestamp is not included in the signed message. Event-id persistence mitigates duplicate processing; the timestamp window by itself is not protected against modification. Verify the actual provider's signing protocol and migrate the webhook and provider together before changing it. Also review the recovery path for failed event processing.

## Implemented in this pass

- Bounded JSON body handling for the AI endpoints covers both pre-parsed requests and streams, rejecting oversized requests before retaining an unbounded body. PDF image-size checks now run before decoding each image.
- PDF extraction now applies the same tier limits and expiration rules as the client and database quota function. Profile loading now includes the expiry fields used to determine the effective tier. This does not address the batch-accounting and concurrency gaps above.
- The standalone static server rejects paths outside its static directory, including similarly named sibling paths, and handles malformed URL encoding without crashing the process.
- Vercel and the standalone server set `nosniff`, frame protection, a referrer policy, and a limited CSP restricting objects, base URLs and framing. This is not a full script/network CSP.
- Checkout URLs must use HTTPS, except local loopback HTTP in development; the UI already handles an unavailable checkout URL. A production checkout URL configured with HTTP must be changed to HTTPS.

## Screenshot checklist

| Suggestion | Repository finding / next step |
| --- | --- |
| Argon2id password hashes | Supabase manages authentication; deployed provider hashing and configuration were not verified. Do not add a separate password store. |
| Keep API keys on server | AI and service-role keys are read by server code; frontend uses the public Supabase key. `.env` is ignored and not tracked in the current Git index. Verify deployed environment variables and whether any secrets were exposed in history; rotate if necessary. |
| Role-based access control | The schema protects billing fields and isolates users, but a complete admin/paid-role model and deployed settings were not established. See server-side entitlements above. |
| Prevent SQL injection | Inspected application paths use Supabase query methods; SQL functions are defined in the schema. Review deployed functions, grants and any dynamic SQL separately. |
| Rate limiting | No reliable distributed application-level limit was found. Provider errors and in-memory counters are not a replacement. Protect costly endpoints and authentication through an appropriate shared/edge mechanism. |
| Secure cookies | Supabase browser sessions are persisted by the client; actual deployed cookie and token settings were not verified. Moving to HttpOnly cookies is a separate architecture change that requires CSRF protections. |
| Two-factor authentication | No MFA enrollment, challenge or recovery flow found in the app. Verify Supabase capabilities and design account recovery before rollout. |
| Row-level security | Schema and audit migration enable RLS and define policies; the live database and cross-user access were not tested. Service-role requests bypass RLS. |
| Webhook signatures | HMAC verification and event-id deduplication are implemented and tested. Confirm provider compatibility and address the unsigned timestamp issue described above. |
| Dependency updates | Dependencies are locked. `npm audit --omit=dev` could not reach the npm registry in this environment, so vulnerability status is unknown. Run an audit with registry access, review findings and test upgrades. |
| CSRF | Assess based on the deployed authentication mechanism. The inspected PDF endpoint uses a bearer token; if state-changing endpoints use ambient cookies, add CSRF defenses. |
| CSP headers | A conservative baseline is added. A stronger script/connect/image policy needs testing against Supabase authentication, PDF.js, CDN assets, and checkout; introduce and observe a report-only policy first. |
| Server input validation | Limits and validation exist; bounded body handling was added. Full per-field validation and trusted-source verification for AI requests remain necessary. |
| Refresh token rotation | The client enables automatic refresh; deployed provider rotation and reuse settings were not verified. |
| Upload type and size | Browser intake checks PDF type and 15 MB size; the server receives JPEG page images and enforces page and data limits. Actual file parsing is performed by PDF.js in the browser. |
| Single-use reset links | Reset uses Supabase. Verify expiry and single-use behavior in the deployed provider and test with real email flows. |
| HTTPS everywhere | Checkout now rejects remote HTTP URLs. Verify HTTPS redirects, custom domains, HSTS and provider connections in production; these cannot be established from the repository alone. |

Before deployment, verify that the live `profiles` table has both `trial_ends_at` and `plan_expires_at`, as defined by the repository schema: profile loading and PDF extraction now query them. The baseline headers, checkout change and input limits require a production smoke test of sign-in, PDF upload, checkout, external links, and any intentional embedding. Validate SQL changes in a separate test project before applying them to production.
