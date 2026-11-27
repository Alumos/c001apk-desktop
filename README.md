<p align="center">
  <img src="src/assets/coolapk-logo-rounded.png" width="96" alt="c001apk-desktop Logo">
</p>

<h1 align="center">c001apk-desktop</h1>

<p align="center">以 <strong>coolapk-desktop</strong>（Tauri 2 + Vue 3 + Rust）为桌面端基底，融合 <strong>c001apk</strong> 新协议、APK 下载与图文阅读能力翻新维护的非官方酷安桌面客户端。</p>

<p align="center">
  <a href="https://github.com/Alumos/c001apk-desktop/actions/workflows/build.yml"><img src="https://github.com/Alumos/c001apk-desktop/actions/workflows/build.yml/badge.svg" alt="构建状态"></a>
  <a href="https://github.com/Alumos/c001apk-desktop/releases"><img src="https://img.shields.io/github/v/release/Alumos/c001apk-desktop?color=41b883" alt="最新版本"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green.svg" alt="MIT 许可证"></a>
  <img src="https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri" alt="Tauri 2">
</p>

> [!IMPORTANT]
> 本项目是社区维护的非官方客户端，与酷安官方及深圳酷安网络科技有限公司无隶属、授权或合作关系。酷安名称、Logo 和相关商标归其权利人所有。

## 下载与安装

请前往 [GitHub Releases](https://github.com/Alumos/c001apk-desktop/releases) 获取各平台的最新桌面安装包：

| 操作系统 | 文件格式 | 推荐安装包 |
| :--- | :--- | :--- |
| **Windows 安装版** | `.exe` | `c001apk-desktop_x.x.x_x64-setup.exe` (x64) / `arm64-setup.exe` (ARM64) |
| **Windows 单文件版** | `.exe` | `c001apk-desktop_x.x.x_x64-portable.exe` (x64) / `arm64-portable.exe` (ARM64) |
| **macOS** | `.dmg` / `.app` | `c001apk-desktop_x.x.x_aarch64.dmg` (Apple 芯片) / `x64.dmg` (Intel 芯片) |
| **Linux** | `.AppImage` / `.deb` / `.rpm` | `c001apk-desktop_x.x.x_amd64.AppImage` / `.deb` / `.rpm` |

## 翻新亮点

- **协议与身份层升级**：同步升级至酷安 `16.7.0 / 2610291` 协议与动态 `app_code` Token V3 签名；内置纯 Rust 数盟设备 ID 自动注册（设置 → 设备信息一键获取）与作用域化 `SESSID` 会话管理。
- **软件 APK 下载重构**：改为两阶段下载（无重定向解析 `/v6/apk/download` 真实 CDN 直链 + 无私有头干净 CDN 传输），支持非二进制/ZIP 魔数校验、416 断点自动重下、直链复制、历史版本下载与真实应用关注。
- **文章显示重构**：新增 `www.coolapk.com/feed/{id}` 公开文章接口兜底；全新结构化图文阅读器（题图、有序图文混排、图注、外链卡片、统一大图画廊与一键复制 Markdown）及酷安 Markdown 渲染引擎（代码块复制、GFM 表格、引用、任务列表）。
- **完整桌面体验**：首页信息流、动态分栏评论、搜索、收藏、私信、多账号切换、浏览历史、深浅色主题与快捷键支持。

## 自动发布

推送以 `v` 开头的版本标签（如 `v1.0.0`）后，GitHub Actions 会自动运行前端与三端 Rust 测试，并构建发布 Windows、macOS、Linux 安装包到 GitHub Release。

```bash
npm run version:set -- 1.0.0
git commit -m "发布版本 v1.0.0"
git tag -a v1.0.0 -m "发布版本 v1.0.0"
git push origin main v1.0.0
```

## 致谢

- [daimiaopeng/coolapk-desktop](https://github.com/daimiaopeng/coolapk-desktop)：优秀的 Tauri 2 + Vue 3 桌面端基底框架。
- [KiritoXDone/c001apk](https://github.com/KiritoXDone/c001apk)：协议升级、数盟 ID 注册、APK 下载与图文/Markdown 解析参考。

## 许可证

代码采用 [MIT 许可证](LICENSE)。第三方品牌、Logo、表情及服务端内容不包含在 MIT 授权范围内，详见 [第三方声明](NOTICE.md)。
