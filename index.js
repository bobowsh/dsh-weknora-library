/**
 * dsh-weknora-library — the merged plugin.
 *
 * The retrieval half under `dist/` is the official `@wxg-prc-cpg/dsh-weknora`
 * (MIT, Tencent WeKnora) source compiled unchanged: `dist/index.js` validates
 * the row's config and registers the four retrieval tools through `ctx.tools`.
 * This file adds the write tools and the 资料库 page's Host routes on top of the
 * same row, so one row configures one deployment for all three halves.
 *
 * Config (one row, shared by all halves):
 *   baseUrl, apiKey, tenantId        — the deployment every call goes to
 *   toolPrefix                        — tool names, default `weknora`
 *   knowledgeBaseIds, agentId, …      — retrieval behaviour, see dist/config.js
 *   cacheTtlMs                        — listing cache, default 30000
 *   tools.ingest                      — set false to drop the three write tools
 */

import { apply as applyRetrieval } from './dist/index.js'
import { resolveConfig } from './dist/config.js'
import { registerLibraryRoutes } from './lib/host.js'
import { createWriteTools } from './lib/write.js'

/** Stable Cordis plugin name. */
export const name = 'weknora-library'

/** `tools` for the retrieval/write tools; `webServer` for the library routes. */
export const inject = ['tools', 'webServer']

export { ConfigError, normalizeBaseUrl, resolveConfig } from './dist/config.js'
export { WeknoraClient, WeknoraApiError } from './dist/client.js'
export { createTools } from './dist/tools.js'
export { createLibraryHost, registerLibraryRoutes } from './lib/host.js'
export { createWriteTools } from './lib/write.js'

/**
 * Register the retrieval tools, the write tools and the library routes.
 *
 * Retrieval applies first: a config the official half rejects must fail the
 * row before any route is claimed.
 *
 * @param ctx - the Cordis context, with `tools` and `webServer` injected.
 * @param config - this row's config.
 */
export function apply(ctx, config) {
  applyRetrieval(ctx, config)
  const resolved = resolveConfig(config)
  const cacheTtlMs = config !== null && typeof config === 'object' && Number.isFinite(config.cacheTtlMs)
    ? config.cacheTtlMs
    : undefined
  const ingestEnabled = config === null || typeof config !== 'object'
    || config.tools === null || typeof config.tools !== 'object'
    || config.tools.ingest !== false
  for (const definition of createWriteTools(resolved, { enabled: ingestEnabled })) {
    ctx.tools.register(definition)
  }
  // officeKit is the dsh-web-app host service that converts Office docs to PDF
  // (LibreOffice). Read it lazily: a profile without it still loads the plugin
  // and the Word preview just reports the converter is unavailable.
  registerLibraryRoutes(ctx, resolved, {
    cacheTtlMs,
    officeKit: () => (typeof ctx.get === 'function' ? ctx.get('officeKit') : undefined),
  })
}
