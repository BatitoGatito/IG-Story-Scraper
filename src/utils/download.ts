import axios from "axios";
import fs from "node:fs";
import path from "node:path";

type DownloadOpts = {
  timeoutMs?: number;
  retries?: number;
};

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function downloadFile(
  url: string,
  outputPath: string,
  opts: DownloadOpts = {}
) {
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const retries = opts.retries ?? 3;

  const tmpPath = `${outputPath}.part`;

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      await fs.promises.mkdir(path.dirname(outputPath), { recursive: true });

      const response = await axios.get(url, {
        responseType: "stream",
        timeout: timeoutMs,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36",
        },
      });

      await new Promise<void>((resolve, reject) => {
        const writer = fs.createWriteStream(tmpPath, { flags: "w" });
        response.data.pipe(writer);

        writer.on("finish", resolve);
        writer.on("error", reject);
        response.data.on("error", reject);
      });

      const stat = await fs.promises.stat(tmpPath);
      if (stat.size === 0) {
        throw new Error("Downloaded file is empty");
      }

      await fs.promises.rename(tmpPath, outputPath);
      return;
    } catch (err) {
      try {
        await fs.promises.unlink(tmpPath);
      } catch {}

      if (attempt >= retries) {
        throw err;
      }

      await sleep(500 * attempt);
    }
  }
}
