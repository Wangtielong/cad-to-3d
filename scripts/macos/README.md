# macOS 原生 Swift 高速 PDF 提取工具

如果不方便配置 Python 环境，在 macOS 上可直接用系统自带的 `swiftc` 编译以下三个无外部依赖原生工具（直接调用 Apple CoreGraphics / PDFKit，保留最完整的 AutoCAD OCG 图层结构）：

```bash
mkdir -p scripts/macos/bin
swiftc -O scripts/macos/pdf_vectors.swift -o scripts/macos/bin/pdf_vectors
swiftc -O scripts/macos/pdf_text.swift    -o scripts/macos/bin/pdf_text
swiftc -O scripts/macos/render_pdf.swift  -o scripts/macos/bin/render_pdf
```

使用示例：

```bash
# 提取矢量路径与 OCG 图层
./scripts/macos/bin/pdf_vectors ./cad/1F.pdf ./data/cad/1F.json

# 提取图纸文字标签坐标
./scripts/macos/bin/pdf_text ./cad/1F.pdf ./data/cad/1F_text.json

# 渲染高清单页平面对照图（自动处理 /Rotate 270 横竖页）
./scripts/macos/bin/render_pdf ./cad/1F.pdf ./data/ref 2400
```
