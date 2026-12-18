# Working in this repository

Read [`SPEC.md`](SPEC.md) for what is being built and [`PLAN.md`](PLAN.md) for who owns which files.

## This repository is public

Everything committed here is published. Before every commit and every push:

- No passwords, tokens or keys. Secrets are Worker secrets or live in ignored local files.
- No account identifiers, database ids or live addresses. `scripts/deploy.mjs` looks them up at deploy time.
- No personal data: no real names, email addresses, phone numbers, street addresses or home folder paths. Sample data uses made-up names and `example.com`.
- No names or details of other projects, private repositories or internal tools.
- No model identifiers in code, comments, documents, commit messages or pull requests.
- No session links or conversation text in files.

`npm install` sets up git hooks that run `scripts/check-public.mjs` before every commit and push. Never skip the hooks (`--no-verify`), and never weaken the check to get something through: fix the thing it found. If something private has already been committed, stop and say so; do not push.

## Commands

- `npm run dev`: the app, the API and a local database together.
- `npm run migrate:local`: apply migrations to the local database.
- `npm run typecheck` and `npm test`: both must pass before work is handed over.
- `npm run check:public`: the public check, by hand.
- `npm run deploy`: only when asked to deploy.

## Conventions

- Tunable values go in `src/shared/config.ts`, not in the code that uses them.
- `src/shared/` has no screen code and no Worker code; both sides import it.
- `src/shared/sim/` is plain TypeScript: no DOM, no timers, no randomness, no clock. The same inputs give the same outputs.
- The contract files listed in `PLAN.md` change only when the work cannot be done otherwise, and the change is named in the hand-over note.
- Each feature keeps its styles in its own CSS file and uses the colour and spacing tokens at the top of `src/app/app.css`.
- Every control a person can use carries a `data-control-id`, so a browser test can find it.
- Comments say why, in plain words. Words on screen are plain too: short sentences, no jargon.
- Units are metric: metres, litres, L/min, kPa. A variable that holds a measure carries its unit in its name (`lengthM`, `flowLMin`, `pressureKPa`).
- Anything with a screen is looked at running in a browser before it is called done.
