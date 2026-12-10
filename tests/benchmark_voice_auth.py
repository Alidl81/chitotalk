"""Measure mocked voice-token authorization without contacting a running service."""

import statistics
import time

import uvloop

from test_matrix_voice_contract import MatrixVoiceContract


def benchmark():
    uvloop.install()
    fixture = MatrixVoiceContract()
    fixture.setUp()
    try:
        for _ in range(25):
            fixture.assertEqual(fixture.issue().status_code, 200)
        for _ in range(3):
            timings = []
            for _ in range(250):
                start = time.perf_counter_ns()
                response = fixture.issue()
                timings.append((time.perf_counter_ns() - start) / 1e6)
                fixture.assertEqual(response.status_code, 200)
            quantiles = statistics.quantiles(timings, n=100)
            print(
                f"p50={statistics.median(timings):.3f} ms "
                f"p95={quantiles[94]:.3f} ms p99={quantiles[98]:.3f} ms"
            )
    finally:
        fixture.tearDown()


if __name__ == "__main__":
    benchmark()
