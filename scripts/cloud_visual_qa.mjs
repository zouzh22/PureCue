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
    // 1. VERIFY OPENING BILLIARD ROOM LOBBY (`球房大厅` — 8 Preset Rooms + `+ 新建球房`)
    // =========================================================================
    const lobbyCheck = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      let hasSolidCadTable = false;
      app.sceneMgr.scene.traverse((o) => {
        if (o.name && o.name.startsWith('SolidCadTable_')) hasSolidCadTable = true;
      });
      const roomCards = Array.from(document.querySelectorAll('[data-room-id]')).map((el) =>
        el.getAttribute('data-room-id')
      );
      return {
        roomCount: app.rooms.length,
        roomCardsCount: roomCards.length,
        defaultRoomName: app.activeRoom.roomName,
        hasNewRoomBtn: Boolean(document.querySelector('#om-new-room')),
        hasSolidCadTable,
        gamma: app.ergonomics.strokePowerCurveGamma,
        chinHeightCm: app.ergonomics.chinHeightCm,
      };
    });
    console.log('[ASSERT V5.2 ROOM LOBBY]', JSON.stringify(lobbyCheck));
    if (
      lobbyCheck.roomCount !== 8 ||
      lobbyCheck.roomCardsCount !== 8 ||
      !lobbyCheck.hasNewRoomBtn ||
      !lobbyCheck.hasSolidCadTable ||
      Math.abs(lobbyCheck.gamma - 1.0) > 0.001
    ) {
      throw new Error(`V5.2 Room Lobby check failed: ${JSON.stringify(lobbyCheck)}`);
    }
    await snap(page, cdp, 'v5_2_room_lobby.png');

    // =========================================================================
    // 2. OPEN VISUAL ROOM ARCHITECT (`⚙` ON ROOM #2 -> SEAT VS MATCHUP & RULES)
    // =========================================================================
    await page.click('[data-room-edit="room_heyball_ai"]');
    await sleep(160);
    const archCheck = await page.evaluate(() => {
      return {
        roomTitleVal: document.querySelector('#rm-title-in')?.value,
        discTiles: document.querySelectorAll('[data-rdisc]').length,
        seatInputs: Array.from(document.querySelectorAll('[data-seat-name]')).map((i) => i.value),
        hasSwapBtn: Boolean(document.querySelector('#rm-swap-seats')),
      };
    });
    console.log('[ASSERT ROOM ARCHITECT]', JSON.stringify(archCheck));
    if (
      archCheck.discTiles !== 8 ||
      archCheck.seatInputs.length !== 2 ||
      !archCheck.hasSwapBtn
    ) {
      throw new Error(`Room Architect UI check failed: ${JSON.stringify(archCheck)}`);
    }
    await snap(page, cdp, 'v5_2_room_architect.png');

    // Return to Room Lobby & enter Room #1 (`1号厅 · 中式八球标准房`)
    await page.click('#btn-goto-mainmenu');
    await sleep(120);
    await page.click('[data-room-id="room_heyball_club"]');
    await waitForAssets(page);
    await sleep(180);

    // =========================================================================
    // 3. VERIFY TOP-CENTER SHOOTERSPOOL GRAPHICAL 15-BALL SCOREBOARD (`打进一个有一个变空`)
    // =========================================================================
    const scoreboardCheck = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      // Pot 2 solids (#1, #3) and 2 stripes (#11, #14) and lock groups (`solids` vs `stripes`)
      for (const id of [1, 3, 11, 14]) {
        const b = app.physics.balls.find((x) => x.id === id);
        if (b) b.phase = 'potted';
      }
      app.rules.isBreakShot = false;
      app.rules.ballInHand = false;
      app.rules.poolOpenTable = false;
      app.rules.playerGroups = ['solids', 'stripes'];
      app.sceneMgr.ballRenderer.syncFromPhysics(app.physics.balls, app.table, false);
      app['updateLiveHudFrame'](performance.now(), 0);

      const sb = document.querySelector('#hud-ticker');
      const rect = sb.getBoundingClientRect();
      const slots = Array.from(sb.querySelectorAll('[data-ball-slot]'));
      const emptyIds = slots
        .filter((el) => el.classList.contains('empty'))
        .map((el) => Number(el.getAttribute('data-ball-slot')))
        .sort((a, b) => a - b);
      const rawText = sb.textContent.replace(/\s+/g, ' ').trim();

      return {
        centerOffsetPx: Math.abs(rect.left + rect.width * 0.5 - window.innerWidth * 0.5),
        topPx: rect.top,
        totalSlots: slots.length,
        emptyIds,
        hasNoVerboseWords:
          !rawText.includes('中式八球') &&
          !rawText.includes('开放台') &&
          !rawText.includes('全色'),
        rawText,
      };
    });
    console.log('[ASSERT TOP-CENTER 15-BALL SCOREBOARD]', JSON.stringify(scoreboardCheck));
    if (
      scoreboardCheck.centerOffsetPx > 3.0 ||
      scoreboardCheck.topPx > 24 ||
      scoreboardCheck.totalSlots !== 15 ||
      scoreboardCheck.emptyIds.join(',') !== '1,3,11,14' ||
      !scoreboardCheck.hasNoVerboseWords
    ) {
      throw new Error(`Top-center 15-ball scoreboard failed: ${JSON.stringify(scoreboardCheck)}`);
    }
    await snap(page, cdp, 'v5_2_top_scoreboard_15balls.png');

    // =========================================================================
    // 4. FROZEN-TO-RAIL CUE CLEARANCE: TOPSPIN (`打高杆`) LOWERS CUE BUTT NEARLY FLAT!
    // =========================================================================
    const railSpinCheck = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      const cb = app.physics.balls.find((b) => b.id === 0);
      const R = cb.radius;
      // Place cue ball frozen 2mm off the head cushion (-hx), aiming straight down-table (+X, azimuth = 0)
      cb.pos = { x: -app.table.playLength * 0.5 + R + 0.002, y: R, z: 0.14 };
      app.camCtrl.aimAzimuthRad = 0;
      app.camCtrl.userElevationDeg = 0;

      // (a) Center ball (tipOffsetY = 0)
      app.camCtrl.tipOffsetX = 0;
      app.camCtrl.tipOffsetY = 0;
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      const centerForcedDeg = app.camCtrl.effectiveElevationDeg;

      // (b) Low Draw (tipOffsetY = -0.55)
      app.camCtrl.tipOffsetY = -0.55;
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      const drawForcedDeg = app.camCtrl.effectiveElevationDeg;

      // (c) High Topspin Follow (tipOffsetY = +0.85 -> lowers cue butt nearly flat!)
      app.camCtrl.tipOffsetY = 0.85;
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      app.sceneMgr.setOverheadLampVisible(false);
      const topspinForcedDeg = app.camCtrl.effectiveElevationDeg;

      app.sceneMgr.ballRenderer.syncFromPhysics(app.physics.balls, app.table, false);
      app.sceneMgr.cueRenderer.updatePose(
        cb.pos,
        cb.radius,
        app.camCtrl.aimAzimuthRad,
        topspinForcedDeg,
        0,
        0.85,
        0,
        true
      );
      const pred = app.physics.predictAimTrajectory(
        {
          cueBallId: 0,
          aimAzimuthRad: 0,
          elevationDeg: topspinForcedDeg,
          tipOffsetX: 0,
          tipOffsetY: 0.85,
          cueSpeedMs: 2.6,
        },
        app.activeCue
      );
      app.sceneMgr.ballRenderer.updateTrainingGuides(
        cb.pos,
        0,
        pred,
        app.trainingAids,
        app.table
      );

      return { centerForcedDeg, drawForcedDeg, topspinForcedDeg };
    });
    console.log('[ASSERT FROZEN-RAIL TOPSPIN CLEARANCE]', JSON.stringify(railSpinCheck));
    if (
      railSpinCheck.centerForcedDeg < 15.0 ||
      railSpinCheck.topspinForcedDeg > 5.6 ||
      railSpinCheck.drawForcedDeg < railSpinCheck.centerForcedDeg + 5.0
    ) {
      throw new Error(`Frozen-rail topspin clearance failed: ${JSON.stringify(railSpinCheck)}`);
    }
    await snap(page, cdp, 'v5_2_frozen_rail_topspin_flat.png');

    // =========================================================================
    // 5. ASSERT LMB DOLLY + RMB PANORAMIC OVERVIEW + `S + LMB` MICRO-LOOK ONLY IN `S`
    // =========================================================================
    const mouseControlsCheck = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      app.enterRoom(app.rooms[0]);
      const cb = app.physics.balls.find((b) => b.id === 0);
      cb.pos = { x: -0.45, y: cb.radius, z: 0.05 };
      app.camCtrl.aimAzimuthRad = 0.08;
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      app.sceneMgr.setOverheadLampVisible(false);
      const baseDist0 = app.camCtrl.computeBaseStanceDistanceM();

      // (A) Hold LMB outside 'S' + push mouse forward (-160) & pull back (+380): moves distance, ZERO micro-look!
      app.camCtrl.isLmbHeld = true;
      app.camCtrl.handleMouseDelta(0, -160);
      const nearDist = app.camCtrl.computeBaseStanceDistanceM();
      const microWhileNoS =
        Math.abs(app.camCtrl.headMicroYawRad) + Math.abs(app.camCtrl.headMicroPitchDeg);
      app.camCtrl.handleMouseDelta(0, 380);
      const farDist = app.camCtrl.computeBaseStanceDistanceM();
      app.camCtrl.isLmbHeld = false;

      // (B) Hold 'S' + LMB -> adjusts headMicroYaw/Pitch while cue azimuth stays 100% locked; releasing 'S' decays to 0!
      const lockedAz = app.camCtrl.aimAzimuthRad;
      app.camCtrl.beginManualStroke();
      app.camCtrl.isLmbHeld = true;
      app.camCtrl.isHeadMicroLooking = true;
      app.camCtrl.handleMouseDelta(90, 65);
      const microYawInS = app.camCtrl.headMicroYawRad;
      const microPitchInS = app.camCtrl.headMicroPitchDeg;
      const azLockedInS = Math.abs(app.camCtrl.aimAzimuthRad - lockedAz) < 1e-8;
      app.camCtrl.isLmbHeld = false;
      app.camCtrl.isHeadMicroLooking = false;
      app.camCtrl.isStrokingMode = false;
      for (let i = 0; i < 40; i++) {
        app.camCtrl.update(0.02, app.physics.balls, 0, app.table, true, false);
      }
      const microAfterReleaseS =
        Math.abs(app.camCtrl.headMicroYawRad) + Math.abs(app.camCtrl.headMicroPitchDeg);

      // (C) RMB click toggles Panoramic Full-Table Overview while preserving cue aim!
      app.camCtrl.resetCameraToStandardStance();
      app.camCtrl.togglePanoramicOverview();
      app.camCtrl.handleMouseDelta(210, 40);
      const panActive = app.camCtrl.isPanoramicOverview;
      const azPreservedInPan = Math.abs(app.camCtrl.aimAzimuthRad - lockedAz) < 1e-8;
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      app.sceneMgr.setOverheadLampVisible(false);

      return {
        baseDist0,
        nearDist,
        farDist,
        microWhileNoS,
        microYawInS,
        microPitchInS,
        azLockedInS,
        microAfterReleaseS,
        panActive,
        azPreservedInPan,
        panCamY: app.sceneMgr.camera.position.y,
      };
    });
    console.log('[ASSERT LMB DOLLY / S+LMB MICRO / RMB PANORAMA]', JSON.stringify(mouseControlsCheck));
    if (
      mouseControlsCheck.nearDist >= mouseControlsCheck.baseDist0 - 0.15 ||
      mouseControlsCheck.farDist <= mouseControlsCheck.baseDist0 + 0.35 ||
      mouseControlsCheck.microWhileNoS !== 0 ||
      mouseControlsCheck.microYawInS < 0.08 ||
      mouseControlsCheck.microPitchInS < 3.5 ||
      !mouseControlsCheck.azLockedInS ||
      mouseControlsCheck.microAfterReleaseS > 0.01 ||
      !mouseControlsCheck.panActive ||
      !mouseControlsCheck.azPreservedInPan ||
      mouseControlsCheck.panCamY < 1.3
    ) {
      throw new Error(`Mouse controls check failed: ${JSON.stringify(mouseControlsCheck)}`);
    }
    await snap(page, cdp, 'v5_2_panoramic_overview.png');

    // =========================================================================
    // 6. ASSERT AI TURN = SPECTATOR FREE CAMERA (ZERO LOCK ONTO AI CUE, ZERO 1-FRAME SNAP)
    // =========================================================================
    const aiFreeCamCheck = await page.evaluate(async () => {
      const app = window.__PURECUE__.app;
      const aiRoom = app.rooms.find((r) => r.roomId === 'room_heyball_ai');
      app.enterRoom(aiRoom);
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      const posBeforeSwitch = app.sceneMgr.camera.position.clone();
      const humanSavedAz = app.camCtrl.aimAzimuthRad;

      // Simulate human miss handing turn to AI (Seat 1)
      app.rules.currentPlayer = 1;
      app['maybeScheduleAITurn']();
      app.camCtrl.update(0.001, app.physics.balls, 0, app.table, false, false);
      const posFrame0DeltaMm = app.sceneMgr.camera.position.distanceTo(posBeforeSwitch) * 1000;

      // Wait ~760ms so AI enters its 3D cue feathering/backswing animation (`aiCuePose.active === true`)
      await new Promise((r) => setTimeout(r, 760));
      const yawBeforeFreeLook = app.camCtrl.freeWalkYaw;
      app.camCtrl.handleMouseDelta(180, -35);
      for (let i = 0; i < 12; i++) {
        app.camCtrl.update(0.025, app.physics.balls, 0, app.table, false, false);
      }
      const cb = app.physics.balls.find((b) => b.id === 0);
      if (app.aiCuePose.active && cb) {
        app.sceneMgr.cueRenderer.updatePose(
          cb.pos,
          cb.radius,
          app.aiCuePose.aimAzimuthRad,
          app.aiCuePose.elevationDeg,
          app.aiCuePose.tipOffsetX,
          app.aiCuePose.tipOffsetY,
          app.aiCuePose.pullBackMeters,
          true
        );
      }

      return {
        postureDuringAi: app.camCtrl.posture,
        posFrame0DeltaMm,
        yawRotatedFreely: Math.abs(app.camCtrl.freeWalkYaw - yawBeforeFreeLook) > 0.25,
        humanAimUntouched: Math.abs(app.camCtrl.aimAzimuthRad - humanSavedAz) < 1e-6,
        aiCueVisible: app.sceneMgr.cueRenderer.root.visible,
      };
    });
    console.log('[ASSERT AI TURN FREE CAMERA]', JSON.stringify(aiFreeCamCheck));
    if (
      aiFreeCamCheck.postureDuringAi !== 'free_walk' ||
      aiFreeCamCheck.posFrame0DeltaMm > 15.0 ||
      !aiFreeCamCheck.yawRotatedFreely ||
      !aiFreeCamCheck.humanAimUntouched
    ) {
      throw new Error(`AI Turn Free Camera failed: ${JSON.stringify(aiFreeCamCheck)}`);
    }
    await snap(page, cdp, 'v5_2_ai_turn_free_cam.png');

    // =========================================================================
    // 7. ASSERT LIVE-SHOT CUE-BALL FRUSTUM KEEPER + CALM TURN-SWITCH ORBITAL GLIDE
    // =========================================================================
    const motionCheck = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      window.__QA_PAUSE_RAF__ = true;
      app.enterRoom(app.rooms[0]);

      // Set up a violent close-range stun-draw cut shot so cue ball whips rapidly sideways AND backward!
      for (const b of app.physics.balls) {
        if (b.id !== 0 && b.id !== 1) b.phase = 'potted';
      }
      const cb = app.physics.balls.find((b) => b.id === 0);
      const b1 = app.physics.balls.find((b) => b.id === 1);
      cb.pos = { x: -0.45, y: cb.radius, z: 0.0 };
      b1.phase = 'stationary';
      b1.pos = { x: -0.05, y: b1.radius, z: 0.026 };
      app.camCtrl.aimAzimuthRad = 0;
      app.camCtrl.tipOffsetX = 0.35;
      app.camCtrl.tipOffsetY = -0.82;
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      app.sceneMgr.setOverheadLampVisible(false);

      app['fireLiveShot'](7.2, 0);

      let maxAbsNdcX = 0;
      let maxAbsNdcY = 0;
      let behindCameraFrames = 0;

      for (let f = 0; f < 220 && app.physics.isRunning(); f++) {
        app.physics.stepRealtime(0.016);
        app.camCtrl.updateDuringLiveShot(
          0.016,
          app.physics.simTime,
          app.physics.balls,
          0,
          app.table
        );
        if (cb.phase !== 'potted' && cb.phase !== 'off_table') {
          app.sceneMgr.camera.updateMatrixWorld();
          app.sceneMgr.camera.updateProjectionMatrix();
          const proj = app.sceneMgr.camera.position
            .clone()
            .set(cb.pos.x, cb.pos.y, cb.pos.z)
            .project(app.sceneMgr.camera);
          if (proj.z > 1.0) behindCameraFrames++;
          maxAbsNdcX = Math.max(maxAbsNdcX, Math.abs(proj.x));
          maxAbsNdcY = Math.max(maxAbsNdcY, Math.abs(proj.y));
        }
      }

      // Now test a full ~175° turn-switch glide (`beginPostShotCameraGlide(true)`)
      const endShotPos = app.sceneMgr.camera.position.clone();
      app.camCtrl.beginPostShotCameraGlide(true);
      app.camCtrl.resetSpinAndElevation();
      app.camCtrl.aimAzimuthRad = Math.PI * 0.96; // Opposite direction!
      app.camCtrl.update(0.001, app.physics.balls, 0, app.table, true, false);
      const glideFrame0JumpMm = app.sceneMgr.camera.position.distanceTo(endShotPos) * 1000;
      const resolvedTurnGlideSec = app.camCtrl['glideDuration'];

      // Step halfway (~0.95s) and verify camera is still calmly mid-glide
      for (let k = 0; k < 45; k++) {
        app.camCtrl.update(0.02, app.physics.balls, 0, app.table, true, false);
      }
      const stillGlidingAt09s = app.camCtrl.isGlidingToStance;

      window.__QA_PAUSE_RAF__ = false;
      return {
        behindCameraFrames,
        maxAbsNdcX,
        maxAbsNdcY,
        glideFrame0JumpMm,
        resolvedTurnGlideSec,
        stillGlidingAt09s,
      };
    });
    console.log('[ASSERT FRUSTUM KEEPER & CALM TURN GLIDE]', JSON.stringify(motionCheck));
    if (
      motionCheck.behindCameraFrames > 0 ||
      motionCheck.maxAbsNdcX > 0.88 ||
      motionCheck.maxAbsNdcY > 0.88 ||
      motionCheck.glideFrame0JumpMm > 5.0 ||
      motionCheck.resolvedTurnGlideSec < 1.8 ||
      !motionCheck.stillGlidingAt09s
    ) {
      throw new Error(`Motion / frustum / turn-glide check failed: ${JSON.stringify(motionCheck)}`);
    }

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
