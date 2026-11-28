// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    // Files to lint
    files: ['**/*.ts', '**/*.tsx'],
    // Files to ignore
    ignores: [
      'node_modules/**',
      'dist/**',
      'coverage/**',
      '*.config.js',
      '*.config.ts',
    ],
  },
  // Base JS recommended rules
  js.configs.recommended,
  // TypeScript syntactic rules (no type-aware rules — compatible with TS 7.x)
  ...tseslint.configs.recommended,
  {
    rules: {
      // Disallow any — use type narrowing or Zod guards instead
      '@typescript-eslint/no-explicit-any': 'error',
      // Disallow non-null assertions — use optional chaining
      '@typescript-eslint/no-non-null-assertion': 'warn',
      // Require explicit return types on public functions
      '@typescript-eslint/explicit-function-return-type': 'off',
      // No unused variables (errors, not warnings)
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // No console.log in production code (allow in server.ts via override)
      'no-console': ['warn', { allow: ['error', 'warn', 'info'] }],
      // Enforce === over ==
      'eqeqeq': ['error', 'always'],
    },
  },
  {
    // Relax rules in test files
    files: ['tests/**/*.ts', 'tests/**/*.tsx'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
      'no-console': 'off',
    },
  },
  {
    // Relax rules in server entry point (console.log is intentional)
    files: ['server.ts'],
    rules: {
      'no-console': 'off',
    },
  },
);
