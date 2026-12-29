## Voice auditions

These are OpenAI's public AI-generated voice previews. Q has no API key, so the app never lists them; only a developer's `npm run dev` started with `TRADING_NOTES_Q_OPENAI=1` does (docs/Q.md, Development). New outputs can sound different from these recordings. Live synthesis uses `gpt-4o-mini-tts` and requires that setting, a configured OpenAI provider and explicit opt-in. Playback speed is adjusted locally.

- [Onyx](https://cdn.openai.com/API/docs/audio/onyx.wav)
- [Echo](https://cdn.openai.com/API/docs/audio/echo.wav)
- [Ash](https://cdn.openai.com/API/docs/audio/ash.wav)
- [Nova](https://cdn.openai.com/API/docs/audio/nova.wav)

The Ash streaming RIFF header's placeholder file and data lengths have been replaced with their actual byte counts. Audio samples are unchanged.

- [Fable](https://cdn.openai.com/API/docs/audio/fable.wav)

George is an original sample synthesized with the [Kokoro-82M ONNX model](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) and its bm_george voice. The open model is available under Apache 2.0. No weights ship with this app. To use George for live replies, run [Kokoro-FastAPI](https://github.com/remsky/Kokoro-FastAPI) locally with that voice. The only local synthesis endpoint Q can call is http://127.0.0.1:8880/v1/audio/speech. That service receives spoken text with no API key. Keep the service local. Windows voices need neither server nor API key.
