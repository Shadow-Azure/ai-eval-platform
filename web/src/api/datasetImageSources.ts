import { request } from "./evaluations";

/** #481: editable pull credentials for one source. The API never echoes the
 * stored password back — GET responses carry ``has_auth`` instead, and saving
 * an empty ``password`` keeps the stored secret for that source name. */
export interface DatasetImageSourceAuth {
  username: string;
  /** Empty = keep the stored password (or unset for a brand-new credential). */
  password?: string;
}

export interface DatasetImageSource {
  name: string;
  registry: string;
  prefix: string;
  enabled: boolean;
  is_default?: boolean;
  /** True when the stored source has credentials (the password is withheld). */
  has_auth?: boolean;
  /** Local form state only; never present on API responses. */
  auth?: DatasetImageSourceAuth | null;
}

export interface DatasetImageSourcesView {
  defaults: DatasetImageSource[];
  override: DatasetImageSource[];
  effective: DatasetImageSource[];
  using_override: boolean;
  updated_by: string | null;
  updated_at: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseSource(value: unknown): DatasetImageSource {
  if (!isRecord(value)) {
    return { name: "", registry: "", prefix: "", enabled: true };
  }
  const authRaw = isRecord(value.auth) ? value.auth : null;
  return {
    name: typeof value.name === "string" ? value.name : "",
    registry: typeof value.registry === "string" ? value.registry : "",
    prefix: typeof value.prefix === "string" ? value.prefix : "",
    enabled: value.enabled !== false,
    is_default: value.is_default === true,
    has_auth: value.has_auth === true,
    // The stored username comes back so an edit can keep the credential by
    // sending the same username with an empty password; the password never
    // does.
    auth: value.has_auth === true && authRaw
      ? {
          username: typeof authRaw.username === "string" ? authRaw.username : "",
          password: "",
        }
      : undefined,
  };
}

function parseView(payload: unknown): DatasetImageSourcesView {
  const data = isRecord(payload) ? payload : {};
  return {
    defaults: Array.isArray(data.defaults) ? data.defaults.map(parseSource) : [],
    override: Array.isArray(data.override) ? data.override.map(parseSource) : [],
    effective: Array.isArray(data.effective) ? data.effective.map(parseSource) : [],
    using_override: data.using_override === true,
    updated_by: typeof data.updated_by === "string" ? data.updated_by : null,
    updated_at: typeof data.updated_at === "string" ? data.updated_at : null,
  };
}

/** Build the PUT payload for one source. ``auth === undefined`` omits the key
 * (no credentials, nothing to keep); ``null`` clears stored credentials; an
 * object with an empty password asks the backend to keep the stored secret. */
function sourcePayload(source: DatasetImageSource) {
  const base: Record<string, unknown> = {
    name: source.name,
    registry: source.registry,
    prefix: source.prefix,
    enabled: source.enabled,
  };
  if (source.auth !== undefined) {
    base.auth =
      source.auth === null
        ? null
        : { username: source.auth.username, password: source.auth.password ?? "" };
  }
  return base;
}

export async function fetchDatasetImageSources(signal?: AbortSignal): Promise<DatasetImageSourcesView> {
  return parseView(
    await request("/api/v1/settings/dataset-image-sources", { signal }),
  );
}

export async function saveDatasetImageSources(
  sources: DatasetImageSource[],
): Promise<DatasetImageSourcesView> {
  return parseView(
    await request("/api/v1/settings/dataset-image-sources", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sources: sources.map(sourcePayload),
      }),
    }),
  );
}

export async function resetDatasetImageSources(): Promise<DatasetImageSourcesView> {
  return parseView(
    await request("/api/v1/settings/dataset-image-sources", { method: "DELETE" }),
  );
}
