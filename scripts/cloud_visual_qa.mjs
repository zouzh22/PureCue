import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = '/workspace/purecue/qa_screenshots';
fs.mkdirSync(OUT_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor4kAssets(page) {
  await page.evaluate(async () => {
    await window.__PURECUE__.whenAssetsIdle();
  });
  await sleep(120);
}

async function snap(page, cdp, filename) {
  await page.evaluate(() => {
    window.__PURECUE__.app.sceneMgr.render();
  });
  await sleep(80);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT_DIR, filename), Buffer.from(data, 'base64'));
  console.log(`  [SCREENSHOT] Saved ${filename}`);
}

async function main() {
  const srv = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '4173'], {
    cwd: '/workspace/purecue',
    stdio: 'pipe',
  });
  await sleep(1800);

  const consoleErrors = [];
  const browser = await chromium.launch({
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--disable-dev-shm-usage',
    ],
  });

  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);

    page.on('pageerror', (err) => consoleErrors.push(`PAGEERROR: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`CONSOLE_ERR: ${msg.text()}`);
    });

    await page.goto('http://127.0.0.1:4173/?qa=1', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__PURECUE__));
    await waitFor4kAssets(page);
    await sleep(250);

    // 1. Pure Zero-Clutter Chinese 8-Ball Stance in 4K Red-Brick & Walnut Club!
    await snap(page, cdp, 'v2_shot1_clean_stance.png');

    // 2. Verify RAW MOUSE MOVEMENT WITHOUT BUTTONS rotates first-person aim immediately!
    const aim0 = await page.evaluate(() => window.__PURECUE__.getState().aimAzimuthRad);
    await page.mouse.move(600, 450);
    await page.mouse.move(860, 450, { steps: 6 });
    await sleep(150);
    const aim1 = await page.evaluate(() => window.__PURECUE__.getState().aimAzimuthRad);
    console.log(`[ASSERT 1] Raw unclicked mouse move delta azimuth: ${(aim1 - aim0).toFixed(4)} rad`);
    if (Math.abs(aim1 - aim0) < 0.05) {
      throw new Error('Raw mouse movement without button did NOT rotate aim!');
    }

    await page.evaluate(() => window.__PURECUE__.app.autoAimAtNearestLegalTarget());
    await sleep(150);

    // 3. Verify ShootersPool Hold E + Mouse Movement adjusts Cue-Ball Tip Offset + shows contextual reticle!
    await page.keyboard.down('KeyE');
    await page.mouse.move(860, 450);
    await page.mouse.move(960, 545, { steps: 6 });
    await sleep(150);
    const spinState = await page.evaluate(() => ({
      s: window.__PURECUE__.getState(),
      reticleVisible: document
        .getElementById('hud-spin-reticle')
        .classList.contains('visible'),
    }));
    console.log(
      `[ASSERT 2] Hold E + Mouse -> tipOffset=(${spinState.s.tipOffsetX.toFixed(2)}, ${spinState.s.tipOffsetY.toFixed(2)}), reticleVisible=${spinState.reticleVisible}`
    );
    if (Math.abs(spinState.s.tipOffsetX) < 0.1 || !spinState.reticleVisible) {
      throw new Error('Hold E + Mouse spin adjustment failed!');
    }
    await snap(page, cdp, 'v2_shot2_hold_E_contextual_spin.png');
    await page.keyboard.up('KeyE');

    await sleep(900);
    const reticleAfterRelease = await page.evaluate(() =>
      document.getElementById('hud-spin-reticle').classList.contains('visible')
    );
    console.log(`[ASSERT 3] Spin reticle auto-hidden after releasing E: ${!reticleAfterRelease}`);

    // 4. Verify ShootersPool Hold B + Mouse Movement adjusts Cue Elevation!
    await page.keyboard.down('KeyB');
    await page.mouse.move(960, 545);
    await page.mouse.move(960, 395, { steps: 6 });
    await sleep(150);
    const elevDeg = await page.evaluate(() => window.__PURECUE__.getState().elevationDeg);
    console.log(`[ASSERT 4] Hold B + Mouse -> elevationDeg=${elevDeg.toFixed(1)} deg`);
    if (elevDeg < 10) {
      throw new Error('Hold B + Mouse elevation adjustment failed!');
    }
    await snap(page, cdp, 'v2_shot3_hold_B_elevation.png');
    await page.keyboard.up('KeyB');

    // Switch to Cue Slot [1] (4-point hand-spliced playing cue!)
    await page.keyboard.press('Digit1');
    await sleep(180);
    const slotAfter1 = await page.evaluate(() => window.__PURECUE__.getState().activeCueSlot);
    console.log(`[ASSERT 5] Key '1' switched activeCueSlot -> ${slotAfter1}`);

    // 5. Verify ShootersPool Hold S + Mouse Pull/Push Real Cue Stroke fires the shot!
    await page.keyboard.down('KeyS');
    await page.mouse.move(720, 380);
    await page.mouse.move(720, 560, { steps: 5 });
    await sleep(80);
    await page.mouse.move(720, 260, { steps: 3 });
    await page.keyboard.up('KeyS');
    await sleep(220);
    const isSimulating = await page.evaluate(() => window.__PURECUE__.getState().isSimulating);
    console.log(`[ASSERT 6] Hold S + Mouse Push triggered 2000Hz live shot: ${isSimulating}`);

    // 6. Switch to 12ft Snooker in 360-degree Crucible TV Arena!
    await page.evaluate(() => {
      window.__PURECUE__.switchDiscipline('snooker15', 'practice');
      window.__PURECUE__.setPosture('standing_line');
    });
    await waitFor4kAssets(page);
    await sleep(250);
    await snap(page, cdp, 'v2_shot4_snooker_crucible_arena.png');

    // 7. Capture Sculpted Lathe-Turned Leg, Woven Net Pocket, 4K Leather Pocket Hood & Brick Club Close-Up!
    await page.evaluate(() => {
      window.__PURECUE__.setVenue('classic_club');
      const app = window.__PURECUE__.app;
      app.camCtrl.setPosture('free_walk');
      app.camCtrl['freeWalkPos'].set(-2.35, 0.26, 1.38);
      app.camCtrl['freeWalkYaw'] = -0.62;
      app.camCtrl['freeWalkPitch'] = -0.22;
    });
    await waitFor4kAssets(page);
    await sleep(250);
    await snap(page, cdp, 'v2_shot5_macro_pocket_net_turned_leg.png');

    // 8. Press Escape -> Inspect Simulator Command & 9-Axis Mouse Sensitivity Menu!
    await page.keyboard.press('Escape');
    await sleep(180);
    await snap(page, cdp, 'v2_shot6_esc_sensitivity_menu.png');

    console.log(`[SUMMARY] Console/WebGL errors: ${consoleErrors.length}`);
    if (consoleErrors.length > 0) {
      console.error(consoleErrors.join('\n'));
    }
  } finally {
    await browser.close();
    srv.kill('SIGKILL');
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
