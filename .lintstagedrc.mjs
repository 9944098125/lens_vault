const quote = (files) => files.map((file) => `"${file}"`).join(' ');

export default {
  'apps/frontend/**/*.{ts,tsx,js,jsx,mjs}': (files) => [
    `pnpm --filter @lensvault/frontend exec eslint --max-warnings=0 ${quote(files)}`,
    `pnpm exec prettier --check ${quote(files)}`,
  ],
  'apps/backend/**/*.{ts,js,mjs}': (files) => [
    `pnpm --filter @lensvault/backend exec eslint --max-warnings=0 ${quote(files)}`,
    `pnpm exec prettier --check ${quote(files)}`,
  ],
  'packages/shared/**/*.{ts,js,mjs}': (files) => [
    `pnpm --filter @lensvault/shared exec eslint --max-warnings=0 ${quote(files)}`,
    `pnpm exec prettier --check ${quote(files)}`,
  ],
  '*.{js,mjs,cjs}': (files) => [
    `pnpm exec eslint --max-warnings=0 ${quote(files)}`,
    `pnpm exec prettier --check ${quote(files)}`,
  ],
  '**/*.{json,md,css,yaml,yml}': (files) => [`pnpm exec prettier --check ${quote(files)}`],
};
