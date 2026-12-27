#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

function read(relPath, label = relPath) {
  const absPath = path.join(repoRoot, relPath);
  try {
    return fs.readFileSync(absPath, "utf8");
  } catch (err) {
    if (err?.code === "ENOENT") {
      throw new Error(
        `${label} is missing at ${relPath}. Update scripts/check-faction-assumptions.mjs if the active source of truth moved.`,
      );
    }
    throw err;
  }
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function assertIncludes(source, text, label) {
  const normalizedSource = source.replace(/\s+/g, " ");
  const normalizedText = text.replace(/\s+/g, " ");
  assert(
    source.includes(text) || normalizedSource.includes(normalizedText),
    `${label} is missing required faction boundary text: ${text}`,
  );
}

function assertNotIncludes(source, text, label) {
  assert(!source.includes(text), `${label} contains stale or contradictory faction boundary text: ${text}`);
}

function walk(dirRel, out = []) {
  const dir = path.join(repoRoot, dirRel);
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "target" || entry.name === "node_modules") continue;
    const rel = path.posix.join(dirRel, entry.name);
    if (entry.isDirectory()) {
      walk(rel, out);
    } else {
      out.push(rel);
    }
  }
  return out;
}

const inventory = read("docs/design/faction-architecture-inventory.md");
for (const anchor of [
  "Compatibility Boundary",
  "Active Faction Boundary Sources",
  "Catalog Id Statuses",
  "Current Entity Identity",
  "Current Economy Shape",
  "Current Starting Loadout",
  "Current Tech Tree",
  "Current Ability Surface",
  "Current Client Command Cards",
  "Current AI Coupling",
  "Current Prediction And WASM Coupling",
  "Lifecycle Paths",
  "Current Guardrail Checks",
  "Guardrail Map For Future Faction Work",
]) {
  assert(
    inventory.includes(`## ${anchor}`),
    `docs/design/faction-architecture-inventory.md is missing section: ## ${anchor}`,
  );
}

for (const requiredText of [
  "Lifecycle status is explicit and separate from catalog existence",
  "`playable-human-only`: allowed for human selection but not for AI, prediction, or replay-capable",
  "`reserved/future`: named for future work and optionally represented by an empty catalog shell",
  "`plans/archive/faction/*` files are historical-only evidence",
  "they must not read archived phase files as the source",
  "| `kriegsia` | playable |",
  "| `ekat` | playable |",
  "| `cultivators` | playable |",
  "| `phase2_empty_fixture` | test-fixture-only |",
  "| `plans/archive/faction/*` | historical-only |",
  "The Rust faction catalog in",
  "Kriegsia, Ekat and Cultivators command ids are namespaced by faction",
  "Public AI seats default to `kriegsia`; no public Ekat selector",
  "Enabled only for local Kriegsia",
  "When faction behavior changes, update the owning source and its guard in the same change",
  "Do not import lifecycle policy, status tables, checker allowlists, or source paths from archived plan files",
]) {
  assertIncludes(inventory, requiredText, "docs/design/faction-architecture-inventory.md");
}
for (const staleText of [
  "Phase 6 should make the faction-aware Rust ability registry",
  "Until Phase 2 adds a generated or mechanically checked catalog mirror",
  "Phase 10 client catalog path",
]) {
  assertNotIncludes(inventory, staleText, "docs/design/faction-architecture-inventory.md");
}

const archivedFactionDir = path.join(repoRoot, "plans/archive/faction");
assert(
  fs.existsSync(archivedFactionDir) && fs.statSync(archivedFactionDir).isDirectory(),
  "plans/archive/faction must exist as historical-only evidence; do not point active lifecycle checks at moved plan files",
);

const balanceDoc = read("docs/design/balance.md");
for (const anchor of [
  "### 5.0 Faction economy contract",
  "Approved direct Steel/Oil/Supply modules",
  "Generic resources are deferred.",
  "Catalog existence is not lifecycle admission.",
  "reserved/future ids must not inherit Kriegsia economy behavior",
]) {
  assert(balanceDoc.includes(anchor), `balance design is missing resource policy note: ${anchor}`);
}

const protocolDoc = read("docs/design/protocol.md");
for (const anchor of [
  "Protocol vocabulary is not lifecycle admission",
  "Fixture-only, reserved/future, and historical-only ids must not become valid `setFaction`",
  "the `phase2_empty_fixture` test fixture",
]) {
  assertIncludes(protocolDoc, anchor, "docs/design/protocol.md");
}

const clientUiDoc = read("docs/design/client-ui.md");
for (const anchor of [
  "The client mirror is a checked projection, not lifecycle admission",
  "fixture-only ids remain test harness data",
  "public AI controls do not expose a faction selector",
  "local prediction remains disabled for unsupported local faction ids",
]) {
  assertIncludes(clientUiDoc, anchor, "docs/design/client-ui.md");
}
assertNotIncludes(clientUiDoc, "Phase 10 may keep this checked mirror", "docs/design/client-ui.md");

for (const pathName of [
  "Normal lobby start",
  "AI add/remove/start",
  "Fixture/dev faction start",
  "Replay playback",
  "Replay branch staging/launch",
  "Dev scenarios",
  "Self-play",
  "Match history replay",
  "Spectator/no-fog view",
  "Post-match replay",
]) {
  assert(inventory.includes(`| ${pathName} |`), `inventory lifecycle table missing row: ${pathName}`);
}
assert(!inventory.includes("| TBD |"), "inventory lifecycle table should name owning checks instead of TBD");

const rulesKind = read("server/crates/rules/src/kind.rs");
const allCount = rulesKind.match(/pub const ALL: \[EntityKind; (\d+)\]/);
const allBody = rulesKind.match(/pub const ALL: \[EntityKind; \d+\] = \[([\s\S]*?)\];/);
assert(allCount && allBody, "EntityKind::ALL declaration shape changed; update faction assumption parser");
const allEntries = allBody[1].match(/EntityKind::[A-Za-z]+/g) ?? [];
assert(
  Number(allCount[1]) === allEntries.length,
  `EntityKind::ALL count ${allCount[1]} does not match listed entries ${allEntries.length}`,
);
assert(
  inventory.includes(`The current roster has ${allEntries.length} global kinds`),
  `inventory must document current EntityKind::ALL count ${allEntries.length}`,
);

const protocol = [
  read("server/crates/protocol/src/lib.rs"),
  read("server/crates/protocol/src/contract_metadata.rs"),
].join("\n");
const clientProtocol = [
  read("client/src/protocol.js"),
  read("client/src/protocol_constants.js"),
].join("\n");
for (const token of ["WORKER", "GOLEM", "EKAT", "RESOURCE_DEPOT", "ZAMOK", "STEEL", "OIL"]) {
  assert(protocol.includes(`pub const ${token}`), `Rust protocol missing ${token}`);
  assert(clientProtocol.includes(`${token}:`), `client protocol missing ${token}`);
}
const rustCompactVersion = protocol.match(/COMPACT_SNAPSHOT_VERSION: u8 = (\d+)/)?.[1];
const clientCompactVersion = clientProtocol.match(/COMPACT_SNAPSHOT_VERSION = (\d+)/)?.[1];
assert(
  rustCompactVersion && clientCompactVersion,
  "compact snapshot version declaration missing in Rust or client protocol mirror",
);
assert(
  rustCompactVersion === clientCompactVersion,
  `compact snapshot version mismatch: Rust ${rustCompactVersion}, client ${clientCompactVersion}`,
);

const currentFactionSpecialCase = /\b(?:EntityKind|AbilityKind)::(?:Worker|Golem|ResourceDepot|Depot|Barracks|TrainingCentre|EngineeringComplex|Factory|Steelworks|Steel|Oil|Tank|ScoutCar|CommandCar|MortarTeam|AntiTankGun|Artillery|Rifleman|MachineGunner|Smoke|MortarFire|PointFire|Breakthrough|Charge)\b|\b(?:STARTING_STEEL|STARTING_OIL|STARTING_WORKERS|STARTING_RIFLEMEN)\b/;
const approvedCurrentFactionFiles = new Set([
  "server/crates/ai/src/ai_core/actions.rs",
  "server/crates/ai/src/ai_core/decision/defense.rs",
  // Jeff's Kriegsia-only defense policy is split into focused geometry and incident-response
  // modules; roster ownership and faction admission remain in the profile/catalog layers.
  "server/crates/ai/src/ai_core/decision/defense/envelope.rs",
  "server/crates/ai/src/ai_core/decision/defense/incident.rs",
  // Jeff's route picket and warned sealing is a further focused defense module.
  "server/crates/ai/src/ai_core/decision/defense/route_line.rs",
  // Jeff's raid response, sentries and outranged-infantry rule weigh current-roster Riflemen,
  // Machine Gunners and Tanks; profile/catalog layers still own faction admission.
  "server/crates/ai/src/ai_core/decision/defense/raid.rs",
  "server/crates/ai/src/ai_core/decision/expansion.rs",
  // Jeff's Kriegsia-only home Tank post, later bases, Tank Trap clearing and Crossroads placement
  // policies are focused modules beneath the approved decision controller; profile/catalog layers
  // still own faction admission.
  "server/crates/ai/src/ai_core/decision/home_armor.rs",
  "server/crates/ai/src/ai_core/decision/jeff.rs",
  "server/crates/ai/src/ai_core/decision/later_bases.rs",
  "server/crates/ai/src/ai_core/decision/obstacles.rs",
  // Jeff's opening rush sends its starting Kriegsia Riflemen out and reads enemy Rifleman and
  // Machine Gunner speed; profile/catalog layers still own faction admission.
  "server/crates/ai/src/ai_core/decision/opening_rush.rs",
  // Jeff's Tank micro remembers enemy Kriegsia Tanks, keeps Tanks out of their reach, and smokes
  // assaults with the Scout Car; profile/catalog layers still own faction admission.
  "server/crates/ai/src/ai_core/decision/tank_micro.rs",
  "server/crates/ai/src/ai_core/decision/tank_micro/engage.rs",
  "server/crates/ai/src/ai_core/decision/tank_micro/scout_lead.rs",
  "server/crates/ai/src/ai_core/decision/tank_micro/smoke_assault.rs",
  "server/crates/ai/src/ai_core/decision/trap_breach.rs",
  // Jeff's raid on the enemy third base picks current-roster Tanks and Riflemen, times their walks
  // against a Scout Car's, and aims at Workers and the Depot; profile/catalog layers still own
  // faction admission.
  "server/crates/ai/src/ai_core/decision/third_pressure.rs",
  "server/crates/ai/src/ai_core/decision/third_pressure/locate.rs",
  "server/crates/ai/src/ai_core/decision/third_pressure/scout.rs",
  "server/crates/ai/src/ai_core/decision/third_pressure/targets.rs",
  "server/crates/ai/src/ai_core/decision/third_pressure/timing.rs",
  // Jeff's production placement names the current roster's production buildings and Tanks;
  // profile/catalog layers still own faction admission.
  "server/crates/ai/src/ai_core/decision/production/placement.rs",
  // Jeff's spend plan forecasts current-roster extractor income and prices the natural Depot,
  // Factory, Tank Unlock and Tank; profile/catalog layers still own faction admission.
  "server/crates/ai/src/ai_core/decision/spend_plan.rs",
  // Jeff's AI V1.1's own policy (early Methamphetamines, its gun Barracks and gun posts, its
  // Rifleman line) names current-roster units and upgrades; profile/catalog layers still own faction
  // admission.
  "server/crates/ai/src/ai_core/decision/jeff_v1_1.rs",
  // Its base lines (V1.1 only) find each base by its Depot and extractors.
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/base_line.rs",
  // Jeff's AI V1.1's own modules (its push, Tank stations, raids, natural and third bases,
  // opening strike and infantry duties) name current-roster units, buildings and upgrades;
  // profile/catalog layers still own faction admission.
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/breakout.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/charge.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/deny.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/front_line.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/home_guard.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/hunt.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/meth_strike.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/natclear.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/natsiege.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/natural.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/push.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/resume.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/reveal.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/rovers.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/scout.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/smoke_cover.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/stations.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/strike.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/tank_raid.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/third_base.rs",
  // Jeff's AI V1.1's field gate, matchup micro, Meth strike fights, paid Pump Jack, push march,
  // rifle raid and spotters name current-roster units and buildings; profile/catalog layers still
  // own faction admission.
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/field_gate.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/matchup.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/matchup/kinds.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/matchup/live.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/meth_strike/combat.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/paid_pump.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/push/march.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/rifle_raid.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/spotters.rs",
  // Jeff's AI V1.1's Panzerfaust pack and home Tank duel train and steer current-roster
  // Panzerfausts, Riflemen and Tanks; profile/catalog layers still own faction admission.
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/faust_pack.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/faust_pack/guard.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/faust_pack/rest.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/home_duel.rs",
  // Jeff's AI V1.1's natural gun defense trains and posts current-roster Machine Gunners against
  // early enemy gun pushes; profile/catalog layers still own faction admission.
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/nat_guns.rs",
  // Jeff's AI V1.1's combined-build systems (AT gun battery, counter-strike, fall-back facing,
  // later-base intel, mass push, push targets, Panzerfaust hold and training, nest crush, base
  // roll, Schone route, finishing sweep, Factory exit, forest fire, matchup tuning) and its live
  // APM queue weigh and order current-roster units; profile/catalog layers still own faction
  // admission.
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/at_guns.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/counter.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/faust_pack/train.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/fb_face.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/later_intel.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/mass_push.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/matchup/params.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/nest_crush.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/pf_hold.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/push/targets.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/roll.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/south_route.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/sweep.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/tank_exit.rs",
  "server/crates/ai/src/ai_core/decision/jeff_v1_1/tree_fire.rs",
  "server/crates/ai/src/live/jeff_apm.rs",
  "server/crates/ai/src/live/jeff_apm/commands.rs",
  // Unit priority and cap adjustments moved verbatim out of the approved decision orchestrator.
  "server/crates/ai/src/ai_core/decision/unit_mix.rs",
  // Jeff's Kriegsia-only expansion screen and upgrade policy are focused modules beneath the
  // approved decision controller; profile/catalog layers still own faction admission.
  "server/crates/ai/src/ai_core/decision/expansion_security.rs",
  "server/crates/ai/src/ai_core/decision/frontal.rs",
  // Jeff's current-roster formation, legacy comparison, and smoke policies were extracted
  // from the approved frontal controller; profile/catalog layers still own faction admission.
  "server/crates/ai/src/ai_core/decision/frontal/formation.rs",
  // The push controller moved verbatim out of the approved frontal controller.
  "server/crates/ai/src/ai_core/decision/frontal/containment.rs",
  "server/crates/ai/src/ai_core/decision/frontal/legacy_beta.rs",
  "server/crates/ai/src/ai_core/decision/frontal/smoke.rs",
  "server/crates/ai/src/ai_core/decision/harassment.rs",
  // Decision memory retains existing current-roster unit checks moved verbatim from the approved
  // decision orchestrator; faction admission and roster ownership remain elsewhere.
  "server/crates/ai/src/ai_core/decision/memory.rs",
  "server/crates/ai/src/ai_core/decision/mod.rs",
  // Steps of the decision moved verbatim out of mod.rs (production, tech, home staging, last orders).
  "server/crates/ai/src/ai_core/decision/steps.rs",
  "server/crates/ai/src/ai_core/decision/production.rs",
  // Pressure owns its Kriegsia Depot expansion and standing Tank production policy.
  "server/crates/ai/src/ai_core/decision/pressure_economy.rs",
  "server/crates/ai/src/ai_core/decision/proxy.rs",
  "server/crates/ai/src/ai_core/decision/raids.rs",
  "server/crates/ai/src/ai_core/decision/resources.rs",
  "server/crates/ai/src/ai_core/decision/trace.rs",
  "server/crates/ai/src/ai_core/decision/upgrades.rs",
  // Player-facing and Turtle AI profiles are Kriegsia-only current-roster policies until AI
  // faction catalog routing exists.
  "server/crates/ai/src/ai_core/decision/turtle.rs",
  "server/crates/ai/src/ai_core/profiles/jeffs_ai.rs",
  // Frozen Jeff comparison profile intentionally preserves a historical Kriegsia roster policy;
  // it is available only through explicit internal profile lookup, not public profile selection.
  "server/crates/ai/src/ai_core/profiles/jeffs_ai_chat_start.rs",
  // Frozen AI 2.1 comparison policy likewise preserves its historical Kriegsia roster.
  "server/crates/ai/src/ai_core/profiles/ai_2_1_pre_third_base.rs",
  "server/crates/ai/src/ai_core/profiles/turtle.rs",
  "server/crates/ai/src/ai_core/facts.rs",
  "server/crates/ai/src/ai_core/observation.rs",
  // The rifle squad micro planner (trained by the ai-skirmish harness) controls Kriegsia
  // Riflemen and ranks enemy workers last; profile/catalog layers still own faction admission.
  "server/crates/ai/src/ai_core/squad_micro/mod.rs",
  // The ai-tank-lab harness spawns Kriegsia Tanks, Scout Cars, and Tank tech for Tank micro fights.
  "server/crates/ai/src/tools/tank_lab.rs",
  // The ai-engage-lab and ai-pf-lab harnesses spawn Kriegsia Tanks, infantry and Panzerfausts for
  // Jeff's AI V1.1 fight benches.
  "server/crates/ai/src/tools/engage_lab.rs",
  "server/crates/ai/src/tools/pf_lab.rs",
  "server/crates/ai/src/ai_core/profiles.rs",
  // Kriegsia-only AI resource scanner; non-Kriegsia AI remains unsupported by public lobby flow.
  "server/crates/ai/src/ai_core/resource_availability.rs",
  "server/crates/ai/src/ai_shared.rs",
  // Rush is an explicitly Kriegsia-only roster policy using the public strategy SDK; the lobby
  // and faction catalog still own faction admission, while costs remain catalog-derived.
  "server/crates/ai/src/rush.rs",
  "server/crates/ai/src/rush/staging.rs",
  // Eco deliberately selects the Kriegsia economy/infantry roster through the public SDK.
  // Its costs and prerequisites remain faction-catalog derived.
  "server/crates/ai/src/eco.rs",
  "server/crates/ai/src/eco/construction.rs",
  "server/crates/ai/src/eco/tactics.rs",
  "server/crates/ai/src/eco/expansion_claim.rs",
  // Eco owns its Kriegsia Tank tech/standing production policy; costs remain catalog-derived.
  "server/crates/ai/src/eco/production.rs",
  // Eco groups its catalog-gated Kriegsia Tanks at body-aware economic reserve posts.
  "server/crates/ai/src/eco/armor.rs",
  // Eco deliberately stages the catalog-gated Kriegsia infantry/Tank roster and Command Car.
  "server/crates/ai/src/eco/offense.rs",
  "server/crates/ai/src/eco/support.rs",
  "server/crates/ai/src/eco/recon.rs",
  "server/crates/ai/src/eco/sentries.rs",
  // Scout-ranked Eco offense deliberately follows its catalog-gated Kriegsia Tank reserve.
  "server/crates/ai/src/eco/targeting.rs",
  // SDK loss totals value current Steel/Oil resource kinds; automatic Pump Jacks are free.
  "server/crates/ai/src/sdk/losses.rs",
  // Jeffs Cult is locked to Cultivators (live/factions.rs). Its Nexus, Serf and Novice are the
  // global Resource Depot, Worker and Warrior identities, named once as constants; it rates the
  // Kriegsia units it fights. Costs and prerequisites stay catalog-derived.
  "server/crates/ai/src/jeffs_cult/mod.rs",
  "server/crates/ai/src/jeffs_cult/build.rs",
  "server/crates/ai/src/jeffs_cult/build/production.rs",
  "server/crates/ai/src/jeffs_cult/intel.rs",
  "server/crates/ai/src/jeffs_cult/war.rs",
  "server/crates/ai/src/jeffs_cult/army.rs",
  "server/crates/ai/src/jeffs_cult/magic.rs",
  "server/crates/ai/src/jeffs_cult/tests.rs",
  // SDK defense scoring explicitly values the current infantry economy.
  "server/crates/ai/src/sdk/defense/scoring.rs",
  // Pressure independently owns a Kriegsia-only copied macro policy, staging formation, and
  // timed Panzerfaust production; public faction admission and catalog-derived costs stay shared.
  "server/crates/ai/src/ai_core/profiles/pressure.rs",
  "server/crates/ai/src/pressure.rs",
  "server/crates/ai/src/pressure/production.rs",
  // The incident response shared by Kriegsia-only Pressure and Eco selects their mobile roster;
  // costs use AiRulebook.
  "server/crates/ai/src/shared_tactics/response.rs",
  // Eco opts into Kriegsia infantry/armor recruitment and cohesion; value uses AiRulebook.
  "server/crates/ai/src/shared_tactics/response/cohesion.rs",
  // Eco's opt-in combined-arms response uses catalog-derived values and explicit Tank roles.
  "server/crates/ai/src/shared_tactics/response/armored.rs",
  // Pressure's staging formation, shared with Eco, places the Kriegsia Tank rank behind infantry.
  "server/crates/ai/src/shared_tactics/staging.rs",
  // Eco's shared attack group distinguishes its Kriegsia Tank front from infantry formation rows.
  "server/crates/ai/src/shared_tactics/attack_group.rs",
  // Eco's rally line routes, points and advances its Kriegsia Tanks (EntityKind::Tank reach).
  "server/crates/ai/src/shared_tactics/rally_line.rs",
  // The SDK frame adapter converts the protocol's dedicated remembered-anti-tank-gun records back
  // into the typed kind that the wire record omits. Keep this exception at one occurrence.
  "server/crates/ai/src/sdk/frame.rs",
  // SDK rulebook and world-query inline tests name current-catalog kinds while proving delegation
  // and exact legacy-placement parity. Production answers remain catalog/frame driven; keep the
  // corresponding occurrence budgets exact so new assumptions still fail this ratchet.
  "server/crates/ai/src/sdk/rulebook.rs",
  "server/crates/ai/src/sdk/world_queries.rs",
  // This explicitly named Depot-evidence query recognizes ResourceDepot only, including the
  // Cultivators' reused kind. Geography is faction-neutral; this does not classify every faction's
  // production buildings as bases. Keep the two current/remembered kind checks bounded.
  "server/crates/ai/src/sdk/bases.rs",
  // Explicit resource-Depot recommendation API shares Pressure geometry and binds footprint
  // availability to the caller's faction catalog; this is intentionally a Depot/Steel/Oil query.
  "server/crates/ai/src/sdk/base_placement.rs",
  // Ground-route production is mover/catalog-driven; only inline fixtures name roster kinds.
  "server/crates/ai/src/sdk/ground_route.rs",
  "server/crates/ai/src/selfplay/milestones.rs",
  "server/crates/ai/src/selfplay/pending_build.rs",
  "server/crates/ai/src/selfplay/player_view.rs",
  "server/crates/ai/src/selfplay/replay.rs",
  "server/crates/ai/src/selfplay/scripts.rs",
  // Live AI command filtering translates current-roster movement/build intents and its inline
  // regression fixtures name those kinds directly; public faction admission remains catalog-owned.
  "server/crates/ai/src/live.rs",
  "server/crates/rules/src/balance.rs",
  // War Adept combat insight intentionally rewards damage to the Tank kind at double rate.
  "server/crates/rules/src/balance/upgrades.rs",
  // Body geometry owns the catalog-aware unit placement radius used by AI placement queries.
  "server/crates/rules/src/balance/bodies.rs",
  // Balance Phase 4 split: these modules contain constants/helpers moved from balance.rs without
  // changing current-faction ownership.
  "server/crates/rules/src/balance/economy.rs",
  // Entrenchment Phase 1 names the current eligible infantry set for the first feature pass; the
  // helper is the rules API that downstream sim/client mirrors consume.
  "server/crates/rules/src/balance/entrenchment.rs",
  "server/crates/rules/src/balance/stats.rs",
  // Support-weapon setup and teardown durations are intrinsic per-kind balance policy shared by
  // command, combat, movement, and order-execution paths.
  "server/crates/rules/src/balance/support_weapons.rs",
  // Catalog dump tool projects current catalog stats for parity checks.
  "server/crates/rules/src/bin/dump-faction-catalog.rs",
  "server/crates/rules/src/combat.rs",
  // Pure Dao primary-weapon penetration and damage rules vary by specialization and rank.
  "server/crates/rules/src/combat/dao.rs",
  "server/crates/rules/src/defs.rs",
  "server/crates/rules/src/economy.rs",
  "server/crates/rules/src/faction.rs",
  "server/crates/rules/src/kind.rs",
  // Target facts centralize current-roster target groups until catalog combat roles exist.
  "server/crates/rules/src/target.rs",
  "server/crates/sim/src/game/ability.rs",
  // The precomputed path graph uses one existing kind as a geometry/cost representative for each
  // movement-body class. Profile admission remains derived from the request kind and rules APIs.
  "server/crates/sim/src/game/services/pathing/graph.rs",
  // Entrenchment Phase 3 gates trench creation on the current player's Entrenchment research.
  "server/crates/sim/src/game/services/entrenchment.rs",
  // Inline projectile tests spawn current units directly.
  "server/crates/sim/src/game/ability_projectile.rs",
  // Player intel memory is intentionally specific to the Anti-Tank Gun's persistent firing arc;
  // it does not participate in faction admission, production, or generic roster selection.
  "server/crates/sim/src/game/anti_tank_gun_memory.rs",
  "server/crates/sim/src/game/artillery.rs",
  "server/crates/sim/src/game/building_memory.rs",
  "server/crates/sim/src/game/command.rs",
  "server/crates/sim/src/game/entity/entity.rs",
  // Novice Charge reuses the legacy Charge identity for an automatic Cultivator passive;
  // this entity-owned duration/cooldown policy does not admit factions or selectable commands.
  "server/crates/sim/src/game/entity/entity/dao.rs",
  "server/crates/sim/src/game/entity/store.rs",
  "server/crates/sim/src/game/fog.rs",
  "server/crates/sim/src/game/invariants.rs",
  // Lab API tests stage current catalog entities while runtime validation stays catalog-routed.
  "server/crates/sim/src/game/lab.rs",
  // Lab scenario setup import/export preserves existing support-weapon setup states for current catalog kinds.
  "server/crates/sim/src/game/lab/orientation.rs",
  "server/crates/sim/src/game/lab/scenario.rs",
  "server/crates/sim/src/game/mod.rs",
  // The existing Worker-only retreat reflex moved out of game/mod.rs for the owned AI observation.
  "server/crates/sim/src/game/worker_retreat.rs",
  "server/crates/sim/src/game/mortar.rs",
  // Mortar-only aim/reload/safety policy; research availability remains in the faction catalog.
  "server/crates/sim/src/game/mortar_autocast.rs",
  // Routes the catalog-backed Mortar Fire toggle and the existing Shop toggle after admission.
  "server/crates/sim/src/game/services/commands/autocast.rs",
  // Delayed Panzerfaust resolution and its inline regression test cover the current Tank target.
  "server/crates/sim/src/game/panzerfaust_shot.rs",
  "server/crates/sim/src/game/player_state.rs",
  "server/crates/sim/src/game/services/ability_orders.rs",
  // Autonomous artillery acquisition is still a global Artillery-kind and Ballistic Tables
  // runtime policy until catalogs describe attack-move carriers and fire-control upgrades.
  "server/crates/sim/src/game/services/artillery_attack_move.rs",
  // Shared artillery firing preserves the existing concrete Artillery setup/reload runtime;
  // carrier admission still routes through the selected player's faction ability catalog.
  "server/crates/sim/src/game/services/artillery_fire.rs",
  "server/crates/sim/src/game/services/combat/acquisition.rs",
  // Tank attack-move targeting cadence is a weapon-specific runtime rule; faction admission
  // remains owned by the catalog.
  "server/crates/sim/src/game/services/combat/acquisition_pass.rs",
  "server/crates/sim/src/game/services/combat/pre_movement.rs",
  // Combat target legality centralizes the existing Mortar Team indirect-fire exception moved
  // out of acquisition.rs; it does not expand faction admission or target policy.
  "server/crates/sim/src/game/services/combat/target_legality.rs",
  "server/crates/sim/src/game/services/combat/damage.rs",
  "server/crates/sim/src/game/services/combat/events.rs",
  "server/crates/sim/src/game/services/combat/mod.rs",
  // Tank coax is a Tank-only secondary weapon until catalog combat roles/weapon slots exist.
  "server/crates/sim/src/game/services/combat/coax.rs",
  // MG prototype preserves the existing Tank hard-blocker rule for friendly bullet interception.
  "server/crates/sim/src/game/services/combat/machine_gun.rs",
  // Panzerfaust research installs Rifleman-specific disposable-weapon behavior; the global
  // catalog still owns Rifleman admission while this service owns its loaded-shot runtime.
  "server/crates/sim/src/game/services/combat/panzerfaust.rs",
  // Declarative combat target policy owns current-roster ranking groups until catalog combat roles exist.
  "server/crates/sim/src/game/services/combat/target_policy.rs",
  // Default combat target policy is still current-roster based until catalog combat roles exist.
  "server/crates/sim/src/game/services/combat/priority.rs",
  "server/crates/sim/src/game/services/combat/projection.rs",
  "server/crates/sim/src/game/services/combat/weapons.rs",
  "server/crates/sim/src/game/services/commands.rs",
  // Point is deliberately a Tank-only hull command; other units must retain their orders.
  "server/crates/sim/src/game/services/commands/tank_point.rs",
  "server/crates/sim/src/game/services/movement/tank_point.rs",
  // Command helper extraction preserves existing support-weapon setup timing and staged-state
  // cleanup special cases moved out of commands.rs; it does not expand faction admission.
  "server/crates/sim/src/game/services/commands/command_helpers.rs",
  // Command-budget guard extraction keeps the existing Command Car cap special case.
  "server/crates/sim/src/game/services/commands/guards.rs",
  // Command planner fact extraction keeps existing current-catalog capability facts split out of commands.rs.
  "server/crates/sim/src/game/services/commands/planner_facts.rs",
  "server/crates/sim/src/game/services/construction.rs",
  // Engineers and Serfs share the Worker body. These helpers retain worker-only dismantling
  // checks extracted from commands/order_queue and admit building repairs for that shared body.
  "server/crates/sim/src/game/services/commands/worker_targets.rs",
  "server/crates/sim/src/game/services/order_queue/worker_targets.rs",
  "server/crates/sim/src/game/services/repair.rs",
  "server/crates/sim/src/game/services/economy.rs",
  // Pump Jack extraction is a deliberate current-catalog oil special case until generic resource
  // extractors exist in catalog data.
  "server/crates/sim/src/game/services/economy/pump_jack.rs",
  "server/crates/sim/src/game/services/geometry.rs",
  "server/crates/sim/src/game/services/move_coordinator.rs",
  "server/crates/sim/src/game/services/movement/mod.rs",
  // Armor-reaction runtime eligibility is rules-routed; focused inline tests use the Tank entry.
  "server/crates/sim/src/game/services/movement/armor_reaction.rs",
  "server/crates/sim/src/game/services/movement/pivot_drive.rs",
  // Traffic helpers preserve the existing current-roster vehicle body classes extracted from
  // pivot_drive.rs; they do not admit units or choose a player faction.
  "server/crates/sim/src/game/services/movement/traffic.rs",
  // Car-drive/profile/route helpers preserve existing current-roster vehicle movement policy;
  // they do not admit units or choose a player faction.
  "server/crates/sim/src/game/services/movement/car_drive.rs",
  "server/crates/sim/src/game/services/movement/vehicle_profiles.rs",
  "server/crates/sim/src/game/services/movement/vehicle_route.rs",
  "server/crates/sim/src/game/services/movement/standability.rs",
  "server/crates/sim/src/game/services/movement/waypoints.rs",
  // Existing upgrade and Command Car speed rules shared by travel and Vector Field push.
  "server/crates/sim/src/game/services/movement/speed.rs",
  // Committed pivot recovery preserves the existing Tank stationary-range reset on movement;
  // route/body eligibility remains shared pivot-vehicle policy, not faction admission.
  "server/crates/sim/src/game/services/movement/pivot_recovery.rs",
  // Setup and artillery command execution is still global-kind based.
  "server/crates/sim/src/game/services/order_execution.rs",
  "server/crates/sim/src/game/services/order_queue.rs",
  // Queued direct attacks account for the Rifleman's optional loaded Panzerfaust cycle.
  "server/crates/sim/src/game/services/order_queue/attack.rs",
  "server/crates/sim/src/game/services/occupancy.rs",
  "server/crates/sim/src/game/services/pathing.rs",
  // The route finalizer is roster-neutral; its sole concrete Scout Car reference is a regression
  // proving parity with the current live non-pivot vehicle route. Keep that fixture count exact.
  "server/crates/sim/src/game/services/pathing/route_finalize.rs",
  "server/crates/sim/src/game/services/production.rs",
  // Scout Plane sorties still use a dedicated runtime kind outside normal ground-unit systems.
  "server/crates/sim/src/game/services/scout_plane.rs",
  "server/crates/sim/src/game/services/standability.rs",
  // Pump Jack placement is deliberately constrained to current oil resource nodes.
  "server/crates/sim/src/game/services/standability/pump_jack.rs",
  "server/crates/sim/src/game/services/world_query.rs",
  // Occupancy cache and reachability tests use a representative current-catalog Rifleman.
  "server/crates/sim/src/game/services/occupancy/cache.rs",
  "server/crates/sim/src/game/services/occupancy/reachability.rs",
  "server/crates/sim/src/game/setup.rs",
  "server/crates/sim/src/game/setup/dev_scenarios.rs",
  // Attack-move reload acquisition deliberately reproduces current Tank behavior; public faction
  // admission remains routed through the catalog-aware dev scenario launcher.
  "server/crates/sim/src/game/setup/dev_scenarios/attack_move_reload.rs",
  // Dynamic construction path-block is an intentionally Kriegsia-specific worker/building
  // fixture; public faction admission remains routed through the dev scenario launcher.
  "server/crates/sim/src/game/setup/dev_scenarios/dynamic_construction_path_block.rs",
  // Move-reload acquisition deliberately isolates the current Tank and Anti-Tank Gun interaction;
  // public faction admission remains routed through the catalog-aware dev scenario launcher.
  "server/crates/sim/src/game/setup/dev_scenarios/move_reload_acquisition.rs",
  // Replay-derived Factory fixture intentionally enumerates today's vehicle roster; public
  // faction admission remains routed through the catalog-aware dev scenario launcher.
  "server/crates/sim/src/game/setup/dev_scenarios/factory_wall_rally_spawn.rs",
  // Replay-derived vehicle-lock fixture intentionally recreates a current Kriegsia formation and
  // base landmark; public faction admission remains routed through the dev scenario launcher.
  "server/crates/sim/src/game/setup/dev_scenarios/replay_142_vehicle_lock.rs",
  // Replay-derived Rifleman fixture intentionally recreates a current Kriegsia unit at the exact
  // recorded corner contact; public faction admission remains routed through the dev launcher.
  "server/crates/sim/src/game/setup/dev_scenarios/replay_238_rifleman_corner_lock.rs",
  // Replay-derived worker oscillation fixture intentionally recreates the current Kriegsia Worker
  // and Machine Gunner interaction; public faction admission remains routed through the launcher.
  "server/crates/sim/src/game/setup/dev_scenarios/replay_256_worker_expansion_rally.rs",
  // Replay-derived Tank gap fixture intentionally recreates a current Kriegsia combined-vehicle
  // formation; public faction admission remains routed through the dev scenario launcher.
  "server/crates/sim/src/game/setup/dev_scenarios/replay_281_tank_gap.rs",
  // Replay-derived Scout Car fixture intentionally recreates a current Kriegsia formation;
  // public faction admission remains routed through the dev scenario launcher.
  "server/crates/sim/src/game/setup/dev_scenarios/replay_296_scout_car_stop.rs",
  // Replay-derived forest-lock fixture intentionally recreates a current Kriegsia vehicle group;
  // public faction admission remains routed through the dev scenario launcher.
  "server/crates/sim/src/game/setup/dev_scenarios/replay_303_scout_car_forest_lock.rs",
  // Replay 384 intentionally reproduces one historical Kriegsia Tank; admission stays catalog-owned.
  "server/crates/sim/src/game/setup/dev_scenarios/replay_384_tank_forest_lock.rs",
  // The lake reverse-path fixture deliberately isolates current Scout Car movement; public
  // faction admission remains routed through the catalog-aware dev scenario launcher.
  "server/crates/sim/src/game/setup/dev_scenarios/scout_car_lake_reverse_l_path.rs",
  // The open-ground L-path fixture deliberately isolates current Scout Car movement; public
  // faction admission remains routed through the catalog-aware dev scenario launcher.
  "server/crates/sim/src/game/setup/dev_scenarios/scout_car_open_ground_l_path.rs",
  // Tank damage-pursuit inspection deliberately seeds a fixed Kriegsia armor/Panzerfaust
  // matchup; public faction admission remains routed through the catalog-aware dev launcher.
  "server/crates/sim/src/game/setup/dev_scenarios/tank_damage_pursuit.rs",
  // Tank coax inspection deliberately seeds current roster targets as a no-fog dev fixture;
  // public faction admission still routes through the dev scenario launcher.
  "server/crates/sim/src/game/setup/dev_scenarios/tank_coax.rs",
  // Tank retreat inspection deliberately seeds a fixed Kriegsia armor matchup; public faction
  // admission remains routed through the catalog-aware dev scenario launcher.
  "server/crates/sim/src/game/setup/dev_scenarios/tank_retreat.rs",
  // Warrior Portal duel deliberately seeds the Cultivator faction and its paid production queue;
  // public faction admission remains routed through the catalog-aware dev scenario launcher.
  "server/crates/sim/src/game/setup/dev_scenarios/warrior_portal_duel.rs",
  "server/crates/sim/src/game/setup/dev_scenarios/layouts.rs",
  "server/crates/sim/src/game/setup/dev_scenarios/layouts/tank_traps.rs",
  "server/crates/sim/src/game/systems.rs",
  "server/crates/sim/src/game/upgrade.rs",
  // Static map-authoring reports deliberately publish one representative current-roster infantry
  // and vehicle profile. They do not admit factions or choose a player's roster.
  "server/crates/sim/src/game/map_authoring.rs",
  "server/crates/sim/src/protocol.rs",
  "server/crates/sim/src/rules/projection.rs",
  "server/src/dev_scenarios.rs",
  // This catalog entry is an intentionally Kriegsia-specific Command Car corner fixture; public
  // faction admission remains routed through the catalog-aware dev scenario launcher.
  "server/src/dev_scenarios/command_car_corner.rs",
  // These catalog entries expose replay-derived current-Kriegsia fixtures; public faction
  // admission remains routed through the catalog-aware dev scenario launcher.
  "server/src/dev_scenarios/replay_142_vehicle_lock.rs",
  "server/src/dev_scenarios/replay_238_rifleman_corner_lock.rs",
  "server/src/dev_scenarios/replay_256_worker_expansion_rally.rs",
  "server/src/dev_scenarios/replay_281_tank_gap.rs",
  "server/src/dev_scenarios/replay_296_scout_car_stop.rs",
  "server/src/dev_scenarios/replay_303_scout_car_forest_lock.rs",
  "server/src/dev_scenarios/replay_384_tank_forest_lock.rs",
  // This catalog entry exposes the intentionally Kriegsia-specific Scout Car lake fixture; public
  // faction admission remains routed through the catalog-aware dev scenario launcher.
  "server/src/dev_scenarios/scout_car_lake_reverse_l_path.rs",
  // This catalog entry exposes the intentionally Kriegsia-specific Scout Car L-path fixture;
  // public faction admission remains routed through the catalog-aware dev scenario launcher.
  "server/src/dev_scenarios/scout_car_open_ground_l_path.rs",
  // This catalog entry exposes the intentionally Kriegsia-specific Tank/Anti-Tank Gun fixture;
  // public faction admission remains routed through the catalog-aware dev scenario launcher.
  "server/src/dev_scenarios/move_reload_acquisition.rs",
  // These catalog entries describe intentionally Kriegsia-specific Tank retreat fixtures; public
  // faction admission remains routed through the catalog-aware dev scenario launcher.
  "server/src/dev_scenarios/tank_retreat.rs",
  // The frame-budget hellhole generator deliberately materializes a fixed current-roster Kriegsia
  // Lab checkpoint for benchmarking; runtime faction admission remains outside this offline tool.
  "server/src/bin/generate_fixed_roster_hellhole.rs",
  // The matching Lab driver deliberately churns that fixed current-roster stress fixture.
  "server/src/lobby/lab_scenario_driver.rs",
  // Game chat translates existing roster ids to player-facing labels; it does not admit factions.
  "server/src/lobby/critical_events.rs",
  "server/src/lobby/room_task.rs",
  "server/src/protocol.rs",
  // Deterministic Hellhole stress fixtures intentionally construct the current Kriegsia roster.
  "server/src/tools/hellhole_spec.rs",
  // Server-rendered wiki examples intentionally cite current catalog kinds.
  "server/src/wiki.rs",
]);

const sourceRoots = [
  "server/crates/ai/src",
  "server/crates/rules/src",
  "server/crates/sim/src",
  "server/src",
];
const offenders = [];
const approvedSpecialCaseBudgets = new Map([
  // Phase 7 final audit: catalog, economy helper, and command-service references intentionally
  // grew during the fixture, ability, and client-surface phases; keep the ratchet explicit until
  // those helpers shrink or move behind catalog APIs.
  // Tank Trap phases add current-catalog construction eligibility and gameplay command handling
  // for a default-faction obstacle before a broader catalog API can absorb obstacle placement.
  // Artillery Fire Control adds one Engineering Complex catalog entry for the current Kriegsia tech tree.
  // Scout Plane ability adds a Command Car carrier to the catalog.
  // Scout Plane research adds one Engineering Complex upgrade row to the catalog.
  // Entrenchment Phase 1 adds one Training Centre research entry and its negative Ekat assertion.
  // Stewardship Phase 3 moved ability and upgrade identity into this authoritative catalog owner;
  // the typed enum declarations and catalog rows intentionally raise the owner-file baseline.
  // The standard opening roster adds Rifleman and its count constant to the authoritative
  // Kriegsia loadout.
  // Frame tests select a real Depot to verify fog-scoped base evidence.
  ["server/crates/ai/src/sdk/frame.rs", 2],
  ["server/crates/ai/src/sdk/rulebook.rs", 6],
  // Opt-in layout keeps the resource-centered Depot exception explicit; route fixtures cover
  // wide-body lanes and reciprocal production access without adding production roster policy.
  ["server/crates/ai/src/sdk/world_queries.rs", 13],
  ["server/crates/ai/src/sdk/bases.rs", 2],
  ["server/crates/ai/src/sdk/base_placement.rs", 18],
  ["server/crates/ai/src/sdk/ground_route.rs", 55],
  // Cultivators intentionally reuses the existing depot/worker kinds in catalog rows and tests.
  // Tank Plus adds one Engineering Complex research row in the authoritative catalog.
  ["server/crates/rules/src/faction.rs", 139],
  ["server/crates/rules/src/economy.rs", 109],
  ["server/crates/sim/src/game/setup.rs", 30],
  ["server/crates/sim/src/game/worker_retreat.rs", 1],
  ["server/crates/sim/src/game/services/ability_orders.rs", 18],
  // Tank Trap deconstruction adds worker-only command validation and trap target admission.
  ["server/crates/sim/src/game/services/commands.rs", 259],
  ["server/crates/sim/src/game/services/commands/worker_targets.rs", 2],
  ["server/crates/sim/src/game/services/order_queue/worker_targets.rs", 2],
  ["server/crates/sim/src/game/services/repair.rs", 1],
  ["server/crates/sim/src/game/services/pathing/graph.rs", 2],
  ["server/crates/sim/src/game/services/movement/pivot_recovery.rs", 1],
  ["server/crates/sim/src/game/invariants.rs", 13],
  ["server/crates/sim/src/game/map_authoring.rs", 2],
  ["server/crates/sim/src/game/services/pathing/route_finalize.rs", 1],
]);
const budgetOverruns = [];
for (const root of sourceRoots) {
  for (const relPath of walk(root)) {
    if (!relPath.endsWith(".rs")) continue;
    if (relPath.endsWith("/tests.rs") || relPath.endsWith("_tests.rs") || relPath.includes("/tests/")) {
      continue;
    }
    const source = read(relPath);
    const directSpecialCases = source.match(new RegExp(currentFactionSpecialCase.source, "g")) ?? [];
    if (approvedSpecialCaseBudgets.has(relPath) && directSpecialCases.length > approvedSpecialCaseBudgets.get(relPath)) {
      budgetOverruns.push(`${relPath}: ${directSpecialCases.length} > ${approvedSpecialCaseBudgets.get(relPath)}`);
    }
    if (directSpecialCases.length === 0) continue;
    if (!approvedCurrentFactionFiles.has(relPath)) offenders.push(relPath);
  }
}

assert(
  offenders.length === 0,
  `new current-faction special-case file(s) need catalog API or checker approval:\n${offenders.join("\n")}`,
);

assert(
  budgetOverruns.length === 0,
  `approved high-risk file(s) added direct current-faction special cases; route through catalog APIs or raise the budget deliberately:\n${budgetOverruns.join("\n")}`,
);

console.log("faction assumption inventory check passed");
