FROM rust:1.97.0-bookworm AS rust-base

WORKDIR /app

FROM rust-base AS wasm-toolchain

ARG WASM_BINDGEN_CLI_VERSION=0.2.123

RUN rustup target add wasm32-unknown-unknown \
    && cargo install wasm-bindgen-cli --version "${WASM_BINDGEN_CLI_VERSION}" --locked

FROM rust-base AS server-builder

# Git metadata is not needed during compilation; deploy metadata is injected into
# the runtime image below so Rust artifacts stay reusable across commits.
COPY server/Cargo.toml server/Cargo.lock ./server/
COPY server/crates ./server/crates
COPY server/src ./server/src
COPY server/assets ./server/assets
COPY server/migrations ./server/migrations

WORKDIR /app/server
RUN cargo build --release --locked -p rts-server --bin rts-server

FROM wasm-toolchain AS wasm-builder

COPY server/Cargo.toml server/Cargo.lock ./server/
COPY server/crates ./server/crates
COPY server/src ./server/src
COPY server/assets ./server/assets
COPY server/migrations ./server/migrations
COPY scripts/build-sim-wasm.sh ./scripts/build-sim-wasm.sh

RUN RTS_SIM_WASM_OUT_DIR=/app/sim-wasm-out ./scripts/build-sim-wasm.sh \
    && test -s ./sim-wasm-out/rts_sim_wasm.js \
    && test -s ./sim-wasm-out/rts_sim_wasm_bg.wasm

FROM debian:bookworm-slim AS runtime

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates linux-perf \
    && perf --version \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /app/server

COPY --from=server-builder /app/server/target/release/rts-server /usr/local/bin/rts-server
COPY --from=server-builder /app/server/assets ./server/assets
COPY client ./client
COPY --from=wasm-builder /app/sim-wasm-out/rts_sim_wasm.js ./client/vendor/sim-wasm/rts_sim_wasm.js
COPY --from=wasm-builder /app/sim-wasm-out/rts_sim_wasm_bg.wasm ./client/vendor/sim-wasm/rts_sim_wasm_bg.wasm
COPY docs/context ./docs/context
COPY docs/design ./docs/design
COPY docs/wiki ./docs/wiki

RUN test -s ./client/assets/snapshot-streams/fixed-roster-hellhole.rtsstream \
    && test -s ./client/vendor/sim-wasm/rts_sim_wasm.js \
    && test -s ./client/vendor/sim-wasm/rts_sim_wasm_bg.wasm \
    && test -s ./client/assets/entrenchments/model-earthworks-v1.png \
    && test -s ./client/assets/rigs/anti-tank-gun-noshield-lowdetail/anti-tank-gun-noshield-lowdetail-white-v1-alpha.png \
    && test -s ./client/assets/rigs/artillery-a19-pass-03/generated/artillery-a19-components-pass-03-alpha.png \
    && test -s ./client/assets/rigs/building-emblems-preview/barracks-atlas-m14-team-tint.png \
    && test -s ./client/assets/rigs/building-emblems-preview/factory-atlas-team-tint.png \
    && test -s ./client/assets/rigs/building-emblems-preview/engineering_complex-atlas-team-tint.png \
    && test -s ./client/assets/rigs/building-emblems-preview/steelworks-atlas-team-tint.png \
    && test -s ./client/assets/rigs/building-emblems-preview/training_centre-atlas-mg42-panzerfaust-team-tint.png \
    && test -s ./client/assets/rigs/extractor-animation-poc/pump-jack-atlas.png \
    && test -s ./client/assets/rigs/barbed-wire-tangled/barbed-wire.png \
    && test -s ./client/assets/rigs/tank-trap-grounded-v2/atlas.png \
    && test -s ./client/assets/rigs/observation-post/atlas.png \
    && test -s ./client/assets/rigs/steel-mine-jackhammer/jackhammer-1940s-white.png \
    && test -s ./client/assets/rigs/resource-machinery/models.png \
    && test -s ./client/assets/rigs/resource-depot-worksite-preview/resource_depot-atlas.png \
    && test -s ./client/assets/rigs/resource-depot-warehouse-v1/atlas.png \
    && test -s ./client/assets/rigs/resource-depot-warehouse-v1/lookout/atlas.png \
    && test -s ./client/assets/rigs/military-buildings-v1/barracks/atlas.png \
    && test -s ./client/assets/rigs/military-buildings-v1/training/atlas.png \
    && test -s ./client/assets/rigs/industrial-buildings-v1/vehicle-a1/atlas.png \
    && test -s ./client/assets/rigs/industrial-buildings-v1/gun-balanced-v1/atlas.png \
    && test -s ./client/assets/rigs/industrial-buildings-v1/engineering-a1/atlas.png \
    && test -s ./client/assets/rigs/cultivator-nexus/nexus-atlas.png \
    && test -s ./client/assets/rigs/three-dao-pavilion/pavilion-atlas.png \
    && test -s ./client/assets/rigs/technique-library/library-atlas.png \
    && test -s ./client/assets/rigs/tournament-grounds/tournament-atlas.png \
    && test -s ./client/assets/rigs/proven-grounds/proven-atlas.png \
    && test -s ./client/assets/rigs/cultivator-shop/shop-atlas.png \
    && test -s ./client/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-0-neutral.png \
    && test -s ./client/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-0-fixed.png \
    && test -s ./client/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-0-paint.png \
    && test -s ./client/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-1-neutral.png \
    && test -s ./client/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-1-fixed.png \
    && test -s ./client/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-1-paint.png \
    && test -s ./client/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-2-neutral.png \
    && test -s ./client/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-2-fixed.png \
    && test -s ./client/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-2-paint.png \
    && test -s ./client/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-3-neutral.png \
    && test -s ./client/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-3-fixed.png \
    && test -s ./client/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-3-paint.png \
    && test -s ./client/assets/rigs/war-adept-cardinal-v2/generated/neutral.png \
    && test -s ./client/assets/rigs/war-adept-eight-v1/generated/neutral.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-v1/generated/neutral.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/neutral.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/intermediate-0-neutral.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/intermediate-1-neutral.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/intermediate-2-neutral.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/intermediate-3-neutral.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/standard-0-neutral.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/standard-1-neutral.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/standard-2-neutral.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/standard-3-neutral.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-thrust-v1/generated/neutral.png \
    && test -s ./client/assets/rigs/war-adept-dark-ready-v1/generated/neutral.png \
    && test -s ./client/assets/rigs/war-adept-relaxed-idle-v1/generated/neutral.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-thrust-v1/generated/remaining-0-neutral.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-thrust-v1/generated/remaining-1-neutral.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-thrust-v1/generated/remaining-2-neutral.png \
    && test -s ./client/assets/rigs/war-adept-cardinal-v2/generated/fixed.png \
    && test -s ./client/assets/rigs/war-adept-eight-v1/generated/fixed.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-v1/generated/fixed.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/fixed.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/intermediate-0-fixed.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/intermediate-1-fixed.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/intermediate-2-fixed.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/intermediate-3-fixed.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/standard-0-fixed.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/standard-1-fixed.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/standard-2-fixed.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/standard-3-fixed.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-thrust-v1/generated/fixed.png \
    && test -s ./client/assets/rigs/war-adept-dark-ready-v1/generated/fixed.png \
    && test -s ./client/assets/rigs/war-adept-relaxed-idle-v1/generated/fixed.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-thrust-v1/generated/remaining-0-fixed.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-thrust-v1/generated/remaining-1-fixed.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-thrust-v1/generated/remaining-2-fixed.png \
    && test -s ./client/assets/rigs/war-adept-cardinal-v2/generated/paint.png \
    && test -s ./client/assets/rigs/war-adept-eight-v1/generated/paint.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-v1/generated/paint.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/paint.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/intermediate-0-paint.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/intermediate-1-paint.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/intermediate-2-paint.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/intermediate-3-paint.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/standard-0-paint.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/standard-1-paint.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/standard-2-paint.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-run-v1/generated/standard-3-paint.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-thrust-v1/generated/paint.png \
    && test -s ./client/assets/rigs/war-adept-dark-ready-v1/generated/paint.png \
    && test -s ./client/assets/rigs/war-adept-relaxed-idle-v1/generated/paint.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-thrust-v1/generated/remaining-0-paint.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-thrust-v1/generated/remaining-1-paint.png \
    && test -s ./client/assets/rigs/war-adept-black-steel-thrust-v1/generated/remaining-2-paint.png \
    && test -s ./client/assets/rigs/sword-disciple-sixteen-v1/generated/page-0-neutral.png \
    && test -s ./client/assets/rigs/sword-disciple-sixteen-v1/generated/page-0-fixed.png \
    && test -s ./client/assets/rigs/sword-disciple-sixteen-v1/generated/page-0-paint.png \
    && test -s ./client/assets/rigs/sword-disciple-sixteen-v1/generated/page-1-neutral.png \
    && test -s ./client/assets/rigs/sword-disciple-sixteen-v1/generated/page-1-fixed.png \
    && test -s ./client/assets/rigs/sword-disciple-sixteen-v1/generated/page-1-paint.png \
    && test -s ./client/assets/rigs/command-car-packed-radio-preview/generated/command-car-packed-radio-stars-30-atlas-v4.png \
    && test -s ./client/assets/rigs/mortar-bulky-white/generated/mortar-bulky-white-atlas.png \
    && test -s ./client/assets/rigs/mortar-approved-five-v1/generated/north-fixed.png \
    && test -s ./client/assets/rigs/mortar-approved-five-v1/generated/north-paint.png \
    && test -s ./client/assets/rigs/mortar-approved-five-v1/generated/north-neutral.png \
    && test -s ./client/assets/rigs/mortar-approved-five-v1/generated/ne-fixed.png \
    && test -s ./client/assets/rigs/mortar-approved-five-v1/generated/ne-paint.png \
    && test -s ./client/assets/rigs/mortar-approved-five-v1/generated/ne-neutral.png \
    && test -s ./client/assets/rigs/mortar-approved-five-v1/generated/east-fixed.png \
    && test -s ./client/assets/rigs/mortar-approved-five-v1/generated/east-paint.png \
    && test -s ./client/assets/rigs/mortar-approved-five-v1/generated/east-neutral.png \
    && test -s ./client/assets/rigs/mortar-approved-five-v1/generated/south-fixed.png \
    && test -s ./client/assets/rigs/mortar-approved-five-v1/generated/south-paint.png \
    && test -s ./client/assets/rigs/mortar-approved-five-v1/generated/south-neutral.png \
    && test -s ./client/assets/rigs/mortar-approved-five-v1/generated/west-fixed.png \
    && test -s ./client/assets/rigs/mortar-approved-five-v1/generated/west-paint.png \
    && test -s ./client/assets/rigs/mortar-approved-five-v1/generated/west-neutral.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/nne-fixed.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/nne-paint.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/nne-neutral.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/ene-fixed.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/ene-paint.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/ene-neutral.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/ese-fixed.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/ese-paint.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/ese-neutral.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/se-fixed.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/se-paint.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/se-neutral.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/sse-fixed.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/sse-paint.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/sse-neutral.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/ssw-fixed.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/ssw-paint.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/ssw-neutral.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/sw-fixed.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/sw-paint.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/sw-neutral.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/wsw-fixed.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/wsw-paint.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/wsw-neutral.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/wnw-fixed.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/wnw-paint.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/wnw-neutral.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/nw-fixed.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/nw-paint.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/nw-neutral.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/nnw-fixed.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/nnw-paint.png \
    && test -s ./client/assets/rigs/mortar-approved-sixteen-v1/generated/nnw-neutral.png \
    && test -s ./client/assets/rigs/rifleman-experimental-v3/neutral-atlas.png \
    && test -s ./client/assets/rigs/rifleman-experimental-v3/fixed-atlas.png \
    && test -s ./client/assets/rigs/rifleman-experimental-v3/paint-atlas.png \
    && test -s ./client/assets/rigs/scout-plane-fw189-pass-01/generated/scout-plane-fw189-pass-01-alpha.png \
    && test -s ./client/assets/rigs/warrior-placeholder-pass-01/generated/warrior-runtime-strip.png \
    && test -s ./client/assets/rigs/disciple-dao/generated/wind-runtime-strip.png \
    && test -s ./client/assets/rigs/disciple-dao/generated/wind-melee-b-runtime-strip.png \
    && test -s ./client/assets/rigs/disciple-dao/generated/magic-runtime-strip.png \
    && test -s ./client/assets/rigs/disciple-dao/generated/war-yari-runtime-strip.png \
    && test -s ./client/assets/rigs/disciple-dao/generated/wind-master-runtime-strip.png \
    && test -s ./client/assets/rigs/disciple-dao/generated/war-master-runtime-strip.png \
    && test -s ./client/assets/rigs/disciple-dao/generated/magic-master-runtime-strip.png \
    && test -s ./client/assets/rigs/cultivator-golden/generated/warrior-runtime-strip.png \
    && test -s ./client/assets/rigs/cultivator-golden/generated/wind-melee-b-runtime-strip.png \
    && test -s ./client/assets/rigs/cultivator-golden/generated/war-yari-runtime-strip.png \
    && test -s ./client/assets/rigs/cultivator-golden/generated/magic-runtime-strip.png \
    && test -s ./client/assets/rigs/cultivator-golden/generated/wind-master-runtime-strip.png \
    && test -s ./client/assets/rigs/cultivator-golden/generated/war-master-runtime-strip.png \
    && test -s ./client/assets/rigs/cultivator-golden/generated/magic-master-runtime-strip.png \
    && test -s ./client/assets/rigs/cultivator-team-color/generated/warrior-runtime-strip.png \
    && test -s ./client/assets/rigs/cultivator-team-color/generated/wind-melee-b-runtime-strip.png \
    && test -s ./client/assets/rigs/cultivator-team-color/generated/war-yari-runtime-strip.png \
    && test -s ./client/assets/rigs/cultivator-team-color/generated/magic-runtime-strip.png \
    && test -s ./client/assets/rigs/cultivator-team-color/generated/wind-master-runtime-strip.png \
    && test -s ./client/assets/rigs/cultivator-team-color/generated/war-master-runtime-strip.png \
    && test -s ./client/assets/rigs/cultivator-team-color/generated/magic-master-runtime-strip.png \
    && test -s ./client/assets/rigs/kriegsia-team-color/generated/rifleman-atlas.png \
    && test -s ./client/assets/rigs/kriegsia-team-color/generated/panzerfaust-atlas.png \
    && test -s ./client/assets/rigs/kriegsia-team-color/generated/machine_gunner-atlas.png \
    && test -s ./client/assets/rigs/kriegsia-team-color/generated/scout_plane-atlas.png \
    && test -s ./client/assets/rigs/kriegsia-team-color/generated/tank-atlas.png \
    && test -s ./client/assets/rigs/kriegsia-team-color/generated/artillery-atlas.png \
    && test -s ./client/assets/rigs/kriegsia-team-color/generated/anti_tank_gun-atlas.png \
    && test -s ./client/assets/rigs/kriegsia-team-color/generated/mortar_team-atlas.png \
    && test -s ./client/assets/rigs/kriegsia-team-color/generated/scout_car-atlas.png \
    && test -s ./client/assets/rigs/kriegsia-team-color/generated/rocket_launcher-atlas.png \
    && test -s ./client/assets/rigs/machine-gunner-joint-sixteen-v1/generated/neutral.png \
    && test -s ./client/assets/rigs/machine-gunner-joint-sixteen-v1/generated/fixed.png \
    && test -s ./client/assets/rigs/machine-gunner-joint-sixteen-v1/generated/paint.png \
    && test -s ./client/assets/rigs/rifleman-c-sixteen-cartoon-v1/generated/neutral.png \
    && test -s ./client/assets/rigs/rifleman-c-sixteen-cartoon-v1/generated/fixed.png \
    && test -s ./client/assets/rigs/rifleman-c-sixteen-cartoon-v1/generated/paint.png \
    && test -s ./client/assets/rigs/infantry-animation-55-v1/generated/machine_gunner-neutral.png \
    && test -s ./client/assets/rigs/infantry-animation-55-v1/generated/machine_gunner-fixed.png \
    && test -s ./client/assets/rigs/infantry-animation-55-v1/generated/machine_gunner-paint.png \
    && test -s ./client/assets/rigs/panzerfaust-cardinal-animations-v1/generated/neutral.png \
    && test -s ./client/assets/rigs/panzerfaust-cardinal-animations-v1/generated/fixed.png \
    && test -s ./client/assets/rigs/panzerfaust-cardinal-animations-v1/generated/paint.png \
    && test -s ./client/assets/rigs/panzerfaust-rifleman-motion-v1/generated/neutral.png \
    && test -s ./client/assets/rigs/panzerfaust-rifleman-motion-v1/generated/fixed.png \
    && test -s ./client/assets/rigs/panzerfaust-rifleman-motion-v1/generated/paint.png \
    && test -s ./client/assets/rigs/panzerfaust-diagonal-actions-v1/generated/neutral.png \
    && test -s ./client/assets/rigs/panzerfaust-diagonal-actions-v1/generated/fixed.png \
    && test -s ./client/assets/rigs/panzerfaust-diagonal-actions-v1/generated/paint.png \
    && test -s ./client/assets/rigs/panzerfaust-intermediate-eight-v1/generated/a/fixed.png \
    && test -s ./client/assets/rigs/panzerfaust-intermediate-eight-v1/generated/a/paint.png \
    && test -s ./client/assets/rigs/panzerfaust-intermediate-eight-v1/generated/a/neutral.png \
    && test -s ./client/assets/rigs/panzerfaust-intermediate-eight-v1/generated/b/fixed.png \
    && test -s ./client/assets/rigs/panzerfaust-intermediate-eight-v1/generated/b/paint.png \
    && test -s ./client/assets/rigs/panzerfaust-intermediate-eight-v1/generated/b/neutral.png \
    && test -s ./client/assets/rigs/anti-tank-all-painted-candidate-v1/generated/p0/fixed.png \
    && test -s ./client/assets/rigs/anti-tank-all-painted-candidate-v1/generated/p0/paint.png \
    && test -s ./client/assets/rigs/anti-tank-all-painted-candidate-v1/generated/p0/neutral.png \
    && test -s ./client/assets/rigs/anti-tank-all-painted-candidate-v1/generated/p1/fixed.png \
    && test -s ./client/assets/rigs/anti-tank-all-painted-candidate-v1/generated/p1/paint.png \
    && test -s ./client/assets/rigs/anti-tank-all-painted-candidate-v1/generated/p1/neutral.png \
    && test -s ./client/assets/rigs/anti-tank-all-painted-candidate-v1/generated/p2/fixed.png \
    && test -s ./client/assets/rigs/anti-tank-all-painted-candidate-v1/generated/p2/paint.png \
    && test -s ./client/assets/rigs/anti-tank-all-painted-candidate-v1/generated/p2/neutral.png \
    && test -s ./client/assets/rigs/anti-tank-all-painted-candidate-v1/generated/p3/fixed.png \
    && test -s ./client/assets/rigs/anti-tank-all-painted-candidate-v1/generated/p3/paint.png \
    && test -s ./client/assets/rigs/anti-tank-all-painted-candidate-v1/generated/p3/neutral.png \
    && test -s ./client/assets/rigs/infantry-animation-55-v1/generated/panzerfaust-neutral.png \
    && test -s ./client/assets/rigs/infantry-animation-55-v1/generated/panzerfaust-fixed.png \
    && test -s ./client/assets/rigs/infantry-animation-55-v1/generated/panzerfaust-paint.png \
    && test -s ./client/assets/rigs/kriegsia-tank-sixteen-candidate-v2/review/tank-neutral.png \
    && test -s ./client/assets/rigs/kriegsia-tank-sixteen-candidate-v2/review/tank-fixed.png \
    && test -s ./client/assets/rigs/kriegsia-tank-sixteen-candidate-v2/review/tank-paint.png \
    && test -s ./client/assets/rigs/kriegsia-scout-sixteen-v1/review/scout-neutral.png \
    && test -s ./client/assets/rigs/kriegsia-scout-sixteen-v1/review/scout-fixed.png \
    && test -s ./client/assets/rigs/kriegsia-scout-sixteen-v1/review/scout-paint.png \
    && test -s ./client/assets/rigs/kriegsia-command-sixteen-v1/review/command-fixed.png \
    && test -s ./client/assets/rigs/kriegsia-command-sixteen-v1/review/command-paint.png \
    && test -s ./client/assets/rigs/kriegsia-command-sixteen-v1/review/command-neutral.png \
    && test -s ./client/assets/rigs/kriegsia-command-sixteen-v1/sources/accepted-eight-fixed.png \
    && test -s ./client/assets/rigs/kriegsia-command-sixteen-v1/sources/accepted-eight-paint.png \
    && test -s ./client/assets/rigs/kriegsia-command-sixteen-v1/sources/accepted-eight-neutral.png \
    && test -s ./client/assets/effects/disciple-arrow/arrow.png \
    && test -s ./client/assets/rigs/rocket-truck-gameplay-v1/fixed-0.png \
    && test -s ./client/assets/rigs/rocket-truck-gameplay-v1/paint-0.png \
    && test -s ./client/assets/rigs/rocket-truck-gameplay-v1/neutral-0.png \
    && test -s ./client/assets/rigs/rocket-truck-gameplay-v1/fixed-1.png \
    && test -s ./client/assets/rigs/rocket-truck-gameplay-v1/paint-1.png \
    && test -s ./client/assets/rigs/rocket-truck-gameplay-v1/neutral-1.png \
    && test -s ./client/assets/rigs/rocket-truck-gameplay-v1/fixed-2.png \
    && test -s ./client/assets/rigs/rocket-truck-gameplay-v1/paint-2.png \
    && test -s ./client/assets/rigs/rocket-truck-gameplay-v1/neutral-2.png \
    && test -s ./client/assets/rigs/rocket-truck-gameplay-v1/projectile.png \
    && test -s ./client/assets/rigs/tank-ps1/generated/tank-tiger-i-pass-11-white-alpha.png

ENV RTS_ADDR=0.0.0.0:8080
ENV RUST_LOG=info
ARG COMMIT_HASH
ENV COMMIT_HASH=${COMMIT_HASH}

EXPOSE 8080

CMD ["rts-server"]
