/// The deliberately small vocabulary of public tactical announcements.
/// These report existing decisions; they are not simulation commands.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum AiChatTag {
    AttackThreshold,
    RetreatOverwhelmed,
    InsufficientForces,
    Attacking,
    Counterattacking,
    TakingBase,
}
impl AiChatTag {
    pub fn text(self) -> &'static str {
        match self {
            Self::AttackThreshold => "15% attack triggered",
            Self::RetreatOverwhelmed => "Retreating: enemy force is overwhelming",
            Self::InsufficientForces => "Not enough forces",
            Self::Attacking => "Attacking",
            Self::Counterattacking => "Counterattacking",
            Self::TakingBase => "Taking a new base",
        }
    }
}
