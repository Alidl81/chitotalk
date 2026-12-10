# Matrix voice room identifier compatibility

Matrix room version 12 uses hash-based room IDs without a server-name
suffix. Earlier versions use a server-name suffix. The voice API accepts
both forms and still asks Synapse to verify the Matrix device, joined
membership, and invite-only room policy before issuing a scoped LiveKit
token. The change preserves Matrix encryption, session storage, and
existing IDs. It requires no database migration.

[Matrix room version 12](https://spec.matrix.org/v1.18/rooms/v12/)

The local suite passed all 18 mocked backend contract tests. The new
test covers a valid room ID without a domain, an invalid identifier, and
membership denial. A synthetic benchmark issued three runs of 250
legacy-room requests after 25 warm-up requests, using FastAPI TestClient,
HTTPX MockTransport, and uvloop. The ranges below summarize the three
runs. They include no physical network or LiveKit processing.

| Build | p50 | p95 | p99 |
| --- | ---: | ---: | ---: |
| Baseline | 3.78–4.44 ms | 5.40–7.10 ms | 6.64–13.00 ms |
| Room ID patch | 3.22–4.45 ms | 5.16–6.74 ms | 6.50–9.81 ms |

The ranges overlap and do not establish an API or voice performance gain.
To reproduce the workload, use the MatrixVoiceContract fixture, call
`issue()` 25 times for warm-up, then time 250 calls using
`time.perf_counter_ns()`. Repeat three times on each version.

On a Linux host with `backend/requirements.txt` installed, run the
checked-in harness from the repository root with:

```bash
PYTHONPATH=. python tests/benchmark_voice_auth.py
```

For baseline measurement, copy the same harness into an isolated copy of
the earlier revision. Never run this harness against production endpoints.
