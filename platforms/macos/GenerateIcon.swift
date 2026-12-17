import Cocoa

let size = 1024
let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: size,
    pixelsHigh: size,
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: 0,
    bitsPerPixel: 0
)!

NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)

let rect = NSRect(x: 64, y: 64, width: 896, height: 896)
let squircle = NSBezierPath(roundedRect: rect, xRadius: 205, yRadius: 205)

// Championship Tournament Green Baize Background
let bgGrad = NSGradient(colors: [
    NSColor(calibratedRed: 0.14, green: 0.49, blue: 0.27, alpha: 1.0),
    NSColor(calibratedRed: 0.06, green: 0.24, blue: 0.13, alpha: 1.0)
])!
bgGrad.draw(in: squircle, angle: -55)

// Gold border ring
NSColor(calibratedRed: 0.84, green: 0.67, blue: 0.31, alpha: 0.92).setStroke()
squircle.lineWidth = 14
squircle.stroke()

// Drop shadow under ball
let shadowPath = NSBezierPath(ovalIn: NSRect(x: 265, y: 205, width: 494, height: 494))
NSColor(calibratedWhite: 0.0, alpha: 0.42).setFill()
shadowPath.fill()

// Glossy Phenolic 8-Ball Sphere
let ballRect = NSRect(x: 262, y: 262, width: 500, height: 500)
let ballPath = NSBezierPath(ovalIn: ballRect)
let ballGrad = NSGradient(colors: [
    NSColor(calibratedRed: 0.22, green: 0.25, blue: 0.30, alpha: 1.0),
    NSColor(calibratedRed: 0.05, green: 0.06, blue: 0.08, alpha: 1.0)
])!
ballGrad.draw(in: ballPath, relativeCenterPosition: NSPoint(x: -0.28, y: 0.32))

// Ivory Number Medallion
let medRect = NSRect(x: 412, y: 412, width: 200, height: 200)
let medPath = NSBezierPath(ovalIn: medRect)
NSColor(calibratedRed: 0.97, green: 0.95, blue: 0.90, alpha: 1.0).setFill()
medPath.fill()

// Crisp "8" Numeral
let paragraph = NSMutableParagraphStyle()
paragraph.alignment = .center
let attrs: [NSAttributedString.Key: Any] = [
    .font: NSFont.systemFont(ofSize: 132, weight: .heavy),
    .foregroundColor: NSColor(calibratedWhite: 0.08, alpha: 1.0),
    .paragraphStyle: paragraph
]
let str = NSString(string: "8")
str.draw(in: NSRect(x: 412, y: 432, width: 200, height: 160), withAttributes: attrs)

// Rectangular Overhead Canopy Specular Reflection Highlight
let specPath = NSBezierPath(roundedRect: NSRect(x: 350, y: 615, width: 145, height: 58), xRadius: 24, yRadius: 24)
NSColor(calibratedWhite: 1.0, alpha: 0.36).setFill()
specPath.fill()

// English Ash Cue Stick Diagonal Accent
let cuePath = NSBezierPath()
cuePath.move(to: NSPoint(x: 118, y: 118))
cuePath.line(to: NSPoint(x: 305, y: 305))
cuePath.lineWidth = 28
cuePath.lineCapStyle = .round
NSColor(calibratedRed: 0.88, green: 0.76, blue: 0.56, alpha: 1.0).setStroke()
cuePath.stroke()

NSGraphicsContext.restoreGraphicsState()

let outPath = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "icon_1024.png"
if let png = rep.representation(using: .png, properties: [:]) {
    try png.write(to: URL(fileURLWithPath: outPath))
}
