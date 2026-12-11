# @leafgon/elementio

`@leafgon/elementio` is the reusable browser bridge for posting LEAF iframe UI
events (`elementio`, `iframeio`, and `screenio`) to a parent host.

## Install

```bash
npm i @leafgon/elementio
```

## ESM usage

```js
import { installElementIOBridge } from "@leafgon/elementio";

installElementIOBridge({
  id: "my-iframe",
  targetOrigin: "https://www.leafgon.com",
});

doelementio({ _bname: "clicked", _content: { section: "hero" } });
```

## Native browser module usage (no npm install)

```html
<script type="module">
  import { installElementIOBridge } from "https://esm.sh/@leafgon/elementio@0.2.41";

  installElementIOBridge({
    id: "my-iframe",
    targetOrigin: "https://www.leafgon.com",
  });

  window.doelementio({ _bname: "ready", _content: {} });
</script>
```

Equivalent `jsDelivr` browser import:

```html
<script type="module">
  import { installElementIOBridge } from "https://cdn.jsdelivr.net/npm/@leafgon/elementio@0.2.41/+esm";

  installElementIOBridge();
</script>
```

## CDN usage guidance

- Pin exact versions (`@0.2.41`) instead of `latest` to avoid unexpected
  breakage.
- `jsDelivr` can be used directly from HTML with native browser ESM imports.
- You do not publish to `jsDelivr` directly. Publish to npm, then `jsDelivr`
  mirrors the public package.

## Publish flow (maintainers)

```bash
cd packages/elementio
npm publish --access public --no-provenance
```

Note: no `jsDelivr` account is required. For provenance attestations, publish
from supported CI instead of local CLI.

## GhostOS subpath equivalent

If you already install `ghostos`, use:

```js
import { installElementIOBridge } from "ghostos/elementio";
```
