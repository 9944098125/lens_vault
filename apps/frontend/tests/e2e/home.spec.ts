import { expect, test } from '@playwright/test';

test.describe('LensVault Web Foundation & Protected Routes', () => {
  test('home page renders LensVault positioning and auth CTAs', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'LensVault' })).toBeVisible();
    await expect(
      page.getByText('Your documents. Your answers. Always grounded.', { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: /create account/i })).toBeVisible();
  });

  test('unauthenticated visitor accessing /dashboard is redirected to /login', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);
    await expect(page.getByRole('heading', { name: /welcome back/i })).toBeVisible();
  });
});
