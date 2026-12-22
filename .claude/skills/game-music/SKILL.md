---
name: game-music
description: Compose, validate and audition Orchard & Cellar tracker songs, sample instruments, effects and ambience.
---

# Music and sound

Read [[Systems/Audio & Music]], [[Systems/Audio Inventory and Tracker Audition]], [[Decisions/Audio Sample Tracker]] and [[Decisions/Audio Recorded Effects]] in the Orchard wiki. The owner changed the rules on 23 December 2026. The musical direction and combat transitions have listening approval. New pieces, instrument changes and recorded effects need their own listening review.

## Score

- Compose original music. Keep the orchard_home motif from theme_title as a thread. Treat references as mood only. Never put reference material or its derivatives in the project, wiki or reviews. When MIDI is supplied, check interval and relative rhythm overlap locally for each part and rewrite runs over five notes.
- Write *.song.json patterns and channel order lists. The game plays notes through its own sequencer. Never stream a whole recorded piece. Use the optional sample field for recorded instruments. The synth patch still supplies timing and mix defaults. See sample-bank.ts for names, roots, envelopes and loop points.
- Use the fifth note field for sample effects. The wiki documents delay, retrigger, slideCents, vibratoCents and endVolume. Keep tempo and intensity events in ascending step order. Intensity changes land on beats. Keep area and battle layers on one harmonic grid. Do not reset the transport at an encounter.
- Lead with soft piano and strings. Leave long irregular silences between pieces and space inside phrases. Avoid continuous drones. Ordinary starting tempo is 72–96 BPM. Combat, boss and dark writing may use other tempi and urgent dynamics. Use kind combat or character dark, combat or boss. For fear, try broken motif fragments, unsettled harmony, sparse high strings and silence. Avoid jump scares. Guardians need individual character and a shared theme.
- Leave drafts out of live assignment rules until reviewed. Use Studio Audio Preview and the offline game renderer to audition. Keep voices and downloads small. Measure actual decoded bytes, peaks, loudness, loop seams, collisions, density and transition timing. Run npm run music:render -- <song> --stems and npm run assets:validate plus focused single-worker tests. Adjust after checking stems. Human ears must judge timbre, musical balance and fatigue.

## Effects and rights

- Prefer real recordings from a consistent library. Use synthesis for gaps and keep existing *.sfx.json support. No gore. Vary takes, pitch and gain. Use one content-driven event path with priorities, attenuation, occlusion and limits. Keep footfalls and interfaces gentle.
- Schedule sparse local details. The ambience work must include owls, crickets, cave drips and rain on leaves, roofs and water alongside existing birds and gusts.
- Verify the source page for every file. Prefer CC0 or public domain. Only use CC BY where necessary, with visible game credit. Reject NC, ND, personal-only, ripped, ambiguous and unknown AI sources. Skip sign-ups. Isolate each download and never execute it. Keep raw material out of Git.
- Match levels and room, trim and fade, check loops. Keep only processed browser-compatible samples and machine-readable source URL, author, licence, checked date and changes. Update music/samples.json or sfx/recordings/rights.json and keep the asset coverage test green.
