# Agent profile pictures

_Added 2026-12-25 (Rishi: "give all agents profile icon and profile picture, support ada also give support theme
profile"). No database change: the pictures are files in the website._

Rishi, same day: "profile icons for agent teams should be human like, not robotic, for Ada it's okay, change for
others" and "HD professional personas". So Ada is a drawn robot and the other 25 agents
([personas.md](personas.md)) are human-like professional portraits. Each has two files in `apps/web/public/agents`:

| File | What | Use it at |
| --- | --- | --- |
| `<agent key>.svg` | The profile picture: head and shoulders, an AI badge, a badge for its job, its department's colour | 48 px and up |
| `<agent key>-icon.svg` | The profile icon: the head only | below 48 px |

`ada-support.svg` and `ada-support-icon.svg` are Ada in the floating support chat: the same robot as the lesson tutor,
with a headset instead of a graduation cap. The files are vector drawings, so they stay sharp at any size.

**Rules.**

- An agent never passes for a person (the team rules). A human-like picture always carries the AI badge, and a page that
  shows an agent says AI beside its name. Icons are too small for a badge, so there the words do it.
- Original drawings of nobody: no photos, no real person's likeness, no other company's characters or logos.
- Everything that matters sits inside the circle crop.

**Colours by department:** executive office indigo, academics teal, student success coral (Ada keeps the brand violet),
instructor relations amber, marketing pink to purple, finance green, platform operations slate and blue.

## Where they show

- Admin > Agent team: the picture and an AI agent label beside each agent, the icon in Recent runs.
- Approvals: the icon and name of the agent whose work is waiting, with "AI agent".
- Ask Ada: the icon on the button and beside her messages, the picture on her profile when the chat opens.
- Lesson tutor chat: Ada in her graduation cap.

## Changing one

The files are written from `packages/shared/src/avatars.ts`; don't edit them by hand.

1. Change the agent's line in `LOOKS` (colours, skin, hair, clothes, glasses and other extras, prop). A new agent without a line fails the type check.
2. Run `pnpm --filter @academy/shared avatars`.
3. Commit the source and the files together. A test fails while they disagree.

On the website use `<AgentAvatar agent="scout" className="size-16" />` (`components/agent-avatar.tsx`), with `icon` for
small sizes and the agent's name beside it.
