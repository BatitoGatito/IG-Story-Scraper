# IG Story Grabber Backend (Scraper)

This is the backend service for IG Story Grabber. It logs into Instagram, downloads stories for configured accounts, and exposes a Bun-powered HTTP API for the frontend to fetch/download stories.

## Features

- Scrapes Instagram stories for multiple target accounts
- Saves stories organized by user and date
- Exposes API endpoints for listing and downloading stories (per story, per day, per user, or all zipped)
- API secured with a Bearer token

## Requirements

- [Bun](https://bun.sh/) v1.3.3 or later
- Node.js compatible system

## Setup

1. **Install dependencies:**

   ```bash
   bun install
   ```

2. **Configure environment variables:**

   - Create a `.env` file in the `scraper/` directory (see below for example)
   - Required:
     - `API_SECRET` — Secret for securing API endpoints
     - (Optional) `PORT` — Port to run the API server (default: 9513)

   Example `.env`:

   ```env
   API_SECRET=changeme
   PORT=9513
   ```

3. **Configure Instagram accounts and targets:**
   - Edit `src/index.ts`:
     - Fill in the `accounts` array with your Instagram login(s)
     - Fill in the `targetUsernames` array with the usernames whose stories you want to scrape

## Running

```bash
bun run index.ts
```

This will:

- Start the scraper (runs every 60 minutes by default)
- Start the Bun API server (default port: 9513)

## API Endpoints

All endpoints require an `Authorization: Bearer <API_SECRET>` header.

- `GET /api/stories` — List all stories (JSON)
- `GET /api/download/story?user=...&date=...&file=...` — Download a single story file
- `GET /api/download/date?user=...&date=...` — Download all stories for a user on a date (ZIP)
- `GET /api/download/user?user=...` — Download all stories for a user (ZIP)
- `GET /api/download/all` — Download all stories (ZIP)

## Directory Structure

- `downloads/<user>/<YYYY-MM-DD>/<timestamp>.<ext>` — All stories are saved here

## Deployment Notes

- You can deploy this backend to any VPS, cloud VM, or Bun-compatible host
- Make sure the API is accessible to your frontend (set CORS if needed)
- Set the correct public API URL in your frontend's environment variables

## License

MIT
