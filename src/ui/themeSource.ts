import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** For tests: the whole stylesheet as one text, theme.css with its own files in place of their imports. */
export const themeSource = () => readFileSync(join(__dirname, 'theme.css'), 'utf8')
  .replace(/@import '(\.\/theme\/[^']+)';/g, (_, file: string) => readFileSync(join(__dirname, file), 'utf8'))
