from __future__ import annotations

from fastapi.testclient import TestClient


def test_get_returns_deploy_defaults(client: TestClient, configure_settings) -> None:
    configure_settings(DATASET_IMAGE_REGISTRIES="docker.io,docker.1panel.live")
    response = client.get("/api/v1/settings/dataset-image-sources")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["using_override"] is False
    assert [item["registry"] for item in body["effective"]] == [
        "registry-1.docker.io",
        "docker.1panel.live",
    ]
    assert all(item["is_default"] for item in body["effective"])


def test_put_saves_ordered_override_and_delete_resets(
    client: TestClient, configure_settings
) -> None:
    configure_settings(DATASET_IMAGE_REGISTRIES="docker.io")
    payload = {
        "sources": [
            {
                "name": "1Panel",
                "registry": "docker.1panel.live",
                "prefix": "",
                "enabled": True,
            },
            {
                "name": "Docker Hub",
                "registry": "docker.io",
                "prefix": "",
                "enabled": False,
            },
        ]
    }
    saved = client.put("/api/v1/settings/dataset-image-sources", json=payload)
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["using_override"] is True
    assert body["updated_by"]
    assert [item["registry"] for item in body["effective"]] == [
        "docker.1panel.live",
        "registry-1.docker.io",
    ]
    assert body["effective"][0]["enabled"] is True
    assert body["effective"][1]["enabled"] is False

    fetched = client.get("/api/v1/settings/dataset-image-sources").json()
    assert fetched["using_override"] is True
    assert fetched["effective"][0]["name"] == "1Panel"

    reset = client.delete("/api/v1/settings/dataset-image-sources")
    assert reset.status_code == 200, reset.text
    assert reset.json()["using_override"] is False
    assert reset.json()["effective"][0]["registry"] == "registry-1.docker.io"


def test_put_rejects_duplicate_or_empty_sources(client: TestClient) -> None:
    duplicate = {
        "sources": [
            {"name": "A", "registry": "docker.io", "enabled": True},
            {"name": "B", "registry": "docker.io", "enabled": True},
        ]
    }
    response = client.put("/api/v1/settings/dataset-image-sources", json=duplicate)
    assert response.status_code == 422

    empty = {"sources": []}
    response = client.put("/api/v1/settings/dataset-image-sources", json=empty)
    assert response.status_code == 422


# ---------------------------------------------------------------------------
# #481: per-source pull credentials (stored server-side, never echoed)
# ---------------------------------------------------------------------------


def test_put_stores_auth_and_get_masks_the_password(
    client: TestClient, configure_settings
) -> None:
    configure_settings(DATASET_IMAGE_REGISTRIES="docker.io")
    payload = {
        "sources": [
            {
                "name": "ACR",
                "registry": "registry.example.cn",
                "prefix": "",
                "enabled": True,
                "auth": {"username": "puller", "password": "secret-token"},
            },
        ]
    }
    saved = client.put("/api/v1/settings/dataset-image-sources", json=payload)
    assert saved.status_code == 200, saved.text
    body = saved.json()
    acr = body["effective"][0]
    assert acr["has_auth"] is True
    assert acr["auth"] == {"username": "puller"}
    assert "secret-token" not in saved.text

    fetched = client.get("/api/v1/settings/dataset-image-sources")
    assert fetched.status_code == 200
    fetched_body = fetched.json()
    assert "secret-token" not in fetched_body
    assert fetched_body["effective"][0]["has_auth"] is True
    assert fetched_body["effective"][0]["auth"] == {"username": "puller"}


def test_put_blank_password_keeps_the_stored_secret(
    client: TestClient, configure_settings
) -> None:
    configure_settings(DATASET_IMAGE_REGISTRIES="docker.io")
    payload = {
        "sources": [
            {
                "name": "ACR",
                "registry": "registry.example.cn",
                "auth": {"username": "puller", "password": "secret-token"},
            },
        ]
    }
    saved = client.put("/api/v1/settings/dataset-image-sources", json=payload)
    assert saved.status_code == 200, saved.text

    # The console re-sends the prefilled username with a blank password after
    # an unrelated edit; the stored secret must survive the round trip.
    edit = {
        "sources": [
            {
                "name": "ACR",
                "registry": "registry.example.cn",
                "prefix": "",
                "enabled": True,
                "auth": {"username": "puller", "password": ""},
            },
        ]
    }
    updated = client.put("/api/v1/settings/dataset-image-sources", json=edit)
    assert updated.status_code == 200, updated.text
    assert updated.json()["effective"][0]["has_auth"] is True


def test_put_auth_without_username_is_rejected(client: TestClient) -> None:
    payload = {
        "sources": [
            {
                "name": "ACR",
                "registry": "registry.example.cn",
                "auth": {"username": "", "password": "secret-token"},
            },
        ]
    }
    response = client.put("/api/v1/settings/dataset-image-sources", json=payload)
    # Pydantic rejects the empty username before the service-level validation.
    assert response.status_code == 422


def test_put_null_auth_clears_stored_credentials(
    client: TestClient, configure_settings
) -> None:
    configure_settings(DATASET_IMAGE_REGISTRIES="docker.io")
    payload = {
        "sources": [
            {
                "name": "ACR",
                "registry": "registry.example.cn",
                "auth": {"username": "puller", "password": "secret-token"},
            },
        ]
    }
    client.put("/api/v1/settings/dataset-image-sources", json=payload)
    cleared = client.put(
        "/api/v1/settings/dataset-image-sources",
        json={
            "sources": [
                {
                    "name": "ACR",
                    "registry": "registry.example.cn",
                    "prefix": "",
                    "enabled": True,
                    "auth": None,
                },
            ]
        },
    )
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["effective"][0]["has_auth"] is False
