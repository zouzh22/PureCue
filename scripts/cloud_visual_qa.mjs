import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = '/workspace/purecue/qa_screenshots';
fs.mkdirSync(OUT_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForAssets(page) {
  await page.evaluate(async () => {
    await window.__PURECUE__.whenAssetsIdle();
  });
  await sleep(120);
}

async function snap(page, cdp, filename) {
  await page.evaluate(() => {
    window.__PURECUE__.app.sceneMgr.render();
    if (
      window.__PURECUE__.app.hud.activeModal === 'pause_menu' &&
      window.__PURECUE__.app.hud.activeTab === 'cue_armory'
    ) {
      window.__PURECUE__.app.hud.cueShowcase.renderSingleFrame();
    }
  });
  await sleep(90);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT_DIR, filename), Buffer.from(data, 'base64'));
  console.log(`  [SCREENSHOT] Saved ${filename}`);
}

async function main() {
  const srv = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '4176'], {
    cwd: '/workspace/purecue',
    stdio: 'ignore',
  });
  await sleep(1600);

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

    await page.goto('http://127.0.0.1:4176/?qa=1', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__PURECUE__));
    await waitForAssets(page);
    await sleep(220);

    // 1. Capture V3 3D-Modeled Walnut Club + Default Crisp Dual Aiming Line + Maple/Abalone Playing Cue!
    await snap(page, cdp, 'v3_shot1_club_3d_stance.png');

    // =========================================================================
    // TEST SUITE A: ZERO-DEADZONE, ZERO-COAST, 360° CAMERA-RELATIVE `M` BALL PLACEMENT
    // =========================================================================
    // A1: First-pixel responsiveness (4px move) & zero coasting after stop!
    await page.keyboard.down('KeyM');
    const cb0 = await page.evaluate(() => ({ ...window.__PURECUE__.app.physics.balls[0].pos }));
    await page.mouse.move(700, 450);
    await page.mouse.move(706, 450, { steps: 1 }); // Tiny 6px nudge!
    const cb1 = await page.evaluate(() => ({ ...window.__PURECUE__.app.physics.balls[0].pos }));
    const firstNudgeMm = Math.hypot(cb1.x - cb0.x, cb1.z - cb0.z) * 1000;
    console.log(`[ASSERT M-1] Tiny 6px mouse nudge moved cue ball immediately by ${firstNudgeMm.toFixed(2)} mm (0 deadzone, 0 jump)`);
    if (firstNudgeMm < 1.5 || firstNudgeMm > 45) {
      throw new Error(`Unexpected ball nudge displacement: ${firstNudgeMm} mm`);
    }
    await sleep(250);
    const cbAfterStop = await page.evaluate(() => ({ ...window.__PURECUE__.app.physics.balls[0].pos }));
    const coastMm = Math.hypot(cbAfterStop.x - cb1.x, cbAfterStop.z - cb1.z) * 1000;
    console.log(`[ASSERT M-2] Post-stop coasting drift: ${coastMm.toFixed(4)} mm`);
    if (coastMm > 0.001) {
      throw new Error(`Ball kept moving after mouse stopped: ${coastMm} mm`);
    }
    await page.keyboard.up('KeyM');

    // A2: Rotate camera to +90° and +180°, verify Hold M + Mouse Right/Forward moves STRICTLY in rotated screen directions!
    for (const testYaw of [Math.PI * 0.5, Math.PI, -Math.PI * 0.5]) {
      const res = await page.evaluate((yaw) => {
        const app = window.__PURECUE__.app;
        app.camCtrl.sandboxDragEnabled = true;
        app.camCtrl.setPosture('free_walk');
        app.camCtrl.freeWalkPos.set(-Math.cos(yaw) * 1.6, 0.85, -Math.sin(yaw) * 1.6);
        app.camCtrl.freeWalkYaw = yaw;
        app.camCtrl.freeWalkPitch = -0.35;
        app.physics.balls[0].pos.x = -0.75;
        app.physics.balls[0].pos.z = 0.0;
        app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, 'anywhere');

        const basis = app.camCtrl.getCameraHorizontalBasis();
        app.camCtrl.isMovingBallKey = true;
        app.camCtrl.activeMoveBallId = 0;

        const pStart = { ...app.physics.balls[0].pos };
        app.camCtrl.handleMouseDelta(50, 0); // Move mouse RIGHT
        const pRight = { ...app.physics.balls[0].pos };
        app.camCtrl.handleMouseDelta(0, -50); // Move mouse UP/FORWARD
        const pFwd = { ...app.physics.balls[0].pos };

        app.camCtrl.isMovingBallKey = false;
        app.camCtrl.sandboxDragEnabled = false;

        const dRx = pRight.x - pStart.x;
        const dRz = pRight.z - pStart.z;
        const dFx = pFwd.x - pRight.x;
        const dFz = pFwd.z - pRight.z;

        return {
          dotRight: dRx * basis.rx + dRz * basis.rz,
          crossRight: Math.abs(dRx * basis.fx + dRz * basis.fz),
          dotFwd: dFx * basis.fx + dFz * basis.fz,
          crossFwd: Math.abs(dFx * basis.rx + dFz * basis.rz),
        };
      }, testYaw);

      console.log(
        `[ASSERT M-ROT yaw=${((testYaw * 180) / Math.PI).toFixed(0)}°] dotRight=${res.dotRight.toFixed(4)} (cross=${res.crossRight.toFixed(5)}), dotFwd=${res.dotFwd.toFixed(4)} (cross=${res.crossFwd.toFixed(5)})`
      );
      if (res.dotRight <= 0.02 || res.crossRight > 0.002 || res.dotFwd <= 0.02 || res.crossFwd > 0.002) {
        throw new Error(`Hold M direction misaligned at yaw=${testYaw}!`);
      }
    }

    // =========================================================================
    // TEST SUITE B: 360° VIEW-ALIGNED `Hold V + Move Mouse` FREE PERSPECTIVE (NEVER RESETS YAW!)
    // =========================================================================
    for (const testYaw of [1.32, -2.38]) {
      const vRes = await page.evaluate((yaw) => {
        const app = window.__PURECUE__.app;
        app.camCtrl.setPosture('free_walk');
        app.camCtrl.freeWalkPos.set(-0.5, 0.85, 0.3);
        app.camCtrl.freeWalkYaw = yaw;
        app.camCtrl.freeWalkPitch = -0.22;
        app.camCtrl.isFreeViewing = true;

        const p0 = app.camCtrl.freeWalkPos.clone();
        app.camCtrl.handleMouseDelta(60, 0); // Move mouse RIGHT
        const p1 = app.camCtrl.freeWalkPos.clone();
        app.camCtrl.handleMouseDelta(0, -60); // Push mouse FORWARD
        const p2 = app.camCtrl.freeWalkPos.clone();
        const yawAfter = app.camCtrl.freeWalkYaw;
        app.camCtrl.isFreeViewing = false;

        const fx = Math.cos(yaw);
        const fz = Math.sin(yaw);
        const rx = -fz;
        const rz = fx;

        return {
          yawDrift: Math.abs(yawAfter - yaw),
          dotRight: (p1.x - p0.x) * rx + (p1.z - p0.z) * rz,
          dotFwd: (p2.x - p1.x) * fx + (p2.z - p1.z) * fz,
        };
      }, testYaw);

      console.log(
        `[ASSERT V-ROT yaw=${((testYaw * 180) / Math.PI).toFixed(0)}°] yawDrift=${vRes.yawDrift.toFixed(6)}, dotRight=${vRes.dotRight.toFixed(4)}, dotFwd=${vRes.dotFwd.toFixed(4)}`
      );
      if (vRes.yawDrift > 1e-6 || vRes.dotRight <= 0.1 || vRes.dotFwd <= 0.1) {
        throw new Error(`Hold V free camera misaligned or overwrote yaw at yaw=${testYaw}!`);
      }
    }

    // 2. Capture 3D Table Die-Cast Gold Corner Armor, Braided Net, Brass Cross-Rest & 3D Club Architecture!
    await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      app.physics.balls[0].pos.x = -0.7;
      app.physics.balls[0].pos.z = -0.12;
      app.camCtrl.setPosture('free_walk');
      app.camCtrl.freeWalkPos.set(-1.98, 0.42, 1.56);
      app.camCtrl.freeWalkYaw = -0.68;
      app.camCtrl.freeWalkPitch = -0.18;
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, 'behind_head_string');
      app.sceneMgr.ballRenderer.syncFromPhysics(app.physics.balls, app.table, false);
    });
    await sleep(180);
    await snap(page, cdp, 'v3_shot2_table_3d_corner_and_rest.png');

    // 3. Return to stance & activate Ball-Width Corridor Aiming Line (`双轨球宽防蹭走廊`)!
    await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      app.camCtrl.setPosture('stance');
      app.autoAimAtNearestLegalTarget();
      // Cycle G twice: standard_dual -> short_club -> corridor_drill
      app.camCtrl['callbacks'].onCycleAimAidPreset();
      app.camCtrl['callbacks'].onCycleAimAidPreset();
    });
    await sleep(200);
    await snap(page, cdp, 'v3_shot3_aim_corridor_live.png');

    // 4. Press 'K' -> Open Interactive 3D Cue Armory Showcase (`我的球杆库`)!
    await page.keyboard.press('KeyK');
    await sleep(350);
    await snap(page, cdp, 'v3_shot4_cue_armory_3d_showcase.png');

    // 5. Switch to Clean Two-Tier Controls Menu (`操控与视角灵敏度` — simple 4 primary options + collapsed secondary drawer)!
    await page.click('[data-tab="controls"]');
    await sleep(200);
    await snap(page, cdp, 'v3_shot5_clean_2tier_controls.png');

    // Close menu and inspect 3D Crucible Arena (contoured stadium seats + aluminum box-truss rig + Snooker 12ft)!
    await page.keyboard.press('Escape');
    await sleep(150);
    await page.evaluate(() => {
      window.__PURECUE__.switchDiscipline('snooker15', 'practice');
      window.__PURECUE__.setPosture('standing_line');
    });
    await waitForAssets(page);
    await sleep(220);
    await snap(page, cdp, 'v3_shot6_arena_3d_seats.png');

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
