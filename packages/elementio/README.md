# @ghostos/elementio

`@ghostos/elementio` is the reusable browser bridge for posting LEAF iframe UI
events (`elementio`, `iframeio`, and `screenio`) to a parent host.

## Install

```bash
npm i @ghostos/elementio
```

## ESM usage

```js
import { installElementIOBridge } from "@ghostos/elementio";

installElementIOBridge({
  id: "my-iframe",
  targetOrigin: "https://www.leafgon.com",
});

doelementio({ _bname: "clicked", _content: { section: "hero" } });
```

## Native browser module usage (no npm install)

```html
<script type="module">
  import { installElementIOBridge } from "https://esm.sh/@ghostos/elementio";

  installElementIOBridge({
    id: "my-iframe",
    targetOrigin: "https://www.leafgon.com",
  });

  window.doelementio({ _bname: "ready", _content: {} });
</script>
```

## GhostOS subpath equivalent

If you already install `ghostos`, use:

```js
import { installElementIOBridge } from "ghostos/elementio";
```
