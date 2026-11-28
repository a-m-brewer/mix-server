import {expect, test} from '@playwright/test';
import {addToQueue, expectPlaying, login, navigateTo, playFile, player} from './helpers';

test('a file added to the queue is shown on the queue page and plays next', async ({page}) => {
  // Arrange
  await login(page);
  const p = player(page);
  await playFile(page, 'E2E Album', '01 Low Tone.mp3');
  await expect(p.session).toContainText('01 Low Tone');

  // Act
  await addToQueue(page, '03 High Tone.mp3');
  await navigateTo(page, 'Queue');

  // Assert
  const userItem = page.locator('app-queue-page app-node-list-item')
    .filter({has: page.getByText('person_add')});
  await expect(userItem).toHaveCount(1);
  await expect(userItem).toContainText('03 High Tone');

  // Act
  await p.next.click();

  // Assert: the user's queue item plays before the folder's next file (02).
  await expect(p.session).toContainText('03 High Tone');
  await expectPlaying(page);
});
