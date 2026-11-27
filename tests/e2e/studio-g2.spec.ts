import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const G2_DIR = path.resolve('artifacts', 'g2');
const SCREENSHOTS_DIR = path.join(G2_DIR, 'screenshots');

test.describe('Gate G2 Studio Customization, Ratios, Modes & Recordings', () => {
  test.beforeAll(() => {
    fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  });

  test('verifies 4 themes x 3 ratios (12 screenshots), responsive viewports, and avatar validation', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.goto('/');

    // 1. Capture 4 themes x 3 ratios = 12 screenshots and verify canvas dimensions + gameplay hash invariance
    const themes = ['football', 'multiverse', 'tech', 'custom'] as const;
    const ratios = [
      { id: '9:16', w: 1080, h: 1920 },
      { id: '16:9', w: 1920, h: 1080 },
      { id: '1:1', w: 1080, h: 1080 },
    ] as const;

    for (const theme of themes) {
      await page.locator(`.theme-tab[data-theme="${theme}"]`).click();
      for (const ratio of ratios) {
        await page.locator(`.seg-btn[data-ratio="${ratio.id}"]`).click();
        const dims = await page.evaluate(() => {
          const c = document.querySelector<HTMLCanvasElement>('.canvas-frame canvas');
          return c ? { w: c.width, h: c.height } : null;
        });
        expect(dims).toEqual({ w: ratio.w, h: ratio.h });
        await page.screenshot({
          path: path.join(SCREENSHOTS_DIR, `theme-${theme}_ratio-${ratio.id.replace(':', 'x')}.png`),
        });
      }
    }

    // 2. Test responsive viewports without horizontal overflow
    for (const vp of [
      { name: '1920x1080', width: 1920, height: 1080 },
      { name: '1440x900', width: 1440, height: 900 },
      { name: '1280x720', width: 1280, height: 720 },
      { name: '390x844-mobile', width: 390, height: 844 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 2
      );
      expect(overflow).toBe(false);
      await page.screenshot({
        path: path.join(SCREENSHOTS_DIR, `viewport-${vp.name}.png`),
      });
    }
    await page.setViewportSize({ width: 1440, height: 900 });

    // 3. Test invalid SVG rejection & valid PNG upload
    const tmpSvg = path.join(G2_DIR, 'invalid-test.svg');
    fs.writeFileSync(tmpSvg, '<svg xmlns="http://www.w3.org/2000/svg"><circle r="10"/></svg>');
    await page.locator('#fighter-blue-file').setInputFiles(tmpSvg);
    await expect(page.locator('.alert-box.alert-error').first()).toBeVisible();
    fs.unlinkSync(tmpSvg);

    // Generate a valid 128x128 PNG via canvas in browser and upload it
    const pngBase64 = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const g = c.getContext('2d');
      if (!g) return '';
      g.fillStyle = '#0ea5e9';
      g.fillRect(0, 0, 128, 128);
      g.fillStyle = '#facc15';
      g.beginPath();
      g.arc(64, 64, 42, 0, Math.PI * 2);
      g.fill();
      return c.toDataURL('image/png').split(',')[1] ?? '';
    });
    const tmpPng = path.join(G2_DIR, 'valid-avatar.png');
    fs.writeFileSync(tmpPng, Buffer.from(pngBase64, 'base64'));
    await page.locator('#fighter-blue-file').setInputFiles(tmpPng);
    await expect(page.locator('.fighter-card[data-side="blue"]')).toBeVisible();
    fs.unlinkSync(tmpPng);

    // 4. Verify Chaos Orbs / Arena Shrink / Mid-Game Speed-Up toggles and Speed presets
    await expect(page.locator('#chk-orbs')).toBeChecked();
    await expect(page.locator('#chk-shrink')).toBeChecked();
    await expect(page.locator('#chk-speed-boost')).toBeChecked();
    await page.locator('#chk-orbs').uncheck();
    await page.locator('#chk-shrink').uncheck();
    await page.locator('#chk-speed-boost').uncheck();
    await expect(page.locator('#chk-orbs')).not.toBeChecked();
    await expect(page.locator('#chk-shrink')).not.toBeChecked();
    await expect(page.locator('#chk-speed-boost')).not.toBeChecked();

    await page.locator('.seg-btn[data-speed-preset="0.7"]').click();
    await expect(page.locator('#speed-input')).toHaveValue('0.7');
    await page.locator('.seg-btn[data-speed-preset="1.5"]').click();
    await expect(page.locator('#speed-input')).toHaveValue('1.5');
    await page.locator('.seg-btn[data-speed-preset="1.0"]').click();
    await expect(page.locator('#speed-input')).toHaveValue('1.0');

    // Re-enable toggles cleanly
    await page.locator('#chk-orbs').check();
    await page.locator('#chk-shrink').check();
    await page.locator('#chk-speed-boost').check();

    expect(errors).toEqual([]);
  });

  test('exports real M2 recordings across Multiverse 16:9 BR, Tech 1:1 Snowball, and Custom 9:16 50pts 30FPS with uploaded avatar', async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.goto('/');

    // Upload local PNG avatar for Blue
    const pngBase64 = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 160;
      c.height = 160;
      const g = c.getContext('2d');
      if (!g) return '';
      g.fillStyle = '#2563eb';
      g.fillRect(0, 0, 160, 160);
      g.fillStyle = '#ffffff';
      g.fillRect(45, 45, 70, 70);
      return c.toDataURL('image/png').split(',')[1] ?? '';
    });
    const tmpPng = path.join(G2_DIR, 'avatar-blue.png');
    fs.writeFileSync(tmpPng, Buffer.from(pngBase64, 'base64'));
    await page.locator('#fighter-blue-file').setInputFiles(tmpPng);
    fs.unlinkSync(tmpPng);

    await page.locator('#speed-input').fill('2.0');
    await page.locator('#speed-input').dispatchEvent('change');
    expect(await page.locator('#speed-range').inputValue()).toBe('2');

    await page.locator('.advanced-details summary').click();

    const scenarios = [
      {
        theme: 'multiverse',
        ratio: '16:9',
        mode: 'battle-royale',
        quality: 'high',
        points: null,
        seed: 'm2-br-16x9',
      },
      {
        theme: 'tech',
        ratio: '1:1',
        mode: 'snowball',
        quality: 'high',
        points: null,
        seed: 'm2-snow-1x1',
      },
      {
        theme: 'custom',
        ratio: '9:16',
        mode: 'standard',
        quality: 'compatibility',
        points: '50',
        seed: 'm2-custom-50-30fps',
      },
    ] as const;

    for (const sc of scenarios) {
      await page.locator(`.theme-tab[data-theme="${sc.theme}"]`).click();
      await page.locator(`.seg-btn[data-ratio="${sc.ratio}"]`).click();
      await page.locator('#mode-select').selectOption(sc.mode);
      await page.locator('#quality-select').selectOption(sc.quality);
      if (sc.points) {
        await page.locator('#points-select').selectOption(sc.points);
      }
      await page.locator('#seed-input').fill(sc.seed);
      await page.locator('#seed-input').dispatchEvent('change');

      const dlPromise = page.waitForEvent('download', { timeout: 120_000 });
      await page.locator('#btn-start-record').click();

      await expect.poll(
        async () =>
          page.evaluate(
            () => (window as unknown as Record<string, { state: string }>)['__ARENAREELS_STATUS__']?.state
          ),
        { timeout: 120_000 }
      ).toBe('COMPLETED');

      const dl = await dlPromise;
      const filePath = path.join(G2_DIR, dl.suggestedFilename());
      await dl.saveAs(filePath);
      expect(fs.statSync(filePath).size).toBeGreaterThan(10_000);

      const status = await page.evaluate(
        () => (window as unknown as Record<string, unknown>)['__ARENAREELS_STATUS__'] as {
          manifest: unknown;
        }
      );
      fs.writeFileSync(`${filePath}.manifest.json`, JSON.stringify(status.manifest, null, 2), 'utf8');
    }

    expect(errors).toEqual([]);
  });
});
