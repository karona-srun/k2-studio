"""Run with .venv/bin/python -B tests/tts-recovery.test.py."""
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import AsyncMock, patch

spec = importlib.util.spec_from_file_location('tts_helper', Path(__file__).resolve().parents[1] / 'electron/python/tts.py')
helper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helper)


class RecoveryTests(unittest.IsolatedAsyncioTestCase):
    async def test_retry_uses_fresh_client_and_replaces_partial_audio(self):
        calls = 0
        async def save(file):
            nonlocal calls
            calls += 1
            Path(file).write_bytes(b'partial' if calls == 1 else b'complete audio')
            if calls == 1:
                raise helper.edge_tts.exceptions.NoAudioReceived('No audio')
        with tempfile.TemporaryDirectory() as folder, patch.object(helper.edge_tts, 'Communicate') as client, patch.object(helper.asyncio, 'sleep', new_callable=AsyncMock):
            client.return_value.save = AsyncMock(side_effect=save)
            output = Path(folder) / 'result.mp3'
            await helper.synthesize('សួស្តី', 'km-KH-SreymomNeural', str(output), '+0%')
            self.assertEqual(client.call_count, 2)
            self.assertEqual(output.read_bytes(), b'complete audio')
            self.assertEqual(list(Path(folder).iterdir()), [output])

    async def test_empty_responses_are_bounded_and_leave_no_files(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(helper.edge_tts, 'Communicate') as client, patch.object(helper.asyncio, 'sleep', new_callable=AsyncMock):
            client.return_value.save = AsyncMock()
            with self.assertRaisesRegex(RuntimeError, 'after 3 attempts'):
                await helper.synthesize('hello', 'voice', str(Path(folder) / 'result.mp3'), '+0%')
            self.assertEqual(client.call_count, 3)
            self.assertEqual(list(Path(folder).iterdir()), [])

    async def test_non_speech_text_does_not_call_service(self):
        with patch.object(helper.edge_tts, 'Communicate') as client:
            with self.assertRaisesRegex(ValueError, 'no spoken text'):
                await helper.synthesize(' ... ', 'voice', '/tmp/unused.mp3', '+0%')
            client.assert_not_called()


if __name__ == '__main__':
    unittest.main()
