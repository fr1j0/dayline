// Says which of CI's two Mac jobs the changed files call for, as GitHub job outputs:
// git diff --name-only --no-renames <base> <head> | node scripts/mac-checks.mjs
// A file that no rule names runs both, so a new kind of file is checked until someone says otherwise here.
import { readFileSync } from 'node:fs'

/** The first rule that matches a file decides. */
const RULES = [
  // Neither reads these: words, other workflows, the release's own scripts, and what only `npm test` or lint uses.
  [/\.md$|^docs\/|^\.changeset\/|^\.vscode\/|^packaging\/|^(LICENSE|NOTICE|\.gitignore|eslint\.config\.js|vitest\.config\.ts)$/, []],
  [/^\.github\/(?!workflows\/ci\.yml$)/, []],
  [/^scripts\/(check-update-key|render-cask|render-latest|sync-version)\.mjs$|^scripts\/smoke\.ts$/, []],
  [/^(src|scripts)\/.*\.test\.tsx?$|^src\/test-setup\.ts$/, []],
  [/^src-tauri\//, ['rust']],
  // The `check` job builds the front end, so the Rust job is not needed for that.
  [/^src\/|^scripts\/layout\/|^(index|preview)\.html$|^vite\.config\.ts$|^tsconfig(\.node)?\.json$/, ['layout']],
]
const JOBS = ['rust', 'layout']

const files = readFileSync(0, 'utf8').split('\n').filter(Boolean)
const needed = new Set(files.length === 0 ? JOBS : files.flatMap((file) => RULES.find(([rule]) => rule.test(file))?.[1] ?? JOBS))
for (const job of JOBS) console.log(`${job}=${needed.has(job)}`)
