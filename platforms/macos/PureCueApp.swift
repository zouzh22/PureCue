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
              let data = try? Data(contentsOf: targetURL) else {
            urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
            return
        }

        let mime = Self.mimeType(for: targetURL.pathExtension)
        let headers: [String: String] = [
            "Content-Type": mime,
            "Content-Length": "\(data.count)",
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "public, max-age=3600"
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

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKUIDelegate, WKScriptMessageHandler {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var mouseCaptured = false
    private var cursorHidden = false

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

        window = NSWindow(
            contentRect: winRect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.title = "PureCue Simulator"
        window.appearance = NSAppearance(named: .darkAqua)
        window.backgroundColor = NSColor(calibratedRed: 0.03, green: 0.04, blue: 0.06, alpha: 1.0)
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.collectionBehavior = [.fullScreenPrimary]
        window.minSize = NSSize(width: 980, height: 640)
        window.acceptsMouseMovedEvents = true
        window.delegate = self

        let config = WKWebViewConfiguration()
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(self, name: "nativeLock")

        // Bridge HTML5 requestPointerLock / exitPointerLock & Esc menu state cleanly to native CoreGraphics!
        let bridgeJS = """
        window.__IS_NATIVE_MACOS_APP__ = true;
        Element.prototype.requestPointerLock = function() {
          window.webkit.messageHandlers.nativeLock.postMessage({ lock: true });
        };
        document.exitPointerLock = function() {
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

        webView = WKWebView(frame: window.contentView!.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.uiDelegate = self
        webView.setValue(false, forKey: "drawsBackground")

        window.contentView?.addSubview(webView)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        installRawMouseMonitor()

        if let entryURL = URL(string: "purecue://app/index.html") {
            webView.load(URLRequest(url: entryURL))
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        if let dict = message.body as? [String: Any], let lock = dict["lock"] as? Bool {
            setMouseCapture(lock)
        }
    }

    func windowDidResignKey(_ notification: Notification) {
        setMouseCapture(false)
    }

    func applicationWillTerminate(_ notification: Notification) {
        setMouseCapture(false)
    }

    private func setMouseCapture(_ capture: Bool) {
        guard capture != mouseCaptured else { return }
        mouseCaptured = capture
        if capture {
            // Warp cursor to center of window and disassociate screen edge clamping for infinite 360° aiming!
            let frame = window.frame
            if let screen = window.screen ?? NSScreen.main {
                let cgY = screen.frame.height - frame.midY
                CGWarpMouseCursorPosition(CGPoint(x: frame.midX, y: cgY))
            }
            CGAssociateMouseAndMouseCursorPosition(0)
            if !cursorHidden {
                NSCursor.hide()
                cursorHidden = true
            }
            webView.evaluateJavaScript("window.__NATIVE_POINTER_LOCKED__ = true; if (window.__PURECUE__) window.__PURECUE__.app.camCtrl.isPointerLocked = true;", completionHandler: nil)
        } else {
            CGAssociateMouseAndMouseCursorPosition(1)
            if cursorHidden {
                NSCursor.unhide()
                cursorHidden = false
            }
            webView.evaluateJavaScript("window.__NATIVE_POINTER_LOCKED__ = false; if (window.__PURECUE__) window.__PURECUE__.app.camCtrl.isPointerLocked = false;", completionHandler: nil)
        }
    }

    private func installRawMouseMonitor() {
        NSEvent.addLocalMonitorForEvents(matching: [.mouseMoved, .leftMouseDragged, .rightMouseDragged, .keyDown]) { [weak self] event in
            guard let self = self else { return event }
            if event.type == .keyDown && event.keyCode == 53 { // Escape key
                self.setMouseCapture(false)
                return event
            }
            if self.mouseCaptured && (event.type == .mouseMoved || event.type == .leftMouseDragged || event.type == .rightMouseDragged) {
                let dx = event.deltaX
                let dy = event.deltaY
                if dx != 0 || dy != 0 {
                    self.webView.evaluateJavaScript("window.__NATIVE_MOUSE_DELTA__ && window.__NATIVE_MOUSE_DELTA__(\(dx), \(dy));", completionHandler: nil)
                }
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
