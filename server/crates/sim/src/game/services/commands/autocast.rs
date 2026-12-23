use super::*;

pub(super) fn apply(
    ctx: &mut CommandExecutionContext<'_, '_>,
    player: u32,
    command: SimCommand,
    admission: CommandAdmissionPolicy,
    researched: &dyn Fn(u32) -> bool,
) {
    let SimCommand::SetAutocast {
        ability,
        units,
        enabled,
    } = command
    else {
        return;
    };
    if let Some(units) = validate_command_units(ctx.entities, ctx.events, player, units, admission)
    {
        if ability == AbilityKind::MortarFire && researched(player) {
            crate::game::mortar::set_autocast(ctx.entities, player, &units, enabled);
        }
        shop_items::set_autocast(ctx.entities, player, &units, ability, enabled);
    }
}

pub(super) fn set_auto_repair(
    ctx: &mut CommandExecutionContext<'_, '_>,
    player: u32,
    units: Vec<u32>,
    enabled: bool,
    admission: CommandAdmissionPolicy,
) {
    if let Some(units) = validate_command_units(ctx.entities, ctx.events, player, units, admission)
    {
        for id in units {
            if let Some(w) = ctx
                .entities
                .get_mut(id)
                .filter(|w| w.owner == player && w.hp > 0 && w.kind == EntityKind::Worker)
            {
                let Some(worker) = w.worker.as_mut() else {
                    continue;
                };
                worker.auto_repair = enabled;
                if !enabled && matches!(w.order(), Order::Repair(o) if o.automatic) {
                    w.clear_active_order();
                }
            }
        }
    }
}
