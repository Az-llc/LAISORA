import { readFile } from "node:fs/promises";
import path from "node:path";

import { asObjectRecord, isObjectRecord } from "./object-record";

export type ViewPlacement = "panel" | "secondarySideBar" | "other";

const HOME_VIEW = "laisora.home";
const HOME_CONTAINER = "workbench.view.extension.laisora";
const BUILT_IN_CHAT_CONTAINER = "workbench.panel.chat";
const BUILT_IN_TERMINAL_CONTAINER = "terminal";
const DEFAULT_PROFILE = "__default__profile__";
const BUILT_IN_PROFILE_PREFIX = "builtin/";
const STATE_DB_BUSY_TIMEOUT_MS = 250;
const PLACEMENT_OF_LOCATION: Readonly<Record<number, ViewPlacement>> = { 1: "panel", 2: "secondarySideBar" };

export function homeViewPlacementIn(customizations: unknown): ViewPlacement {
  if (!isObjectRecord(customizations)) return "other";
  const { viewLocations, viewContainerLocations } = customizations;
  const moved = isObjectRecord(viewLocations) ? viewLocations[HOME_VIEW] : undefined;
  const container = typeof moved === "string" ? moved : HOME_CONTAINER;
  const location = isObjectRecord(viewContainerLocations) ? viewContainerLocations[container] : undefined;
  if (typeof location === "number") return PLACEMENT_OF_LOCATION[location] ?? "other";
  if (container === BUILT_IN_CHAT_CONTAINER || container.startsWith("workbench.views.service.auxiliarybar.")) return "secondarySideBar";
  if (container === BUILT_IN_TERMINAL_CONTAINER || container.startsWith("workbench.views.service.panel.") || container.startsWith("workbench.panel.")) return "panel";
  return "other";
}

export function profileStorageIn(windowStorage: unknown, workspaceUri: string | undefined): string | undefined {
  const storage = asObjectRecord(windowStorage);
  const profiles = (Array.isArray(storage?.userDataProfiles) ? storage.userDataProfiles : []).filter(isObjectRecord)
    .filter((profile) => typeof profile.location === "string" && !profile.location.startsWith(BUILT_IN_PROFILE_PREFIX));
  if (profiles.length === 0) return "globalStorage";
  const workspaces = asObjectRecord(asObjectRecord(storage?.profileAssociations)?.workspaces);
  const id = workspaceUri === undefined ? undefined : workspaces?.[workspaceUri];
  if (id === DEFAULT_PROFILE) return "globalStorage";
  const profile = profiles.find((candidate) => candidate.location === id);
  if (!profile) return undefined;
  return asObjectRecord(profile.useDefaultFlags)?.globalState === true ? "globalStorage" : path.join("profiles", String(id), "globalStorage");
}

export async function readHomeViewPlacement(extensionStorageDir: string, workspaceUri: string | undefined): Promise<ViewPlacement> {
  const userDir = path.join(extensionStorageDir, "..", "..");
  const profileStorage = profileStorageIn(JSON.parse(await readFile(path.join(userDir, "globalStorage", "storage.json"), "utf8")), workspaceUri);
  if (profileStorage === undefined) return "other";
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(path.join(userDir, profileStorage, "state.vscdb"), { readOnly: true, timeout: STATE_DB_BUSY_TIMEOUT_MS });
  try {
    const value = db.prepare("SELECT value FROM ItemTable WHERE key = ?").get("views.customizations")?.value;
    if (value === undefined || value === null) return "other";
    const text = value instanceof Uint8Array ? Buffer.from(value).toString("utf8") : String(value);
    return homeViewPlacementIn(JSON.parse(text));
  } finally {
    db.close();
  }
}
