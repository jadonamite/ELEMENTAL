# Handoff: home towns look (branch claude/home-towns-look)

Based on `claude/lore-names` (towns Keld, Rauk, Hjall; masters Eir, Hroth, Svali). Full write-up:
`screens/hometowns-2026-12-13/REPORT.md` (local, screens/ is gitignored).

Done: Keld canal water uncovered and deepened; Rauk crag cliffs, sand plaster, ochre dust, obelisks; Hjall limestone
spires and Gull Court; all squares dressed; stalls along every main street (`mainStreet`); crags project their own UVs
at their surface's tile, turned per crag (fixes Rauk's quilted cliff).

Still behind Sindr:
1. Street trees along the main streets (9 m streets have no room with stalls both sides).
2. Hjall's stall awnings use the shared cloths; a pale AURA cloth would suit it better. Pennants are thin.
3. Shared sun glare on wet paving and water (bloom/specular setup, Sindr too).
4. No night shots.

Reshoot: `cd client && npx vite --port 5181`, then
`SHOTS_URL=http://localhost:5181/ SHOTS_OUT=screens/hometowns-2026-12-13/after SHOTS_ONLY=cmp- node client/scripts/shots.mjs`.

Start prompt: "Continue the home towns look on claude/home-towns-look in ~/Projects/jadonamite/ELEMENTAL-hometowns; read HANDOFF-home-towns.md and do its next steps."
