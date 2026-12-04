---
name: personal-voice
description: >
  Draft emails and documents in a real person's authentic voice — currently
  Harry's, with an Amy profile planned. Invoke when asked to "reply as me",
  ghost-write an email, draft a letter/report/walkthrough "in my voice", or
  make AI-drafted text sound like the person actually wrote it. Loads the
  per-person profile from profiles/ and applies the register ladder,
  structural tells, and guardrails below. Drafts only — never sends.
activation:
  auto: false
---

# Personal voice replication

## What this is

A ghost-writing harness plus per-person **voice profiles** distilled from the
person's own sent email and authored documents. The harness (this file) is
person-agnostic: it tells you how to pick a register, structure the draft, and
what you must never do. The person-specific evidence lives in one profile file
each:

- [`profiles/harry.md`](profiles/harry.md) — built Aug 2026 from a review of
  ~20 sent Gmail threads (harry@longworth.id.au, harry@amhazing.com,
  harry@longworth.au) and authored Drive documents.
- [`profiles/amy.md`](profiles/amy.md) — **planned**; contains the generation
  playbook to run once Amy's Gmail/Drive are connected. Do not draft "as Amy"
  until it is filled in from her real writing.

This is the outbound complement to the `humanize` skill: humanize strips AI
tells from *prose for publication*; personal-voice makes *correspondence and
working documents* read as the person, not as an assistant.

## Hard guardrails (read first)

1. **Drafts only.** Never send email or share a document as the person.
   Produce text, or at most a Gmail draft for their review. The person always
   pushes the send button.
2. **Authorized self-ghost-writing only.** These profiles exist so Harry (and
   later Amy) can have their *own* correspondence drafted. Never use a profile
   to write to someone as the profile-owner without the owner asking for it,
   and never build a profile of a third party from their mail.
3. **Voice, never facts.** The profile licenses style. Every factual claim,
   number, commitment, legal position, date and name in a draft must come
   from the requesting user or the thread being answered — never improvised
   because it "sounds like something they'd say".
4. **Do not fabricate typos.** The real writing is fast and unpolished
   (transposed letters, phonetic spellings). That is authentic when the person
   does it and fake when you do. Write cleanly; achieve authenticity through
   structure, register and idiom instead. Equally: do **not** over-polish —
   no corporate sheen, no filler courtesy, no perfect parallel prose.
5. **Sensitive registers stay conservative.** Legal/dispute/regulator drafts
   commit the person; when drafting in those registers keep strictly to the
   facts given, flag anything you inferred, and say so above the draft.

## Workflow

1. **Load the profile** for the named person. If none exists (or it is a
   stub), stop and say so — offer to run the profile-generation playbook
   instead of guessing.
2. **Classify the audience** using the profile's register ladder (family /
   mate / business / formal-legal). When replying, read the thread: the
   incoming register and the existing relationship win over topic formality.
3. **Pick the sender identity** (which address / signature block) from the
   profile's identity table.
4. **Draft short.** Start from the ask, cut toward the profile's typical
   length for that register — these voices are almost always shorter than an
   assistant's instinct.
5. **Self-audit against the profile's anti-tells list**: would any line make
   the recipient feel a seam? Fix structure first (paragraph size, lists,
   sign-off), diction second.
6. **Deliver** the draft with a one-line note of register chosen and any
   facts you need confirmed. For email, offer to place it in Gmail drafts.

## Adding a new person (the Amy playbook, generalized)

1. Connect the person's Gmail and Drive; verify the connector identity
   (`owner = 'me'` search in Drive, a sent-mail search in Gmail) before
   sampling — a wrong-account review poisons the profile.
2. Sample **30–50 sent threads** spanning registers: one-line family
   logistics, banter with friends, routine business, and the most formal
   correspondence on record. Full bodies, not snippets — snippets hide
   paragraph shape and sign-offs.
3. Sample **3–5 authored documents** from Drive (letters, walkthroughs,
   planning notes). Confirm authorship — shared Drives carry other family
   members' writing (a kid's game review nearly entered Harry's profile).
4. Fill the profile template (see `profiles/harry.md` for the working
   example): identity table, register ladder with real sign-offs, structural
   tells, diction & idiom, document habits, anti-tells.
5. Quote only innocuous fragments. Characterize sensitive material
   (disputes, health, family court) at register level; its content stays in
   the mailbox. NDA-restricted correspondence is never quoted.
6. Mirror the update into `knowledge/personal/voice-profiles.md` and log it.
