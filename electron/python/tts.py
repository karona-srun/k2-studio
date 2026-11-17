"""Edge-TTS helper used by the Dai Dubber Electron backend.

Usage:
    python tts.py --text "..." --voice km-KH-SreymomNeural --output out.mp3 [--rate=+0%] [--pitch=+0Hz]
"""

import argparse
import asyncio
import sys
import os
import tempfile
from pathlib import Path
from aiohttp import ClientError

try:
    import edge_tts
except ModuleNotFoundError as error:
    if error.name != "edge_tts":
        raise
    sys.exit(
        f"Edge TTS is not installed for {sys.executable}. "
        "Run 'npm run setup:python' in the Dai Dubber project folder, "
        "then restart the app. For a custom Python installation, install "
        "electron/python/requirements.txt with that interpreter's pip."
    )


async def synthesize(text: str, voice: str, output: str, rate: str, pitch: str = "+0Hz") -> None:
    text = text.strip()
    if not any(character.isalnum() for character in text):
        raise ValueError("This subtitle has no spoken text. Add words before generating audio.")
    destination = Path(output)
    for attempt in range(3):
        # Publish only a completed file; never expose a partial retry as ready audio.
        descriptor, temporary = tempfile.mkstemp(suffix=".mp3", dir=destination.parent)
        os.close(descriptor)
        try:
            communicate = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch)
            await asyncio.wait_for(communicate.save(temporary), timeout=90)
            if Path(temporary).stat().st_size == 0:
                raise edge_tts.exceptions.NoAudioReceived("Empty audio response")
            os.replace(temporary, destination)
            return
        except (edge_tts.exceptions.NoAudioReceived, ClientError, asyncio.TimeoutError) as error:
            if attempt == 2:
                raise RuntimeError(
                    f"Edge TTS could not generate audio for {voice} after 3 attempts. "
                    "Check your connection and subtitle text, then retry. "
                    "The speech service may be temporarily unavailable."
                ) from error
            await asyncio.sleep(2 ** attempt)
        finally:
            Path(temporary).unlink(missing_ok=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate speech with Edge TTS")
    parser.add_argument("--text", required=True)
    parser.add_argument("--voice", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--rate", default="+0%")
    parser.add_argument("--pitch", default="+0Hz")
    args = parser.parse_args()

    try:
        asyncio.run(synthesize(args.text, args.voice, args.output, args.rate, args.pitch))
    except Exception as error:
        print(f"Speech generation failed: {error}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
