//! The matchup micro's tactics and tuning (`Params`), parsed from the `mm` spec.

use super::*;

/// The tactics and their tuning, parsed from `key=value,...` (`Params::parse`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Params {
    /// Riflemen, Machine Gunners and Scout Cars leave enemy Tanks' reach.
    pub(crate) avoid: bool,
    /// Tiles past the threat's reach an avoiding unit keeps.
    pub(crate) avoid_margin: f32,
    /// An avoiding unit stays when an own Tank is this many tiles nearer the threat than it
    /// (0 = never stays).
    pub(crate) support: f32,
    /// An avoiding unit stays when an own Tank is within this many tiles of it (0 = off).
    pub(crate) near: f32,
    /// Vehicles keep their range advantage over what they outrange.
    pub(crate) kite: bool,
    /// Tiles past the target's reach a kiting unit keeps.
    pub(crate) kite_margin: f32,
    /// Riflemen with Methamphetamines kite too (they fire on the move).
    pub(crate) kite_rifles: bool,
    /// Units pick targets.
    pub(crate) focus: bool,
    /// A current target is kept unless another scores this many times better.
    pub(crate) focus_keep: f32,
    /// Wounded infantry under fire steps back below this HP share (0 = off).
    pub(crate) pull: f32,
    /// Infantry closes on Machine Gunners within this many tiles (0 = off).
    pub(crate) charge: f32,
    /// Tanks stop to ramp their cannon when enemy Tanks are in sight but not yet this close.
    pub(crate) stand: f32,
    /// ...and only against enemy Tanks on the move.
    pub(crate) stand_moving: bool,
    /// Focus picks among enemies this many tiles past the unit's reach: infantry, vehicles.
    pub(crate) focus_slack: f32,
    pub(crate) focus_slack_vehicle: f32,
    /// What a Tank's focus picks: 0 nothing (the simulation's own targeting), 1 armored targets
    /// only (the coax already shoots infantry on its own), 2 anything.
    pub(crate) tank_focus: u32,
    /// Scout Cars' kite margin (Tanks use `kite_margin`).
    pub(crate) kite_margin_scout: f32,
    /// Avoid parked enemy Tanks too, not only moving ones.
    pub(crate) avoid_parked: bool,
    /// An avoiding unit stays held while the threat is within this many tiles past its avoid line.
    pub(crate) avoid_hold: f32,
    /// Charge only when no enemy Tank is in contact.
    pub(crate) charge_no_tank: bool,
    /// Enemies within this many tiles are in contact.
    pub(crate) contact: f32,
    /// Ticks before a unit is ordered again with the same tactic.
    pub(crate) reorder: u32,
    /// Ticks without contact before a unit goes back to its other orders.
    pub(crate) release: u32,
    /// Which own unit families the micro steers.
    pub(crate) tanks: bool,
    pub(crate) rifles: bool,
    pub(crate) scouts: bool,
    /// Leave units alone while Jeff has them on a building, worker or trap (raids), for this
    /// many ticks after the order or while they still shoot it (0 = off).
    pub(crate) eco: u32,
    /// A unit Jeff sends away from the fight with a plain move keeps that order (only avoid
    /// still steers it).
    pub(crate) respect_retreat: bool,
    /// What a Machine Gunner's focus picks: 0 nothing, 1 only targets already in reach (an
    /// attack order out of reach tears the gun down to chase), 2 like other infantry.
    pub(crate) mg_focus: u32,
    /// A Machine Gunner sets up (holds) when enemy infantry comes within this many tiles but is
    /// not yet in its reach, rather than walking in packed (0 = off).
    pub(crate) mg_stand: f32,
    /// Tanks' focus slack (negative = only targets that far inside the current reach: an attack
    /// order on a target past it moves a parked Tank, which drops its reach to 5).
    pub(crate) focus_slack_tank: f32,
    /// Units within this many tiles of an own building do not avoid: they defend it (0 = off).
    pub(crate) defend: f32,
    /// Focus weighs an armored target by the armor face it shows (side 1.5, rear 1.7).
    pub(crate) facing_focus: bool,
    /// A standing Tank turns its hull to an enemy Tank within this many tiles (and farther than
    /// 7) that it shows its side or rear to (0 = off).
    pub(crate) face: f32,
    /// An avoiding unit stays when at least this many own Panzerfausts are within `near` tiles
    /// of it: it screens them while they hit the Tank (0 = off).
    pub(crate) pzf_screen: u32,
    /// `bare`: the own-Tank screen and building-defence exceptions to avoid hold only while an
    /// enemy this unit can hurt (infantry, an AT gun crew, a worker) is within this many tiles
    /// (0 = off). Over 32 battery games vs Pressure and Eco AI (2026-12-18) 14 Riflemen a game died
    /// to Tanks with no enemy infantry within 8 tiles, 10 of them walking beside an own Tank: a
    /// Rifleman does 1 HP a hit to a Tank, so those deaths bought nothing.
    pub(crate) bare: f32,
    /// `pfsnipe`: a Tank shells the nearest enemy Panzerfaust within this many tiles and in its
    /// current reach before anything else (0 = off). One shell (60) kills a Panzerfaust (45 HP);
    /// over 32 battery games vs Pressure and Eco AI (2026-12-18) 3-6 Panzerfausts killed 1.4 Jeff
    /// Tanks a game from 5.4 tiles while the Tank's focus was on an enemy Tank (75% of their hits),
    /// with every own Rifleman behind the Tank (95%).
    pub(crate) pf_snipe: f32,
    /// `atdodge`: a Tank within an enemy AT gun's 22-tile range plus this many tiles, seen or
    /// remembered (`atgmem`), shells the gun if it is in the Tank's own reach and otherwise backs
    /// out of the gun's range in reverse hops, front armor to the gun (0 = off). In 20 human games
    /// (Dec 2026) AT guns killed 32 of Jeff's Tanks in tomis's four AT gun games, all lost: 2-3 hits
    /// from 15-22 tiles in 5-10 s, the Tank parked, firing at the gun in 2 of the 32.
    pub(crate) at_dodge: f32,
    /// How long (s) a seen AT gun's place counts for `atdodge`.
    pub(crate) at_memory: f32,
    /// `atcharge`: under `atdodge`, a Tank charges a visible gun instead of backing out when own
    /// Tanks within 12 tiles of it outnumber the guns and enemy Tanks within 12 tiles of the gun by
    /// at least this many (0 = never charge). A gun has 45 HP: one Tank shell kills it.
    pub(crate) at_charge: f32,
    /// `atblind`: a parked (idle) Tank that loses at least 60 HP between decisions with no visible
    /// enemy it could fight back (a Tank within 15 tiles, a Panzerfaust within 7) backs away from the
    /// nearest AT gun seen lately, else toward home, for this many seconds (0 = off). In tomis's AT
    /// gun games this matches 30 of 102 gun hits on Jeff's Tanks (59 hits came while idle). Jeff
    /// plays 4 (`JEFF_V1_1_MM`); 32 bot games: same outcomes, Tanks lost 10.6 -> 9.8 a game.
    pub(crate) at_blind: f32,
    /// `athunt`: Riflemen within this many tiles of a visible enemy AT gun that no enemy Tank
    /// covers attack it (a gun cannot hurt infantry much) (0 = off).
    pub(crate) at_hunt: f32,
    /// Focus slack applies to soft targets that outrange infantry too (off: infantry steps past
    /// its reach only toward targets it outranges or matches; lab and in-game neutral).
    pub(crate) slack_outranged: bool,
    /// Siege: with no enemy Tank about, a Tank stops this many tiles short of the nearest enemy
    /// infantry and shells it from outside its reach (the cannon ramps to 14 tiles standing; a
    /// Tank that drives on stops only at its 5-6 tile moving reach, inside theirs) (0 = off).
    pub(crate) siege: f32,
    /// A Tank below this HP share that enemies are shooting backs out behind a healthier own
    /// Tank within 8 tiles (0 = off).
    pub(crate) pull_tank: f32,
    /// Fall back when the own force nearby is weaker than the enemy force by this ratio (0 = off).
    pub(crate) odds: f32,
    /// Infantry stays out of the reach of a set-up enemy Machine Gunner while an own Tank is
    /// within this many tiles to shell it instead (0 = off).
    pub(crate) mg_wait: f32,
    /// Gather: a unit ahead of its group, not yet under fire, waits while own units still on the
    /// move within this many tiles behind it are worth at least half of what stands with it
    /// (0 = off).
    pub(crate) gather: f32,
    /// Join: a unit out of contact walks to an enemy that own units are fighting within this
    /// many tiles (0 = off).
    pub(crate) join: f32,
    /// Scout Cars always leave enemy Tanks' reach: no own-Tank screen, no defending.
    pub(crate) scout_free: bool,
    /// A Tank another system has on a raid or a building (reserved or directed) comes under the
    /// micro while an enemy Tank is within this many tiles of it (0 = off): it fights the Tank
    /// instead of shooting the mine while the Tank shoots it.
    pub(crate) tank_break: f32,
    /// ...and the same for the other kinds the micro steers, against any enemy fighter
    /// (0 = off).
    pub(crate) unit_break: f32,
    /// Face turns toward enemy Tanks no nearer than this (a Point turn keeps the cannon's ramp
    /// and the Tank fires while turning, so near Tanks can be faced too).
    pub(crate) face_min: f32,
    /// Face only Tanks that have stood this many ticks (a moving Tank is left to its path).
    pub(crate) face_still: u32,
    /// Mass: Riflemen outside a standing enemy Machine Gunner's reach wait there until this many
    /// Riflemen per Machine Gunner stand ready near it, then all go in on it (0 = off).
    pub(crate) mass: f32,
    /// How far past the Machine Gunner's reach a Rifleman counts as ready (tiles).
    pub(crate) mass_ring: f32,
    /// Join skips, for units that avoid Tanks, enemies inside an enemy Tank's reach (plus the
    /// avoid margin) unless an own Tank is near that enemy.
    pub(crate) join_safe: bool,
    /// Mass also near own buildings (off: defenders go straight in, the gun is shooting the base).
    pub(crate) mass_home: bool,
    /// Join does not send infantry at an enemy within this many tiles past a standing enemy
    /// Machine Gunner's reach (one by one into a gun it outranges); 0 = off.
    pub(crate) join_no_mg: f32,
    /// No join for a unit within this many tiles of an own building (home defenders keep their
    /// posts instead of walking to the next fight); 0 = off.
    pub(crate) join_home: f32,
    /// `standfire`: a Tank already standing at full reach is not held again by the Stand rule; it
    /// focuses what is in its reach, else keeps standing without a fresh Hold.
    pub(crate) stand_fire: bool,
    /// `dwell` (APM redesign, testing): ticks a unit keeps its last micro order before a different
    /// one replaces it, except to step out of danger (avoid, pull) or when its attack target is
    /// gone (0 = off: a mode change re-orders at once, a same-mode change after `reorder`).
    pub(crate) dwell: u32,
    /// `relx`: a held unit is let go only after `release` ticks with no enemy within `contact` plus
    /// this many tiles, while it is still busy (an idle one goes back to its other orders; 0 = off).
    pub(crate) release_extra: f32,
    /// `jstick`: a joining unit keeps the enemy it walks at while that enemy still qualifies, rather
    /// than switching to whichever is nearest now.
    pub(crate) join_stick: bool,
    /// `refresh`: ticks before an unchanged micro order is sent again (0 = `reorder` x 4).
    pub(crate) refresh: u32,
    /// `facedeg`: a standing Tank turns to an enemy Tank only when it is more than this many
    /// degrees off its hull (0 = off: whenever the Tank shows it its side or rear, 45 degrees).
    pub(crate) face_deg: f32,
    /// `ptkeep`: a standing Tank the micro already has on Hold or turning (Point) gets no fresh
    /// Hold from the Stand rule (a Hold replaces the turn order and stops the turn).
    pub(crate) point_keep: bool,
    /// `stall` (ticks, 0 = off; `JEFF_V1_1_MM` plays 450): a held unit with no fight about it for
    /// this long (no visible enemy within `contact` + 4 tiles loses hit points, it loses none and
    /// does not move half a tile) is let go for `stallfree` ticks, back on its other orders. On
    /// Crossroads against Eco AI (s90 p2) 22 push Tanks stood held from 17:00 to the 40:00 cap
    /// across a lake from Machine Gunners in a forest they could see but not shoot, and the micro
    /// stripped the push's order to drive round to the enemy main.
    pub(crate) stall: u32,
    /// `stallfree`: ticks a unit let go by `stall` stays out of the micro.
    pub(crate) stall_free: u32,
    /// `unjam` (ticks, 0 = off; `JEFF_V1_1_MM` plays 600): a Tank in move state that has not moved half a tile for
    /// this long steps 3 tiles away from the own units around it, then gets its order back. On
    /// Schone Tage against Eco AI (s92 p2) 12 Tanks stood wedged in move state from 15:00 to the cap.
    pub(crate) unjam: u32,
    /// `stallr` (0 = always): stalled units are let go and wedged Tanks step aside (`stall`,
    /// `unjam`) only while Jeff's army is worth this many times the enemy army remembered.
    pub(crate) stall_ratio: f32,
    /// `stallmin`: and only while Jeff's own army is worth at least this. The push remembers only
    /// enemy units seen lately, so a ratio alone opened at 5:51 on Schone Tage against Rush AI (s93
    /// p1), Jeff 5,300 against an enemy 3,300, and turned a win into a loss.
    pub(crate) stall_min: f32,
}

impl Default for Params {
    fn default() -> Self {
        Self {
            avoid: true,
            avoid_margin: 3.0,
            support: 0.0,
            near: 8.0,
            kite: true,
            kite_margin: 0.75,
            kite_rifles: false,
            focus: true,
            focus_keep: 1.3,
            pull: 0.0,
            charge: 0.0,
            stand: 6.0,
            stand_moving: true,
            focus_slack: 1.0,
            focus_slack_vehicle: 0.5,
            tank_focus: 1,
            kite_margin_scout: 1.5,
            avoid_parked: true,
            avoid_hold: 3.0,
            charge_no_tank: true,
            contact: 10.0,
            reorder: 15,
            release: 45,
            tanks: true,
            rifles: true,
            scouts: true,
            eco: 150,
            respect_retreat: true,
            mg_focus: 0,
            mg_stand: 0.0,
            focus_slack_tank: 0.5,
            defend: 15.0,
            facing_focus: true,
            face: 16.0,
            pzf_screen: 0,
            bare: 0.0,
            pf_snipe: 0.0,
            at_dodge: 0.0,
            at_memory: 20.0,
            at_charge: 0.0,
            at_blind: 0.0,
            at_hunt: 0.0,
            slack_outranged: true,
            siege: 0.0,
            pull_tank: 0.0,
            odds: 0.0,
            mg_wait: 0.0,
            gather: 0.0,
            join: 0.0,
            scout_free: false,
            tank_break: 0.0,
            unit_break: 0.0,
            face_min: 7.0,
            face_still: 30,
            mass: 0.0,
            mass_ring: 4.0,
            join_safe: false,
            mass_home: true,
            join_no_mg: 0.0,
            join_home: 0.0,
            stand_fire: false,
            dwell: 0,
            release_extra: 0.0,
            join_stick: false,
            refresh: 0,
            face_deg: 0.0,
            point_keep: false,
            stall: 0,
            stall_free: 450,
            unjam: 0,
            stall_ratio: 0.0,
            stall_min: 0.0,
        }
    }
}

impl Params {
    /// Everything off: plain attack-move with the simulation's own targeting.
    pub(crate) fn none() -> Self {
        Self {
            avoid: false,
            kite: false,
            kite_rifles: false,
            focus: false,
            pull: 0.0,
            charge: 0.0,
            stand: 0.0,
            ..Self::default()
        }
    }

    /// `key=value` pairs over the defaults; `none` first starts from everything off.
    pub(crate) fn parse(spec: &str) -> Result<Self, String> {
        let mut params = Self::default();
        for pair in spec
            .split(',')
            .map(str::trim)
            .filter(|pair| !pair.is_empty())
        {
            if pair == "none" {
                params = Self::none();
                continue;
            }
            let (key, value) = pair
                .split_once('=')
                .ok_or_else(|| format!("expected key=value, got {pair:?}"))?;
            let number: f32 = value
                .parse()
                .map_err(|_| format!("bad number in {pair:?}"))?;
            let flag = number != 0.0;
            match key {
                "avoid" => params.avoid = flag,
                "am" => params.avoid_margin = number,
                "support" => params.support = number,
                "near" => params.near = number,
                "kite" => params.kite = flag,
                "km" => params.kite_margin = number,
                "kr" => params.kite_rifles = flag,
                "focus" => params.focus = flag,
                "fk" => params.focus_keep = number,
                "pull" => params.pull = number,
                "charge" => params.charge = number,
                "stand" => params.stand = number,
                "sm" => params.stand_moving = flag,
                "fr" => params.focus_slack = number,
                "frv" => params.focus_slack_vehicle = number,
                "tf" => params.tank_focus = number as u32,
                "kms" => params.kite_margin_scout = number,
                "ap" => params.avoid_parked = flag,
                "ah" => params.avoid_hold = number,
                "cnt" => params.charge_no_tank = flag,
                "contact" => params.contact = number,
                "reorder" => params.reorder = number as u32,
                "release" => params.release = number as u32,
                "tanks" => params.tanks = flag,
                "rifles" => params.rifles = flag,
                "scouts" => params.scouts = flag,
                "eco" => params.eco = number as u32,
                "rr" => params.respect_retreat = flag,
                "mgf" => params.mg_focus = number as u32,
                "mgs" => params.mg_stand = number,
                "frt" => params.focus_slack_tank = number,
                "defend" => params.defend = number,
                "ff" => params.facing_focus = flag,
                "face" => params.face = number,
                "nearp" => params.pzf_screen = number as u32,
                "bare" => params.bare = number,
                "pfsnipe" => params.pf_snipe = number,
                "atdodge" => params.at_dodge = number,
                "atgmem" => params.at_memory = number,
                "atcharge" => params.at_charge = number,
                "atblind" => params.at_blind = number,
                "athunt" => params.at_hunt = number,
                "fso" => params.slack_outranged = flag,
                "siege" => params.siege = number,
                "pullt" => params.pull_tank = number,
                "odds" => params.odds = number,
                "mgw" => params.mg_wait = number,
                "gather" => params.gather = number,
                "join" => params.join = number,
                "sf" => params.scout_free = flag,
                "tb" => params.tank_break = number,
                "ub" => params.unit_break = number,
                "fmin" => params.face_min = number,
                "fst" => params.face_still = number as u32,
                "mass" => params.mass = number,
                "mring" => params.mass_ring = number,
                "js" => params.join_safe = flag,
                "mh" => params.mass_home = flag,
                "jnm" => params.join_no_mg = number,
                "jh" => params.join_home = number,
                "stfire" => params.stand_fire = flag,
                "dwell" => params.dwell = number as u32,
                "relx" => params.release_extra = number,
                "jstick" => params.join_stick = flag,
                "refresh" => params.refresh = number as u32,
                "facedeg" => params.face_deg = number,
                "ptkeep" => params.point_keep = flag,
                "stall" => params.stall = number as u32,
                "stallfree" => params.stall_free = number as u32,
                "unjam" => params.unjam = number as u32,
                "stallr" => params.stall_ratio = number,
                "stallmin" => params.stall_min = number,
                other => return Err(format!("unknown matchup key {other:?}")),
            }
        }
        Ok(params)
    }

    /// Whether the micro steers this own kind under these parameters.
    pub(crate) fn steers_kind(&self, kind: EntityKind) -> bool {
        match kind {
            EntityKind::Tank => self.tanks,
            EntityKind::ScoutCar => self.scouts,
            EntityKind::Rifleman | EntityKind::Panzerfaust | EntityKind::MachineGunner => {
                self.rifles
            }
            _ => false,
        }
    }
}
