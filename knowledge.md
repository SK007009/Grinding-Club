# Grinder's Club — Agent Steering Entrypoint

This repository follows **Spec-Driven Development (SDD)**. You MUST follow this protocol on every task.

## Mandatory Pre-Flight Reading
Before proposing or editing any code, read all files in `.specs/steering/`:
1. `.specs/steering/product.md` — Brand rules, UX boundaries, and core JEE Main domain intent.
2. `.specs/steering/rules.md` — Hard engineering, math, security, and testing invariants.
3. `.specs/steering/tech.md` — Exact stack, dependencies, API endpoints, and environment variables.
4. `.specs/steering/structure.md` — Active route-to-file map and known dead/duplicate files.

## Feature Spec Workflow (Strict Order)
All bug fixes and new features live in `.specs/<NN>-<feature-name>/` with three files:
1. `requirements.md` — EARS acceptance criteria (ground truth).
2. `design.md` — Gap audit against existing files, state machines, data contracts, and test plan.
3. `tasks.md` — Atomic, ordered checklist tied to exact files and Vitest tests.

## Execution Rules
- **Never edit app code** while generating `tech.md`, `structure.md`, `design.md`, or `tasks.md`.
- **Never create duplicate pages or components** for an existing route. Always inspect `.specs/steering/structure.md` and edit the mounted component in place.
- **One task at a time:** Execute only the specific task number requested by the user, run `npx vitest run` and `npm run build`, mark the task `[x]` in `tasks.md` only when both pass, and stop for review.
- **Update steering docs:** Whenever a task adds/removes a route, API endpoint, env var, or DB table, update `.specs/steering/structure.md` or `tech.md` in the same task.