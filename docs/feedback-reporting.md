# Issue reporting deployment

Reports are written through `/api/report-issue` to a private Supabase table. Before using the feature publicly, apply `supabase/migrations/20261226_feedback_reports.sql` in a staging project and verify its grants, row-level security and concurrent rate limits. Deploy the migration and the API together; without it, submissions fail with an error and direct visitors to the support email. The standalone static server does not run API handlers.

The API accepts guest and signed-in reports. It verifies any supplied session, restricts the context and stores only the pathname, not query strings or fragments. The database function enforces a rolling 10-minute limit of 100 reports overall, 30 shared across anonymous visitors and five per authenticated user. The anonymous bucket is shared, so an attacker could temporarily prevent other anonymous submissions. Apply an appropriate trusted edge-level per-client limit and monitoring before unrestricted launch.

The paper and question reference is supplied by the browser and is useful for triage, but must not be treated as a verified claim about the issue. Unpublished PDF drafts do not yet have a paper ID, so their reports contain the question number and source only.

Reports are available to the project operator through the Supabase dashboard or another authorized administrative workflow. There is no admin page or automatic email notification in this implementation. Decide on retention and deletion procedures for reports and test them before production. No notification service or sender has been configured.
