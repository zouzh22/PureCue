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
    const webglWarnings = [];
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
        const txt = msg.text();
        if (msg.type() === 'error') consoleErrors.push(`CONSOLE_ERR: ${txt}`);
        if (
          msg.type() === 'warning' &&
          /too many active WebGL contexts|CONTEXT_LOST|GL_INVALID/i.test(txt)
        ) {
          webglWarnings.push(`WEBGL_WARN: ${txt}`);
        }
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
    console.log('[ASSERT V6.5 MATTE CLOTH, 7.8cm EYE, 72 WAVS & UX]', JSON.stringify(heyballAudit));
    if (
      heyballAudit.manifestLen !== 72 ||
      heyballAudit.validWavs !== 72 ||
      heyballAudit.clothRGB[0] > 85 ||
      heyballAudit.clothRGB[1] < heyballAudit.clothRGB[0] * 1.9 ||
      heyballAudit.midTableEyeCm < 7.4 ||
      heyballAudit.midTableEyeCm > 8.2 ||
      heyballAudit.breakEyeAboveCueBallCm > 14.5 ||
      heyballAudit.playerNames[0] !== 'Alice' ||
      heyballAudit.playerNames[1] !== 'Bob' ||
      heyballAudit.hasOldRealName ||
      !heyballAudit.stayedPanoramicOnS ||
      !heyballAudit.panMovedOnS ||
      !heyballAudit.undoBlockedInRuledMatch
    ) {
      throw new Error(`V6.5 Heyball / Cloth / Audio / UX audit failed: ${JSON.stringify(heyballAudit)}`);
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
      settingsSidebarCheck.navTabs.includes('退出球房') ||
      settingsSidebarCheck.navTabs.length !== 4 ||
      (!settingsSidebarCheck.footerBtns.includes('退出球房') &&
        !settingsSidebarCheck.footerBtns.includes('返回主菜单'))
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

    // =========================================================================
    // 7. V6.4 ALL 8 DISCIPLINES, TOURNAMENT CLOTH MARKINGS, PYRAMID 16-BALL HUD & MEASLES BALLS
    // =========================================================================
    const allDisciplines = [
      'heyball',
      'american8',
      'american9',
      'snooker15',
      'snooker6',
      'pyramid',
      'carom3',
      'carom1',
    ];
    for (const d of allDisciplines) {
      await page.evaluate((disc) => {
        window.__PURECUE__.switchDiscipline(disc, 'solo_match');
      }, d);
      await waitForAssets(page);
      const discCheck = await page.evaluate(() => {
        const app = window.__PURECUE__.app;
        app.camCtrl.snapOrbitNow();
        app.camCtrl.update(0.016, app.physics.balls, app.rules.activeCueBallId, app.table, true, false);
        app['syncHudSnapshot']();
        app['updateLiveHudFrame'](performance.now(), 0);
        app.sceneMgr.render();
        return {
          discipline: app.discipline,
          ballCount: app.physics.balls.length,
          hasTableGroup: Boolean(app.sceneMgr.tableGroup && app.sceneMgr.tableGroup.children.length > 0),
        };
      });
      if (discCheck.discipline !== d || discCheck.ballCount < 3 || !discCheck.hasTableGroup) {
        throw new Error(`Discipline ${d} switch audit failed: ${JSON.stringify(discCheck)}`);
      }
      if (d === 'american9') {
        // Elevated panoramic look settled across 0.9s C^2 glide to showcase the 9-ball diamond rack & cloth outline
        await page.evaluate(() => {
          const app = window.__PURECUE__.app;
          app.camCtrl.togglePanoramicOverview();
          for (let k = 0; k < 45; k++) {
            app.camCtrl.update(0.02, app.physics.balls, 0, app.table, true, false);
          }
          app.sceneMgr.render();
        });
        await snap(page, cdp, 'v6_4_american9_diamond_cloth.png');
        await page.evaluate(() => {
          const app = window.__PURECUE__.app;
          app.camCtrl.resetCameraToStandardStance();
          app.camCtrl.snapOrbitNow();
        });
      }
      if (d === 'pyramid') {
        const pyrAudit = await page.evaluate(() => {
          const app = window.__PURECUE__.app;
          const slots = document.querySelectorAll('#hud-ticker [data-ball-slot]').length;
          const frameText = document.querySelector('#hud-ticker .sp-center-frames')?.innerText ?? '';
          const cbSpec = app.physics.balls.find((b) => b.id === 0)?.spec;
          return {
            slots,
            hasRaceFrames: frameText.includes('('),
            measlesDots: cbSpec?.hasDots === true,
          };
        });
        console.log('[ASSERT V6.4 PYRAMID 16-BALL HUD & MEASLES]', JSON.stringify(pyrAudit));
        if (pyrAudit.slots !== 16 || !pyrAudit.hasRaceFrames || !pyrAudit.measlesDots) {
          throw new Error(`Pyramid V6.4 HUD / Measles audit failed: ${JSON.stringify(pyrAudit)}`);
        }
        await snap(page, cdp, 'v6_4_russian_pyramid_16balls_icp_cloth.png');
      }
      if (d === 'carom3') {
        const caromAudit = await page.evaluate(() => {
          const app = window.__PURECUE__.app;
          const b0Dots = app.physics.balls.find((b) => b.id === 0)?.spec?.hasDots === true;
          const b2Dots = app.physics.balls.find((b) => b.id === 2)?.spec?.hasDots === true;
          return { b0Dots, b2Dots };
        });
        console.log('[ASSERT V6.4 CAROM MEASLES BALLS]', JSON.stringify(caromAudit));
        if (!caromAudit.b0Dots || !caromAudit.b2Dots) {
          throw new Error(`Carom measles balls audit failed: ${JSON.stringify(caromAudit)}`);
        }
        await snap(page, cdp, 'v6_4_carom3_measles_balls.png');
      }
    }

    // =========================================================================
    // 8. V6.4 CUSTOM POCKET TIGHTNESS (-4mm) SOLID-CAD CABINET GRAFT & POCKET DROP CLEARANCE
    // =========================================================================
    const customTightnessAudit = await page.evaluate(async () => {
      const app = window.__PURECUE__.app;
      window.__PURECUE__.switchDiscipline('heyball', 'solo_match');
      await window.__PURECUE__.whenAssetsIdle();

      app.conditions.pocketTightnessDeltaM = -0.004;
      app.table = app.table.constructor
        ? app.table
        : app.table;
      // Trigger live room condition update via HUD callback path
      const editedRoom = JSON.parse(JSON.stringify(app.activeRoom));
      editedRoom.conditions.pocketTightnessDeltaM = -0.004;
      app.enterRoom(editedRoom);
      await window.__PURECUE__.whenAssetsIdle();

      // Panoramic side-elevated angle (settled after C^2 glide) to visually confirm solid mahogany cabinet & turned legs exist!
      app.camCtrl.togglePanoramicOverview();
      for (let k = 0; k < 45; k++) {
        app.camCtrl.update(0.02, app.physics.balls, 0, app.table, true, false);
      }
      app.sceneMgr.render();

      let hasGraftedCabinet = false;
      let blockerMesh = null;
      app.sceneMgr.tableGroup.traverse((obj) => {
        if (obj.name && obj.name.startsWith('SolidCadUnderstructure_')) hasGraftedCabinet = true;
        if (obj.isMesh && obj.position && Math.abs(obj.position.y - -0.016) < 0.025 && obj.material?.shadowSide !== undefined) {
          // Check under-slate blocker
        }
        if (obj.name === 'UnderSlateShadowBlocker') blockerMesh = obj;
      });

      // Verify vertical downward ray from y = +0.08 to y = -0.06 at all 6 pocket fallCenters does NOT hit solid slate/wood!
      let blockedPockets = 0;
      for (const p of app.table.pockets) {
        const ray = app.tacticalRaycaster;
        ray.ray.origin.set(p.fallCenterX, 0.08, p.fallCenterZ);
        ray.ray.direction.set(0, -1, 0);
        ray.near = 0;
        ray.far = 0.14;
        const hits = ray.intersectObject(app.sceneMgr.tableGroup, true);
        // Filter out deep pocket net/leather sleeve bottom below y = -0.045
        const badHit = hits.find((h) => h.point.y > -0.035);
        if (badHit) blockedPockets++;
      }

      return {
        tightnessMm: Math.round(app.conditions.pocketTightnessDeltaM * 1000),
        hasGraftedCabinet,
        blockedPockets,
        hasBlockerMesh: Boolean(blockerMesh),
      };
    });
    console.log('[ASSERT V6.4 CUSTOM TIGHTNESS CABINET GRAFT & POCKET HOLES]', JSON.stringify(customTightnessAudit));
    if (
      customTightnessAudit.tightnessMm !== -4 ||
      !customTightnessAudit.hasGraftedCabinet ||
      customTightnessAudit.blockedPockets !== 0
    ) {
      throw new Error(`Custom tightness cabinet graft audit failed: ${JSON.stringify(customTightnessAudit)}`);
    }
    await snap(page, cdp, 'v6_4_custom_tightness_cabinet_graft.png');

    // Restore standard Heyball room
    await page.evaluate(async () => {
      const app = window.__PURECUE__.app;
      const hey = app.rooms.find((r) => r.roomId === 'room_heyball_club');
      hey.conditions.pocketTightnessDeltaM = 0;
      app.enterRoom(hey);
      await window.__PURECUE__.whenAssetsIdle();
    });

    // =========================================================================
    // 9. V6.4 ALL 6 ENDGAME DRILLS, RESTART PERSISTENCE & `F` 2D PYRAMID CUE-BALL CLICK SWITCH
    // =========================================================================
    const drillIds = [
      'snooker_lineup',
      'snooker_crucible_longpot',
      'heyball_tight_rail_cut',
      'nineball_3rail_position',
      'carom_diamond_classic',
      'pyramid_svoyak_mastery',
    ];
    for (const did of drillIds) {
      await page.evaluate((id) => window.__PURECUE__.loadDrill(id), did);
      await waitForAssets(page);
      const dAudit = await page.evaluate((id) => {
        const app = window.__PURECUE__.app;
        app.camCtrl.snapOrbitNow();
        app.camCtrl.update(0.016, app.physics.balls, app.rules.activeCueBallId, app.table, true, false);
        app['syncHudSnapshot']();
        app['updateLiveHudFrame'](performance.now(), 0);
        app.sceneMgr.render();

        let firstHit = null;
        if (id === 'carom_diamond_classic') {
          const pred = app.physics.predictAimTrajectory(
            {
              cueBallId: 0,
              aimAzimuthRad: app.camCtrl.aimAzimuthRad,
              elevationDeg: 0,
              tipOffsetX: 0.65,
              tipOffsetY: 0.2,
              cueSpeedMs: 3.2,
            },
            app.activeCue
          );
          firstHit = pred.firstTargetBallId;
        }
        const tickerText = document.querySelector('#hud-ticker')?.innerText ?? '';
        return {
          activeDrillId: app.activeDrill?.id,
          ballCount: app.physics.balls.length,
          firstHit,
          tickerText: tickerText.replace(/\s+/g, ' ').trim(),
        };
      }, did);
      console.log(`[ASSERT DRILL ${did}]`, JSON.stringify(dAudit));
      if (dAudit.activeDrillId !== did) {
        throw new Error(`Drill ${did} failed to activate!`);
      }
      if (did === 'snooker_lineup') {
        if (dAudit.ballCount !== 17 || !dAudit.tickerText.includes('剩余 107')) {
          throw new Error(`Snooker Line-Up 107-pt audit failed: ${JSON.stringify(dAudit)}`);
        }
        // Test restartCurrentFrameFresh() preserves active drill (17 balls, NOT 22-ball full rack!)
        const afterRestart = await page.evaluate(() => {
          const app = window.__PURECUE__.app;
          app.restartCurrentFrameFresh();
          app.camCtrl.snapOrbitNow();
          app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
          app.sceneMgr.render();
          return {
            activeDrillId: app.activeDrill?.id,
            ballCount: app.physics.balls.length,
          };
        });
        if (afterRestart.activeDrillId !== 'snooker_lineup' || afterRestart.ballCount !== 17) {
          throw new Error(`Drill restart persistence failed: ${JSON.stringify(afterRestart)}`);
        }
        await snap(page, cdp, 'v6_4_drill_snooker_lineup_107.png');
      }
      if (did === 'carom_diamond_classic') {
        if (dAudit.firstHit !== 2) {
          throw new Error(`Carom Diamond Classic aim calibration failed (expected Red #2, got ${dAudit.firstHit})`);
        }
        await snap(page, cdp, 'v6_4_drill_carom_diamond_red2.png');
      }
    }

    // Test Free Pyramid `F` 2D overhead click on Ball #7 to switch activeCueBallId -> 7!
    await page.evaluate(() => {
      window.__PURECUE__.switchDiscipline('pyramid', 'solo_match');
      window.__PURECUE__.app.rules.isBreakShot = false;
    });
    await waitForAssets(page);
    await page.keyboard.press('KeyF');
    await sleep(120);
    const ball7Screen = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      app.camCtrl.update(0.016, app.physics.balls, app.rules.activeCueBallId, app.table, true, false);
      app.sceneMgr.render();
      const b7 = app.physics.balls.find((b) => b.id === 7);
      const v = app.sceneMgr.camera.position.clone().set(b7.pos.x, b7.pos.y, b7.pos.z);
      v.project(app.sceneMgr.camera);
      const rect = app.sceneMgr.renderer.domElement.getBoundingClientRect();
      return {
        x: rect.left + ((v.x + 1) * 0.5) * rect.width,
        y: rect.top + ((-v.y + 1) * 0.5) * rect.height,
      };
    });
    await page.mouse.click(ball7Screen.x, ball7Screen.y);
    await sleep(100);
    const pyrClickCueId = await page.evaluate(() => window.__PURECUE__.app.rules.activeCueBallId);
    console.log('[ASSERT V6.4 PYRAMID 2D CLICK CUE BALL SWITCH]', pyrClickCueId);
    if (pyrClickCueId !== 7) {
      throw new Error(`Expected activeCueBallId === 7 after 2D click, got ${pyrClickCueId}`);
    }
    await page.keyboard.press('KeyF');
    await sleep(100);

    // =========================================================================
    // 10. V6.4 COMPLETE 12/12 CUSTOM RULE CONTROLS + LIVE SHOT CLOCK (`#hud-shot-clock`)
    // =========================================================================
    await page.keyboard.press('Escape');
    await sleep(100);
    await page.click('#ph-settings');
    await sleep(100);
    await page.click('[data-tab="rules_venue"]');
    await sleep(100);

    const rules12Audit = await page.evaluate(() => {
      const drawer = document.querySelector('.advanced-drawer');
      if (drawer) drawer.open = true;
      const requiredSelectors = [
        '#ri-race',
        '#ri-clock',
        '#ri-call',
        '#ri-8brk',
        '#ri-bih',
        '#ri-brk4',
        '#ri-3f',
        '#ri-snk-miss',
        '#ri-snk-free',
        '#ri-pyr-any',
        '#ri-pyr-own',
        '#ri-cc',
        '#t-tight',
        '#t-cush',
        '#t-bfric',
        '#t-spd',
      ];
      const missing = requiredSelectors.filter((sel) => !document.querySelector(sel));
      return { totalChecked: requiredSelectors.length, missing };
    });
    console.log('[ASSERT V6.4 12/12 RULE & TABLE CONTROLS]', JSON.stringify(rules12Audit));
    if (rules12Audit.missing.length > 0) {
      throw new Error(`Missing rule/table controls in UI: ${JSON.stringify(rules12Audit)}`);
    }
    await snap(page, cdp, 'v6_4_rules_12_controls.png');

    // Select 30s Shot Clock and apply live!
    await page.selectOption('#ri-clock', '30');
    await page.click('#rm-enter-now');
    await sleep(140);
    const shotClockAudit = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      app['updateLiveHudFrame'](performance.now(), 0);
      const el = document.querySelector('#hud-shot-clock');
      return {
        shotClockCfg: app.rules.config.shotClockSeconds,
        remaining: Number(app.shotClockRemaining.toFixed(1)),
        pillText: el ? el.textContent.trim() : null,
      };
    });
    console.log('[ASSERT V6.4 LIVE SHOT CLOCK]', JSON.stringify(shotClockAudit));
    if (shotClockAudit.shotClockCfg !== 30 || !shotClockAudit.pillText || !shotClockAudit.pillText.endsWith('s')) {
      throw new Error(`Live shot clock audit failed: ${JSON.stringify(shotClockAudit)}`);
    }
    await snap(page, cdp, 'v6_4_live_shot_clock.png');

    // =========================================================================
    // 11. V6.4 REPLAY 2.0x SPEED, NON-BREAKING `#rp-scrub` NODE, AUDIO SYNC & FRAME-OVER MODAL RESTORE
    // =========================================================================
    await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      const hey = app.rooms.find((r) => r.roomId === 'room_heyball_club');
      hey.rules.shotClockSeconds = 0;
      app.enterRoom(hey);
      app['fireLiveShot'](4.2, 0);
      for (let i = 0; i < 600 && app.physics.isRunning(); i++) {
        app.physics.stepRealtime(0.02);
      }
      app['handleShotSettled']();
    });
    await sleep(100);
    await page.keyboard.press('KeyP');
    await sleep(120);

    const replayV64Audit = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      const bar = document.querySelector('#hud-replay-bar');
      const scrubBefore = document.querySelector('#rp-scrub');

      // Click 2.0x speed button
      const btn2x = document.querySelector('[data-rpspd="2"]');
      btn2x?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      const speedAfter2x = app.replay.playbackSpeed;

      // Toggle pause/play and run updateLiveHudFrame -> scrub input MUST remain exact same DOM element!
      app.replay.isPaused = true;
      app['updateLiveHudFrame'](performance.now(), 0);
      app.replay.isPaused = false;
      app['updateLiveHudFrame'](performance.now(), 0);
      const scrubAfter = document.querySelector('#rp-scrub');
      const scrubIdentityPreserved = scrubBefore !== null && scrubBefore === scrubAfter;

      // Seek to 0 and advance replay 0.45s to verify synchronized due audio events are consumed!
      app.replay.seekTo(0);
      let dueAudioEventsCount = 0;
      for (let i = 0; i < 30; i++) {
        app.replay.update(0.015, app.sceneMgr.camera, app.table);
        dueAudioEventsCount += app.replay.consumeDueAudioEvents().length;
      }

      // Verify zero raw Unicode ▶/⏸ inside replay bar (pure crisp SVG icon)
      const barHtml = bar?.innerHTML ?? '';
      const hasSvgPlayIcon = barHtml.includes('<svg') && !/[▶⏸]/.test(bar?.textContent ?? '');

      return {
        speedAfter2x,
        scrubIdentityPreserved,
        dueAudioEventsCount,
        hasSvgPlayIcon,
      };
    });
    console.log('[ASSERT V6.4 REPLAY 2X, NON-BREAKING SCRUBBER & AUDIO SYNC]', JSON.stringify(replayV64Audit));
    if (
      replayV64Audit.speedAfter2x !== 2 ||
      !replayV64Audit.scrubIdentityPreserved ||
      replayV64Audit.dueAudioEventsCount < 1 ||
      !replayV64Audit.hasSvgPlayIcon
    ) {
      throw new Error(`Replay V6.4 audit failed: ${JSON.stringify(replayV64Audit)}`);
    }
    await snap(page, cdp, 'v6_4_replay_2x_svg_controls.png');

    // Simulate frame-over state before exiting Replay -> Continuous ShootersPool room auto-deals next frame with ZERO blocking modal!
    const continuousAutoRerack = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      app.rules.frameOver = true;
      app['closeReplayCleanly']();
      return {
        activeModal: app.hud.activeModal,
        frameOverAfterExit: app.rules.frameOver,
        activeBalls: app.physics.balls.filter((b) => b.phase !== 'potted').length,
      };
    });
    console.log('[ASSERT V6.9 CONTINUOUS ROOM AUTO-RERACK ZERO MODAL]', JSON.stringify(continuousAutoRerack));
    if (
      continuousAutoRerack.activeModal !== null ||
      continuousAutoRerack.frameOverAfterExit !== false ||
      continuousAutoRerack.activeBalls < 2
    ) {
      throw new Error(`Expected zero modal & auto-rerack on replay exit, got ${JSON.stringify(continuousAutoRerack)}`);
    }

    // =========================================================================
    // 11B. V6.5 BINARY `G` TOGGLE, IN-RANGE `S` PITCH + MICRO-LOOK RETENTION, & REPLAY FOUL ANNOTATION
    // =========================================================================
    const v65UxAndFoulReplay = await page.evaluate(async () => {
      const app = window.__PURECUE__.app;
      const hey = app.rooms.find((r) => r.roomId === 'room_heyball_club');
      hey.rules.shotClockSeconds = 0;
      app.enterRoom(hey);

      // 1) Customize aimPreset to 'corridor_drill', press G -> 'off', press G again -> MUST restore 'corridor_drill'!
      app.hud['actions'].onUpdateTrainingAids({
        ...app.trainingAids,
        aimPreset: 'corridor_drill',
        aimLineLengthM: 2.35,
      });
      app.camCtrl['callbacks'].onCycleAimAidPreset();
      const presetAfterFirstG = app.trainingAids.aimPreset;
      app.camCtrl['callbacks'].onCycleAimAidPreset();
      const presetAfterSecondG = app.trainingAids.aimPreset;
      const lengthRestoredAfterG = app.trainingAids.aimLineLengthM;

      // 2) S-stance in-range pitch preservation (`aimPitchDeltaDeg <= 13.5` kept, `> 13.5` pulled to 0)
      //    + intra-shot micro-look preserved after mouse release, reset back to 0 on next turn!
      app.camCtrl.aimPitchDeltaDeg = 6.2;
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS' }));
      for (let k = 0; k < 10; k++) {
        app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      }
      const inRangePitchPreservedOnS = Math.abs(app.camCtrl.aimPitchDeltaDeg - 6.2) < 0.05;
      app.camCtrl.isLmbHeld = true;
      app.camCtrl.handleMouseDelta(120, -90);
      const microYawDuringHold = app.camCtrl.headMicroYawRad;
      const microPitchDuringHold = app.camCtrl.headMicroPitchDeg;
      app.camCtrl.isLmbHeld = false;
      for (let k = 0; k < 25; k++) {
        app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      }
      const microPreservedOnMouseUp =
        Math.abs(app.camCtrl.headMicroYawRad - microYawDuringHold) < 1e-6 &&
        Math.abs(app.camCtrl.headMicroPitchDeg - microPitchDuringHold) < 1e-6 &&
        Math.abs(microYawDuringHold) > 0.01;
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyS' }));
      app.camCtrl.resetSpinAndElevation();
      const microClearedNextTurn =
        app.camCtrl.headMicroYawRad === 0 && app.camCtrl.headMicroPitchDeg === 0;

      // Standing high up (`aimPitchDeltaDeg = 22° > 13.5°`): pressing S smoothly pulls down into standard range!
      app.camCtrl.aimPitchDeltaDeg = 22.0;
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS' }));
      for (let k = 0; k < 35; k++) {
        app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      }
      const highPitchPulledToZeroOnS = app.camCtrl.aimPitchDeltaDeg < 1.0;
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyS' }));

      // 3) Deliberately shoot an empty-table miss foul (aim away toward top-left baulk cushion) and open Replay (P)
      app.rules.isBreakShot = false;
      app.rules.ballInHand = false;
      app.camCtrl.aimAzimuthRad = Math.PI * 0.85;
      app['fireLiveShot'](1.55, 0);
      for (let i = 0; i < 600 && app.physics.isRunning(); i++) {
        app.physics.stepRealtime(0.02);
      }
      app['handleShotSettled']();

      app.hud['actions'].onOpenReplay();
      app.replay.setCameraMode('broadcast', app.table);
      const jumpBtnBefore = document.querySelector('#rp-jump-foul');
      app['updateLiveHudFrame'](performance.now(), 0);
      const jumpBtn = document.querySelector('#rp-jump-foul');
      jumpBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      const frameBalls = app.replay.update(0.016, app.sceneMgr.camera, app.table);
      if (frameBalls) {
        app.sceneMgr.ballRenderer.syncFromReplayFrame(frameBalls, app.table);
      }
      const activeRec = app.replay.activeRecord;
      app.sceneMgr.ballRenderer.updateReplayFoulMarker(
        Boolean(activeRec?.isFoul && activeRec?.foulPos),
        activeRec?.foulPos ?? null,
        true,
        performance.now() * 0.001
      );
      app['updateLiveHudFrame'](performance.now(), 0);
      app.sceneMgr.render();

      const foulBanner = document.querySelector('#rp-foul-banner');
      const foulPin = document.querySelector('.replay-foul-pin');
      void jumpBtnBefore;
      return {
        presetAfterFirstG,
        presetAfterSecondG,
        lengthRestoredAfterG,
        inRangePitchPreservedOnS,
        microPreservedOnMouseUp,
        microClearedNextTurn,
        highPitchPulledToZeroOnS,
        recIsFoul: Boolean(activeRec?.isFoul),
        foulReasonZh: activeRec?.foulReasonZh ?? null,
        refereeAuditZh: activeRec?.refereeAuditZh ?? null,
        hasFoulBanner: foulBanner !== null,
        hasJumpBtn: jumpBtn !== null,
        hasFoulPin: foulPin !== null,
        foulMarkerVisible3D: app.sceneMgr.ballRenderer['foulMarkerGroup'].visible,
      };
    });
    console.log('[ASSERT V6.5 G-TOGGLE, S-MICRO-LOOK & REPLAY FOUL ANNOTATION]', JSON.stringify(v65UxAndFoulReplay));
    if (
      v65UxAndFoulReplay.presetAfterFirstG !== 'off' ||
      v65UxAndFoulReplay.presetAfterSecondG !== 'corridor_drill' ||
      Math.abs(v65UxAndFoulReplay.lengthRestoredAfterG - 2.35) > 0.01 ||
      !v65UxAndFoulReplay.inRangePitchPreservedOnS ||
      !v65UxAndFoulReplay.microPreservedOnMouseUp ||
      !v65UxAndFoulReplay.microClearedNextTurn ||
      !v65UxAndFoulReplay.highPitchPulledToZeroOnS ||
      !v65UxAndFoulReplay.recIsFoul ||
      !v65UxAndFoulReplay.hasFoulBanner ||
      !v65UxAndFoulReplay.hasJumpBtn ||
      !v65UxAndFoulReplay.hasFoulPin ||
      !v65UxAndFoulReplay.foulMarkerVisible3D
    ) {
      throw new Error(`V6.5 UX & Foul Replay audit failed: ${JSON.stringify(v65UxAndFoulReplay)}`);
    }
    await snap(page, cdp, 'v6_5_replay_foul_annotation.png');
    await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      app['closeReplayCleanly']();
      app.restartCurrentFrameFresh();
    });

    // =========================================================================
    // 11C. V6.5 MACRO CLOSE-UP OF COMPOUND POCKET JAW & RAISED 3D LEATHER BACK-HOOD ("袋口硬邦")
    // =========================================================================
    const pocketHoodAudit = await page.evaluate(async () => {
      const app = window.__PURECUE__.app;
      const hey = app.rooms.find((r) => r.roomId === 'room_heyball_club');
      app.enterRoom(hey);
      await window.__PURECUE__.whenAssetsIdle();

      const tr = app.table.pockets.find((p) => p.id === 'pocket_TR');
      const noseY = app.table.cushionNoseHeightRatio * app.table.ballDiameter;
      const railTopY = noseY + 0.0115;

      let leatherMaxY = -1;
      let ironMaxY = -1;
      app.sceneMgr.tableGroup.traverse((o) => {
        if (o.name === 'PocketLeathers' && o.geometry) {
          o.geometry.computeBoundingBox();
          leatherMaxY = Math.max(leatherMaxY, o.geometry.boundingBox.max.y);
        }
        if (o.name === 'PocketIrons' && o.geometry) {
          o.geometry.computeBoundingBox();
          ironMaxY = Math.max(ironMaxY, o.geometry.boundingBox.max.y);
        }
      });

      // Aim camera directly at top-right corner pocket (`pocket_TR`) from ~34cm away at grazing 22° angle
      // so compound jaw curves, flush brass plate, raised cowhide leather back-hood ("硬邦"), and deep liner are crystal clear!
      app.sceneMgr.cueRenderer.root.visible = false;
      app.sceneMgr.ballRenderer.setGuidesVisible(false);
      app.sceneMgr.camera.fov = 38;
      app.sceneMgr.camera.updateProjectionMatrix();
      app.sceneMgr.camera.position.set(tr.fallCenterX - 0.25, railTopY + 0.125, tr.fallCenterZ + 0.24);
      app.sceneMgr.camera.lookAt(tr.fallCenterX - 0.01, railTopY - 0.008, tr.fallCenterZ + 0.01);
      app.sceneMgr.render();

      return {
        railTopY: Number(railTopY.toFixed(4)),
        leatherMaxY: Number(leatherMaxY.toFixed(4)),
        leatherRiseAboveRailMm: Number(((leatherMaxY - railTopY) * 1000).toFixed(2)),
        ironMaxY: Number(ironMaxY.toFixed(4)),
        compoundArcCount: app.table.arcs.length,
      };
    });
    console.log('[ASSERT V6.5 POCKET COMPOUND JAW & RAISED 3D LEATHER HOOD]', JSON.stringify(pocketHoodAudit));
    if (
      pocketHoodAudit.leatherRiseAboveRailMm < 5.2 ||
      pocketHoodAudit.leatherRiseAboveRailMm > 9.5 ||
      pocketHoodAudit.compoundArcCount !== 24
    ) {
      throw new Error(`Pocket leather back-hood CAD audit failed: ${JSON.stringify(pocketHoodAudit)}`);
    }
    await snap(page, cdp, 'v6_5_pocket_compound_jaw_and_leather_hood.png');

    // =========================================================================
    // 11b. V6.6 BRIGHT 3D POCKET LEATHER & WOVEN NET ("空心入袋响袋") + ELEVATED-CUE CENTERED MIN-PITCH FLOOR
    // =========================================================================
    await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      const tr = app.table.pockets.find((p) => p.id === 'pocket_TR');
      const R = app.table.ballDiameter * 0.5;
      const redBall = app.physics.balls.find((b) => b.id !== 0);
      if (redBall) {
        // Place object ball mid-swish hitting the inner saddle-leather back-hood wall above the 3D cotton net!
        const maxDist = Math.max(0.004, tr.basketRadius - R) * 0.86;
        redBall.phase = 'falling_pocket';
        redBall.pos.set
          ? redBall.pos.set(tr.fallCenterX + Math.SQRT1_2 * maxDist, R * 0.42, tr.fallCenterZ - Math.SQRT1_2 * maxDist)
          : Object.assign(redBall.pos, {
              x: tr.fallCenterX + Math.SQRT1_2 * maxDist,
              y: R * 0.42,
              z: tr.fallCenterZ - Math.SQRT1_2 * maxDist,
            });
        app.sceneMgr.ballRenderer.syncFromPhysics(app.physics.balls, app.table, false);
      }
      const railTopY = app.table.cushionNoseHeightRatio * app.table.ballDiameter + 0.0115;
      app.sceneMgr.camera.fov = 34;
      app.sceneMgr.camera.updateProjectionMatrix();
      app.sceneMgr.camera.position.set(tr.fallCenterX - 0.19, railTopY + 0.145, tr.fallCenterZ + 0.19);
      app.sceneMgr.camera.lookAt(tr.fallCenterX + 0.008, -0.048, tr.fallCenterZ - 0.008);
      app.sceneMgr.render();
    });
    await snap(page, cdp, 'v6_6_bright_pocket_leather_and_net_swish.png');

    const elevCameraAudit = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      const R = app.table.ballDiameter * 0.5;
      const cb = app.physics.balls.find((b) => b.id === 0);
      cb.phase = 'stationary';
      cb.pos.x = -app.table.playLength * 0.5 + R + 0.002;
      cb.pos.y = R;
      cb.pos.z = 0;
      app.camCtrl.menuCinemaActive = false;
      app.camCtrl.posture = 'stance';
      app.camCtrl.aimAzimuthRad = 0;
      app.camCtrl.tipOffsetX = 0;
      app.camCtrl.tipOffsetY = 0;
      app.camCtrl.resetCameraToStandardStance();
      app.camCtrl.orbitPitchDeg = -50; // Slam pitch all the way to the lowest allowed limit!
      app.camCtrl.snapOrbitNow();
      for (let i = 0; i < 8; i++) {
        app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      }
      app.sceneMgr.cueRenderer.updatePose(
        cb.pos,
        R,
        app.camCtrl.aimAzimuthRad,
        app.camCtrl.effectiveElevationDeg,
        0,
        0,
        0,
        true
      );
      app.sceneMgr.cueRenderer.root.updateMatrixWorld(true);
      app.sceneMgr.ballRenderer.syncFromPhysics(app.physics.balls, app.table, false);
      app.sceneMgr.camera.updateMatrixWorld(true);
      app.sceneMgr.camera.updateProjectionMatrix();
      app.sceneMgr.render();

      const cam = app.sceneMgr.camera;
      const tipWorld = app.sceneMgr.cueRenderer.root.position.clone();
      const tipNdc = tipWorld.clone().project(cam);
      const midWorld = tipWorld.clone();
      const eRad = (app.camCtrl.effectiveElevationDeg * Math.PI) / 180;
      midWorld.x -= Math.cos(eRad) * 0.35;
      midWorld.y += Math.sin(eRad) * 0.35;
      const midNdc = midWorld.clone().project(cam);
      return {
        effectiveElevDeg: Number(app.camCtrl.effectiveElevationDeg.toFixed(2)),
        minOrbitPitchDeg: Number(app.camCtrl.orbitPitchDeg.toFixed(2)),
        tipNdcX: Number(tipNdc.x.toFixed(5)),
        midShaftNdcX: Number(midNdc.x.toFixed(5)),
      };
    });
    console.log('[ASSERT V6.6 ELEVATED-CUE CENTER ALIGNMENT & MIN PITCH FLOOR]', JSON.stringify(elevCameraAudit));
    if (
      elevCameraAudit.effectiveElevDeg < 14.0 ||
      Math.abs(elevCameraAudit.tipNdcX) > 0.001 ||
      Math.abs(elevCameraAudit.midShaftNdcX) > 0.001 ||
      elevCameraAudit.minOrbitPitchDeg <= elevCameraAudit.effectiveElevDeg + 2.5
    ) {
      throw new Error(`V6.6 elevated cue camera alignment/floor failed: ${JSON.stringify(elevCameraAudit)}`);
    }
    await snap(page, cdp, 'v6_6_elevated_cue_centered_and_min_pitch.png');

    // =========================================================================
    // 11c. V6.7 SLIM PEBBLE-GRAIN LEATHER POCKET RIM + OPEN-TABLE NEUTRAL 8-BALL HUD & ASSIGNED TARGET BAR
    // =========================================================================
    await page.evaluate(async () => {
      const app = window.__PURECUE__.app;
      app.startNewMatch('heyball', 'solo_match', 'semipro');
      await window.__PURECUE__.whenAssetsIdle();
      const tr = app.table.pockets.find((p) => p.id === 'pocket_TR');
      const railTopY = app.table.cushionNoseHeightRatio * app.table.ballDiameter + 0.0115;
      // Macro close-up inspection of slim 7.2mm pebble-grain cowhide rim & 9.2mm flush brass bezel!
      app.sceneMgr.cueRenderer.root.visible = false;
      app.sceneMgr.ballRenderer.setGuidesVisible(false);
      app.sceneMgr.camera.fov = 26;
      app.sceneMgr.camera.updateProjectionMatrix();
      app.sceneMgr.camera.position.set(tr.fallCenterX - 0.145, railTopY + 0.105, tr.fallCenterZ + 0.145);
      app.sceneMgr.camera.lookAt(tr.fallCenterX + 0.005, railTopY - 0.018, tr.fallCenterZ - 0.005);
      app['syncHudSnapshot']();
      app['updateLiveHudFrame'](performance.now(), 0);
      app.sceneMgr.render();
    });
    await snap(page, cdp, 'v6_7_slim_pebble_leather_pocket_and_open_hud.png');

    const v67HudAudit = await page.evaluate(() => {
      const app = window.__PURECUE__.app;
      const openHasNeutral = Boolean(document.querySelector('#hud-ticker .sp-neutral-rack'));
      const openTargetText = document.querySelector('#hud-ticker .sp-target-bar')?.textContent?.trim() ?? '';

      // Simulate legal group claim (Alice claims Stripes 9-15, Bob gets Solids 1-7)
      app.rules.isBreakShot = false;
      app.rules.poolOpenTable = false;
      app.rules.playerGroups = ['stripes', 'solids'];
      app.rules.currentPlayer = 0;
      app.camCtrl.resetCameraToStandardStance();
      app.camCtrl.snapOrbitNow();
      app.camCtrl.update(0.016, app.physics.balls, 0, app.table, true, false);
      app['syncHudSnapshot']();
      app['updateLiveHudFrame'](performance.now(), 0);
      app.sceneMgr.render();

      const assignedHasNeutral = Boolean(document.querySelector('#hud-ticker .sp-neutral-rack'));
      const assignedLeftFirstSlot =
        document.querySelector('#hud-ticker .sp-ball-group.left [data-ball-slot]')?.getAttribute('data-ball-slot') ?? '';
      const assignedTargetText = document.querySelector('#hud-ticker .sp-target-bar')?.textContent?.trim() ?? '';
      return {
        openHasNeutral,
        openTargetText,
        assignedHasNeutral,
        assignedLeftFirstSlot,
        assignedTargetText,
      };
    });
    console.log('[ASSERT V6.7 OPEN-TABLE NEUTRAL RACK & TARGET CALLOUT]', JSON.stringify(v67HudAudit));
    if (
      !v67HudAudit.openHasNeutral ||
      !v67HudAudit.openTargetText.includes('未分球') ||
      v67HudAudit.assignedHasNeutral ||
      v67HudAudit.assignedLeftFirstSlot !== '9' ||
      !v67HudAudit.assignedTargetText.includes('花色·大号')
    ) {
      throw new Error(`V6.7 Open-Table / Assigned Target HUD audit failed: ${JSON.stringify(v67HudAudit)}`);
    }
    await snap(page, cdp, 'v6_7_assigned_stripes_target_hud.png');

    // =========================================================================
    // 12. V6.4 ZERO-LEAK GPU/WEBGL STRESS TEST (20x CUE ARMORY + 10x ROOM/CLOTH REBUILD)
    // =========================================================================
    const gpuLeakAudit = await page.evaluate(async () => {
      const app = window.__PURECUE__.app;
      const texBefore = app.sceneMgr.renderer.info.memory.textures;

      // 20x open/unmount Cue Armory 3D WebGL showcase + switch presets
      for (let i = 0; i < 20; i++) {
        app.hud.togglePauseMenu('cue_armory');
        const presets = document.querySelectorAll('[data-cpreset]');
        if (presets.length > 0) {
          presets[i % presets.length].dispatchEvent(new MouseEvent('click', { bubbles: true }));
        }
        app.hud['closeModal']();
      }

      // 10x rebuild rooms across all 5 cloth colors & 3 hall themes (testing 6-entry LRU clothCache + PMREM cache)
      const colors = ['snooker_green', 'tv_blue', 'burgundy', 'tournament_gray', 'royal_purple'];
      const themes = ['classic_club', 'crucible_arena', 'modern_studio'];
      for (let i = 0; i < 10; i++) {
        const rm = JSON.parse(JSON.stringify(app.rooms[i % app.rooms.length]));
        rm.conditions.clothColor = colors[i % colors.length];
        rm.venueTheme = themes[i % themes.length];
        app.enterRoom(rm);
      }
      await window.__PURECUE__.whenAssetsIdle();
      app.sceneMgr.render();

      const texAfter = app.sceneMgr.renderer.info.memory.textures;
      return {
        texBefore,
        texAfter,
        texDelta: texAfter - texBefore,
      };
    });
    console.log('[ASSERT V6.4 ZERO-LEAK GPU/WEBGL STRESS TEST]', JSON.stringify(gpuLeakAudit));
    if (gpuLeakAudit.texDelta > 12 || webglWarnings.length > 0) {
      throw new Error(
        `GPU/WebGL memory or context leak detected: ${JSON.stringify({ gpuLeakAudit, webglWarnings })}`
      );
    }

    console.log(
      `[SUMMARY] Console/WebGL errors: ${consoleErrors.length}, WebGL warnings: ${webglWarnings.length}`
    );
    if (consoleErrors.length > 0 || webglWarnings.length > 0) {
      console.error([...consoleErrors, ...webglWarnings].join('\n'));
      throw new Error(
        `Found ${consoleErrors.length} runtime console/WebGL errors and ${webglWarnings.length} WebGL warnings!`
      );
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
