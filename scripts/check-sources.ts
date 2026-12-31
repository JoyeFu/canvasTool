import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"

async function check(directory: string): Promise<void> {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name)
    if (entry.isDirectory()) await check(file)
    if (/\.[mc]?jsx?$/i.test(entry.name)) throw Error("Use TypeScript for source files: " + file)
    if (entry.name.endsWith(".html")) {
      const template = await readFile(file, "utf8")
      for (const tag of template.matchAll(/<script\b[^>]*>/gi)) {
        if (!/\stype=["']application\/json["']/i.test(tag[0]))
          throw Error("Move executable scripts to src/browser: " + file)
      }
    }
  }
}

for (const directory of ["src", "examples", "scripts", "test"]) await check(directory)
