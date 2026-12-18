// Runs after `npm install`. Points git at the hooks kept in scripts/hooks, so every clone checks
// what it is about to publish (see scripts/check-public.mjs). Does nothing outside a git checkout.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'

if (existsSync('.git')) {
  try {
    execFileSync('git', ['config', 'core.hooksPath', 'scripts/hooks'], { stdio: 'ignore' })
  } catch {
    console.warn('Could not install the git hooks. Run `npm run check:public` by hand before every push.')
  }
}
