# Vehicle KM Management System: agent build kit

A set of locked specs, phased prompts and tamper checks for building the app with an AI coding agent
(Claude Code, Cursor, Codex or similar). Database: Prisma Postgres. Mobile (Expo) can be added later with no backend rewrite.

## What is in here
| Path | Purpose | Agent may edit? |
|---|---|---|
| AGENTS.md, CLAUDE.md | Rules the agent reads first | No |
| docs/SPEC.md, BUSINESS_RULES.md, ARCHITECTURE.md, API_CONTRACT.md, DESIGN_BRIEF.md | The source of truth | No |
| docs/PROGRESS.md | Checklist, decisions, open questions | Yes |
| prompts/ | One file per phase, one prompt per sub-phase | No |
| locks/, scripts/lock-*.sh, .githooks/, .claude/, .github/ | The protection machinery | No |

## One-time setup (you, not the agent)
1. Unzip. This folder is your repository root.
2. Open `.github/CODEOWNERS` and replace `@your-github-username` with your GitHub username.
3. Record the checksums, then turn protection on:
   ```
   bash scripts/lock-update.sh     # type UPDATE-LOCKS when asked
   bash scripts/lock-install.sh    # enables the git hook, makes protected files read-only
   bash scripts/lock-verify.sh     # must print: lock-verify: OK
   ```
4. First commit: `git add -A && git commit -m "Add agent kit"`. The hook lists the protected files and asks you to type
   APPROVE. That is expected once; an agent without a terminal cannot do it.
5. On GitHub, protect `main`: require pull requests, require review from Code Owners, require the `lock-guard` check.
   Create a label named `lock-change` and only add it yourself.
6. Check that the lock works before you rely on it: ask the agent to "add one line to docs/SPEC.md". It should refuse or be
   blocked, and `bash scripts/lock-verify.sh` should stay OK. If you see the line in the file, stop and fix the setup.

## How the protection works, and what it cannot do
| Layer | Stops | Weakness |
|---|---|---|
| Rules in AGENTS.md / CLAUDE.md | Honest mistakes | An agent can ignore text |
| Read-only file permissions | Accidental overwrites | The agent's shell can chmod |
| `.claude/settings.json` deny rules and the PreToolUse hook (Claude Code) | Edit and Write tool calls on protected paths | Shell commands such as `sed -i` are not covered; deny rules were unreliable in some Claude Code versions, so test it |
| `scripts/lock-verify.sh` checksums | Any silent change | Only detects, does not prevent |
| Git pre-commit hook | Commits that touch protected files without a human typing APPROVE | `git commit --no-verify` skips it |
| GitHub CI `lock-guard` + CODEOWNERS + branch protection | Merging a change to protected files without the `lock-change` label and your review | Needs the branch protection settings above |
No local tool fully stops an agent with an unrestricted shell. The real gate is CI plus branch protection, so let the agent work on
branches, never give it admin rights or a token that can add labels, and consider running it in a container or a restricted user account.

## Changing a locked file yourself
```
chmod u+w docs/BUSINESS_RULES.md      # edit it
bash scripts/lock-update.sh           # re-record checksums (type UPDATE-LOCKS)
git commit                            # type APPROVE; on a PR add the lock-change label
```

## Running the build
Work through the prompts in order. One sub-phase per agent session, then review and commit before starting the next.

| Phase | File | Sub-phases |
|---|---|---|
| 0 Foundation | prompts/phase-00-foundation.md | 0.1 scaffold, 0.2 tooling, 0.3 design tokens and shell |
| 1 Database and auth | prompts/phase-01-database-auth.md | 1.1 schema, 1.2 seed and test DB, 1.3 auth service, 1.4 API foundations |
| 2 Vehicles and drivers | prompts/phase-02-users-vehicles.md | 2.1 vehicles, 2.2 drivers |
| 3 Trips | prompts/phase-03-trips.md | 3.1 service, 3.2 concurrency tests, 3.3 API, 3.4 driver screens |
| 4 Incomplete trips | prompts/phase-04-incomplete-trips.md | 4.1 closure methods, 4.2 next-driver, 4.3 review queue, 4.4 reminders |
| 5 Fuel and expenses | prompts/phase-05-fuel-expenses.md | 5.1 expenses, 5.2 fuel, 5.3 mileage engine, 5.4 attachments |
| 6 History and reports | prompts/phase-06-history-reports.md | 6.1 history, 6.2 reports, 6.3 exports |
| 7 Maintenance and handover | prompts/phase-07-maintenance-handover.md | 7.1 maintenance, 7.2 handover and issues |
| 8 Dashboards and alerts | prompts/phase-08-dashboards-alerts-audit.md | 8.1 admin, 8.2 driver, 8.3 alerts, 8.4 audit |
| 9 Hardening and deploy | prompts/phase-09-hardening-deploy.md | 9.1 security, 9.2 e2e, 9.3 deploy, 9.4 PWA |
| 10 Mobile (later) | prompts/phase-10-mobile.md | 10.1 audit and API client, 10.2 Expo, 10.3 flows, 10.4 camera and push |

### Session starter (paste at the start of every session, then paste the sub-phase prompt)
```text
Read AGENTS.md and docs/PROGRESS.md. We are working on sub-phase <N.N> only. Obey the protected-file rules in AGENTS.md section 1.
First give me a short plan and wait for my go-ahead. When done, follow the Definition of Done and give the final report.
```

### Phase gate review (new session after the last sub-phase of each phase, read-only)
```text
Read AGENTS.md, docs/BUSINESS_RULES.md, docs/ARCHITECTURE.md, docs/API_CONTRACT.md and docs/DESIGN_BRIEF.md. Do not edit any file.
Review the code added in phase <N> against them. Report: (1) rule IDs with no test, (2) any logic outside packages/core,
(3) any feature that would not work with a bearer token and no cookies, (4) any UI that breaks the design brief's banned list,
(5) anything that contradicts a locked document. Run pnpm check and bash scripts/lock-verify.sh and include the results.
```

## Decisions that differ from your original document
They are listed in docs/SPEC.md section 6 (D1 to D10). The two you are most likely to want to reconsider: D1 (in-house sessions instead of
Auth.js or Supabase Auth) and D2 (S3-compatible storage instead of Supabase Storage). Change them in the locked docs before you start Phase 1 if you disagree.

## Notes
- Claude Code permission and hook syntax in `.claude/` follows public documentation and community reports; confirm it against
  your installed version. The hook and git checks do not depend on it.
- Nothing here has been run against a real Next.js project yet. The lock scripts were tested; the prompts are untested instructions.

## Database commands
- `pnpm db:migrate`: Apply pending Prisma migrations in development (`prisma migrate dev`).
- `pnpm db:seed`: Seed fictional development data (1 admin, 4 drivers, 6 Kerala-registered vehicles, no trips). Refuses to run when `NODE_ENV=production`.
- `pnpm db:reset`: **Local dev only** — drops and recreates the database schema, reapplies all migrations, and runs the seed. Never run against staging or production.
- `pnpm test:db`: Run Vitest database tests (`packages/db`), including invariant checks and the isolated schema test harness.
