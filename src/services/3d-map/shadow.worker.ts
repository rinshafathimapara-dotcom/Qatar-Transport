import { calculateShadows } from "./shadows";

self.onmessage = ({ data }: MessageEvent<{ id: number; args: Parameters<typeof calculateShadows> }>) => {
  try {
    self.postMessage({ id: data.id, result: calculateShadows(...data.args) });
  } catch {
    self.postMessage({ id: data.id, error: "Shadow geometry could not be calculated for this view." });
  }
};
