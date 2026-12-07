# Pelican on a bike: lake dodge

Day 5 of [Advent of AI Slop](https://advent-of-slop.quesma.com). A pelican pedals a paddle-wheel water bike across a
lake at sunset. Steer it around rocks, reeds, grumpy ducks and swans, gulls that dive at your line, and pike that
leap out of the water (watch for the ripple before they jump). Scoop up the glowing bread for bonus metres.

Play: **arrows / WASD** to steer, **drag** on a phone, **M** to mute.

## Sources

None. Everything, from the pelican to the pike, is drawn with the canvas API in `src/main.ts`, and the sounds are
synthesised with the Web Audio API.

## How it was made

Built by Claude (Opus 5.5, model `claude-opus-5-5`) as an agent in a Claude chat session, from a one-line brief:
the pelican rides on a lake and has to dodge fish, birds, rocks and grass. Vite and TypeScript, from the
[Advent of AI Slop template](https://github.com/QuesmaOrg/advent-of-slop-template). Token usage was not measured
precisely: on the order of 100k tokens.

```sh
pnpm install
pnpm dev
pnpm build
```
