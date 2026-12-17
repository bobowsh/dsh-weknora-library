/**
 * dsh-weknora-library — the write path.
 *
 * Adapted from `dsh-weknora-kb`'s write module (MIT, author dcoupe), whose
 * request contract was ported from `dsh-weknora-ops` (MIT, author vicfei).
 * That contract is three tools:
 *
 *   POST /knowledge-bases/:kb/knowledge/file    multipart, field name "file"
 *   POST /knowledge-bases/:kb/knowledge/url     { url }
 *   POST /knowledge-bases/:kb/knowledge/manual  { title, text, content }
 *
 * Both field-name pairs are sent where the deployment has used two names across
 * versions, which is what the CLI learned the hard way.
 *
 * Ingesting is not searchable immediately: a document is parsed, chunked and
 * embedded server-side, so each tool waits for the parse status and reports it
 * instead of claiming the text is readable now.
 *
 * Deletion stays on the 资料库 page's Host routes (and the console); these
 * model-facing tools only add content.
 */

import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';

/** The tool text payload the harness renders. */
const text = (value) => [{ type: 'text', text: value }];

/** Upper bound on one ingest call; parsing a large file takes a while. */
const INGEST_TIMEOUT_MS = 600_000;

/** How long a tool waits for the parse to finish before reporting "still processing". */
const PARSE_BUDGET_MS = 90_000;

/** Interval between parse-status polls. */
const PARSE_POLL_MS = 3_000;

/** Read one argument the harness passes as `unknown` without trusting its shape. */
function argRecord(args) {
  return typeof args === 'object' && args !== null && !Array.isArray(args) ? args : {};
}

/** Trimmed string argument, or undefined. */
function optionalStringArg(args, field) {
  const value = argRecord(args)[field];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/** Required trimmed string argument. */
function requiredString(args, field, toolName) {
  const value = optionalStringArg(args, field);
  if (value === undefined) {
    throw new Error(`${toolName}: "${field}" is required and must be a non-empty string`);
  }
  return value;
}

/**
 * One authenticated request against the deployment, with the dual-name and
 * multipart conventions the write routes use.
 *
 * @param resolved - the row's config as `resolveConfig` normalized it.
 * @param method - HTTP method.
 * @param path - API path below the API root.
 * @param options - `body` (JSON) or `formData` (multipart), plus a timeout.
 * @returns the parsed JSON body, or {} for an empty one.
 */
async function request(resolved, method, path, options = {}) {
  const headers = { accept: 'application/json' };
  if (resolved.apiKey !== undefined && resolved.apiKey !== '') headers['x-api-key'] = resolved.apiKey;
  if (resolved.tenantId !== undefined && resolved.tenantId !== '') headers['x-tenant-id'] = resolved.tenantId;
  let body;
  if (options.formData !== undefined) {
    body = options.formData;
  } else if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  const response = await fetch(`${resolved.baseUrl}${path}`, {
    method,
    headers,
    body,
    signal: AbortSignal.timeout(options.timeoutMs ?? INGEST_TIMEOUT_MS),
  });
  const payload = await response.text();
  if (!response.ok) {
    throw new Error(`${method} ${path} failed with HTTP ${response.status}: ${payload.slice(0, 300)}`);
  }
  if (payload === '') return {};
  try {
    return JSON.parse(payload);
  } catch {
    return { raw: payload };
  }
}

/** The document id a write route returned, under either envelope. */
function knowledgeIdOf(body) {
  const row = body !== null && typeof body === 'object'
    ? (body.data ?? body)
    : undefined;
  if (row === null || typeof row !== 'object') return '';
  const id = row.id ?? row.knowledge_id;
  return typeof id === 'string' ? id : '';
}

/**
 * Poll one document until it finishes parsing, or the budget runs out.
 *
 * @param resolved - deployment config.
 * @param knowledgeId - the document to watch.
 * @param signal - the tool call's cancellation signal.
 * @returns the last observed parse status and how long it waited.
 */
async function waitForParse(resolved, knowledgeId, signal) {
  const startedAt = Date.now();
  let status = '';
  while (Date.now() - startedAt < PARSE_BUDGET_MS) {
    if (signal.aborted) throw new Error('ingest aborted while waiting for the parse');
    try {
      const body = await request(resolved, 'GET', `/knowledge/${encodeURIComponent(knowledgeId)}`, {
        timeoutMs: 30_000,
      });
      const row = body !== null && typeof body === 'object' ? (body.data ?? body) : {};
      status = typeof row.parse_status === 'string' ? row.parse_status : '';
      if (status === 'completed' || status === 'failed') {
        return { status, waitedMs: Date.now() - startedAt, failure: typeof row.error_message === 'string' ? row.error_message : '' };
      }
    } catch {
      // A transient probe failure is not the ingest's failure: keep waiting.
    }
    await new Promise((resolve) => setTimeout(resolve, PARSE_POLL_MS));
  }
  return { status: status === '' ? 'unknown' : status, waitedMs: Date.now() - startedAt, failure: '' };
}

/**
 * Resolve the target knowledge base: an explicit id, else the row's default.
 * @param resolved - deployment config.
 * @param args - the tool arguments.
 * @param toolName - for the error message.
 */
function targetKnowledgeBase(resolved, args, toolName) {
  const explicit = optionalStringArg(args, 'knowledge_base_id');
  if (explicit !== undefined) return explicit;
  const configured = Array.isArray(resolved.knowledgeBaseIds) ? resolved.knowledgeBaseIds : [];
  if (configured.length === 1) return configured[0];
  throw new Error(
    `${toolName}: "knowledge_base_id" is required (the row configures `
    + `${configured.length === 0 ? 'no default knowledge base' : `${configured.length} default knowledge bases`})`,
  );
}

/**
 * The three ingest tools, ready for `ctx.tools.register`.
 *
 * @param resolved - the row's config as `resolveConfig` normalized it.
 * @param options - `enabled` comes from the raw row (`tools.ingest`), because the
 *   retrieval half's own tool toggles do not know about ingestion.
 * @returns tool definitions; empty when the row disables ingestion.
 */
export function createWriteTools(resolved, options = {}) {
  const name = (suffix) => `${resolved.toolPrefix}_${suffix}`;
  const enabled = options.enabled !== false;

  /** Shared result renderer: one line of facts, never a claim about searchability. */
  const renderResult = (label) => (args, value) => {
    const result = value;
    const parsed = result.parse_status === 'completed'
      ? '已解析完成，可以检索'
      : result.parse_status === 'failed'
        ? `解析失败${result.error === '' ? '' : `：${result.error}`}`
        : `解析中（等待 ${Math.round(result.waited_ms / 1000)} 秒仍未完成，稍后可用 ${name('read_document')} 或检索确认）`;
    return text(`${label}：${result.title}（id: ${result.knowledge_id}）→ ${parsed}`);
  };

  const resultSchema = {
    type: 'object',
    properties: {
      knowledge_id: { type: 'string' },
      title: { type: 'string' },
      parse_status: { type: 'string' },
      waited_ms: { type: 'integer' },
      error: { type: 'string' },
    },
    required: ['knowledge_id', 'title', 'parse_status', 'waited_ms', 'error'],
    additionalProperties: false,
  };

  if (!enabled) return [];

  return [
    {
      name: name('ingest_document'),
      description: 'Upload one local file into a knowledge base and wait for its parse status. '
        + 'Accepts the same formats the deployment indexes (PDF, Word, Markdown, PPT, images, audio). '
        + 'The document is not searchable the moment the upload returns: parsing, chunking and embedding '
        + 'run server-side, so this tool waits for the outcome and reports it. Ask the user before '
        + 'ingesting anything they did not hand over themselves.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Absolute path of the local file to upload.' },
          knowledge_base_id: { type: 'string', description: 'Target knowledge base id; optional when the row has exactly one default.' },
          folder: {
            type: 'string',
            description: 'Relative folder path inside the knowledge base, such as docs/spec; omitted uploads to the root. '
              + 'The deployment takes this from the multipart `fileName` field and creates missing folders on the way.',
          },
          title: { type: 'string', description: 'Optional title override; the filename is used otherwise.' },
        },
        required: ['path'],
        additionalProperties: false,
      },
      timeoutMs: INGEST_TIMEOUT_MS + PARSE_BUDGET_MS,
      isConcurrencySafe: () => false,
      output: { schema: resultSchema, render: renderResult('已上传') },
      async execute(args, exec) {
        const toolName = name('ingest_document');
        const path = requiredString(args, 'path', toolName);
        const knowledgeBaseId = targetKnowledgeBase(resolved, args, toolName);
        const folder = (optionalStringArg(args, 'folder') ?? '')
          .replace(/^\/+|\/+$/g, '')
          .replace(/\\/g, '/');
        if (folder !== '' && folder.split('/').some((segment) => segment === '.' || segment === '..')) {
          throw new Error(`${toolName}: "folder" must be a relative path without "." or ".." segments`);
        }
        const info = await stat(path).catch(() => undefined);
        if (info === undefined || !info.isFile()) {
          throw new Error(`${toolName}: not a file: ${path}`);
        }
        const bytes = await readFile(path);
        const filename = basename(path);
        const formData = new FormData();
        // The deployment's multipart field name is "file"; the CLI pinned this.
        formData.append('file', new Blob([bytes]), filename);
        // Folder placement travels in `fileName`, not `folder_path`: the latter
        // is read-only on this route and ignored when sent.
        if (folder !== '') formData.append('fileName', `${folder}/${filename}`);
        const body = await request(
          resolved,
          'POST',
          `/knowledge-bases/${encodeURIComponent(knowledgeBaseId)}/knowledge/file`,
          { formData },
        );
        const knowledgeId = knowledgeIdOf(body);
        if (knowledgeId === '') {
          throw new Error(`${toolName}: the upload succeeded but returned no document id: ${JSON.stringify(body).slice(0, 200)}`);
        }
        const parsed = await waitForParse(resolved, knowledgeId, exec.signal);
        return {
          knowledge_id: knowledgeId,
          title: optionalStringArg(args, 'title') ?? filename,
          parse_status: parsed.status,
          waited_ms: parsed.waitedMs,
          error: parsed.failure,
        };
      },
    },
    {
      name: name('ingest_url'),
      description: 'Import one web page into a knowledge base by URL, then wait for its parse status. '
        + 'The deployment fetches and cleans the page itself. Ask the user before importing.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Absolute http(s) URL to import.' },
          knowledge_base_id: { type: 'string', description: 'Target knowledge base id; optional when the row has exactly one default.' },
        },
        required: ['url'],
        additionalProperties: false,
      },
      timeoutMs: INGEST_TIMEOUT_MS + PARSE_BUDGET_MS,
      isConcurrencySafe: () => false,
      output: { schema: resultSchema, render: renderResult('已导入') },
      async execute(args, exec) {
        const toolName = name('ingest_url');
        const url = requiredString(args, 'url', toolName);
        if (!/^https?:\/\//i.test(url)) throw new Error(`${toolName}: "url" must be an absolute http(s) URL`);
        const knowledgeBaseId = targetKnowledgeBase(resolved, args, toolName);
        const body = await request(
          resolved,
          'POST',
          `/knowledge-bases/${encodeURIComponent(knowledgeBaseId)}/knowledge/url`,
          { body: { url } },
        );
        const knowledgeId = knowledgeIdOf(body);
        if (knowledgeId === '') {
          throw new Error(`${toolName}: the import succeeded but returned no document id: ${JSON.stringify(body).slice(0, 200)}`);
        }
        const parsed = await waitForParse(resolved, knowledgeId, exec.signal);
        return {
          knowledge_id: knowledgeId,
          title: knowledgeId,
          parse_status: parsed.status,
          waited_ms: parsed.waitedMs,
          error: parsed.failure,
        };
      },
    },
    {
      name: name('ingest_text'),
      description: 'Add one short hand-written Markdown note to a knowledge base, then wait for its parse status. '
        + 'For content the user dictates in the conversation; a file they already have belongs in '
        + `${name('ingest_document')}. Ask the user before ingesting.`,
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Title of the note.' },
          content: { type: 'string', description: 'Markdown body of the note.' },
          knowledge_base_id: { type: 'string', description: 'Target knowledge base id; optional when the row has exactly one default.' },
        },
        required: ['title', 'content'],
        additionalProperties: false,
      },
      timeoutMs: INGEST_TIMEOUT_MS + PARSE_BUDGET_MS,
      isConcurrencySafe: () => false,
      output: { schema: resultSchema, render: renderResult('已写入') },
      async execute(args, exec) {
        const toolName = name('ingest_text');
        const title = requiredString(args, 'title', toolName);
        const content = requiredString(args, 'content', toolName);
        const knowledgeBaseId = targetKnowledgeBase(resolved, args, toolName);
        const body = await request(
          resolved,
          'POST',
          `/knowledge-bases/${encodeURIComponent(knowledgeBaseId)}/knowledge/manual`,
          // The deployment has bound `text` on some versions and `content` on
          // others; the CLI sends both.
          { body: { title, text: content, content } },
        );
        const knowledgeId = knowledgeIdOf(body);
        if (knowledgeId === '') {
          throw new Error(`${toolName}: the write succeeded but returned no document id: ${JSON.stringify(body).slice(0, 200)}`);
        }
        const parsed = await waitForParse(resolved, knowledgeId, exec.signal);
        return {
          knowledge_id: knowledgeId,
          title,
          parse_status: parsed.status,
          waited_ms: parsed.waitedMs,
          error: parsed.failure,
        };
      },
    },
  ];
}
