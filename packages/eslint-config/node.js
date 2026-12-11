import globals from 'globals';
import { baseConfig } from './base.js';

/**
 * ESLint flat configuration for Node.js TypeScript packages and backend services.
 * @type {import('eslint').Linter.Config[]}
 */
export const nodeConfig = [
  ...baseConfig,
  {
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
];

export default nodeConfig;
