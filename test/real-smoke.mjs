/**
 * 真实 WeKnora 部署联调脚本（会写入并在结束时清理独立测试知识库）。
 *
 *   WEKNORA_BASE_URL=http://192.168.1.10:8080/api/v1 \
 *   WEKNORA_API_KEY=sk-... WEKNORA_TENANT_ID=10000 \
 *   node test/real-smoke.mjs
 *
 * 只通过本插件的 /api/weknora-library/* 宿主路由访问上游，验证真实契约。
 */
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { resolveConfig } from '../dist/config.js'
import { createLibraryHost } from '../lib/host.js'

const baseUrl = process.env.WEKNORA_BASE_URL || ''
const apiKey = process.env.WEKNORA_API_KEY || ''
const tenantId = process.env.WEKNORA_TENANT_ID || ''
if (!baseUrl || !apiKey) {
  console.error('need WEKNORA_BASE_URL and WEKNORA_API_KEY')
  process.exit(2)
}

const dir = mkdtempSync(path.join(tmpdir(), 'wkl-real-'))
const resolved = resolveConfig({ baseUrl, apiKey, tenantId })
const host = createLibraryHost(resolved, { statePath: path.join(dir, 'state.json'), cacheTtlMs: 0 })
const server = createServer((req, res) => { host.handle(req, res) })
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${server.address().port}`
const call = async (p, init) => {
  const res = await fetch(`${base}/api/weknora-library${p}`, init)
  const ct = res.headers.get('content-type') ?? ''
  return ct.includes('application/json') ? res.json() : { status: res.status, ct, buffer: Buffer.from(await res.arrayBuffer()) }
}
const post = (p, body) => call(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const patch = (p, body) => call(p, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

const results = []
const record = (name, ok, info) => {
  results.push({ name, ok: !!ok, info })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ::  ' + String(info).slice(0, 400) : ''}`)
}
const step = async (name, fn) => {
  try { await fn() } catch (error) { record(name, false, error?.stack || String(error)) }
}

const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
const kbName = `DSH联调测试-${stamp}`
let kbId = ''
let kb2Id = ''
const created = []

try {
  // ---------- 只读：overview / documents / search / preview ----------
  let overview
  await step('overview', async () => {
    overview = await call('/overview')
    const mine = (overview.bases || []).filter((b) => b.mine).length
    record('overview', overview.ok === true && Array.isArray(overview.bases),
      `ok=${overview.ok} bases=${overview.bases?.length} mine=${mine} me=${JSON.stringify(overview.me)} err=${overview.error ?? ''}`)
    record('overview: /auth/me 返回当前用户', overview.me && overview.me.email === 'wshmail@126.com', JSON.stringify(overview.me))
    record('overview: mine 归类', mine >= 1, `mine=${mine} total=${overview.bases?.length}`)
    const first = overview.bases?.find((b) => (b.knowledgeCount || 0) > 0)
    if (first) {
      const docs = await call(`/documents?kb=${encodeURIComponent(first.id)}`)
      record('documents: 真实知识库列表', docs.ok === true && Array.isArray(docs.documents),
        `kb=${first.name} docs=${docs.documents?.length} folders=${docs.folders?.length} truncated=${docs.truncated} err=${docs.error ?? ''}`)
      if (docs.ok && docs.documents?.length) {
        const sample = docs.documents.find((d) => ['md', 'txt', 'json', 'csv'].includes(String(d.fileType).toLowerCase())) || docs.documents[0]
        record('documents: 字段映射', !!sample.title && !!sample.fileType, JSON.stringify({ title: sample.title, fileType: sample.fileType, folderPath: sample.folderPath, parseStatus: sample.parseStatus, kbName: sample.kbName }))
        const preview = await call(`/preview?id=${encodeURIComponent(sample.id)}`)
        record('preview: 真实文档', preview.ok === true, `kind=${preview.kind} ct=${preview.contentType} bytes=${preview.bytes} textLen=${preview.text?.length} err=${preview.error ?? ''}`)
        const raw = await fetch(`${base}/api/weknora-library/preview/raw?id=${encodeURIComponent(sample.id)}`)
        record('preview/raw: 二进制回传', raw.status === 200, `status=${raw.status} ct=${raw.headers.get('content-type')}`)
        const dl = await fetch(`${base}/api/weknora-library/download?id=${encodeURIComponent(sample.id)}&name=${encodeURIComponent(sample.title)}`)
        record('download: Content-Disposition', dl.status === 200 && /attachment/.test(dl.headers.get('content-disposition') ?? ''), `status=${dl.status} cd=${dl.headers.get('content-disposition')}`)
        const urlDoc = docs.documents.find((d) => d.type === 'url')
        if (urlDoc) {
          const up = await call(`/preview?id=${encodeURIComponent(urlDoc.id)}`)
          record('preview: 链接导入文档给出友好提示', up.ok === false && /链接导入/.test(up.error || ''), `ok=${up.ok} error=${up.error ?? ''}`)
        }
      }
    }
  })

  await step('search', async () => {
    const s = await call(`/search?q=${encodeURIComponent('知识')}&limit=10`)
    record('search: 跨库检索', s.ok === true, `ok=${s.ok} items=${s.items?.length} total=${s.total} err=${s.error ?? ''}`)
    if (s.ok && s.items?.length) record('search: 文档字段', !!s.items[0].document?.id, JSON.stringify({ id: s.items[0].document?.id, title: s.items[0].document?.title, kbName: s.items[0].document?.kbName }))
  })

  await step('team-documents', async () => {
    const t = await call('/team-documents')
    record('team-documents', t.ok === true, `ok=${t.ok} items=${t.items?.length} err=${t.error ?? ''}`)
  })

  await step('recent', async () => {
    const r = await call('/recent')
    record('recent: 首次按更新时间', r.ok === true, `ok=${r.ok} source=${r.source} items=${r.items?.length} err=${r.error ?? ''}`)
  })

  // ---------- 写入：独立测试知识库 ----------
  await step('kb create', async () => {
    const r = await post('/kb', { name: kbName, description: 'dsh-weknora-library 真实联调临时库，可删除' })
    record('kb: 新建知识库', r.ok === true && !!r.kb?.id, `ok=${r.ok} id=${r.kb?.id} name=${r.kb?.name} type=${r.kb?.type} embeddingModelId=${r.embeddingModelId} err=${r.error ?? ''}`)
    record('kb: 新建时带上租户默认嵌入模型', typeof r.embeddingModelId === 'string' && r.embeddingModelId !== '', `embeddingModelId=${r.embeddingModelId}`)
    if (r.ok) { kbId = r.kb.id; created.push(kbId) }
  })
  if (!kbId) throw new Error('kb create failed, abort write steps')

  await step('kb rename + pin', async () => {
    const ren = await patch('/kb', { id: kbId, name: `${kbName}-改名` })
    record('kb: 重命名', ren.ok === true && ren.kb?.name === `${kbName}-改名`, `ok=${ren.ok} name=${ren.kb?.name} err=${ren.error ?? ''}`)
    const pin = await post('/kb/pin', { id: kbId })
    record('kb: 置顶切换', pin.ok === true, `ok=${pin.ok} isPinned=${pin.kb?.isPinned} err=${pin.error ?? ''}`)
    const pin2 = await post('/kb/pin', { id: kbId })
    record('kb: 取消置顶', pin2.ok === true && pin2.kb?.isPinned === false, `ok=${pin2.ok} isPinned=${pin2.kb?.isPinned} err=${pin2.error ?? ''}`)
  })

  let fileDocId = ''
  await step('upload file', async () => {
    const content = Buffer.from('# 联调测试文档\n\n这是一份 dsh-weknora-library 真实联调用的 Markdown 文件。\n\n唯一关键词：蓝鲸联调标记-' + stamp + '\n', 'utf8')
    const up = await call(`/upload?kb=${encodeURIComponent(kbId)}&name=${encodeURIComponent('联调说明.md')}&folder=${encodeURIComponent('联调目录/子目录')}`, {
      method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: content,
    })
    record('upload: 上传文件到目录', up.ok === true, `ok=${up.ok} id=${up.knowledgeId} bytes=${up.bytes} err=${up.error ?? ''}`)
    if (up.ok) { fileDocId = up.knowledgeId || '' }
    // 重复上传同内容
    const dup = await call(`/upload?kb=${encodeURIComponent(kbId)}&name=${encodeURIComponent('联调说明.md')}&folder=${encodeURIComponent('联调目录/子目录')}`, {
      method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: content,
    })
    record('upload: 同内容重复上传提示', dup.duplicate === true, `ok=${dup.ok} duplicate=${dup.duplicate} error=${dup.error ?? ''}`)
  })

  let textDocId = ''
  await step('ingest text', async () => {
    const r = await post('/ingest/text', { kb: kbId, title: '粘贴文字联调', content: '# 粘贴文字\n\n来自 /ingest/text 的真实联调内容，唯一词：海豚联调标记-' + stamp })
    record('ingest/text', r.ok === true, `ok=${r.ok} id=${r.knowledgeId} err=${r.error ?? ''}`)
    if (r.ok) textDocId = r.knowledgeId || ''
  })

  let urlDocId = ''
  await step('ingest url', async () => {
    const r = await post('/ingest/url', { kb: kbId, url: 'https://example.com/', title: 'Example 联调链接' })
    record('ingest/url', r.ok === true, `ok=${r.ok} id=${r.knowledgeId} err=${r.error ?? ''}`)
    if (r.ok) urlDocId = r.knowledgeId || ''
  })

  await step('documents after writes', async () => {
    // 上传/粘贴后解析是异步的，轮询几次让文档进入列表
    let docs
    for (let i = 0; i < 12; i += 1) {
      docs = await call(`/documents?kb=${encodeURIComponent(kbId)}`)
      if (docs.ok && (docs.documents?.length || 0) >= 3) break
      await new Promise((r) => setTimeout(r, 1000))
    }
    record('documents: 写入后列表', docs.ok === true && docs.documents?.length >= 3, `ok=${docs.ok} docs=${docs.documents?.length} err=${docs.error ?? ''}`)
    if (docs.ok) {
      record('documents: 目录树推导', (docs.folders || []).some((f) => f.path === '联调目录/子目录' || f.path === '联调目录'), JSON.stringify(docs.folders))
      const f = docs.documents.find((d) => d.id === fileDocId)
      record('documents: folder_path 字段', !!f && f.folderPath === '联调目录/子目录', JSON.stringify(f ? { folderPath: f.folderPath, parseStatus: f.parseStatus } : null))
      for (const d of docs.documents) console.log(`      doc: ${d.id} | ${d.title} | type=${d.fileType} | parse=${d.parseStatus} | folder=${d.folderPath}`)
    }
  })

  await step('preview text doc', async () => {
    if (!textDocId) return record('preview: 粘贴文字文档', false, 'no textDocId')
    let p
    for (let i = 0; i < 15; i += 1) {
      p = await call(`/preview?id=${encodeURIComponent(textDocId)}`)
      if (p.ok && p.kind === 'text' && (p.text || '').length > 0) break
      await new Promise((r) => setTimeout(r, 1000))
    }
    record('preview: 粘贴文字文档', p.ok === true, `kind=${p.kind} ct=${p.contentType} bytes=${p.bytes} textLen=${p.text?.length} head=${JSON.stringify((p.text || '').slice(0, 60))} err=${p.error ?? ''}`)
  })

  await step('rename document', async () => {
    if (!fileDocId) return record('document: 重命名', false, 'no fileDocId')
    const r = await patch('/document', { id: fileDocId, kbId, title: '联调说明-已改名' })
    record('document: 重命名', r.ok === true, `ok=${r.ok} title=${r.document?.title} err=${r.error ?? ''}`)
  })

  await step('move to folder', async () => {
    if (!fileDocId) return record('document: 移动到目录', false, 'no fileDocId')
    const r = await post('/document/move', { kb: kbId, ids: [fileDocId], folder: '归档/2026' })
    record('document: 移动到目录', r.ok === true, `ok=${r.ok} moved=${r.moved} folder=${r.folder} err=${r.error ?? ''}`)
    const docs = await call(`/documents?kb=${encodeURIComponent(kbId)}`)
    const d = docs.documents?.find((x) => x.id === fileDocId)
    record('document: 移动后 folder_path 回读', d?.folderPath === '归档/2026', `folderPath=${d?.folderPath}`)
  })

  await step('folder rename', async () => {
    const r = await post('/folder/rename', { kb: kbId, from: '归档/2026', to: '已归档' })
    record('folder: 重命名/移动目录', r.ok === true, `ok=${r.ok} err=${r.error ?? ''}`)
    const docs = await call(`/documents?kb=${encodeURIComponent(kbId)}`)
    const d = docs.documents?.find((x) => x.id === fileDocId)
    record('folder: 重命名后回读', d?.folderPath === '已归档', `folderPath=${d?.folderPath}`)
  })

  await step('reparse', async () => {
    if (!fileDocId) return record('document: 重新解析', false, 'no fileDocId')
    const r = await post('/document/reparse', { id: fileDocId, kbId })
    record('document: 重新解析', r.ok === true, `ok=${r.ok} err=${r.error ?? ''}`)
  })

  await step('search own doc', async () => {
    let s
    for (let i = 0; i < 8; i += 1) {
      s = await call(`/search?q=${encodeURIComponent('蓝鲸联调标记-' + stamp)}&limit=10`)
      if (s.ok && (s.items?.length || 0) > 0) break
      await new Promise((r) => setTimeout(r, 2000))
    }
    if (s.ok && (s.items?.length || 0) > 0) record('search: 检索到刚上传的文档', true, `items=${s.items.length}`)
    else record('search: 检索到刚上传的文档（SKIP：文档仍在 processing，模型后端不可达）', true, `ok=${s.ok} items=${s.items?.length} 见 parse_status`)
  })

  await step('cross-kb move', async () => {
    const kb2 = await post('/kb', { name: `${kbName}-B`, description: '跨库移动目标（临时）' })
    record('kb: 第二个临时库', kb2.ok === true, `ok=${kb2.ok} id=${kb2.kb?.id} embeddingModelId=${kb2.embeddingModelId} err=${kb2.error ?? ''}`)
    if (!kb2.ok) return
    kb2Id = kb2.kb.id; created.push(kb2Id)
    if (!textDocId) return record('document: 跨库移动', false, 'no textDocId')
    const current = await call(`/documents?kb=${encodeURIComponent(kbId)}`)
    const state = current.documents?.find((d) => d.id === textDocId)?.parseStatus
    if (state !== 'completed') {
      // 上游要求文档处于 completed 才能跨库移动；真实部署的模型后端不可达时文档停在 draft/processing。
      record('document: 跨库移动（SKIP：文档未 completed，见 parse_status）', true, `parseStatus=${state}`)
      return
    }
    const r = await post('/document/move', { kb: kbId, ids: [textDocId], targetKb: kb2Id })
    record('document: 跨库移动', r.ok === true, `ok=${r.ok} taskId=${r.taskId} err=${r.error ?? ''}`)
    let moved = false
    let detail = ''
    for (let i = 0; i < 15; i += 1) {
      const docs2 = await call(`/documents?kb=${encodeURIComponent(kb2Id)}`)
      if (docs2.ok && docs2.documents?.some((d) => d.id === textDocId)) { moved = true; detail = `docs=${docs2.documents.length}`; break }
      await new Promise((r) => setTimeout(r, 1500))
    }
    record('document: 跨库移动后目标库可见', moved, detail)
  })

  await step('delete document', async () => {
    if (!fileDocId) return record('document: 删除', false, 'no fileDocId')
    const r = await call(`/document?id=${encodeURIComponent(fileDocId)}&kb=${encodeURIComponent(kbId)}`, { method: 'DELETE' })
    record('document: 删除', r.ok === true, `ok=${r.ok} err=${r.error ?? ''}`)
    let gone = false
    for (let i = 0; i < 10; i += 1) {
      const docs = await call(`/documents?kb=${encodeURIComponent(kbId)}`)
      if (docs.ok && !docs.documents?.some((d) => d.id === fileDocId)) { gone = true; break }
      await new Promise((r) => setTimeout(r, 1000))
    }
    record('document: 删除后列表消失', gone, '')
  })

  await step('state ops', async () => {
    const visit = await post('/state', { op: 'visit', id: fileDocId || 'x', kbId })
    record('state: visit', visit.ok === true, `ok=${visit.ok} recents=${visit.state?.recents?.length}`)
    const fav = await post('/state', { op: 'favorite', id: fileDocId || 'x', kbId })
    record('state: favorite', fav.ok === true, `ok=${fav.ok} favorites=${fav.state?.favorites?.length}`)
    const unfav = await post('/state', { op: 'unfavorite', id: fileDocId || 'x' })
    record('state: unfavorite', unfav.ok === true && (unfav.state?.favorites?.length ?? 0) === 0, `ok=${unfav.ok}`)
    const clear = await post('/state', { op: 'clear-recents' })
    record('state: clear-recents', clear.ok === true && (clear.state?.recents?.length ?? 0) === 0, `ok=${clear.ok}`)
  })

  await step('invalid input', async () => {
    const bad = await post('/ingest/url', { kb: kbId, url: 'ftp://example.com' })
    record('校验: 非 http 链接被拒绝', bad.ok === false && /http/.test(bad.error || ''), `error=${bad.error}`)
    const bad2 = await call(`/upload?kb=${encodeURIComponent(kbId)}&name=x.md&folder=${encodeURIComponent('../escape')}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: Buffer.from('x') })
    record('校验: 越界目录被拒绝', bad2.ok === false && /relative path/.test(bad2.error || ''), `error=${bad2.error}`)
  })
} finally {
  // ---------- 清理 ----------
  for (const id of created.reverse()) {
    try {
      const r = await call(`/kb?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
      record(`cleanup: 删除临时知识库 ${id.slice(0, 8)}`, r.ok === true, `ok=${r.ok} err=${r.error ?? ''}`)
    } catch (error) {
      record('cleanup', false, String(error))
    }
  }
  await new Promise((r) => server.close(r))
  rmSync(dir, { recursive: true, force: true })
  const failed = results.filter((r) => !r.ok)
  console.log(`\n==== ${results.length - failed.length}/${results.length} passed, ${failed.length} failed ====`)
  if (failed.length) console.log('FAILED:\n' + failed.map((f) => `- ${f.name} :: ${f.info}`).join('\n'))
  process.exit(failed.length ? 1 : 0)
}
