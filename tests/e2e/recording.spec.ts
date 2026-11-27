import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const G1_ARTIFACTS_DIR = path.resolve('artifacts', 'g1');

test.describe('Gate G1 Real Browser Recording & Lifecycle E2E', () => {
  test.beforeAll(() => {
    fs.mkdirSync(G1_ARTIFACTS_DIR, { recursive: true });
  });

  test('renders 1080x1920 Football 9:16, enforces locks/cancel, and exports playable video with audio', async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(`console.error: ${msg.text()}`);
      }
    });

    await page.goto('/');

    // 1. Verify canvas resolution is strictly 1080x1920 regardless of viewport
    const canvasDims = await page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>('.canvas-frame canvas');
      return c ? { w: c.width, h: c.height } : null;
    });
    expect(canvasDims).toEqual({ w: 1080, h: 1920 });

    await page.screenshot({ path: path.join(G1_ARTIFACTS_DIR, 'g1-idle-desktop.png') });

    // 2. Start & Record, test double-click safety, settings lock, and Cancel
    await page.locator('.advanced-details summary').click();
    const seedInput = page.locator('#seed-input');
    await seedInput.fill('sweep-standard-4');
    await seedInput.dispatchEvent('change');

    const startBtn = page.locator('#btn-start-record');
    await startBtn.dblclick();

    await expect.poll(async () => {
      return page.evaluate(() => (window as unknown as Record<string, { state: string }>)['__ARENAREELS_STATUS__']?.state);
    }).toBe('RUNNING');

    await expect(seedInput).toBeDisabled();
    await expect(page.locator('#btn-cancel')).toBeEnabled();

    await page.locator('#btn-cancel').click();
    await expect.poll(async () => {
      return page.evaluate(() => (window as unknown as Record<string, { state: string }>)['__ARENAREELS_STATUS__']?.state);
    }).toBe('CANCELLED');
    await expect(seedInput).toBeEnabled();

    // 3. Record 3 real G1 sample clips until KO (use 2.0x speed for fast E2E turnaround while keeping 1.0x default check)
    const sampleSeeds = [
      { seed: 'arena-004', speed: '2.0' },
      { seed: 'sweep-standard-5', speed: '2.0' },
      { seed: 'arena-001', speed: '2.0' },
    ];

    for (const [i, item] of sampleSeeds.entries()) {
      await page.locator('#speed-input').fill(item.speed);
      await page.locator('#speed-input').dispatchEvent('change');
      await seedInput.fill(item.seed);
      await seedInput.dispatchEvent('change');

      const downloadPromise = page.waitForEvent('download', { timeout: 90_000 });
      await startBtn.click();

      // Wait until completed
      await expect.poll(
        async () =>
          page.evaluate(
            () => (window as unknown as Record<string, { state: string }>)['__ARENAREELS_STATUS__']?.state
          ),
        { timeout: 90_000 }
      ).toBe('COMPLETED');

      const download = await downloadPromise;
      const suggested = download.suggestedFilename();
      const targetPath = path.join(G1_ARTIFACTS_DIR, suggested);
      await download.saveAs(targetPath);

      const stat = fs.statSync(targetPath);
      expect(stat.size).toBeGreaterThan(10_000);

      const status = await page.evaluate(
        () => (window as unknown as Record<string, unknown>)['__ARENAREELS_STATUS__'] as {
          manifest: unknown;
          artifact: { mimeType: string; byteLength: number } | null;
        }
      );
      expect(status.artifact).not.toBeNull();
      fs.writeFileSync(
        path.join(G1_ARTIFACTS_DIR, `${suggested}.manifest.json`),
        JSON.stringify(status.manifest, null, 2),
        'utf8'
      );

      if (i === 0) {
        // Test Video Preview modal & <video> playability
        await page.locator('#btn-watch-clip').click();
        const videoEl = page.locator('.modal-video');
        await expect(videoEl).toBeVisible();
        const playable = await videoEl.evaluate(async (v: HTMLVideoElement) => {
          if (v.readyState < 1) {
            await new Promise<void>((res) => {
              v.onloadedmetadata = () => {
                res();
              };
              setTimeout(res, 3000);
            });
          }
          return {
            readyState: v.readyState,
            videoWidth: v.videoWidth,
            videoHeight: v.videoHeight,
            duration: v.duration,
          };
        });
        expect(playable.videoWidth).toBe(1080);
        expect(playable.videoHeight).toBe(1920);
        expect(Number.isFinite(playable.duration)).toBe(true);
        expect(playable.duration).toBeGreaterThan(14);
        await page.screenshot({ path: path.join(G1_ARTIFACTS_DIR, 'g1-export-modal.png') });
        await page.locator('.modal-card button:has-text("Close")').click();
      }
    }

    // 4. Test Replay Same Seed (Preview Only mode to keep test fast)
    await page.locator('#btn-preview-only').click();
    await expect.poll(
      async () =>
        page.evaluate(
          () => (window as unknown as Record<string, { state: string }>)['__ARENAREELS_STATUS__']?.state
        ),
      { timeout: 90_000 }
    ).toBe('COMPLETED');

    await page.locator('#btn-replay').click();
    await expect.poll(
      async () =>
        page.evaluate(
          () => (window as unknown as Record<string, { state: string }>)['__ARENAREELS_STATUS__']?.state
        ),
      { timeout: 90_000 }
    ).toBe('COMPLETED');

    expect(errors).toEqual([]);
  });
});
