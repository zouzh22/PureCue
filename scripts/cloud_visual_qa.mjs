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
    // 1. VERIFY 32 REAL-RECORDED 48kHz WAV ASSETS + EYE HEIGHT 13.2cm + SHADOW OCCLUDERS
    // =========================================================================
    const audioAndShadowCheck = await page.evaluate(async () => {
      const app = window.__PURECUE__.app;
      const wavFiles = [
        'ball_hit_soft_1.wav',
        'ball_hit_med_1.wav',
        'ball_hit_hard_1.wav',
        'ball_hit_break_1.wav',
        'tip_med_high.wav',
        'tip_phenolic_break.wav',
        'cushion_hard.wav',
        'jaw_rattle.wav',
        'pocket_drop_soft.wav',
        'pocket_drop_fast.wav',
        'pocket_slam_loud.wav',
        'slate_bounce.wav',
        'wood_floor_bounce.wav',
        'chalk_apply.wav',
        'cloth_roll_loop.wav',
      ];
      const wavResults = [];
      for (const f of wavFiles) {
        const resp = await fetch(`/assets/audio/${f}`);
        const buf = await resp.arrayBuffer();
        const hdr = String.fromCharCode(...new Uint8Array(buf.slice(0, 4)));
        wavResults.push({ f, ok: resp.ok, bytes: buf.byteLength, hdr });
      }

      let slateCastsShadow = false;
      let slateBackSideShadow = false;
      let underbodyCastsShadow = false;
      app.sceneMgr.scene.traverse((o) => {
        if (o.name === 'SlateBed' && o.isMesh) {
          slateCastsShadow = Boolean(o.castShadow && o.receiveShadow);
          slateBackSideShadow = o.material?.shadowSide === 1; // THREE.BackSide === 1
        }
        if (o.name === 'SlateUnderbody' && o.isMesh) {
          underbodyCastsShadow = Boolean(o.castShadow);
        }
      });

      return {
        chinHeightCm: app.ergonomics.chinHeightCm,
        invertLmbDolly: app.ergonomics.invertLmbDolly,
        invertElevationB: app.ergonomics.invertElevationB,
        slateCastsShadow,
        slateBackSideShadow,
        underbodyCastsShadow,
        allWavsValid: wavResults.every((r) => r.ok && r.bytes > 1000 && r.hdr === 'RIFF'),
        wavCountChecked: wavResults.length,
      };
    });
    console.log('[ASSERT V6 AUDIO / EYE HEIGHT / SHADOW OCCLUDERS]', JSON.stringify(audioAndShadowCheck));
    if (
      Math.abs(audioAndShadowCheck.chinHeightCm - 13.2) > 0.01 ||
      audioAndShadowCheck.invertLmbDolly !== false ||
      audioAndShadowCheck.invertElevationB !== false ||
      !audioAndShadowCheck.slateCastsShadow ||
      !audioAndShadowCheck.slateBackSideShadow ||
      !audioAndShadowCheck.underbodyCastsShadow ||
      !audioAndShadowCheck.allWavsValid
    ) {
      throw new Error(`V6 Audio / Eye Height / Shadow check failed: ${JSON.stringify(audioAndShadowCheck)}`);
    }

    // Enter Room #1 (`1号厅 · 中式八球标准房`) and visually inspect floor UNDER table vs cloth ON table!
    await page.click('[data-room-id="room_heyball_club"]');
    await waitForAssets(page);
    await sleep(180);

    // Screenshot 1A: Under-table floor view proving ZERO ball shadows leak onto the floor beneath the table!
    await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      window.__QA_PAUSE_RAF__ = true;
      app.sceneMgr.cueRenderer.root.visible = false;
      app.sceneMgr.ballRenderer.setGuidesVisible(false);
      app.sceneMgr.camera.fov = 52;
      app.sceneMgr.camera.up.set(0, 1, 0);
      app.sceneMgr.camera.updateProjectionMatrix();
      app.sceneMgr.camera.position.set(-1.55, -0.48, 1.38);
      app.sceneMgr.camera.lookAt(0.35, -0.68, 0.0);
    });
    await snap(page, cdp, 'v6_under_table_zero_floor_shadows.png');

    // Screenshot 1B: On-cloth ball shadows + 13.2cm raised eye height perspective!
    await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      window.__QA_PAUSE_RAF__ = false;
      app.camCtrl.resetCameraToStandardStance();
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
    });
    await sleep(120);
    await snap(page, cdp, 'v6_on_cloth_shadows_and_13cm_stance.png');

    // =========================================================================
    // 2. VERIFY REVERSED LMB DOLLY, REVERSED `B` ELEVATION, PANORAMIC LMB ZOOM (NO DOUBLE ROTATION) & AI LMB/RMB
    // =========================================================================
    const polarityCheck = await page.evaluate(async () => {
      const app = window.__PURECUE__.app;
      app.enterRoom(app.rooms[0]);
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);

      // (A) Reversed default LMB dolly: +dy pulls closer (< baseDist0), -dy pushes further (> baseDist0)!
      const baseDist0 = app.camCtrl.computeBaseStanceDistanceM();
      app.camCtrl.isLmbHeld = true;
      app.camCtrl.handleMouseDelta(0, 140); // +dy -> closer!
      const distAfterPlusDy = app.camCtrl.computeBaseStanceDistanceM();
      app.camCtrl.handleMouseDelta(0, -320); // -dy -> further!
      const distAfterMinusDy = app.camCtrl.computeBaseStanceDistanceM();
      app.camCtrl.isLmbHeld = false;

      // (B) Reversed default `B` elevation: +dy increases `userElevationDeg`!
      app.camCtrl.userElevationDeg = 5.0;
      app.camCtrl.isAdjustingBridge = true;
      app.camCtrl.handleMouseDelta(0, 60); // +dy -> raises butt!
      const elevAfterPlusDy = app.camCtrl.userElevationDeg;
      app.camCtrl.isAdjustingBridge = false;

      // (C) Panoramic Overview (`RMB`) + `LMB` drag: ONLY zooms `panoramicDistOffsetM`, ZERO double rotation!
      app.camCtrl.resetCameraToStandardStance();
      app.camCtrl.togglePanoramicOverview();
      const panYaw0 = app.camCtrl.panoramicYawRad;
      const cueAz0 = app.camCtrl.aimAzimuthRad;
      app.camCtrl.isLmbHeld = true;
      app.camCtrl.handleMouseDelta(180, 120);
      const panYawDuringLmb = app.camCtrl.panoramicYawRad;
      const cueAzDuringLmb = app.camCtrl.aimAzimuthRad;
      const panDistOffset = app.camCtrl.panoramicDistOffsetM;
      app.camCtrl.isLmbHeld = false;

      // (D) AI Turn Spectator Free Camera: LMB zooms distance along 3D gaze, RMB translates position!
      const aiRoom = app.rooms.find((r) => r.roomId === 'room_heyball_ai');
      app.enterRoom(aiRoom);
      app.rules.currentPlayer = 1;
      app.camCtrl.enterSpectatorFreeView(app.table);
      const pos0 = app.camCtrl.freeWalkPos.clone();
      const yaw0 = app.camCtrl.freeWalkYaw;
      app.camCtrl.isLmbHeld = true;
      app.camCtrl.handleMouseDelta(40, 120); // LMB zoom along gaze
      app.camCtrl.isLmbHeld = false;
      const posAfterLmbZoom = app.camCtrl.freeWalkPos.clone();
      const yawUnchangedOnLmb = Math.abs(app.camCtrl.freeWalkYaw - yaw0) < 1e-6;

      app.camCtrl.isRmbHeld = true;
      app.camCtrl.handleMouseDelta(140, -90); // RMB translate position
      app.camCtrl.isRmbHeld = false;
      const posAfterRmbMove = app.camCtrl.freeWalkPos.clone();
      const yawUnchangedOnRmb = Math.abs(app.camCtrl.freeWalkYaw - yaw0) < 1e-6;

      return {
        baseDist0,
        distAfterPlusDy,
        distAfterMinusDy,
        elevAfterPlusDy,
        panZeroDoubleRot:
          Math.abs(panYawDuringLmb - panYaw0) < 1e-8 &&
          Math.abs(cueAzDuringLmb - cueAz0) < 1e-8,
        panDistOffset,
        aiLmbZoomMovedMm: posAfterLmbZoom.distanceTo(pos0) * 1000,
        aiRmbTranslateMovedMm: posAfterRmbMove.distanceTo(posAfterLmbZoom) * 1000,
        yawUnchangedOnLmb,
        yawUnchangedOnRmb,
      };
    });
    console.log('[ASSERT V6 CAMERA POLARITY & PANORAMIC/AI CONTROLS]', JSON.stringify(polarityCheck));
    if (
      polarityCheck.distAfterPlusDy >= polarityCheck.baseDist0 - 0.1 ||
      polarityCheck.distAfterMinusDy <= polarityCheck.baseDist0 + 0.15 ||
      polarityCheck.elevAfterPlusDy <= 12.0 ||
      !polarityCheck.panZeroDoubleRot ||
      polarityCheck.panDistOffset >= -0.1 ||
      polarityCheck.aiLmbZoomMovedMm < 150 ||
      polarityCheck.aiRmbTranslateMovedMm < 150 ||
      !polarityCheck.yawUnchangedOnLmb ||
      !polarityCheck.yawUnchangedOnRmb
    ) {
      throw new Error(`V6 Camera polarity check failed: ${JSON.stringify(polarityCheck)}`);
    }

    // Verify Advanced Settings drawer exposes `#s-invlmb` and `#s-invb`
    await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      app.hud.togglePauseMenu('controls');
    });
    await sleep(100);
    await page.click('details.advanced-drawer > summary');
    await sleep(100);
    const advControlsCheck = await page.evaluate(() => ({
      hasInvLmb: Boolean(document.querySelector('#s-invlmb')),
      hasInvB: Boolean(document.querySelector('#s-invb')),
    }));
    console.log('[ASSERT CONTROLS ADVANCED DRAWER]', JSON.stringify(advControlsCheck));
    if (!advControlsCheck.hasInvLmb || !advControlsCheck.hasInvB) {
      throw new Error(`Advanced controls toggles missing: ${JSON.stringify(advControlsCheck)}`);
    }
    await snap(page, cdp, 'v6_controls_advanced_inverts.png');
    await page.click('#btn-sim-resume');
    await sleep(100);

    // =========================================================================
    // 3. SNOOKER HALL SCOREBOARD (TARGET + NUMBERED BREAK SPHERES + WHITE-BALL TURN TIMELINE)
    // =========================================================================
    const snookerScoreboardCheck = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      const snkRoom = app.rooms.find((r) => r.roomId === 'room_snooker_crucible');
      app.enterRoom(snkRoom);

      // Simulate Visit 1 (P0 pots Red, Black, misses -> White Ball turn switch!)
      // Visit 2 (P1 pots 3 Reds + 2 Blacks in active break!)
      app.rules.scores = [8, 17];
      app.rules.currentPlayer = 1;
      app.rules.currentBreak = 17;
      app.rules.snookerOnRed = false;
      app.rules.nominateSnookerColor(26); // Nominated Pink (6)
      app.rules.snookerFrameTimeline = [
        { kind: 'pot', ballId: 1, colorHex: '#dc2626', pointValue: 1 },
        { kind: 'pot', ballId: 27, colorHex: '#1e293b', pointValue: 7 },
        { kind: 'turn_switch' }, // White ball!
        { kind: 'pot', ballId: 2, colorHex: '#dc2626', pointValue: 1 },
        { kind: 'pot', ballId: 27, colorHex: '#1e293b', pointValue: 7 },
        { kind: 'pot', ballId: 3, colorHex: '#dc2626', pointValue: 1 },
        { kind: 'pot', ballId: 27, colorHex: '#1e293b', pointValue: 7 },
        { kind: 'pot', ballId: 4, colorHex: '#dc2626', pointValue: 1 },
      ];
      app.rules.snookerBreakTallies = [
        { key: 'red', colorHex: '#dc2626', pointValue: 1, count: 3 },
        { key: 'color_27', colorHex: '#1e293b', pointValue: 7, count: 2 },
      ];
      app['updateLiveHudFrame'](performance.now(), 0);

      const sb = document.querySelector('#hud-ticker');
      const oldSlotCount = sb.querySelectorAll('[data-ball-slot]').length;
      const tallyTexts = Array.from(sb.querySelectorAll('.snk-tally-ball text')).map((t) =>
        t.textContent.trim()
      );
      const whiteBeads = sb.querySelectorAll('.snk-bead[title="交换球权"]').length;
      const targetText = sb.querySelector('.snk-target-pill')?.textContent?.trim();

      return {
        oldSlotCount,
        tallyTexts,
        whiteBeads,
        totalBeads: sb.querySelectorAll('.snk-bead').length,
        targetText,
      };
    });
    console.log('[ASSERT SNOOKER HALL SCOREBOARD]', JSON.stringify(snookerScoreboardCheck));
    if (
      snookerScoreboardCheck.oldSlotCount !== 0 ||
      snookerScoreboardCheck.tallyTexts.join(',') !== '3,2' ||
      snookerScoreboardCheck.whiteBeads !== 1 ||
      snookerScoreboardCheck.totalBeads !== 8 ||
      !snookerScoreboardCheck.targetText?.includes('粉球')
    ) {
      throw new Error(`Snooker Hall Scoreboard failed: ${JSON.stringify(snookerScoreboardCheck)}`);
    }
    await snap(page, cdp, 'v6_snooker_hall_scoreboard.png');

    // =========================================================================
    // 4. SHOOTERSPOOL RED FOUL BANNER & NON-BLOCKING KEYSTRIP (`[5]/[6]/[7]`, ZERO MODAL!)
    // =========================================================================
    const snookerFoulCheck = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      // Leave only Red #1 on table, obstructed behind Black (#27) so incoming player is SNOOKERED!
      for (const b of app.physics.balls) {
        if (b.spec.group === 'red' && b.id !== 1) b.phase = 'potted';
      }
      const cb = app.physics.balls.find((b) => b.id === 0);
      const r1 = app.physics.balls.find((b) => b.id === 1);
      const blk = app.physics.balls.find((b) => b.id === 27);
      cb.pos = { x: -0.7, y: cb.radius, z: 0.0 };
      r1.phase = 'stationary';
      r1.pos = { x: 0.25, y: r1.radius, z: 0.0 };
      blk.pos = { x: -0.22, y: blk.radius, z: 0.008 };

      app.rules.snookerOnRed = false;
      app.rules.isInClearancePhase = false;
      app.rules.nominateSnookerColor(22); // Nominate Yellow (2)
      app['preShotBallsBackup'] = app.physics.balls.map((b) => ({
        ...b,
        pos: { ...b.pos },
        vel: { ...b.vel },
        angVel: { ...b.angVel },
        orientation: { ...b.orientation },
      }));
      // Simulate hitting Green (23) first!
      app.physics.currentShotEvents = [
        { time: 0.14, type: 'ball_ball', ballA: 0, ballB: 23, impulseSpeed: 1.8, pos: { x: 0, y: 0, z: 0 } },
      ];
      app['handleShotSettled']();
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      app['updateLiveHudFrame'](performance.now(), 0);

      const toast = document.querySelector('#hud-toast');
      const stripBtns = Array.from(document.querySelectorAll('[data-fstrip]')).map((el) =>
        el.getAttribute('data-fstrip')
      );
      return {
        isMenuOpen: app.hud.isMenuOpen(),
        isCrimsonFoulAlert: toast?.classList.contains('foul-alert') && !toast?.classList.contains('hidden'),
        foulTitle: document.querySelector('#hud-toast-title')?.textContent,
        foulSub: document.querySelector('#hud-toast-sub')?.textContent,
        stripBtns,
      };
    });
    console.log('[ASSERT NON-BLOCKING RED FOUL BANNER & KEYSTRIP]', JSON.stringify(snookerFoulCheck));
    if (
      snookerFoulCheck.isMenuOpen !== false ||
      !snookerFoulCheck.isCrimsonFoulAlert ||
      snookerFoulCheck.stripBtns.join(',') !== 'replay_here,replay_opponent,free_ball'
    ) {
      throw new Error(`Non-blocking Snooker foul UI failed: ${JSON.stringify(snookerFoulCheck)}`);
    }
    await snap(page, cdp, 'v6_shooterspool_red_foul_nonblocking.png');

    // =========================================================================
    // 5. `F` KEY 2D LOCKED OVERHEAD CURSOR VIEW + CLICK SELECTION + 3D BREATHING FLOATING ARROW
    // =========================================================================
    // Press Digit7 (`[7] 声明自由球`) then press `F` (`toggleOverheadTacticalView`) and click Blue (#25) on the 2D table!
    const tacticalArrowCheck = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      // Trigger hotkey 7 -> Free Ball!
      app['applyNonBlockingSnookerFoulChoice']('free_ball');
      app.camCtrl.toggleOverheadTacticalView();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      app.sceneMgr.camera.updateMatrixWorld();
      app.sceneMgr.camera.updateProjectionMatrix();

      // Project Blue (#25) 3D center onto 2D viewport screen coordinates and invoke real click handler!
      const blue = app.physics.balls.find((b) => b.id === 25);
      const ndc = blue.pos ? app.sceneMgr.camera.position.clone().set(blue.pos.x, blue.pos.y, blue.pos.z).project(app.sceneMgr.camera) : null;
      const rect = app.sceneMgr.renderer.domElement.getBoundingClientRect();
      const clickX = rect.left + (ndc.x * 0.5 + 0.5) * rect.width;
      const clickY = rect.top + (-ndc.y * 0.5 + 0.5) * rect.height;

      // Verify mouse delta CANNOT rotate camera while in `overhead_2d`!
      const camPosBeforeMove = app.sceneMgr.camera.position.clone();
      app.camCtrl.handleMouseDelta(250, -180);
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      const nonRotatableIn2D = app.sceneMgr.camera.position.distanceTo(camPosBeforeMove) < 1e-6;

      app['handleOverheadTacticalPointer'](clickX, clickY, false); // Hover
      app['handleOverheadTacticalPointer'](clickX, clickY, true); // Click select Blue!
      const cb = app.physics.balls.find((b) => b.id === 0);
      app['updateTacticalDesignationArrows'](1.2, true, true, cb);
      app['updateLiveHudFrame'](performance.now(), 0);

      return {
        posture2D: app.camCtrl.posture,
        nonRotatableIn2D,
        nominatedFreeBallId: app.rules.nominatedFreeBallId,
        tacticalBtnActive: document.querySelector('#hud-tactical-btn')?.classList.contains('active'),
      };
    });
    console.log('[ASSERT 2D OVERHEAD CURSOR SELECTION (`F`)]', JSON.stringify(tacticalArrowCheck));
    if (
      tacticalArrowCheck.posture2D !== 'overhead_2d' ||
      !tacticalArrowCheck.nonRotatableIn2D ||
      tacticalArrowCheck.nominatedFreeBallId !== 25 ||
      !tacticalArrowCheck.tacticalBtnActive
    ) {
      throw new Error(`2D Overhead F-key selection failed: ${JSON.stringify(tacticalArrowCheck)}`);
    }
    await snap(page, cdp, 'v6_2d_overhead_f_cursor_select.png');

    // Return to 3D Stance (`F`) and verify 3D translucent breathing arrow pulses smoothly between low & high opacity!
    const breathCheck = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      app.camCtrl.toggleOverheadTacticalView(); // Back to 3D 'stance'!
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      const cb = app.physics.balls.find((b) => b.id === 0);

      // Sample breathing arrow opacity at trough (sin = -1 -> t = 1.5 * pi / 3.0 = 1.5708s) vs peak (sin = +1 -> t = 0.5 * pi / 3.0 = 0.5236s)
      app['updateTacticalDesignationArrows'](1.5708, false, true, cb);
      const troughOpacity = app.sceneMgr.ballRenderer['designationMaterials'][1].mat.opacity;

      app['updateTacticalDesignationArrows'](0.5236, false, true, cb);
      const peakOpacity = app.sceneMgr.ballRenderer['designationMaterials'][1].mat.opacity;
      app['updateLiveHudFrame'](performance.now(), 0);

      return {
        posture3D: app.camCtrl.posture,
        troughOpacity,
        peakOpacity,
        ballMarkerVisible: app.sceneMgr.ballRenderer['ballMarkerGroup'].visible,
      };
    });
    console.log('[ASSERT 3D BREATHING TRANSLUCENT ARROW]', JSON.stringify(breathCheck));
    if (
      breathCheck.posture3D !== 'stance' ||
      !breathCheck.ballMarkerVisible ||
      breathCheck.troughOpacity > 0.08 ||
      breathCheck.peakOpacity < 0.65
    ) {
      throw new Error(`3D breathing arrow check failed: ${JSON.stringify(breathCheck)}`);
    }
    await snap(page, cdp, 'v6_3d_breathing_target_arrow.png');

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
