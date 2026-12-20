/**
 * dsh-weknora-library — the Host half of the 资料库 page.
 *
 * The browser half must never hold the API key, so every authenticated call to
 * the WeKnora deployment lives here and is exposed as routes under one prefix:
 *
 *   GET    /api/weknora-library/overview            knowledge bases + current user
 *   GET    /api/weknora-library/documents?kb=       one knowledge base's documents + folders
 *   GET    /api/weknora-library/recent              recently visited documents
 *   GET    /api/weknora-library/favorites           locally favourited documents
 *   GET    /api/weknora-library/team-documents      documents in team-owned knowledge bases
 *   GET    /api/weknora-library/search?q=           document-level search across bases
 *   GET    /api/weknora-library/preview?id=         text preview descriptor
 *   GET    /api/weknora-library/preview/raw?id=     original bytes for <img> / <iframe>
 *   GET    /api/weknora-library/preview/pdf?id=     Word -> PDF via DSH officeKit, for <iframe>
 *   GET    /api/weknora-library/download?id=        original bytes as an attachment
 *   POST   /api/weknora-library/upload?kb=&name=&folder=
 *   POST   /api/weknora-library/kb                  create a knowledge base
 *   PATCH  /api/weknora-library/kb                  rename / re-describe a knowledge base
 *   DELETE /api/weknora-library/kb?id=
 *   POST   /api/weknora-library/kb/pin              toggle pin
 *   PATCH  /api/weknora-library/document            rename a document
 *   DELETE /api/weknora-library/document?id=&kb=
 *   POST   /api/weknora-library/document/move       move documents to a folder or another base
 *   POST   /api/weknora-library/document/reparse
 *   POST   /api/weknora-library/folder/rename       rename / move a folder
 *   POST   /api/weknora-library/ingest/url
 *   POST   /api/weknora-library/ingest/text
 *   GET    /api/weknora-library/state               recents + favourites
 *   POST   /api/weknora-library/state               record visit / toggle favourite
 *
 * "Recent" and "favourite" are per-installation view state (there is no such
 * concept on the WeKnora server), stored as one JSON file under DSH_HOME.
 *
 * This module is called by ../index.js and is not a Cordis plugin itself.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** Every route this half claims lives under this prefix. */
export const ROUTE_PREFIX = '/api/weknora-library'

const DEFAULT_TTL_MS = 30_000
const UPSTREAM_TIMEOUT_MS = 20_000
const UPLOAD_TIMEOUT_MS = 600_000
const MAX_UPLOAD_BYTES = 200 * 1024 * 1024
const MAX_JSON_BYTES = 2 * 1024 * 1024
const PREVIEW_TEXT_LIMIT = 200_000
const PREVIEW_BINARY_LIMIT = 20 * 1024 * 1024
const PREVIEW_TIMEOUT_MS = 60_000
const DOC_PAGE_SIZE = 100
const DOC_PAGE_LIMIT = 10
const STATE_MAX_RECENTS = 200
const STATE_MAX_FAVORITES = 500
const TEAM_LIMIT = 300

/** Raised for a non-2xx upstream reply or a transport failure. */
export class LibraryError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'LibraryError'
    this.status = status
  }
}

function snippet(body, limit = 300) {
  const flat = String(body ?? '').replace(/\s+/g, ' ').trim()
  return flat.length <= limit ? flat : `${flat.slice(0, limit)}…`
}

function errorMessageOf(text) {
  try {
    const parsed = JSON.parse(text)
    if (parsed && typeof parsed === 'object') {
      if (typeof parsed.error === 'string') return parsed.error
      if (parsed.error && typeof parsed.error.message === 'string') return parsed.error.message
      if (typeof parsed.message === 'string') return parsed.message
    }
  } catch {
    // Not JSON — fall through to the raw snippet.
  }
  return snippet(text)
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

function readBinary(req, limit) {
  return new Promise((resolve) => {
    const chunks = []
    let size = 0
    let tooLarge = false
    let done = false
    const finish = (value) => {
      if (done) return
      done = true
      resolve(value)
    }
    req.on('data', (chunk) => {
      if (tooLarge) return
      size += chunk.length
      if (size > limit) {
        tooLarge = true
        chunks.length = 0
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => finish(tooLarge ? undefined : Buffer.concat(chunks)))
    req.on('error', () => finish(undefined))
  })
}

async function readJson(req, limit = MAX_JSON_BYTES) {
  const buffer = await readBinary(req, limit)
  if (buffer === undefined || buffer.length === 0) return {}
  try {
    const parsed = JSON.parse(buffer.toString('utf8'))
    return parsed !== null && typeof parsed === 'object' ? parsed : {}
  } catch {
    return undefined
  }
}

/** Trim and normalise a relative folder path; '' is the base root. */
export function normalizeFolder(raw) {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
  if (cleaned === '') return ''
  const parts = cleaned.split('/').map((part) => part.trim())
  if (parts.some((part) => part === '' || part === '.' || part === '..')) {
    throw new LibraryError('folder must be a relative path without empty, "." or ".." segments', 400)
  }
  return parts.join('/')
}

function normalizeFolderPath(raw) {
  return String(raw ?? '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
}

function textField(value) {
  return typeof value === 'string' ? value : ''
}

function numberField(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function isTruthy(value) {
  return value === true || value === 1 || value === 'true'
}

/** Normalise one `GET /knowledge-bases` row. */
export function toBase(row) {
  if (row === null || typeof row !== 'object') return undefined
  const id = textField(row.id)
  if (id === '') return undefined
  const type = textField(row.type)
  return {
    id,
    name: textField(row.name).trim() || '(未命名知识库)',
    description: textField(row.description).trim(),
    type: type === 'faq' || type === 'wiki' ? type : 'document',
    creatorId: textField(row.creator_id),
    creatorName: textField(row.creator_name),
    isPinned: isTruthy(row.is_pinned),
    pinnedAt: textField(row.pinned_at),
    knowledgeCount: numberField(row.knowledge_count),
    chunkCount: numberField(row.chunk_count),
    processingCount: numberField(row.processing_count),
    isProcessing: isTruthy(row.is_processing),
    createdAt: textField(row.created_at),
    updatedAt: textField(row.updated_at),
  }
}

/** Normalise one knowledge/document row. */
export function toDocument(row, base) {
  if (row === null || typeof row !== 'object') return undefined
  const id = textField(row.id) || textField(row.knowledge_id)
  if (id === '') return undefined
  const kbId = textField(row.knowledge_base_id) || (base && base.id) || ''
  const kbName = (base && base.name) || textField(row.knowledge_base_name)
  const title = textField(row.title).trim()
    || textField(row.file_name).trim()
    || textField(row.knowledge_title).trim()
    || '(未命名文档)'
  const fileName = textField(row.file_name) || title
  return {
    id,
    kbId,
    kbName,
    title,
    fileName,
    fileType: textField(row.file_type),
    fileSize: numberField(row.file_size),
    folderPath: normalizeFolderPath(row.folder_path),
    parseStatus: textField(row.parse_status),
    enableStatus: textField(row.enable_status),
    description: textField(row.description),
    source: textField(row.source),
    channel: textField(row.channel),
    type: textField(row.type),
    createdAt: textField(row.created_at),
    updatedAt: textField(row.updated_at),
  }
}

/** Derive the folder list from the documents' `folder_path` values. */
export function folderNodesOf(documents) {
  const map = new Map()
  for (const doc of documents) {
    const fp = doc.folderPath
    if (!fp) continue
    const parts = fp.split('/')
    let acc = ''
    for (let i = 0; i < parts.length; i += 1) {
      acc = acc === '' ? parts[i] : `${acc}/${parts[i]}`
      if (!map.has(acc)) {
        map.set(acc, {
          path: acc,
          name: parts[i],
          parent: i === 0 ? '' : parts.slice(0, i).join('/'),
          direct: 0,
          total: 0,
        })
      }
    }
    map.get(acc).direct += 1
  }
  for (const node of map.values()) node.total = node.direct
  for (const node of map.values()) {
    let parent = node.parent
    while (parent !== '') {
      const parentNode = map.get(parent)
      if (parentNode === undefined) break
      parentNode.total += node.direct
      parent = parentNode.parent
    }
  }
  return [...map.values()].sort((a, b) => a.path.localeCompare(b.path, 'zh-CN'))
}

export function previewKindOf(contentType, fileName = '') {
  const ct = String(contentType ?? '').toLowerCase()
  const ext = String(fileName).toLowerCase().split('.').pop() ?? ''
  if (ct.startsWith('image/')) return 'image'
  if (ct.includes('pdf')) return 'pdf'
  // Word .docx / .doc: the drawer converts them to PDF with DSH's officeKit.
  if (ct.includes('wordprocessingml') || ct.includes('msword')) return 'docx'
  // Other Office Open XML types carry "xml" in their media type; they are binary.
  if (ct.includes('openxmlformats') || ct.includes('officedocument')
    || ct.includes('excel') || ct.includes('powerpoint')) return 'binary'
  if (ct.startsWith('text/') || ct.includes('json') || ct.includes('xml') || ct.includes('markdown')) return 'text'
  if (ct.startsWith('application/octet-stream') || ct === '') {
    if (['md', 'txt', 'json', 'csv', 'log', 'yaml', 'yml', 'xml', 'html', 'htm'].includes(ext)) return 'text'
    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'].includes(ext)) return 'image'
    if (ext === 'pdf') return 'pdf'
    if (ext === 'docx' || ext === 'doc') return 'docx'
  }
  return 'binary'
}

function defaultStatePath() {
  const home = typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim() !== ''
    ? process.env.DSH_HOME
    : path.join(os.homedir(), '.dsh')
  return path.join(home, 'storages', 'weknora-library-state.json')
}

function normalizeState(raw) {
  const out = { version: 1, recents: [], favorites: [] }
  if (raw === null || typeof raw !== 'object') return out
  const clean = (list, max) => {
    const seen = new Set()
    const result = []
    if (!Array.isArray(list)) return result
    for (const item of list) {
      if (item === null || typeof item !== 'object') continue
      const id = textField(item.id)
      if (id === '' || seen.has(id)) continue
      seen.add(id)
      result.push({ id, kbId: textField(item.kbId), at: textField(item.at) })
      if (result.length >= max) break
    }
    return result
  }
  out.recents = clean(raw.recents, STATE_MAX_RECENTS)
  out.favorites = clean(raw.favorites, STATE_MAX_FAVORITES)
  return out
}

/**
 * Build the Host half's request handler and its in-process state.
 * @param resolved - the row's config as `resolveConfig` normalised it.
 * @param options - `cacheTtlMs`, `statePath`, `logger`.
 */
export function createLibraryHost(resolved, options = {}) {
  const baseUrl = resolved.baseUrl
  const apiKey = resolved.apiKey ?? ''
  const tenantId = resolved.tenantId ?? ''
  const consoleUrl = baseUrl.replace(/\/api\/v\d+\/?$/, '')
  const ttlMs = Number.isFinite(options.cacheTtlMs) && options.cacheTtlMs >= 0
    ? options.cacheTtlMs
    : DEFAULT_TTL_MS
  const statePath = typeof options.statePath === 'string' && options.statePath !== ''
    ? options.statePath
    : defaultStatePath()
  const logger = options.logger

  /** @type {{ items: any[], fetchedAt: number } | undefined} */
  let baseCache
  /** @type {Map<string, { items: any[], folders: any[], fetchedAt: number, truncated: boolean }>} */
  const docCache = new Map()
  /** @type {{ value: any, fetchedAt: number } | undefined} */
  let meCache
  /** @type {{ value: string, fetchedAt: number } | undefined} */
  let embeddingModelCache
  /** @type {{ version: number, recents: any[], favorites: any[] } | undefined} */
  let state

  // #region upstream transport

  function authHeaders(extra = {}) {
    const headers = { accept: 'application/json', ...extra }
    if (apiKey !== '') headers['x-api-key'] = apiKey
    if (tenantId !== '') headers['x-tenant-id'] = tenantId
    return headers
  }

  async function call(method, apiPath, opts = {}) {
    const headers = authHeaders()
    let body
    if (opts.body !== undefined) {
      headers['content-type'] = 'application/json'
      body = JSON.stringify(opts.body)
    }
    let response
    try {
      response = await fetch(`${baseUrl}${apiPath}`, {
        method,
        headers,
        body,
        signal: AbortSignal.timeout(opts.timeoutMs ?? UPSTREAM_TIMEOUT_MS),
      })
    } catch (error) {
      throw new LibraryError(`无法连接知识库服务：${error instanceof Error ? error.message : String(error)}`, 502)
    }
    const text = await response.text()
    if (!response.ok) {
      throw new LibraryError(errorMessageOf(text) || `HTTP ${response.status}`, response.status)
    }
    if (text === '') return {}
    let parsed
    try {
      parsed = JSON.parse(text)
    } catch {
      throw new LibraryError('知识库服务返回了非 JSON 响应', response.status)
    }
    if (parsed && typeof parsed === 'object' && parsed.success === false) {
      throw new LibraryError(errorMessageOf(text) || '知识库服务拒绝了请求', response.status)
    }
    return parsed
  }

  async function fetchRaw(apiPath, timeoutMs = PREVIEW_TIMEOUT_MS) {
    let response
    try {
      response = await fetch(`${baseUrl}${apiPath}`, {
        headers: authHeaders({ accept: '*/*' }),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      throw new LibraryError(`无法连接知识库服务：${error instanceof Error ? error.message : String(error)}`, 502)
    }
    const buffer = Buffer.from(await response.arrayBuffer())
    if (!response.ok) {
      throw new LibraryError(errorMessageOf(buffer.toString('utf8')) || `HTTP ${response.status}`, response.status)
    }
    return {
      contentType: (response.headers.get('content-type') ?? '').trim(),
      disposition: (response.headers.get('content-disposition') ?? '').trim(),
      buffer,
    }
  }

  // #endregion

  // #region listings

  async function listBases(force = false) {
    if (!force && baseCache !== undefined && Date.now() - baseCache.fetchedAt < ttlMs) {
      return { items: baseCache.items, fetchedAt: baseCache.fetchedAt, cached: true }
    }
    const body = await call('GET', '/knowledge-bases')
    const rows = Array.isArray(body?.data) ? body.data : []
    const items = rows.map(toBase).filter(Boolean)
    baseCache = { items, fetchedAt: Date.now() }
    return { items, fetchedAt: baseCache.fetchedAt, cached: false }
  }

  async function currentUser() {
    if (meCache !== undefined && Date.now() - meCache.fetchedAt < ttlMs * 4) return meCache.value
    let value = null
    try {
      const body = await call('GET', '/auth/me', { timeoutMs: 8_000 })
      const user = body?.data?.user
      if (user && typeof user === 'object') {
        value = {
          id: textField(user.id),
          username: textField(user.username),
          nickname: textField(user.nickname) || textField(user.display_name),
          email: textField(user.email),
        }
      }
    } catch {
      value = null
    }
    meCache = { value, fetchedAt: Date.now() }
    return value
  }

  /**
   * The tenant's default embedding model. WeKnora 0.9.x rejects a KB created
   * without one (`embedding model ID cannot be empty`) as soon as a document
   * is parsed, so the new-KB route fills in the tenant default.
   */
  async function defaultEmbeddingModelId() {
    if (embeddingModelCache !== undefined && Date.now() - embeddingModelCache.fetchedAt < ttlMs * 10) {
      return embeddingModelCache.value
    }
    let value = ''
    try {
      const body = await call('GET', '/models', { timeoutMs: 8_000 })
      const rows = Array.isArray(body?.data) ? body.data : []
      const usable = rows.filter((row) => {
        if (row === null || typeof row !== 'object') return false
        if (textField(row.type) !== 'Embedding') return false
        const status = textField(row.status)
        return status === '' || status === 'active'
      })
      const picked = usable.find((row) => isTruthy(row.is_default)) ?? usable[0]
      value = picked ? textField(picked.id) : ''
    } catch {
      value = ''
    }
    embeddingModelCache = { value, fetchedAt: Date.now() }
    return value
  }

  async function loadDocs(kbId, force = false) {
    const cached = docCache.get(kbId)
    if (!force && cached !== undefined && Date.now() - cached.fetchedAt < ttlMs) {
      return { ...cached, cached: true }
    }
    let base
    try {
      base = (await listBases(false)).items.find((item) => item.id === kbId)
    } catch {
      base = undefined
    }
    const documents = []
    let truncated = false
    for (let page = 1; page <= DOC_PAGE_LIMIT; page += 1) {
      const body = await call(
        'GET',
        `/knowledge-bases/${encodeURIComponent(kbId)}/knowledge`
        + `?page=${page}&page_size=${DOC_PAGE_SIZE}&sort_by=updated_at&sort_order=desc`,
      )
      const rows = Array.isArray(body?.data) ? body.data : []
      for (const row of rows) {
        const doc = toDocument(row, base)
        if (doc !== undefined) documents.push(doc)
      }
      const total = Number.isFinite(body?.total) ? body.total : documents.length
      if (rows.length < DOC_PAGE_SIZE || documents.length >= total) {
        truncated = documents.length < total
        break
      }
      if (page === DOC_PAGE_LIMIT) truncated = true
    }
    const entry = {
      items: documents,
      folders: folderNodesOf(documents),
      fetchedAt: Date.now(),
      truncated,
    }
    docCache.set(kbId, entry)
    return { ...entry, cached: false }
  }

  function invalidate(kbId) {
    baseCache = undefined
    if (typeof kbId === 'string' && kbId !== '') docCache.delete(kbId)
    else docCache.clear()
  }

  async function findDocument(id, preferredKbId = '') {
    if (preferredKbId !== '') {
      const loaded = await loadDocs(preferredKbId).catch(() => undefined)
      const hit = loaded?.items.find((doc) => doc.id === id)
      if (hit !== undefined) return hit
    }
    for (const entry of docCache.values()) {
      const hit = entry.items.find((doc) => doc.id === id)
      if (hit !== undefined) return hit
    }
    try {
      const body = await call('GET', `/knowledge/${encodeURIComponent(id)}`)
      const row = body?.data ?? body
      if (row && typeof row === 'object') {
        const kbId = textField(row.knowledge_base_id) || preferredKbId
        const base = (await listBases(false).catch(() => ({ items: [] }))).items.find((b) => b.id === kbId)
        return toDocument(row, base)
      }
    } catch {
      // Deleted or unreachable: the caller drops the entry.
    }
    return undefined
  }

  async function enrich(entries) {
    const result = []
    for (const entry of entries) {
      const doc = await findDocument(entry.id, entry.kbId)
      if (doc !== undefined) result.push({ document: doc, at: entry.at })
    }
    return result
  }

  async function recentItems(limit = 60) {
    const cap = Math.max(1, Math.min(200, Number.isFinite(limit) ? Math.floor(limit) : 60))
    const current = readState()
    if (current.recents.length > 0) {
      const items = (await enrich(current.recents)).slice(0, cap)
      return { items, source: 'visits' }
    }
    // First run: show the most recently updated documents across all bases.
    const bases = (await listBases(false)).items
    const collected = []
    const queue = bases.slice()
    const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
      while (queue.length > 0) {
        const base = queue.shift()
        if (base === undefined) break
        const loaded = await loadDocs(base.id).catch(() => undefined)
        if (loaded === undefined) continue
        for (const doc of loaded.items) collected.push(doc)
      }
    })
    await Promise.all(workers)
    collected.sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)))
    const items = collected.slice(0, cap).map((doc) => ({ document: doc, at: doc.updatedAt || doc.createdAt }))
    return { items, source: 'updated' }
  }

  async function favoriteItems() {
    const current = readState()
    const items = await enrich(current.favorites)
    return { items }
  }

  async function teamDocuments(limit = 100) {
    const data = await overview(false)
    const teamBases = data.bases.filter((base) => base.mine === false)
    const cap = Math.max(1, Math.min(TEAM_LIMIT, Number.isFinite(limit) ? Math.floor(limit) : 100))
    const collected = []
    const queue = teamBases.slice()
    const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
      while (queue.length > 0) {
        const base = queue.shift()
        if (base === undefined) break
        const loaded = await loadDocs(base.id).catch(() => undefined)
        if (loaded === undefined) continue
        for (const doc of loaded.items) collected.push(doc)
      }
    })
    await Promise.all(workers)
    collected.sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)))
    return { items: collected.slice(0, cap).map((doc) => ({ document: doc })), total: collected.length }
  }

  async function searchDocs(query, limit = 30) {
    const q = String(query ?? '').trim()
    if (q === '') return { items: [] }
    const cap = Math.max(1, Math.min(100, Number.isFinite(limit) ? Math.floor(limit) : 30))
    const body = await call('GET', `/knowledge/search?keyword=${encodeURIComponent(q)}&limit=${cap}&offset=0`)
    const bases = (await listBases(false)).items
    const byId = new Map(bases.map((base) => [base.id, base]))
    const rows = Array.isArray(body?.data) ? body.data : []
    const items = rows.map((row) => {
      const kbId = textField(row.knowledge_base_id) || textField(row.kb_id)
      const base = byId.get(kbId)
      const doc = toDocument({ ...row, knowledge_base_id: kbId }, base)
      return doc === undefined ? undefined : { document: doc }
    }).filter(Boolean)
    return { items, total: Number.isFinite(body?.total) ? body.total : items.length }
  }

  async function overview(force = false) {
    const bases = await listBases(force)
    const me = await currentUser()
    const mineIds = new Set()
    for (const base of bases.items) {
      if (me === null) {
        mineIds.add(base.id)
        continue
      }
      const candidates = [me.id, me.username, me.nickname, me.email].filter((v) => v !== '')
      if (candidates.includes(base.creatorId) || candidates.includes(base.creatorName)) mineIds.add(base.id)
    }
    return {
      bases: bases.items.map((base) => ({ ...base, mine: mineIds.has(base.id) })),
      me,
      consoleUrl,
      fetchedAt: bases.fetchedAt,
      cached: bases.cached,
    }
  }

  async function previewOf(knowledgeId) {
    let raw
    try {
      raw = await fetchRaw(`/knowledge/${encodeURIComponent(knowledgeId)}/preview`)
    } catch (error) {
      // URL-imported documents have no stored file; WeKnora answers 500.
      const doc = await findDocument(knowledgeId).catch(() => undefined)
      if (doc?.type === 'url') {
        throw new LibraryError('链接导入的文档没有可预览的原始文件，请在 WeKnora 后台查看其解析内容', 422)
      }
      throw error
    }
    // The preview endpoint sets Content-Type from the file name; fall back to
    // the document's own name for a deployment that sends a generic type.
    const info = await findDocument(knowledgeId).catch(() => undefined)
    const kind = previewKindOf(raw.contentType, info?.fileName || info?.fileType || '')
    const truncated = kind === 'text' && raw.buffer.length > PREVIEW_TEXT_LIMIT
    return {
      kind,
      contentType: raw.contentType,
      bytes: raw.buffer.length,
      truncated,
      text: kind === 'text' ? raw.buffer.subarray(0, PREVIEW_TEXT_LIMIT).toString('utf8') : '',
      ...(kind === 'docx' ? { pdfPreview: officeKitOrNone() !== undefined } : {}),
    }
  }

  /**
   * DSH's own Office conversion (officeKit, LibreOffice): Word -> PDF for the
   * preview drawer, the same path DSH's sidebar document preview takes for
   * .docx. officeKit is a dsh-web-app host service; read it through ctx.get so
   * a profile without it degrades to a message instead of failing to load.
   */
  function officeKitOrNone() {
    const candidate = options.officeKit
    if (typeof candidate === 'function') {
      try { return candidate() } catch { return undefined }
    }
    return candidate
  }

  async function previewPdfOf(knowledgeId) {
    const kit = officeKitOrNone()
    if (kit === undefined || kit === null || typeof kit.convert !== 'function') {
      throw new LibraryError('当前环境没有 Office 转换服务（officeKit），无法把 Word 转成 PDF 预览', 503)
    }
    const info = await findDocument(knowledgeId).catch(() => undefined)
    const name = String(info?.fileName || '')
    const ext = (name.includes('.') ? name.split('.').pop() : String(info?.fileType || '')).toLowerCase()
    if (ext !== 'docx' && ext !== 'doc') {
      throw new LibraryError('只有 Word（.docx / .doc）文档能用 PDF 方式预览', 400)
    }
    const version = String(info?.updatedAt || info?.fileSize || '')
    let result
    try {
      result = await kit.convert({
        extension: ext,
        priority: 'foreground',
        source: {
          key: `weknora-library:${knowledgeId}`,
          version,
          async read(signal, maxBytes) {
            const got = await fetchRaw(`/knowledge/${encodeURIComponent(knowledgeId)}/preview`)
            if (got.buffer.length > maxBytes) {
              const error = new Error('source exceeds the reserved byte capacity')
              error.code = 'input-too-large'
              throw error
            }
            return { bytes: new Uint8Array(got.buffer), version }
          },
        },
      })
    } catch (error) {
      const code = error && typeof error === 'object' && typeof error.code === 'string' ? error.code : ''
      throw new LibraryError(
        `Word 转 PDF 失败${code === '' ? '' : `（${code}）`}：${error instanceof Error ? error.message : String(error)}`,
        502,
      )
    }
    return Buffer.from(result.pdf)
  }

  // #endregion

  // #region view state (recents + favourites)

  function readState() {
    if (state !== undefined) return state
    try {
      const raw = fs.readFileSync(statePath, 'utf8')
      state = normalizeState(JSON.parse(raw))
    } catch {
      state = { version: 1, recents: [], favorites: [] }
    }
    return state
  }

  function persistState() {
    try {
      fs.mkdirSync(path.dirname(statePath), { recursive: true })
      const tmp = `${statePath}.${process.pid}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8')
      fs.renameSync(tmp, statePath)
    } catch (error) {
      logger?.warn?.(`weknora-library: cannot persist state: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  function applyStateOp(body) {
    const current = readState()
    const op = textField(body.op)
    const id = textField(body.id).trim()
    const kbId = textField(body.kbId).trim()
    const now = new Date().toISOString()
    if (op === 'visit') {
      if (id === '') return { ok: false, error: 'id is required' }
      const rest = current.recents.filter((item) => item.id !== id)
      rest.unshift({ id, kbId, at: now })
      current.recents = rest.slice(0, STATE_MAX_RECENTS)
    } else if (op === 'favorite') {
      if (id === '') return { ok: false, error: 'id is required' }
      const rest = current.favorites.filter((item) => item.id !== id)
      rest.unshift({ id, kbId, at: now })
      current.favorites = rest.slice(0, STATE_MAX_FAVORITES)
    } else if (op === 'unfavorite') {
      current.favorites = current.favorites.filter((item) => item.id !== id)
    } else if (op === 'clear-recents') {
      current.recents = []
    } else if (op === 'clear-favorites') {
      current.favorites = []
    } else {
      return { ok: false, error: 'unknown op' }
    }
    persistState()
    return { ok: true, state: publicState(current) }
  }

  function publicState(current = readState()) {
    return {
      recents: current.recents.map((item) => ({ ...item })),
      favorites: current.favorites.map((item) => ({ ...item })),
    }
  }

  // #endregion

  // #region writes

  async function uploadDocument(kbId, filename, bytes, folder) {
    const form = new FormData()
    form.append('file', new Blob([bytes]), filename)
    if (folder !== '') form.append('fileName', `${folder}/${filename}`)
    let response
    try {
      response = await fetch(
        `${baseUrl}/knowledge-bases/${encodeURIComponent(kbId)}/knowledge/file`,
        {
          method: 'POST',
          headers: authHeaders({ accept: 'application/json' }),
          body: form,
          signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
        },
      )
    } catch (error) {
      throw new LibraryError(`无法连接知识库服务：${error instanceof Error ? error.message : String(error)}`, 502)
    }
    const text = await response.text()
    if (response.status === 409) {
      let existing = ''
      try {
        const parsed = JSON.parse(text)
        existing = typeof parsed?.data?.id === 'string' ? parsed.data.id : ''
      } catch {
        // A 409 with an unreadable body is still a duplicate.
      }
      return { duplicate: true, knowledgeId: existing }
    }
    if (!response.ok) {
      throw new LibraryError(errorMessageOf(text) || `上传失败（HTTP ${response.status}）`, response.status)
    }
    let parsed = {}
    try {
      parsed = text === '' ? {} : JSON.parse(text)
    } catch {
      // Some proxies answer 200 with HTML; treat as an empty envelope below.
    }
    const row = parsed?.data ?? parsed
    const knowledgeId = row && typeof row === 'object' ? (textField(row.id) || textField(row.knowledge_id)) : ''
    invalidate(kbId)
    return { knowledgeId, duplicate: false }
  }

  async function requireBase(kbId) {
    const bases = (await listBases(false)).items
    const base = bases.find((item) => item.id === kbId)
    if (base === undefined) throw new LibraryError(`知识库不存在或当前凭据不可见：${kbId}`, 404)
    return base
  }

  // #endregion

  function routeError(res, error) {
    const status = error instanceof LibraryError && Number.isFinite(error.status) ? error.status : 500
    const message = error instanceof Error ? error.message : String(error)
    sendJson(res, 200, { ok: false, error: message, status })
  }

  async function handle(req, res) {
    const method = (req.method ?? 'GET').toUpperCase()
    let url
    try {
      url = new URL(req.url ?? '/', 'http://localhost')
    } catch {
      sendJson(res, 400, { ok: false, error: 'bad request url' })
      return
    }
    const sub = url.pathname.startsWith(ROUTE_PREFIX)
      ? url.pathname.slice(ROUTE_PREFIX.length)
      : url.pathname
    const force = url.searchParams.get('refresh') === '1'

    try {
      // ---- state ----
      if (sub === '/state') {
        if (method === 'GET') {
          sendJson(res, 200, { ok: true, ...publicState() })
          return
        }
        if (method === 'POST') {
          const body = await readJson(req)
          if (body === undefined) {
            sendJson(res, 400, { ok: false, error: 'invalid JSON body' })
            return
          }
          sendJson(res, 200, applyStateOp(body))
          return
        }
        sendJson(res, 405, { ok: false, error: 'use GET or POST' })
        return
      }

      // ---- reads ----
      if (sub === '/overview' || sub === '/list') {
        if (method !== 'GET') return sendJson(res, 405, { ok: false, error: 'use GET' })
        const data = await overview(force)
        sendJson(res, 200, { ok: true, ...data })
        return
      }

      if (sub === '/documents') {
        if (method !== 'GET') return sendJson(res, 405, { ok: false, error: 'use GET' })
        const kbId = url.searchParams.get('kb') ?? ''
        if (kbId === '') return sendJson(res, 400, { ok: false, error: 'kb is required' })
        const base = (await listBases(false)).items.find((item) => item.id === kbId)
        if (base === undefined) return sendJson(res, 404, { ok: false, error: 'knowledge base not found' })
        const loaded = await loadDocs(kbId, force)
        sendJson(res, 200, {
          ok: true,
          kb: base,
          documents: loaded.items,
          folders: loaded.folders,
          total: loaded.items.length,
          truncated: loaded.truncated,
          cached: loaded.cached,
        })
        return
      }

      if (sub === '/recent') {
        if (method !== 'GET') return sendJson(res, 405, { ok: false, error: 'use GET' })
        const limit = Number(url.searchParams.get('limit') ?? '60')
        const result = await recentItems(limit)
        sendJson(res, 200, { ok: true, ...result })
        return
      }

      if (sub === '/favorites') {
        if (method !== 'GET') return sendJson(res, 405, { ok: false, error: 'use GET' })
        const result = await favoriteItems()
        sendJson(res, 200, { ok: true, ...result })
        return
      }

      if (sub === '/team-documents') {
        if (method !== 'GET') return sendJson(res, 405, { ok: false, error: 'use GET' })
        const limit = Number(url.searchParams.get('limit') ?? '100')
        const result = await teamDocuments(limit)
        sendJson(res, 200, { ok: true, ...result })
        return
      }

      if (sub === '/search') {
        if (method !== 'GET') return sendJson(res, 405, { ok: false, error: 'use GET' })
        const q = url.searchParams.get('q') ?? ''
        const limit = Number(url.searchParams.get('limit') ?? '30')
        const result = await searchDocs(q, limit)
        sendJson(res, 200, { ok: true, query: q, ...result })
        return
      }

      if (sub === '/preview') {
        if (method !== 'GET') return sendJson(res, 405, { ok: false, error: 'use GET' })
        const id = url.searchParams.get('id') ?? ''
        if (id === '') return sendJson(res, 400, { ok: false, error: 'id is required' })
        const preview = await previewOf(id)
        sendJson(res, 200, { ok: true, ...preview })
        return
      }

      if (sub === '/preview/pdf') {
        if (method !== 'GET') return sendJson(res, 405, { ok: false, error: 'use GET' })
        const id = url.searchParams.get('id') ?? ''
        if (id === '') return sendJson(res, 400, { ok: false, error: 'id is required' })
        try {
          const pdf = await previewPdfOf(id)
          res.writeHead(200, {
            'content-type': 'application/pdf',
            'content-length': pdf.length,
            'cache-control': 'private, no-store',
            'x-content-type-options': 'nosniff',
          })
          res.end(pdf)
        } catch (error) {
          routeError(res, error)
        }
        return
      }

      if (sub === '/preview/raw' || sub === '/download') {
        if (method !== 'GET') return sendJson(res, 405, { ok: false, error: 'use GET' })
        const id = url.searchParams.get('id') ?? ''
        if (id === '') return sendJson(res, 400, { ok: false, error: 'id is required' })
        const isDownload = sub === '/download'
        let raw
        try {
          raw = await fetchRaw(`/knowledge/${encodeURIComponent(id)}${isDownload ? '/download' : '/preview'}`)
        } catch (error) {
          const doc = await findDocument(id).catch(() => undefined)
          if (doc?.type === 'url') {
            return sendJson(res, 200, { ok: false, error: '链接导入的文档没有可预览的原始文件，请在 WeKnora 后台查看其解析内容', status: 422 })
          }
          throw error
        }
        if (raw.buffer.length > PREVIEW_BINARY_LIMIT) {
          return sendJson(res, 200, { ok: false, error: `文件过大（${raw.buffer.length} 字节），超出中转上限` })
        }
        const headers = {
          'content-type': raw.contentType === '' ? 'application/octet-stream' : raw.contentType,
          'content-length': raw.buffer.length,
          'cache-control': 'private, no-store',
          'x-content-type-options': 'nosniff',
        }
        if (isDownload) {
          const name = url.searchParams.get('name') || `${id}`
          headers['content-disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(name)}`
        }
        res.writeHead(200, headers)
        res.end(raw.buffer)
        return
      }

      // ---- writes ----
      if (sub === '/upload') {
        if (method !== 'POST') return sendJson(res, 405, { ok: false, error: 'use POST' })
        const kbId = url.searchParams.get('kb') ?? ''
        const filename = (url.searchParams.get('name') ?? '').trim()
        if (kbId === '' || filename === '') return sendJson(res, 400, { ok: false, error: 'kb and name are required' })
        const base = await requireBase(kbId)
        if (base.type === 'faq') {
          return sendJson(res, 200, { ok: false, error: '问答型知识库不接受文档上传' })
        }
        let folder
        try {
          folder = normalizeFolder(url.searchParams.get('folder') ?? '')
        } catch (error) {
          return routeError(res, error)
        }
        const bytes = await readBinary(req, MAX_UPLOAD_BYTES)
        if (bytes === undefined || bytes.length === 0) {
          return sendJson(res, 400, { ok: false, error: 'empty body, or larger than the upload cap' })
        }
        const result = await uploadDocument(kbId, filename, bytes, folder)
        if (result.duplicate) {
          sendJson(res, 200, {
            ok: false,
            duplicate: true,
            knowledgeId: result.knowledgeId,
            filename,
            folder,
            error: '相同内容的文件已在该知识库中，未重复上传',
          })
          return
        }
        sendJson(res, 200, { ok: true, knowledgeId: result.knowledgeId, filename, folder, bytes: bytes.length })
        return
      }

      if (sub === '/kb') {
        if (method === 'POST') {
          const body = await readJson(req)
          if (body === undefined) return sendJson(res, 400, { ok: false, error: 'invalid JSON body' })
          const name = textField(body.name).trim()
          if (name === '') return sendJson(res, 400, { ok: false, error: '知识库名称不能为空' })
          const description = textField(body.description)
          const type = ['document', 'faq', 'wiki'].includes(body.type) ? body.type : 'document'
          const payload = { name, description, type }
          const embeddingModelId = await defaultEmbeddingModelId()
          if (embeddingModelId !== '') payload.embedding_model_id = embeddingModelId
          const created = await call('POST', '/knowledge-bases', { body: payload })
          invalidate()
          const base = toBase(created?.data ?? created)
          sendJson(res, 200, { ok: true, kb: base, embeddingModelId })
          return
        }
        if (method === 'PATCH') {
          const body = await readJson(req)
          if (body === undefined) return sendJson(res, 400, { ok: false, error: 'invalid JSON body' })
          const id = textField(body.id).trim()
          if (id === '') return sendJson(res, 400, { ok: false, error: 'id is required' })
          const existing = await requireBase(id)
          const name = textField(body.name).trim() || existing.name
          const description = body.description === undefined ? existing.description : textField(body.description)
          const updated = await call('PUT', `/knowledge-bases/${encodeURIComponent(id)}`, { body: { name, description } })
          invalidate(id)
          const base = toBase(updated?.data ?? updated)
          sendJson(res, 200, { ok: true, kb: base })
          return
        }
        if (method === 'DELETE') {
          const id = url.searchParams.get('id') ?? ''
          if (id === '') return sendJson(res, 400, { ok: false, error: 'id is required' })
          await call('DELETE', `/knowledge-bases/${encodeURIComponent(id)}`)
          invalidate()
          sendJson(res, 200, { ok: true })
          return
        }
        return sendJson(res, 405, { ok: false, error: 'use POST, PATCH or DELETE' })
      }

      if (sub === '/kb/pin') {
        if (method !== 'POST') return sendJson(res, 405, { ok: false, error: 'use POST' })
        const body = await readJson(req)
        const id = textField(body?.id).trim()
        if (id === '') return sendJson(res, 400, { ok: false, error: 'id is required' })
        const result = await call('PUT', `/knowledge-bases/${encodeURIComponent(id)}/pin`)
        invalidate(id)
        const base = toBase(result?.data ?? result)
        sendJson(res, 200, { ok: true, kb: base })
        return
      }

      if (sub === '/document') {
        if (method === 'PATCH') {
          const body = await readJson(req)
          if (body === undefined) return sendJson(res, 400, { ok: false, error: 'invalid JSON body' })
          const id = textField(body.id).trim()
          if (id === '') return sendJson(res, 400, { ok: false, error: 'id is required' })
          const payload = {}
          if (typeof body.title === 'string' && body.title.trim() !== '') payload.title = body.title.trim()
          if (typeof body.description === 'string') payload.description = body.description
          const updated = await call('PUT', `/knowledge/${encodeURIComponent(id)}`, { body: payload })
          invalidate(textField(body.kbId))
          sendJson(res, 200, { ok: true, document: toDocument(updated?.data ?? updated) })
          return
        }
        if (method === 'DELETE') {
          const id = url.searchParams.get('id') ?? ''
          const kbId = url.searchParams.get('kb') ?? ''
          if (id === '') return sendJson(res, 400, { ok: false, error: 'id is required' })
          await call('DELETE', `/knowledge/${encodeURIComponent(id)}`)
          invalidate(kbId)
          // WeKnora deletes asynchronously: wait briefly until the document drops
          // out of the list so the client's immediate refresh shows no ghost row.
          if (kbId !== '') {
            for (let attempt = 0; attempt < 12; attempt += 1) {
              try {
                const loaded = await loadDocs(kbId, true)
                if (!loaded.items.some((doc) => doc.id === id)) break
              } catch {
                break
              }
              await new Promise((resolve) => setTimeout(resolve, 400))
            }
          }
          sendJson(res, 200, { ok: true })
          return
        }
        return sendJson(res, 405, { ok: false, error: 'use PATCH or DELETE' })
      }

      if (sub === '/document/move') {
        if (method !== 'POST') return sendJson(res, 405, { ok: false, error: 'use POST' })
        const body = await readJson(req)
        if (body === undefined) return sendJson(res, 400, { ok: false, error: 'invalid JSON body' })
        const kbId = textField(body.kb).trim()
        const ids = Array.isArray(body.ids) ? body.ids.map((v) => textField(v).trim()).filter(Boolean) : []
        if (kbId === '' || ids.length === 0) return sendJson(res, 400, { ok: false, error: 'kb and ids are required' })
        const targetKb = textField(body.targetKb).trim() || kbId
        if (targetKb === kbId) {
          let folder
          try {
            folder = normalizeFolder(body.folder ?? '')
          } catch (error) {
            return routeError(res, error)
          }
          const result = await call('POST', '/knowledge/folder', {
            body: { kb_id: kbId, knowledge_ids: ids, folder_path: folder },
          })
          invalidate(kbId)
          sendJson(res, 200, { ok: true, moved: Number(result?.data?.moved_count ?? ids.length), folder })
          return
        }
        const result = await call('POST', '/knowledge/move', {
          body: { knowledge_ids: ids, source_kb_id: kbId, target_kb_id: targetKb, mode: 'reuse_vectors' },
        })
        invalidate(kbId)
        invalidate(targetKb)
        sendJson(res, 200, { ok: true, taskId: textField(result?.data?.task_id) })
        return
      }

      if (sub === '/document/reparse') {
        if (method !== 'POST') return sendJson(res, 405, { ok: false, error: 'use POST' })
        const body = await readJson(req)
        const id = textField(body?.id).trim()
        if (id === '') return sendJson(res, 400, { ok: false, error: 'id is required' })
        await call('POST', `/knowledge/${encodeURIComponent(id)}/reparse`)
        invalidate(textField(body.kbId))
        sendJson(res, 200, { ok: true })
        return
      }

      if (sub === '/folder/rename') {
        if (method !== 'POST') return sendJson(res, 405, { ok: false, error: 'use POST' })
        const body = await readJson(req)
        if (body === undefined) return sendJson(res, 400, { ok: false, error: 'invalid JSON body' })
        const kbId = textField(body.kb).trim()
        if (kbId === '') return sendJson(res, 400, { ok: false, error: 'kb is required' })
        let from
        let to
        try {
          from = normalizeFolder(body.from ?? '')
          to = normalizeFolder(body.to ?? '')
        } catch (error) {
          return routeError(res, error)
        }
        if (from === '' || to === '') return sendJson(res, 400, { ok: false, error: 'from and to are required' })
        await call('PUT', `/knowledge-bases/${encodeURIComponent(kbId)}/knowledge/folders`, { body: { from, to } })
        invalidate(kbId)
        sendJson(res, 200, { ok: true, from, to })
        return
      }

      if (sub === '/ingest/url') {
        if (method !== 'POST') return sendJson(res, 405, { ok: false, error: 'use POST' })
        const body = await readJson(req)
        const kbId = textField(body?.kb).trim()
        const target = textField(body?.url).trim()
        if (kbId === '' || target === '') return sendJson(res, 400, { ok: false, error: 'kb and url are required' })
        if (!/^https?:\/\//i.test(target)) return sendJson(res, 400, { ok: false, error: '链接必须以 http:// 或 https:// 开头' })
        await requireBase(kbId)
        const result = await call('POST', `/knowledge-bases/${encodeURIComponent(kbId)}/knowledge/url`, {
          body: { url: target, ...(typeof body.title === 'string' && body.title.trim() !== '' ? { title: body.title.trim() } : {}) },
          timeoutMs: UPLOAD_TIMEOUT_MS,
        })
        const row = result?.data ?? result
        invalidate(kbId)
        sendJson(res, 200, { ok: true, knowledgeId: textField(row?.id) || textField(row?.knowledge_id) })
        return
      }

      if (sub === '/ingest/text') {
        if (method !== 'POST') return sendJson(res, 405, { ok: false, error: 'use POST' })
        const body = await readJson(req)
        const kbId = textField(body?.kb).trim()
        const title = textField(body?.title).trim()
        const content = textField(body?.content)
        if (kbId === '' || title === '' || content.trim() === '') {
          return sendJson(res, 400, { ok: false, error: 'kb, title and content are required' })
        }
        await requireBase(kbId)
        const result = await call('POST', `/knowledge-bases/${encodeURIComponent(kbId)}/knowledge/manual`, {
          body: { title, text: content, content },
          timeoutMs: UPLOAD_TIMEOUT_MS,
        })
        const row = result?.data ?? result
        invalidate(kbId)
        sendJson(res, 200, { ok: true, knowledgeId: textField(row?.id) || textField(row?.knowledge_id) })
        return
      }

      sendJson(res, 404, { ok: false, error: 'unknown route' })
    } catch (error) {
      routeError(res, error)
    }
  }

  return {
    handle,
    // Exposed for tests: pure helpers and caches.
    _internals: { readState, previewOf, listBases, loadDocs, overview, recentItems, favoriteItems, searchDocs, statePath },
  }
}

/**
 * Claim the library routes for the plugin's lifetime.
 * @param ctx - plugin context carrying `webServer`.
 * @param resolved - the row's config as `resolveConfig` normalised it.
 * @param options - `cacheTtlMs`, `statePath`, `logger`.
 */
export function registerLibraryRoutes(ctx, resolved, options = {}) {
  const host = createLibraryHost(resolved, options)
  ctx.effect(
    () => ctx.webServer.register({
      kind: 'prefix',
      path: ROUTE_PREFIX,
      handler: (req, res) => host.handle(req, res),
    }),
    'weknora-library: library routes',
  )
  return host
}
