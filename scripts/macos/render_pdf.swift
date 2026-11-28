// Render PDF pages to high-res JPEG previews, properly handling /Rotate 90 / 270 landscape CAD sheets.
// Compile on macOS: swiftc -O scripts/macos/render_pdf.swift -o scripts/macos/bin/render_pdf
// Usage: render_pdf input.pdf out_dir [width=2400] [pages=1,2]
import PDFKit
import AppKit

let args = CommandLine.arguments
guard args.count >= 3 else {
  print("Usage: render_pdf input.pdf out_dir [width=2400] [pages=1,2]")
  exit(1)
}
let url = URL(fileURLWithPath: args[1])
let outDir = args[2]
let width = CGFloat(args.count > 3 ? (Double(args[3]) ?? 2400) : 2400)
let pagesArg = args.count > 4 ? args[4] : ""
guard let doc = PDFDocument(url: url) else { print("Failed to open PDF"); exit(1) }

try? FileManager.default.createDirectory(atPath: outDir, withIntermediateDirectories: true)
let pages: [Int] = pagesArg.isEmpty
  ? Array(1...doc.pageCount)
  : pagesArg.split(separator: ",").compactMap { Int($0) }

for i in pages {
  guard let page = doc.page(at: i - 1) else { continue }
  let rawBox = page.bounds(for: .mediaBox)
  let rot = ((page.rotation % 360) + 360) % 360
  let swapped = (rot == 90 || rot == 270)
  let pageW = swapped ? rawBox.height : rawBox.width
  let pageH = swapped ? rawBox.width : rawBox.height
  let scale = width / pageW
  let w = Int(round(pageW * scale))
  let h = Int(round(pageH * scale))
  let img = page.thumbnail(of: CGSize(width: w, height: h), for: .mediaBox)
  guard let tiff = img.tiffRepresentation,
        let rep = NSBitmapImageRep(data: tiff),
        let data = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.92]) else { continue }
  let name = String(format: "%@/p%02d.jpg", outDir, i)
  try! data.write(to: URL(fileURLWithPath: name))
  print("\(name) (\(w)x\(h), rot=\(rot))")
}
