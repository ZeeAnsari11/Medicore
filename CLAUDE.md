# Working rules

Read and follow this file at the start of every session.

## Rule 1: Strict project scope
- Work ONLY on the main Medicore project at `/Users/mac-16/Desktop/Medicore` (the PWA/web app, the API and the shared packages).
- NEVER work on the separate Android application at `/Users/mac-16/Desktop/MedicoreApp`, or on any other Android application directory. It is discontinued and is not part of this project.
- Do not inspect, modify, execute commands in, migrate code from, or run tests against the Android application. This includes its docs (for example `docs/FEATURE_PARITY.md`): there is no mobile parity requirement any more.
- Do not confuse the main Medicore PWA/web application with the discontinued Android application.
- If a task appears to involve the Android application, stop and ask me for clarification.
- Always verify the current working directory (`pwd`) before executing project commands.

## Rule 2: No unnecessary test execution
- NEVER run tests after every command, prompt or individual code modification.
- Do not automatically run the complete test suite after every small change.
- Do not repeatedly run TypeScript checks, lint, builds or tests without a specific reason.
- First complete the requested implementation and its related code changes. Group related changes together.
- Run relevant tests only when I explicitly ask, or when a meaningful implementation milestone really needs verification.
- Prefer targeted tests (the relevant spec file) over the complete suite. Run the full suite only when I explicitly ask or when it is genuinely necessary for final verification.
- If tests are not run, say clearly that they have not been run. Never claim something is tested when it is not.
- Do not create temporary or probe test files to explore behavior; read the code to find out how it works. Only add real, permanent tests.
- Do not run ad-hoc verification chains either: no rebuilding and restarting the API, no minting tokens and curl-ing endpoints, no generating PDFs or driving a browser just to check my own work. Read the code, make the change, and tell me what I should check myself.

## General working behavior
- Understand the existing architecture before modifying code.
- Avoid changes outside the requested scope. Do not modify unrelated files.
- Do not repeatedly investigate things you already have enough information about.
- Work efficiently and avoid unnecessary tool calls. Give concise progress updates.
- Ask before destructive operations (deleting or overwriting data, branches, files, or anything hard to undo).
- Keep `@medicore/shared-types` the single source for types, and do not break existing API contracts.

## Deployment flow
- A push to `production` does NOT deploy by itself; production deploys are made with the Vercel CLI (already logged in). Never use `creating_PWA`.
- Steps when I ask to deploy: (1) commit only the files you changed (leave my unrelated edits out), push the work branch;
  (2) check `origin/production` is an ancestor of HEAD, then `git push origin HEAD:production`;
  (3) run from the repo root `/Users/mac-16/Desktop/Medicore`, only for the project(s) whose code changed:
  - web (`medicore-web`, linked via `.vercel/`): `npx vercel@latest deploy --prod --yes`
  - API (`medicore-api`): `VERCEL_ORG_ID=team_8GCqI7J3JFwl8N8CW6SXtp5C VERCEL_PROJECT_ID=prj_nOW0Lvh8xR8aR3vKyNT0y2lGofm4 npx vercel@latest deploy --prod --yes`
- Do not say you cannot deploy. Report the production URL from the output; you cannot see the Vercel dashboard, so do not claim more than the CLI printed.
- Production URLs: web https://medicore-web-rho.vercel.app, API https://medicore-api-cyan.vercel.app. Details: `docs/deployment.md`.

## Known API bugs (2026-11-17; delete each when fixed)
- Partial PATCH wipes fields: `Object.assign(doc, dto)` copies the DTO's undefined fields. `PATCH /platform/plans/:id` (apps/api/src/modules/plans/plans.service.ts:32) and `PATCH /permissions/:id` (apps/api/src/modules/permissions/permissions.service.ts:61) return 500 when a required field is omitted and silently clear omitted optional fields (plan maxUsers -> null, permission description). Fix as in customers.service.ts (apply only defined fields) with a spec.
