import { test, expect } from '@playwright/test';

// The market / garage toolbars follow garage-log-147.html: icon filters beside the search field,
// not stacked full-width rows. Heights are asserted because the stacking is what regressed.
test('market toolbar: two rows, filters behind icons, one dropdown at a time', async ({ page }) => {
  await page.goto('/market?__visual=1');
  const search = page.getByRole('searchbox', { name: 'Search listings' });
  await expect(search).toBeVisible();
  const card = page.locator('main a[href*="/market/"]:not([href*="mine"])').first();
  const top = (await search.boundingBox())!.y;
  expect((await card.boundingBox())!.y - top).toBeLessThan(130);

  const location = page.getByRole('button', { name: 'Filter by location' });
  await location.click();
  await page.getByRole('button', { name: 'All countries' }).click();
  await expect(page.locator('.filter-dropdown')).toHaveCount(0);
  await expect(location).toHaveClass(/has-filter/);

  await page.getByRole('button', { name: 'Filter by seller type' }).click();
  const filters = page.getByRole('button', { name: 'Filter by brand and condition' });
  await filters.click();
  await expect(page.locator('.filter-dropdown')).toHaveCount(1);
  await page.getByRole('combobox', { name: 'Condition' }).selectOption('mint');
  await expect(filters).toHaveClass(/has-filter/);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(filters).not.toHaveClass(/has-filter/);
  await page.keyboard.press('Escape');
  await expect(page.locator('.filter-dropdown')).toHaveCount(0);
  await expect(filters).toBeFocused();

  await page.getByRole('button', { name: 'Switch to list view' }).click();
  await expect(page.getByRole('button', { name: 'Switch to grid view' })).toBeVisible();
});

test('garage opens at the top with the search bar in view, toolbar on one row', async ({
  page,
}) => {
  await page.goto('/garage?__visual=1');
  const search = page.getByRole('searchbox', { name: 'Search your garage' });
  await expect(search).toBeVisible();
  const toggle = page.getByRole('button', { name: 'Switch to grid view' });
  expect(Math.abs((await toggle.boundingBox())!.y - (await search.boundingBox())!.y)).toBeLessThan(
    4
  );
  await page.waitForTimeout(800); // the thumbnail strip's smooth scroll must not move the page
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});
