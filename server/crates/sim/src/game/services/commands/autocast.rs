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
