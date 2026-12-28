import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/', 'src/ui/vendor/', 'node_modules/'] },
  js.configs.recommended,
  {
    rules: {
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-shadow': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-var': 'error',
      'object-shorthand': 'error',
      'one-var': ['error', 'never'],
      'prefer-const': ['error', { destructuring: 'all' }],
    },
  },
  {
    files: ['src/*.js', 'scripts/*.js', 'test/**/*.js'],
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
  },
  { files: ['test/*.mjs'], languageOptions: { globals: globals.node } },
  {
    files: ['src/ui/*.js'],
    languageOptions: { globals: { ...globals.browser, ...globals.worker, ro: 'readonly' } },
  },
];
