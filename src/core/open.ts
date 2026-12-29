import { spawn } from "node:child_process"

/** Opens a local file with the system's default application. */
export function openInBrowser(filePath: string) {
  return new Promise<void>((resolve, reject) => {
    const [command, args] =
      process.platform === "win32"
        ? ["explorer.exe", [filePath]]
        : process.platform === "darwin"
          ? ["open", [filePath]]
          : ["xdg-open", [filePath]]
    const child = spawn(command, args, { detached: true, stdio: "ignore" })
    child.once("error", reject)
    child.once("spawn", () => {
      child.unref()
      resolve()
    })
  })
}
