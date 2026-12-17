/**
 * A small stateful stand-in for a WeKnora deployment, covering every route the
 * 资料库 page's Host half calls. Envelopes mirror the real server
 * (`{ success, data, total, page, page_size }`).
 */

import { createServer } from 'node:http'

export async function startMockLibrary(options = {}) {
  const requests = []
  const state = {
    bases: [
      {
        id: 'kb-product',
        name: '产品文档',
        description: 'WeKnora 产品与检索文档',
        type: 'document',
        creator_id: 'u1',
        creator_name: 'alice',
        is_pinned: false,
        knowledge_count: 2,
        chunk_count: 12,
        created_at: '2026-01-02T03:04:05Z',
        updated_at: '2026-02-02T03:04:05Z',
      },
      {
        id: 'kb-ops',
        name: '运维手册',
        description: '部署与运维',
        type: 'document',
        creator_id: 'u2',
        creator_name: 'bob',
        is_pinned: false,
        knowledge_count: 1,
        chunk_count: 4,
        created_at: '2026-01-03T03:04:05Z',
        updated_at: '2026-02-03T03:04:05Z',
      },
    ],
    docs: [
      {
        id: 'doc-1',
        knowledge_base_id: 'kb-product',
        title: '检索流程.md',
        file_name: '检索流程.md',
        file_type: 'md',
        file_size: 1200,
        folder_path: '指南',
        parse_status: 'completed',
        enable_status: 'enabled',
        description: '混合检索',
        source: '',
        channel: 'web',
        type: 'file',
        created_at: '2026-01-10T00:00:00Z',
        updated_at: '2026-03-01T00:00:00Z',
        _body: '# 检索流程\n\n混合检索说明。',
      },
      {
        id: 'doc-2',
        knowledge_base_id: 'kb-product',
        title: '架构图.png',
        file_name: '架构图.png',
        file_type: 'png',
        file_size: 2048,
        folder_path: '指南/进阶',
        parse_status: 'completed',
        enable_status: 'enabled',
        description: '',
        source: '',
        channel: 'web',
        type: 'file',
        created_at: '2026-01-11T00:00:00Z',
        updated_at: '2026-03-02T00:00:00Z',
        _body: 'PNGDATA',
      },
      {
        id: 'doc-3',
        knowledge_base_id: 'kb-ops',
        title: '部署手册.md',
        file_name: '部署手册.md',
        file_type: 'md',
        file_size: 900,
        folder_path: '',
        parse_status: 'completed',
        enable_status: 'enabled',
        description: '部署',
        source: '',
        channel: 'web',
        type: 'file',
        created_at: '2026-01-12T00:00:00Z',
        updated_at: '2026-03-03T00:00:00Z',
        _body: '# 部署手册',
      },
    ],
    user: { id: 'u1', username: 'alice', nickname: 'Alice', email: 'alice@example.com' },
    models: [
      { id: 'model-qa', name: 'qa', type: 'KnowledgeQA', is_default: true, status: 'active' },
      { id: 'model-emb-other', name: 'other-embedding', type: 'Embedding', is_default: false, status: 'active' },
      { id: 'model-emb-default', name: 'bge-m3', type: 'Embedding', is_default: true, status: 'active' },
    ],
    meFails: options.meFails === true,
  }
  let seq = 10

  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://mock.invalid')
    const chunks = []
    request.on('data', (chunk) => chunks.push(chunk))
    request.on('end', () => {
      const rawBody = Buffer.concat(chunks)
      const isJson = (request.headers['content-type'] ?? '').includes('application/json')
      let body = {}
      if (rawBody.length > 0 && isJson) {
        try { body = JSON.parse(rawBody.toString('utf8')) } catch { body = { _unparsed: true } }
      }
      requests.push({ method: request.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body })

      const json = (status, payload) => {
        response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
        response.end(JSON.stringify(payload))
      }
      const fail = (status, message) => json(status, { success: false, error: { message } })
      const p = url.pathname
      const api = '/api/v1'
      const baseId = (re) => { const m = re.exec(p); return m === null ? '' : decodeURIComponent(m[1]) }

      if (options.apiKey !== undefined && request.headers['x-api-key'] !== options.apiKey) {
        fail(401, 'invalid api key')
        return
      }
      if (options.tenantId !== undefined && request.headers['x-tenant-id'] !== options.tenantId) {
        fail(401, 'invalid tenant')
        return
      }

      if (request.method === 'GET' && p === `${api}/auth/me`) {
        if (state.meFails) { fail(401, 'api key has no user'); return }
        json(200, { success: true, data: { user: state.user } })
        return
      }

      if (request.method === 'GET' && p === `${api}/models`) {
        json(200, { success: true, data: state.models.map((m) => ({ ...m })) })
        return
      }

      if (p === `${api}/knowledge-bases` && request.method === 'GET') {
        json(200, { success: true, data: state.bases.map((b) => ({ ...b })) })
        return
      }

      if (p === `${api}/knowledge-bases` && request.method === 'POST') {
        if (typeof body.name !== 'string' || body.name.trim() === '') { fail(400, 'name cannot be empty'); return }
        const kb = {
          id: `kb-${++seq}`,
          name: body.name.trim(),
          description: body.description ?? '',
          type: body.type ?? 'document',
          creator_id: state.user.id,
          creator_name: state.user.username,
          embedding_model_id: body.embedding_model_id ?? '',
          is_pinned: false,
          knowledge_count: 0,
          chunk_count: 0,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }
        state.bases.push(kb)
        json(201, { success: true, data: { ...kb } })
        return
      }

      const kbPin = /^\/api\/v1\/knowledge-bases\/([^/]+)\/pin$/.exec(p)
      if (kbPin !== null && request.method === 'PUT') {
        const kb = state.bases.find((b) => b.id === decodeURIComponent(kbPin[1]))
        if (kb === undefined) { fail(404, 'knowledge base not found'); return }
        kb.is_pinned = !kb.is_pinned
        json(200, { success: true, data: { ...kb } })
        return
      }

      const kbFolders = /^\/api\/v1\/knowledge-bases\/([^/]+)\/knowledge\/folders$/.exec(p)
      if (kbFolders !== null && request.method === 'PUT') {
        const kbId = decodeURIComponent(kbFolders[1])
        const from = String(body.from ?? '').replace(/^\/+|\/+$/g, '')
        const to = String(body.to ?? '').replace(/^\/+|\/+$/g, '')
        let moved = 0
        for (const doc of state.docs) {
          if (doc.knowledge_base_id !== kbId) continue
          if (doc.folder_path === from) { doc.folder_path = to; moved += 1 }
          else if (doc.folder_path.startsWith(`${from}/`)) { doc.folder_path = to + doc.folder_path.slice(from.length); moved += 1 }
        }
        json(200, { success: true, data: { moved_count: moved, folder_path: to } })
        return
      }

      const kbKnowledge = /^\/api\/v1\/knowledge-bases\/([^/]+)\/knowledge$/.exec(p)
      if (kbKnowledge !== null && request.method === 'GET') {
        const kbId = decodeURIComponent(kbKnowledge[1])
        const kb = state.bases.find((b) => b.id === kbId)
        if (kb === undefined) { fail(404, 'knowledge base not found'); return }
        const page = Number(url.searchParams.get('page') ?? '1')
        const pageSize = Number(url.searchParams.get('page_size') ?? '100')
        const all = state.docs.filter((d) => d.knowledge_base_id === kbId)
        const slice = all.slice((page - 1) * pageSize, page * pageSize)
        json(200, {
          success: true,
          data: slice.map((d) => { const { _body, ...rest } = d; return { ...rest, knowledge_base_name: kb.name } }),
          total: all.length,
          page,
          page_size: pageSize,
        })
        return
      }

      const kbIngestFile = /^\/api\/v1\/knowledge-bases\/([^/]+)\/knowledge\/file$/.exec(p)
      if (kbIngestFile !== null && request.method === 'POST') {
        const kbId = decodeURIComponent(kbIngestFile[1])
        const kb = state.bases.find((b) => b.id === kbId)
        if (kb === undefined) { fail(404, 'knowledge base not found'); return }
        if (kb.type === 'faq') { fail(400, 'faq knowledge base does not accept documents'); return }
        // Multipart parsing is overkill for the mock: take the multipart filename.
        const text = rawBody.toString('utf8')
        const fileMatch = /filename="([^"]+)"/.exec(text)
        const filename = fileMatch === null ? 'upload.bin' : fileMatch[1]
        const nameField = /name="fileName"\r\n\r\n([^\r]+)/.exec(text)
        const namePath = nameField === null ? filename : nameField[1]
        const slash = namePath.lastIndexOf('/')
        const folder = slash === -1 ? '' : namePath.slice(0, slash)
        const title = slash === -1 ? namePath : namePath.slice(slash + 1)
        const doc = {
          id: `doc-${++seq}`,
          knowledge_base_id: kbId,
          title,
          file_name: title,
          file_type: title.includes('.') ? title.split('.').pop() : '',
          file_size: rawBody.length,
          folder_path: folder,
          parse_status: 'completed',
          enable_status: 'enabled',
          description: '',
          source: '',
          channel: 'web',
          type: 'file',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          _body: 'uploaded',
        }
        state.docs.push(doc)
        json(200, { success: true, data: { id: doc.id } })
        return
      }

      const kbIngestUrl = /^\/api\/v1\/knowledge-bases\/([^/]+)\/knowledge\/url$/.exec(p)
      if (kbIngestUrl !== null && request.method === 'POST') {
        const kbId = decodeURIComponent(kbIngestUrl[1])
        const doc = {
          id: `doc-${++seq}`,
          knowledge_base_id: kbId,
          title: body.title ?? String(body.url),
          file_name: String(body.url),
          file_type: 'url',
          file_size: 0,
          folder_path: '',
          parse_status: 'completed',
          enable_status: 'enabled',
          description: '',
          source: String(body.url),
          channel: 'web',
          type: 'url',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          _body: `URL: ${body.url}`,
        }
        state.docs.push(doc)
        json(200, { success: true, data: { id: doc.id } })
        return
      }

      const kbIngestManual = /^\/api\/v1\/knowledge-bases\/([^/]+)\/knowledge\/manual$/.exec(p)
      if (kbIngestManual !== null && request.method === 'POST') {
        const kbId = decodeURIComponent(kbIngestManual[1])
        if (typeof body.title !== 'string' || body.title.trim() === '') { fail(400, 'title is required'); return }
        const doc = {
          id: `doc-${++seq}`,
          knowledge_base_id: kbId,
          title: body.title,
          file_name: body.title,
          file_type: 'md',
          file_size: String(body.content ?? '').length,
          folder_path: '',
          parse_status: 'completed',
          enable_status: 'enabled',
          description: '',
          source: '',
          channel: 'web',
          type: 'manual',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          _body: String(body.content ?? body.text ?? ''),
        }
        state.docs.push(doc)
        json(200, { success: true, data: { id: doc.id } })
        return
      }

      const kbUpdate = /^\/api\/v1\/knowledge-bases\/([^/]+)$/.exec(p)
      if (kbUpdate !== null && request.method === 'PUT') {
        const kb = state.bases.find((b) => b.id === decodeURIComponent(kbUpdate[1]))
        if (kb === undefined) { fail(404, 'knowledge base not found'); return }
        if (typeof body.name !== 'string' || body.name.trim() === '') { fail(400, 'name is required'); return }
        kb.name = body.name.trim()
        if (typeof body.description === 'string') kb.description = body.description
        kb.updated_at = new Date().toISOString()
        json(200, { success: true, data: { ...kb } })
        return
      }

      if (kbUpdate !== null && request.method === 'DELETE') {
        const kbId = decodeURIComponent(kbUpdate[1])
        const idx = state.bases.findIndex((b) => b.id === kbId)
        if (idx === -1) { fail(404, 'knowledge base not found'); return }
        state.bases.splice(idx, 1)
        state.docs = state.docs.filter((d) => d.knowledge_base_id !== kbId)
        json(200, { success: true })
        return
      }

      if (p === `${api}/knowledge/folder` && request.method === 'POST') {
        const ids = Array.isArray(body.knowledge_ids) ? body.knowledge_ids : []
        const folder = String(body.folder_path ?? '').replace(/^\/+|\/+$/g, '')
        let moved = 0
        for (const doc of state.docs) {
          if (ids.includes(doc.id) && doc.knowledge_base_id === body.kb_id) { doc.folder_path = folder; moved += 1 }
        }
        json(200, { success: true, data: { moved_count: moved, folder_path: folder } })
        return
      }

      if (p === `${api}/knowledge/move` && request.method === 'POST') {
        const ids = Array.isArray(body.knowledge_ids) ? body.knowledge_ids : []
        for (const doc of state.docs) {
          if (ids.includes(doc.id) && doc.knowledge_base_id === body.source_kb_id) {
            doc.knowledge_base_id = body.target_kb_id
          }
        }
        json(200, { success: true, data: { task_id: 'task-move-1' } })
        return
      }

      if (p === `${api}/knowledge/search` && request.method === 'GET') {
        const keyword = (url.searchParams.get('keyword') ?? url.searchParams.get('query') ?? '').trim()
        if (keyword === '') { fail(400, 'missing search keyword'); return }
        const limit = Number(url.searchParams.get('limit') ?? '20')
        const hits = state.docs
          .filter((d) => d.title.toLowerCase().includes(keyword.toLowerCase()))
          .slice(0, limit)
          .map((d) => { const { _body, ...rest } = d; return rest })
        json(200, { success: true, data: hits, total: hits.length })
        return
      }

      const docAction = /^\/api\/v1\/knowledge\/([^/]+)(?:\/(preview|download|reparse))?$/.exec(p)
      if (docAction !== null) {
        const docId = decodeURIComponent(docAction[1])
        const action = docAction[2]
        const doc = state.docs.find((d) => d.id === docId)
        if (doc === undefined) { fail(404, 'knowledge not found'); return }
        if (action === undefined && request.method === 'GET') {
          const { _body, ...rest } = doc
          const kb = state.bases.find((b) => b.id === doc.knowledge_base_id)
          json(200, { success: true, data: { ...rest, knowledge_base_name: kb?.name ?? '' } })
          return
        }
        if (action === undefined && request.method === 'PUT') {
          if (typeof body.title === 'string' && body.title.trim() !== '') doc.title = body.title.trim()
          if (typeof body.description === 'string') doc.description = body.description
          doc.updated_at = new Date().toISOString()
          const { _body, ...rest } = doc
          json(200, { success: true, data: rest })
          return
        }
        if (action === undefined && request.method === 'DELETE') {
          state.docs = state.docs.filter((d) => d.id !== docId)
          json(200, { success: true })
          return
        }
        if (action === 'reparse' && request.method === 'POST') {
          doc.parse_status = 'pending'
          json(200, { success: true })
          return
        }
        if (action === 'preview' && request.method === 'GET') {
          if (doc.type === 'url') { fail(500, 'Failed to retrieve file'); return }
          const isImage = doc.file_type === 'png'
          const contentType = isImage
            ? 'image/png'
            : doc.file_type === 'docx'
              ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
              : 'text/markdown; charset=utf-8'
          response.writeHead(200, { 'content-type': contentType, 'cache-control': 'no-store' })
          response.end(isImage ? Buffer.from([0x89, 0x50, 0x4e, 0x47]) : Buffer.from(String(doc._body ?? '')))
          return
        }
        if (action === 'download' && request.method === 'GET') {
          response.writeHead(200, {
            'content-type': 'application/octet-stream',
            'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(doc.file_name)}`,
          })
          response.end(Buffer.from(String(doc._body ?? '')))
          return
        }
      }

      fail(404, `no route for ${request.method} ${p}`)
    })
  })

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    url: `http://127.0.0.1:${port}/api/v1`,
    state,
    requests,
    async close() {
      await new Promise((resolve) => server.close(resolve))
    },
  }
}
