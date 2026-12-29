import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { skill } from "../../core/skill"

import { createV1Tools } from "./v1-tools"

// OpenCode 1.x loads every function this module exports as a plugin, so only the default export is here.

export default async function canvasPlugin() {
  // Written out so this file works on its own, wherever a host copies it.
  const skills = path.join(os.tmpdir(), "canvas-tool-skills")
  await fs.mkdir(path.join(skills, skill.id), { recursive: true })
  await fs.writeFile(path.join(skills, skill.id, "SKILL.md"), skill.source)
  return {
    tool: createV1Tools(),
    config: async (config: { skills?: { paths?: string[] } }) => {
      const current = config.skills ?? {}
      const paths = current.paths ?? []
      if (!paths.includes(skills)) config.skills = { ...current, paths: [...paths, skills] }
    },
  }
}
