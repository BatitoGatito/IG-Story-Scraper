import { serve } from "bun";
import fs from "fs";
import path from "path";
import JSZip from "jszip";

type StoryItem = {
  user: string;
  dateDir: string;
  file: string;
  path: string;
  date: string;
  timestamp: number;
};

export function runScraperAPI() {
  const PORT = Number(process.env.PORT || 9513);
  const EXPECTED_SECRET = process.env.API_SECRET || "changeme";
  const downloadsDir = path.join(process.cwd(), "downloads");

  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,OPTIONS",
    "Access-Control-Allow-Headers": "Authorization,Content-Type,Range",
    "Access-Control-Expose-Headers":
      "Content-Range,Accept-Ranges,Content-Length,Content-Type,Content-Disposition",
  };

  const options = () => new Response(null, { status: 204, headers: cors });

  function requireAuth(req: Request) {
    const authHeader = req.headers.get("authorization");
    if (!authHeader || authHeader !== `Bearer ${EXPECTED_SECRET}`) {
      return new Response("Unauthorized", { status: 401, headers: cors });
    }
    return null;
  }

  function safeSeg(s: string) {
    return !!s && !s.includes("..") && !s.includes("/") && !s.includes("\\");
  }

  function getMime(file: string) {
    const f = file.toLowerCase();
    if (f.endsWith(".mp4")) return "video/mp4";
    if (f.endsWith(".png")) return "image/png";
    if (f.endsWith(".webp")) return "image/webp";
    if (f.endsWith(".gif")) return "image/gif";
    if (f.endsWith(".jpg") || f.endsWith(".jpeg")) return "image/jpeg";
    return "application/octet-stream";
  }

  function listStories(): StoryItem[] {
    if (!fs.existsSync(downloadsDir)) return [];

    const users = fs.readdirSync(downloadsDir);
    const out: StoryItem[] = [];

    for (const user of users) {
      const userDir = path.join(downloadsDir, user);
      if (!fs.statSync(userDir).isDirectory()) continue;

      for (const dateDir of fs.readdirSync(userDir)) {
        const datePath = path.join(userDir, dateDir);
        if (!fs.existsSync(datePath) || !fs.statSync(datePath).isDirectory())
          continue;

        for (const file of fs.readdirSync(datePath)) {
          const ts = parseInt(file.split(".")[0] ?? "", 10);
          if (!Number.isFinite(ts)) continue;

          out.push({
            user,
            dateDir,
            file,
            path: `/downloads/${user}/${dateDir}/${file}`,
            date: new Date(ts * 1000).toISOString(),
            timestamp: ts,
          });
        }
      }
    }

    out.sort((a, b) => b.timestamp - a.timestamp);
    return out;
  }

  async function streamInlineWithRange(req: Request) {
    const url = new URL(req.url);
    const user = url.searchParams.get("user");
    const dateDir = url.searchParams.get("date");
    const file = url.searchParams.get("file");

    if (!user || !dateDir || !file)
      return new Response("Missing parameters", { status: 400, headers: cors });
    if (!safeSeg(user) || !safeSeg(dateDir) || !safeSeg(file))
      return new Response("Invalid parameters", { status: 400, headers: cors });

    const filePath = path.join(downloadsDir, user, dateDir, file);
    if (!fs.existsSync(filePath))
      return new Response("File not found", { status: 404, headers: cors });

    const bunFile = Bun.file(filePath);
    const size = bunFile.size;
    const mime = getMime(file);
    const isMp4 = mime === "video/mp4";

    if (!isMp4) {
      return new Response(bunFile, {
        status: 200,
        headers: {
          ...cors,
          "Content-Type": mime,
          "Content-Disposition": `inline; filename="${file}"`,
          "Cache-Control": "private, max-age=3600",
        },
      });
    }

    const range = req.headers.get("range");
    if (!range) {
      return new Response(bunFile, {
        status: 200,
        headers: {
          ...cors,
          "Content-Type": mime,
          "Content-Length": String(size),
          "Accept-Ranges": "bytes",
          "Content-Disposition": `inline; filename="${file}"`,
          "Cache-Control": "private, max-age=3600",
        },
      });
    }

    const m = /^bytes=(\d+)-(\d+)?$/.exec(range);
    if (!m)
      return new Response("Invalid Range", { status: 416, headers: cors });

    const start = Number(m[1]);
    const end = m[2] ? Number(m[2]) : size - 1;

    if (
      Number.isNaN(start) ||
      Number.isNaN(end) ||
      start > end ||
      start < 0 ||
      end >= size
    ) {
      return new Response("Range Not Satisfiable", {
        status: 416,
        headers: cors,
      });
    }

    const chunk = bunFile.slice(start, end + 1);
    return new Response(chunk, {
      status: 206,
      headers: {
        ...cors,
        "Content-Type": mime,
        "Content-Range": `bytes ${start}-${end}/${size}`,
        "Content-Length": String(end - start + 1),
        "Accept-Ranges": "bytes",
        "Content-Disposition": `inline; filename="${file}"`,
        "Cache-Control": "private, max-age=3600",
      },
    });
  }

  async function zipDate(user: string, dateDir: string) {
    const dirPath = path.join(downloadsDir, user, dateDir);
    if (!fs.existsSync(dirPath))
      return new Response("Directory not found", {
        status: 404,
        headers: cors,
      });

    const zip = new JSZip();
    for (const file of fs.readdirSync(dirPath)) {
      const fp = path.join(dirPath, file);
      if (!fs.statSync(fp).isFile()) continue;
      zip.file(file, await Bun.file(fp).arrayBuffer());
    }
    const zipped = await zip.generateAsync({ type: "uint8array" });
    return new Response(zipped, {
      status: 200,
      headers: {
        ...cors,
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${user}_${dateDir}.zip"`,
      },
    });
  }

  async function zipAll() {
    if (!fs.existsSync(downloadsDir))
      return new Response("No downloads found", { status: 404, headers: cors });

    const zip = new JSZip();
    for (const user of fs.readdirSync(downloadsDir)) {
      const userDir = path.join(downloadsDir, user);
      if (!fs.statSync(userDir).isDirectory()) continue;

      for (const dateDir of fs.readdirSync(userDir)) {
        const datePath = path.join(userDir, dateDir);
        if (!fs.existsSync(datePath) || !fs.statSync(datePath).isDirectory())
          continue;

        for (const file of fs.readdirSync(datePath)) {
          const fp = path.join(datePath, file);
          if (!fs.statSync(fp).isFile()) continue;
          zip.file(
            `${user}/${dateDir}/${file}`,
            await Bun.file(fp).arrayBuffer()
          );
        }
      }
    }

    const zipped = await zip.generateAsync({ type: "uint8array" });
    return new Response(zipped, {
      status: 200,
      headers: {
        ...cors,
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="all_stories.zip"`,
      },
    });
  }

  serve({
    port: PORT,
    routes: {
      "/api/stories": {
        OPTIONS: options,
        GET: async (req) => {
          const authFail = requireAuth(req);
          if (authFail) return authFail;
          const data = listStories();
          return new Response(JSON.stringify(data), {
            status: 200,
            headers: { ...cors, "Content-Type": "application/json" },
          });
        },
      },

      "/api/media/story": {
        OPTIONS: options,
        GET: async (req) => {
          const authFail = requireAuth(req);
          if (authFail) return authFail;
          return streamInlineWithRange(req);
        },
      },

      "/api/download/date": {
        OPTIONS: options,
        GET: async (req) => {
          const authFail = requireAuth(req);
          if (authFail) return authFail;

          const url = new URL(req.url);
          const user = url.searchParams.get("user");
          const dateDir = url.searchParams.get("date");
          if (!user || !dateDir)
            return new Response("Missing parameters", {
              status: 400,
              headers: cors,
            });
          if (!safeSeg(user) || !safeSeg(dateDir))
            return new Response("Invalid parameters", {
              status: 400,
              headers: cors,
            });

          return zipDate(user, dateDir);
        },
      },

      "/api/download/all": {
        OPTIONS: options,
        GET: async (req) => {
          const authFail = requireAuth(req);
          if (authFail) return authFail;
          return zipAll();
        },
      },

      "/api/download/user": {
        OPTIONS: options,
        GET: async (req) => {
          const authHeader = req.headers.get("authorization");
          const EXPECTED_SECRET = process.env.API_SECRET || "changeme";
          if (!authHeader || authHeader !== `Bearer ${EXPECTED_SECRET}`) {
            return new Response("Unauthorized", { status: 401 });
          }

          const url = new URL(req.url);
          const user = url.searchParams.get("user");
          if (!user) return new Response("Missing user", { status: 400 });

          const downloadsDir = path.join(process.cwd(), "downloads", user);
          if (!fs.existsSync(downloadsDir)) {
            return new Response("User not found", { status: 404 });
          }

          const zip = new JSZip();
          const dateDirs = fs.readdirSync(downloadsDir);

          for (const dateDir of dateDirs) {
            const datePath = path.join(downloadsDir, dateDir);
            if (!fs.statSync(datePath).isDirectory()) continue;

            const files = fs.readdirSync(datePath);
            for (const file of files) {
              const filePath = path.join(datePath, file);
              zip.file(
                `${dateDir}/${file}`,
                await Bun.file(filePath).arrayBuffer()
              );
            }
          }

          const zipped = await zip.generateAsync({ type: "uint8array" });
          return new Response(zipped, {
            status: 200,
            headers: {
              "Content-Type": "application/zip",
              "Content-Disposition": `attachment; filename="${user}_stories.zip"`,
            },
          });
        },
      },

      "/api/download/story": {
        OPTIONS: options,
        GET: async (req) => {
          const authFail = requireAuth(req);
          if (authFail) return authFail;

          const url = new URL(req.url);
          const user = url.searchParams.get("user");
          const dateDir = url.searchParams.get("date");
          const file = url.searchParams.get("file");

          if (!user || !dateDir || !file) {
            return new Response("Missing parameters", {
              status: 400,
              headers: cors,
            });
          }
          if (!safeSeg(user) || !safeSeg(dateDir) || !safeSeg(file)) {
            return new Response("Invalid parameters", {
              status: 400,
              headers: cors,
            });
          }

          const filePath = path.join(downloadsDir, user, dateDir, file);
          if (!fs.existsSync(filePath)) {
            return new Response("File not found", {
              status: 404,
              headers: cors,
            });
          }

          const mime = getMime(file);
          return new Response(Bun.file(filePath), {
            status: 200,
            headers: {
              ...cors,
              "Content-Type": mime,
              "Content-Disposition": `attachment; filename="${file}"`,
              "Cache-Control": "no-store",
            },
          });
        },
      },
    },
  });

  console.log(`[scraper-api] http://localhost:${PORT}`);
}
