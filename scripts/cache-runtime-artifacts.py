#!/usr/bin/env python3
"""Mirror declared runtime CLI artifacts into the private OSS bucket (#446).

Reads the same ``RUNTIME_ARTIFACTS`` JSON as the API and the deploy pipeline.
Each entry is ``{"filename", "sha256", "url"}``; the object key is
``runtime-artifacts/<sha256>/<filename>``. An existing object is reused, a
missing one is downloaded from the upstream URL and only uploaded when its
sha256 matches the declared digest. The script prints filenames and sizes, never
credentials or signed URLs.
"""

from __future__ import annotations

import sys

from app.config import get_settings
from app.services.asset_artifacts import (
    RuntimeArtifactError,
    ensure_runtime_artifact,
    parse_runtime_artifacts,
)
from app.services.object_store import object_store_from_settings


def main() -> int:
    settings = get_settings()
    try:
        artifacts = parse_runtime_artifacts(settings.runtime_artifacts)
    except RuntimeArtifactError as error:
        print(f"invalid RUNTIME_ARTIFACTS: {error}", file=sys.stderr)
        return 2
    if not artifacts:
        print("runtime artifact cache: no RUNTIME_ARTIFACTS configured; nothing to do")
        return 0
    missing_url = [artifact.filename for artifact in artifacts if not artifact.url]
    if missing_url:
        print(
            "runtime artifact cache: url is required to warm the cache for "
            + ", ".join(missing_url),
            file=sys.stderr,
        )
        return 2
    store = object_store_from_settings(settings)
    if store is None:
        print("object storage is not configured (S3_ENDPOINT/S3_BUCKET/keys)", file=sys.stderr)
        return 1
    for artifact in artifacts:
        try:
            result = ensure_runtime_artifact(
                store,
                artifact,
                prefix=settings.runtime_artifact_prefix,
            )
        except RuntimeArtifactError as error:
            print(f"runtime artifact cache failed: {error}", file=sys.stderr)
            return 1
        state = "uploaded" if result.uploaded else "hit"
        print(
            f"runtime artifact: {state} filename={result.filename} "
            f"sha256={result.sha256} size={result.size}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
