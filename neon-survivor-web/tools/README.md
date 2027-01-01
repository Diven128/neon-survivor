# tools 索引

脚本都放在这里，产物在 `shots/`。命令都在上一级目录（`neon-survivor-web/`）执行，运行方式见该目录 README 的「测试」一节；开发环境与历史验证记录见 [`../DEV_NOTES.md`](../DEV_NOTES.md)。

| 文件 | 用途 | 产物 |
| --- | --- | --- |
| `check_syntax.py` | 静态检查：括号配平、JS 成员名、HTML 引用、状态字面量 | 退出码 |
| `web_smoke.js` | 无头冒烟测试：内置自检、真实键鼠事件、升级/武器/每日、模糊测试、设置持久化、服务端权威联机 | 退出码 + 摘要 |
| `balance.js` | 难度探针：会挑卡的 AI 跑 N 局 | 每局波次/时间 |
| `shot.html` | 截图舞台页：加载真实 `game.js` 并用调试句柄摆场景（`?scene=menu|codex|play|boss|talents|coop|versus|over`） | — |
| `screenshots.bat` | 调 Edge 无头渲染 8 个场景 | `shots/*.png` |
| `server.js` | 局域网服务：静态页面 + 房间登记 + **服务端权威模拟**（零依赖，端口自动避让，`/__health` 自检） | 控制台 |
| `sim_host.js` | 无头模拟：把 `game.js` 装进 vm 沙箱，供服务端 60Hz 驱动 | 模块 |
| `局域网联机.bat` | **一键联机**：等服务器就绪 + 打开浏览器 + 自动建房；已有健康服务则直接复用 | 浏览器窗口 |
| `放行防火墙.bat` | 以管理员身份为 TCP 8787（或指定端口）添加入站放行规则，供异地/VPN 联机 | 防火墙规则 |
| `serve.bat` | 只起服务（默认 8787），并打印本机 IPv4；依次找 node-path.txt、tools\node\node.exe、常见安装目录、PATH 里的 node；不联网下载 | — |
| `ws_test.js` | 服务端协议测试：建房 / 加入 / 开局 / 快照 / 房主顺延 / 结束投票 | `WS-TEST-OK` |
| `browser_lan_test.js` | 真实浏览器端到端：两个 Edge 进程 + CDP 按键，验证联机同步 | `BROWSER-LAN-OK` |
| `shots/` | 截图产物（菜单/战斗/Boss/选卡/合作/对抗/结算/图鉴） | PNG |

备注：

- 没有全局 `node` 时，把可执行文件路径写进 `tools/node-path.txt`（已被 gitignore，失效自动忽略），或放便携 `node.exe` 到 `tools\node\`；`serve.bat` 会读取。测试脚本本身用 `node` 运行。
- `screenshots.bat` 的浏览器 profile 写在 `%TEMP%\neon-shotprof`，不落进仓库。

