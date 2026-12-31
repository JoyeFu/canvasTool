// Load the built package so examples exercise bundled assets.
const url = new URL("../dist/index.js", import.meta.url)
export const runtime: typeof import("../src/index") = await import(url.href)
