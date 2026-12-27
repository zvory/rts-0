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
    && test -s ./client/assets/decals/wreckage.png \
    && test -s ./client/assets/command-portraits.webp \
    && test -s ./client/assets/minimap-models-0072b2.webp \
    && test -s ./client/assets/minimap-models-009e73.webp \
    && test -s ./client/assets/minimap-models-56b4e9.webp \
    && test -s ./client/assets/minimap-models-7e57c2.webp \
    && test -s ./client/assets/minimap-models-cc79a7.webp \
    && test -s ./client/assets/minimap-models-d55e00.webp \
    && test -s ./client/assets/minimap-models-e69f00.webp \
    && test -s ./client/assets/minimap-models-f0e442.webp \
    && test -s ./client/assets/entrenchments/model-earthworks-v1.png \
    && test -s ./client/assets/rigs/extractor-animation-poc/pump-jack-atlas.png \
    && test -s ./client/assets/rigs/barbed-wire-tangled/barbed-wire.png \
    && test -s ./client/assets/rigs/tank-trap-grounded-v2/atlas.png \
    && test -s ./client/assets/rigs/observation-post/atlas.png \
    && test -s ./client/assets/rigs/steel-mine-jackhammer/jackhammer-1940s-white.png \
    && test -s ./client/assets/rigs/resource-machinery/models.png \
    && test -s ./client/assets/rigs/three-dao-pavilion/pavilion-atlas.png \
    && test -s ./client/assets/rigs/tournament-grounds/tournament-atlas.png \
    && test -s ./client/assets/rigs/proven-grounds/proven-atlas.png \
    && test -s ./client/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-0-fixed.png \
    && test -s ./client/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-0-paint.png \
    && test -s ./client/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-1-fixed.png \
    && test -s ./client/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-1-paint.png \
    && test -s ./client/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-2-fixed.png \
    && test -s ./client/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-2-paint.png \
    && test -s ./client/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-3-fixed.png \
    && test -s ./client/assets/rigs/bow-disciple-full16-candidate-v1/generated/page-3-paint.png \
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
    && test -s ./client/assets/rigs/command-car-packed-radio-preview/generated/command-car-packed-radio-stars-30-atlas-v4.png \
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
    && test -s ./client/assets/effects/disciple-arrow/arrow.png \
    && test -s ./client/assets/rigs/rocket-truck-gameplay-v1/projectile.png

ENV RTS_ADDR=0.0.0.0:8080
ENV RUST_LOG=info
ARG COMMIT_HASH
ENV COMMIT_HASH=${COMMIT_HASH}
# Deploy time in Unix seconds, reported by /api/server-status. Declared last so a new value only
# rebuilds these metadata layers.
ARG DEPLOYED_AT_UNIX
ENV RTS_DEPLOYED_AT_UNIX=${DEPLOYED_AT_UNIX}

EXPOSE 8080

CMD ["rts-server"]
