import { chromium, request } from '/app/src/frontend/node_modules/playwright/index.mjs';
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const artifacts = '/capture/artifacts';
const api = await request.newContext({baseURL: 'http://127.0.0.1:28659/api/'});
const password = 'Synthetic-only123!';
const title = 'Frontend Engineer';
const org = 'CareerConnect Labs';
const events = `${artifacts}/native-dialog-events.jsonl`;

async function json(response, expected) {
  if (expected && response.status() !== expected) throw Error(`${response.status()} ${await response.text()}`);
  if (!response.ok()) throw Error(`${response.url()}: ${response.status()} ${await response.text()}`);
  return response.json();
}

async function user(recruiter = false) {
  const email_address = `synthetic-${randomUUID()}@example.com`;
  const data = {email_address, password, is_recruiter: recruiter};
  await json(await api.post('auth/register', {data}));
  const {access_token} = await json(await api.post('auth/login', {data}));
  return {email_address, headers: {Authorization: `Bearer ${access_token}`}};
}

async function fixture(flow) {
  const recruiter = await user(true);
  const job = await json(await api.post('jobs', {
    headers: recruiter.headers,
    data: { title, company_name: org, description: 'Build accessible web applications.',
      location: 'Montreal, QC', category: 'Software Engineering', job_type: 'Permanent',
      job_schedule: 'Full-time', salary_min: 70000, salary_max: 90000,
      min_hours_per_week: 35, max_hours_per_week: 40},
  }));
  if (flow.startsWith('withdraw')) {
    const candidate = await user();
    const resume = await json(await api.post('profiles/me/resumes', {headers: candidate.headers,
      multipart: {file: {name: 'synthetic-resume.pdf', mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF')}}}));
    await json(await api.post(`jobs/${job.id}/apply`, { headers: candidate.headers, data: {resume_id: resume.id}}));
    return candidate;
  }
  if (flow === 'reopen') await json(await api.delete(`jobs/${job.id}`, {headers: recruiter.headers}));
  return recruiter;
}

const label = (flow) => (flow.startsWith('withdraw') ? 'Withdraw' : flow === 'close' ? 'Close Job' : 'Reopen Job');
const nativeText = (flow) => ({
  withdraw: `Withdraw your application for "${title}"?`,
  close: `Close "${title}"?\n\nThe posting will become inactive, but its record and applications will be preserved.`,
  reopen: `Reopen "${title}"?\n\nThe posting will become active and visible to candidates again.`,
})[flow === 'withdraw-analytics' ? 'withdraw' : flow];

const size = process.argv[2];
const mobile = size === 'mobile';
if (!mobile && size !== 'desktop') throw Error('Specify desktop or mobile');
let browser;
try {
  for (const flow of ['withdraw', 'withdraw-analytics', 'close', 'reopen']) {
    const who = await fixture(flow);
    for (const [stage, port] of [['before', 28660], ['after', 28661]]) {
      const before = stage === 'before';
      browser = await chromium.launch({headless: false, args: [
        '--window-position=0,0', `--window-size=${mobile ? 390 : 1280},${mobile ? 956 : 930}`,
        '--no-first-run', '--hide-scrollbars', '--force-device-scale-factor=1',
        '--force-color-profile=srgb', '--no-default-browser-check',
      ]});
      const context = await browser.newContext({
        viewport: mobile ? {width: 390, height: 844} : {width: 1280, height: 800},
        isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1,
        baseURL: `http://127.0.0.1:${port}`, reducedMotion: 'reduce', colorScheme: 'light', locale: 'en-CA',
      });
      const page = await context.newPage();
      const session = await context.newCDPSession(page);
      const {windowId} = await session.send('Browser.getWindowForTarget');
      await session.send('Browser.setWindowBounds', {windowId, bounds: {left: 0, top: 0, width: mobile ? 390 : 1280, height: mobile ? 956 : 930}});
      const bounds = (await session.send('Browser.getWindowBounds', {windowId})).bounds;
      await page.bringToFront();
      await page.goto('/login');
      await page.getByLabel('Email', {exact: true}).fill(who.email_address);
      await page.getByLabel('Password', {exact: true}).fill(password);
      await page.getByRole('button', {name:'Log in', exact: true}).click();
      if (flow === 'withdraw-analytics') {
        await page.getByRole('button', {name: 'View analytics', exact: true}).click();
        await page.getByRole('heading', {name: 'Analytics', exact: true}).waitFor();
      }
      const trigger = page.getByRole('button', {name: label(flow), exact: true});
      await trigger.waitFor();
      await page.evaluate(() => document.fonts.ready);
      const viewport = await page.evaluate(() => ({width: innerWidth, height: innerHeight, fontLoaded: document.fonts.check('16px "Geist Variable"')}));
      assert.equal(viewport.width, mobile ? 390 : 1280);
      assert.equal(viewport.fontLoaded, true);
      await trigger.evaluate((el) => el.scrollIntoView({block: 'center'}));
      await trigger.focus();
      // Let Chromium paint the matching scrolled frame before the native prompt blocks script.
      await new Promise((resolve) => setTimeout(resolve, 650));
      const scrollY = await page.evaluate(() => window.scrollY);
      const prefix = `${size}-${flow}-${stage}`;
      const capture = () => execFileSync('xwd', ['-root', '-silent', '-out', `${artifacts}/${prefix}.xwd`]);
      if (before) {
        const pendingDialog = page.waitForEvent('dialog');
        // Do not await the click: the native dialog blocks the renderer until dismissed.
        const input = mobile ? trigger.tap() : trigger.press('Enter');
        const dialog = await pendingDialog;
        if (dialog.type() !== 'confirm' || dialog.message() !== nativeText(flow)) {
          await dialog.dismiss();
          throw Error(`Unexpected native dialog in ${prefix}: ${dialog.type()} ${dialog.message()}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
        capture();
        appendFileSync(events, JSON.stringify({size, flow, stage, type: dialog.type(), message: dialog.message(), viewport, scrollY, bounds}) + '\n');
        await dialog.dismiss();
        await input;
      } else {
        const unwanted = [];
        page.on('dialog', async (dialog) => {
          unwanted.push({type: dialog.type(), message: dialog.message()});
          await dialog.dismiss();
        });
        if (mobile) await trigger.tap();
        else await trigger.press('Enter');
        const dialog = page.getByRole('alertdialog');
        await dialog.getByRole('button', {name:'Cancel', exact:true}).waitFor();
        await page.waitForFunction(() => document.activeElement?.textContent === 'Cancel');
        if (unwanted.length) throw Error(`Unexpected native dialog in ${prefix}`);
        await new Promise((resolve) => setTimeout(resolve, 350));
        capture();
        appendFileSync(events, JSON.stringify({size, flow, stage, nativeDialogs: unwanted, appRole: 'alertdialog', focus: 'Cancel', viewport, scrollY, bounds}) + '\n');
      }
      await browser.close();
      browser = undefined;
      console.log(`${prefix}: ${before ? 'captured browser-native confirm' : 'captured in-app confirmation'}`, bounds);
    }
  }
} finally {
  await browser?.close();
  await api.dispose();
}
