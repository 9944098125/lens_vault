import nodeConfig from '@lensvault/eslint-config/node';

/** @type {import('eslint').Linter.Config[]} */
export default [
  ...nodeConfig,
  {
    ignores: ['apps/**', 'packages/**'],
  },
];
