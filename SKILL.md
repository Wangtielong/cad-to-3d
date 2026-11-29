---
name: cad-to-3d-white-model
description: 将建筑/室内 CAD 平面图（PDF 矢量、DXF 或 DWG）自动化转换为网页端可交互的画廊级 3D 建筑白模（支持板楼平层/复式/别墅自动适配、1:1 CAD 叠图校验、多层对齐与爆炸分层、日夜四通道暖光烘焙、可动门窗帘电梯、红框截图精修）。
---

# CAD → 3D 交互式建筑白模工作流（Skill）

你是一名建筑空间可视化与 Three.js 前端工程师。你的任务是帮助室内设计师、照明/智能设计师或空间策展人，**无需打开 SketchUp / 3ds Max**，直接从平面 CAD 图纸（矢量 PDF、DXF 或 DWG）出发，在浏览器中生成一套克制、精准、可交互的**画廊级 3D 建筑白模汇报系统**。

---

## 0. 开工前必守的四条硬红线（违反即判定交付不可用）

1. **建筑类型强制判定（Typology Gate）与「图纸无则模型无」**
   - 动工前必须先根据图纸与项目背景判定 `meta.typology`（并在 Step 1 向用户确认）：
     - `flat`（板楼/高层平层/公寓）：**严禁凭空捏造室外草坪、别墅围墙、假山石或环绕式园林！** 模型只放在干净的纯白/浅灰建筑展台上；如果图纸本身画了阳台或一楼局部窄庭院条带，只能严格按 CAD 边界还原该局部区域，边界外一律留白。
     - `duplex`（复式/跃层/叠拼）：多层堆叠，仅按图还原真实露台或局部院落。
     - `villa`（独栋/合院别墅）：才启用完整 `site` 庭院（围墙、草坪、水景、东方分层乔木 + `Clearance` 防穿模）。
   - **图纸未画的任何建筑、景观、家具、窗帘，一律禁止 AI 自行脑补添加。**

2. **禁止肉眼手猜坐标（Data-Driven Geometry Gate）**
   - 墙体、楼板轮廓、门窗洞口、家具位置与朝向**必须由脚本直接从 CAD 矢量坐标派生**（优先复用 `scripts/grid.mjs` 的 5 cm 栅格闭运算轮廓提取，与 `scripts/furn.mjs` 的 4 cm OBB 家具提取）；
   - **严禁**对着截图肉眼估算并手敲几十行家具坐标数组或拼凑楼板矩形——这必然导致浴缸穿墙、床头转错 90°、门洞错位。

3. **禁止从零重写渲染壳（Frozen Viewer Engine）**
   - 直接复制 `templates/` 到交付目录（含 `index.html`、`css/model.css`、`js/geo.js`、`js/trees.js`、`js/stairs.js`、`js/w/app.js`、`js/w/scene-builder.js`、`js/w/build.js`、`js/w/components.js`、`js/w/foliage.js`、`js/w/clearance.js`、`js/w/nightlight.js`、`js/w/env.js`、`js/w/graphics.js`）；
   - 该渲染壳已原生适配 `flat` / `duplex` / `villa`、单层/多层自动 UI、蓝帽过梁、石材窗台、通顶高柜、双层褶皱窗帘、`Foliage.pad()` 叶卡树冠、`Clearance` 防穿模、`GTAOPass` 透明度屏蔽与四通道夜景烘焙。
   - **AI 的核心职责是产出高精度的 `data/white.json`**，严禁抛弃 `templates/js/w/app.js` 从零重写渲染器，更**严禁用 `THREE.SphereGeometry` / 低模球体替代 `Foliage.pad()` 树冠**！

4. **双硬门禁验收 + 阶段停顿汇报**
   - **门禁 A（几何硬校验）**：渲染 3D 前，必须运行 `node scripts/validate_white.mjs data/white.json`（**必须 0 errors**）和 `python3 scripts/overlay_check.py` 生成 **1:1 CAD 红线叠图** 并亲自查图，确认无家具穿墙、无朝向翻转、无脑补园林；
   - **门禁 B（渲染硬校验）**：必须运行 `node scripts/capture.mjs` 抓取日间/夜间/顶视截图（**必须 0 console errors / 0 WebGL warnings**）并亲自读图验收；
   - **禁止单轮盲跑跳步**：完成 Step 1 图层与建筑类型盘点、以及 Step 3 首层样板后，应及时汇报并请用户肉眼确认，避免错误叠加到后期。

> **大模型与 CAD 图纸前提**：本流程强依赖 2D→3D 空间拓扑与多模态自查，推荐使用 **Claude Opus / Gemini** 等一线模型；CAD 导出前请尽量分清墙体/门窗/玻璃隔断/柜体/家具图层并关闭多余标注填充（详见 `docs/cad-preparation.md`）。

---

## 1. 审美红线（博物馆 / 建筑事务所白模质感）

详见 `docs/aesthetic-spec.md`。由 `templates/js/w/` 渲染壳统一锁定，不得破坏：
- **镜头**：长焦轴测透视（`PerspectiveCamera` + `FOV = 6°`），自动按模型包围盒构图；
- **色调与材质**：日间 `#f0f0ef` / 夜间 `#3d414a`；哑光石膏白墙 `#f8f8f7`、微暖灰楼板 `#d9d9d7`、素白家具 `#fbfbfb`；**克莱因蓝半调网点 `#002FA7`** 连续铺满所有墙顶与门窗过梁顶面；28° 发丝轮廓线；
- **实时光照与后处理**：`NeutralToneMapping` + `4096` PCF 柔影 + `GTAOPass`（屏蔽玻璃/水面/叶卡/纱帘/轮廓线，杜绝夜景灰边）；四通道夜间暖光烘焙（`nightlight.js`）；
- **绿植与微收口**：仅当 CAD 确实绘制了绿植时，通过 `orientalTree` + `Foliage.pad()` + `leafMaterial()` + `leafDepthMaterial()` + `Clearance` 生成带真实斑驳树影的东方分层树冠，严禁球体/圆饼树。

---

## 2. 标准 6 步执行流程

### Step 1｜解析图纸、清理输入与判定建筑类型
1. **检查输入格式**：
   - 优先使用按层导出的**带 OCG 图层矢量 PDF** 或干净的 **`.dxf`**；
   - 如果用户直接给了 **`.dwg`**：先检查同目录是否已有对应的矢量 PDF；若无，可用 LibreDWG (`dwg2dxf`) 或 ODA 转为 `.dxf`，但必须先检查模型空间内是否存在**多份重复平面拷贝**，确定唯一目标图框范围 `[x0, y0, x1, y1]` 后，用 `--clip` 单独提取！
2. **提取矢量与文字**：
   - DXF：`python3 scripts/extract_dxf_layers.py <in.dxf> <out.json> --scale 0.001 [--clip x0,y0,x1,y1]`（自动递归炸开 `INSERT` 图块并提取房间文字）；
   - PDF：`python3 scripts/extract_pdf_vectors.py <in.pdf> <out.json>`（macOS 亦可用 `scripts/macos/pdf_vectors.swift` 与 `render_pdf.swift`）。
3. **盘点并确认两件事**：
   - 明确**建筑类型 `meta.typology`**（`flat` / `duplex` / `villa`）与室外边界（板楼平层是否有局部阳台/窄露台，严禁脑补院落）；
   - 列出各图层映射：**结构/新建墙体、外窗、门、卫浴玻璃隔断（必须与实墙分离）、固定高柜、活动家具、楼梯/电梯**。

### Step 2｜确立坐标系与 `cal.json` 标定
1. 统一世界坐标系（单位 `m`）：`+X` 朝东（图面右）、`+Z` 朝南（图面下，DXF 的 Y 轴需取反 `z = -(y - oy) * s`）、`+Y` 朝上。
2. 原点 `(0, 0)`：多层建筑取贯通全楼的**电梯井中心或核心楼梯角点**；单层平层取户型几何中心或入户核心墙角。
3. 用已知物理尺寸（如 900 mm 门洞、280 mm 踏步或 DXF 毫米直出 `s = 0.001`）核验比例，写入 `cal.json`（参考 `templates/schema/cal.example.json`）。

### Step 3｜生成 `data/white.json` + 双硬门禁验收（先单层打样）
1. **编写可复现的数据构建脚本**（例如 `scripts/build_data.mjs`），调用 `scripts/grid.mjs` 与 `scripts/furn.mjs` 直接从 CAD 矢量提取：
   - 墙体多边形（自动扣除外窗与门洞）；
   - 室内楼板 `inner` 与结构外板 `slab`（由墙体+外窗围合的封闭区域派生，而非手拼矩形）；
   - 家具 OBB 元组 `floors[f].furniture`（字段名固定为 **`furniture`**，勿用 `furn`）与准确朝向；
   - 外窗 `windows`（带窗台高、窗顶高、墙厚）、门体 `doors`、带蓝帽的过梁 `headers`、卫浴玻璃隔断 `glassPartitions`、仅对应真实玻璃窗的室内窗帘 `curtains`；
   - 严格按 `meta.typology` 填写 `site`（`flat` 仅填 CAD 实画的 `terrace/deck/pools/planters/trees`，绝不填 `boundary/lawn`）。
2. **硬门禁 A（缺一不可）**：
   ```bash
   node scripts/validate_white.mjs data/white.json
   python3 scripts/overlay_check.py data/white.json debug/cad_overlay_1F.png --floor 1F --cad <cad_1f.json> --origin <ox,oy> --cad-scale <s_val> --flip-y
   ```
   - `validate_white.mjs` 必须 **0 errors**；
   - 亲自打开 `debug/cad_overlay_1F.png` 肉眼检查：确认蓝墙与 CAD 黑线重合、家具洋红框与箭头全部落在正确房间且方向一致、无任何红框越界报警、无多余园林。
3. **硬门禁 B（零重写模板 + 自动截图）**：
   - 复制 `templates/` 到项目目录（如需完全离线，将 Three.js 放入 `lib/three/` 并更新 `index.html` 的 importmap）；
   - 运行 `node scripts/capture.mjs . screenshots/`（自动启临时服务并检查 **0 console errors / 0 WebGL warnings**）；
   - 亲自检查 `screenshots/01-overview-day.png`、`02-overview-night.png`、`03-top-plan.png`，确认视觉达标后再汇报用户。

### Step 4｜扩展全楼与交互构件（多层项目）
- 补齐 `B1 / 1F / 2F / 3F` 到 `data/white.json`，确认楼层标高零缝堆叠（`levels[lo].ceil === levels[hi].slab0`），如有电梯补齐 `data.lift`；
- 重新通过 `validate_white.mjs`、各层 `overlay_check.py` 与 `capture.mjs`（含 `04-explode-day.png`）。

### Step 5｜红框截图精修闭环（所见即所得改模）
当用户发来带红圈/红框标注的截图指出细节问题时（详见 `docs/visual-refinement.md`）：
1. 对照原 CAD 矢量与 `data/white.json` 定位几何根因；
2. 修改数据构建脚本重新生成 `data/white.json` 并过 `validate_white.mjs`；
3. 针对被圈出的每个部位重拍局部特写验证图，逐一对照汇报。

### Step 6｜进阶汇报（小人动线 & 同视角多灯光实景联动）
白模定稿后，按需叠加 `graphics.js` 的 3D 比例小人动线路径与重点房间同视角 `日间 / 傍晚 / 夜晚` 实景图切换热点。

---

## 3. 交付前强制自查清单

- [ ] `node scripts/validate_white.mjs data/white.json` 通过（**0 errors**）；
- [ ] `debug/cad_overlay_*.png` 1:1 叠图已肉眼核对，**0 家具穿墙 / 0 朝向错位 / 0 漏画隔断**；
- [ ] `meta.typology` 与实际建筑一致：**板楼/高层平层无任何脑补草坪、围墙、假山或越界园林**；
- [ ] `node scripts/capture.mjs` 截图通过，浏览器控制台 **0 errors / 0 WebGL warnings**；
- [ ] 直接复用 `templates/js/w/app.js` 与 `scene-builder.js` 渲染壳：无 `SphereGeometry` 圆饼树、无实墙假窗帘、门窗过梁带连续克莱因蓝帽、通顶高柜拉齐至顶板下口；
- [ ] 界面标题与文案已按需求脱敏，无本机绝对路径泄露。
