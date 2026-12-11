<div align="center">

# CAD to 3D White Model Skill

**丢进几张 CAD 平面图，让 AI 直接生成可交互的网页版 3D 建筑白模汇报系统**

无需打开 SketchUp / 3ds Max · 板楼平层 / 复式 / 别墅全适配 · 1:1 CAD 叠图硬校验 · 浏览器直开 · 日夜四通道暖光

[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/License-PolyForm_Noncommercial_1.0.0-002FA7.svg)](LICENSE)
[![Three.js](https://img.shields.io/badge/Engine-Three.js_WebGL-1d1d1f.svg)](https://threejs.org/)
[![Skill](https://img.shields.io/badge/Agent_Skill-Claude_Code_%7C_Antigravity_%7C_Codex-002FA7.svg)](SKILL.md)

<br />

<img src="assets/hero_cad_grow.jpg" alt="从真实 CAD 平面图生长出 3D 建筑白模" width="92%" />

</div>

---

## 这是什么？

传统的室内设计方案汇报大多停留在 **2D 平面图 + 静态 PPT**，客户很难一眼看懂空间动线、多层上下关系和早晚灯光氛围；而临时拉全套 3D 渲染又太费时间。

这个源码公开仓库是一套**开箱即用的 AI Agent Skill + 通用 CAD 几何提取脚本 + Three.js 建筑画廊白模渲染引擎**。把它装进你的 AI 编程工具，放进 CAD 图纸，就能带着 AI 分步生成一套**发个网页就能逛的 3D 交互白模方案**：

| 夜间暖光全景 · 四通道建筑布光 | 白模 + 跨层动线 + 多灯光实景合体 |
| :---: | :---: |
| <img src="assets/hero_night_villa.jpg" alt="夜间暖光 3D 建筑白模" width="100%" /> | <img src="assets/hero_workflow_triad.jpg" alt="白模、动线与多灯光实景联动" width="100%" /> |

### 核心能力一览

- **纯 CAD 矢量直出（零手猜）**：内置 5 cm 栅格形态学墙体提取（`scripts/grid.mjs`）与 4 cm 家具 OBB 自动提取（`scripts/furn.mjs`），支持矢量 PDF、DXF 与 DWG 裁剪转码；
- **建筑类型硬防呆（Typology Gate）**：原生区分 `flat`（板楼/高层平层）、`duplex`（复式/跃层）与 `villa`（独栋别墅），自动校验并杜绝给板楼平层瞎加别墅草坪/围墙/大园林；
- **1:1 叠图 + 三道自动化硬门禁**：`scripts/validate_white.mjs`（JSON 自洽：越界、假窗帘、类型违规、移门出洞、楼梯编号）、`scripts/cad_check.mjs`（与 CAD 一致：墙线覆盖、家具轮廓贴合度、门向、楼梯踏步、室外无脑补，别墅同样适用）、`scripts/overlay_check.py`（CAD 底图叠加，含门弧、移门箭头、楼梯编号）与 `scripts/capture.mjs`（无头 Chrome 零报错截图，含每层切层与门全开）；
- **机械化判读，弱模型也稳**：`extract_dxf_layers.py` 显式矩阵递归图块（不再静默丢图块）、`--survey` 找出多方案图框、`--floors` 一次输出各层世界坐标；`doors_from_cad.mjs` 从 CAD 门弧直接读出平开门的铰链与开向；楼梯按 CAD 踏步逐级生成（`treads`）；
- **开箱即用建筑画廊渲染壳**：AI 无需重写前端，只需生成 `data/white.json`，直接获得长焦 `FOV 6°` 轴测镜头、克莱因蓝 `#002FA7` 连续半调剖切面、28° 发丝轮廓线、GTAO 柔影、四通道夜景、可动门窗帘/电梯与东方叶卡防穿模绿植；
- **截图红笔圈图精修 & 实景联动**：支持红框圈图定向改模，以及 3D 比例小人动线与重点房间同视角多灯光实景切换。

<div align="center">
  <img src="assets/hero_lighting_twin.jpg" alt="重点空间同视角多灯光实景实时切换" width="88%" />
</div>

---

## 4 步开箱即用

### 1. 安装 Skill 到你的 AI 编程工具

```bash
# 示例：安装到 Claude Code 全局 Skills 目录
git clone https://github.com/Wangtielong/cad-to-3d.git ~/.claude/skills/cad-to-3d
```

> 同样兼容 **Cursor / Antigravity / Codex / OpenCode** 等支持 `SKILL.md` 的 AI 编程工具。

### 2. 准备好 CAD 图纸（矢量 PDF / DXF / DWG）

把项目图纸放进同一目录（建议每层单独导出一张保留图层信息的矢量 PDF 或 DXF，详见 [CAD 出图整理清单](docs/cad-preparation.md)）。

### 3. 说明建筑类型与基准，让 AI 启动建模

```text
请使用 cad-to-3d-white-model Skill，读取 ./cad/ 下的图纸。
本项目是板楼一层平层（typology: flat），仅按图还原室内与东侧实画露台，不要加院墙和大草坪。
先跑完图层盘点、1:1 CAD 叠图校验（validate_white.mjs + overlay_check.py）和首层白模截图给我确认。
```

### 4. 红笔圈图精修 & 挂接动线 / 效果图

浏览器打开本地预览（`node scripts/serve.mjs`），哪里需要微调直接截图红笔圈出，AI 会定向定位坐标修复并重拍局部特写验证。

---

## 仓库目录结构

```text
.
├── SKILL.md                      # AI Agent 标准 Skill 入口（六条硬红线 + 6 步工作流 + 三道门禁）
├── README.md                     # 本说明文档
├── docs/
│   ├── aesthetic-spec.md         # 建筑画廊白模视觉与建筑类型边界规范
│   ├── cad-semantics.md          # CAD 语义判读手册：混层、楼梯逐级、门向、下沉庭院/采光井归属（建模前必读）
│   ├── cad-preparation.md        # 室内设计师 CAD 图层清理与导出清单
│   └── visual-refinement.md      # 红框截图精修实战指南
├── scripts/
│   ├── extract_pdf_vectors.py    # 跨平台 PDF 矢量提取脚本（Python / PyMuPDF）
│   ├── extract_dxf_layers.py     # DXF 提取：显式矩阵递归图块、--survey 找图框、--floors 各层世界坐标、门弧/圆/图块；0 层按颜色拆层、自动绕过损坏的 MESH
│   ├── plot_layers.py            # 每个图层一格的对照图：看图决定 cal.json 的图层角色
│   ├── furn_sheet.py             # 每个家具盒子一格、放大到 CAD 符号上：逐格核对摆位和尺寸
│   ├── roles.mjs                 # 图层 → 构件角色映射（cal.json roles，cad_check 与 doors_from_cad 共用）
│   ├── grid.mjs                  # 零依赖 5 cm 栅格闭运算墙体/玻璃轮廓提取引擎
│   ├── furn.mjs                  # 零依赖 4 cm CAD 家具 OBB 与朝向自动提取引擎
│   ├── validate_white.mjs        # 门禁 1：white.json 自洽（类型/越界/假窗帘/移门出洞/楼梯编号/家具类型）
│   ├── cad_check.mjs             # 门禁 2：与 CAD 一致（墙线覆盖/房间被填实/家具贴合度/门向/楼梯踏步/室外无脑补）
│   ├── doors_from_cad.mjs        # CAD 门弧 → doors[]（铰链、关闭位、带符号开向；剔除床角/浴缸/柜门等非门弧）
│   ├── door_sense.mjs            # 门弧判读共享逻辑
│   ├── overlay_check.py          # 1:1 CAD 叠图（含门弧开向、移门箭头、楼梯级数编号）
│   ├── capture.mjs               # 门禁 3：无头 Chrome 截图（先跑门禁 1、2，未通过则拒绝出图；含每层切层、门全开、--jobs 近景）
│   ├── serve.mjs                 # 零依赖 Node 本地静态预览服务器
│   └── macos/                    # macOS 原生 Swift 高速 PDF OCG 图层提取与预览工具
├── templates/
│   ├── index.html                # 开箱即用的通用 3D 白模交互页（自动适配单层/多层）
│   ├── css/model.css             # 建筑画廊极简 UI 样式
│   ├── js/                       # 通用 Three.js 白模渲染壳（含 scene-builder.js 与 app.js）
│   └── schema/                   # 跨层标定 cal.json 与 white.json 数据规范
└── assets/                       # 脱敏成品效果展示图
```

---

## 交互快捷键（生成后的网页端）

| 按键 | 功能 | 按键 | 功能 |
| :---: | :--- | :---: | :--- |
| `0` | 全景模式 | `Space` | 日间 / 夜间暖光切换 |
| `E` | 多层一键爆炸展开 | `L` | 切换灯光场景（全屋 / 会客 / 就寝 / 展陈） |
| `1–4` | 单层剖切（多层项目） | `D / C / V` | 联动开关全屋门体 / 双层窗帘 / 电梯 |
| `T` | 纯顶视平面切换 | `H` | 纯净模式（隐藏全部 UI，适合录屏展示） |

---

## License / 授权声明

本项目采用 **[PolyForm Noncommercial License 1.0.0](LICENSE)**（非商用源码可用协议）发布：

- **允许（Permitted）**：欢迎个人下载、学习、研究、测试及非商业性质的体验与分享（分发时须保留本协议及下方版权声明）。
- **禁止（Not Permitted）**：**严禁任何形式的商业使用**，包括但不限于二次开发后售卖、商业项目/外包交付盈利，或由企业、第三方平台封装集成至商业产品 / SaaS 服务中牟利。
- **商业授权（Commercial Licensing）**：如需用于商业用途、企业内部/平台集成或定制合作，请通过 GitHub 联系仓库作者获取商业授权。

```text
Required Notice: Copyright (c) 2026 Wangtielong / CAD-to-3D Contributors (https://github.com/Wangtielong/cad-to-3d)
```
