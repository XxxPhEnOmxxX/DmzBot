# Dictation in the browser

The composer's microphone button records in the page, sends the clip to the
server's `POST /api/tts/transcribe` and inserts the text it returns. The key
belongs to the server (the same one as the voice and TTS, under the server's
spend cap); the browser never sees it. A person without `providers.manage`
receives only a boolean (`hearing`) in the config status.

The button shows only when the server can transcribe (`hearing`) and the page
can open a microphone (`navigator.mediaDevices.getUserMedia` in a secure
context: HTTPS or localhost). Otherwise nothing is offered.

Run the regression tests:

```sh
pnpm exec vitest run src/lib/speech.test.ts src/lib/call-capability.test.ts src/lib/use-composer-dictation.fish.test.ts src/components/Composer.dictation.test.ts --maxWorkers=1
DMZ_UI_E2E=1 pnpm exec vitest run scripts/testing/dictation.e2e.test.ts --maxWorkers=1
```

The e2e uses the isolated browser fixture: a synthetic `MediaStream` replaces
`getUserMedia` and the fixture answers `/api/tts/transcribe` itself, so no
microphone and no provider are involved. It checks that the button appears
with `hearing` and a microphone API, that two spoken clips add `架空の一文目。`
and `架空の二文目。` with a space between them, that sending stops the capture
and a late transcription never reappears, and that the button is absent
without `hearing` (`?hearing=0`) or without `getUserMedia` (`?mic=0`).

To drive it by hand:

```sh
node --experimental-strip-types scripts/control-dmz.ts ui launch --entry dictation
```

With the printed `ui` handle, call through `control-dmz ui eval --ui HANDLE --js ...`:
`window.dictationFixture.nextText("架空の一文目。")`, `speak(true)`, click
`Start dictation`, `speak(false)`, click `Stop dictation`; `hold(true)` and
`release()` delay the server's answer; `stats()` reports `capturing`,
`uploads` and held answers. Stop only the fixture launcher with Ctrl-C.

## Scope

The fixture does not establish real microphone accuracy, device behavior or
the provider's recognition quality. Check those by hand over HTTPS with a
configured key, without sending sensitive speech.
