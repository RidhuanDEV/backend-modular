import json
import unittest
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest.mock import Mock, patch
from urllib.error import URLError

from runtime_diagnostics import observe, script_timer, trace_http, wait_ready


class RuntimeDiagnostics(unittest.TestCase):
    def test_retry_and_redaction(self):
        result = {}
        child = Mock()
        child.poll.return_value = None
        responses = Mock(side_effect=[
            URLError(ConnectionRefusedError("private")), (503, "private"),
            ValueError("private"), (200, {}), TimeoutError("private"),
        ])
        request = trace_http(responses)
        with patch("runtime_diagnostics.time.sleep"), observe(result):
            wait_ready(child, "private", request)
            with self.assertRaises(TimeoutError):
                request("private", "/private?key=private", token="private")
        record = result["diagnostics"]
        self.assertEqual(record["attempts"], 4)
        self.assertEqual(record["retries"], {"refused": 1, "http-503": 1, "invalid-response": 1})
        self.assertEqual(record["httpRequests"], 1)
        self.assertEqual(record["lastHttp"], {"route": "other", "failure": "timeout"})
        self.assertNotIn("private", json.dumps(result))

    def test_deadline_without_sleeping(self):
        result = {}
        child = Mock(returncode=None)
        child.poll.return_value = None
        clock = [0]
        with patch("runtime_diagnostics.time.monotonic", side_effect=lambda: clock[0]), \
                patch("runtime_diagnostics.time.sleep", side_effect=lambda delay: clock.__setitem__(0, clock[0] + delay)):
            with self.assertRaises(RuntimeError), observe(result):
                wait_ready(child, "", Mock(side_effect=TimeoutError()))
        self.assertEqual(result["diagnostics"]["outcome"], "deadline")
        self.assertEqual(result["diagnostics"]["readyMs"], 90000)
        self.assertEqual(result["diagnostics"]["retries"], {"timeout": 360})

    def test_exit_is_distinct_from_deadline(self):
        result = {}
        child = Mock(returncode=7)
        child.poll.return_value = 7
        request = Mock()
        with self.assertRaises(RuntimeError), observe(result):
            wait_ready(child, "", request)
        self.assertEqual(result["diagnostics"]["outcome"], "exited")
        self.assertEqual(result["diagnostics"]["exitCode"], 7)
        request.assert_not_called()

    def test_parallel_and_reused_threads(self):
        barrier = Barrier(2)

        def lane(status):
            child = Mock()
            child.poll.return_value = None
            result = {}
            request = trace_http(lambda origin, path: (status, {}))
            with observe(result):
                wait_ready(child, "", lambda *_: (200, {}))
                barrier.wait(timeout=5)
                request("", "/health")
            request("", "/live")
            return result["diagnostics"]["lastHttp"]

        with ThreadPoolExecutor(max_workers=2) as pool:
            calls = list(pool.map(lane, [200, 401]))
        self.assertEqual(calls, [{"route": "/health", "status": n} for n in (200, 401)])

    def test_rust_scope(self):
        times = {}
        with script_timer(times, "modules"):
            pass
        self.assertGreaterEqual(times["modules"], 0)
        for name in ("modules", "unrecognized"):
            with self.assertRaises(ValueError), script_timer(times, name):
                self.fail("invalid script")


if __name__ == "__main__":
    unittest.main()
