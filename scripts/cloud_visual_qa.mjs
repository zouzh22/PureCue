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
    // 1. VERIFY OPENING MAIN MENU: `单人练球 (solo_match)` DEFAULT + `人机对战` + `自由无规则`
    // =========================================================================
    const bootCheck = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      let hasSolidCadTable = false;
      app.sceneMgr.scene.traverse((o) => {
        if (o.name && o.name.startsWith('SolidCadTable_')) hasSolidCadTable = true;
      });
      const modePills = Array.from(document.querySelectorAll('.mode-pill')).map((b) =>
        b.textContent?.trim()
      );
      return {
        mode: app.mode,
        aimPreset: app.trainingAids.aimPreset,
        gamma: app.ergonomics.strokePowerCurveGamma,
        modal: app.hud.activeModal,
        hasSolidCadTable,
        activeModePillText: document.querySelector('.mode-pill.active')?.textContent?.trim(),
        modePills,
      };
    });
    console.log('[ASSERT V5 BOOT]', JSON.stringify(bootCheck));
    if (
      bootCheck.mode !== 'solo_match' ||
      bootCheck.aimPreset !== 'shooters_pro' ||
      Math.abs(bootCheck.gamma - 1.0) > 0.001 ||
      !bootCheck.hasSolidCadTable ||
      bootCheck.activeModePillText !== '单人练球' ||
      bootCheck.modePills.join(',') !== '单人练球,人机对战,自由无规则'
    ) {
      throw new Error(`V5 Boot check failed: ${JSON.stringify(bootCheck)}`);
    }
    await snap(page, cdp, 'v5_shot1_opening_menu_modes.png');

    // =========================================================================
    // 2. ENTER `中式八球` -> FULL-RULE SELF-VS-SELF (`选手 1 / 选手 2`) + ZERO FOG HALO + OPTICAL AIM
    // =========================================================================
    await page.click('[data-odisc="heyball"]');
    await waitForAssets(page);
    await sleep(180);

    const playCheck = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      let cadTableName = null;
      app.sceneMgr.scene.traverse((o) => {
        if (o.name && o.name.startsWith('SolidCadTable_')) cadTableName = o.name;
      });
      return {
        mode: app.mode,
        isRuleless: app.rules.isRulelessMode(),
        cadTableName,
        passCount: app.sceneMgr.composer.passes.length,
        tickerText: document.querySelector('#hud-ticker')?.textContent?.replace(/\s+/g, ' ').trim(),
      };
    });
    console.log('[ASSERT RULED SOLO MATCH]', JSON.stringify(playCheck));
    if (
      playCheck.mode !== 'solo_match' ||
      playCheck.isRuleless ||
      playCheck.cadTableName !== 'SolidCadTable_heyball_9ft' ||
      playCheck.passCount !== 2 || // RenderPass + EffectPass(SMAA, subtle Bloom, ACES) — ZERO N8AO fog pass!
      !playCheck.tickerText.includes('选手 1') ||
      !playCheck.tickerText.includes('选手 2')
    ) {
      throw new Error(`Ruled solo match entry failed: ${JSON.stringify(playCheck)}`);
    }
    await snap(page, cdp, 'v5_shot2_crystal_clear_optical_aim.png');

    // =========================================================================
    // 3. CLOSE-UP OF SHOOTERSPOOL 3D FRESNEL GHOST SPHERE + CONTACT PIN + OPTICAL FILAMENTS
    // =========================================================================
    await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      app.rules.isBreakShot = false;
      app.rules.ballInHand = false;
      // Set up a crisp 32° cut shot on the 1-ball into top-right corner pocket!
      const tr = app.table.pockets.find((p) => p.id === 'pocket_TR');
      for (const b of app.physics.balls) {
        if (b.id !== 0 && b.id !== 1 && b.id !== 8) b.phase = 'potted';
      }
      const cb = app.physics.balls.find((b) => b.id === 0);
      const b1 = app.physics.balls.find((b) => b.id === 1);
      const b8 = app.physics.balls.find((b) => b.id === 8);
      b1.phase = 'stationary';
      b1.pos.set
        ? null
        : (b1.pos = { x: tr.aimTargetX - 0.42, y: b1.radius, z: tr.aimTargetZ + 0.34 });
      b8.phase = 'stationary';
      b8.pos = { x: 0.15, y: b8.radius, z: 0.28 };
      cb.pos = { x: b1.pos.x - 0.62, y: cb.radius, z: b1.pos.z + 0.18 };

      // Aim cleanly for the cut pot so Fresnel Ghost Ball + Green Contact Pin + Cyan Tangent Curve light up!
      const toPocketAngle = Math.atan2(tr.aimTargetZ - b1.pos.z, tr.aimTargetX - b1.pos.x);
      const ghostX = b1.pos.x - Math.cos(toPocketAngle) * app.table.ballDiameter;
      const ghostZ = b1.pos.z - Math.sin(toPocketAngle) * app.table.ballDiameter;
      app.camCtrl.alignAimTowardPoint(cb.pos, ghostX, ghostZ);
      app.camCtrl.orbitPitchDeg = 13.5;
      app.camCtrl.zoomFovOffsetDeg = -9;
      app.camCtrl.snapOrbitNow();

      app.sceneMgr.ballRenderer.syncFromPhysics(app.physics.balls, app.table, false);
      const pred = app.physics.predictAimTrajectory(
        {
          cueBallId: 0,
          aimAzimuthRad: app.camCtrl.aimAzimuthRad,
          elevationDeg: 0,
          tipOffsetX: 0.15,
          tipOffsetY: -0.25,
          cueSpeedMs: 2.6,
        },
        app.activeCue
      );
      app.sceneMgr.ballRenderer.updateTrainingGuides(
        cb.pos,
        app.camCtrl.aimAzimuthRad,
        pred,
        app.trainingAids,
        app.table
      );
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      app.sceneMgr.cueRenderer.updatePose(
        cb.pos,
        cb.radius,
        app.camCtrl.aimAzimuthRad,
        app.camCtrl.effectiveElevationDeg,
        0.15,
        -0.25,
        0,
        true
      );
    });
    await sleep(150);
    await snap(page, cdp, 'v5_shot3_close_fresnel_ghost_ball.png');

    // =========================================================================
    // 4. ASSERT STRICT 1:1 LINEAR CUE STROKE KINEMATICS (1x, 2x, 3x, 4x)
    // =========================================================================
    const linearRes = await page.evaluate(async () => {
      const app = window.__PURECUE__.app;
      app.camCtrl.zoomFovOffsetDeg = 0;
      const origExec = app.camCtrl['callbacks'].onExecuteShot;
      const speeds = [];

      for (const pxPerStep of [10, 20, 30, 40]) {
        let captured = -1;
        app.camCtrl['callbacks'].onExecuteShot = (spd) => {
          captured = spd;
        };
        app.camCtrl.pullBackMeters = 0;
        app.camCtrl.beginManualStroke();
        // Pull back 90 px, pause 40 ms (simulating natural pause at top of backswing!), then push forward at exact constant rate!
        app.camCtrl.feedManualStrokeDelta(90, 0);
        await new Promise((r) => setTimeout(r, 45));
        let guard = 0;
        while (app.camCtrl.isStrokingMode && guard < 40) {
          guard++;
          await new Promise((r) => setTimeout(r, 10));
          app.camCtrl.feedManualStrokeDelta(-pxPerStep, 0);
        }
        speeds.push(captured);
      }

      app.camCtrl['callbacks'].onExecuteShot = origExec;
      return {
        speeds,
        ratio2to1: speeds[1] / speeds[0],
        ratio3to1: speeds[2] / speeds[0],
        ratio4to1: speeds[3] / speeds[0],
      };
    });
    console.log('[ASSERT STRICT LINEAR STROKE]', JSON.stringify(linearRes));
    if (
      Math.abs(linearRes.ratio2to1 - 2.0) > 0.16 ||
      Math.abs(linearRes.ratio3to1 - 3.0) > 0.25 ||
      Math.abs(linearRes.ratio4to1 - 4.0) > 0.35
    ) {
      throw new Error(`Stroke speed failed linear proportionality: ${JSON.stringify(linearRes)}`);
    }

    // =========================================================================
    // 5. ASSERT REAR-SNOOKER FORCED ELEVATION CAMERA SYNC + S-KEY SMOOTH TRANSITION + LMB MICRO-LOOK + C RESET
    // =========================================================================
    const camSyncRes = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      app.startNewMatch('heyball', 'solo_match', 'semipro');
      const cb = app.physics.balls.find((b) => b.id === 0);
      const b8 = app.physics.balls.find((b) => b.id === 8);

      // (A) Flat cue at center of table (0° rail interference): crouch camera low below shaft (2.0 deg), then press S -> smoothly transitions back to standard ~7.2 deg!
      cb.pos = { x: 0.0, y: cb.radius, z: 0.22 };
      app.camCtrl.aimAzimuthRad = 0;
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      const flatStdPitch = app.camCtrl.computeStandardShootingPitchDeg();
      app.camCtrl.orbitPitchDeg = 2.0;
      app.camCtrl.snapOrbitNow();
      const crouchedPitch = app.camCtrl.orbitPitchDeg;

      app.camCtrl.beginManualStroke();
      for (let i = 0; i < 28; i++) {
        app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      }
      const sTransitionedPitch = app.camCtrl.orbitPitchDeg;
      app.camCtrl.isStrokingMode = false;

      // (B) Hold LMB micro-look: cue azimuth stays 100% locked while headMicroYaw/Pitch adjust, then C resets!
      const lockedAzBefore = app.camCtrl.aimAzimuthRad;
      app.camCtrl.isHeadMicroLooking = true;
      app.camCtrl.handleMouseDelta(85, 65);
      app.camCtrl.isHeadMicroLooking = false;
      const microYawAfter = app.camCtrl.headMicroYawRad;
      const microPitchAfter = app.camCtrl.headMicroPitchDeg;
      const azUnchanged = Math.abs(app.camCtrl.aimAzimuthRad - lockedAzBefore) < 1e-8;

      app.camCtrl.resetCameraToStandardStance();
      const resetClean =
        app.camCtrl.headMicroYawRad === 0 &&
        app.camCtrl.headMicroPitchDeg === 0 &&
        app.camCtrl.aimPitchDeltaDeg === 0;

      // (C) Place obstacle 8-ball 7.5 cm directly behind cue ball (-X) -> forced rear snooker jack-up!
      cb.pos = { x: -0.25, y: cb.radius, z: 0.0 };
      b8.pos = { x: -0.325, y: b8.radius, z: 0.0 };
      app.camCtrl.aimAzimuthRad = 0; // Aiming +X, so 8-ball sits 7.5 cm directly under the cue shaft!
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      app.sceneMgr.ballRenderer.syncFromPhysics(app.physics.balls, app.table, false);
      app.sceneMgr.cueRenderer.updatePose(
        cb.pos,
        cb.radius,
        app.camCtrl.aimAzimuthRad,
        app.camCtrl.effectiveElevationDeg,
        0,
        0,
        0,
        true
      );

      return {
        flatStdPitch,
        crouchedPitch,
        sTransitionedPitch,
        microYawAfter,
        microPitchAfter,
        azUnchanged,
        resetClean,
        rearSnookerCueElevDeg: app.camCtrl.effectiveElevationDeg,
        rearSnookerCameraPitchDeg: app.camCtrl.orbitPitchDeg,
      };
    });
    console.log('[ASSERT CAMERA SYNC & MICRO-LOOK]', JSON.stringify(camSyncRes));
    if (
      camSyncRes.crouchedPitch > 2.5 ||
      Math.abs(camSyncRes.sTransitionedPitch - camSyncRes.flatStdPitch) > 0.35 ||
      !camSyncRes.azUnchanged ||
      camSyncRes.microYawAfter < 0.08 ||
      camSyncRes.microPitchAfter < 4.0 ||
      !camSyncRes.resetClean ||
      camSyncRes.rearSnookerCueElevDeg < 18.0 ||
      camSyncRes.rearSnookerCameraPitchDeg < camSyncRes.rearSnookerCueElevDeg + 5.0
    ) {
      throw new Error(`Camera sync / S-transition / micro-look check failed: ${JSON.stringify(camSyncRes)}`);
    }
    await snap(page, cdp, 'v5_shot4_rear_snooker_elevated_sync.png');

    // =========================================================================
    // 6. ASSERT LIVE OFF-TABLE JUMP FLOOR BOUNCE (ZERO BLACK SCREEN!) + SPIN RESET + PROMPT FOUL BALL-IN-HAND
    // =========================================================================
    const jumpLiveRes = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      window.__QA_PAUSE_RAF__ = true; // Drive physics deterministically frame-by-frame to capture mid-bounce on floor!
      app.startNewMatch('heyball', 'solo_match', 'semipro');
      app.switchCueSlot(2); // Jump Cue [3]

      const cb = app.physics.balls.find((b) => b.id === 0);
      cb.pos = { x: app.table.playLength * 0.5 - 0.24, y: cb.radius, z: 0.08 };
      app.sceneMgr.ballRenderer.syncFromPhysics(app.physics.balls, app.table, false);

      // Apply legal non-zero spin (within phenolic jump-tip safe limit <0.45) + manual 46° elevation
      // to verify BOTH live off-table floor bounce AND automatic reset to (0,0,0) after shot settlement!
      app.camCtrl.aimAzimuthRad = 0.04;
      app.camCtrl.tipOffsetX = 0.18;
      app.camCtrl.tipOffsetY = 0.08;
      app.camCtrl.userElevationDeg = 46;
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);

      app['fireLiveShot'](4.2, 0);

      // Advance ~0.86s (54 frames): ball has cleared the rail, fallen -0.80m, and bounced off the parquet wood floor!
      for (let i = 0; i < 54; i++) {
        app.physics.stepRealtime(0.016);
        app.camCtrl.updateDuringLiveShot(0.016, app.physics.simTime, app.physics.balls, 0);
      }
      app.sceneMgr.ballRenderer.syncFromPhysics(app.physics.balls, app.table, false);
      app.sceneMgr.render();

      // Sample center & quadrant pixels from WebGL canvas to PROVE screen is lit and NEVER black!
      const gl = app.sceneMgr.renderer.getContext();
      const w = gl.drawingBufferWidth;
      const h = gl.drawingBufferHeight;
      const px = new Uint8Array(4);
      let nonBlackSamples = 0;
      for (const [uvx, uvy] of [
        [0.5, 0.5],
        [0.35, 0.45],
        [0.65, 0.45],
        [0.5, 0.3],
      ]) {
        gl.readPixels(Math.floor(w * uvx), Math.floor(h * uvy), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        if (px[0] + px[1] + px[2] > 18) nonBlackSamples++;
      }

      return {
        midSimTime: app.physics.simTime,
        midBallPos: { ...app.physics.balls[0].pos },
        hadOffTableEvt: app.physics.currentShotEvents.some((e) => e.type === 'ball_off_table'),
        hadFloorBounceEvt: app.physics.currentShotEvents.some((e) => e.type === 'ball_floor_bounce'),
        nonBlackSamples,
      };
    });
    console.log('[ASSERT MID-JUMP FLOOR BOUNCE & NON-BLACK VIEW]', JSON.stringify(jumpLiveRes));
    if (
      !jumpLiveRes.hadOffTableEvt ||
      !jumpLiveRes.hadFloorBounceEvt ||
      jumpLiveRes.nonBlackSamples < 3
    ) {
      throw new Error(`Live off-table jump floor bounce / black-screen check failed: ${JSON.stringify(jumpLiveRes)}`);
    }
    await snap(page, cdp, 'v5_shot5_off_table_floor_bounce.png');

    // Finish remaining ~0.9s -> verify prompt reset, cue ball back on slate, ballInHand = 'anywhere', turn = Player 2, spin reset = 0!
    const postJumpRes = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      for (let i = 0; i < 65 && app.physics.isRunning(); i++) {
        app.physics.stepRealtime(0.02);
      }
      if (!app.physics.isRunning()) {
        app['handleShotSettled']();
      }
      window.__QA_PAUSE_RAF__ = false;
      const cb = app.physics.balls.find((b) => b.id === 0);
      return {
        stillRunning: app.physics.isRunning(),
        simDuration: app.physics.simTime,
        cbPhase: cb.phase,
        cbY: cb.pos.y,
        expectedR: cb.radius,
        ballInHand: app.rules.ballInHand,
        currentPlayer: app.rules.currentPlayer,
        tipOffsetXAfter: app.camCtrl.tipOffsetX,
        tipOffsetYAfter: app.camCtrl.tipOffsetY,
        userElevAfter: app.camCtrl.userElevationDeg,
      };
    });
    console.log('[ASSERT POST-JUMP PROMPT RESET & SPIN CLEAR]', JSON.stringify(postJumpRes));
    if (
      postJumpRes.stillRunning ||
      postJumpRes.simDuration > 2.2 ||
      postJumpRes.cbPhase !== 'stationary' ||
      Math.abs(postJumpRes.cbY - postJumpRes.expectedR) > 1e-4 ||
      postJumpRes.ballInHand !== 'anywhere' ||
      postJumpRes.currentPlayer !== 1 ||
      postJumpRes.tipOffsetXAfter !== 0 ||
      postJumpRes.tipOffsetYAfter !== 0 ||
      postJumpRes.userElevAfter !== 0
    ) {
      throw new Error(`Post-jump reset or spin reset failed: ${JSON.stringify(postJumpRes)}`);
    }

    // =========================================================================
    // 7. CAPTURE UPDATED `辅助线` MENU WITH 6 SINGLE-ROW VISUAL TILES (`光学精瞄` FIRST!)
    // =========================================================================
    await page.keyboard.press('Escape');
    await sleep(160);
    await page.click('[data-tab="aim_aids"]');
    await sleep(140);
    await snap(page, cdp, 'v5_shot6_aim_aids_optical_menu.png');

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
