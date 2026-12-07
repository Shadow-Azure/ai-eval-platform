# [m8-499] Merge the VPC callback binding into the base compose and make it observable

English | [中文](m8-vpc-callback-binding.md)

```yaml flow
kind: issue
milestone: m8
priority: P2
status: in-progress
scope:
  - .agents/flow/issues/m8-vpc-callback-binding.*
  - backend/**
  - tests/**
  - docs/**
  - deploy/**
  - web/**
  - .github/**
  - plans/**
adr: []
github:
  number: 499
  url: https://github.com/Shadow-Azure/ai-eval-platform/issues/499
```

## Background

After the production API container was rebuilt on 2026-12-07 it kept only `127.0.0.1:8000` and lost the VPC callback entry. Spot cloud-init could not download the runner archive, the capacity controller reclaimed a batch of instances with `register_timeout` every 20 minutes, and evaluations stayed in `capacity_waiting`. The old implementation kept the VPC binding in an optional `deploy/docker-compose.vpc.yml`, and both health checks and operations looked only at loopback, so the failure stayed silent.

## Goals

- The base production compose declares both the loopback and the `API_BIND_ADDRESS` (VPC) ports, so any legal single-file compose rebuild cannot produce a loopback-only API.
- The deploy validates the VPC callback address after the readiness check; operations status shows whether `RUNNER_CALLBACK_BASE_URL` is reachable and degrades overall when it is not.
- A capacity scan that has queue demand and a scale-up action but no live runner probes the callback; when unreachable it records `runner_callback_unreachable` as the pool reason and writes a resource-event alert.
- api/worker add `restart: unless-stopped` so a process crash does not become a long scheduling outage.

## Approach

- `deploy/docker-compose.prod.yml` publishes `127.0.0.1:8000` and `${API_BIND_ADDRESS:?...}:8000` on the api; delete `deploy/docker-compose.vpc.yml`; `deploy/common.sh` keeps only the base compose and rejects an empty or loopback address.
- `deploy/deploy.sh` curls the VPC address's `/readyz` after `wait_ready` and rolls back on failure.
- Add a `backend/app/services/runner_callback.py` probe helper; `/api/v1/operations/status` returns a `runner_callback` service and detail; the capacity controller calls the same helper on the scale-up/timeout paths and records a `resource.runner_callback.unreachable` audit event.
- `deploy-contract` tests assert both host bindings in the base compose and run `docker compose config` with a test VPC IP.

## Acceptance

- `node --test tests/deploy/*.test.mjs` passes; `docker compose config` emits one host binding each for `127.0.0.1` and the test VPC IP.
- Backend pytest covers the probe helper, the operations degradation and the capacity reason/event.
- `npm run lint:docs` / `npm run verify:docs` pass; the PR description records verification and limitations.
