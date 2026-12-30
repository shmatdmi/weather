import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

const MAX_READING_AGE_MS = 10 * 60 * 1000;

// One notification per low-pressure incident; persist the incident across restarts.
export class PressureAlerts {
  constructor({ stateFile, send, now = Date.now }) {
    this.stateFile = stateFile;
    this.send = send;
    this.now = now;
    this.low = false;
    this.loaded = false;
    this.pending = null;
  }

  async load() {
    if (this.loaded) return;
    try {
      const state = JSON.parse(await readFile(this.stateFile, "utf8"));
      if (typeof state.low !== "boolean") throw new Error("Invalid pressure alert state");
      this.low = state.low;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    this.loaded = true;
  }

  async save(low) {
    const tempFile = path.join(path.dirname(this.stateFile), `${path.basename(this.stateFile)}.${process.pid}.tmp`);
    await writeFile(tempFile, JSON.stringify({ low }) + "\n", { mode: 0o600 });
    await rename(tempFile, this.stateFile);
    this.low = low;
  }

  async observe({ pressure, time, online }) {
    if (this.pending) return this.pending;
    this.pending = this.check({ pressure, time, online }).finally(() => { this.pending = null; });
    return this.pending;
  }

  async check({ pressure, time, online }) {
    if (online === false || typeof pressure !== "number" || !Number.isFinite(pressure) || pressure < 0 ||
        typeof time !== "number" || !Number.isFinite(time) || time > this.now() + 60_000 || this.now() - time > MAX_READING_AGE_MS) return;
    await this.load();
    if (pressure >= 1.1 && this.low) {
      await this.save(false);
    } else if (pressure < 1 && !this.low) {
      await this.send({ pressure, time });
      await this.save(true);
    }
  }
}
