import AppKit
// 書類アイコン: オレンジの紙（右上が折れた形）＋中央にアプリのアイコン
// 使い方: swift make-doc-icon.swift <アプリのアイコン1024px> <出力png> [small]
// small: 一覧表示などの小さいサイズ（16〜32px）用。紙の中をアイコンの絵で埋めて、ペン先を大きく見せる
let args = CommandLine.arguments
let appIcon = NSImage(contentsOfFile: args[1])!
let out = args[2]
let small = args.count > 3 && args[3] == "small"
let S: CGFloat = 1024
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(S), pixelsHigh: Int(S), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
let ctx = NSGraphicsContext.current!.cgContext
// 紙の大きさ（Apple の書類アイコンに近い比率）
let w: CGFloat = 760, h: CGFloat = 940
let x = (S - w) / 2, y = (S - h) / 2
let fold: CGFloat = small ? 130 : 160, r: CGFloat = 40
let page = NSBezierPath()
page.move(to: NSPoint(x: x + r, y: y))
page.line(to: NSPoint(x: x + w - r, y: y))
page.appendArc(withCenter: NSPoint(x: x + w - r, y: y + r), radius: r, startAngle: 270, endAngle: 360)
page.line(to: NSPoint(x: x + w, y: y + h - fold))
page.line(to: NSPoint(x: x + w - fold, y: y + h))
page.line(to: NSPoint(x: x + r, y: y + h))
page.appendArc(withCenter: NSPoint(x: x + r, y: y + h - r), radius: r, startAngle: 90, endAngle: 180)
page.line(to: NSPoint(x: x, y: y + r))
page.appendArc(withCenter: NSPoint(x: x + r, y: y + r), radius: r, startAngle: 180, endAngle: 270)
page.close()
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -10), blur: 24, color: NSColor.black.withAlphaComponent(0.28).cgColor)
NSColor.white.setFill(); page.fill()
ctx.restoreGState()
// アプリのアイコンの色に合わせたグラデーション（左上オレンジ → 右下ピンク寄り）
NSGradient(starting: NSColor(calibratedRed: 0.99, green: 0.70, blue: 0.40, alpha: 1), ending: NSColor(calibratedRed: 0.93, green: 0.47, blue: 0.43, alpha: 1))!.draw(in: page, angle: -60)
NSColor.black.withAlphaComponent(0.12).setStroke(); page.lineWidth = 4; page.stroke()
// 折り返し
let flap = NSBezierPath()
flap.move(to: NSPoint(x: x + w - fold, y: y + h))
flap.line(to: NSPoint(x: x + w - fold, y: y + h - fold + 30))
flap.appendArc(withCenter: NSPoint(x: x + w - fold + 30, y: y + h - fold + 30), radius: 30, startAngle: 180, endAngle: 270)
flap.line(to: NSPoint(x: x + w, y: y + h - fold))
flap.close()
NSColor(calibratedRed: 1.0, green: 0.86, blue: 0.72, alpha: 1).setFill(); flap.fill()
NSColor.black.withAlphaComponent(0.12).setStroke(); flap.lineWidth = 4; flap.stroke()
// アプリのアイコン
if small {
  // アイコンの縁を紙の外に出して切り取り、中の絵だけを大きく見せる
  ctx.saveGState(); page.addClip()
  let iw: CGFloat = 1320
  appIcon.draw(in: NSRect(x: (S - iw) / 2, y: (S - iw) / 2 - 20, width: iw, height: iw))
  ctx.restoreGState()
  NSColor.black.withAlphaComponent(0.25).setStroke(); page.lineWidth = 10; page.stroke()
  // 折り返しをアイコンの上に描き直す
  NSColor(calibratedRed: 1.0, green: 0.86, blue: 0.72, alpha: 1).setFill(); flap.fill()
  NSColor.black.withAlphaComponent(0.25).setStroke(); flap.lineWidth = 10; flap.stroke()
} else {
  let iw: CGFloat = 660
  appIcon.draw(in: NSRect(x: (S - iw) / 2, y: y + (h - iw) / 2 - 30, width: iw, height: iw))
}
NSGraphicsContext.restoreGraphicsState()
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
