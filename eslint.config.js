import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['dist', 'artifacts', 'playwright-report', 'test-results', 'node_modules'],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      ecmaVersion: 2022,
      globals: {
        ...globals.browser,
        ...globals.node,
      },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'warn',
      '@typescript-eslint/restrict-template-expressions': [
        'error',
        { allowNumber: true, allowBoolean: true },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // Pure simulation layers MUST NOT import browser globals or presentation layers
    files: ['src/core/**/*.ts', 'src/physics/**/*.ts', 'src/systems/**/*.ts', 'src/entities/**/*.ts', 'src/analytics/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        'window',
        'document',
        'localStorage',
        'sessionStorage',
        'navigator',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'AudioContext',
        'MediaRecorder',
        'HTMLCanvasElement',
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: ['**/rendering/*', '**/audio/*', '**/recording/*', '**/studio/*', '**/app/*'],
        },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message: 'Use the deterministic seeded PRNG instead of Math.random() in pure simulation.',
        },
        {
          object: 'Date',
          property: 'now',
          message: 'Do not use wall-clock Date.now() inside pure simulation.',
        },
        {
          object: 'performance',
          property: 'now',
          message: 'Do not use performance.now() inside pure simulation.',
        },
      ],
    },
  }
);
