# 知夏IT头像社 · Zhixia IT Avatar Club

> 🎨 **在线体验：[https://touxiang.zxit.top](https://touxiang.zxit.top)**（管理后台 `/admin`）

基于 [Humation](https://docs.humation.app/) 素材的自定义头像生成器（纯黑白极简界面）：
输入一个种子（昵称 / 邮箱 / 任意文字）即可确定性生成头像，逐部位替换、调整配色、导出 PNG / SVG，并自带一个可完全自定义前台的管理后台。

- 渲染完全本地：服务端 SVG 拼接，不调用任何外部接口，不上传用户数据
- 界面中英双语，白天 / 夜间 / 跟随系统三种主题
- 管理后台：账号密码 + 可选 TOTP 两步验证（可开关）+ 恢复码，前台所有文案、默认配置、品牌图均可后台自定义
- 素材与代码许可：MIT（Humation）

## 界面预览

<table>
<tr>
<td><img src="docs/images/01-首页-生成器.png" width="430" alt="首页：种子生成与导出"/></td>
<td><img src="docs/images/02-部位与配色.png" width="430" alt="部位选择与配色"/></td>
</tr>
<tr>
<td>首页：输入种子即得专属头像，一键导出 PNG / SVG</td>
<td>86 个部件按 5 组浏览，颜色槽取色 + 快捷色板</td>
</tr>
<tr>
<td><img src="docs/images/03-头像墙.png" width="430" alt="头像墙"/></td>
<td><img src="docs/images/04-移动端.png" width="230" alt="移动端适配"/></td>
</tr>
<tr>
<td>头像墙：随机现成头像，点击即用</td>
<td>移动端完整适配</td>
</tr>
</table>

## 文档

- [版本说明](CHANGELOG.md)
- [使用说明](docs/使用说明.md)
- [技术文档](docs/技术文档.md)

## 快速启动

```bash
git clone <本仓库地址> avatar-studio
cd avatar-studio
mkdir -p data && chown 1000:1000 data   # 容器内以 uid 1000 运行
docker compose up -d --build
# 或手动：
docker build -t humation-avatar-studio:latest .
docker run -d --name touxiang --restart unless-stopped \
  -p 8120:8120 \
  -v ./data:/app/data \
  -e DATA_DIR=/app/data \
  humation-avatar-studio:latest
```

访问 `http://<服务器IP>:8120`（前台）、`http://<服务器IP>:8120/admin`（管理后台）。

已发布到 Docker Hub 后，无需 clone 代码、无需构建，任选一种直接部署：

**方式 A：docker compose（推荐）**

新建一个空目录，在其中写入 `docker-compose.yml`：

```yaml
services:
  touxiang:
    image: guzmanchen/humation-avatar-studio:latest
    container_name: touxiang
    restart: unless-stopped
    ports:
      - "8120:8120"
    volumes:
      - ./data:/app/data
    environment:
      - DATA_DIR=/app/data
```

```bash
mkdir -p data && chown 1000:1000 data
docker compose up -d
```

**方式 B：docker run**

```bash
mkdir -p data && chown 1000:1000 data
docker run -d --name touxiang --restart unless-stopped \
  -p 8120:8120 -v ./data:/app/data -e DATA_DIR=/app/data \
  guzmanchen/humation-avatar-studio:latest
```

```bash
docker logs -f touxiang          # 查看日志
docker restart touxiang          # 重启
docker rm -f touxiang            # 停止并移除（docker run 启动时用；数据在 ./data，不会丢）
# 若用上面的 docker compose 方式启动，则停止并移除用：docker compose down
```

## 管理后台

首次打开 `/admin` 进入初始化向导：设置管理员账号（密码 ≥ 8 位）→ 验证器 App 扫码绑定 TOTP（不想用可点「暂不启用」跳过）→ 保存 8 个一次性恢复码。绑定后可在账号卡片随时勾选开启 / 关闭两步验证（关闭需密码确认，密钥与恢复码保留）。凭据只写入 `data/admin.json`（0600），不进代码与镜像。

后台可自定义（留空自动回落默认值，非法值自动修正）：

| 分组 | 项目 |
| --- | --- |
| 站点资讯 | 站点名称、品牌副行、眉题、主标题两行、副句、预览区提示、头像墙标题/副题、页脚前缀与文字、页脚链接、SEO 标题与描述（均中英各一份） |
| 前台默认值 | 默认主题（跟随系统/白天/夜间）、默认语言（中/英）、默认背景色（HEX）——仅在访客没有本地偏好时生效 |
| 功能配置 | 头像墙数量（0-40，0 隐藏）、导出尺寸列表（px 逗号分隔）、五个颜色槽的快捷色板（HEX 逗号分隔） |
| 图片资源 | 公众号二维码、赞赏码、站点 Logo、Favicon（PNG/JPEG/WebP/GIF，≤5MB） |
| 支持区块 | 「支持知夏IT」文案（标题/副题/两个标签，中英）与整块显示开关 |
| 账号安全 | scrypt 口令散列、TOTP ±1 窗（可勾选开关）、恢复码单次使用、登录限速、CSRF 头校验、会话 httpOnly |

## 功能（前台）

| 功能 | 说明 |
| --- | --- |
| 种子生成 | 同一种子恒定得到同一头像；🎲 可随机整套搭配 |
| 部位自定义 | 「全部」+ 5 个分组共 86 个部件（发型、上衣、下装、眼镜、配饰），支持搜索 |
| 配色 | 头发 / 服饰 / 肤色 / 描边等颜色槽：原生取色盘 + 后台可配的快捷色块 |
| 背景 | 自定义底色或透明背景 |
| 头像墙 | 每次刷新随机生成现成头像，点击即用；数量与显隐后台可控 |
| 导出 | 按后台配置的尺寸下载 PNG、矢量 SVG，或复制 SVG 代码 |
| 分享 | 复制含完整配置的链接，打开即还原 |

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/meta` | 部位分组、部件缩略图、颜色槽与默认值 |
| POST | `/api/avatar` | 入参 `{seed, selections, colors, background}`，返回 `{svg, dataUri, resolved, colors, background}` |
| GET | `/api/avatar.svg` | 直接返回 SVG 图片，参数 `s`（种子）、`bg`、`c_<颜色槽>` |
| GET | `/api/gallery` | 头像墙数据（数量取后台配置） |
| GET | `/api/site` | 前台站点资讯（后台自定义的文案与默认值） |
| GET | `/api/support` | 「支持」区块数据 |
| GET | `/api/health` | 健康检查 |
| * | `/api/admin/*` | 管理后台接口（会话 Cookie + `x-touxiang-admin: 1` 头） |

示例：

```bash
curl -s "http://127.0.0.1:8120/api/avatar.svg?s=felix&bg=%23FFE8D6" -o avatar.svg
curl -s -X POST http://127.0.0.1:8120/api/avatar \
  -H 'Content-Type: application/json' \
  -d '{"seed":"felix","colors":{"hair":"#8B5E3C"}}' | head -c 200
```

## 目录结构

```
.
├── server.js            # Express 服务：渲染头像、校验参数、静态页面
├── admin.js             # 管理后台：TOTP/scrypt/限速/上传/站点资讯
├── public/
│   ├── index.html       # 前台界面
│   ├── style.css
│   ├── app.js           # 前台交互（选择、预览、导出、分享、i18n）
│   ├── admin.html       # 后台界面
│   ├── admin.css
│   ├── admin.js         # 后台交互
│   └── favicon.svg
├── docs/                # 使用说明 / 技术文档
├── data/                # 运行时数据（已 gitignore，勿入库）
├── Dockerfile           # node:20-alpine，非 root 运行
├── docker-compose.yml
└── package.json
```

## 说明

- 头像素材来自 `@humation/assets-humation-1`，随依赖打包进镜像，运行期不联网。
- `data/` 含管理员凭据与上传图片，**切勿提交到公开仓库**（`.gitignore` 已排除）。
- 如需域名与 HTTPS，建议 Nginx 反代 `127.0.0.1:8120` 并申请证书；面板内的“网站”功能不管理该容器。
