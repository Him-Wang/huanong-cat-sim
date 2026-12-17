# 第三方素材与许可

本项目（华农猫模拟器）是**非官方同人作品**，仓库整体以 **GPL-3.0** 发布（[LICENSE](LICENSE)）。选 GPL-3.0 的原因：上游 SCAU Four Seasons 的 Blender 建模脚本是 GPL-3.0-only，本项目内嵌了由这些脚本生成的校园场景数据；同时 MIT 与 GPL-3.0 兼容，允许在再分发时采用 GPL-3.0。**注意：被内嵌的校园网页客户端本身是 MIT，不是 GPLv3**——它的 MIT 版权声明原样保留在 `vendor/wushan-ride.html` 中，本仓库不对它重新声明许可。

## 校园地图与网页引擎（SCAU Four Seasons）

- **项目**：SCAU Four Seasons — 华南农业大学五山校区三维建模
- **仓库**：<https://github.com/KevinYoung-Kw/scau-four-seasons>
- **上游许可划分**（以 <https://github.com/KevinYoung-Kw/scau-four-seasons#使用与商用> 为准）：
  - 网页客户端、构建与复测脚本：**MIT**（`vendor/wushan-ride.html` 开头即 `SPDX-License-Identifier: MIT`，文件内嵌 `Web client code MIT License / Copyright (c) 2026 KevinYoung-Kw`；许可全文见 [vendor/SCAU-Four-Seasons-LICENSE-MIT.txt](vendor/SCAU-Four-Seasons-LICENSE-MIT.txt)）
  - Blender 脚本和配套模块：**GPL-3.0-only**（许可全文见 [vendor/SCAU-Four-Seasons-LICENSE.txt](vendor/SCAU-Four-Seasons-LICENSE.txt)，本项目未直接内嵌这些脚本，但内嵌的校园场景数据由其生成）
  - 原版提示词和模板：CC BY 4.0（本项目未使用）
- **使用内容**：上游 `web` 单文件离线版的打包产物（地图数据、校园渲染引擎、导航/碰撞网格、四季与光照、`rideStops` 停车点数据，以及「关于作品」面板）。本项目的 `vendor/wushan-ride.html` 即该文件。
- **原版电动车 / 行人模型**：可骑电动车"小蓝"的网格（`blue` 组）和 `life` 网格里的行人模型（cell 43 单人、cell 46 双人）都提取自这份校园地图数据。本项目复制了它们的数据后做了黄色/蓝色车漆、行人分组与衣服换色；模型几何与贴图来源仍是 SCAU Four Seasons（模型与素材的署名见下一节）。
- **对应源代码**：上游仓库为公开源代码。本项目发布的构建输入包括 `vendor/wushan-ride.html`（内嵌的校园引擎产物）和本项目自己的全部源码；校园引擎的 Blender/Python/Web 源文本可在上游仓库取得。
- **改动**（共三处，均为最小改动）：
  1. 解码时暂存 `blue`/`life` 原始顶点数据，供 `assets/scau-models.js` 复用；
  2. 渲染 `life` 网格时可通过 `window.__simHideMapPeople` 隐藏原静态行人的 cell 43/46（由动态行人取代）；
  3. 载入遮罩配色改为与开场页一致的纸色 / 墨绿 / 朱红（`#landing` 样式）。
  校园地图几何、贴图与导航数据本身未改动。

## 上游数据与素材署名

以下署名来自上游 `web/README.md` 的「资料与署名」，原始文字也保留在 `vendor/wushan-ride.html` 内联的「关于作品」面板中（该面板在游戏内被隐藏，因此在这里和开场页页脚再次列出）：

- 地图数据 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。补充建筑数据来自 Shi 等的 East Asian Buildings（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）和 [Overture Maps](https://overturemaps.org/)。网页对数据做了局部坐标转换与简化。
- 地形参考 Copernicus DEM 和校道资料，结合 [GEDTM30 v1.1](https://zenodo.org/records/15689805)（Yufeng Ho、Tom Hengl，OpenGeoHub，CC BY 4.0）重采样并修正。高差是模型估计，不能用于现场导航。
- Produced using Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA. All rights reserved.
- 天空与材质取自 [Poly Haven](https://polyhaven.com/license)（CC0，含 grass_ground、asphalt_02、Chinese Hackberry Bark、Kloofendal 38d、Qwantani Late Afternoon）；环境人物参考 [Mint](https://mint.gg/free-3d-models/collection/casual-people)（CC0）。
- 其余模型与素材署名见上游 `models/README.md`、`src/campus/terrain74/CREDITS.md` 与 `docs/REBUILD.md`。
- 上游网页的中文标题字体为 Iansui（SIL OFL 1.1）；本项目开场页只使用系统宋体/黑体，不内嵌该字体。上游配乐《过湖的风》为上游本地合成，随 `vendor/wushan-ride.html` 原样带入，本项目游戏层不播放它；本项目实际播放的音效与背景音乐全部由 Web Audio API 程序合成（没有新增第三方音频文件）。

## 猫模型

| 内容 | 作者 / 来源 | 许可 |
|---|---|---|
| 毛绒猫 `animal_cat.glb` | Vuena — Cute Pets & Wildlife；<https://github.com/Vuena/free-low-poly-animals-cc0> | CC0（公开发布） |

毛绒猫 GLB 被嵌入为 `assets/cat-model-data.js`；Vuena 的贴图由本项目重新着色/重新绘制面部以形成 5 只猫的外貌。它不是原作；模型本身保持 CC0 来源。

> v2.5 起只保留毛绒猫模型：早期版本用过的方块猫（kernelCAD house-cat，CC0 1.0）已从构建与仓库中移除。

## Three.js

- **内容**：Three.js Runtime，及 examples 中的 `GLTFLoader.js`、`SkeletonUtils.js`
- **来源**：<https://threejs.org/> / <https://github.com/mrdoob/three.js>
- **许可**：MIT（许可全文见 [vendor/three-LICENSE.txt](vendor/three-LICENSE.txt)）

## 本项目原创内容

以下内容由本项目编写，按 GPL-3.0 分发：

- 新的游戏层 `src/game-core.js`：角色控制器、相机、3D 道具碰撞、渲染同步、HUD/UI 逻辑、差事/通缉/无人机/生命循环、触屏摇杆等。
- 新的界面 `src/ui.css`、`src/ui.html`。
- 3D 可拆道具、校卫队无人机、3D 碎片（`assets/chaos-world.js` 的视觉/模型层；旧的随机平台逻辑不再在游戏层使用）。
- 从校园原版模型提取/换色电动车与行人（`assets/scau-models.js`）、按原版 `rideStops` 停放黄/蓝两车、猫眼骑行、独立电量、加电/刹车/铃铛/下车与骑乘碰撞（模型来源见上；其余逻辑为本项目编写）。
- 动态行人的按地标生成、按原版步态摆动四肢的顶点着色器、按可通行网格对覆盖层物体做建筑视线遮挡、T 贴贴互动（本项目编写）。
- 猫模型渲染器 `assets/cat-three.js` 中保留的模型绑定与其上新增的「只隐藏猫模型、不清空场景」开关。
- 背景音乐/音效：全部由 Web Audio API 程序合成（没有第三方音频文件）。
- 项目 README、构建脚本、QA 脚本和 favicon。

## 商标与非官方声明

- "GTA" 是 Rockstar Games 的商标。本项目只受 GTA 式开放世界/通缉/差事玩法启发，**未使用** GTA 的任何素材、图标、角色、音频或代码，与 Rockstar Games、Take-Two 无关。
- 本项目是**非官方同人作品**，与华南农业大学官方无关，未使用学校官方徽标；"华农""五山校区"仅用于描述游戏发生的地点。
- 第 5 只猫「转世虚拟猫」是对 B 站 UP 主「转世虚拟猫」公开直立猫人形象的同人致敬，**形象版权归原作者，本项目未声明获得原作者授权**。本项目不商用、不接受打赏或付费；如原作者提出异议会立即移除相关形象。
