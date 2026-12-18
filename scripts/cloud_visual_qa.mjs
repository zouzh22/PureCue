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
    // 1. MATTE NON-OVEREXPOSED WOOL BAIZE + EXACT 12.6cm EYE HEIGHT + 63 PURE REAL WAVS + ALICE/BOB
    // =========================================================================
    await page.click('[data-room-id="room_heyball_club"]');
    await waitForAssets(page);
    await sleep(180);

    const heyballAudit = await page.evaluate(async () => {
      const app = window.__PURECUE__.app;
      const manifest = app.audio.constructor.SAMPLE_MANIFEST;
      let validCount = 0;
      for (const name of manifest) {
        const r = await fetch(`/assets/audio/${name}.wav`);
        const b = await r.arrayBuffer();
        const h = String.fromCharCode(...new Uint8Array(b.slice(0, 4)));
        if (r.ok && b.byteLength > 1500 && h === 'RIFF') validCount++;
      }

      const cb = app.physics.balls.find((b) => b.id === 0);
      // Measure exact unobstructed flat-cue (0° elevation) eye height above cue-ball center (11.00cm exact!)
      const savedBreakX = cb.pos.x;
      cb.pos.x = 0.22; // 1.49m from -1.27m head rail so 1.47m cue butt lies at exact 0.00° flat elevation
      app.camCtrl.aimAzimuthRad = 0;
      app.camCtrl.resetCameraToStandardStance();
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      const midTableEyeCm = Number(((app.sceneMgr.camera.position.y - cb.pos.y) * 100).toFixed(2));
      const flatCueElevDeg = Number(app.camCtrl.effectiveElevationDeg.toFixed(2));

      // Restore opening break position and render for screenshot
      cb.pos.x = savedBreakX;
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      app.sceneMgr.render();

      const eyeAboveCueBallM = app.sceneMgr.camera.position.y - cb.pos.y;
      const horizDistM = Math.hypot(
        app.sceneMgr.camera.position.x - cb.pos.x,
        app.sceneMgr.camera.position.z - cb.pos.z
      );

      // Sample cloth pixel from WebGL2 framebuffer: verify deep matte green (no white glare blowout!)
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

      // Verify panoramic WASD backward ('S') pans camera without entering shooting stroke mode
      app.camCtrl.togglePanoramicOverview();
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS', bubbles: true }));
      app.camCtrl.update(0.1, app.physics.balls, 0, app.table, true, false);
      const stayedPanoramicOnS = app.camCtrl.isPanoramicOverview && !app.camCtrl.isStrokingMode;
      const panMovedOnS = Math.hypot(app.camCtrl.panoramicPanX, app.camCtrl.panoramicPanZ) > 0.05;
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyS', bubbles: true }));
      app.camCtrl.resetCameraToStandardStance();
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);

      // Verify official ruled Heyball blocks shot-undo/reset (`retryLastShot`)
      const shotsBefore = app.rules.shotCount;
      app['fireLiveShot'](1.8, 0);
      for (let i = 0; i < 400 && app.physics.isRunning(); i++) app.physics.stepRealtime(0.02);
      app['handleShotSettled']();
      const posAfterShot = { ...app.physics.balls[0].pos };
      app['retryLastShot']();
      const undoBlockedInRuledMatch =
        Math.hypot(app.physics.balls[0].pos.x - posAfterShot.x, app.physics.balls[0].pos.z - posAfterShot.z) < 1e-6 &&
        app.rules.shotCount > shotsBefore;

      // Re-rack fresh for clean screenshot
      app.restartCurrentFrameFresh();
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      app['updateLiveHudFrame'](performance.now(), 0);
      app.sceneMgr.render();

      const bodyText = document.body.innerText;
      return {
        manifestLen: manifest.length,
        validWavs: validCount,
        exposure: app.sceneMgr.renderer.toneMappingExposure,
        clothRGB: [px[0], px[1], px[2]],
        flatCueElevDeg,
        midTableEyeCm,
        breakEyeAboveCueBallCm: Number((eyeAboveCueBallM * 100).toFixed(2)),
        horizDistCm: Number((horizDistM * 100).toFixed(1)),
        playerNames: app.rules.playerNames,
        hasOldRealName: bodyText.includes('邹卓恒') || bodyText.includes('选手 2'),
        stayedPanoramicOnS,
        panMovedOnS,
        undoBlockedInRuledMatch,
      };
    });
    console.log('[ASSERT V6.3 MATTE CLOTH, 11.0cm EYE, 63 WAVS & UX]', JSON.stringify(heyballAudit));
    if (
      heyballAudit.manifestLen !== 63 ||
      heyballAudit.validWavs !== 63 ||
      heyballAudit.clothRGB[0] > 85 ||
      heyballAudit.clothRGB[1] < heyballAudit.clothRGB[0] * 1.9 ||
      heyballAudit.midTableEyeCm < 10.7 ||
      heyballAudit.midTableEyeCm > 11.4 ||
      heyballAudit.breakEyeAboveCueBallCm > 16.0 ||
      heyballAudit.playerNames[0] !== 'Alice' ||
      heyballAudit.playerNames[1] !== 'Bob' ||
      heyballAudit.hasOldRealName ||
      !heyballAudit.stayedPanoramicOnS ||
      !heyballAudit.panMovedOnS ||
      !heyballAudit.undoBlockedInRuledMatch
    ) {
      throw new Error(`V6.3 Heyball / Cloth / Audio / UX audit failed: ${JSON.stringify(heyballAudit)}`);
    }
    await snap(page, cdp, 'v6_3_matte_cloth_12_6cm_alice_bob.png');

    // =========================================================================
    // 2. SNOOKER BLUE (#25) vs PINK (#26) AUTO-NOMINATION + REMAINING/DIFF/CLINCH HUD + HIGH TRANSLUCENT FOUL STRIP
    // =========================================================================
    const snookerAudit = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      const snkRoom = app.rooms.find((r) => r.roomId === 'room_snooker_crucible');
      app.enterRoom(snkRoom);

      // Place cue ball 24cm behind Blue (#25 at 0,0) with Pink (#26) directly behind along +X,
      // set nominatedColorId initially to 26 (Pink), and aim a 60° cut on Blue (#25)!
      app.rules.snookerOnRed = false;
      app.rules.snookerNominationLocked = false;
      app.rules.nominatedColorId = 26;
      app.rules.scores = [68, 24]; // Alice leads by 44; with 3 reds left (7 + 3*8 + 27 = 58 remaining) -> 差 8 超分!
      for (const b of app.physics.balls) {
        if (b.spec.group === 'red' && b.id > 3) b.phase = 'potted';
      }
      const cb = app.physics.balls.find((b) => b.id === 0);
      const blue = app.physics.balls.find((b) => b.id === 25);
      cb.pos = { x: -0.24, y: cb.radius, z: 0.0 };
      const cutAz = Math.atan2(blue.pos.z + cb.radius * 1.55 - cb.pos.z, blue.pos.x - cb.pos.x);
      app.camCtrl.aimAzimuthRad = cutAz;
      app.aimPredictionDirty = true;

      const pred = app.physics.predictAimTrajectory(
        {
          cueBallId: 0,
          aimAzimuthRad: cutAz,
          elevationDeg: 0,
          tipOffsetX: 0,
          tipOffsetY: 0,
          cueSpeedMs: 2.6,
        },
        app.activeCue
      );
      const autoNom = app.rules.autoDetectSnookerNomination(
        app.physics.balls,
        cutAz,
        pred.firstTargetBallId
      );

      // Also display high translucent non-blocking foul reset keystrip (`top: 82px`) to verify zero sightline block!
      app.hud.showNonBlockingFoulChoices([
        { id: 'replay_here', hotkey: '5', labelZh: '让对方接着打', descriptionZh: '' },
        { id: 'replay_opponent', hotkey: '6', labelZh: '复位让对方重打', descriptionZh: '' },
        { id: 'free_ball', hotkey: '7', labelZh: '声明自由球', descriptionZh: '' },
      ]);
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      app['syncHudSnapshot']();
      app['updateLiveHudFrame'](performance.now(), 0);
      app.sceneMgr.render();

      const stripEl = document.querySelector('#hud-foul-strip');
      const stripRect = stripEl.getBoundingClientRect();
      const stripOpacity = parseFloat(getComputedStyle(stripEl).opacity);
      const tickerText = document.querySelector('#hud-ticker').innerText;

      return {
        autoNom,
        predFirstHit: pred.firstTargetBallId,
        stripTopPx: stripRect.top,
        stripOpacity,
        hasDiffAndRem: tickerText.includes('分差') && tickerText.includes('剩余') && tickerText.includes('超分'),
        tickerText: tickerText.replace(/\s+/g, ' ').trim(),
      };
    });
    console.log('[ASSERT V6.3 SNOOKER BLUE NOMINATION, METRICS & HIGH FOUL STRIP]', JSON.stringify(snookerAudit));
    if (
      snookerAudit.autoNom !== 25 ||
      snookerAudit.stripTopPx > 96 ||
      snookerAudit.stripOpacity > 0.74 ||
      !snookerAudit.hasDiffAndRem
    ) {
      throw new Error(`Snooker V6.3 audit failed: ${JSON.stringify(snookerAudit)}`);
    }
    await snap(page, cdp, 'v6_3_snooker_metrics_blue_nom_high_strip.png');

    // =========================================================================
    // 3. CLEAN PAUSE HUB (`Esc`) -> SEPARATED SETTINGS SIDEBAR + FRAME-OVER "返回球台" AUTO-RESET
    // =========================================================================
    await page.keyboard.press('Escape');
    await sleep(120);
    const pauseHubCheck = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      return {
        modal: app.hud.activeModal,
        buttons: Array.from(document.querySelectorAll('.pause-hub-btn')).map((b) => b.textContent.trim()),
      };
    });
    console.log('[ASSERT PAUSE HUB]', JSON.stringify(pauseHubCheck));
    if (pauseHubCheck.modal !== 'pause_hub' || pauseHubCheck.buttons.length < 5) {
      throw new Error(`Pause hub check failed: ${JSON.stringify(pauseHubCheck)}`);
    }
    await snap(page, cdp, 'v6_3_clean_pause_hub.png');

    await page.click('#ph-settings');
    await sleep(120);
    const settingsSidebarCheck = await page.evaluate(() => {
      const navTabs = Array.from(document.querySelectorAll('.sim-menu-sidebar .sim-nav-btn')).map((b) =>
        b.textContent.trim()
      );
      const footerBtns = Array.from(document.querySelectorAll('.sim-sidebar-footer button')).map((b) =>
        b.textContent.trim()
      );
      return { navTabs, footerBtns };
    });
    console.log('[ASSERT SEPARATED SETTINGS SIDEBAR]', JSON.stringify(settingsSidebarCheck));
    if (
      settingsSidebarCheck.navTabs.includes('球房大厅') ||
      settingsSidebarCheck.navTabs.includes('返回主菜单') ||
      settingsSidebarCheck.navTabs.length !== 4 ||
      !settingsSidebarCheck.footerBtns.includes('返回主菜单')
    ) {
      throw new Error(`Settings sidebar separation failed: ${JSON.stringify(settingsSidebarCheck)}`);
    }
    await snap(page, cdp, 'v6_3_separated_settings_sidebar.png');

    // Simulate frameOver -> go to Main Menu -> click "返回球台" (#om-resume) -> MUST auto-reset frameOver to false!
    await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      app.rules.frameOver = true;
      for (const b of app.physics.balls) b.phase = 'potted';
      app.hud.openMainMenu();
    });
    await sleep(120);
    await page.click('#om-resume');
    await sleep(120);
    const resumeResetCheck = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      const activeBalls = app.physics.balls.filter((b) => b.phase !== 'potted').length;
      return {
        frameOver: app.rules.frameOver,
        activeBalls,
      };
    });
    console.log('[ASSERT FRAME-OVER RESUME AUTO-RESET]', JSON.stringify(resumeResetCheck));
    if (resumeResetCheck.frameOver || resumeResetCheck.activeBalls < 15) {
      throw new Error(`Frame-over resume auto-reset failed: ${JSON.stringify(resumeResetCheck)}`);
    }

    // =========================================================================
    // 4. FULL-SCREEN TABLE-ONLY `F` 2D OVERHEAD VIEW & CUSTOM GEOMETRIC ARROW CURSOR
    // =========================================================================
    await page.keyboard.press('KeyF');
    await sleep(140);
    const overheadAudit = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      app['updateLiveHudFrame'](performance.now(), 0);
      app.sceneMgr.setHallEnvironmentVisible(false);
      app.sceneMgr.render();

      const cam = app.sceneMgr.camera;
      cam.updateMatrixWorld();
      cam.updateProjectionMatrix();
      const outerX = app.table.playLength * 0.5 + 0.145;
      const leftNdc = cam.position.clone().set(-outerX, 0, 0).project(cam).x;
      const rightNdc = cam.position.clone().set(outerX, 0, 0).project(cam).x;
      const widthCoveragePct = Number((((rightNdc - leftNdc) / 2) * 100).toFixed(1));

      const cursorCss = getComputedStyle(document.querySelector('#canvas-container')).cursor;
      const hallVisible = app.sceneMgr.hallGroup ? app.sceneMgr.hallGroup.visible : true;
      const topScoreOpacity = parseFloat(getComputedStyle(document.querySelector('#hud-ticker')).opacity);
      return {
        posture: app.camCtrl.posture,
        pointerUnlocked: document.pointerLockElement === null,
        hallVisible,
        widthCoveragePct,
        topScoreOpacity,
        hasCustomArrowCursor: cursorCss.includes('image/svg+xml') && cursorCss !== 'pointer',
      };
    });
    console.log('[ASSERT FULLSCREEN 2D TABLE & CUSTOM ARROW CURSOR]', JSON.stringify(overheadAudit));
    if (
      overheadAudit.posture !== 'overhead_2d' ||
      !overheadAudit.pointerUnlocked ||
      overheadAudit.hallVisible !== false ||
      overheadAudit.widthCoveragePct < 94.0 ||
      overheadAudit.topScoreOpacity > 0.05 ||
      !overheadAudit.hasCustomArrowCursor
    ) {
      throw new Error(`2D Overhead full-screen / cursor audit failed: ${JSON.stringify(overheadAudit)}`);
    }
    await snap(page, cdp, 'v6_3_fullscreen_2d_table_and_cursor.png');

    // Click `#hud-tactical-btn` with unlocked cursor to return to stance, then tap `H` to open Unified Keybindings Guide!
    await page.click('#hud-tactical-btn');
    await sleep(100);
    await page.keyboard.press('KeyH');
    await sleep(120);
    const keyGuideAudit = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      app['updateLiveHudFrame'](performance.now(), 0);
      const el = document.querySelector('#hud-hold-help');
      const groupTitles = Array.from(el.querySelectorAll('.keyguide-group-title')).map((n) =>
        n.textContent.trim()
      );
      return {
        visible: el.classList.contains('visible'),
        isPinned: app.camCtrl.isHelpPinned,
        groupTitles,
      };
    });
    console.log('[ASSERT UNIFIED KEYBIND GUIDE]', JSON.stringify(keyGuideAudit));
    if (!keyGuideAudit.visible || !keyGuideAudit.isPinned || keyGuideAudit.groupTitles.length !== 4) {
      throw new Error(`Unified keybind guide audit failed: ${JSON.stringify(keyGuideAudit)}`);
    }
    await snap(page, cdp, 'v6_3_unified_keybind_guide.png');
    await page.click('#hud-keyguide-close');
    await sleep(100);

    // =========================================================================
    // 5. INTERACTIVE REPLAY (`P`) WITH VISIBLE CURSOR, CLICKABLE SPEEDS & 360° FREE CAMERA
    // =========================================================================
    await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      const heyRoom = app.rooms.find((r) => r.roomId === 'room_heyball_club');
      app.enterRoom(heyRoom);
      app['fireLiveShot'](3.6, 0);
      for (let i = 0; i < 600 && app.physics.isRunning(); i++) {
        app.physics.stepRealtime(0.02);
      }
      app['handleShotSettled']();
    });
    await sleep(100);
    await page.keyboard.press('KeyP');
    await sleep(120);
    await page.click('[data-rpspd="0.25"]');
    await sleep(80);

    const replayBeforeDrag = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      app.replay.seekTo(0.32);
      app.replay.update(0, app.sceneMgr.camera, app.table);
      return {
        isReplaying: app.replay.isReplaying,
        isPointerLocked: app.camCtrl.isPointerLocked,
        speed: app.replay.playbackSpeed,
        cursor: getComputedStyle(document.querySelector('#canvas-container')).cursor,
        camBefore: app.sceneMgr.camera.position.toArray(),
      };
    });

    // Drag Left-Mouse across canvas to freely orbit camera during replay + wheel zoom!
    await page.mouse.move(720, 420);
    await page.mouse.down({ button: 'left' });
    await page.mouse.move(910, 495, { steps: 6 });
    await page.mouse.up({ button: 'left' });
    await page.mouse.wheel(0, -280);
    await sleep(100);

    const replayAfterDrag = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      app.replay.update(0, app.sceneMgr.camera, app.table);
      app.sceneMgr.render();
      const camAfter = app.sceneMgr.camera.position.toArray();
      return {
        mode: app.replay.cameraMode,
        orbitDist: Number(app.replay.orbitDistance.toFixed(3)),
        camAfter,
      };
    });
    const camMovedDist = Math.hypot(
      replayAfterDrag.camAfter[0] - replayBeforeDrag.camBefore[0],
      replayAfterDrag.camAfter[1] - replayBeforeDrag.camBefore[1],
      replayAfterDrag.camAfter[2] - replayBeforeDrag.camBefore[2]
    );
    console.log(
      '[ASSERT INTERACTIVE REPLAY]',
      JSON.stringify({ ...replayBeforeDrag, ...replayAfterDrag, camMovedDist: Number(camMovedDist.toFixed(3)) })
    );
    if (
      !replayBeforeDrag.isReplaying ||
      replayBeforeDrag.isPointerLocked ||
      replayBeforeDrag.speed !== 0.25 ||
      replayBeforeDrag.cursor !== 'grab' ||
      replayAfterDrag.mode !== 'free_orbit' ||
      camMovedDist < 0.35
    ) {
      throw new Error(`Interactive replay audit failed!`);
    }
    await snap(page, cdp, 'v6_3_interactive_replay.png');
    await page.keyboard.press('KeyP');
    await sleep(100);

    // =========================================================================
    // 6. SILKY CAMERA TRANSITION (`过渡时`) C^2 CONTINUITY & COOPERATIVE MOUSE TAKEOVER AUDIT
    // =========================================================================
    const transitionAudit = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      const cam = app.sceneMgr.camera;
      const cb = app.physics.balls.find((b) => b.id === 0);
      cb.pos.x = -0.2;
      cb.pos.y = cb.radius;
      cb.pos.z = 0.08;

      // Simulate end-of-shot standing camera pose
      cam.position.set(-1.15, 1.04, 0.78);
      cam.lookAt(0.15, 0.03, 0.10);
      cam.fov = 51;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      const posBefore = cam.position.clone();
      const dirBefore = cam.getWorldDirection(cam.position.clone());

      // Start ~158° turn-switch camera transition!
      app.camCtrl.capturePreTransitionCamera();
      app.camCtrl.resetSpinAndElevation();
      app.camCtrl.beginPostShotCameraGlide(app.physics.balls, 0, 2.1, true);
      app.camCtrl.update(0.0005, app.physics.balls, 0, app.table, true, false);
      const posFrame0 = cam.position.clone();
      const dirFrame0 = cam.getWorldDirection(cam.position.clone());
      const frame0PosJumpMm = Number((posBefore.distanceTo(posFrame0) * 1000).toFixed(3));
      const frame0AngleJumpDeg = Number(
        ((Math.acos(Math.max(-1, Math.min(1, dirBefore.dot(dirFrame0)))) * 180) / Math.PI).toFixed(4)
      );

      // Advance 0.32s hands-off into the smooth quintic glide
      for (let i = 0; i < 20; i++) {
        app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      }
      const azBeforeUserMouse = app.camCtrl.aimAzimuthRad;

      // User actively moves mouse LEFT (-95 px, opposing the positive +2.1 auto-turn!)
      app.camCtrl.handleMouseDelta(-95, 0, 8.33);
      const azImmediateDelta = app.camCtrl.aimAzimuthRad - azBeforeUserMouse;
      const authorityAfterMouse = app.camCtrl['glideAutoAzAuthority'];

      // Let 0.16s pass with hands still: verify zero rubber-band drift back to +2.1!
      const azRightAfterMouse = app.camCtrl.aimAzimuthRad;
      for (let i = 0; i < 10; i++) {
        app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      }
      const postStopDriftDeg = Number(
        ((Math.abs(app.camCtrl.aimAzimuthRad - azRightAfterMouse) * 180) / Math.PI).toFixed(2)
      );

      return {
        frame0PosJumpMm,
        frame0AngleJumpDeg,
        azImmediateDelta: Number(azImmediateDelta.toFixed(4)),
        authorityAfterMouse,
        postStopDriftDeg,
      };
    });
    console.log('[ASSERT TRANSITION CONTINUITY & MOUSE TAKEOVER]', JSON.stringify(transitionAudit));
    if (
      transitionAudit.frame0PosJumpMm > 2.5 ||
      transitionAudit.frame0AngleJumpDeg > 0.25 ||
      transitionAudit.azImmediateDelta >= -0.1 ||
      transitionAudit.authorityAfterMouse !== 0 ||
      transitionAudit.postStopDriftDeg > 1.8
    ) {
      throw new Error(
        `Transition continuity / mouse takeover audit failed: ${JSON.stringify(transitionAudit)}`
      );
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
