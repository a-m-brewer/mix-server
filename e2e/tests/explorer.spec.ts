import {expect, test} from '@playwright/test';
import {fileRow, login, openFolder} from './helpers';

test('file explorer lists the fixture folders and files', async ({page}) => {
  // Arrange
  await login(page);
  await expect(fileRow(page, 'E2E Album')).toBeVisible();
  await expect(fileRow(page, 'E2E Singles')).toBeVisible();

  // Act
  await openFolder(page, 'E2E Album');

  // Assert
  await expect(fileRow(page, '01 Low Tone.mp3')).toBeVisible();
  await expect(fileRow(page, '02 Mid Tone.mp3')).toBeVisible();
  await expect(fileRow(page, '03 High Tone.mp3')).toBeVisible();
});
