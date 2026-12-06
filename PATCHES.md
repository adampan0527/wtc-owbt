# WTC 定制补丁（相对 upstream v0.2.3 / 6feeae0）

本仓库是 `michaelsky5/ow-broadcast-toolkit` 的私有 fork，供 WTC 导播台使用。
以下改动为 WTC 定制，升级 upstream 时需要重点核对。

## 1. 每队 2 个 Ban 位

- `src/app/editors/shared/editorHelpers.js`：新增 `MAX_BAN_SLOTS = 2`、
  `getBanSlots()`、`setBanSlot()`；`normalizeBanList()` 截断到 2 项。
- `src/app/editors/map-setup/CurrentMapEditor.jsx`：单图 Ban 面板改为
  A/B 两队各 2 个槽位；保留空槽位置，清空第 1 个不会把第 2 个顶上来。
- `src/app/editors/live/LiveHudEditor.jsx`：实时 Ban 面板改为 2 个槽位。
- `src/scenes/current-map/CurrentMapScene.jsx`：每队最多渲染 2 张 Ban 卡，
  按槽位显示 `BAN 1` / `BAN 2`。
- `src/scenes/legacy-fcol/BanPhaseScene.jsx`：Ban 揭示场景显示第二 Ban 的
  画中画卡片与英雄名。
- `src/scenes/legacy-fcol/FriesMatchLiveHUD.jsx`：实况 HUD 的 Ban 区域
  同时渲染每队最多 2 个 Ban。

## 2. 两局积分赛（BO2，允许 1:1 平局）

- 新增 `src/match/seriesFormat.js`：统一管理 FT1 / FT2 / BO2 / FT3 / FT4。
  - `currentMatch.seriesFormat` 显式存赛制；旧项目没有该字段时按 `ft` 推导。
  - `ft` 继续保留「先到几胜」语义，BO2 的 `ft = 2`，但地图总数固定 2。
- `src/match/defaultMatch.js`：默认 `seriesFormat: 'FT3'`。
- `CurrentMapEditor` / `MatchupEditor` / `CurrentMapScene` / `LiveHudScene` /
  `MatchupScene` / `ResultScene` / `StatsScene` / `CastersScene` / `ResultEditor` /
  `LiveHudEditor` / `App.jsx` / `toolboxModel.js`：统一使用赛制标签与地图数。
- `ResultScene`：BO2 1:1 时显示 `DRAW`；`ResultEditor` 胜者栏显示「平局」。
- `CurrentMapEditor.recalculateScoreFromLineup()` 与 `LiveHudEditor.setMapWinner()`：
  BO2 打平时清空 `result.winnerTeamId`。

## 3. 素材仓库与 WTC 系列赛同步

- 新增 `src/team-library/seriesRegistry.js`：localStorage 记录已导入的
  WTC 系列赛、队伍 id 列表、当前选中的系列赛。
- 新增 `src/team-library/tournamentSync.js`：
  - 从 `?tournament=<packageId>` 读取导播包；
  - 请求 `/api/broadcast/package/<id>`；
  - 校验 `wtc-tournament-package-v1`；
  - 合并全部队伍 / 选手到 IndexedDB，并更新系列赛分组；
  - 成功后清理地址栏参数。
- `src/app/App.jsx`：启动时执行一次同步，完成后切到 `#library` 并显示通知。
- `src/team-library/TeamLibraryPage.jsx`：新增系列赛选择器、按系列赛过滤队伍、
  「重新同步」按钮、同步结果通知。
- `src/team-library/teamLibraryModel.js`：队伍新增
  `sourceTournamentIds` / `lastSyncedTournamentId` / `lastSyncedAt`；
  选手新增 `isCaptain` / `isSubstitute`。
- `src/team-library/teamLibraryCopy.js` / `TeamLibraryPage.module.css`：配套文案与样式。
- `vite.config.js`：开发环境把 `/api` 代理到 WTC（默认 `http://127.0.0.1:3000`）。

## 4. 测试

- `tests/owbt-customizations.test.js`：赛制解析、双 Ban 槽、场景 SSR 渲染、
  WTC 导播包解析。

## 升级 upstream 的预期冲突点

- `src/app/editors/shared/editorHelpers.js`
- `src/app/editors/map-setup/CurrentMapEditor.jsx`
- `src/app/editors/live/LiveHudEditor.jsx`
- `src/app/App.jsx`
- `src/team-library/TeamLibraryPage.jsx`
- `src/team-library/teamLibraryModel.js`
- `src/scenes/current-map/CurrentMapScene.jsx`
- `src/scenes/legacy-fcol/BanPhaseScene.jsx`

不要修改 `src/project/projectStorage.js` 的 storage key；不要删除
`Designed by michaelsky5` 署名与上游 `LICENSE`。
