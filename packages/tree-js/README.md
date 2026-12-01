# Tree JS

`@cityu/tree-js` 是从业务前端抽出的 Three.js 办公室包，使用 JavaScript ES Modules。
场景、角色模型、相机、灯光、动画和射线拾取都在这里。包不引用业务前端、AgentStore、聊天、知识检索或后端 API。
包名沿用 Tree JS，底层图形库仍是 Three.js。

## 独立运行

在仓库根目录执行：

```bash
npm install
npm run dev:tree
```

打开终端显示的地址（默认 `http://127.0.0.1:5174`）。演示页已使用带骨骼的刘看山 GLB：模型只加载一次，三个角色各自持有独立骨架。点击角色会保持坐姿轻轻点头；也可用角色下拉框和“点头／挥手”按钮播放动作。支持旋转、缩放、改变状态、暂停、倍速、走动和取书，不需要启动业务前端或后端。

构建独立演示：`npm run build:demo --workspace @cityu/tree-js`。

## 在前端接入

统一入口为 `src/index.js`，仓库通过 npm workspace 引用 `@cityu/tree-js`。
复制到其他项目时，可使用 `npm install ./path/to/tree-js three`；由使用方提供兼容的 `three`（peer dependency），避免加载多个 Three.js 实例。

```js
import { SceneManager, Office, AnimationLoop, RaycastManager } from '@cityu/tree-js';

// container 必须有宽高；agents 是包含 id、color、position、state 的对象数组。
const manager = new SceneManager(container);
const office = new Office(manager.scene, agents, onCelebrationEnd);
const picking = new RaycastManager(
  manager.renderer.domElement, manager.camera, office.agents,
  id => onSelect(id), // 点空白时 id 为 null，由前端决定如何处理。
);
const loop = new AnimationLoop(delta => {
  office.update(delta);
  manager.controls.update();
  picking.update();
}, () => manager.render());
loop.start();

// 前端状态变更后传入快照，包不拥有任务或聊天状态。
office.sync({ agents, selectedId: null });
// office.retrieve(agentId, onDone); // 返回是否成功启动取书。
// loop.paused = true; loop.speed = 1.5;
// manager.controls.reset();

// 页面卸载时依次释放：
// loop.dispose(); picking.dispose(); office.dispose(); manager.dispose();
```

`Office` 使用传入的角色定义；每个角色需要唯一 `id`、颜色 `color` 和三维坐标 `position: [x, y, z]`。
状态为 `idle`、`working`、`thinking` 或 `completed`。`onCelebrationEnd(id)` 通知使用方完成动画结束，由使用方更新状态。
`SceneBuilder` 是现有三角色预览场景的构建器，要求 id 为 `browser`、`computer`、`file`；它支持 `offset`、`rotationY` 和 `scale`。
浏览器需要 WebGL 2。渲染上下文中断时，容器会发出 `render-unavailable` 事件。

## 修改位置

| 内容 | 文件 |
| --- | --- |
| 公共导出 | `src/index.js` |
| 相机初始位置、视野 | `src/core/CameraManager.js` |
| 灯光、背景、阴影、旋转和缩放限制 | `src/core/SceneManager.js` |
| 帧循环、暂停、速度 | `src/core/AnimationLoop.js` |
| 办公室、咖啡角、植物 | `src/world/Office.js` |
| 角色外形和状态动作 | `src/world/Agent.js` |
| 桌椅、经典书架、岛屿知识墙 | `src/world/Desk.js`、`LibraryWall.js`、`KnowledgeWall.js` |
| 走动间隔、路线、速度 | `src/world/IdleWalkController.js`、`WalkingRoute.js`、`BookTrip.js` |
| 点击、悬停、拖动判断 | `src/interaction/RaycastManager.js` |
| 独立演示和角色坐标 | `examples/main.js` |

业务页面中的角色坐标仍由根目录 `src/state/AgentStore.js` 提供。

## 刘看山 GLB 测试

运行 `npm run dev:tree`，打开 `http://127.0.0.1:5174/model.html`（若端口占用，以终端地址为准）。
测试页默认加载 `assets/models/liukanshan-wave.glb`：新版完整五指手掌、19 根骨骼，以及 `Wave` 挥手动画，自动循环播放。支持暂停、拖动时间、显示骨架。模型选择器可切回旧版 17 骨骼模型（点头／挥手）或原始静态 GLB；链接参数分别为 `?asset=wave`、`?asset=rigged`、`?asset=original`。
可手动旋转视角、缩放，或选择整体旋转、整体上下浮动。整体运动是测试页施加的变换，和骨骼动画分开。

原始 GLB 约 21.2 MiB，只有一个网格节点，没有 skin、骨骼、动画或 morph target，原文件保留。

新增文件：

- `assets/models/liukanshan-rigged.glb`：可供 Three.js 加载的带骨骼动画模型。
- `art/liukanshan-rigged.blend`：可编辑的 Blender 源文件，纹理已打包，时间轴 1–73 帧，24 FPS。
- `art/rig_liukanshan.py`：可复现的 Blender 建骨、权重和动画生成脚本。
- `art/previews/rest.png`、`wave.png`：静止和抬手姿态渲染。
- `art/rig-report.json`：绑定和变形检查报告。

这是一版用于验证接入的骨架草稿。肩关节已由 Z=0.65 下移到 Z=0.61；已分开手臂与身体的表面并封口，手臂使用独立黑色哑光材质，避免白色躯干贴图被拉到手臂上。正式使用前仍建议精修肩部接缝和关节造型。目前包含挥手和点头两个独立动画；腿部骨骼已建立，尚未制作走路、打字和取书动画。

重建模型（本机 Blender）：

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python packages/tree-js/art/rig_liukanshan.py
```

验证导出的实际蒙皮和动画：`npm run test --workspace @cityu/tree-js`。
主聊天页面、独立预览和办公室演示现在均通过 `loadRiggedModel` 加载同一份骨骼模型，再由 `RiggedAgent` 接入。模型体积约 22 MB，首次加载会显示进度。

## 使用骨骼角色搭建办公室

`Office` 默认仍使用程序化 `Agent`。办公室演示通过可选的工厂参数接入 `RiggedAgent`，不改变主聊天页面的角色实现：

```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Office, RiggedAgent } from '@cityu/tree-js';

const gltf = await new GLTFLoader().loadAsync(modelUrl);
const office = new Office(scene, definitions, onCelebrationEnd, {
  createAgent: (definition, onDone) => new RiggedAgent(definition, onDone, gltf),
});
office.agents.get('browser').playGesture('Nod');
office.agents.get('browser').playGesture('Wave', { facingYaw: 0 });
```

`Nod` 和 `Wave` 保持当前位置与身体朝向，直接点头／挥手，不移动椅子，也不离桌回座。自由走动途中会在当前位置短暂停步，动作结束后继续原来的走动；点头幅度限制在约 7°。关键帧使用限幅曲线，肘部弯曲最大约 75°，动作切换平滑过渡。取书复用退椅／回座流程，书本道具跟随手掌，经过后排时绕开椅背；通道一次只允许一个角色使用。取书途中切换动作时先完成回程；普通点头／挥手不要求返回工位。`playGesture`／取书在角色或通道忙时返回 `false`。GLB 目前自带点头和挥手；工作姿态、腿部摆动与取书动作通过现有姿态控制适配到骨骼，尚未制作独立的走路／打字动画片段。

办公室角色默认模型高度为 `1.65`（原先为 `2.3`），座位脚部偏移为 `0.42`，使身体底部接近椅面。可用 `new RiggedAgent(definition, onDone, gltf, { height: 1.65, seatedFootHeight: 0.42 })` 调整；走动时自动校正落地高度，书本道具同步缩小。

动作验证会对三个工位逐个采样，检查挥手时位置和椅子保持不变、自由走动暂停后恢复，以及取书路线上的模型包围盒与桌椅、书墙的间隔和椅子复位。该避让路径针对当前固定办公室布局；调整工位或家具尺寸后，需要重新检查路径。

办公室演示默认开启自动走动，可通过“自动走动”开关关闭。关闭开关后，已在途的角色会完成行程，不会瞬移。


## 岛屿知识墙接入

主应用使用 `IslandOfficeScene` 的后墙五区 `KnowledgeWall`；独立的 `Office` 仍保留原来的 `LibraryWall` 默认值。知识墙不读取浏览器存储或后端：宿主通过 `office.library.syncCategories([{ name, count }])` 提供当前分类统计。未收到统计前显示载入状态；数量为零时没有书籍；已移除分类的入口禁用；每区最多 16 个实例，仅做轻量空间表达。

`KnowledgeStore.subscribe` 由主应用订阅，添加、导入、编辑分类或移除资料时同步墙体。`KnowledgePanel.openCategory(name)` 复用现有页面，在两个展示模式中保留分类筛选。

```js
const picking = new RaycastManager(canvas, camera, office.agents, onSelectAgent, {
  interactionRoots: office.library.interactionRoots,
  onInteract: ({ kind, categoryId }) => {
    if (kind === 'knowledge') openExistingKnowledgePage(categoryId);
  },
  onHover: target => office.library.setHoveredCategory(target?.categoryId),
});
office.library.syncCategories(categoryStats);
office.library.selectCategory(selectedCategory);
```

`getCategoryAnchor(name)` 返回标题的世界坐标，供后续标签或文档入口使用。`destination` / `pickupYaw` 保持原取书接口；右侧过道通向后墙。`getSceneDescription().knowledgeWall` 提供分类名称与取书点，不启动物理引擎或 RAG 请求。墙面标签纹理仅在统计变化时重建，旧纹理随即释放；场景卸载由 `office.dispose()` 统一释放。
