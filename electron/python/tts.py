"""Edge-TTS helper used by the Dai Dubber Electron backend.

Usage:
    python tts.py --text "..." --voice km-KH-SreymomNeural --output out.mp3 [--rate=+0%] [--pitch=+0Hz]
"""

import argparse
import asyncio
import sys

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
    communicate = edge_tts.Communicate(text, voice, rate=rate, pitch=pitch)
    await communicate.save(output)


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate speech with Edge TTS")
    parser.add_argument("--text", required=True)
    parser.add_argument("--voice", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--rate", default="+0%")
    parser.add_argument("--pitch", default="+0Hz")
    args = parser.parse_args()

    asyncio.run(synthesize(args.text, args.voice, args.output, args.rate, args.pitch))


if __name__ == "__main__":
    main()
