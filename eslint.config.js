import js from '@eslint/js';
import astro from 'eslint-plugin-astro';
import tseslint from 'typescript-eslint';

const TS_FILES = ['**/*.ts', '**/*.mts', '**/*.cts'];
// Astro frontmatter is TypeScript parsed by astro-eslint-parser, so the TS rules
// apply to `.astro` files too; the plugin's flat config (spread last) supplies the parser.
const TS_OR_ASTRO_FILES = [...TS_FILES, '**/*.astro'];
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
  ...tseslint.configs.recommended.map((config) => ({ ...config, files: TS_OR_ASTRO_FILES })),
  {
    files: TS_OR_ASTRO_FILES,
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
    },
  },
  ...astro.configs['flat/recommended'],
];
