# Handoff: home towns look (branch claude/home-towns-look)

Context ran low; stopped after the second commit. Full write-up: `screens/hometowns-2026-12-13/REPORT.md` (local, screens/ is gitignored).

Done: Varda canal water uncovered (land water sheet framed round the town) and deepened; Halda crag cliffs, sand plaster, ochre dust,
obelisks; Naust limestone spires and Gull Court; all squares dressed. Tests and typecheck pass.

Next, in order:
1. Street life on each town's main street to match Cinder Row: stalls/awnings along the fronts (`streetMarket`, `street.ts`),
   street trees in kerbed pits, clutter. Keep `town.route` clear (see `square()` in home-town-city.ts for the route check).
2. Break the rock-scan tiling on Halda's north face (crags.ts): a per-crag UV rotation or second scale.
3. Reshoot: start the client (`cd client && npx vite --port 5181`), then
   `SHOTS_URL=http://127.0.0.1:5181/ SHOTS_OUT=screens/hometowns-2026-12-13/after SHOTS_ONLY=cmp- node client/scripts/shots.mjs`.
4. Update REPORT.md, run `npm run typecheck` and `npm test`, commit and push to claude/home-towns-look only.

Start prompt: "Continue the home towns look on claude/home-towns-look in ~/Projects/jadonamite/ELEMENTAL-hometowns; read HANDOFF-home-towns.md and do its next steps."
