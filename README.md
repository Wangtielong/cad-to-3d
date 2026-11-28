<div align="center">

# CAD to 3D White Model Skill

**丢进几张 CAD 平面图，让 AI 直接生成可交互的网页版 3D 建筑白模汇报系统**

无需打开 SketchUp / 3ds Max · 浏览器直开 · 一键分层 · 日夜四通道暖光 · 小人动线 · 同视角实景切光

[![License: MIT](https://img.shields.io/badge/License-MIT-002FA7.svg)](LICENSE)
[![Three.js](https://img.shields.io/badge/Engine-Three.js_WebGL-1d1d1f.svg)](https://threejs.org/)
[![Skill](https://img.shields.io/badge/Agent_Skill-Claude_Code_%7C_Antigravity_%7C_Codex-002FA7.svg)](SKILL.md)

<br />

<img src="assets/hero_cad_grow.jpg" alt="从真实 CAD 平面图生长出 3D 建筑白模" width="92%" />

</div>

---

## 这是什么？

传统的室内设计方案汇报大多停留在 **2D 平面图 + 静态 PPT**，客户很难一眼看懂多层空间的上下关系、挑空视野和早晚灯光氛围；而临时去拉全套 3D 渲染又太费时间。

这个开源仓库是一套**开箱即用的 AI Agent Skill + Three.js 建筑画廊白模模板**。把它装进你的 AI 编程工具，把整理好的 CAD 图纸放进文件夹，就能带着 AI 分步自动生成一套**发个网页就能逛的 3D 交互白模方案**：

| 夜间暖光全景 · 四通道建筑布光 | 白模 + 跨层动线 + 多灯光实景合体 |
| :---: | :---: |
| <img src="assets/hero_night_villa.jpg" alt="夜间暖光 3D 建筑白模" width="100%" /> | <img src="assets/hero_workflow_triad.jpg" alt="白模、动线与多灯光实景联动" width="100%" /> |

### 核心能力一览

- **纯 CAD 矢量直出**：自动解析 AutoCAD 导出的矢量 PDF（保留 OCG 图层）或 DXF，按电梯井 / 墙角基准点跨层对齐；
- **建筑画廊白模质感**：长焦 `FOV 6°` 轴测镜头、克莱因蓝 `#002FA7` 半调网点剖切面、28° 发丝轮廓线、GTAO 柔影，干净克制不带塑料味；
- **全套交互机关**：全景 / 一键四层爆炸（`E`）/ 单层剖切（`1–4`）/ 日夜切换（`Space`）/ 四种灯光场景 / 48+ 可动门体、双层褶皱窗帘与跨层电梯；
- **截图红笔圈图精修**：不用自己写一行代码，哪面墙、哪个柜子或车位不对，截图红框一圈发给 AI，改完自动截图验收；
- **动线与同视角实景切光**：支持叠加 3D 比例小人跨层漫游，并在重点房间挂接同角度 `日间 / 傍晚 / 夜晚` 多灯光实景图。

<div align="center">
  <img src="assets/hero_lighting_twin.jpg" alt="重点空间同视角多灯光实景实时切换" width="88%" />
</div>

---

## 4 步开箱即用

### 1. 安装 Skill 到你的 AI 编程工具

将本仓库克隆或下载到本地，把整个文件夹（或其中的 `SKILL.md`、`scripts/`、`templates/`、`docs/`）放进你使用的 AI 编程工具的 Skills 目录：

```bash
# 示例：安装到 Claude Code 全局 Skills 目录
git clone https://github.com/Wangtielong/cad-to-3d.git ~/.claude/skills/cad-to-3d
```

> 同样兼容 **Cursor / Antigravity / Codex / OpenCode** 等支持 `SKILL.md` 的 AI 编程工具；也可以直接把本仓库作为工作目录打开。

### 2. 准备好按层导出的 CAD 图纸

把项目每一层的 CAD 矢量 PDF（或 `.dxf`）放进同一个文件夹，例如：

```text
my-project/cad/
├── B1.pdf
├── 1F.pdf
├── 2F.pdf
└── 3F.pdf
```

### 3. 定好对齐基准，让 AI 启动建模

直接对 AI 说一句大白话即可触发完整 6 步工作流：

```text
请使用 cad-to-3d-white-model Skill，读取 ./cad/ 下的四层图纸。
多层按「电梯井中心」上下对齐（平层可改为：按入户门厅东北墙角对齐），
先做 1F 白模样板并截图给我确认，确认后再扩展全楼。
```

### 4. 红笔圈图改细节 & 挂接动线 / 效果图

- **改细节**：浏览器打开本地预览（`node scripts/serve.mjs`），哪里画歪了直接截图用红笔圈出来发给 AI，它会自行定位坐标修复并重新截图核对；
- **加展示亮点**：白模验收通过后，继续让 AI 加上小人动线路径，并把重点房间同角度的日间/傍晚/夜晚效果图挂进热点即可。

---

## 两条实操门槛（提前说清，少走弯路）

这套方法虽然已经跑通自动化，但实操中有**两个真实前提**一定要提前注意：

1. **CAD 作图习惯与图层要清晰**
   - 墙体、门窗/玻璃、固定柜体、活动家具、楼梯等需要分清图层，不要全堆在一个杂乱图层里；
   - 导出 PDF 前请先关闭尺寸标注、大面积填充阴影、机电点位等干扰图层，并勾选保留图层信息（详见 [CAD 出图整理清单](docs/cad-preparation.md)）。
2. **模型选型建议用一线大模型**
   - 本工作流强依赖模型的 2D→3D 空间拓扑理解与多轮视觉纠偏能力，**建议使用 Claude Opus 或 Gemini 等一线旗舰模型**运行；
   - 目前国内模型在复杂 3D 空间建模、跨层坐标还原与细节防穿模上还差点意思，容易跑偏。

---

## 仓库目录结构

```text
.
├── SKILL.md                      # AI Agent 标准 Skill 入口（6 步完整工作流与验收规范）
├── README.md                     # 本说明文档
├── docs/
│   ├── aesthetic-spec.md         # 建筑画廊白模视觉规范（镜头/材质/灯光/绿植红线）
│   ├── cad-preparation.md        # 室内设计师 CAD 图层清理与导出清单
│   └── visual-refinement.md      # 红框截图精修实战指南
├── scripts/
│   ├── extract_pdf_vectors.py    # 跨平台 PDF 矢量提取脚本（Python / PyMuPDF）
│   ├── extract_dxf_layers.py     # 跨平台 DXF 图层提取脚本（Python / ezdxf）
│   ├── serve.mjs                 # 零依赖 Node 本地静态预览服务器
│   └── macos/                    # macOS 原生 Swift 高速 PDF OCG 图层提取与预览工具
├── templates/
│   ├── index.html                # 通用 3D 白模交互页面模板
│   ├── css/model.css             # 建筑画廊极简 UI 样式
│   ├── js/                       # Three.js 白模渲染壳（材质/四通道暖光/可动门窗帘/分层绿植/防穿模）
│   └── schema/                   # 跨层标定 cal.json 与 white.json 数据模板
└── assets/                       # 脱敏成品效果展示图
```

---

## 交互快捷键（生成后的网页端）

| 按键 | 功能 | 按键 | 功能 |
| :---: | :--- | :---: | :--- |
| `0` | 全景模式（屋顶闭合） | `Space` | 日间 / 夜间暖光切换 |
| `E` | 四层一键爆炸展开 | `L` | 切换灯光场景（全屋 / 会客 / 就寝 / 展陈） |
| `1–4` | 单层剖切（B1 / 1F / 2F / 3F） | `D / C / V` | 联动开关全屋门体 / 双层窗帘 / 电梯 |
| `T` | 纯顶视平面切换 | `H` | 纯净模式（隐藏全部 UI，适合录屏展示） |

---

## License

基于 [MIT License](LICENSE) 开源，欢迎设计师与开发者自由复用、二开和分享。
