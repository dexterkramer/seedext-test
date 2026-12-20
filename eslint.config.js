import js from '@eslint/js';
import ts from 'typescript-eslint';

export default [
  { ignores: ['**/dist/**', 'coverage/**', 'seedext-exercice-data/**'] },
  js.configs.recommended,
  ...ts.configs.recommended,
];
