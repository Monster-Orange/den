# Skill packs

The skill packs Den ships with the engine, pinned file by file, and which of their skills an agent gets: chosen from the install's settings, the persona and the agent, then built into a read-only plugin folder for the runtime.

## Words

- **pack**: a folder of skills under the engine's `skill-packs/` directory (`SKILL_PACKS_DIR`).
- **`PackPin`**: a pack's entry in `packs.json`: its source, commit, MIT licence and copyright, excluded paths, patches, `default_off` skills and the sha256 of every file.
- **`Packs`**: every pin by pack name, as `readPacks` reads `packs.json`.
- **skill**: a `skills/<name>/SKILL.md` folder inside a pack.
- **default skills**: a pin's skills minus its `default_off` ones.
- **`SkillPacksConfig`**: the install's `skill_packs` setting: on or off, and per pack `on`, `skills` (`"all"` or a list) and `exclude`.
- **`AgentPacks`**: a persona's or agent's own `skill_packs`: `off`, `on`, or a list of pack names.
- **plugin dir**: the built copy of a pack holding only the chosen skills, at `<state>/skill-packs/<name>@<commit>/<skill set hash>`.
- **person's own plugin**: a pack the person already installed in Claude Code (`plugins/installed_plugins.json`); the agent uses that one, not Den's copy.

## Owns

- Reading and checking `skill_packs` from `den.yml` and `user.yml`, merged key by key, with an error naming the bad key and the allowed values.
- Resolving one agent's packs and skills: the install setting first, then the agent's choice, else the persona's.
- Checking a pack against its pin before use: every file present with its pinned hash, nothing extra, and the MIT `LICENSE` with the pin's copyright.
- The skill pack cache under the state dir: plugin dirs built in a temp folder, made read-only, checked against the pin again, then renamed into place.
- The note an agent's start shows when a runtime doesn't take skill packs, or when the person's own plugin is used.

## Never does

- Write `packs.json`: `scripts/skill-pack-update.mjs` updates the pins.
- Launch the agent or write its runtime flags: `src/ui/cli/agent-ops.ts` passes the plugin dirs on.
- Give skill packs to a runtime other than `den-claude` (`SKILL_PACK_RUNTIMES`).
- Import anything from `src/ui`.

## Entry points

- `src/shared/skill-packs/launch.ts`: `agentSkillPacks`, the plugin dirs (and a note) for one agent's start.
- `src/shared/skill-packs/launch.ts`: `readSkillPacksConfig`, the merged and checked install setting.
- `src/shared/skill-packs/launch.ts`: `SKILL_PACKS_DIR`, where the shipped packs live.
- `src/shared/skill-packs/pin.ts`: `readPacks`, every pack's pin from `packs.json`.
- `src/shared/skill-packs/config.ts`: `parseAgentSkillPacks` and `defaultSkills`, check a persona's or agent's choice and list a pin's default skills.
- `src/shared/skill-packs/build.ts`: `SKILL_PACK_CACHE`, the cache folder's name under the state dir.
