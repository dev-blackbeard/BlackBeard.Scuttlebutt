# Scuttlebutt

A plumbing simulator for home water backup systems. Lay out the mains, a tank, a pump, valves, check valves and the taps in the house, then run it live and see where the water goes.

A scuttlebutt is the cask of fresh water a ship's crew drew from: a backup tank with a tap.

- What to build: [`SPEC.md`](SPEC.md)
- How it is being built: [`PLAN.md`](PLAN.md), [`DECISIONS.md`](DECISIONS.md)
- Where it stands: [`STATUS.md`](STATUS.md)

## Layout

```
src/shared/     config, the project document, parts, the sample project, the API contract
src/shared/sim/ the simulation engine (plain TypeScript, no screen code)
src/app/        the app (React)
worker/         the site password gate and the API (Hono on a Cloudflare Worker)
migrations/     the D1 database
scripts/        deploy, and the public check
tests/          unit/, sim/, api/, e2e/
```

Every tunable value (pipe sizes, default pressures, pump figures, speeds, the grid scale) is in `src/shared/config.ts`.

## Run it locally

Needs Node 22 or newer.

```bash
npm install
```

```bash
npm run migrate:local
```

```bash
npm run dev
```

Open the address Vite prints. The app, the API and a local D1 database run together in the Workers runtime. On localhost there is no site password.

## Tests

```bash
npm test
```

```bash
npm run typecheck
```

## This repository is public

Nothing that belongs to one person, one machine or one account goes into it: no passwords, tokens, account or database identifiers, live addresses, email addresses or private names.

`npm install` sets up git hooks that run a check before every commit and every push and refuse anything that looks like one of those. Run it by hand at any time:

```bash
npm run check:public
```

The check also reads two things that exist only on your machine and are never committed: the values of the Cloudflare and password environment variables if they are set, and a file `.private-terms` in the repository root with one private word or phrase per line.

## Deploy

Deploys are run by hand. With `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the environment (never in the repository):

```bash
npm run deploy
```

The script finds the D1 database by name (creating it the first time), applies migrations, builds, deploys, and then checks that the live site is locked without the site password. The database id goes into `wrangler.remote.jsonc`, which git ignores.

### The site password

One shared password, kept as the Worker secret `SITE_PASSWORD`. Until it is set, the site answers "not configured" to everyone. Set or change it with:

```bash
npx wrangler secret put SITE_PASSWORD -c wrangler.remote.jsonc
```

Make it long: the gate's code is public. Changing it signs everyone out.

## Licence

Apache 2.0. See [`LICENSE`](LICENSE).

The BlackBeard name and logo are not part of that licence. The logo lives in one file, [`src/shared/brand.ts`](src/shared/brand.ts); if you run your own copy of this app, put your own mark there.
