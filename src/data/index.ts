import type { AppIdentityDataset } from "../model.ts";
import { ANDROID } from "./android.ts";
import { APP_IDS } from "./ids.ts";
import { IOS } from "./ios.ts";
import { MACOS } from "./macos.ts";
import { STEAM } from "./steam.ts";
import { URLS } from "./url.ts";
import { WINDOWS_APP } from "./windows-app.ts";
import { WINDOWS_EXE } from "./windows-exe.ts";
import { WINGET } from "./winget.ts";

export { ANDROID, APP_IDS, IOS, MACOS, STEAM, URLS, WINDOWS_APP, WINDOWS_EXE, WINGET };

/**
 * The whole bundled dataset: the registry and every source. Consumers that
 * need only some sources import them one by one
 * (`@sapphire/app-identity/data/windows-exe`, …) and build their catalog
 * from those.
 */
export const APP_IDENTITY_DATASET: AppIdentityDataset = {
  ids: APP_IDS,
  sources: { "windows-exe": WINDOWS_EXE, "windows-app": WINDOWS_APP, steam: STEAM, url: URLS, android: ANDROID, ios: IOS, macos: MACOS, winget: WINGET }
};
