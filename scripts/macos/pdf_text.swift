// Extract text tokens and their positions from a PDF (PDF coords, y up) → JSON [[text, cx, cy, w, h], ...]
import PDFKit
let args = CommandLine.arguments
let doc = PDFDocument(url: URL(fileURLWithPath: args[1]))!
let page = doc.page(at: 0)!
let s = (page.string ?? "") as NSString
var out: [[Any]] = []
var tok = "", r = CGRect.null
func flush() { if !tok.isEmpty && !r.isNull { out.append([tok, Double(r.midX), Double(r.midY), Double(r.width), Double(r.height)]) }; tok = ""; r = .null }
for i in 0..<s.length {
  let ch = s.substring(with: NSRange(location: i, length: 1))
  if ch.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { flush(); continue }
  let b = page.characterBounds(at: i)
  if !r.isNull && (abs(b.midY - r.midY) > max(b.height, r.height) * 0.6 && abs(b.midX - r.midX) > max(b.width, r.width) * 1.5) { flush() }
  tok += ch; r = r.isNull ? b : r.union(b)
}
flush()
try! JSONSerialization.data(withJSONObject: out).write(to: URL(fileURLWithPath: args[2]))
print(out.count)
