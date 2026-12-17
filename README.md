# dsh-weknora-library

在官方 [`@wxg-prc-cpg/dsh-weknora`](https://github.com/Tencent/WeKnora/tree/main/packages/dsh-weknora) 检索插件的基础上，增加一个**类 WorkBuddy「资料库」**的界面与配套宿主路由：把 WeKnora 的知识库、文档、目录、检索、上传与预览组织成一个资料库页面。

> 非官方插件。检索部分的四个工具与配置层直接来自 MIT 许可的官方 `dsh-weknora`（源码原样拷贝并编译到 `dist/`）；写入工具请求契约来自 MIT 许可的 [`dsh-weknora-kb`](https://github.com/dcoupe/dsh-weknora-kb) / `dsh-weknora-ops`。许可见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

## 功能

**界面（左侧栏「资料库」）**

参考 WorkBuddy 资料库的信息架构：

- 二级导航：最近 / 我的资料 / 团队资料 / 新建知识库 / 连接更多（跳转 WeKnora 管理后台）
- 最近页：最近访问 / 与我共享 / 我的收藏 三个页签，表格列为 名称 / 状态 / 所有者 / 位置 / 访问时间，支持类型筛选与顶部搜索
- 我的资料 / 团队资料：知识库卡片（类型徽标、描述、文档数、所有者、更新时间、置顶），可新建知识库
- 知识库详情：左侧目录树（由文档 `folder_path` 推导），右侧文档列表（含解析状态：解析中 / 已解析 / 解析失败；仍有文档解析中时自动轮询刷新），支持按目录过滤、面包屑、刷新
- 预览抽屉：文本 / 图片 / PDF 内嵌预览，Word（.docx）经 DSH 自带 officeKit（LibreOffice）转成 PDF 内嵌预览，其余类型提供下载；抽屉内可收藏、重命名、移动到、重新解析、下载、删除
- 新建菜单：上传文件、上传文件夹、粘贴文字、添加链接、新建知识库、新建文件夹（作为上传目标目录）
- 最近访问与收藏保存在本机 `$DSH_HOME/storages/weknora-library-state.json`（WeKnora 服务端没有这两个概念）

**Agent 工具**

- 官方四个只读工具：`weknora_list_knowledge_bases` / `weknora_search` / `weknora_read_document` / `weknora_ask`
- 三个写入工具：`weknora_ingest_document` / `weknora_ingest_url` / `weknora_ingest_text`

工具名遵循 `toolPrefix`（默认 `weknora`）。

## 安装

```sh
dsh plugin --profile <profile> add E:/dsbot-work/dsh-plugins-dev/dsh-weknora-library
# 或发布后：dsh plugin --profile <profile> add dsh-weknora-library
```

重启 `dsh` 后生效（Host 半边的 Node ESM 不热替换；只改 `lib/client.js` 时刷新页面即可）。

配置从启动进程的环境变量读取：

```sh
WEKNORA_BASE_URL=https://your-deployment/api/v1   # 或 http://localhost:8080
WEKNORA_API_KEY=sk-...                             # 需要 retrieve；ask 需 chat；写入需 ingest
WEKNORA_TENANT_ID=                                 # 平台级 Key 才需要
```

或在 profile 的 `cordis.patch.yml` 覆盖这一行：

```yaml
- id: weknora-library
  config:
    baseUrl: https://your-deployment/api/v1
    apiKey: sk-...
    toolPrefix: weknora
    cacheTtlMs: 30000
```

其余配置项与官方插件一致，见 [docs/DETAIL.md](docs/DETAIL.md)。

## 目录

| 路径 | 作用 |
|---|---|
| `index.js` | Cordis 插件入口：应用官方检索半边 + 写入工具 + 资料库路由 |
| `src/`、`dist/` | 官方 `dsh-weknora` 源码与编译产物（原样） |
| `lib/host.js` | 宿主路由 `/api/weknora-library/*`：列表、文档、搜索、预览、上传、增删改、状态 |
| `lib/write.js` | 三个写入工具 |
| `lib/client.js` | 浏览器半边：侧栏入口与资料库页面 |
| `test/` | 离线冒烟测试（mock WeKnora，无网络、无凭据） |
| `docs/DETAIL.md` | 路由契约、配置、与 WorkBuddy 资料库的对应关系、局限 |

## 测试

```sh
node --test test/smoke.mjs     # 离线冒烟：7 个用例，mock WeKnora，无网络无凭据

# 真实部署联调：会新建临时知识库并在结束时删除，需要具备全权限的 API Key
WEKNORA_BASE_URL=http://192.168.1.10:8080/api/v1 WEKNORA_TENANT_ID=10000 \
WEKNORA_API_KEY=sk-... node test/real-smoke.mjs
```

已在本机用独立的 DSH 0.2.2-rc.5 `web` profile + mock WeKnora 实测通过：侧栏入口、最近列表、预览抽屉、收藏、我的/团队资料、知识库详情、目录过滤、新建知识库、上传文件、粘贴文字、添加链接、搜索、重命名、移动到、新建文件夹、删除文档/知识库。

已对真实 WeKnora 0.9.1 部署联调：宿主路由 45 项通过（临时知识库的新建/改名/置顶/删除、上传、粘贴文字、添加链接、目录树、移动、目录改名、重新解析、删除、预览/下载、搜索、最近/收藏），并用 Playwright 在独立 DSH `web` profile 中走通资料库界面。`weknora_search` / `weknora_ask` 与新建文档的解析检索因部署侧模型后端不可达未能验证，详见 [docs/DETAIL.md](docs/DETAIL.md) 第六节。

## License

MIT
