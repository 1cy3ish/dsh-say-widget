# 猴头虫语录挂件（dsh-say-widget）

本项目 fork 自 [MeteorNOX/DeepSeek-Balance-Whale-Widget](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget)（原插件 `dsh-whale-widget`），基于 [v0.4.3](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/tree/v0.4.3)。这是从上游发行包直接派生的独立仓库，不是原作者发布的版本。感谢 MeteorNOX 和上游贡献者。

## 功能

- 保留原版气泡形状、动画和完整菜单，包括气泡框与安全区编辑、角色、音效、缩放和吸附。设置、图库及浏览器存储与原插件隔离。
- 单击角色随机显示一句语录，再点换一句；点击气泡收起。气泡沿用点击序列第一项所选的框，未指定时用默认框。单击不查余额；显式打开记账菜单仍可用原版记账功能。
- 首次点击时由 DSH 主机读取 [语录接口](https://shenjack.top:10007/api/say) 的 `says[].say`，只显示非空纯文本。列表缓存半小时，刷新失败时继续使用上一次的列表，不向接口发送会话、账号或凭据。

## 本地安装

这个 GitHub 仓库只发布代码，不附带图片、动图或音效。安装前在仓库根目录放置自己有权使用的透明 PNG `character.png`（默认角色「猴区」兼插件图标，建议小于 256 KiB）；如需使用「猴咦的区」，另放 `assets/houyi-de-qu.png`。可使用自己的图替代。上游的可选音效和动图请自行按上游许可取得，并按原文件名放在 `assets/`，不要从本仓库再分发。

在 DeepSeek Harness（`0.3.0-rc.2` 起，同一小版本系列）的「插件 → 添加插件」中选中仓库根目录，刷新页面后从挂件的角色菜单切换角色。可运行 `npm test` 检查代码和角色路由；不需要安装依赖。

## 许可

代码采用 [MIT](LICENSE)；图片、动图、音效不在 MIT 授权范围内。见[素材来源与许可](PROVENANCE.md)及[上游的许可说明](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget/blob/v0.4.3/PROVENANCE.md)。
