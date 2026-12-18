// This repository is public. This script looks for anything that must not be published and
// stops the push if it finds any. It runs from the pre-push hook and as `npm run check:public`.
//
// It checks two things:
//   1. Every tracked file, plus whatever is staged, for secrets, account identifiers, live
//      addresses, email addresses and private words.
//   2. Every commit that is not yet on the remote, for an author or committer address that is
//      not a no-reply address.
//
// What counts as private on one machine cannot be listed here without publishing it. Two local
// sources fill that gap, and neither is ever committed:
//   - The values of the environment variables named in SENSITIVE_ENV below, when they are set.
//   - A file `.private-terms` in the repository root: one word or phrase per line, matched
//     without regard to case. Lines starting with # are comments.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'

/** Environment variables whose values must never appear in a file. */
const SENSITIVE_ENV = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'SITE_PASSWORD']
const PRIVATE_TERMS_FILE = '.private-terms'
/** Addresses that are safe to publish. */
const SAFE_EMAIL = /(^|[.@])(noreply\.github\.com|example\.(com|org|net))$|^noreply@(anthropic|github)\.com$/i
const MAX_FILE_BYTES = 2_000_000
/** Files this check does not read: its own patterns, and lock files full of package hashes. */
const SKIP_FILES = new Set(['scripts/check-public.mjs', 'package-lock.json'])
const BINARY = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|pdf|zip|gz|mp4|webm)$/i

const RULES = [
  { name: 'private key', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'access token', pattern: /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9-]{10,})\b/ },
  { name: 'bearer token', pattern: /Bearer\s+[A-Za-z0-9._~+/-]{24,}/ },
  { name: 'account or database identifier (32 hex characters)', pattern: /\b[0-9a-f]{32}\b/i },
  { name: 'identifier (UUID)', pattern: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i },
  { name: 'live address', pattern: /\b[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev\b/i },
  { name: 'password or secret written in a file', pattern: /\b(SITE_PASSWORD|PASSWORD|SECRET|API_KEY|API_TOKEN)\b\s*[:=]\s*["'][^"'\s]{6,}["']/ },
  { name: 'model identifier', pattern: /\bclaude-(opus|sonnet|haiku|fable|mythos|instant|[0-9])[a-z0-9.-]*\b/i },
  { name: 'home folder path', pattern: /(\/home\/[a-z][a-z0-9_-]+\/|\/Users\/[A-Za-z][A-Za-z0-9._-]+\/|[A-Z]:\\Users\\[^\\\s]+\\)/ },
]
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
const lines = (text) => text.split('\n').filter(Boolean)

const problems = []
const report = (where, what) => problems.push(`${where}: ${what}`)

// Private values known only on this machine. They are never printed.
const localSecrets = SENSITIVE_ENV.map((name) => ({ name: `value of ${name}`, value: process.env[name] ?? '' })).filter((s) => s.value.length >= 6)
const privateTerms = existsSync(PRIVATE_TERMS_FILE)
  ? lines(readFileSync(PRIVATE_TERMS_FILE, 'utf8'))
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
  : []

function checkText(where, text) {
  const lower = text.toLowerCase()
  for (const s of localSecrets) if (text.includes(s.value)) report(where, `contains the ${s.name}`)
  privateTerms.forEach((term, i) => {
    if (lower.includes(term.toLowerCase())) report(where, `contains private term number ${i + 1} from ${PRIVATE_TERMS_FILE}`)
  })
  text.split('\n').forEach((line, i) => {
    for (const rule of RULES) if (rule.pattern.test(line)) report(`${where}:${i + 1}`, rule.name)
    for (const address of line.match(EMAIL) ?? []) {
      const domain = address.slice(address.indexOf('@') + 1)
      if (!SAFE_EMAIL.test(address) && !SAFE_EMAIL.test(domain)) report(`${where}:${i + 1}`, 'email address')
    }
  })
}

// 1. Files: everything tracked or staged, as it is on disk now.
const files = new Set([...lines(git('ls-files')), ...lines(git('diff', '--cached', '--name-only', '--diff-filter=ACMR'))])
for (const file of files) {
  if (SKIP_FILES.has(file) || BINARY.test(file) || !existsSync(file)) continue
  if (/(^|\/)(\.env(\..*)?|\.dev\.vars|wrangler\.remote\.jsonc|\.private-terms)$/.test(file)) {
    report(file, 'this file is local only and must not be committed')
    continue
  }
  if (statSync(file).size > MAX_FILE_BYTES) continue
  checkText(file, readFileSync(file, 'utf8'))
}

// 2. Commits not yet on any remote branch: who they say they are from, and what they say.
let unpublished = []
try {
  unpublished = lines(git('log', '--format=%H%x09%ae%x09%ce', 'HEAD', '--not', '--remotes'))
} catch {
  // No commits yet.
}
for (const row of unpublished) {
  const [hash, author, committer] = row.split('\t')
  for (const address of new Set([author, committer])) {
    if (!SAFE_EMAIL.test(address) && !SAFE_EMAIL.test(address.slice(address.indexOf('@') + 1))) report(`commit ${hash.slice(0, 8)}`, 'author or committer address is not a no-reply address')
  }
  // Trailer lines carry the address and name of a tool that helped write the commit, not private data.
  const message = git('log', '-1', '--format=%B', hash)
    .split('\n')
    .filter((l) => !/^(Co-Authored-By|Signed-off-by|[A-Za-z-]+-Session):/i.test(l))
    .join('\n')
  checkText(`commit ${hash.slice(0, 8)} message`, message)
}

if (problems.length) {
  console.error('\nThe public check found things that must not be published:\n')
  for (const p of [...new Set(problems)]) console.error('  ' + p)
  console.error('\nNothing was pushed. Remove them (and from the commits, if already committed), then try again.')
  process.exit(1)
}
console.log(`Public check passed: ${files.size} files, ${unpublished.length} unpublished commits, ${localSecrets.length} local secret values and ${privateTerms.length} private terms checked.`)
