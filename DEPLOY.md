# 「睡后自由」PWA 手机桌面版部署指南（永久 ¥0）

`pwa/` 是一个**零构建、纯静态、离线可用**的移动端 PWA 应用：
- **隐私安全**：你的所有财务数据只保存在手机浏览器的 `localStorage` 中，**不会上传到 GitHub 或任何服务器**。
- **永久免费、免认证、免备案**：添加到 iPhone / Android 桌面后就像独立原生 App 一样全屏运行，永不过期。
- **100% 互通**：与微信小程序版使用完全相同的 JSON 备份格式，导出/导入即可一键迁移。

---

## 一、推荐方式：Cloudflare Pages（永久免费 + 支持私有仓库 + 国内访问更快）

1. 在 GitHub 新建一个仓库（可选 **Private 私有**），把本项目推上去（仓库根目录的 `.gitignore` 已自动排除个人备份 JSON）。
2. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) → 左侧 **Workers & Pages** → **Create** → **Pages** → **Connect to Git**。
3. 选中你的 GitHub 仓库，填写构建配置：
   - **Framework preset**：`None`
   - **Build command**：留空
   - **Build output directory**：`pwa`
4. 点击 **Save and Deploy**，1 分钟内就会得到一个永久免费的 HTTPS 网址（如 `https://sleep-freedom.pages.dev`）。

---

## 二、备选方式：GitHub Pages（永久免费）

1. 在 GitHub 创建公开仓库（Public），仅上传 `pwa/` 文件夹里的内容（或配置 GitHub Actions 发布 `pwa/` 目录）。
2. 进入仓库 **Settings → Pages → Build and deployment**：
   - Source 选择 `Deploy from a branch`，分支选择 `main`，目录选择 `/ (root)`（如果 `pwa/` 在根目录，也可通过 Actions 把 `pwa/` 设为发布目录）。
3. 保存后获得 HTTPS 地址 `https://你的用户名.github.io/仓库名/`。

> 本应用所有资源路径均为相对路径（`./...`），无论挂在根域名还是子路径下都能正常运行与离线缓存。

---

## 三、本地在 Mac 上立刻预览

在项目根目录运行任意静态服务器：

```bash
python3 -m http.server 8080 --directory pwa
```

浏览器打开 `http://localhost:8080` 即可体验（手机连同一 Wi-Fi 也能通过 Mac 局域网 IP 访问，但「添加到主屏幕」和离线缓存建议使用部署后的 HTTPS 地址）。

---

## 四、添加到手机桌面（像原生 App 一样全屏使用）

- **iPhone（必须用 Safari 打开）**：
  1. 用 Safari 打开部署后的 HTTPS 网址。
  2. 点击底部中间的 **「分享」按钮**（方框向上箭头）。
  3. 下滑点击 **「添加到主屏幕」** → 确认名称 **「睡后自由」** → 点击「添加」。
- **Android（Chrome / Edge）**：
  1. 打开网址，点击右上角菜单 **`⋮`** → **「安装应用」 / 「添加到主屏幕」**。

---

## 五、从微信测试号迁移已有数据

1. 在微信测试号里进入 **「我的 → 复制备份 JSON」**（或导出文件）。
2. 打开手机桌面版 **「睡后自由 → 我的 → 数据备份与迁移」**，点击 **「粘贴 JSON 恢复」** 或 **「从文件恢复」**，全部来源、记录、持仓、目标设置都会完整迁过来。

---

## 六、（可选）永久 0 元线上自动抓分红

默认情况下，你可以用 `tools/fetch-dividends.js` 在 Mac 上免费抓取东方财富/天天基金公开分红公告后导入。

如果想在手机上直接点 **「一键线上同步最新分红」**：
1. 在 Cloudflare Dashboard → **Workers & Pages → Create Worker**。
2. 将 `pwa/cloudflare-worker/worker.js` 的内容完整粘贴进去并部署（每天免费 10 万次请求）。
3. 复制 Worker 地址，填入 PWA **「我的 → 可选：线上分红代理」** 并保存即可。
