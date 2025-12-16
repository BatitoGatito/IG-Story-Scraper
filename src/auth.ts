import {
  IgApiClient,
  IgLoginTwoFactorRequiredError,
} from "instagram-private-api";
import fs from "node:fs/promises";

type Prompt2FA = (username: string) => Promise<string>;

type LoginOpts = {
  sessionFile?: string;
  onChallenge?: (username: string) => void;
  debug?: boolean;
};

async function tryLoadSession(ig: IgApiClient, sessionFile?: string) {
  if (!sessionFile) return false;
  try {
    const raw = await fs.readFile(sessionFile, "utf8");
    const state = JSON.parse(raw);
    await ig.state.deserialize(state);
    return true;
  } catch {
    return false;
  }
}

async function saveSession(ig: IgApiClient, sessionFile?: string) {
  if (!sessionFile) return;
  const state = await ig.state.serialize();
  delete (state as any).constants;
  await fs.mkdir(require("node:path").dirname(sessionFile), {
    recursive: true,
  });
  await fs.writeFile(sessionFile, JSON.stringify(state, null, 2), "utf8");
}

function isChallengeError(err: any) {
  return Boolean(
    err?.response?.body?.challenge ||
      err?.response?.body?.message === "challenge_required"
  );
}

async function safePreLoginFlow(ig: IgApiClient) {
  try {
    await ig.simulate.preLoginFlow();
  } catch (err: any) {
    if (err?.name === "IgNotFoundError" || err?.response?.statusCode === 404) {
      console.warn("[ig] preLoginFlow 404 ignored");
      return;
    }
    throw err;
  }
}

async function safePostLoginFlow(ig: IgApiClient) {
  try {
    await ig.simulate.postLoginFlow();
  } catch (err: any) {
    if (err?.name === "IgNotFoundError" || err?.response?.statusCode === 404) {
      console.warn("[ig] postLoginFlow 404 ignored");
      return;
    }
    throw err;
  }
}

export async function loginAndGetIgClient(
  username: string,
  password: string,
  prompt2FACode: Prompt2FA,
  opts: LoginOpts = {}
): Promise<IgApiClient> {
  const ig = new IgApiClient();

  ig.state.generateDevice(username);

  await safePreLoginFlow(ig);

  const loaded = await tryLoadSession(ig, opts.sessionFile);

  if (opts.debug) {
    ig.request.end$.subscribe((res) => {
      const status = (res as any)?.statusCode;
      if (status) console.log("[ig] status:", status);
    });
  }

  if (loaded) {
    try {
      await ig.account.currentUser();
      return ig;
    } catch {}
  }

  try {
    await ig.account.login(username, password);
    await safePostLoginFlow(ig);
    await saveSession(ig, opts.sessionFile);
    return ig;
  } catch (err: any) {
    if (isChallengeError(err)) {
      opts.onChallenge?.(username);
      throw new Error(
        `Instagram challenge required for ${username}. Verify in the Instagram app, then rerun.`
      );
    }

    if (
      err instanceof IgLoginTwoFactorRequiredError ||
      err?.response?.body?.two_factor_required
    ) {
      const body = err?.response?.body;
      const twoFactorIdentifier =
        body?.two_factor_info?.two_factor_identifier ||
        body?.two_factor_identifier;
      if (!twoFactorIdentifier) throw err;

      const code = await prompt2FACode(username);

      await ig.account.twoFactorLogin({
        username,
        verificationCode: code,
        twoFactorIdentifier,
        verificationMethod: "1",
        trustThisDevice: "1",
      });

      await safePostLoginFlow(ig);
      await saveSession(ig, opts.sessionFile);
      return ig;
    }

    throw err;
  }
}
