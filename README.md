# Ace Studio

Eli Ace's in-house AI media studio: video (LTX-2.5 with synced audio, text or photo-to-video, 3–12 s),
images, music (ACE-Step), and storyboards. One-tap Sign in with Viktor, one shared studio.

Live: https://ace-studio-aiaceteam.viktor.space

## Stack
- React 19 + Vite + Tailwind v4 + shadcn/ui (`src/`)
- Convex backend (`convex/`) — jobs queue, file storage, private Hugging Face Space engines
- Bun for scripts

## Run locally
```bash
bun install
bunx convex dev          # needs a Convex deployment (CONVEX_DEPLOY_KEY in .env.local)
bun run dev
```
Backend env vars: `HF_TOKEN` (private HF Spaces), `VIKTOR_SPACES_API_URL` / `_PROJECT_NAME` /
`_PROJECT_SECRET` (image + prompt-coach tool gateway).

## GitHub Pages
The old static snapshot uses the production backend. The supported entrypoint
is the Space's one-tap Viktor sign-in, not a second anonymous UI. The Pages
cutover is separate; older static bundles cannot bypass backend membership
checks.

## Studio access
- Leave the edge gate public. Product auth uses only `viktor`, with no password signup.
- All Library/job/upload endpoints require a current server-issued membership lease.
- The membership action uses the current template's server-to-server check for
  every linked Viktor identity, including validated automation identities.
- Leases last at most six minutes and refresh every five minutes. A missing, denied, or
  expired lease refuses direct backend calls. Network errors never extend one.
- Existing shared owner, jobs, storyboards and file IDs are unchanged. No adoption
  or re-parenting is part of the login change.
- Shared-owner account deletion is unavailable.


## Verification
`bun test scripts/studio-access.test.ts` checks the backend boundary without GPU
use. `scripts/test-studio-login.ts` uses `runTest()` to verify preview sign-in,
anonymous refusals, and unchanged Library IDs, without rendering anything.

The platform intentionally refuses preview screenshot sessions on production.
Do not remove `preview_only_runner` or the deployment binding to work around
that limit. Production checks use real human Viktor OAuth and the admin-only
`studio:inventory` query via `run_app_function(environment="prod")`.
