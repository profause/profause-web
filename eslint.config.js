import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const TS_FILES = ['**/*.ts', '**/*.mts', '**/*.cts'];
const JS_FILES = ['**/*.js', '**/*.mjs', '**/*.cjs'];

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      'apps/functions/lib/**',
      '**/.astro/**',
      '**/.cache/**',
      '**/coverage/**',
      '**/*.astro',
    ],
  },
  {
    files: [...JS_FILES, ...TS_FILES],
    ...js.configs.recommended,
  },
  {
    // Node scripts and build files (astro.config.mjs, scripts/*.mjs).
    files: JS_FILES,
    languageOptions: {
      globals: {
        process: 'readonly',
        console: 'readonly',
        URL: 'readonly',
        __dirname: 'readonly',
      },
    },
  },
  ...tseslint.configs.recommended.map((config) => ({ ...config, files: TS_FILES })),
  {
    files: TS_FILES,
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
    },
  },
];
