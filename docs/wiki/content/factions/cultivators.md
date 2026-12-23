---
name: Cultivators
summary: Earn team Cosmic Energy to summon a single Adept per player.
constants: DAO_, DISCIPLE_, CULTIVATOR_, MAGIC_, MAX_DAO_
---
**Cultivators** train {{unit:warrior|Sword Disciples}} and {{unit:bow_novice|Bow Novices}} at the {{building:portal}}. Both earn Cosmic Energy from damage and stay in their original role.

## Your Adept

At {{ADEPT_UNLOCK_ENERGY}} team Cosmic Energy, each Cultivator receives a free Wind, War or Magic Adept at a random completed Portal they own. The energy stays in the bank. Build a Portal if you have none.

One Adept or Master can be alive per player. After death, the unit returns at your oldest surviving completed Nexus with the same Dao, rank and insight. The wait starts at 10 seconds and grows with match time. Items are lost.

## Insight

Only Adepts gain insight. They add the same amount to team Cosmic Energy. Base units earn energy using the same basic damage rates.

| Damage to | Insight per HP |
|---|---|
| Units | {{DISCIPLE_INSIGHT_PER_HP_UNITS}} |
| Buildings | {{DISCIPLE_INSIGHT_PER_HP_BUILDINGS}} (a {{unit:wind_adept}} gets {{DISCIPLE_INSIGHT_PER_HP_WIND_EXTRACTORS}} from extractors) |
| {{unit:tank|Tanks}}, by a {{unit:war_adept}} | {{DISCIPLE_INSIGHT_PER_HP_WAR_TANKS}} |

- A {{unit:magic_adept}} also gains {{MAGIC_ANCHOR_DEATH_INSIGHT}} insight for every enemy unit that dies inside its Vector Field.
- The {{ability:doubleXp}} item from the {{building:shop}} multiplies all insight by {{DOUBLE_XP_INSIGHT_MULTIPLIER}}.

## Master rank

Adept insight caps at {{DISCIPLE_EVOLVED_INSIGHT_CAP}}. Master rank is available in custom scenarios. Reaching the cap does not promote or heal the unit.

- HP ×{{DAO_MASTER_HP_MULTIPLIER}}, damage ×{{DAO_MASTER_DAMAGE_MULTIPLIER}}, speed ×{{DAO_MASTER_SPEED_MULTIPLIER}}, and a ×{{DAO_MASTER_BODY_SCALE}} larger body. War Masters deal another ×{{DAO_WAR_MASTER_DAMAGE_MULTIPLIER}}.
- Wind and Magic Masters' attacks reach {{unit:wind_adept.master.armorPenetration|pct}} armor penetration.
- Stronger abilities: {{WIND_DASH_MASTER_CHARGES}} Blink charges, a bigger and faster Vector Field, a {{MAGIC_MASTER_SHIELD_CAPACITY}}-HP Shield, and Throw Sword {{THROW_SWORD_ADEPT_COOLDOWN_MULTIPLIER|x}} as often.
- Item slots: {{CULTIVATOR_MASTER_ITEM_CAPACITY}}, up from {{CULTIVATOR_ITEM_CAPACITY}}.

Each Adept's page shows its own Master numbers.
