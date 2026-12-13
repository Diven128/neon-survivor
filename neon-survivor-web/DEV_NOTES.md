# NEON SURVIVOR — 开发笔记

这份文档面向维护者，记录本机的开发环境、版本管理、验证记录和后续计划。
玩家向的说明见 [README.md](README.md)。

## 开发环境

- **浏览器**：Edge / Chrome（`index.html` 直接打开即可）。
- **Node.js 18+**：跑 `tools/server.js` 和测试脚本。没有全局 Node 时，可以把一个支持 Node 模式的可执行文件路径写进 `tools/node-path.txt`（该文件已被 gitignore），`tools/serve.bat` 会自动读取；否则回退到 PATH 里的 `node`。
- **Python 3**：仅 `tools/check_syntax.py` 需要。
- **本机历史环境**（仅记录，不属于仓库内容）：PortableGit 在 `C:\Users\admin\PortableGit`；早期用 Electron 的 Node 模式跑测试。
- **端口**：默认 8787，按 `0.0.0.0` 真实占用探测，被占则顺延到 8820；实际端口写入 `%TEMP%\neon-survivor-lan-port.txt`。`tools/局域网联机.bat` 通过 `/__proto` 判断已有服务是否同协议，旧版会先 `/__stop` 再重启。

## 版本管理

- git 仓库在工作区根目录，`main` 分支；游戏代码在 `neon-survivor-web/`。
- 首个提交对应 `v4`，之后每个功能点一个 tag（`v4`、`v6`…`v28`）。当前最新 tag 见 `git describe --tags`。
- 常用命令：

```bash
git log --oneline --decorate
git diff HEAD~1
git checkout -- neon-survivor-web/game.js
```

- 与项目无关的目录（`dsh-pomodoro/`、`plugin-backup-*/` 等）已在 `.gitignore` 排除。
- 新终端才能直接使用 `git`；当前工具会话里用完整路径调用。

## 测试与验证

```bash
# 静态检查
python tools/check_syntax.py

# 无头冒烟测试（真实 WebSocket + 服务端权威联机阶段）
node tools/web_smoke.js

# 协议测试（先启动 tools/server.js）
node tools/ws_test.js 8787

# 真实浏览器联机测试（两个 Edge 进程 + CDP）
node tools/browser_lan_test.js

# 难度探针（会挑卡的 AI）
node tools/balance.js 600 3

# 八张场景截图
cmd /c tools\screenshots.bat
```

覆盖范围、各脚本职责见 [tools/README.md](tools/README.md)。冒烟测试约 8850 帧，包含：

- 内置自检两局（含 Boss）、真实键鼠事件、暂停/死亡/重开；
- 布局断言（1280×720 与 900×600 下菜单/选卡/结算不出屏）；
- 每玩家独立经验与升级、面板不冻结世界、本地暂停不冻结世界；
- 对抗：PvP 伤害、击杀计分、经验只归击杀者、复活、10 杀结束、对称障碍、均衡刷怪、认输；
- 联机：自动建房/加入、服务端快照、输入同步、房主冻结/离开后房间继续、进出提示、结束本局投票（拒绝/5 秒倒计时/取消同意）、端口被占顺延；
- 天赋：上限/无限叠加、暴击与冲刺封顶、射速/移速/穿透封顶、子弹硬上限 520；
- 武器：六把武器的弹数/穿透/解锁与切换；
- 每日挑战种子复现、6000 帧输入模糊测试、设置持久化。

**难度探针历史**（每次 600 秒）：

```
run 1: died at 230s  wave=12  kills=338
run 2: survived 600s wave=29  kills=1742
run 3: died at 365s  wave=17  kills=641
run 4: died at 113s  wave=7   kills=132
```

**性能压力测试**（射速 12 + 多弹道 6 + 穿透 5，30 秒模拟）：

```
shotgun  0.04ms/step  max bullets 88    snapshot 4KB
rifle    0.04ms/step  max bullets 127   snapshot 5KB
smg      0.05ms/step  max bullets 231   snapshot 8KB
```

**截图管线**：`tools/shot.html` 加载真实 `game.js`，用 `window.NeonSurvivor` 摆场景；`tools/screenshots.bat` 调 Edge 无头输出到 `tools/shots/`。曾经只靠肉眼看图才发现并修掉：镜头太远、场外敌人不可见、Boss 血条出屏消失、选卡文字重叠、Boss 受击整块闪白。

## 已知限制

- 手机/触屏适配未做（横屏双摇杆方案评估约 7–9 小时）。
- 服务端跑在房主机器上，关掉服务窗口就会散房；这是"服务"而不是"玩家操作"。
- 在线局的最佳分不写入浏览器本地 BEST（服务端沙箱存储是临时的）。
- 联机音效是按快照差值推断的，不是逐事件同步。
- 未附带开源许可证。

## 下一步

- 手机/触屏适配（横屏双摇杆）。
- 精英词缀（燃烧/分裂/护盾）与更多 Boss。
- 每日挑战的本地排行榜（每天前 5 次成绩）。
- 菜单背景 AI attract mode。
