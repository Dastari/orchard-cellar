---
name: game-music
description: Compose, validate and audition Vespertine tracker songs, sample instruments, effects and ambience.
---

# Music and sound

Start with [[Systems/Music Bible]] in the Orchard wiki for composing rules, listening examples and the approved recordings.
Read [[Systems/Audio & Music]], [[Systems/Audio Inventory and Tracker Audition]], [[Decisions/Audio Sample Tracker]] and [[Decisions/Audio Recorded Effects]] in the Orchard wiki. The owner changed the rules on 23 December 2026. The musical direction and combat transitions have listening approval. New pieces, instrument changes and recorded effects need their own listening review.

## Score

- Follow [[Systems/Score Identity]]. One piano shares placement, room and timing. In slow cues use sharedPulse, place both hands on a common beat and keep different attacks at least two rows apart unless a written grace note or roll calls for grace: 1. Keep the short, short, long shape and room for a reply.
- Read the encounter from game data. One weak enemy adds tension to the current piece. A normal fight brings regional piano, flute, strings and light drums. Elites, groups and last waves add driving bows and timpani. Reserve distorted guitar and metal drums for a major boss at its peak. Never escalate by counting hits or time.

- Compose original music. Keep the orchard_home motif from audition_camp as a thread. Treat references as mood only. Never put reference material or its derivatives in the project, wiki or reviews. When MIDI is supplied, check interval and relative rhythm overlap locally for each part and rewrite runs over five notes.
- Write *.song.json patterns and channel order lists. The game plays notes through its own sequencer. Never stream a whole recorded piece. Set sample on every shipped channel. Preserve assignment silences when adding music. The synth patch still supplies timing and mix defaults. See sample-bank.ts for names, roots, envelopes and loop points.
- Use the fifth note field for sample effects. The wiki documents delay, retrigger, slideCents, vibratoCents and endVolume. Keep tempo and intensity events in ascending step order. Intensity changes land on beats. Keep area and battle layers on one harmonic grid. Do not reset the transport at an encounter.
- Lead with soft piano and strings. Leave long irregular silences between pieces and space inside phrases. Avoid continuous drones. Ordinary starting tempo is 72–96 BPM. Combat, boss and dark writing may use other tempi and urgent dynamics. Use kind combat or character dark, combat or boss. For fear, try broken motif fragments, unsettled harmony, sparse high strings and silence. Avoid jump scares. Guardians need individual character and a shared theme.
- Leave drafts out of live assignment rules until reviewed. Use Studio Audio Preview and the offline game renderer to audition. Keep voices and downloads small. Measure actual decoded bytes, peaks, loudness, loop seams, collisions, density and transition timing. Run npm run music:render -- <song> --stems and npm run assets:validate plus focused single-worker tests. Adjust after checking stems. Human ears must judge timbre, musical balance and fatigue.

## Effects and rights

- Prefer real recordings from a consistent library. Use synthesis for gaps and keep existing *.sfx.json support. No gore. Vary takes, pitch and gain. Use one content-driven event path with priorities, attenuation, occlusion and limits. Keep footfalls and interfaces gentle.
- Schedule sparse local details. The ambience work must include owls, crickets, cave drips and rain on leaves, roofs and water alongside existing birds and gusts.
- Verify the source page for every file. Prefer CC0 or public domain. Only use CC BY where necessary, with visible game credit. Reject NC, ND, personal-only, ripped, ambiguous and unknown AI sources. Skip sign-ups. Isolate each download and never execute it. Keep raw material out of Git.
- Match levels and room, trim and fade, check loops. Keep only processed browser-compatible samples and machine-readable source URL, author, licence, checked date and changes. Update music/samples.json or sfx/recordings/rights.json and keep the asset coverage test green.

## Sustain and breathing room

On 23 December 2026 the owner heard Willowharbour and asked that “the strings and pianos need to linger a bit longer and not abruptly cut out..” and added “This rule should generally apply to all softer slower paced music...”

In a quiet cue, a fragment or a resting passage the tracker repedals once per bar by default. For harmony changes inside a bar write a pedal track such as `"pedal": [[0,"down"],[8,"half"],[13,"up"],[16,"down"]]`. Even another down clears the old bass. A half pedal shortens the hold. The release after damping is longer in the bass. Keep room for rests. Join bowed notes along one line, then shape the last bow with `endVolume`. Fast combat and metal can use tight articulation. Mark their quiet sections with intensity zero or one. Use the same dark room for the band and orchestra, with less send on fast parts and drums.

Check the rendered envelope for a 20 dB fall within 30 ms from above −50 dBFS. Inspect stems where the mix may hide a cut. Chokes and the impact on death are deliberate exceptions. Match loudness for owner comparisons.

## Thematic identity and printed battle layers

- Read [[Systems/Score Identity]]. The original call is G B D and its answer A B G. Preserve a recognisable rhythm or answer when changing mode. Keep the lead instrumental. The owner approved the n1 kit, two independent Emily performances, gain stages and 4×12 tone. No purchase or singing is needed.
- Compose fills from the melody. Keep the tap pulse steady, resolve rolls on beat one and count an opening pickup once per pass. Mutes and staccato lines use the channel articulation `short`. Percussion and single bell strokes use `oneShot`. Allow the other strings and guitars to ring into the next note. A held bass bow gets at least 1.5 seconds to release.
- Run `python3 packages/tools/src/measure-music.py` with NumPy and SoundFile after changing instrument files. Check the detected attacks and loop points, run the score health test, then render and inspect the tails and stems. A change to the source file invalidates the measurement.
- Print heavy processing offline under one gain curve. Slice the four layers at rounded absolute tracker bar positions. A quiet stem may be absent for a section. Leave the room tail in the following slice. Measure reassembly, playback on 44.1 and 48 kHz clocks, and every switch into and out of a pickup.
