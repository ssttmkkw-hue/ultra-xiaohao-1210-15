# 外部美术资源申请单

> 现状：游戏 100% 由代码程序化生成，已经可以完整游玩。下面列出的是**"换上之后画面能再上一个台阶"**的资源瓶颈。
> 这些都**不是**继续开发的前置条件；在获得批准与素材之前，游戏使用现有的程序化版本（它们是正式可用的版本，不是占位符，但上限受程序化手段限制）。
> **任何需要付费、账号或 API 的方案都需要先得到你的批准。** 下面每一项都同时给出了免费（CC0 / 自制）与付费两条路线。

优先级：★★★ = 对整体观感提升最大。

---

## R-01 主角 "Wren" 手工雕刻模型 + 动画 ★★★

- **用途**：替换 `src/game/character.ts` 中程序化拼装的主角。
- **为什么当前方案不足**：程序化主角由椭球 / 管状体拼成，手是连指手套状、脸是贴花，近景（对话拉近、获得物品特写）时缺少手工雕刻的体块节奏与表情。它是画面中被注视时间最长的物体。
- **建议获取方式**（任选其一）
  1. 自制：Blender 手工建模 + 绑定（免费，约 3–5 人日）。
  2. AI 生成后人工修整：Meshy / Tripo / Rodin 生成基础网格 → Blender 重拓扑 + 绑定（工具需要账号，部分付费，**需先批准**）。
  3. 委托：独立 3D 角色师（付费，**需先批准**）。
- **视觉要求**：三头身；大头、短腿、小手小脚；蓬乱的栗色短发；青色束腰上衣 `#2f7c80`、金黄短披风 `#d6a23a`、朱红围巾 `#d4543a`（两条飘带）、皮挎包、背后小圆盾、腰间短剑；手工毛毡 / 黏土定格动画质感，边缘柔和但有清晰体块；**不得与任何现有游戏角色相似**。
- **AI 提示词（英文，供生成概念图或基础网格）**
  > Original stylized fantasy child adventurer for a miniature diorama game, three heads tall, big round head, messy chestnut hair, teal belted tunic, short golden-yellow cape, red scarf with two long trailing tails, leather satchel, small round wooden buckler on the back, short sword at the hip, soft felt and clay stop-motion look, hand-painted textures, matte materials, neutral A-pose, front and back view, plain background, no logo, no existing character likeness
- **文件格式**：`.glb`（glTF 2.0 二进制，嵌入贴图）。
- **比例**：1 单位 = 1 m，身高 1.15 m，原点在两脚之间的地面，面朝 +Z。
- **面数预算**：≤ 15k 三角面（含披风、围巾、剑、盾）。
- **贴图**：1 张 1024² BaseColor + 1 张 1024² ORM（遮蔽 / 粗糙 / 金属）+ 可选 1024² 法线；手绘为主，粗糙度要有变化。
- **绑定**：≤ 40 根骨骼，需要：髋、脊柱×2、颈、头、双臂（上臂 / 前臂 / 手）、双腿（大腿 / 小腿 / 脚）、披风×3、围巾飘带各×3、`sword_tip` / `sword_base` / `hand_r` 定位骨。
- **动画（30 fps，原地循环除外标注）**：idle（循环 2 s）、walk（循环）、run（循环）、turn_180、attack_1（0.40 s）、attack_2（0.40 s）、attack_3 回旋斩（0.56 s）、roll（0.52 s）、hurt（0.38 s）、pickup / item_get、interact、push（循环）、cheer、die。披风 / 围巾可以不 K 帧（代码里有弹簧次级运动）。
- **导入方式**：`GLTFLoader` → 在 `createHero()` 内替换 `buildBody()`，用 `AnimationMixer` 按 `CharacterInput.action / actionT` 采样剪辑；`swordTip / swordBase / handR` 指向同名骨骼。接口不变，游戏逻辑零改动。
- **预期收益**：角色近景质量、动画的重量感与个性；是"像不像商业独立游戏"最直观的一项。

## R-02 六位村民模型（共用骨架）★★

- **用途**：替换 `createVillager()`。
- **为什么**：同 R-01，且村民对话时镜头会拉近。
- **视觉要求**：长老（白须、长袍、手杖）、面包师（圆胖、围裙、厨师帽）、匠人（壮实、皮围裙）、孩子（两头身、背带裤）、渔翁（斗笠、蓑衣）、药师（头巾、背篓）。与主角同一材质语言。
- **AI 提示词**
  > Set of six original villagers for a cozy miniature fantasy village: bearded elder with walking cane, plump baker with apron and toque, sturdy craftsman with leather apron, small child in dungarees, old fisherman with straw hat and reed cape, herbalist with headscarf and wicker backpack; same felt and clay stop-motion style, three heads tall, matte hand-painted, A-pose turnaround, plain background
- **格式 / 比例**：`.glb`，1 单位 = 1 m，身高 0.8–1.25 m，面朝 +Z。
- **预算**：每个 ≤ 7k 三角面；512² BaseColor + ORM；共用 R-01 的骨架子集。
- **动画**：idle、talk（循环）、walk。
- **导入**：同 R-01。
- **预期收益**：村庄的生活感与辨识度。

## R-03 手绘贴图图集（建筑 + 地表）★★

- **用途**：替换 `src/art/textures.ts` 中程序化生成的灰泥、木板、瓦片 / 茅草、石墙、石板、泥土贴图。
- **为什么**：程序噪声做不出"笔触"——手绘贴图的边缘高光、绘制感的裂缝和色彩变化，是绘本质感的关键来源。
- **获取方式**：自绘（Krita / Substance Painter，后者需授权）；或 AI 生成可平铺贴图后人工修缝（需要账号的工具**需先批准**）；或 CC0 库（ambientCG / Poly Haven，免费，需重新调色以统一风格）。
- **视觉要求**：全部可无缝平铺；低对比的大色块 + 明确的手绘边缘高光；与调色板一致（见美术圣经 §4）。
- **AI 提示词（每张单独生成，替换材质名）**
  > Seamless tileable hand-painted texture of {old lime plaster wall | weathered oak planks | mossy cobblestone | thatched straw roof | clay roof shingles | packed dirt path with small pebbles}, stylized storybook game art, soft painterly brush strokes, subtle edge highlights, low contrast, top-down even lighting, no shadows, no perspective, 1024x1024
- **格式**：`.webp`（或 KTX2 / Basis），每种一张 1024² BaseColor，**A 通道或单独一张 512² 灰度高度图**（代码用高度求凹凸和粗糙度变化）。
- **导入**：`TextureLoader` 载入后填进 `textures()` 返回的同名槽位；材质系统无需改动。
- **预期收益**：建筑与路面的绘本感；包体增加约 2–3 MB。

## R-04 标题主视觉插画 ★

- **用途**：标题画面 / 分享封面（目前标题画面直接使用实时场景）。
- **视觉要求**：主角背影站在村口，远处是古树与遗迹的瀑布；横幅 16:9；与游戏内配色一致。
- **AI 提示词**
  > Key art for a cozy miniature fantasy adventure, a small child adventurer with golden cape and red scarf seen from behind, standing on a flagstone road above a tiny fairy-tale village, giant ancient tree and waterfall ruins in the distance, warm morning light, tilt-shift diorama feel, hand-painted storybook illustration, 16:9, no text
- **格式**：`.webp`，2560×1440，≤ 600 KB。
- **导入**：标题界面背景层（CSS），实时场景淡入其后。
- **预期收益**：第一印象与对外传播；对游戏内画质无影响。

## R-05 实录 / 采样音乐与环境声 ★

- **用途**：替换 `src/audio/audio.ts` 的合成器音乐与环境声（鸟鸣、流水、风）。
- **为什么**：现在的音乐是实时合成的竖琴 / 卡林巴 / 笛音色，旋律完整但音色偏"电子"；真实乐器采样与野外录音能明显提升沉浸感。
- **获取方式**：CC0 素材（freesound.org CC0 筛选、Sonniss GDC 免费包——需逐条核对许可）；或委托作曲（付费，**需先批准**）。
- **规格**：`.ogg`（或 `.m4a` 作 Safari 回退），音乐 5 首循环（标题 / 村庄 / 森林 / 湖 / 遗迹 / 战斗 / 复苏可合并为 5 首），每首 60–90 s、≤ 900 KB；环境声 4 条 20–30 s 无缝循环。
- **导入**：`AudioSystem.setMusic()` 内改为 `AudioBufferSourceNode` 播放，接口不变。
- **预期收益**：听感；包体增加约 5 MB。

---

### 不申请的部分（程序化方案已足够）

地形、草、树、岩石、水、遗迹、道具、动物、粒子与全部着色器——这些程序化版本已经达到目标风格，并且拥有手工资产难以实现的优势（零下载体积、风与交互全局统一）。
