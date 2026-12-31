import { tablesIn } from "./export-data"
import { projectTable } from "./dataset"
import { randomBytes } from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { renderCanvas } from "./render"
import { createStore } from "./store"

/** Print a saved, immutable in-memory snapshot. Never navigate to a caller-provided URL. */
export async function exportPdf(id:string, directory?:string) {
  const {canvas,revision,filePath:source} = await createStore(directory).read(id)
  for (const table of tablesIn(canvas)) {
    if(table.exportColumns) Object.assign(table,projectTable(table))
  }
  const {chromium} = await import("playwright-core").catch(()=>{
    throw Error("PDF export requires playwright-core in the host installation")
  })
  const browser=await chromium.launch({channel:process.env.CANVAS_BROWSER || "chrome",headless:true})
  try {
    const page=await browser.newPage({offline:true,colorScheme:"light",viewport:{width:720,height:1024}})
    const errors:string[]=[]
    page.on("pageerror",e=>errors.push(e.message))
    await page.emulateMedia({media:"print"})
    await page.evaluate(()=>Reflect.set(window,"__canvasPrint",true))
    await page.setContent(renderCanvas(canvas),{waitUntil:"load"})
    await page.evaluate(async()=>{
      const ready=Reflect.get(window,"__canvasReady")
      if (!ready) throw Error("Print view failed to initialize")
      await ready
      await document.fonts.ready
      await Promise.all(Array.from(document.images,img=>img.decode()))
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    })
    if(errors.length) throw Error("Print failed: "+errors.join(", "))
    const bytes=await page.pdf({
      format:"A4",printBackground:true,displayHeaderFooter:true,
      margin:{top:"15mm",bottom:"18mm",left:"14mm",right:"14mm"},
      headerTemplate:"<span></span>",
      footerTemplate:'<div style="display:flex;justify-content:space-between;width:100%;padding:0 14mm;font:10px Arial;color:#666"><span>A2Canvas · v'+revision+'</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
    })
    const filePath=path.join(path.dirname(source),id+"-v"+revision+"-"+randomBytes(4).toString("hex")+".pdf")
    await fs.writeFile(filePath,bytes,{flag:"wx"})
    return {id,revision,filePath,url:pathToFileURL(filePath).href,bytes:bytes.length}
  } finally {await browser.close()}
}
