import type { Job, JobResult } from "./carveJobs.ts";

/**
 * Carving a body takes seconds of arithmetic: it is done away from the page, on a few threads that close when there is
 * nothing left to carve. Hands go first, they are under the player's eyes.
 */
type Task = { job: Job; done: (result: never) => void; failed: (error: Error) => void };

const queue: Task[] = [];
const threads: { worker: Worker; task: Task | null }[] = [];
let closing = 0;
let serial = 0;
const most = () => Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 4) / 2)));

function next(thread: (typeof threads)[number]) {
  const urgent = queue.findIndex((t) => t.job.what === "hand");
  thread.task = queue.splice(urgent < 0 ? 0 : urgent, 1)[0] ?? null;
  if (thread.task) thread.worker.postMessage({ id: ++serial, job: thread.task.job });
  else if (threads.every((t) => !t.task)) closing = window.setTimeout(() => threads.splice(0).forEach((t) => t.worker.terminate()), 20000);
}

export function carve<J extends Job>(job: J): Promise<JobResult<J>> {
  return new Promise((done, failed) => {
    clearTimeout(closing);
    queue.push({ job, done: done as Task["done"], failed });
    let thread = threads.find((t) => !t.task);
    if (!thread && threads.length < most()) {
      const made = { worker: new Worker(new URL("./carveWorker.ts", import.meta.url), { type: "module" }), task: null as Task | null };
      made.worker.onmessage = (event: MessageEvent<{ result: never }>) => {
        const task = made.task;
        next(made);
        task?.done(event.data.result);
      };
      made.worker.onerror = (event) => {
        const task = made.task;
        next(made);
        task?.failed(new Error(event.message));
      };
      threads.push(made);
      thread = made;
    }
    if (thread) next(thread);
  });
}
