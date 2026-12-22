import reactHooks from 'eslint-plugin-react-hooks'
import { defineConfig, globalIgnores } from 'eslint/config'
import tseslint from 'typescript-eslint'

// Mistakes the type checker cannot see, above all a hook that misses a dependency. Style is left alone.
export default defineConfig([
  globalIgnores(['dist', 'src-tauri', 'screenshots', '.superpowers', '.remember']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommended],
    plugins: { 'react-hooks': reactHooks },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      // Only the two rules every React app needs: the plugin's others are for the React Compiler, not used here.
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      // A mock names an argument it does not read, to have its type.
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  // The preview reads its settings from the address once, when it opens.
  { files: ['src/preview/**'], rules: { 'react-hooks/exhaustive-deps': 'off' } },
])
