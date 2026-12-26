//! When the pack's Panzerfaust research is ordered, how many Panzerfausts it trains toward, and
//! the cap on training them.

use super::*;

/// Orders the Panzerfaust research when it is due (see the module docs).
pub(in crate::ai_core::decision) fn research(
    (actions, facts, memory, intents): (
        &mut AiActionContext<'_>,
        &AiFacts,
        &mut AiDecisionMemory,
        &mut Vec<AiIntent>,
    ),
    observation: &AiObservation,
    profile_id: &str,
) {
    if !active(profile_id) {
        return;
    }
    let tank_in_sight = observation
        .visible_enemies
        .iter()
        .any(|enemy| enemy.hp > 0 && enemy.kind == EntityKind::Tank);
    let factory_in_sight = observation
        .visible_enemies
        .iter()
        .any(|enemy| enemy.hp > 0 && enemy.kind == EntityKind::Factory);
    if tank_in_sight || factory_in_sight || super::super::push::remembered_tanks(memory) > 0 {
        memory.jeff_v1_1.faust_pack.armor_seen = true;
    }
    let upgrade = UpgradeKind::Panzerfausts;
    if guard() {
        let seen = tank_in_sight || super::super::push::remembered_tanks(memory) > 0;
        let raid = home_raid(observation);
        let pack = &mut memory.jeff_v1_1.faust_pack;
        pack.tank_seen |= seen;
        pack.raid = raid;
        if !memory.jeff_v1_1.faust_pack.tank_seen
            || super::super::ordered(facts, memory, upgrade)
            || !super::super::ordered(facts, memory, UpgradeKind::Entrenchment)
            || facts.complete_building_count(EntityKind::TrainingCentre) == 0
        {
            return;
        }
        let definition = upgrade::definition(upgrade);
        let (_, tank_oil) = rts_rules::economy::cost(EntityKind::Tank);
        if !off("pfoil") && !raid && actions.budget().oil() < definition.cost_oil + tank_oil {
            return;
        }
        if !super::super::research(actions, facts, memory, intents, upgrade) {
            actions.holdback_resources(definition.cost_steel, definition.cost_oil);
        }
        return;
    }
    if super::super::ordered(facts, memory, upgrade)
        || !super::super::ordered(facts, memory, UpgradeKind::Entrenchment)
        || facts.complete_building_count(EntityKind::TrainingCentre) == 0
    {
        return;
    }
    let definition = upgrade::definition(upgrade);
    if late() || float() {
        let (_, tank_oil) = rts_rules::economy::cost(EntityKind::Tank);
        let oil = actions.budget().oil();
        // `pftank` (testing): with `pflate`, the research comes once `pftn` enemy Tanks (default 2)
        // are remembered, from the Oil past its own cost alone. On Wald des Todes as player 2
        // against Pressure AI (beta 35607bd2f) Pressure had 3 Tanks at 6:00 and 8 at 7:00 against
        // Jeff's 3-5, and they killed 37 of Jeff's Riflemen in 6:00-8:00, before the 8:00 research.
        let tanks_early = !off("pftank")
            && super::super::push::remembered_tanks(memory) as f32
                >= super::super::param("pftn", 2.0);
        let due = if float() {
            oil >= FLOAT_OIL
        } else if tanks_early {
            oil >= definition.cost_oil
        } else {
            observation.tick >= LATE_TICKS && oil >= definition.cost_oil.saturating_add(tank_oil)
        };
        if due {
            super::super::research(actions, facts, memory, intents, upgrade);
        }
        return;
    }
    let due = tank_in_sight || observation.tick >= RESEARCH_TICKS;
    // `pfoil`: with no enemy Tank in sight, the research waits for the Oil past a Tank's, and holds
    // nothing back meanwhile. Researched at 4:15 with Jeff's Oil at 0-20, its 100 Oil and the
    // Panzerfausts' came out of Tanks: Jeff pushed at 9:00 with 6 Tanks instead of 9.
    let (_, tank_oil) = rts_rules::economy::cost(EntityKind::Tank);
    if !off("pfoil")
        && !tank_in_sight
        && actions.budget().oil() < definition.cost_oil.saturating_add(tank_oil)
    {
        return;
    }
    if !due || super::super::research(actions, facts, memory, intents, upgrade) {
        return;
    }
    actions.holdback_resources(definition.cost_steel, definition.cost_oil);
}

/// The Panzerfausts the pack trains toward, spent ones included so they are replaced.
pub(in crate::ai_core::decision) fn target(
    profile_id: &str,
    facts: &AiFacts,
    memory: &AiDecisionMemory,
) -> usize {
    let pack = &memory.jeff_v1_1.faust_pack;
    if !active(profile_id)
        || !(pack.armor_seen || pack.tank_seen)
        || !facts
            .completed_upgrades()
            .contains(&UpgradeKind::Panzerfausts)
    {
        return 0;
    }
    if guard() {
        return (GUARD_FAUSTS + pack.spent)
            .min(pack.alive + GUARD_MAX_TRAINED.saturating_sub(pack.trained));
    }
    let tanks = super::super::push::remembered_tanks(memory);
    let want = (BASE_FAUSTS + FAUSTS_PER_TANK * tanks)
        .min(MAX_FAUSTS)
        .max(if ready_mode() { READY_FAUSTS } else { 0 })
        + pack.spent;
    let want = want.min(pack.alive + MAX_TRAINED.saturating_sub(pack.trained));
    if ledger() {
        want.min(pack.alive + affordable(pack))
    } else {
        want
    }
}

/// Caps Panzerfaust training, queued ones counted, at `target`'s count: the trainer counts only
/// Panzerfausts out of the Barracks, so every free Barracks queued more while some trained.
pub(in crate::ai_core::decision) fn cap(
    (actions, facts, memory): (&AiActionContext<'_>, &AiFacts, &AiDecisionMemory),
    profile_id: &str,
    fausts: usize,
    max_counts: &mut Vec<(EntityKind, usize)>,
) {
    if !active(profile_id) {
        return;
    }
    let (steel, oil) = (actions.budget().steel(), actions.budget().oil());
    let built = facts.unit_count(EntityKind::Panzerfaust);
    // `pfoil`: Panzerfausts are trained only from the Steel and Oil past a Tank's and their own
    // (the base guard's also while an enemy Tank raids a base).
    let (tank_steel, tank_oil) = rts_rules::economy::cost(EntityKind::Tank);
    let (faust_steel, faust_oil) = rts_rules::economy::cost(EntityKind::Panzerfaust);
    let spare = if fill() && (late() || float()) {
        steel >= faust_steel && oil >= tank_oil.saturating_add(faust_oil)
    } else {
        steel >= tank_steel.saturating_add(faust_steel) && oil >= tank_oil.saturating_add(faust_oil)
    } || (guard() && memory.jeff_v1_1.faust_pack.raid);
    let spare_only = !off("pfoil") || late() || float();
    let cap = if !spare_only || spare {
        fausts
    } else {
        fausts.min(built)
    };
    max_counts.retain(|(kind, _)| *kind != EntityKind::Panzerfaust);
    max_counts.push((EntityKind::Panzerfaust, cap));
}
