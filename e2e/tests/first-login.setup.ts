import {expect, test} from '@playwright/test';
import {password, submitLogin, temporaryPassword} from './helpers';

// A fresh instance has one user with a temporary password; the first login must reset it.
test('first login resets the temporary password', async ({page}) => {
  // Act
  await submitLogin(page, temporaryPassword);
  await expect(page).toHaveURL(/\/auth\/user\/reset-password/);
  await page.getByLabel('New Password', {exact: true}).fill(password);
  await page.getByLabel('Confirm New Password').fill(password);
  await page.getByRole('button', {name: 'Submit'}).click();

  // Assert
  await expect(page).toHaveURL(/\/files/);
});
