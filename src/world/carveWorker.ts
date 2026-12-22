import { buffersOf, runJob, type Job } from "./carveJobs.ts";

self.onmessage = (event: MessageEvent<{ id: number; job: Job }>) => {
  const { id, job } = event.data;
  const result = runJob(job);
  (self as unknown as Worker).postMessage({ id, result }, buffersOf(result));
};
