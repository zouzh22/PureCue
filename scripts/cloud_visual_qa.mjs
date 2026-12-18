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
  await sleep(160);
}

async function snap(page, cdp, filename) {
  await page.evaluate(() => {
    const app = window.__PURECUE__.app;
    app.sceneMgr.render();
    if (
      app.hud.activeModal === 'pause_menu' &&
      app.hud.activeTab === 'cue_armory'
    ) {
      app.hud.cueShowcase.renderSingleFrame();
    }
  });
  await sleep(90);
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT_DIR, filename), Buffer.from(data, 'base64'));
  console.log(`  [SCREENSHOT] Saved ${filename}`);
}

async function main() {
  const srv = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '4177'], {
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

    await page.goto('http://127.0.0.1:4177/?qa=1', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__PURECUE__));
    await waitForAssets(page);
    await sleep(220);

    // =========================================================================
    // 1. VERIFY OPENING LIVE-3D MAIN MENU & DEFAULT SOLO PRACTICE (`单人练球`)
    // =========================================================================
    const bootCheck = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      let hasSolidCadTable = false;
      app.sceneMgr.scene.traverse((o) => {
        if (o.name && o.name.startsWith('SolidCadTable_')) hasSolidCadTable = true;
      });
      return {
        mode: app.mode,
        modal: app.hud.activeModal,
        cinema: app.camCtrl.menuCinemaActive,
        hasSolidCadTable,
        activeModePillText: document.querySelector('.mode-pill.active')?.textContent?.trim(),
        cardCount: document.querySelectorAll('.discipline-poster-card').length,
      };
    });
    console.log('[ASSERT BOOT]', JSON.stringify(bootCheck));
    if (
      bootCheck.mode !== 'practice' ||
      bootCheck.modal !== 'main_menu' ||
      !bootCheck.cinema ||
      !bootCheck.hasSolidCadTable ||
      bootCheck.activeModePillText !== '单人练球' ||
      bootCheck.cardCount !== 8
    ) {
      throw new Error(`Boot Main Menu check failed: ${JSON.stringify(bootCheck)}`);
    }
    await snap(page, cdp, 'v4_shot1_opening_main_menu.png');

    // =========================================================================
    // 2. CLICK `中式八球` CARD -> SOLO PRACTICE DRAMATIC HIGH-CONTRAST STANCE
    // =========================================================================
    await page.click('[data-odisc="heyball"]');
    await waitForAssets(page);
    await sleep(180);

    const playCheck = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      let cadTableName = null;
      let hasFallback = false;
      app.sceneMgr.scene.traverse((o) => {
        if (o.name && o.name.startsWith('SolidCadTable_')) cadTableName = o.name;
        if (o.name === 'ParametricFallbackTable') hasFallback = true;
      });
      return {
        mode: app.mode,
        menuOpen: app.hud.isMenuOpen(),
        cinema: app.camCtrl.menuCinemaActive,
        cadTableName,
        hasFallback,
        tickerText: document.querySelector('#hud-ticker')?.textContent?.replace(/\s+/g, ' ').trim(),
      };
    });
    console.log('[ASSERT SOLO PLAY]', JSON.stringify(playCheck));
    if (
      playCheck.mode !== 'practice' ||
      playCheck.menuOpen ||
      playCheck.cinema ||
      playCheck.cadTableName !== 'SolidCadTable_heyball_9ft' ||
      playCheck.hasFallback ||
      playCheck.tickerText.includes('AI')
    ) {
      throw new Error(`Solo practice entry failed: ${JSON.stringify(playCheck)}`);
    }
    await snap(page, cdp, 'v4_shot2_dramatic_lighting_stance.png');

    // =========================================================================
    // 3. EXTREME 4 CM MACRO CLOSE-UP: WORSTED WOOL TWILL WEAVE (UV1) + CUE TIP + BALL
    // =========================================================================
    await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      const cb = app.physics.balls[0];
      app.camCtrl.setPosture('free_walk');
      app.camCtrl.zoomFovOffsetDeg = -25; // Telephoto macro lens!
      app.camCtrl.freeWalkPos.set(cb.pos.x - 0.145, 0.046, cb.pos.z + 0.052);
      app.camCtrl.freeWalkYaw = Math.atan2(cb.pos.z - app.camCtrl.freeWalkPos.z, cb.pos.x - app.camCtrl.freeWalkPos.x + 0.02);
      app.camCtrl.freeWalkPitch = -0.19;
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, 'behind_head_string');
    });
    await sleep(140);
    await snap(page, cdp, 'v4_shot3_extreme_macro_cloth_and_ball.png');

    // =========================================================================
    // 4. IN-ENGINE 16 CM MACRO CLOSE-UP OF SOLID-CAD ROUNDED POCKET JAW & WOOD PORES
    // =========================================================================
    await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      const tr = app.table.pockets.find((p) => p.id === 'pocket_TR');
      // Place 1-ball right near the rounded corner pocket throat for realistic scale & shadow!
      const b1 = app.physics.balls.find((b) => b.id === 1);
      if (b1 && tr) {
        b1.pos.x = tr.fallCenterX - 0.085;
        b1.pos.z = tr.fallCenterZ + 0.065;
        app.sceneMgr.ballRenderer.syncFromPhysics(app.physics.balls, app.table, false);
      }
      app.camCtrl.setPosture('free_walk');
      app.camCtrl.zoomFovOffsetDeg = -14;
      app.camCtrl.freeWalkPos.set(tr.fallCenterX - 0.25, 0.165, tr.fallCenterZ + 0.24);
      const dx = tr.fallCenterX - 0.01 - app.camCtrl.freeWalkPos.x;
      const dz = tr.fallCenterZ + 0.01 - app.camCtrl.freeWalkPos.z;
      app.camCtrl.freeWalkYaw = Math.atan2(dz, dx);
      app.camCtrl.freeWalkPitch = -0.52;
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, 'behind_head_string');
    });
    await sleep(160);
    await snap(page, cdp, 'v4_shot4_pocket_jaw_in_engine_macro.png');

    // =========================================================================
    // 5. ASSERT 360° UNLIMITED BREAK ROTATION & NON-INVERTED SPHERICAL CUE-BALL ORBIT
    // =========================================================================
    const orbitRes = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      app.startNewMatch('heyball', 'practice', 'semipro');
      app.camCtrl.zoomFovOffsetDeg = 0;
      app.camCtrl.setPosture('stance');
      app.camCtrl.orbitPitchDeg = 8.5;
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, 'behind_head_string');

      const startAz = app.camCtrl.aimAzimuthRad;
      const startCamY = app.sceneMgr.camera.position.y;

      // Rotate horizontally past 400 degrees (> 2*PI) on the break shot!
      for (let i = 0; i < 40; i++) {
        app.camCtrl.handleMouseDelta(105, 0);
      }
      const rotatedDeg = ((app.camCtrl.aimAzimuthRad - startAz) * 180) / Math.PI;

      // Reset azimuth toward rack, then pull mouse DOWN (dy = +220) -> non-inverted gaze pitches DOWN = camera orbits UP over cue ball!
      app.camCtrl.aimAzimuthRad = 0.22;
      app.camCtrl.handleMouseDelta(0, 220);
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, 'behind_head_string');
      const highPitchDeg = app.camCtrl.orbitPitchDeg;
      const highCamY = app.sceneMgr.camera.position.y;

      // Verify cue ball is centered in camera view direction during high spherical orbit!
      const cb = app.physics.balls[0];
      const camPos = app.sceneMgr.camera.position.clone();
      const camDir = app.sceneMgr.camera.getWorldDirection(camPos.clone().set(0, 0, 0));
      const toCb = camPos.clone().set(cb.pos.x - camPos.x, cb.pos.y - camPos.y, cb.pos.z - camPos.z).normalize();
      const dotToCueBall = camDir.dot(toCb);

      // Now push mouse UP (dy = -360) -> camera orbits smoothly DOWN behind cue shaft (< 5 deg)!
      app.camCtrl.handleMouseDelta(0, -360);
      const lowPitchDeg = app.camCtrl.orbitPitchDeg;

      // Restore high orbit (38 deg) looking across table & CC0 lounge furniture for screenshot 5!
      app.camCtrl.aimAzimuthRad = -2.55; // Facing -X lounge armchairs, CC0 side table & barstools!
      app.camCtrl.orbitPitchDeg = 34.0;
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, 'behind_head_string');

      return {
        isBreakShot: app.rules.isBreakShot,
        rotatedDeg,
        startCamY,
        highPitchDeg,
        highCamY,
        dotToCueBall,
        lowPitchDeg,
      };
    });
    console.log('[ASSERT 360° & SPHERICAL ORBIT]', JSON.stringify(orbitRes));
    if (
      !orbitRes.isBreakShot ||
      orbitRes.rotatedDeg < 380 ||
      orbitRes.highPitchDeg < 28 ||
      orbitRes.highCamY <= orbitRes.startCamY + 0.35 ||
      orbitRes.dotToCueBall < 0.985 ||
      orbitRes.lowPitchDeg > 4.5
    ) {
      throw new Error(`360° or spherical vertical orbit check failed: ${JSON.stringify(orbitRes)}`);
    }
    await waitForAssets(page);
    await sleep(160);
    await snap(page, cdp, 'v4_shot5_high_spherical_orbit_cc0_hall.png');

    // =========================================================================
    // 6. ASSERT CALIBRATED WEIGHTY STROKE KINEMATICS (`Hold S + Mouse`)
    // =========================================================================
    const strokeRes = await page.evaluate(async () => {
      const app = window.__PURECUE__.app;
      app.startNewMatch('heyball', 'practice', 'semipro');
      app.camCtrl.setPosture('stance');
      app.camCtrl.snapOrbitNow();

      let capturedCueSpeed = -1;
      const origExec = app.camCtrl['callbacks'].onExecuteShot;
      app.camCtrl['callbacks'].onExecuteShot = (spd) => {
        capturedCueSpeed = spd;
      };

      // Pull back 130 px (~12.3 cm), then push forward smoothly over 48 ms (4 x 12ms steps of -36px)
      app.camCtrl.beginManualStroke();
      app.camCtrl.feedManualStrokeDelta(65, 0);
      await new Promise((r) => setTimeout(r, 14));
      app.camCtrl.feedManualStrokeDelta(65, 0);
      for (let step = 0; step < 4; step++) {
        await new Promise((r) => setTimeout(r, 12));
        app.camCtrl.feedManualStrokeDelta(-36, 0);
      }

      app.camCtrl['callbacks'].onExecuteShot = origExec;
      return { capturedCueSpeed };
    });
    console.log('[ASSERT STROKE CALIBRATION]', JSON.stringify(strokeRes));
    if (strokeRes.capturedCueSpeed < 1.1 || strokeRes.capturedCueSpeed > 3.2) {
      throw new Error(`Casual wrist stroke speed out of natural [1.1..3.2 m/s] range: ${strokeRes.capturedCueSpeed}`);
    }

    // =========================================================================
    // 7. ULTRA-CLEAN ZERO-BLOAT UI SCREENSHOTS & DOM ANTI-BLOAT ASSERTIONS
    // =========================================================================
    await page.keyboard.press('Escape');
    await sleep(160);
    await page.click('[data-tab="controls"]');
    await sleep(140);

    const uiTextAudit = await page.evaluate(() => {
      const html = document.querySelector('#sim-tab-body')?.textContent ?? '';
      const summaries = Array.from(document.querySelectorAll('details.advanced-drawer > summary')).map((s) =>
        s.textContent?.trim()
      );
      return {
        hasClickToExpandBloat: html.includes('点击展开'),
        hasParentheticalTierBloat: html.includes('简洁一级'),
        summaries,
      };
    });
    console.log('[ASSERT UI ZERO-BLOAT]', JSON.stringify(uiTextAudit));
    if (
      uiTextAudit.hasClickToExpandBloat ||
      uiTextAudit.hasParentheticalTierBloat ||
      uiTextAudit.summaries[0] !== '▸高级设置'
    ) {
      throw new Error(`UI anti-bloat check failed: ${JSON.stringify(uiTextAudit)}`);
    }
    await snap(page, cdp, 'v4_shot6_controls_drawer_closed.png');

    // Expand `▸ 高级设置` to inspect `精细微调减速 (Shift)` single-row format!
    await page.click('details.advanced-drawer > summary');
    await sleep(140);
    await snap(page, cdp, 'v4_shot7_controls_drawer_open.png');

    // Switch to `辅助线` visual cards + circular swatches!
    await page.click('[data-tab="aim_aids"]');
    await sleep(140);
    await snap(page, cdp, 'v4_shot8_visual_aim_aids.png');

    // Switch to `球杆库` 3D showcase + `▸ 配件改装`!
    await page.click('[data-tab="cue_armory"]');
    await sleep(320);
    await snap(page, cdp, 'v4_shot9_cue_armory_3d.png');

    // Close menu and capture American 9-Ball on Simonis Blue Solid-CAD Table in Crucible Arena!
    await page.keyboard.press('Escape');
    await sleep(140);
    await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      app.startNewMatch('american9', 'practice', 'semipro');
      app.conditions.hallTheme = 'crucible_arena';
      app.sceneMgr.rebuildTableAndHall(app.table, app.conditions.clothColor, app.discipline, 'crucible_arena');
      app.camCtrl.orbitPitchDeg = 12.5;
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, 'behind_head_string');
    });
    await waitForAssets(page);
    await sleep(220);
    const amCheck = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      let cadTableName = null;
      app.sceneMgr.scene.traverse((o) => {
        if (o.name && o.name.startsWith('SolidCadTable_')) cadTableName = o.name;
      });
      return { cadTableName };
    });
    console.log('[ASSERT AMERICAN 9FT CAD TABLE]', JSON.stringify(amCheck));
    if (amCheck.cadTableName !== 'SolidCadTable_american_9ft') {
      throw new Error(`American 9ft CAD table failed to mount: ${JSON.stringify(amCheck)}`);
    }
    await snap(page, cdp, 'v4_shot10_american_pool_and_arena.png');

    console.log(`[SUMMARY] Console/WebGL errors: ${consoleErrors.length}`);
    if (consoleErrors.length > 0) {
      console.error(consoleErrors.join('\n'));
      throw new Error(`Found ${consoleErrors.length} runtime console/WebGL errors!`);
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
