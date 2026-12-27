// Managed installation choices, not API compatibility flags or an upstream
// model inventory. Keep aligned with go.tnw.sh/freehand/managedruntime/provider_*.go
// and platform_recipe.go. The setup guide owns detailed requirements.
export const managedRuntimes = [
  {
    backend: "nemo-speech-v1",
    name: "NeMo-Speech.cpp",
    platforms: "Windows · macOS 13.3+",
    models: "Nemotron 3.5 Streaming, Parakeet TDT v3, and MagpieTTS",
    purpose:
      "Transcription with Nemotron or Parakeet, plus optional speaker labels for audio files and MagpieTTS speech in the same runtime.",
    modelProfiles: [
      "nemotron-3.5-streaming",
      "parakeet-tdt-v3",
      "magpie-tts-multilingual-357m",
    ],
    guide: "/docs/guides/local-runtime/#set-up-local-transcription",
  },
  {
    backend: "whisper-cpp",
    name: "whisper.cpp",
    platforms: "Windows only",
    models: "Whisper Tiny through Large, including Turbo and quantized variants",
    purpose:
      "Completed recordings and audio files. Live dictation is not available.",
    modelProfiles: ["whisper-family"],
    guide: "/docs/guides/local-runtime/#whispercpp-transcription",
  },
  {
    backend: "llama-cpp",
    name: "llama.cpp",
    platforms: "Windows · macOS 13.3+",
    models: "Qwen3-ASR, Voxtral Mini Realtime, and S1-mini by Superwhisper",
    purpose:
      "Transcription with Qwen3-ASR, live dictation with Voxtral, and English transcript cleanup with S1-mini.",
    modelProfiles: ["qwen3-asr", "voxtral-realtime", "s1-mini"],
    guide: "/docs/guides/local-runtime/#llamacpp-transcription",
  },
];
