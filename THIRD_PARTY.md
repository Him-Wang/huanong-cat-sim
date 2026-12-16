# 第三方素材与许可

本项目以 **GPL-3.0** 发布（[LICENSE](LICENSE)）。以下列出内嵌的第三方作品与许可；其中校园地图/引擎为 GPLv3，因此整个仓库按 GPLv3 分发。

## 校园地图与渲染引擎

- **项目**：SCAU Four Seasons — 华南农业大学五山校区三维建模
- **仓库**：<https://github.com/KevinYoung-Kw/scau-four-seasons>
- **许可**：GPL-3.0（见 [vendor/SCAU-Four-Seasons-LICENSE.txt](vendor/SCAU-Four-Seasons-LICENSE.txt)），工具部分另见 [vendor/SCAU-Four-Seasons-LICENSE-MIT.txt](vendor/SCAU-Four-Seasons-LICENSE-MIT.txt)
- **使用内容**：`web/dist/wushan-ride.html` 的打包版本（地图数据、校园渲染引擎、导航/碰撞网格、四季与光照）。本项目的 `vendor/wushan-ride.html` 即该文件。
- **对应源代码**：上游仓库为公开源代码。本项目额外发布的构建输入包括 `vendor/wushan-ride.html`（内嵌的校园引擎产物）和本项目自己的全部源码；校园引擎的 Blender/Python/Web 源文本可以在上方仓库取得。
- **改动**：本项目的构建只在校园页末尾注入新的游戏层（`src/`）与保留的模型资源；校园地图内容本身未改动。
- **署名**：SCAU Four Seasons 的作者与贡献者，以及原项目的参考照片/记录提供者。

## 猫模型

| 内容 | 作者 / 来源 | 许可 |
|---|---|---|
| 毛绒猫 `animal_cat.glb` | Vuena — Cute Pets & Wildlife；<https://github.com/Vuena/free-low-poly-animals-cc0> | CC0（公开发布） |
| 方块猫 `house-cat.glb` | kernelCAD — <https://kernelcad.com/catalog/characters/house-cat/> | CC0 1.0 |

两个 GLB 均被嵌入为本项目的数据文件（`assets/cat-model-data.js`、`assets/cat-lowpoly-data.js`）；Vuena 的贴图由本项目重新着色以形成 5 只猫的外貌。它们不是原作；模型本身保持 CC0 来源。

## Three.js

- **内容**：Three.js Runtime，及 examples 中的 `GLTFLoader.js`、`SkeletonUtils.js`
- **来源**：<https://threejs.org/> / <https://github.com/mrdoob/three.js>
- **许可**：MIT（许可全文见 [vendor/three-LICENSE.txt](vendor/three-LICENSE.txt)）

## 本项目原创内容

以下内容由本项目编写，按 GPL-3.0 分发：

- 新的游戏层 `src/game-core.js`：角色控制器、相机、3D 道具碰撞、渲染同步、HUD/UI 逻辑、差事/通缉/无人机/生命循环、触屏摇杆等。
- 新的界面 `src/ui.css`、`src/ui.html`。
- 3D 可拆道具、校卫队无人机、3D 碎片（`assets/chaos-world.js` 的视觉/模型层；旧的随机平台逻辑不再在游戏层使用）。
- 青蓝色共享电动车低模、上车/骑行/电量/铃铛/下车系统与骑乘碰撞（本项目编写，没有使用第三方电动车模型或贴图）。
- 猫模型渲染器 `assets/cat-three.js` 中保留的模型绑定与其上新增的“只隐藏猫模型、不清空场景”开关。
- 背景音乐/音效：全部由 Web Audio API 程序合成（没有第三方音频文件）。
- 项目 README、构建脚本和 favicon。

## 商标与非官方声明

“GTA” 是 Rockstar Games 的商标。本项目是**非官方同人作品**，只受 GTA 式开放世界/通缉/差事玩法启发，未使用 GTA 的任何素材、图标、角色、音频或代码，也与 Rockstar Games、Take-Two 及华南农业大学官方无关。
