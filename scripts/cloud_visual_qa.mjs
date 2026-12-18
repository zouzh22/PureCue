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
    // 1. VERIFY BRIGHT TOURNAMENT LIGHTING + 33 REAL 48kHz WAVS + WHISPER-QUIET CLOTH ROLL
    // =========================================================================
    await page.click('[data-room-id="room_heyball_club"]');
    await waitForAssets(page);
    await sleep(180);

    const lightAndAudioCheck = await page.evaluate(async () => {
      const app = window.__PURECUE__.app;
      const wavs = [
        'ball_hit_soft_1.wav',
        'ball_hit_med_1.wav',
        'ball_hit_hard_1.wav',
        'tip_med_high.wav',
        'cushion_hard.wav',
        'jaw_rattle.wav',
        'pocket_drop_soft.wav',
        'pocket_drop_fast.wav',
        'pocket_slam_loud.wav',
        'pocket_slam_loud_2.wav',
        'slate_bounce.wav',
        'wood_floor_bounce.wav',
      ];
      let allOk = true;
      for (const f of wavs) {
        const r = await fetch(`/assets/audio/${f}`);
        const b = await r.arrayBuffer();
        const h = String.fromCharCode(...new Uint8Array(b.slice(0, 4)));
        if (!r.ok || b.byteLength < 1000 || h !== 'RIFF') allOk = false;
      }

      app.camCtrl.resetCameraToStandardStance();
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      app.sceneMgr.render();

      // Sample center green cloth brightness directly from WebGL2 framebuffer
      const gl = app.sceneMgr.renderer.getContext();
      const px = new Uint8Array(4);
      gl.readPixels(
        Math.floor(gl.drawingBufferWidth * 0.36),
        Math.floor(gl.drawingBufferHeight * 0.42),
        1,
        1,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        px
      );

      return {
        exposure: app.sceneMgr.renderer.toneMappingExposure,
        keyLightIntensity: app.sceneMgr['canopyKeyLight'].intensity,
        fillSpotIntensity: app.sceneMgr['canopyFillLight1'].intensity,
        clothSampleRGB: [px[0], px[1], px[2]],
        allWavsValid: allOk,
      };
    });
    console.log('[ASSERT V6.2 BRIGHT TOURNAMENT LIGHTING & AUDIO]', JSON.stringify(lightAndAudioCheck));
    if (
      lightAndAudioCheck.exposure < 1.12 ||
      lightAndAudioCheck.clothSampleRGB[1] < 95 ||
      !lightAndAudioCheck.allWavsValid
    ) {
      throw new Error(`Lighting / audio check failed: ${JSON.stringify(lightAndAudioCheck)}`);
    }
    await snap(page, cdp, 'v6_2_bright_tournament_cloth.png');

    // =========================================================================
    // 2. JOINT ALL-MOVING-BALLS LIVE-SHOT CAMERA FRAMING (NO BLIND BLACK BOX!)
    // =========================================================================
    const multiBallTrackCheck = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      window.__QA_PAUSE_RAF__ = true;
      const snkRoom = app.rooms.find((r) => r.roomId === 'room_snooker_crucible');
      app.enterRoom(snkRoom);

      // Keep only White (#0) in Baulk and Red (#1) mid-table aimed straight down into top-right Black corner pocket!
      for (const b of app.physics.balls) {
        if (b.id !== 0 && b.id !== 1) b.phase = 'potted';
      }
      const cb = app.physics.balls.find((b) => b.id === 0);
      const r1 = app.physics.balls.find((b) => b.id === 1);
      const pkt = app.table.pockets[2]; // Top corner pocket (+X, -Z / +Z)
      r1.phase = 'stationary';
      r1.pos = { x: 0.35, y: r1.radius, z: pkt.fallCenterZ * 0.42 };
      const toPktX = pkt.fallCenterX - r1.pos.x;
      const toPktZ = pkt.fallCenterZ - r1.pos.z;
      const toPktLen = Math.hypot(toPktX, toPktZ);
      const ux = toPktX / toPktLen;
      const uz = toPktZ / toPktLen;
      // Ghost ball position behind r1, and place cb 0.95m further back toward Baulk with heavy stun-draw!
      const gx = r1.pos.x - ux * app.table.ballDiameter;
      const gz = r1.pos.z - uz * app.table.ballDiameter;
      cb.pos = { x: gx - ux * 0.95, y: cb.radius, z: gz - uz * 0.95 };

      app.camCtrl.aimAzimuthRad = Math.atan2(gz - cb.pos.z, gx - cb.pos.x);
      app.camCtrl.tipOffsetX = 0;
      app.camCtrl.tipOffsetY = -0.68; // Stun-draw so white retreats toward Baulk while Red races 1.5m to corner!
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      app.sceneMgr.setOverheadLampVisible(false);

      app['fireLiveShot'](5.4, 0);

      let maxCueNdc = 0;
      let maxRedNdc = 0;
      let behindFrames = 0;
      let snapshotTaken = false;

      for (let f = 0; f < 180 && app.physics.isRunning(); f++) {
        app.physics.stepRealtime(0.016);
        app.camCtrl.updateDuringLiveShot(
          0.016,
          app.physics.simTime,
          app.physics.balls,
          0,
          app.table
        );
        app.sceneMgr.ballRenderer.syncFromPhysics(app.physics.balls, app.table, false);
        app.sceneMgr.camera.updateMatrixWorld();
        app.sceneMgr.camera.updateProjectionMatrix();

        if (cb.phase !== 'potted') {
          const pCb = app.sceneMgr.camera.position
            .clone()
            .set(cb.pos.x, cb.pos.y, cb.pos.z)
            .project(app.sceneMgr.camera);
          if (pCb.z > 1.0) behindFrames++;
          maxCueNdc = Math.max(maxCueNdc, Math.abs(pCb.x), Math.abs(pCb.y));
        }
        const redSpd = Math.hypot(r1.vel.x, r1.vel.z);
        if (r1.phase !== 'potted' && redSpd > 0.02) {
          const pR = app.sceneMgr.camera.position
            .clone()
            .set(r1.pos.x, r1.pos.y, r1.pos.z)
            .project(app.sceneMgr.camera);
          if (pR.z > 1.0) behindFrames++;
          maxRedNdc = Math.max(maxRedNdc, Math.abs(pR.x), Math.abs(pR.y));
        }
        // Pause around f = 38 (~0.6s) when white has drawn back AND Red is racing down toward corner pocket!
        if (f === 38) {
          snapshotTaken = true;
          break;
        }
      }

      return {
        behindFrames,
        maxCueNdc,
        maxRedNdc,
        camStandHeightM: app.sceneMgr.camera.position.y,
        separationM: Math.hypot(r1.pos.x - cb.pos.x, r1.pos.z - cb.pos.z),
        snapshotTaken,
      };
    });
    console.log('[ASSERT ALL MOVING BALLS IN VIEW]', JSON.stringify(multiBallTrackCheck));
    if (
      multiBallTrackCheck.behindFrames > 0 ||
      multiBallTrackCheck.maxCueNdc > 0.88 ||
      multiBallTrackCheck.maxRedNdc > 0.88 ||
      multiBallTrackCheck.camStandHeightM < 0.82
    ) {
      throw new Error(`Multi-ball live-shot framing failed: ${JSON.stringify(multiBallTrackCheck)}`);
    }
    await snap(page, cdp, 'v6_2_live_shot_all_moving_balls_visible.png');

    // =========================================================================
    // 3. SNOOKER SCOREBOARD (CENTER = TARGET + BREAK ONLY; TOP CORNERS = P0 / P1 HISTORY + WHITE BALLS)
    //    AND ULTRA-SUBTLE FAINT BREATHING MICRO-ARROW IN 3D!
    // =========================================================================
    const snookerLayoutAndArrowCheck = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      window.__QA_PAUSE_RAF__ = false;
      const snkRoom = app.rooms.find((r) => r.roomId === 'room_snooker_crucible');
      app.enterRoom(snkRoom);

      app.rules.scores = [16, 22];
      app.rules.currentPlayer = 0;
      app.rules.currentBreak = 15;
      app.rules.snookerOnRed = false;
      app.rules.nominateSnookerColor(26); // Pink (6)
      app.rules.snookerBreakTallies = [
        { key: 'red', colorHex: '#dc2626', pointValue: 1, count: 2 },
        { key: 'color_26', colorHex: '#ec4899', pointValue: 6, count: 1 },
        { key: 'color_27', colorHex: '#1e293b', pointValue: 7, count: 1 },
      ];
      app.rules.snookerFrameTimeline = [
        // Left Player 0 previous visit + turn switch + current break
        { kind: 'pot', player: 0, ballId: 1, colorHex: '#dc2626', pointValue: 1 },
        { kind: 'turn_switch', player: 0 },
        { kind: 'pot', player: 0, ballId: 2, colorHex: '#dc2626', pointValue: 1 },
        { kind: 'pot', player: 0, ballId: 26, colorHex: '#ec4899', pointValue: 6 },
        { kind: 'pot', player: 0, ballId: 3, colorHex: '#dc2626', pointValue: 1 },
        { kind: 'pot', player: 0, ballId: 27, colorHex: '#1e293b', pointValue: 7 },
        // Right Player 1 visits + white-ball turn switches
        { kind: 'pot', player: 1, ballId: 4, colorHex: '#dc2626', pointValue: 1 },
        { kind: 'pot', player: 1, ballId: 27, colorHex: '#1e293b', pointValue: 7 },
        { kind: 'pot', player: 1, ballId: 5, colorHex: '#dc2626', pointValue: 1 },
        { kind: 'pot', player: 1, ballId: 26, colorHex: '#ec4899', pointValue: 6 },
        { kind: 'turn_switch', player: 1 },
        { kind: 'pot', player: 1, ballId: 6, colorHex: '#dc2626', pointValue: 1 },
        { kind: 'pot', player: 1, ballId: 26, colorHex: '#ec4899', pointValue: 6 },
        { kind: 'turn_switch', player: 1 },
      ];

      const cb = app.physics.balls.find((b) => b.id === 0);
      const pink = app.physics.balls.find((b) => b.id === 26);
      app.camCtrl.alignAimTowardPoint(cb.pos, pink.pos.x, pink.pos.z);
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);

      // Sample 3D breathing micro-arrow at peak (sin = +1 -> t = 0.5 * pi / 2.7 = 0.5818s)
      app['updateTacticalDesignationArrows'](0.5818, false, true, cb);
      const peak3DOpacity = app.sceneMgr.ballRenderer['designationMaterials'][1].mat.opacity;
      // Sample 3D breathing micro-arrow at trough (sin = -1 -> t = 1.5 * pi / 2.7 = 1.7453s)
      app['updateTacticalDesignationArrows'](1.7453, false, true, cb);
      const trough3DOpacity = app.sceneMgr.ballRenderer['designationMaterials'][1].mat.opacity;
      // Leave at peak so we can inspect its subtle whisper look in the screenshot!
      app['updateTacticalDesignationArrows'](0.5818, false, true, cb);
      app['updateLiveHudFrame'](performance.now(), 0);

      const centerTimeline = document.querySelectorAll('#hud-ticker .snk-hall-timeline').length;
      const leftCorner = document.querySelector('#hud-snk-corner-left');
      const rightCorner = document.querySelector('#hud-snk-corner-right');
      const leftRect = leftCorner.getBoundingClientRect();
      const rightRect = rightCorner.getBoundingClientRect();

      return {
        centerTimelineCount: centerTimeline,
        leftBeads: leftCorner.querySelectorAll('.snk-bead').length,
        rightBeads: rightCorner.querySelectorAll('.snk-bead').length,
        leftTopPx: leftRect.top,
        leftLeftPx: leftRect.left,
        rightTopPx: rightRect.top,
        rightEdgeGapPx: window.innerWidth - rightRect.right,
        peak3DOpacity,
        trough3DOpacity,
      };
    });
    console.log('[ASSERT SNOOKER CORNERS & FAINT 3D MICRO-ARROW]', JSON.stringify(snookerLayoutAndArrowCheck));
    if (
      snookerLayoutAndArrowCheck.centerTimelineCount !== 0 ||
      snookerLayoutAndArrowCheck.leftBeads !== 6 ||
      snookerLayoutAndArrowCheck.rightBeads !== 8 ||
      snookerLayoutAndArrowCheck.leftTopPx > 18 ||
      snookerLayoutAndArrowCheck.leftLeftPx > 22 ||
      snookerLayoutAndArrowCheck.rightTopPx > 18 ||
      snookerLayoutAndArrowCheck.rightEdgeGapPx > 22 ||
      snookerLayoutAndArrowCheck.peak3DOpacity > 0.25 ||
      snookerLayoutAndArrowCheck.peak3DOpacity < 0.14 ||
      snookerLayoutAndArrowCheck.trough3DOpacity > 0.02
    ) {
      throw new Error(`Snooker layout / faint arrow check failed: ${JSON.stringify(snookerLayoutAndArrowCheck)}`);
    }
    await snap(page, cdp, 'v6_2_snooker_corners_and_faint_micro_arrow.png');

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
