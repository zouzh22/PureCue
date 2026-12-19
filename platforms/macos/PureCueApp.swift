import Cocoa
import CoreGraphics
import WebKit

final class LocalAssetSchemeHandler: NSObject, WKURLSchemeHandler {
    private let webRoot: URL

    init(webRoot: URL) {
        self.webRoot = webRoot
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
            return
        }

        var relPath = url.path
        if relPath.isEmpty || relPath == "/" {
            relPath = "/index.html"
        }
        let cleanRel = String(relPath.dropFirst())
        let targetURL = webRoot.appendingPathComponent(cleanRel).standardizedFileURL

        guard targetURL.path.hasPrefix(webRoot.standardizedFileURL.path),
              let data = try? Data(contentsOf: targetURL, options: .mappedIfSafe) else {
            urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
            return
        }

        let mime = Self.mimeType(for: targetURL.pathExtension)
        let headers: [String: String] = [
            "Content-Type": mime,
            "Content-Length": "\(data.count)",
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-store, no-cache, must-revalidate"
        ]

        if let response = HTTPURLResponse(
            url: url,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: headers
        ) {
            urlSchemeTask.didReceive(response)
            urlSchemeTask.didReceive(data)
            urlSchemeTask.didFinish()
        } else {
            urlSchemeTask.didFailWithError(URLError(.cannotParseResponse))
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}

    private static func mimeType(for ext: String) -> String {
        switch ext.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "js", "mjs": return "application/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "hdr": return "application/octet-stream"
        case "wav": return "audio/wav"
        case "glb": return "model/gltf-binary"
        case "woff2": return "font/woff2"
        default: return "application/octet-stream"
        }
    }
}

final class SilentGameWindow: NSWindow {
    // Suppresses macOS AppKit's fallback NSBeep() when gameplay keys (S, E, B, V, M, F, WASD...)
    // are pressed or held while WKWebView's 3D canvas (rather than a text <input>) has focus.
    override func keyDown(with event: NSEvent) {}

    override func noResponder(for eventSelector: Selector) {
        if eventSelector == #selector(NSResponder.keyDown(with:)) {
            return
        }
        super.noResponder(for: eventSelector)
    }
}

final class SilentGameWebView: WKWebView {
    // Immediately deliver the very first click when switching back from another macOS app!
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool {
        return true
    }

    override func noResponder(for eventSelector: Selector) {
        if eventSelector == #selector(NSResponder.keyDown(with:)) {
            return
        }
        super.noResponder(for: eventSelector)
    }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKUIDelegate, WKScriptMessageHandler {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var mouseCaptured = false
    private var cursorHidden = false

    // Coalesced 120Hz mouse delta accumulator: prevents high-polling (500-1000Hz) NSEvent storms
    // from queuing asynchronous WebKit IPC messages ("mouse stopped but ball still moving" bug),
    // while recording exact native monotonic elapsed `dtMs` for jitter-free stroke velocity!
    private var pendingDx: CGFloat = 0
    private var pendingDy: CGFloat = 0
    private var pendingBatchStartUptime: TimeInterval = 0
    private var lastFlushUptime: TimeInterval = 0
    private var flushTimer: Timer?
    private var evalInFlight = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        setupMainMenu()

        let screenRect = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let winW = min(max(1340, screenRect.width * 0.90), 2048)
        let winH = min(max(840, screenRect.height * 0.90), 1240)
        let winRect = NSRect(
            x: screenRect.midX - winW * 0.5,
            y: screenRect.midY - winH * 0.5,
            width: winW,
            height: winH
        )

        window = SilentGameWindow(
            contentRect: winRect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "PureCue"
        window.appearance = NSAppearance(named: .darkAqua)
        window.backgroundColor = NSColor(calibratedRed: 0.04, green: 0.05, blue: 0.08, alpha: 1.0)
        window.titlebarAppearsTransparent = false
        window.titleVisibility = .visible
        window.collectionBehavior = [.fullScreenPrimary]
        window.minSize = NSSize(width: 980, height: 640)
        window.acceptsMouseMovedEvents = true
        window.delegate = self

        let config = WKWebViewConfiguration()
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(self, name: "nativeLock")

        let bridgeJS = """
        window.__IS_NATIVE_MACOS_APP__ = true;
        Element.prototype.requestPointerLock = function() {
          window.__NATIVE_POINTER_LOCKED__ = true;
          if (document.body) document.body.classList.add('pointer-locked');
          window.webkit.messageHandlers.nativeLock.postMessage({ lock: true });
          return Promise.resolve();
        };
        document.exitPointerLock = function() {
          window.__NATIVE_POINTER_LOCKED__ = false;
          if (document.body) document.body.classList.remove('pointer-locked');
          window.webkit.messageHandlers.nativeLock.postMessage({ lock: false });
        };
        """
        config.userContentController.addUserScript(
            WKUserScript(source: bridgeJS, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )

        let resourceRoot = Bundle.main.resourceURL?.appendingPathComponent("web")
            ?? URL(fileURLWithPath: FileManager.default.currentDirectoryPath).appendingPathComponent("dist")
        let schemeHandler = LocalAssetSchemeHandler(webRoot: resourceRoot)
        config.setURLSchemeHandler(schemeHandler, forURLScheme: "purecue")

        webView = SilentGameWebView(frame: window.contentView!.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.uiDelegate = self
        webView.setValue(false, forKey: "drawsBackground")

        window.contentView?.addSubview(webView)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        installRawMouseMonitor()
        startCoalescedMouseFlushTimer()

        let cacheTypes: Set<String> = [WKWebsiteDataTypeDiskCache, WKWebsiteDataTypeMemoryCache]
        WKWebsiteDataStore.default().removeData(ofTypes: cacheTypes, modifiedSince: .distantPast) { [weak self] in
            Task { @MainActor in
                if let entryURL = URL(string: "purecue://app/index.html") {
                    self?.webView.load(URLRequest(url: entryURL, cachePolicy: .reloadIgnoringLocalCacheData))
                }
            }
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        if let dict = message.body as? [String: Any], let lock = dict["lock"] as? Bool {
            setMouseCapture(lock)
        }
    }

    func windowDidBecomeKey(_ notification: Notification) {
        tryAutoRecaptureIfOnLiveTable()
    }

    func applicationDidBecomeActive(_ notification: Notification) {
        tryAutoRecaptureIfOnLiveTable()
    }

    func windowDidResignKey(_ notification: Notification) {
        setMouseCapture(false)
    }

    func applicationDidResignActive(_ notification: Notification) {
        setMouseCapture(false)
    }

    private func tryAutoRecaptureIfOnLiveTable() {
        guard NSApp.isActive, window != nil, window.isKeyWindow, !mouseCaptured, webView != nil else { return }
        // Only recapture automatically if cursor is currently inside the 3D table content area AND no menu/replay/2D-view/help is open!
        let mouseInScreen = NSEvent.mouseLocation
        let contentInWin = webView.convert(webView.bounds, to: nil)
        let contentOnScreen = window.convertToScreen(contentInWin).insetBy(dx: 12, dy: 18)
        guard contentOnScreen.contains(mouseInScreen) else { return }

        webView.evaluateJavaScript("""
        (function() {
          if (!window.__PURECUE__) return false;
          var app = window.__PURECUE__.app;
          if (!app || app.hud.isMenuOpen() || app.replay.isReplaying) return false;
          if (app.camCtrl.posture === 'overhead_2d' || app.camCtrl.isHelpPinned) return false;
          return true;
        })();
        """) { [weak self] result, _ in
            Task { @MainActor in
                if let canLock = result as? Bool, canLock {
                    self?.setMouseCapture(true)
                }
            }
        }
    }

    func applicationWillTerminate(_ notification: Notification) {
        flushTimer?.invalidate()
        flushTimer = nil
        setMouseCapture(false)
    }

    private func setMouseCapture(_ capture: Bool) {
        pendingDx = 0
        pendingDy = 0
        if !capture {
            // Unconditionally restore OS cursor association & visibility even if state was already false!
            CGAssociateMouseAndMouseCursorPosition(1)
            if cursorHidden {
                NSCursor.unhide()
                cursorHidden = false
            }
            mouseCaptured = false
            webView?.evaluateJavaScript("window.__NATIVE_POINTER_LOCKED__ = false; document.body && document.body.classList.remove('pointer-locked'); if (window.__PURECUE__) window.__PURECUE__.app.camCtrl.isPointerLocked = false;", completionHandler: nil)
            return
        }
        guard !mouseCaptured else { return }
        // Never steal the OS cursor if PureCue is currently unfocused in the background!
        guard NSApp.isActive, window != nil, window.isKeyWindow else { return }
        mouseCaptured = true
        let contentInWin = webView.convert(webView.bounds, to: nil)
        let contentOnScreen = window.convertToScreen(contentInWin)
        if let screen = window.screen ?? NSScreen.main {
            let cgY = screen.frame.height - contentOnScreen.midY
            CGWarpMouseCursorPosition(CGPoint(x: contentOnScreen.midX, y: cgY))
        }
        CGAssociateMouseAndMouseCursorPosition(0)
        if !cursorHidden {
            NSCursor.hide()
            cursorHidden = true
        }
        webView.evaluateJavaScript("window.__NATIVE_POINTER_LOCKED__ = true; document.body && document.body.classList.add('pointer-locked'); if (window.__PURECUE__) window.__PURECUE__.app.camCtrl.isPointerLocked = true;", completionHandler: nil)
    }

    private func startCoalescedMouseFlushTimer() {
        let timer = Timer(timeInterval: 1.0 / 120.0, repeats: true) { [weak self] _ in
            Task { @MainActor in
                self?.flushCoalescedMouseDeltas()
            }
        }
        RunLoop.main.add(timer, forMode: .common)
        flushTimer = timer
    }

    private func flushCoalescedMouseDeltas() {
        guard mouseCaptured else {
            pendingDx = 0
            pendingDy = 0
            return
        }
        // Backpressure guard: if WebContent process hasn't finished previous tick's JS eval,
        // keep accumulating in native memory so zero IPC backlog ever builds up!
        guard !evalInFlight else { return }
        let dx = pendingDx
        let dy = pendingDy
        guard dx != 0 || dy != 0 else { return }

        pendingDx = 0
        pendingDy = 0
        let nowUp = ProcessInfo.processInfo.systemUptime
        let sinceFlushMs = lastFlushUptime > 0 ? (nowUp - lastFlushUptime) * 1000.0 : 8.33
        let batchSpanMs = pendingBatchStartUptime > 0 ? (nowUp - pendingBatchStartUptime) * 1000.0 : 8.33
        // If user paused stationary (>60ms since last flush), measure over active movement span (>= 8.33ms);
        // otherwise measure exact wall-clock inter-flush interval so 120Hz coalesced batches never spike!
        let dtMs = sinceFlushMs > 60.0 ? max(8.33, batchSpanMs) : max(4.0, sinceFlushMs)
        pendingBatchStartUptime = 0
        lastFlushUptime = nowUp
        evalInFlight = true
        webView.evaluateJavaScript(
            "window.__NATIVE_MOUSE_DELTA__ && window.__NATIVE_MOUSE_DELTA__(\(dx), \(dy), \(dtMs));"
        ) { [weak self] _, _ in
            Task { @MainActor in
                self?.evalInFlight = false
            }
        }
    }

    private func installRawMouseMonitor() {
        NSEvent.addLocalMonitorForEvents(matching: [.mouseMoved, .leftMouseDragged, .rightMouseDragged, .otherMouseDragged, .keyDown]) { [weak self] event in
            guard let self = self else { return event }
            if self.mouseCaptured && event.type == .keyDown && event.keyCode == 53 {
                // Escape (53) unconditionally unlocks OS cursor at hardware level;
                // K / P / F / H unlock cleanly via JS `document.exitPointerLock()` only when their overlay opens!
                self.setMouseCapture(false)
                return event
            }
            if self.mouseCaptured && (event.type == .mouseMoved || event.type == .leftMouseDragged || event.type == .rightMouseDragged || event.type == .otherMouseDragged) {
                if self.pendingDx == 0 && self.pendingDy == 0 {
                    self.pendingBatchStartUptime = ProcessInfo.processInfo.systemUptime
                }
                self.pendingDx += event.deltaX
                self.pendingDy += event.deltaY
            }
            return event
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return true
    }

    private func setupMainMenu() {
        let mainMenu = NSMenu()
        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "关于 PureCue Simulator", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "隐藏 PureCue", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "退出 PureCue", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appMenuItem.submenu = appMenu

        let viewMenuItem = NSMenuItem()
        mainMenu.addItem(viewMenuItem)
        let viewMenu = NSMenu(title: "视图")
        let fsItem = NSMenuItem(title: "切换全屏模式", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        fsItem.keyEquivalentModifierMask = [.command, .control]
        viewMenu.addItem(fsItem)
        viewMenuItem.submenu = viewMenu

        NSApp.mainMenu = mainMenu
    }
}

@main
@MainActor
struct PureCueLauncher {
    static func main() {
        let app = NSApplication.shared
        app.setActivationPolicy(.regular)
        let delegate = AppDelegate()
        app.delegate = delegate
        app.run()
    }
}
