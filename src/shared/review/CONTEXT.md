# Review rules

The `review:` section of a repo's manifest: the repo's own rules for which pull requests get an adversarial
review, how many reviews, which lenses, and whether the review blocks the merge.

## Words

- **`Review`**: a review section, a list of named rules.
- **`ReviewRule`**: one named rule with a `match` and a `require` part.
- **match**: which PRs a rule covers: `paths` globs, `authors` (any, people, agents), `labels`, `labels_skip`, `min_lines_changed`, `drafts`.
- **require**: what a matched rule asks for: `reviews` (default 1), `lenses`, `blocks_merge` (default false).
- **`DEFAULT_REVIEW`**: the rule that applies with no section: every non-draft PR from an agent gets one review.
- **`ReviewPr`**: what a rule needs to know about a PR: changed paths, labels, lines changed, author kind, draft.
- **`MatchedRule`**: a rule a PR matched and what it asks for.
- **loosening**: a change that weakens the base's rules: a rule gone, fewer reviews, a merge no longer blocked, or fewer PRs or lenses covered.

## Owns

- The schema of the `review:` section (`reviewSchema`), including that rule names are unique.
- Matching a PR against the rules, in order; a PR can match several, and each needs its review.
- Reading the section from the PR's base ref through git, never the working tree or the PR head.
- Listing what an override loosens against the base, so an override can only tighten.

## Never does

- Never imports `src/ui`.
- Never acts on the later fields (`skill`, `skill_args`, `ticket_coverage`, `reviewer`, `agent_may`, `escalate`): it accepts and keeps them for the reviewer agents.
- Never defines its own glob rules: it uses `globRegExp` from `src/shared/verify/changes.ts`.
- Never rejects an override itself: `src/shared/manifest/validate-layers.ts` calls `reviewLoosenings` and reports.

## Entry points

- `src/shared/review/rules.ts`: `reviewSchema`, the section's schema, used by `src/shared/manifest/schema.ts`.
- `src/shared/review/rules.ts`: `reviewLoosenings`, what one section loosens against another, used by manifest layer checks.
- `src/shared/review/rules.ts`: `matchReview`, the rules a PR matches, in order.
- `src/shared/review/rules.ts`: `reviewAt`, the review section on a git ref and the manifest file it came from.
