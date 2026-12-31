import fs from "node:fs/promises"

const here = "src/adapter/opencode"

export async function build(out: string, bundle: (entry: string, outfile: string) => Promise<unknown>) {
  await bundle(`${here}/v1.ts`, `${out}/v1/index.js`)
  await bundle(`${here}/v2.ts`, `${out}/v2/index.js`)
  // suite-code packages a plugin directory whose entry is under src/.
  await fs.cp(`${out}/v1/index.js`, `${out}/suite-code/src/index.js`)
  await fs.copyFile(`${here}/suite-code.json`, `${out}/suite-code/package.json`)
}
