# Round 38 chat rendering evidence

Captured from `origin/integration-r37` (`59c9f004`) in an offline Electron dev instance using raw CDP screenshots. Filenames encode viewport (`wide` = 1280x900, `narrow` = 520x860), appearance, and UI state.

Important provenance notes:

- `narrow-dark-tools-error-first.png` and `narrow-light-tools-error-first.png` show the pre-fix narrow transcript overflow defect.
- `narrow-light-transcript-fixed-candidate.png` is a post-fix validation capture for the one-column `.chat-turn-content` grid fix; the appearance is light because the persisted preference was light after reload.
- `wide-*-attachments-live.png` uses real native-file-picker imports and verifies image bytes (`640x420` SVG natural size) plus explicit document text preview expansion.
- Imported archive attachments do not contain binary payloads by design; attachment proof therefore uses the real managed-attachment import path.
- Some rich-transcript captures include a draft attachment chip in the composer because native-picker behavior was being tested while that archived conversation was selected. It is test harness residue, not part of the archived transcript.
- `capture-inventory.json` records byte size, short SHA-256, viewport, appearance, disclosure state, output block types, row expansion state, attachment kind, and image load probes at capture time.
