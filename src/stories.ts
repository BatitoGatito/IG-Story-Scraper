import { IgApiClient } from "instagram-private-api";
import path from "node:path";
import fs from "node:fs";
import { downloadFile } from "./utils/download";

type DownloadStoriesOpts = {
  downloadsRoot?: string;
  maxPerRun?: number;
};

function toDateDirFromSeconds(tsSec: number) {
  const d = new Date(tsSec * 1000);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
}

function fileExists(p: string) {
  try {
    fs.accessSync(p, fs.constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

function pickBestCandidateUrl(candidates?: Array<{ url: string }>) {
  if (!candidates?.length) return null;
  return candidates[0]?.url ?? null;
}

function getStoryMedia(
  item: any
): Array<{ url: string; ext: ".mp4" | ".jpg"; key: string }> {
  if (Array.isArray(item.carousel_media) && item.carousel_media.length) {
    const out: Array<{ url: string; ext: ".mp4" | ".jpg"; key: string }> = [];
    item.carousel_media.forEach((m: any, idx: number) => {
      const videoUrl = m.video_versions?.[0]?.url;
      const imageUrl = pickBestCandidateUrl(m.image_versions2?.candidates);
      const url = videoUrl || imageUrl;
      if (!url) return;
      out.push({
        url,
        ext: videoUrl ? ".mp4" : ".jpg",
        key: `c${idx + 1}`,
      });
    });
    return out;
  }

  const videoUrl = item.video_versions?.[0]?.url;
  const imageUrl = pickBestCandidateUrl(item.image_versions2?.candidates);
  const url = videoUrl || imageUrl;
  if (!url) return [];

  return [
    {
      url,
      ext: videoUrl ? ".mp4" : ".jpg",
      key: "m1",
    },
  ];
}

export async function downloadStories(
  ig: IgApiClient,
  targetUsername: string,
  opts: DownloadStoriesOpts = {}
) {
  const downloadsRoot = opts.downloadsRoot ?? "downloads";

  const userId = await ig.user.getIdByUsername(targetUsername);
  const reelsFeed = ig.feed.reelsMedia({ userIds: [userId] });

  const reels = await reelsFeed.items();
  if (!reels.length) {
    console.log(`[stories] No stories found for ${targetUsername}`);
    return { downloaded: 0, skipped: 0 };
  }

  let downloaded = 0;
  let skipped = 0;

  for (const item of reels) {
    const tsSecRaw = item?.taken_at;

    if (!Number.isFinite(tsSecRaw)) {
      console.warn(
        `[stories] Missing taken_at for ${targetUsername}, skipping item`
      );
      continue;
    }

    const tsSec = Number(tsSecRaw);
    const dateDir = toDateDirFromSeconds(tsSec);

    const dir = path.join(downloadsRoot, targetUsername, dateDir);
    ensureDir(dir);

    const media = getStoryMedia(item);
    if (!media.length) continue;

    for (const m of media) {
      const baseName = `${tsSec}_${m.key}`;
      const filename = path.join(dir, `${baseName}${m.ext}`);

      if (fileExists(filename)) {
        skipped++;
        continue;
      }

      console.log(`[stories] Downloading ${targetUsername} -> ${filename}`);
      try {
        await downloadFile(m.url, filename);
        downloaded++;
      } catch (err) {
        console.error(
          `[stories] Failed download for ${targetUsername}: ${filename}`,
          err
        );
      }

      if (opts.maxPerRun && downloaded >= opts.maxPerRun) {
        console.log(
          `[stories] maxPerRun reached (${opts.maxPerRun}), stopping`
        );
        return { downloaded, skipped };
      }
    }
  }

  console.log(
    `[stories] Done for ${targetUsername}. Downloaded=${downloaded}, skipped=${skipped}`
  );
  return { downloaded, skipped };
}
