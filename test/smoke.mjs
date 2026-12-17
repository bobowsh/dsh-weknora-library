import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { apply, name, inject } from '../index.js'
import { resolveConfig } from '../dist/config.js'
import { createLibraryHost, normalizeFolder, folderNodesOf, previewKindOf } from '../lib/host.js'
import { startMockLibrary } from './mock-library.mjs'

async function startHost(mock, statePath, options = {}) {
  const resolved = resolveConfig({ baseUrl: mock.url, apiKey: 'test-key', tenantId: '10000' })
  const host = createLibraryHost(resolved, { statePath, cacheTtlMs: 0, ...options })
  const server = createServer((req, res) => { host.handle(req, res) })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`
  const get = async (p, init) => {
    const res = await fetch(`${base}/api/weknora-library${p}`, init)
    const ct = res.headers.get('content-type') ?? ''
    return ct.includes('application/json') ? res.json() : { status: res.status, ct, buffer: Buffer.from(await res.arrayBuffer()) }
  }
  return { host, get, base, close: () => new Promise((r) => server.close(r)) }
}

test('apply registers the four official tools, three write tools and the library route', () => {
  const tools = []
  const routes = []
  const ctx = {
    tools: { register: (def) => { tools.push(def.name); return () => {} } },
    webServer: { register: (route) => { routes.push(route); return () => {} } },
    effect: (fn) => { fn(); },
    logger: { info() {}, warn() {} },
  }
  apply(ctx, { baseUrl: 'http://127.0.0.1:9/api/v1', toolPrefix: 'weknora' })
  assert.equal(name, 'weknora-library')
  assert.deepEqual(inject, ['tools', 'webServer'])
  assert.deepEqual(tools, [
    'weknora_list_knowledge_bases',
    'weknora_search',
    'weknora_read_document',
    'weknora_ask',
    'weknora_ingest_document',
    'weknora_ingest_url',
    'weknora_ingest_text',
  ])
  assert.equal(routes.length, 1)
  assert.equal(routes[0].kind, 'prefix')
  assert.equal(routes[0].path, '/api/weknora-library')
})

test('pure helpers: folder normalisation, folder tree, preview kind', () => {
  assert.equal(normalizeFolder(' a/b/ '), 'a/b')
  assert.equal(normalizeFolder(''), '')
  assert.throws(() => normalizeFolder('../x'), /relative path/)
  const nodes = folderNodesOf([
    { folderPath: '指南' },
    { folderPath: '指南/进阶' },
    { folderPath: '指南/进阶' },
    { folderPath: '指南' },
    { folderPath: '' },
  ])
  assert.deepEqual(nodes.map((n) => [n.path, n.direct, n.total]), [['指南', 2, 4], ['指南/进阶', 2, 2]])
  assert.equal(previewKindOf('text/markdown; charset=utf-8'), 'text')
  assert.equal(previewKindOf('image/png'), 'image')
  assert.equal(previewKindOf('application/pdf'), 'pdf')
  assert.equal(previewKindOf('application/octet-stream', 'notes.md'), 'text')
  assert.equal(previewKindOf('application/vnd.openxmlformats-officedocument.wordprocessingml.document'), 'docx')
  assert.equal(previewKindOf('application/octet-stream', 'report.docx'), 'docx')
})

test('host routes: overview, documents, search, preview and team documents', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wkl-'))
  const mock = await startMockLibrary({ apiKey: 'test-key', tenantId: '10000' })
  const h = await startHost(mock, path.join(dir, 'state.json'))
  try {
    const overview = await h.get('/overview')
    assert.equal(overview.ok, true)
    assert.equal(overview.bases.length, 2)
    assert.equal(overview.me.username, 'alice')
    assert.equal(overview.bases.find((b) => b.id === 'kb-product').mine, true)
    assert.equal(overview.bases.find((b) => b.id === 'kb-ops').mine, false)
    assert.equal(overview.consoleUrl, mock.url.replace('/api/v1', ''))

    const docs = await h.get('/documents?kb=kb-product')
    assert.equal(docs.ok, true)
    assert.equal(docs.documents.length, 2)
    assert.deepEqual(docs.folders.map((f) => f.path), ['指南', '指南/进阶'])
    assert.equal(docs.documents[0].kbName, '产品文档')
    // The list needs the parse status to show 解析中 / 已解析 / 解析失败.
    assert.equal(docs.documents[0].parseStatus, 'completed')

    const team = await h.get('/team-documents')
    assert.equal(team.ok, true)
    assert.deepEqual(team.items.map((i) => i.document.id), ['doc-3'])

    const search = await h.get('/search?q=部署')
    assert.equal(search.ok, true)
    assert.deepEqual(search.items.map((i) => i.document.id), ['doc-3'])

    const preview = await h.get('/preview?id=doc-1')
    assert.equal(preview.ok, true)
    assert.equal(preview.kind, 'text')
    assert.match(preview.text, /混合检索说明/)

    const raw = await h.get('/preview/raw?id=doc-2')
    assert.equal(raw.ct, 'image/png')

    const download = await fetch(`${h.base}/api/weknora-library/download?id=doc-1&name=%E6%A3%80%E7%B4%A2%E6%B5%81%E7%A8%8B.md`)
    assert.equal(download.status, 200)
    assert.match(download.headers.get('content-disposition') ?? '', /attachment/)
  } finally {
    await h.close()
    await mock.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('host routes: recents and favourites persist to the state file', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wkl-'))
  const statePath = path.join(dir, 'state.json')
  const mock = await startMockLibrary({ apiKey: 'test-key', tenantId: '10000' })
  const h = await startHost(mock, statePath)
  try {
    const first = await h.get('/recent')
    assert.equal(first.ok, true)
    assert.equal(first.source, 'updated')
    assert.deepEqual(first.items.map((i) => i.document.id), ['doc-3', 'doc-2', 'doc-1'])

    const visit = await h.get('/state', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'visit', id: 'doc-1', kbId: 'kb-product' }),
    })
    assert.equal(visit.ok, true)
    assert.equal(visit.state.recents[0].id, 'doc-1')
    assert.ok(existsSync(statePath))

    const recent = await h.get('/recent')
    assert.equal(recent.source, 'visits')
    assert.deepEqual(recent.items.map((i) => i.document.id), ['doc-1'])
    assert.equal(recent.items[0].document.kbName, '产品文档')

    const fav = await h.get('/state', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'favorite', id: 'doc-3', kbId: 'kb-ops' }),
    })
    assert.equal(fav.state.favorites.length, 1)
    const favorites = await h.get('/favorites')
    assert.deepEqual(favorites.items.map((i) => i.document.id), ['doc-3'])

    const unfav = await h.get('/state', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'unfavorite', id: 'doc-3' }),
    })
    assert.equal(unfav.state.favorites.length, 0)
    assert.equal(JSON.parse(readFileSync(statePath, 'utf8')).recents.length, 1)
  } finally {
    await h.close()
    await mock.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('host routes: create/rename/delete knowledge base, pin, upload and document lifecycle', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wkl-'))
  const mock = await startMockLibrary({ apiKey: 'test-key', tenantId: '10000' })
  const h = await startHost(mock, path.join(dir, 'state.json'))
  const post = (p, body) => h.get(p, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const patch = (p, body) => h.get(p, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  try {
    const created = await post('/kb', { name: '新资料库', description: '说明' })
    assert.equal(created.ok, true)
    assert.equal(created.kb.name, '新资料库')
    // WeKnora 0.9.x rejects a KB without an embedding model at parse time.
    assert.equal(created.embeddingModelId, 'model-emb-default')
    assert.equal(created.kb.embeddingModelId, undefined)
    const createReq = mock.requests.find((r) => r.method === 'POST' && r.path === '/api/v1/knowledge-bases')
    assert.equal(createReq.body.embedding_model_id, 'model-emb-default')
    const kbId = created.kb.id

    const renamedKb = await patch('/kb', { id: kbId, name: '改名后' })
    assert.equal(renamedKb.kb.name, '改名后')

    const pinned = await post('/kb/pin', { id: kbId })
    assert.equal(pinned.ok, true)
    assert.equal(pinned.kb.isPinned, true)

    const upload = await h.get(`/upload?kb=${encodeURIComponent(kbId)}&name=${encodeURIComponent('笔记.md')}&folder=${encodeURIComponent('目录/子目录')}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: Buffer.from('# hello'),
    })
    assert.equal(upload.ok, true)
    const docId = upload.knowledgeId

    const docs = await h.get(`/documents?kb=${encodeURIComponent(kbId)}`)
    assert.equal(docs.documents.length, 1)
    assert.equal(docs.documents[0].folderPath, '目录/子目录')
    assert.deepEqual(docs.folders.map((f) => [f.path, f.total]), [['目录', 1], ['目录/子目录', 1]])

    const renamedDoc = await patch('/document', { id: docId, kbId, title: '新标题' })
    assert.equal(renamedDoc.document.title, '新标题')

    const moved = await post('/document/move', { kb: kbId, ids: [docId], folder: '另一个目录' })
    assert.equal(moved.ok, true)
    assert.equal(moved.moved, 1)

    const folderRenamed = await post('/folder/rename', { kb: kbId, from: '另一个目录', to: '归档' })
    assert.equal(folderRenamed.ok, true)

    const reparsed = await post('/document/reparse', { id: docId, kbId })
    assert.equal(reparsed.ok, true)
    const afterReparse = await h.get(`/documents?kb=${encodeURIComponent(kbId)}`)
    assert.equal(afterReparse.documents.find((d) => d.id === docId).parseStatus, 'pending')

    const text = await post('/ingest/text', { kb: kbId, title: '手写笔记', content: '# 内容' })
    assert.equal(text.ok, true)
    const url = await post('/ingest/url', { kb: kbId, url: 'https://example.com/a' })
    assert.equal(url.ok, true)
    // URL-imported documents have no stored file: preview returns a friendly error, not HTTP 500.
    const urlPreview = await h.get(`/preview?id=${encodeURIComponent(url.knowledgeId)}`)
    assert.equal(urlPreview.ok, false)
    assert.match(urlPreview.error, /链接导入/)
    const badUrl = await post('/ingest/url', { kb: kbId, url: 'ftp://example.com' })
    assert.equal(badUrl.ok, false)

    const deletedDoc = await h.get(`/document?id=${encodeURIComponent(docId)}&kb=${encodeURIComponent(kbId)}`, { method: 'DELETE' })
    assert.equal(deletedDoc.ok, true)

    const badUpload = await h.get(`/upload?kb=${encodeURIComponent(kbId)}&name=x.md&folder=${encodeURIComponent('../escape')}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: Buffer.from('x'),
    })
    assert.equal(badUpload.ok, false)

    const deletedKb = await h.get(`/kb?id=${encodeURIComponent(kbId)}`, { method: 'DELETE' })
    assert.equal(deletedKb.ok, true)
  } finally {
    await h.close()
    await mock.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('client bundle loads and registers the sidebar entry and main panel', () => {
  const code = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  let definition
  const fakeWindow = { __ModuleLoader__: { load(d) { definition = d } } }
  new Function('window', code)(fakeWindow)
  assert.equal(definition.id, 'dsh-weknora-library')
  const reactStub = {
    createElement: (...args) => ({ args }),
    useState: (initial) => [initial, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef: (value) => ({ current: value }),
  }
  const exports = definition.factory((id) => {
    if (id === 'react') return reactStub
    throw new Error(`unexpected require: ${id}`)
  })
  assert.equal(typeof exports.apply, 'function')
  assert.deepEqual(exports.inject, ['slots', 'locale'])
  const registered = []
  const locales = []
  const ctx = {
    effect: (fn) => { fn() },
    locale: {
      register: (ns, dicts) => { locales.push([ns, dicts]); return () => {} },
      bind: () => (key) => `t:${key}`,
    },
    slots: {
      inject: (_key, fn) => fn(),
      register: (options, component) => { registered.push({ options, component }); return () => {} },
    },
  }
  exports.apply(ctx)
  assert.equal(locales.length, 1)
  assert.equal(locales[0][0], 'weknora-library-view')
  // Parse status labels cover every state the document list shows.
  const internals = exports.__internals
  assert.equal(internals.parseStatusLabel('completed'), '已解析')
  assert.equal(internals.parseStatusLabel('processing'), '解析中')
  assert.equal(internals.parseStatusLabel('parsing'), '解析中')
  assert.equal(internals.parseStatusLabel('pending'), '解析中')
  assert.equal(internals.parseStatusLabel('failed'), '解析失败')
  assert.equal(internals.parseStatusLabel(''), '—')
  assert.equal(internals.parseStatusKind('processing'), 'pending')
  assert.equal(internals.isParsePending('processing'), true)
  assert.equal(internals.isParsePending('completed'), false)
  const sidebar = registered.find((r) => r.options.name === 'sidebar.panellist')
  const main = registered.find((r) => r.options.name === 'main')
  assert.ok(sidebar)
  assert.ok(main)
  assert.equal(sidebar.options.id, 'weknora-library-view')
  assert.equal(sidebar.options.label(), 't:panel')
  assert.equal(main.options.key, 'weknora-library-view')
  // Render the page once against the hook stubs: catches TDZ / reference errors.
  const tree = main.component({})
  assert.ok(tree && Array.isArray(tree.args))
  assert.equal(tree.args[0], 'div')
})

test('host routes: Word (.docx) preview goes through the DSH officeKit converter', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wkl-'))
  const mock = await startMockLibrary({ apiKey: 'test-key', tenantId: '10000' })
  mock.state.docs.push({
    id: 'doc-docx', knowledge_base_id: 'kb-product', title: '合同.docx', file_name: '合同.docx',
    file_type: 'docx', file_size: 4096, folder_path: '', parse_status: 'completed',
    enable_status: 'enabled', description: '', source: '', channel: 'web', type: 'file',
    created_at: '2026-01-13T00:00:00Z', updated_at: '2026-03-04T00:00:00Z', _body: 'DOCXBYTES',
  })
  const calls = []
  const officeKit = {
    async convert(request) {
      calls.push(request)
      return { pdf: new Uint8Array([0x25, 0x50, 0x44, 0x46]) }
    },
  }
  const h = await startHost(mock, path.join(dir, 'state.json'), { officeKit: () => officeKit })
  try {
    const preview = await h.get('/preview?id=doc-docx')
    assert.equal(preview.ok, true)
    assert.equal(preview.kind, 'docx')
    assert.equal(preview.pdfPreview, true)

    const res = await fetch(`${h.base}/api/weknora-library/preview/pdf?id=doc-docx`)
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type') ?? '', /application\/pdf/)
    assert.equal(Buffer.from(await res.arrayBuffer())[0], 0x25)

    assert.equal(calls.length, 1)
    assert.equal(calls[0].extension, 'docx')
    assert.equal(calls[0].priority, 'foreground')
    const read = await calls[0].source.read(new AbortController().signal, 1024 * 1024)
    assert.equal(Buffer.from(read.bytes).toString('utf8'), 'DOCXBYTES')
    assert.equal(read.version, calls[0].source.version)

    // A non-Word document is refused by the PDF route.
    const notWord = await h.get('/preview/pdf?id=doc-1')
    assert.equal(notWord.ok, false)
  } finally {
    await h.close()
    await mock.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('host routes: Word preview degrades when no officeKit is mounted', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wkl-'))
  const mock = await startMockLibrary({ apiKey: 'test-key', tenantId: '10000' })
  mock.state.docs.push({
    id: 'doc-docx', knowledge_base_id: 'kb-product', title: '合同.docx', file_name: '合同.docx',
    file_type: 'docx', file_size: 4096, folder_path: '', parse_status: 'completed',
    enable_status: 'enabled', description: '', source: '', channel: 'web', type: 'file',
    created_at: '2026-01-13T00:00:00Z', updated_at: '2026-03-04T00:00:00Z', _body: 'DOCXBYTES',
  })
  const h = await startHost(mock, path.join(dir, 'state.json'))
  try {
    const preview = await h.get('/preview?id=doc-docx')
    assert.equal(preview.kind, 'docx')
    assert.equal(preview.pdfPreview, false)
    const pdf = await h.get('/preview/pdf?id=doc-docx')
    assert.equal(pdf.ok, false)
    assert.match(pdf.error, /officeKit/)
  } finally {
    await h.close()
    await mock.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('host routes: overview falls back to all-mine when /auth/me is unavailable', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wkl-'))
  const mock = await startMockLibrary({ apiKey: 'test-key', tenantId: '10000', meFails: true })
  const h = await startHost(mock, path.join(dir, 'state.json'))
  try {
    const overview = await h.get('/overview')
    assert.equal(overview.ok, true)
    assert.equal(overview.me, null)
    assert.equal(overview.bases.every((b) => b.mine === true), true)
    const team = await h.get('/team-documents')
    assert.deepEqual(team.items, [])
  } finally {
    await h.close()
    await mock.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
