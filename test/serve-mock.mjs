/**
 * Standalone mock WeKnora for manual / browser checks:
 *   node test/serve-mock.mjs 18081
 */
import { startMockLibrary } from './mock-library.mjs'

const port = Number(process.argv[2] || 18081)
const mock = await startMockLibrary({ apiKey: process.env.WEKNORA_API_KEY || 'test-key', tenantId: process.env.WEKNORA_TENANT_ID || '10000' })
// startMockLibrary binds an ephemeral port; re-export its handler on a fixed one.
import { createServer } from 'node:http'
// Proxy to the ephemeral mock so the fixed port is stable across runs.
const proxy = createServer((req, res) => {
  const target = new URL(req.url, mock.url.replace('/api/v1', ''))
  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', async () => {
    try {
      const headers = { ...req.headers }
      delete headers.host
      delete headers['content-length']
      const response = await fetch(target, {
        method: req.method,
        headers,
        body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks),
      })
      const out = Buffer.from(await response.arrayBuffer())
      const outHeaders = {}
      for (const [k, v] of response.headers.entries()) {
        if (k === 'content-encoding' || k === 'transfer-encoding' || k === 'content-length') continue
        outHeaders[k] = v
      }
      res.writeHead(response.status, outHeaders)
      res.end(out)
    } catch (error) {
      res.writeHead(502, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ success: false, error: { message: String(error) } }))
    }
  })
})
proxy.listen(port, '127.0.0.1', () => {
  console.log(`mock WeKnora on http://127.0.0.1:${port}/api/v1`)
})
