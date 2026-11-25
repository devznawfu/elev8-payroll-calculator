import { expect, test } from '@playwright/test';
import ExcelJS from 'exceljs';
import fs from 'node:fs/promises';

async function onboardWithSample(
  page: import('@playwright/test').Page,
  password = 'elev8password',
) {
  await page.goto('/');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Confirm password').fill(password);
  await page.getByRole('switch', { name: /Load September 2026 sample/i }).click();
  await page.getByRole('button', { name: /Continue to Install Guide/i }).click();
  await page.getByRole('button', { name: /Open Payroll/i }).click();
  await expect(page.getByTestId('summary-grand-total')).toBeVisible({ timeout: 15000 });
}

test.describe('Elev8 SLS Payroll E2E (§11)', () => {
  test('1. Onboarding -> Sept 2026 fixture totals match ($15,059.43, $15,020.50, $30,079.93)', async ({
    page,
  }) => {
    await onboardWithSample(page);

    // Sept A grand total
    await expect(page.getByTestId('summary-grand-total')).toHaveText('$15,059.43');

    // Switch to Sept B
    await page.getByLabel('Next pay period').click();
    await expect(page.getByTestId('summary-grand-total')).toHaveText('$15,020.50');

    // Check Reports Month total
    await page.getByRole('button', { name: 'Reports' }).click();
    await expect(page.getByTestId('report-month-total')).toHaveText('$30,079.93');
  });

  test('2. Offline mode: cold reload, unlock, edit hours, and persist', async ({
    page,
    context,
  }) => {
    await onboardWithSample(page);
    // Give service worker time to precache
    await page.waitForTimeout(1000);

    await context.setOffline(true);
    await page.reload();

    // Unlock offline
    await page.getByLabel('Password').fill('elev8password');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await expect(page.getByTestId('summary-grand-total')).toHaveText('$15,059.43', {
      timeout: 15000,
    });

    // Double-click Taylor Kim (or click Edit Days) and add 1 hour on 2026-09-01 (C4) -> +$20.00 -> $15,079.43
    await page.getByText('Taylor Kim').first().dblclick();
    await page.getByLabel('2026-09-01 C4 hours').fill('1');
    await page.getByRole('button', { name: 'Save Hours' }).click();
    await expect(page.getByTestId('summary-grand-total')).toHaveText('$15,079.43');

    await context.setOffline(false);
  });

  test('3. Mobile viewport (iPhone 14): card layout renders with no horizontal overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await onboardWithSample(page);

    await expect(page.getByTestId('mobile-payroll-cards')).toBeVisible();
    await expect(page.getByTestId('payroll-grid-table')).toBeHidden();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  });

  test('4. Export Excel -> verify real formulas and exact totals via ExcelJS', async ({ page }) => {
    await onboardWithSample(page);

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Export Excel' }).click(),
    ]);

    const path = await download.path();
    expect(path).toBeTruthy();

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path!);
    const ws = wb.getWorksheet('2026-09-A')!;
    expect(ws).toBeDefined();

    // Verify totals row formula
    const totalsRow = ws.getRow(12);
    const totalPayVal = totalsRow.getCell(17).value as ExcelJS.CellFormulaValue;
    expect(totalPayVal.formula).toBe('ROUND(SUM(Q4:Q11),2)');

    // Verify Alex Rivera's row has formula & cached result $2,514.43
    const alexTotal = ws.getRow(4).getCell(17).value as ExcelJS.CellFormulaValue;
    expect(alexTotal.formula).toMatch(/^ROUND\(SUM\(/);
    expect(alexTotal.result).toBe(2514.43);
  });

  test('5. Encrypted Backup -> clear payroll data -> restore -> identical totals', async ({
    page,
  }) => {
    await onboardWithSample(page);
    await expect(page.getByTestId('summary-grand-total')).toHaveText('$15,059.43');

    // Go to Settings -> Backup & Data and save encrypted backup
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Backup & Data' }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Save Backup' }).click(),
    ]);
    const backupPath = await download.path();
    expect(backupPath).toBeTruthy();
    const backupContents = await fs.readFile(backupPath!, 'utf8');
    expect(backupContents).toContain('elev8-sls-payroll-backup');

    // Clear all payroll data via styled in-app confirmation modal
    await page.getByRole('button', { name: 'Clear All Data' }).click();
    await page
      .getByRole('dialog', { name: /Clear all payroll data/i })
      .getByRole('button', { name: 'Clear All Data' })
      .click();

    await page.getByRole('button', { name: 'Payroll' }).click();
    await expect(page.getByTestId('summary-grand-total')).toHaveText('$0.00');

    // Restore from backup
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Backup & Data' }).click();
    await page.getByTestId('restore-file-input').setInputFiles(backupPath!);
    await expect(page.getByText(/Restored cleanly/i)).toBeVisible({ timeout: 15000 });

    await page.getByRole('button', { name: 'Payroll' }).click();
    await expect(page.getByTestId('summary-grand-total')).toHaveText('$15,059.43');
  });
});
