# Handoff: home towns look (branch claude/home-towns-look)

Based on `claude/lore-names` (towns Keld, Rauk, Hjall; masters Eir, Hroth, Svali). Full write-up:
`screens/hometowns-2026-12-13/REPORT.md` (local, screens/ is gitignored).

Done: Keld canal water uncovered and deepened; Rauk crag cliffs, sand plaster, ochre dust, obelisks; Hjall limestone
spires and Gull Court; all squares dressed; stalls along every main street (`mainStreet`); crags project their own UVs
at their surface's tile, turned per crag (fixes Rauk's quilted cliff).

Third pass (14 Dec, day and night beside Sindr, `screens/hometowns-2026-12-14/`, before/ and after/ with contact sheets):
- Hjall paved its streets, square and lanes in the walls' ashlar (`pale_stone`, albedo 0.32), so the ground outshone
  the buildings by day and glowed under the night fill. It now has its own `limestone_flags` (flagstone scan, pale,
  albedo 0.19) and reads like Sindr's paving at night.
- Fresh canal water (Keld, Sindr) glowed brighter at night than by day: its emissive rose with nightness and its sky
  reflection never dimmed. Both now fall after dark; the daytime teal is unchanged.
- Puddle highlight: pool roughness 0.03 to 0.16 and canal 0.15 to 0.24, which tames the glare on street-level views
  (Rauk's main street).

Also on this branch from a parallel session: street trees on the main streets, AURA's own pale cloth for Hjall,
heavier Gull Court pennants, and a lighting sky with no sun or moon disc.

Still behind Sindr:
1. Bloom blowouts in the high overview cameras of Sindr and Keld by day (not the puddles). Reshoot after the
   sun-disc change above; it may be the cause.
2. The canals stay a strong cyan at night (their own colour); a darker night tint may suit better.
3. The `cmp-hjall-market` camera sits under an awning; move it.

Reshoot: `cd client && npx vite --port 5181`, then
`SHOTS_URL=http://localhost:5181/ SHOTS_OUT=screens/hometowns-2026-12-13/after SHOTS_ONLY=cmp- SHOTS_HOURS=day,night node client/scripts/shots.mjs`.

Start prompt: "Continue the home towns look on claude/home-towns-look in ~/Projects/jadonamite/ELEMENTAL-hometowns; read HANDOFF-home-towns.md and do its next steps."
