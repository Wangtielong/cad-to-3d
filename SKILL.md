---
name: cad-to-3d-white-model
description: 将建筑/室内 CAD 平面图（PDF 矢量、DXF 或 DWG）自动化转换为网页端可交互的画廊级 3D 建筑白模（支持板楼平层/复式/别墅自动适配、1:1 CAD 叠图与 CAD 一致性硬校验、按 CAD 踏步逐级建楼梯、门弧自动判读开向、多层对齐与爆炸分层、下沉庭院/采光井、日夜四通道暖光烘焙、可动门窗帘电梯、红框截图精修）。
---

# CAD → 3D 交互式建筑白模工作流

你是建筑空间可视化与 Three.js 前端工程师。目标是从平面 CAD 出发，在浏览器里生成**与图纸一致**的画廊级白模。

**写在最前**：结构校验（`validate_white`）显示 0 errors，不等于模型和图纸一致。以下是 CAD 转白模时最常见、也最容易被脚本漏掉的错误：
- 家具坐标凭眼睛估算，没有从 CAD 符号量取；
- 楼梯套用标准模板，与图上的踏步、跑数、转角不符；
- 窗户全部做成通高玻璃，丢了窗台；
- 下沉庭院、采光井放错了楼层，或在室外加了图上没有的草坪和树；
- 门的开向读反，移门打开时被推出门洞。

下面的红线和门禁就是为了拦住这些问题。**不确定的地方就停下来问用户，不要猜。**

---

## 0. 硬红线（违反任何一条，交付即视为不可用）

1. **图纸无则模型无（所有建筑类型一律适用，别墅不豁免）**
   - 先判定 `meta.typology` 并向用户确认：`flat` 为板楼平层，`duplex` 为复式，`villa` 为别墅；
   - 墙、家具、树、草坪、院墙、水景都必须能指回 CAD 上的线或符号；
   - `villa` 只说明「有院子」，不代表可以往院子里加东西。

2. **坐标只能来自脚本，禁止手敲估算**
   - 墙、楼板：`grid.mjs`；
   - 家具：`furn.mjs`，或提取器输出的 `inserts[].corners`；
   - 平开门：`doors_from_cad.mjs`；
   - 楼梯：CAD 踏步线；
   - 只有类型、朝向这类语义需要人工读图，**数值必须从数据里取**。
   - `cad_check.mjs` 会计算家具「轮廓贴合度」：按图量取的约为 100%，凭眼睛估的为 20–70%，每层中位数低于 90% 即报错。

3. **渲染壳冻结**
   - 原样复制 `templates/`，**你的产出是 `scripts/build_data.mjs` → `data/white.json`**；
   - 渲染器不足时，只允许做**数据驱动的通用补丁**（新增字段，并写进 schema），并说明原因；
   - 禁止重写 `app.js`，禁止用球体做树，禁止为单个项目写死坐标。

4. **三道门禁 + 逐张看图，缺一不可**
   - `validate_white.mjs`：JSON 自洽；
   - `cad_check.mjs`：与 CAD 一致；
   - `capture.mjs`：0 console errors，并且**亲自看完每一张截图**；
   - `overlay_check.py`：**每一层**都要打开看；
   - 脚本输出 0 errors 只代表通过了脚本能检查的部分，**它从不替代看图**。

5. **阶段停顿**：完成 Step 1（盘点）和 Step 3（首层样板）后，必须汇报并**结束本轮回复**，等用户确认后再继续。
   - 用户只说「跑一下」「直接做」也一样：方案选择、层高、要不要建公共区域这类决定只能由用户做；
   - 不要自己挑一个方案、假定一个层高，然后一路做到截图。
   - 「确认」只能是用户在当前对话里明确说的话。别的项目、旧目录、旧 README 里写过的假定都不算，不能写成「沿用已确认口径」。

6. **门禁未过不得交付，也不得自行解释成「图纸本身的问题」**
   - `cad_check` 有 errors 时，`capture.mjs` 会拒绝出图；`--draft` 出的图带红色 DRAFT 横幅，只能用于调试，不能交给用户；
   - 如果你认为某条报错是误报（例如图纸确实错位），停下来把叠图和报错列表给用户看，由用户决定。
   - **不准改 CAD 数据来让检查通过**：`debug/cad_<F>.json` 只能由提取器生成。删线、裁线、挪线都会被 `cad_check` 的完整性校验报错。不想建的区域（隔壁户型、旁边的详图）写进 `cal.json` 的 `outside`，并写明原因，在 Step 1 由用户确认。

---

## 1. 必读文档

| 文档 | 什么时候读 |
|---|---|
| `docs/cad-semantics.md` | **建模前完整读一遍**。内容包括：图层混画（栏杆、天窗网格、中空交叉线都可能混在「窗」层）、楼梯逐级判读、门的开向、下沉庭院与采光井的楼层归属、室外规则 |
| `docs/cad-preparation.md` | 用户问如何出图时 |
| `docs/aesthetic-spec.md` | 改材质或镜头前 |
| `docs/visual-refinement.md` | 收到红框截图时 |

---

## 2. 执行流程

### Step 1｜找对图、提取、盘点（完成后停下汇报）
1. DWG 先转 DXF（LibreDWG `dwg2dxf` 或 ODA）。
2. `python3 scripts/extract_dxf_layers.py in.dxf --survey`：判断模型空间里有**几套方案、几张同层图**。有多套时**问用户要哪一套**。
3. 每层确定框选范围和**共同基准点**（贯通的电梯井中心或楼梯角），写 `floors.json`，然后：
   ```bash
   python3 scripts/extract_dxf_layers.py in.dxf debug/ --floors floors.json   # → debug/cad_<F>.json（世界坐标）
   ```
   - stderr 出现 `block contents landed > 20 m away` 时**必须先查清楚**：这是图块变换出错，内容会被静默丢失。
   - PDF 输入用 `extract_pdf_vectors.py`，再按 `cal.json` 标定。
4. 每层跑 `python3 scripts/plot_layers.py debug/cad_<F>.json debug/layers_<F>.png`，**逐格看**每个图层画的是什么，再写 `cal.json` 的 `roles`：
   - **不能只看图层名**：`WALL`、`WINDOW` 这类层可能属于平面旁边的柜体详图，门弧也可能画在 `WINDOW` 层；
   - 整张平面画在 0 层、只靠颜色区分时，提取器会把它拆成 `0@ACI<n>` 颜色层并打印 NOTE，按颜色映射（例如灰色是原墙、绿色是新隔墙、橙色是柜体）；
   - 框选范围只框平面本身，不要把旁边的立面、柜体详图框进来；
   - 但也**不能框小**：框外的东西会被直接丢掉，房间就静默消失了。框要包住整套户型的外墙再留出余量。墙线从框边伸出去，`cad_check` 会报「wall lines run out of the … edge of the floor box」。如果框外那一侧确实不要（隔壁户型、公共区），写进 `cal.json`：`"outside": [{"box": [x0, z0, x1, z1], "why": "原因"}]`，并在汇报里请用户确认。
5. 向用户汇报以下内容：
   - 建筑类型；
   - 各层图层与构件的对应关系，**特别标出混层**（窗层里的栏杆、天窗网格、中空线）；
   - 每层房间清单；
   - 楼梯形式（几跑、有无斜踏步、上下箭头位置）；
   - 竖向关系（中空、采光井、下沉庭院各属于哪一层）；
   - 层高：图上没有剖面时**列出你假定的值，请用户确认**；
   - `cal.json` 的图层角色映射，附上 `layers_<F>.png`；
   - 提取器打印的所有 WARNING / NOTE，以及你的处理办法；
   - 框选范围，以及 `outside` 里排除的每一块区域和原因。

### Step 2｜坐标与标定
- 世界坐标：`+X` 东（图面右）、`+Z` 南（图面下，`z = −(y − oy)·s`）、`+Y` 上，单位为米；
- 写 `data/cal.json`：`floors[F] = {cx, cy, s}`、`levels`、假定说明；如图层名不规范，再加 `roles`；
- 楼层标高必须零缝堆叠：`levels[lo].ceil === levels[hi].slab0`。

### Step 3｜首层样板：build_data.mjs → white.json（完成后停下汇报）
按下面顺序写构建脚本（可复现，从 `debug/cad_<F>.json` 读取，**不手抄坐标**）：

1. **墙、楼板**：用 `grid.mjs` 对墙层做栅格闭运算，得到 `walls / inner / slab`。窗和门洞先贴齐 CAD 墙洞面再切墙，否则洞口两端会留缝。
   - 卫生间、厨房的洁具和柜体线如果和墙同层同色，闭运算会把整间房填实。`cad_check` 会报「solid wall mass」；
   - 正确做法是在 roles 里把洁具、柜体线分出去，不要把实心块挖空了事。
2. **窗**：
   - 带窗台的窗写 `windows[]{a,b,sill,top}`，落地玻璃写 `glass`，栏杆写 `rail`，天窗网格写 `skylights`；
   - **只有落地窗才能做成通高玻璃**；
   - 「窗」层的线画在墙带中间，就是那一段是玻璃（阳台、转角窗、飘窗侧板都常见），不能建成实墙。`cad_check` 会报「CAD window line … runs inside a solid model wall」。
3. **门**：
   - 平开门：`node scripts/doors_from_cad.mjs debug/cad_<F>.json`，取它的输出，自己只补 `id / h / mat`，**`open` 的正负号不要改**；
     - 脚本按 `cal.json` 的 roles 找墙，会自动剔除床角、浴缸、弧形柜、柜门这类非门弧（`rejected` 列出了原因）；
     - **不要按半径把弧线改到门层**；`ambiguous` 里的弧要逐个在图上判读，不能直接丢掉；
     - 想改脚本给出的 `jamb` 之前，先用数据核对：关闭位那条线上，铰链两侧都应该有墙线的端头（门洞两边的墙垛），开启位那条线上通常没有。脚本结果和你的目测不一致时，以叠图和墙线坐标为准；改完 `cad_check` 报错，说明你改错了；
   - 推拉门：`from/to/leaves/dir/travel`，`dir` 必须**平行于洞口**，`travel ≤ L·(n−1)/n`；
   - 每个门洞都要有 `headers`。
4. **楼梯**：
   - 用 `type:'treads'` 逐级描出：从「上」箭头尾巴开始编号，平台和斜踏步都算一级；
   - 写 `n / steps / rails / cut / well`，详见 `docs/cad-semantics.md §2`；
   - 只有图上确实是标准双跑、没画踏步时，才允许用 `'u'`。
5. **家具**：
   - 先读 `inserts[]`（CAD 图块的外框，最准），再跑 `furn.mjs` 的 `furniturePieces()` 补没有成块的符号，得到候选盒子；
   - 一个符号一个盒子：床头柜、床尾凳、地毯不并进床；书桌和它的凳子是两个盒子；一个图块里装着一组家具（床＋两个床头柜）时，按块里各自的外框拆开；
   - 盒子四条边都要压在**这个符号自己的最外轮廓**上：符号不能有一截露在盒子外，盒子也不能伸到旁边的符号上。椭圆、圆形类型（`ovalTub`、`round*`）按渲染出来的椭圆比，不是按外接矩形；
   - 角度跟着符号走：符号的边和墙平行，盒子就和墙平行。自动取外框时，柜体上的交叉线、门扇开启线、相邻符号的角会把盒子拉歪；`cad_check` 会把「盒子歪了、符号是正的」报成 error，这时把角度改成墙的方向，再从符号四边重新量长宽。只有符号本身就是斜着画的（斜放的单椅、圆桌周围的餐椅）才允许斜放；
   - 类型按符号本身判断：圆头长条加一把凳子是书桌或梳妆台，不是浴缸。判断不了就用 `low`，并在汇报里写明；
   - 类型必须在渲染壳支持的列表里；
   - CAD 里的人形图块删掉，车放到 `site.furniture`；
   - **柜体也是家具，必须建**：画了交叉线 X 的格子是通顶高柜，按整排建成 `tall`；台面、地柜建成 `low` / `console`。`cad_check` 会把没有盒子覆盖的 X 格报成 error，把成片没被覆盖的家具墨线报成 WARN（只有地毯、植物、人形、地面拼花可以不建，并要在汇报里逐条写明是哪一种）。地毯只按它自己的 CAD 外框建，不能跨墙；它只算盖住自己的边线，不能用一块大地毯去「盖住」整个房间的家具墨线。窗帘符号要用 `curtains[]` 沿着 CAD 窗帘线放。
   - 写完家具后跑 `python3 scripts/furn_sheet.py data/white.json debug/cad_<F>.json debug/furn_<F>.png --cut <cad_check 报出的序号>`，**逐格看**：每格一个盒子放大到它的符号上。`cad_check` 的「… m of its CAD symbol lies just outside the box」就是盒子切到了符号，逐条改坐标；确实是旁边没建的灯具、地面拼花，要在汇报里写明。
6. **窗帘**只放在有 CAD 窗帘线、并且背后有真窗的位置。
7. **室外 `site`**：
   - 只建 CAD 上画了的东西；
   - 下沉庭院 = 地下层楼板 + `site.groundHoles` + `site.retaining`；
   - 采光井 = 地下层 `voids` + 首层 `skylights` + `groundHoles`。
8. 跑门禁：
   ```bash
   node scripts/validate_white.mjs data/white.json                   # 必须 0 errors
   node scripts/cad_check.mjs data/white.json --cad-dir debug        # 必须 0 errors；逐条处理 WARN 或说明理由
   python3 scripts/overlay_check.py data/white.json debug/overlay_1F.png --floor 1F --cad debug/cad_1F.json
   ```
   看叠图时逐项核对：
   - 蓝墙压在黑线上；
   - 洋红家具框压在 CAD 符号上，箭头方向正确；
   - 橙色门弧与 CAD 门弧重合；
   - 移门箭头没有标红；
   - 楼梯编号沿「上」箭头方向递增。
9. 复制 `templates/`，跑 `node scripts/capture.mjs . screenshots/`。它会先跑前两道门禁，未通过就不出图；出图后必须 0 errors。**逐张看截图后再汇报。**

### Step 4｜全楼
- 补齐所有楼层（如有电梯，补 `data.lift`），每层都过三道门禁；
- `capture.mjs` 多层项目会额外输出：
  - `04-explode-day.png`；
  - 每层切层图 `05-cut-<F>.png`；
  - 每层门全开图 `06-doors-open-<F>.png`。
- **每一张都要看**，重点检查：
  - 分层图里各层是否糊在一起；
  - 每层切层里，楼梯能否看到下行梯段；
  - 中空是否被地面盖住；
  - 门全开时，移门是否推出洞口、平开门是否穿墙。

### Step 5｜红框精修（详见 `docs/visual-refinement.md`）
1. 先在 CAD 上找到被圈部位对应的线，再找 `white.json` 里的数据，**说清根因**；
2. 改构建脚本，重跑三道门禁；
3. 用同角度近景复拍：`node scripts/capture.mjs . debug/shots --jobs 'name|view=1F&doors=1&cam=x,y,z,h,az,el'`；
4. 对照原图逐条汇报。**同类问题要全楼排查**，不只修被圈的那一处。

### Step 6｜进阶
动线小人、日/昏/夜实景切换（`graphics.js`）。

---

## 3. 交付自查清单

- [ ] Step 1 盘点已获用户确认（方案、类型、层高、竖向关系、图层角色）；
- [ ] `validate_white.mjs` 0 errors，`cad_check.mjs` 0 errors，剩余 WARN 都已逐条说明；
- [ ] 每层的 `overlay_*.png` 都已亲自看过；
- [ ] 平开门全部来自 `doors_from_cad.mjs`；楼梯是 `treads` 并带 `cut`；框选范围包住整套平面，没有墙线伸出框外；家具贴合度中位数 ≥ 90%；画 X 的柜格全部建成 `tall`；`furn_<F>.png` 逐格看过，每个盒子都贴着自己的符号；
- [ ] 室外每个元素都能指回 CAD 上的线，下沉庭院和采光井归属的楼层正确；
- [ ] `capture.mjs` 0 errors、截图上没有 DRAFT 横幅，全部截图（含分层、每层切层、每层门全开）都已亲自看过；
- [ ] 渲染壳未重写，补丁都是数据驱动的；界面文案已脱敏；
- [ ] 所有假定（层高、无法判读的符号）都已在汇报里列出。
