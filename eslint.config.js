// @ts-check
// eslint.config.js — AirAlly ESLint flat config (ESLint 9+, typescript-eslint 8+)
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';

/** Files that may legitimately have console output (server-side only). */
const SERVER_GLOBS = ['server.ts', 'lib/**/*.ts'];

/** Files exempt from size/complexity warnings — tests, data, i18n. */
const WARN_EXEMPT_GLOBS = ['tests/**', 'data/**', 'src/i18n/**'];

export default tseslint.config(
  // ── Global ignores ────────────────────────────────────────────────────────
  {
    ignores: [
      'dist/**',
      'coverage/**',
      'node_modules/**',
      'public/**',
      '**/*.json',
    ],
  },

  // ── Base recommended rules ────────────────────────────────────────────────
  js.configs.recommended,
  ...tseslint.configs.recommended,

  // ── Main source: all TS/TSX files ─────────────────────────────────────────
  {
    files: ['**/*.ts', '**/*.tsx'],
    plugins: {
      'react-hooks': reactHooks,
      'jsx-a11y': jsxA11y,
    },
    rules: {
      // ── TypeScript strictness ─────────────────────────────────────────────
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/no-non-null-assertion': 'error',

      // ── General code quality ──────────────────────────────────────────────
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-empty': 'error',
      'prefer-const': 'error',

      // ── Console: allow warn/error/info everywhere; log is an error ────────
      'no-console': ['error', { allow: ['warn', 'error', 'info'] }],

      // ── React Hooks ───────────────────────────────────────────────────────
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',

      // ── Accessibility (jsx-a11y recommended) ─────────────────────────────
      ...jsxA11y.flatConfigs.recommended.rules,
      // Flex-row label cards nest text 3 elements deep (label > div > div > text)
      'jsx-a11y/label-has-associated-control': ['error', { depth: 4 }],

      // ── Size and complexity — WARN only (guide Group C, don't block CI) ──
      complexity: ['warn', { max: 12 }],
      'max-lines-per-function': [
        'warn',
        { max: 60, skipBlankLines: true, skipComments: true },
      ],
      'max-lines': [
        'warn',
        { max: 300, skipBlankLines: true, skipComments: true },
      ],
    },
  },

  // ── Server-side files: console.info allowed for structured startup logging ─
  {
    files: SERVER_GLOBS,
    rules: {
      'no-console': ['error', { allow: ['warn', 'error', 'info'] }],
    },
  },

  // ── Test / data / i18n files: relax rules not applicable in test context ──
  {
    files: WARN_EXEMPT_GLOBS,
    rules: {
      complexity: 'off',
      'max-lines-per-function': 'off',
      'max-lines': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
      'no-console': 'off',
    },
  },
);
