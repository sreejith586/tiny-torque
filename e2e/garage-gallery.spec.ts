import { test, expect } from '@playwright/test';

// F-03b (MV-S11-06, D-124): My Garage opens in the gallery view — the AI-enhanced shot leads,
// the collector's upload is one tap away, grid and list are still there. Runs on the ?__visual=1
// fixture harness (never honoured in production, where the route just redirects to /login).

test('garage opens in the gallery view with the AI shot and an original toggle', async ({
  page,
}) => {
  const res = await page.goto('/garage?__visual=1');
  test.skip(!res || res.status() !== 200 || /\/login/.test(page.url()), 'harness is off here');

  const gallery = page.getByTestId('garage-gallery');
  await expect(gallery).toBeVisible();
  // the first fixture car has a render: the pill says so and the toggle swaps to the upload
  await expect(gallery.getByText('AI enhanced', { exact: true })).toBeVisible();
  await gallery.getByRole('button', { name: 'Show original' }).click();
  await expect(gallery.getByText('Original upload')).toBeVisible();
  await gallery.getByRole('button', { name: 'Show AI enhanced' }).click();
  await expect(gallery.getByText('AI enhanced', { exact: true })).toBeVisible();

  // moving along the shelf: the second car has no render, so it says "Your photo"
  await gallery.getByRole('button', { name: 'Next car' }).click();
  await expect(gallery.getByText('2 /')).toBeVisible();
  await expect(gallery.getByText('Your photo')).toBeVisible();

  // grid and list are still one tap away, and the card carries the AI badge
  await page.getByRole('button', { name: 'Switch to grid view' }).click();
  await expect(page.locator('.garage-grid .car-card').first()).toBeVisible();
  await expect(
    page.locator('.garage-grid').getByLabel('AI enhanced picture').first()
  ).toBeVisible();
  await page.getByRole('button', { name: 'Switch to list view' }).click();
  await expect(page.locator('.garage-list .car-card').first()).toBeVisible();
});

test('item page leads with the AI shot and offers the original and a redo', async ({ page }) => {
  const res = await page.goto('/garage/10000000-0000-4000-8000-000000000001?__visual=1');
  test.skip(!res || res.status() !== 200 || /\/login/.test(page.url()), 'harness is off here');

  await expect(page.getByText('AI enhanced', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Show this photo' }).first().click();
  await expect(page.getByText('Original upload')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Redo AI gallery shot' })).toBeVisible();
});
