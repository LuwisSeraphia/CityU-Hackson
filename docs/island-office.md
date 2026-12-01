# 海岛办公室测试分支

分支：`codex/island-office-test`。此分支基于当前工作区创建，保留已有未提交的后端、行星引擎、聊天包和 Blender 资产改动；没有重置工作区，也没有自动提交这些既有改动。

## 布局与视觉

中央办公室保留 11.4 × 12.4 的地板、三个工位和全部角色坐标。沙滩的近似半径为 X=11.8、Z=11.2，海平面为 -0.91。三棵棕榈树、少量礁石与沙草沿外圈放置，办公室内部和取书通道未加入新障碍物。建筑后侧使用低墙、玻璃及窄檐，前方和两侧开放。书墙保留所有书籍、目的地和知识库操作，背板仅在海岛场景中隐藏。

主页面使用 `THREE.PerspectiveCamera`，默认斜向俯视。缩放距离限制为 15–49，水平旋转范围约 -37°–74°，俯仰和地面平移均受限制。窄屏增加垂直视角以保留整座岛的横向构图。模型测试页继续使用独立的调试相机。

## 模块与既有系统的关系

```text
packages/tree-js/src/
  IslandOfficeScene/
    IslandOfficeScene.js          extends 既有 Office
    Island/
      IslandGround.js             共用不规则海岸轮廓与径向网格
      Beach.js                    分层沙滩及潮湿边缘
      Ocean.js                    一层水面、波浪和两个泡沫环
      Decorations.js              棕榈树、礁石、沙草的实例化网格
    Office/OfficeBuilding.js      开放式建筑外壳
    Camera/PerspectiveCameraController.js
  world/Office.js                 继续负责工位、角色、状态、取书、自由走动
  world/{Desk,LibraryWall}.js      继续使用现有家具
  world/{RiggedAgent,loadRiggedModel}.js
                                 继续使用完整手掌的 19 骨骼 GLB
  interaction/RaycastManager.js   继续负责悬停和选中，新增工位选中
  interaction/WorldLabelLayout.js 透视投影后的标签避让
  core/SceneManager.js            可选透视相机和海岛光照；原调用保持兼容
src/main.js                      组合海岛场景与现有 UI
src/ui/                          原聊天、状态、任务和知识界面
packages/agent-chat/             保持独立，不引入 Three.js
```

没有另建重复的 Workstations、Furniture、AgentCharacter、AgentManager 或 InteractionManager 类：这些职责由现有模块承担。`IslandOfficeScene` 继续提供 `agents`、`desks`、`library`、`walkController`、`sync()`、`retrieve()`、`update()` 和 `dispose()`。

`getSceneDescription()` 返回布局及 Agent 的场景局部坐标，可作为未来 MCP、编辑器或碰撞适配器的数据入口。地形对象上记录了类型信息。当前分支不启动 Rapier，不添加重力模拟、不构建 MCP 服务器、不实现用户建造系统。

## 性能与生命周期

- 岛屿和建筑完全由现有 Three.js 生成，不新增外部环境资产或依赖。
- 树干、树冠、礁石、沙草分别使用一个 `InstancedMesh`：四批绘制重复装饰。
- 水面为 96 × 96 分段网格；仅更新共享的时间 uniform，不在动画循环里重建顶点、几何或材质。
- 泡沫只更新缩放和透明度。波浪、Agent 动作与暂停/速度控制使用同一 delta。
- 建筑共享立方体几何和材质；使用现有的单一投影阴影光源。
- 延续像素比上限 1.75、ResizeObserver 和离屏暂停机制。
- `dispose()` 沿用 Office 的资源集合去重释放逻辑；测试覆盖场景卸载。
- Blender GLB 仍约 23.7 MB，是加载体积的主要来源；此测试没有擅自减面或改写角色纹理。

## 验证

```sh
npm test
npm run build
npm run check
```

新增 `packages/tree-js/tests/island-office.test.js`，覆盖：

1. 桌面、方形与窄屏的透视海岸构图。
2. 平移范围、有限旋转配置和相机相对轨道。
3. 原工位和 Agent 坐标约定、状态同步、书墙取书与既有路径。
4. 装饰实例化、有限顶点数据、暂停和资源释放。
5. 透视角色拾取、工位选择入口、悬停及拖动防误选。
6. 屏幕标签避让和视口内布局。

浏览器中已检查缩放、旋转、直接点击角色、分配本地任务、完成任务、切换对话和返回办公室。`output/island-office/` 保存各阶段截图。

本地真实后端当前未启动。聊天前端可打开并正确显示“后端未就绪”；未将此情况伪装为成功回复，也未验证真实模型回答。客户端 SSE、错误传播、历史会话和独立聊天包测试通过。

## 运行与回看

```sh
npm run dev
```

Vite 默认使用 5173，若被占用会顺延。当前测试服务地址为 `http://127.0.0.1:5175/`。原 Office 类仍然保留；切回平面办公室可以将主入口的 `IslandOfficeScene` 换回 `Office`，并移除 `SceneManager` 的透视/海岛选项。
