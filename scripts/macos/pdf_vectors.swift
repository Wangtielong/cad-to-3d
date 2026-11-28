// Extract vector paths from AutoCAD-exported PDFs, keeping layers (OCG) → JSON { layers: { name: { s: [[x1,y1,x2,y2]...], f: [[[x,y]...]...] } }, box }
// Usage: pdf_vectors in.pdf out.json [page=1]
import Foundation
import CoreGraphics

var rootCS: CGPDFContentStreamRef! = nil
final class St {
  var ctm = CGAffineTransform.identity
  var stack: [CGAffineTransform] = []
  var layerStack: [String] = []
  var path: [[CGPoint]] = []
  var cur: [CGPoint] = []
  var pt = CGPoint.zero
  var start = CGPoint.zero
  var out: [String: (s: [[Double]], f: [[[Double]]], p: [[Double]])] = [:]
  var props: CGPDFDictionaryRef?
  var xobjs: CGPDFDictionaryRef?
  var nums: [CGFloat] = []
  var layer: String { layerStack.last(where: { $0 != "" }) ?? "_none" }
}

func popNums(_ s: CGPDFScannerRef, _ n: Int) -> [CGFloat]? {
  var a = [CGFloat](repeating: 0, count: n)
  for i in (0..<n).reversed() { var v: CGPDFReal = 0; if !CGPDFScannerPopNumber(s, &v) { return nil }; a[i] = v }
  return a
}
func st(_ info: UnsafeMutableRawPointer?) -> St { Unmanaged<St>.fromOpaque(info!).takeUnretainedValue() }
func tp(_ s: St, _ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x, y: y).applying(s.ctm) }
func flushSub(_ s: St) { if s.cur.count > 1 { s.path.append(s.cur) }; s.cur = [] }
func paint(_ s: St, stroke: Bool, fill: Bool) {
  flushSub(s)
  var e = s.out[s.layer] ?? (s: [], f: [], p: [])
  for sub in s.path {
    if stroke && sub.count > 4 { let a = sub.first!, b = sub.last!; if hypot(a.x - b.x, a.y - b.y) < 0.05 { e.p.append(sub.flatMap { [Double($0.x), Double($0.y)] }) } }
    if stroke { for i in 0..<(sub.count - 1) { let a = sub[i], b = sub[i + 1]; if a != b { e.s.append([Double(a.x), Double(a.y), Double(b.x), Double(b.y)]) } } }
    if fill && sub.count > 2 { e.f.append(sub.map { [Double($0.x), Double($0.y)] }) }
  }
  s.out[s.layer] = e
  s.path = []
}

let table = CGPDFOperatorTableCreate()!
CGPDFOperatorTableSetCallback(table, "q") { _, i in let s = st(i); s.stack.append(s.ctm) }
CGPDFOperatorTableSetCallback(table, "Q") { _, i in let s = st(i); if let c = s.stack.popLast() { s.ctm = c } }
CGPDFOperatorTableSetCallback(table, "cm") { sc, i in
  let s = st(i); guard let n = popNums(sc, 6) else { return }
  s.ctm = CGAffineTransform(a: n[0], b: n[1], c: n[2], d: n[3], tx: n[4], ty: n[5]).concatenating(s.ctm)
}
CGPDFOperatorTableSetCallback(table, "m") { sc, i in let s = st(i); guard let n = popNums(sc, 2) else { return }; flushSub(s); s.pt = tp(s, n[0], n[1]); s.start = s.pt; s.cur = [s.pt] }
CGPDFOperatorTableSetCallback(table, "l") { sc, i in let s = st(i); guard let n = popNums(sc, 2) else { return }; s.pt = tp(s, n[0], n[1]); s.cur.append(s.pt) }
func bez(_ s: St, _ p1: CGPoint, _ p2: CGPoint, _ p3: CGPoint) {
  let p0 = s.pt
  for k in 1...8 { let t = CGFloat(k) / 8, u = 1 - t
    s.cur.append(CGPoint(x: u*u*u*p0.x + 3*u*u*t*p1.x + 3*u*t*t*p2.x + t*t*t*p3.x, y: u*u*u*p0.y + 3*u*u*t*p1.y + 3*u*t*t*p2.y + t*t*t*p3.y)) }
  s.pt = p3
}
CGPDFOperatorTableSetCallback(table, "c") { sc, i in let s = st(i); guard let n = popNums(sc, 6) else { return }; bez(s, tp(s, n[0], n[1]), tp(s, n[2], n[3]), tp(s, n[4], n[5])) }
CGPDFOperatorTableSetCallback(table, "v") { sc, i in let s = st(i); guard let n = popNums(sc, 4) else { return }; bez(s, s.pt, tp(s, n[0], n[1]), tp(s, n[2], n[3])) }
CGPDFOperatorTableSetCallback(table, "y") { sc, i in let s = st(i); guard let n = popNums(sc, 4) else { return }; let p3 = tp(s, n[2], n[3]); bez(s, tp(s, n[0], n[1]), p3, p3) }
CGPDFOperatorTableSetCallback(table, "h") { _, i in let s = st(i); if !s.cur.isEmpty { s.cur.append(s.start) } }
CGPDFOperatorTableSetCallback(table, "re") { sc, i in
  let s = st(i); guard let n = popNums(sc, 4) else { return }; flushSub(s)
  let a = tp(s, n[0], n[1]), b = tp(s, n[0] + n[2], n[1]), c = tp(s, n[0] + n[2], n[1] + n[3]), d = tp(s, n[0], n[1] + n[3])
  s.path.append([a, b, c, d, a]); s.pt = a
}
for op in ["S"] { CGPDFOperatorTableSetCallback(table, op) { _, i in paint(st(i), stroke: true, fill: false) } }
CGPDFOperatorTableSetCallback(table, "s") { _, i in let s = st(i); if !s.cur.isEmpty { s.cur.append(s.start) }; paint(s, stroke: true, fill: false) }
for op in ["f", "F", "f*"] { CGPDFOperatorTableSetCallback(table, op) { _, i in paint(st(i), stroke: false, fill: true) } }
for op in ["B", "B*", "b", "b*"] { CGPDFOperatorTableSetCallback(table, op) { _, i in paint(st(i), stroke: true, fill: true) } }
CGPDFOperatorTableSetCallback(table, "n") { _, i in let s = st(i); flushSub(s); s.path = [] }
CGPDFOperatorTableSetCallback(table, "BMC") { sc, i in let s = st(i); var nm: UnsafePointer<Int8>? = nil; CGPDFScannerPopName(sc, &nm); s.layerStack.append("") }
CGPDFOperatorTableSetCallback(table, "BDC") { sc, i in
  let s = st(i)
  var name = ""
  var obj: CGPDFObjectRef? = nil
  if CGPDFScannerPopObject(sc, &obj), let o = obj {
    var pn: UnsafePointer<Int8>? = nil
    var d: CGPDFDictionaryRef? = nil
    if CGPDFObjectGetValue(o, .name, &pn), let p = s.props { CGPDFDictionaryGetDictionary(p, pn!, &d) }
    else { CGPDFObjectGetValue(o, .dictionary, &d) }
    if let dd = d { var str: CGPDFStringRef? = nil; if CGPDFDictionaryGetString(dd, "Name", &str), let ss = str, let cf = CGPDFStringCopyTextString(ss) { name = cf as String } }
  }
  var tag: UnsafePointer<Int8>? = nil; CGPDFScannerPopName(sc, &tag)
  s.layerStack.append(name)
}
CGPDFOperatorTableSetCallback(table, "EMC") { _, i in let s = st(i); _ = s.layerStack.popLast() }
CGPDFOperatorTableSetCallback(table, "Do") { sc, i in
  let s = st(i)
  var nm: UnsafePointer<Int8>? = nil
  guard CGPDFScannerPopName(sc, &nm), let x = s.xobjs else { return }
  var stream: CGPDFStreamRef? = nil
  guard CGPDFDictionaryGetStream(x, nm!, &stream), let strm = stream, let sd = CGPDFStreamGetDictionary(strm) else { return }
  var sub: UnsafePointer<Int8>? = nil
  guard CGPDFDictionaryGetName(sd, "Subtype", &sub), String(cString: sub!) == "Form" else { return }
  let saved = s.ctm, savedX = s.xobjs, savedP = s.props
  var mat: CGPDFArrayRef? = nil
  if CGPDFDictionaryGetArray(sd, "Matrix", &mat), let m = mat {
    var v = [CGFloat](repeating: 0, count: 6)
    for k in 0..<6 { var r: CGPDFReal = 0; CGPDFArrayGetNumber(m, k, &r); v[k] = r }
    s.ctm = CGAffineTransform(a: v[0], b: v[1], c: v[2], d: v[3], tx: v[4], ty: v[5]).concatenating(s.ctm)
  }
  var res: CGPDFDictionaryRef? = nil
  if CGPDFDictionaryGetDictionary(sd, "Resources", &res), let r = res {
    var xo: CGPDFDictionaryRef? = nil; if CGPDFDictionaryGetDictionary(r, "XObject", &xo) { s.xobjs = xo }
    var pr: CGPDFDictionaryRef? = nil; if CGPDFDictionaryGetDictionary(r, "Properties", &pr) { s.props = pr }
  }
  let cs = CGPDFContentStreamCreateWithStream(strm, res ?? sd, rootCS)
  let scn = CGPDFScannerCreate(cs, table, i)
  CGPDFScannerScan(scn)
  s.ctm = saved; s.xobjs = savedX; s.props = savedP
}

let args = CommandLine.arguments
let doc = CGPDFDocument(URL(fileURLWithPath: args[1]) as CFURL)!
let pageNo = args.count > 3 ? Int(args[3])! : 1
let page = doc.page(at: pageNo)!
let S = St()
if let pd = page.dictionary {
  var res: CGPDFDictionaryRef? = nil
  if CGPDFDictionaryGetDictionary(pd, "Resources", &res), let r = res {
    var pr: CGPDFDictionaryRef? = nil; if CGPDFDictionaryGetDictionary(r, "Properties", &pr) { S.props = pr }
    var xo: CGPDFDictionaryRef? = nil; if CGPDFDictionaryGetDictionary(r, "XObject", &xo) { S.xobjs = xo }
  }
}
let info = Unmanaged.passUnretained(S).toOpaque()
rootCS = CGPDFContentStreamCreateWithPage(page)
let scanner = CGPDFScannerCreate(rootCS, table, info)
CGPDFScannerScan(scanner)
let box = page.getBoxRect(.mediaBox)
var json: [String: Any] = ["box": [box.minX, box.minY, box.maxX, box.maxY]]
var L: [String: Any] = [:]
for (k, v) in S.out { L[k] = ["s": v.s, "f": v.f, "p": v.p] }
json["layers"] = L
let data = try! JSONSerialization.data(withJSONObject: json)
try! data.write(to: URL(fileURLWithPath: args[2]))
for (k, v) in S.out.sorted(by: { $0.value.s.count > $1.value.s.count }) { print(k, v.s.count, v.f.count) }
