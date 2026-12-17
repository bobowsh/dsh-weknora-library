# Third-party notices

This package is MIT-licensed. It includes or derives from the following MIT-licensed projects:

## `@wxg-prc-cpg/dsh-weknora` (Tencent WeKnora)

- Source: https://github.com/Tencent/WeKnora/tree/main/packages/dsh-weknora
- License: MIT (Copyright (c) Tencent)
- Use here: `src/` is a verbatim copy of the official plugin's TypeScript source, compiled to `dist/` without functional modification. Its four retrieval tools and configuration layer are registered unchanged by `index.js`.

## `dsh-weknora-kb` / `dsh-weknora-ops`

- Source: https://github.com/dcoupe/dsh-weknora-kb (MIT), whose ingest contract was ported from https://github.com/vicfei/dsh-weknora-ops (MIT, author vicfei)
- Use here: `lib/write.js` is adapted from `dsh-weknora-kb`'s write module (the three ingest tools, multipart `fileName` folder convention, parse-status polling).
- The host-side listing/preview logic in `lib/host.js` follows the same request contract documented by those projects (`GET /knowledge-bases`, `GET /knowledge-bases/:id/knowledge`, `GET /knowledge/:id/preview`, `POST …/knowledge/file`).

## Upstream licenses

The full MIT license text of the upstream projects is reproduced in `LICENSE`.
