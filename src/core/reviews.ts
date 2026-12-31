import { randomUUID } from "node:crypto"
import { z } from "zod"
import { editInput, locateText, previewEdit } from "./edit"
import { reduceSurface, snapshot, type Surface, type Snapshot } from "./surface"

const message=z.string().trim().min(1).max(4000)
const anchor=editInput.omit({replacement:true})
const target=z.object({revision:editInput.shape.revision,threadId:z.string().uuid(),version:z.number().int().positive()})
export const reviewCommand=z.discriminatedUnion("action",[
  anchor.extend({action:z.literal("comment"),message}).strict(),
  anchor.extend({action:z.literal("suggest"),message,replacement:editInput.shape.replacement}).strict(),
  target.extend({action:z.literal("reply"),message}).strict(),
  target.extend({action:z.enum(["accept","reject","resolve","reopen"])}).strict(),
])
type Command=z.infer<typeof reviewCommand>
type Actor="agent"|"editor"
export interface Thread {
  threadId:string
  version:number
  revision:number
  component:string
  original:string
  start:number
  replacement?:string
  state:"open"|"accepted"|"rejected"|"resolved"
  events:{action:Command["action"];actor:Actor;at:string;revision:number;message?:string}[]
}

type RecordState={id:string;revision:number;canvas:Snapshot;surface?:Surface|null;threads?:Thread[]}
export function updateReviews(current:RecordState,cmd:Command,actor:Actor) {
  if (cmd.revision!==current.revision) throw Error("Revision conflict")
  const threads=current.threads ??= []
  let thread:Thread
  if ("original" in cmd) {
    const {start}=locateText(current,cmd)
    if (cmd.action==="suggest") previewEdit(current,cmd)
    thread={threadId:randomUUID(),version:0,state:"open",component:cmd.component,revision:cmd.revision,
      start,original:cmd.original,events:[],...(cmd.action==="suggest" && {replacement:cmd.replacement})}
    threads.unshift(thread)
  } else {
    const found=threads.find(t=>t.threadId===cmd.threadId)
    if (!found || found.version!==cmd.version) throw Error("Thread conflict")
    thread=found
    const suggestion=thread.replacement!==undefined
    if (cmd.action==="reopen") {
      if (thread.state!=="resolved") throw Error("Invalid review transition")
      thread.state="open"
    } else {
      if (thread.state!=="open") throw Error("Thread conflict")
      if (cmd.action==="accept" || cmd.action==="reject") {
        if (!suggestion) throw Error("Expected suggestion")
        if (cmd.action==="accept") {
          const {apply}=previewEdit(current,{...thread,replacement:thread.replacement!})
          current.surface=reduceSurface(current.surface!,apply.messages)
          current.canvas=snapshot(current.canvas.title,current.surface)
          current.revision++
          thread.state="accepted"
        } else thread.state="rejected"
      } else if (cmd.action==="resolve") {
        if (suggestion) throw Error("Expected comment")
        thread.state="resolved"
      }
    }
  }
  thread.version++
  thread.events.push({action:cmd.action,actor,revision:current.revision,at:new Date().toISOString(),
    ...("message" in cmd && {message:cmd.message})})
  if (Buffer.byteLength(JSON.stringify(threads))>4000000 && ("message" in cmd || cmd.action==="reopen")) throw Error("Review storage limit")
  return {revision:current.revision,thread}
}
