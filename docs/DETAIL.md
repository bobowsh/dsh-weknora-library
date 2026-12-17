# WeKnora 资料库（dsh-weknora-library）

在官方 `dsh-weknora` 之上加一层「资料库」页面与宿主路由。检索与配置层原样来自官方插件；本插件新增写入工具、页面与 `/api/weknora-library/*` 路由。

## 一、与 WorkBuddy 资料库的对应

| WorkBuddy 资料库 | 本插件 |
|---|---|
| 二级导航：最近 / 来自任务 / 我的资料 / 团队资料 / ima / 连接更多 | 最近 / 我的资料 / 团队资料 / 新建知识库 / 连接更多（打开 WeKnora 管理后台） |
| 页签：最近访问 / 与我共享 / 我的收藏 | 最近访问 / 与我共享（团队知识库中的文档）/ 我的收藏 |
| 表格：名称 / 所有者 / 位置 / 访问时间 | 相同四列；所有者取知识库 `creator_name`，位置为「知识库 / 目录」，时间为本机访问记录（无记录时显示更新时间） |
| 全部类型筛选 | 文档 / 表格 / 演示 / 图片 / 链接 |
| 「+ 新建」：上传文件、上传文件夹、粘贴文字、添加链接、新建空间、新建文件夹、在线文档 | 上传文件、上传文件夹、粘贴文字、添加链接、新建知识库、新建文件夹 |
| 我的资料 / 团队资料空间卡片 | 知识库卡片（类型徽标、描述、文档数、所有者、更新时间、置顶） |
| 收藏 / 重命名 / 移动到 / 删除 | 收藏（本机）/ 重命名 / 移动到文件夹或另一知识库 / 删除 / 重新解析 / 下载 |
| 容量条（已使用 X / 5 GB） | 显示当前视图的文档数与文件总大小（WeKnora 没有配额接口） |
| 在线文档 / 腾讯文档 / 腾讯会议 / 乐享连接器 | 未实现；「连接更多」只跳管理后台 |

**WeKnora 没有共享/协作者接口**：`我的资料` 是 `creator_id` 等于当前用户（`GET /auth/me`）的知识库，`团队资料` 是其余可见知识库；`/auth/me` 不可用时全部归入我的资料，团队资料为空。知识库归属来自 WeKnora 的创建者字段，不是权限隔离——真正的隔离要在 API Key 的知识库范围上做。

## 二、宿主路由（`/api/weknora-library`）

浏览器半边不持有 API Key，只调用下列路由；Host 侧用 `X-API-Key` / `X-Tenant-ID` 访问部署。

| 方法与路径 | 上游接口 | 说明 |
|---|---|---|
| `GET /overview` | `GET /knowledge-bases`、`GET /auth/me` | 知识库列表（含 `mine`）、当前用户、后台地址 |
| `GET /documents?kb=` | `GET /knowledge-bases/:id/knowledge` 分页（100/页，最多 10 页） | 文档列表 + 由 `folder_path` 推导的目录树（`direct` / `total`）；每篇带 `parseStatus`（来自上游 `parse_status`） |
| `GET /recent?limit=` | 本地状态 + 文档索引 | 有访问记录按访问时间；没有则按最近更新展示全部库的文档 |
| `GET /favorites` | 本地状态 | 已收藏文档 |
| `GET /team-documents?limit=` | 团队知识库的文档 | 「与我共享」页签 |
| `GET /search?q=&limit=` | `GET /knowledge/search?keyword=` | 跨库文档级搜索 |
| `GET /preview?id=` | `GET /knowledge/:id/preview` | 文本类返回 `text`（上限 20 万字符），其它返回 `kind`（image / pdf / docx / binary）；链接导入的文档没有原始文件（上游 500），返回「链接导入的文档没有可预览的原始文件」 |
| `GET /preview/raw?id=` | 同上 | 原始字节，供 `<img>` / `<iframe>` |
| `GET /preview/pdf?id=` | `GET /knowledge/:id/preview` + DSH `officeKit.convert` | Word（.docx / .doc）用 DSH 自带的 officeKit（LibreOffice）转成 PDF 返回（`application/pdf`），供抽屉 iframe 预览；没有 officeKit 时返回 `{ok:false,error}` |
| `GET /download?id=&name=` | `GET /knowledge/:id/download` | 作为附件下载 |
| `POST /upload?kb=&name=&folder=` | `POST /knowledge-bases/:kb/knowledge/file` | 请求体为文件原始字节；文件夹通过 multipart 的 `fileName` 字段传递 |
| `POST /kb` | `GET /models`、`POST /knowledge-bases` | 新建知识库 `{name, description, type}`；自动补 `embedding_model_id`（租户 `type=Embedding` 且 `is_default` 的模型，见下文） |
| `PATCH /kb` | `PUT /knowledge-bases/:id` | 重命名/改描述 |
| `DELETE /kb?id=` | `DELETE /knowledge-bases/:id` | 删除知识库 |
| `POST /kb/pin` | `PUT /knowledge-bases/:id/pin` | 切换置顶 |
| `PATCH /document` | `PUT /knowledge/:id` | 改标题/描述 |
| `DELETE /document?id=&kb=` | `DELETE /knowledge/:id` | 删除文档（异步任务）；路由会轮询列表最多约 5 秒等文档消失，避免刷新后出现「幽灵行」 |
| `POST /document/move` | 同库：`POST /knowledge/folder`；跨库：`POST /knowledge/move` | 移动到目录或另一知识库（跨库 `mode: reuse_vectors`） |
| `POST /document/reparse` | `POST /knowledge/:id/reparse` | 重新解析 |
| `POST /folder/rename` | `PUT /knowledge-bases/:kb/knowledge/folders` | 重命名/移动目录 |
| `POST /ingest/url` | `POST /knowledge-bases/:kb/knowledge/url` | 添加链接 |
| `POST /ingest/text` | `POST /knowledge-bases/:kb/knowledge/manual` | 粘贴文字（同时发 `text` 与 `content`） |
| `GET /state`、`POST /state` | 本地 JSON | `recents` / `favorites`；`POST` 的 `op` 为 `visit`、`favorite`、`unfavorite`、`clear-recents`、`clear-favorites` |

错误统一为 `{ ok: false, error, status }`（HTTP 200，页内提示）；路由参数校验失败为 400。单库文档上限 1000 篇，超出时响应带 `truncated: true`。

## 三、Agent 工具

- 官方检索工具（原样）：`<prefix>_list_knowledge_bases`、`<prefix>_search`、`<prefix>_read_document`、`<prefix>_ask`
- 写入工具：`<prefix>_ingest_document`、`<prefix>_ingest_url`、`<prefix>_ingest_text`，`tools.ingest: false` 可整组关闭

## 四、配置

与官方一致：`baseUrl`、`apiKey`、`tenantId`、`knowledgeBaseIds`、`agentId`、`maxResults`、`maxChunkChars`、`requestTimeoutMs`、`chatTimeoutMs`、`resourceUrls`、`toolPrefix`、`tools.*`；本插件额外使用：

| 字段 | 默认 | 说明 |
|---|---|---|
| `cacheTtlMs` | 30000 | 知识库与文档列表缓存；写操作会主动失效 |
| `tools.ingest` | true | 是否注册三个写入工具 |

状态文件：`$DSH_HOME/storages/weknora-library-state.json`（原子写；最近访问最多 200 条、收藏最多 500 条）。

## 五、已知局限

- **新建知识库必须带嵌入模型**：WeKnora 0.9.x 的 `POST /knowledge-bases` 不带 `embedding_model_id` 时创建成功，但首次解析就会失败（`failed to get embedding model: model ID cannot be empty`）。宿主路由已自动取租户默认 Embedding 模型补齐；租户没有任何可用 Embedding 模型时仍会退化为旧行为。
- **链接导入的文档不可预览**：`/knowledge/:id/preview` 对 `type=url` 的文档返回 500（没有原始文件）；页面给出提示而不是报错码。
- **跨库移动要求文档处于 `completed`**：上游 `POST /knowledge/move` 会拒绝 `draft` / `processing` / `failed` 的文档（返回 400，插件原样透出原因）；请等解析完成后再移动。
- **检索 / 问答依赖部署侧模型后端**：`POST /knowledge-search`（混合检索）会调用部署配置的 rerank / embedding 模型，`/knowledge-chat` 会调用问答模型；这些后端不可达时检索会超时或 500，属于部署侧问题。`POST /knowledge-search` 在不传 `knowledge_base_ids` 时返回 400，所以官方 `weknora_search` 工具需要把 `WEKNORA_KNOWLEDGE_BASE_IDS` 配成可检索的知识库范围。
- **问答型 / Wiki 型知识库只读**：页面不提供上传，文档列表按知识库类型提示；FAQ 与 Wiki 的专属管理仍在部署后台。
- **目录没有独立创建接口**：`新建文件夹` 会打开上传窗口，把上传目标目录设为该路径；目录随文档路径自动出现。空目录不存在。
- **预览类型**：文本类（`text/*`、JSON、XML、Markdown）显示解析文本；图片用 `<img>`、PDF 用 `<iframe>`；Word（.docx / .doc）经 DSH 自带 officeKit（LibreOffice）转成 PDF 后用 `<iframe>` 预览（`/preview/pdf?id=`）；其余 Office 等二进制类型只能下载。
- **在线文档 / 多人协作 / 分享 / 容量配额 / 连接器**：WeKnora 没有对应接口，未实现。
- **访问时间与收藏是单机状态**：不跨设备同步，也不写回 WeKnora。
- **「与我共享」** 是团队知识库（非本人创建且当前凭据可见）中的文档，不等同于 WeKnora 的共享授权模型。
- **改 Host 代码要重启 DSH**；只改 `lib/client.js` 刷新页面即可。

## 六、验证边界

已实测（2026-12-17）：

- 离线冒烟测试 7 个用例全部通过：工具注册、目录树/预览类型、overview/documents/search/team-documents、最近与收藏持久化、知识库与文档全生命周期、`/auth/me` 失败回退、客户端包加载与首屏渲染；新增覆盖「新建知识库自动带默认嵌入模型」与「链接导入文档预览友好提示」。
- 独立 DSH 0.2.2-rc.5 `web` profile + mock WeKnora 的浏览器流程：侧栏入口、最近列表、预览抽屉、收藏、我的资料/团队资料、知识库详情、目录过滤、新建知识库、上传文件、粘贴文字、搜索、重命名、移动到、新建文件夹、删除文档/知识库；无页面报错。
- 真实 WeKnora 0.9.1（`http://192.168.1.10:8080`，租户 10000，全权限 API Key）的宿主路由联调 `test/real-smoke.mjs`：45/45 通过（2 项按环境 SKIP）。覆盖 overview `/auth/me` 与 mine 归类、真实文档列表与字段映射（`parse_status` / `folder_path`）、Markdown 文本预览与二进制下载、URL 文档预览提示、真实关键词搜索、最近按更新时间、临时知识库的新建/改名/置顶/删除、上传文件与同内容重复提示、粘贴文字、添加链接、目录树、移动到目录、目录改名、重新解析、删除文档（等待异步删除完成）、本地最近/收藏状态；结束时清理全部临时知识库。
- 真实部署 + 独立 DSH `web` profile 的浏览器流程（Playwright）：侧栏进入资料库、最近页真实数据、我的资料 4 个真实知识库、打开「我的知识库」列出 11 篇文档、预览真实 Markdown（`替换ubuntu国内源.md`）、新建知识库、上传文件、重命名文档、移动到目录、新建文件夹带入上传目录、删除文档（无幽灵行）、删除知识库、搜索真实资料（「知识」2 个结果）；无页面报错、无 `ok:false` 响应。
- 真实部署上的官方 Agent 工具：`weknora_list_knowledge_bases`（4 个库）、`weknora_read_document`（真实分块重组）通过；`weknora_search` / `weknora_ask` 受部署侧模型后端不可达影响未通过（见下）。

未验证 / 受部署环境阻断：

- 真实部署上的解析 → 检索链路：新建库里的文档能进入 `processing`，但部署配置的 embedding/rerank/chat 端点（`192.168.1.102:8003`、`:8326`、`:8000`）在联调时 TCP 不可达，文档长期停在 `processing`，因此「新文档被检索到」「跨库移动完成后目标库可见」「`weknora_search` / `weknora_ask` 返回结果」都未能验证；这是部署侧问题，模型后端恢复后可用 `test/real-smoke.mjs` 复测。
- 部署侧 `POST /knowledge-search` 在全选 4 个知识库时返回 ParadeDB `Unsupported query shape`（500），单库可通但受 rerank 超时拖到约 27 秒；与插件无关，建议反馈给部署维护者。
- 团队资料（「与我共享」）在真实部署上为空（当前用户是唯一创建者），未用第二个账号验证非本人知识库的归类。
- 大文档预览（>20 万字符文本、>20 MB 文件）与单库 >1000 篇文档的分页边界只在 mock 上按代码路径检查，未用真实数据压测。
- 多租户（`tenantId` 平台级 Key）与知识库受限 Key 的行为。
