# Browser libraries

These are local browser ES modules and fonts. The Julia build reads them directly. Keep each license and notice with its corresponding asset.

| Asset | Source | Contents |
|---|---|---|
| babylon.js | Babylon.js core 9.40.0 | Engine, NullEngine, scene, arc rotate camera, mesh and vertex data, shader material, vector and color math, line builder, constants and ray picking |
| icons.js | Lucide 0.544.0 | Icon creation and the icons used in app.ts |
| msgpack.js | MessagePack 3.1.3 | Browser encoder and decoder |
| inter.woff2 | Fontsource Variable Inter 5.3.2 | Latin, variable weight |
| plex.woff2 | Fontsource IBM Plex Mono 5.3.2 | Latin, regular |

The JavaScript modules are minified browser subsets of the upstream distributions. Application code lives in the editable TypeScript files one directory above.
