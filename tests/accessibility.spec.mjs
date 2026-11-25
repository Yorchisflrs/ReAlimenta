import { test, expect } from '@playwright/test';

test('Accesibilidad básica: saltar al contenido con teclado y respetar movimiento reducido', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.locator('.skip-link')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused();
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe('auto');
  const focus = await page.locator('#main-content').evaluate(element => getComputedStyle(element).outlineStyle);
  expect(focus).not.toBe('none');
});

test('Legibilidad: ayudas y campos del donante legibles a 360 px, sin desbordamiento', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/login.html');
  await page.locator('[data-demo-account="donante"]').click();
  await page.locator('#login-form button[type="submit"]').click();
  await expect(page).toHaveURL(/donante\.html/);
  await expect(page.locator('[data-account-name]')).not.toHaveText(/Cargando|^$/);
  await page.locator('[data-sidebar-open]').click();
  await page.locator('.sidebar-nav [data-view="nueva-donacion"]').click();
  await expect(page.locator('#donation-form')).toBeVisible();
  const hints = page.locator('#donation-form .field-hint');
  expect(await hints.count()).toBeGreaterThan(0);
  const sizes = await hints.evaluateAll(elements => elements.map(element => parseFloat(getComputedStyle(element).fontSize)));
  expect(sizes.every(size => size >= 14)).toBe(true);
  const control = page.locator('#donation-form [name="alimento"]');
  await control.focus();
  const style = await control.evaluate(element => {
    const value = getComputedStyle(element);
    return { font: parseFloat(value.fontSize), outline: value.outlineStyle, outlineWidth: parseFloat(value.outlineWidth) };
  });
  expect(style.font).toBeGreaterThanOrEqual(16);
  expect(style.outline).not.toBe('none');
  expect(style.outlineWidth).toBeGreaterThanOrEqual(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
