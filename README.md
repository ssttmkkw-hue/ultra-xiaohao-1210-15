# 苔溪谷 · Mossbrook

一款原创的 **2.5D 箱庭式动作冒险** 网页游戏：固定斜俯视角、手工微缩沙盘质感的小小山谷。
全部美术、动画、音效与音乐都由代码在运行时程序化生成 —— 没有任何外部素材文件。

> 心泉沉寂，溪水渐瘦。寻回散落的三枚自然符文，唤醒遗迹深处的泉眼，让山谷重新苏醒。

| | |
|---|---|
| ![标题画面](docs/screenshots/title.jpg) | ![复苏后的苔溪村](docs/screenshots/village.jpg) |
| ![向阳林中的战斗](docs/screenshots/combat.jpg) | ![心泉遗迹的守卫](docs/screenshots/boss.jpg) |
| ![镜湖栈桥](docs/screenshots/lake.jpg) | ![瀑布下的溪潭](docs/screenshots/stream.jpg) |
| ![面包房](docs/screenshots/bakery.jpg) | ![复苏的心泉](docs/screenshots/spring.jpg) |

（截图为无头浏览器软件渲染的实机画面，更多见 `docs/screenshots/`。）

## 运行

```bash
npm install
npm run dev        # 开发：http://localhost:5173
npm run build      # 打包到 dist/（纯静态，可直接部署到任意静态托管）
npm run preview    # 本地预览打包结果
npm run typecheck  # TypeScript 检查
```

需要支持 WebGL2 的浏览器（桌面 Chrome / Edge / Firefox / Safari 16+，移动端 Chrome / Safari）。

## 操作

| | 键盘 | 手柄 | 触屏 |
|---|---|---|---|
| 移动 | WASD / 方向键 | 左摇杆 / 十字键 | 左下虚拟摇杆 |
| 挥剑（可三连） | 空格 / J / Z | A / X | 「斩」 |
| 翻滚（带无敌帧） | Shift / K / X | B / RB | 「闪」 |
| 互动（交谈、开箱、点灯、阅读） | E / F / Enter | Y | 「触」 |
| 暂停 / 设置（画质、音量） | Esc / P | Start | 右上「Ⅱ」 |

## 游戏内容（约 10–20 分钟）

- **苔溪村**：长老、面包师、匠人、药师、渔翁和孩子；水井可回血；点亮全部路灯有惊喜；12 颗露珠能换一只蜂蜜面包（生命上限 +1）。
- **向阳林**：击败古树下的荆棘精，取得 **林之符**；林中小路通向隐藏的秘密花园。
- **镜湖**：从东岸沙洲涉水上岛，打开宝箱取得 **水之符**。
- **心泉遗迹**：两枚符文开启古门 → 推石压板机关取得 **石之符** → 迎战苔缚守卫（等它砸空再出手）→ 将符文嵌入心泉，山谷复苏。
- 环境互动：割草、砸罐、推石、点灯、开箱、涉水；草会被踩弯，水面有涟漪，脚步声随地表变化。

## 技术概览

| 模块 | 说明 |
|---|---|
| `src/art/` | 美术圣经（调色板 / 光向 / 相机）、程序化贴图库、材质库（三向细节 + 高度凹凸 + 苔藓 + 风） |
| `src/world/layout.ts` | 手工设计的世界布局：高度场、道路坡道、溪流、湖盆、崖线、区域 |
| `src/world/` | 地形混合着色、实例化草、树 / 岩石 / 建筑 / 遗迹生成器、水与瀑布、环境生命（蝴蝶、落叶、炊烟、光柱、鱼） |
| `src/render/` | 渲染管线：HDR + MSAA → SSAO → Bloom → 移轴景深 / 云影 / 空气透视 / ACES / 调色 |
| `src/game/` | 输入（键盘 / 手柄 / 触屏）、碰撞、相机、主角与动画、道具、村民 / 动物 / 敌人、任务与过场 |
| `src/audio/audio.ts` | 全程序化音频：环境声层、分地表脚步、音效、生成式音乐 |
| `src/ui/ui.ts` | DOM HUD：标题、叶片生命、符文、提示、对话、暂停设置、触控 |
| `tools/` | `shot.cjs` 无头截图；`sim.cjs` 无头流程测试（可达性 + 完整通关脚本） |
| `docs/` | [美术圣经](docs/ART_BIBLE.md) · [资源与授权记录](docs/ASSETS.md) · [外部美术资源申请单](docs/ART_REQUESTS.md) |

开发辅助：
- `dev.html?asset=<模块>:<名称>`：单资产预览（如 `buildings:elder`、`creatures:guardian`、`character:heroPoses`）。
- 主页面调试参数：`?auto=1` 跳过标题，`&pos=x,z[,朝向]` 出生点，`&runes=3` 直接持有符文，`&gate=1` 开门，`&restore=1` 复苏后状态，`&lit=1` 点亮灯火，`&q=low|medium|high` 画质，`&view=x,z,dist` 自由取景，`&act=attack@0.1,roll@0.6` 脚本化按键，`&move=x,y` 持续移动，`&pre=秒` 先快进模拟，`&frames=N` 渲染 N 帧后定格（截图用）。
- `node tools/shot.cjs <url> <out.png> [宽] [高]`：无头截图（`TOUCH=1` 模拟触屏设备）；`node tools/sim.cjs`：无头跑通整条主线（`QUICK=1` 只验证结局演出）。

## 画质与性能

- 三档画质（暂停菜单可切换并记忆）：**高** = MSAA×4 + SSAO + 移轴景深 + 4096 阴影；**中** = MSAA×2 + SSAO + 2048 阴影；**低** = 无 MSAA / SSAO、1024 阴影、草量 40%。
- 渲染分辨率按像素预算封顶（高档约 1440p 等效），4K / 视网膜屏不会成倍加重负担。
- 未手动选择画质时，开局头几秒会按实际帧率自动降档（高档目标 60 FPS，中 / 低档保证 30 FPS 以上）；触屏设备默认从低档起步。
- 打包体积约 1.1 MB（gzip 后约 0.32 MB），无任何需要下载的贴图 / 模型 / 音频文件。

## 验证情况

| 项目 | 方式 | 结果 |
|---|---|---|
| 类型检查 / 打包 | `npm run typecheck`、`npm run build` | 通过 |
| 主线可通关 | `node tools/sim.cjs`：无头浏览器驱动真实游戏逻辑，从村口走到结局（对话、清怪、取三符文、开门、推石机关、Boss 战、复苏演出、结局后自由行动），并用洪泛检查各关键地点的可达性 | 通过 |
| 画面 | `tools/shot.cjs` 在无头 Chromium（SwiftShader 软件渲染）下逐区域截图并人工审查、多轮迭代 | 见 `docs/screenshots/` |
| 触屏布局 | 触屏设备模拟截图（虚拟摇杆 / 按键 / 竖屏提示） | 布局正常 |
| **真机帧率** | 开发环境没有 GPU，只能软件渲染 | **未实测**——靠三档画质 + 像素预算 + 自动降档兜底 |
| **音频听感** | 无头环境无法试听 | **未实测**——仅确认合成与播放代码运行无报错 |
| 真实手机 / 手柄 | 无设备 | **未实测** |

## 原创性与授权

世界观、地图、角色、剧情与全部美术 / 音频均为本项目原创，未使用任何第三方素材，详见 [docs/ASSETS.md](docs/ASSETS.md)。
