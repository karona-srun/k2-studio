# Architecture review

K2 Studio has three execution boundaries: the Next.js renderer owns editing state, the Electron process hosts a local Express API, and Python/FFmpeg perform media work. Keep this separation: browser components should send structured requests and never construct shell commands or resolve filesystem paths.

## Changes implemented

- `electron/types.ts` is the single render contract, re-exported by `src/lib/types.ts`. This removes differing definitions of optional blur boxes and legacy ad payloads without changing the build output layout.
- `electron/validation.ts` validates render payloads before filesystem access or media work. TypeScript types alone cannot validate HTTP input.
- `electron/http-security.ts` checks local hostnames, browser origins and cross-site fetch metadata before request parsing and uploads. Development origins on port 3000 and production origins on port 3001 are allowed. Requests without browser metadata still work for local tools; this is not authentication against other local processes.
- Download access is restricted to successful exports registered by this server instance. Export files remain on disk after restart, but old download URLs no longer work.
- A disconnected separation stream no longer releases the worker lock. The worker finishes and performs cleanup before another separation can start. Disconnecting does not yet cancel Python.
- Backend startup failures show an error and quit rather than loading a potentially unrelated service on the occupied port.

## Next architecture steps

1. Extract render planning from `electron/server.ts` into a pure function that returns media inputs, filter graph and output options. Keep probing and filesystem operations in a service layer. Test graph planning separately from real FFmpeg integration tests.
2. Introduce a media job service owning child processes, cancellation, progress and temporary files. The existing separation lock is process-local; rendering and TTS have no shared concurrency policy. Jobs need explicit queued/running/completed/failed/cancelled states and cleanup on application shutdown. Preserve exported user files.
3. Split `AppContext.tsx` into editing state, playback state, settings and job hooks. Playback time updates should not cause all settings and editor consumers to rerender. Preserve one owner of timeline operations so ad insertion and retiming remain consistent.
4. Add operation IDs or input revisions to asynchronous transcription/TTS results. A result should only be applied if its source video, text and voice still match the request. Otherwise edits made while a job runs can receive stale audio.
5. Move API credentials from browser localStorage to an Electron credential service, with a narrow IPC interface and OS-backed encryption. Define migration and failure behavior before removing existing settings.
6. Add explicit cache retention and project persistence. Generated media currently lives in temporary directories and in-memory registries; sessions are not durable projects. Persist project metadata separately from derived audio caches.

## Verification boundaries

`npm run typecheck`, `npm test`, and `npm run build` cover compile checks, unit tests, HTTP boundary behavior, and synthetic FFmpeg media tests. Python/Edge TTS and cloud transcription require separate end-to-end checks with real runtimes/network access. Desktop packaging and interactive timeline behavior also need platform-specific smoke tests.

## Multi-video reliability update

`src/lib/media-import.ts` now owns file validation, metadata-reader lifetime, and ordered bounded imports. Each batch opens at most three metadata readers. Readers have a 30-second timeout and release their media element on completion; failed files release their object URLs. AppContext uses an import revision to discard superseded batches and invalidates outstanding imports when the workspace is cleared or unmounted. Single- and multi-file imports use the same preparation path.

Replacing source videos cancels transcription and stops scheduling additional speech jobs. Removing a clip cancels active transcription so results cannot reintroduce subtitles for a deleted clip. Completed speech results are applied only when subtitle text and voice still match. Export rejects a mismatch between uploaded clips and timeline entries instead of silently omitting clips.

Remaining limits: uploads allow 100 additional clips per export, and render requests re-upload their media. Large-project export should move to a registered media store plus staged render jobs before lifting this limit. Imports are bounded per batch; already-running metadata readers finish or time out after a batch is superseded.

## Parallel processing

Transcription uses two workers through the existing audio-preparation and Gemini requests, retaining successful results when an individual video fails. Results are sorted by source order and subtitle time regardless of completion order. Cancellation aborts active requests and prevents queued videos from starting. Speech generation keeps two requests active and continues past failed clips, retaining completed audio. Shared scheduling and export limits live in `electron/processing-limits.ts`. These are concurrent requests to existing providers, not additional provider integrations. The 100-clip limit is a request limit, not a guarantee of render performance on every machine.
