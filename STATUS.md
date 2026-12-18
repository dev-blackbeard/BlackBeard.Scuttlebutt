# Status

| Step (see [`PLAN.md`](PLAN.md)) | State |
| --- | --- |
| 0. Skeleton | Done: build, Worker, site password gate, database migration, deploy script, shared contracts, app shell with the two tabs as placeholders |
| 1. Engine | Not started |
| 2. Projects | Not started |
| 3. Setup tab | Not started |
| 4. Test tab | Not started |
| 5. Sample tuned, browser test, deploy | Not started |

## What works today

- The site password gate, with tests.
- The app shell: header, a placeholder projects page, a project screen with the left tab panel and placeholder Setup and Test tabs.
- The shared model, each part's connection points, reading a document from outside, and the sample project as data, with tests.
- The public check on every commit and push.

## Known gaps

- Projects are not stored yet. The placeholder opens the sample in memory.
- Nothing is drawn yet and nothing is simulated yet.
