# Hand-over: projects (step 2)

## Built

- **API** (`worker/api.ts`): every path in `src/shared/api.ts`. Documents go through `parseDoc` (a bad one is a 400 with its message). Limits from `CONFIG.limits` are enforced. A save carries `version`; a stale one gets a 409 with the stored project, and the check and the write are one statement. Names are trimmed and cannot be empty. `from: 'sample'` uses `sampleDoc()`, and the sample's name and description when none are given. Duplicate makes "Copy of ...". The list is newest change first, without documents.
- **The sample** is added the first time the list is asked for, once. `migrations/0002_sample_added.sql` adds a one-row table that remembers it. Making a project from the sample by hand also sets it. Deleting the sample keeps it gone until "Add the sample project".
- **API tests** (`tests/api/projects.test.ts`): real local database, real migrations, every path and refusal.
- **Projects page** (`src/app/pages/`): the table, row click opens the Setup tab, Create (blank or sample), Duplicate, Rename (name and description), Delete with a confirming dialog, "Add the sample project" when no project is named like the sample, plus empty, loading and error states.
- **Project screen** (`src/app/project/`): `useProject.ts` loads, saves, undoes and redoes. `history.ts` holds the pure undo stack and save queue (tests in `tests/unit/history.test.ts`).
  - Each `onChange` is one Undo step (up to `CONFIG.undoDepth`) and starts a save `CONFIG.autosaveDelayMs` later. One save at a time; the latest document wins.
  - Ctrl or Cmd + Z, Shift+Z, or Y. Ignored while typing in a field, and only on the Setup tab.
  - Status beside the name: Saved, Saving..., Not saved with the reason and Try again.
  - A 409 stops saving, says so, and offers "Load their version", which drops local unsaved changes.
  - Unsaved changes are sent when the tab is hidden, before the page unloads, and when leaving the screen (using `keepalive`).
  - Clicking the name renames it. Renames are saved at once and are not Undo steps.
- `src/app/api.ts`: a failed network call now becomes an `ApiError` with a plain message; added an optional `keepalive`.

## Not built / limits

- A save already in flight when the page closes is not retried, and a change made after it waits and may be lost if the page goes at that moment.
- Rename from the list sends the version it was loaded with; if the project was saved since, it retries once with the stored version (only the words change, never the drawing).
- The project's name is not Undo-able, by choice.
- The "too big" document limit is only checked in a test as far as the part-count limit; a valid document cannot easily reach 400 kB.

## Changed outside my files

Nothing in the contract files. `src/app/project/project.css` and `src/app/pages/projects.css` are new.

## See it working

`npm install`, `npm run migrate:local`, `npm run dev`, open the site. The sample is in the list. Create, rename, duplicate and delete from the table; open a project, switch tabs, reload. The Setup tab is still a placeholder, so saving, undo and the conflict message were driven in a browser with a temporary button (since removed) and are covered by the unit tests. `npm run typecheck` and `npm test` pass.
