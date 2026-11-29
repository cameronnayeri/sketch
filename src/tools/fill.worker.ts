/// <reference lib="webworker" />
import { floodFill, type FillParams } from './fill';

self.onmessage = (e: MessageEvent<FillParams & { id: number; same: boolean }>) => {
  const msg = e.data;
  const params: FillParams = { ...msg, target: msg.same ? msg.dest : msg.target };
  const res = floodFill(params);
  if (!res) {
    (self as unknown as Worker).postMessage({ id: msg.id, res: null });
    return;
  }
  (self as unknown as Worker).postMessage({ id: msg.id, res }, [res.data.buffer]);
};
