# Login and password reset

## Sub-features
- Username/password login (`POST /api/user/login`); the server assigns each
  browser context a device id.
- First login with a temporary password forces a reset
  (`POST /api/user/reset`) before anything else.
- Token refresh (`POST /api/user/refresh`) on 401, once, then retry.
- Logout from the nav bar menu.

## How to get to it (user POV)
1. Open the app; signed out you land on `/auth/user/login`.
2. Fill **Username** and **Password**, press **Submit**.
3. Fresh instance (temporary password): you are sent to
   `/auth/user/reset-password`; fill **New Password** and **Confirm New
   Password**, press **Submit**. You land on `/files`.
4. Logout: nav bar menu, **Logout**.

## Driving it with Playwright
```ts
import {login, submitLogin, password, temporaryPassword} from './helpers';
await submitLogin(page, temporaryPassword);               // first run only
await expect(page).toHaveURL(/\/auth\/user\/reset-password/);
await page.getByLabel('New Password', {exact: true}).fill(password);
await page.getByLabel('Confirm New Password').fill(password);
await page.getByRole('button', {name: 'Submit'}).click();
await expect(page).toHaveURL(/\/files/);
await login(page);                                        // every later spec
```
Evidence: the URL change to `/files` and a screenshot of the file list.

## Gotchas
- `getByLabel('Password', {exact: true})`: without `exact` it also matches
  the reset form's fields.
- The reset happens once per server instance (`first-login.setup.ts`); every
  e2e spec depends on that project. A second reset with the temporary
  password fails.
- Credentials are the fake ones in `e2e/docker-compose.yml` and
  `helpers.ts`; tier 4 generates its own per run.
- `login()` also installs `trackAudio`; call it before the first navigation
  or audio assertions will see `null`.
