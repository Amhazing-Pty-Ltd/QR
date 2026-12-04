#!/usr/bin/env node
/**
 * voice-check — mechanical AI-tell tripwire for any prose: website copy, a
 * manuscript, a resume, a drafted email.
 *
 * Master copy lives in md-claude (skills/humanize/). Projects copy THIS file and
 * tell-words.json verbatim (side by side), and put everything project-specific
 * in voice-check.config.json at the repo root. Never fork the word list; a
 * deliberate usage goes in the config's "allow" list instead.
 *
 * It does not replace the humanize / personal-voice passes. It catches what a
 * regex can catch, which is what a fresh session reliably reintroduces.
 *
 *   node voice-check.mjs [paths|globs|dirs...] [options]
 *     --profile web|business|fiction   budget set (default: config, else web)
 *     --config <file>                  default: ./voice-check.config.json if present
 *     --all                            list every hit, not just the first five
 *     --strict                         'warn' metrics fail too
 *     --mine                           report the corpus's own most-used content
 *                                      words and trigrams (to grow the list)
 *
 * Exit: 0 pass, 1 over budget / banned hit, 2 usage error.
 */
import { existsSync, globSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { argv, exit } from 'node:process';
import { fileURLToPath } from 'node:url';

// ---------- arguments & configuration ----------

const args = argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const optionValues = new Set(['--profile', '--config'].map((o) => option(o)).filter(Boolean));
const positional = args.filter((a) => !a.startsWith('--') && !optionValues.has(a));

const VERBOSE = flag('--all');
const STRICT = flag('--strict');

const here = dirname(fileURLToPath(import.meta.url));
const tellPath = join(here, 'tell-words.json');
if (!existsSync(tellPath)) {
  console.error(`voice-check: ${tellPath} missing — copy tell-words.json next to this script.`);
  exit(2);
}
const TELLS = JSON.parse(readFileSync(tellPath, 'utf8'));

const configPath = option('--config') ?? (existsSync('voice-check.config.json') ? 'voice-check.config.json' : null);
const CONFIG = configPath ? JSON.parse(readFileSync(configPath, 'utf8')) : {};

const profileName = option('--profile') ?? CONFIG.profile ?? 'web';
const baseProfile = TELLS.profiles[profileName];
if (!baseProfile) {
  console.error(`voice-check: unknown profile "${profileName}" (have: ${Object.keys(TELLS.profiles).filter((k) => !k.startsWith('$')).join(', ')})`);
  exit(2);
}
// Config may override individual budgets: { "budgets": { "dash": [2, "warn"], "gpt": null } }
const PROFILE = {
  families: { ...baseProfile.families },
  metrics: { ...baseProfile.metrics },
};
for (const [key, value] of Object.entries(CONFIG.budgets ?? {})) {
  if (key in PROFILE.families) PROFILE.families[key] = value;
  else if (key in PROFILE.metrics) PROFILE.metrics[key] = value;
  else console.error(`voice-check: config budget "${key}" matches no family or metric — ignored.`);
}
const disabled = new Set(CONFIG.disable ?? []);

// ---------- files ----------

const PROSE_EXT = /\.(md|markdown|txt|ya?ml)$/i;
const isProse = (file) => PROSE_EXT.test(file);

function expand(target) {
  if (existsSync(target) && statSync(target).isDirectory()) {
    return globSync(`${target.replace(/\/$/, '')}/**/*.{md,markdown,txt}`);
  }
  return globSync(target);
}

const targets = positional.length ? positional : (CONFIG.targets ?? []);
if (targets.length === 0) {
  console.error('voice-check: nothing to check. Pass paths/globs, or set "targets" in voice-check.config.json.');
  exit(2);
}
const exclude = (CONFIG.exclude ?? []).flatMap((g) => globSync(g));
const files = [...new Set(targets.flatMap(expand))].filter((f) => !exclude.includes(f)).sort();
if (files.length === 0) {
  console.error(`voice-check: no files matched ${targets.join(' ')}`);
  exit(2);
}

// ---------- stripping ----------

/** Structural or typographic text that is never prose, in any project. */
const BUILTIN_ALLOW = [
  /^```[\s\S]*?^```/gm, // fenced code
  /`[^`\n]+`/g, // inline code
  /<!--[\s\S]*?-->/g, // html comments
  /\{\/\*[\s\S]*?\*\/\}/g, // {/* jsx comments */}
  /class(?:Name)?="[^"]*"/g, // tailwind soup
  /https?:\/\/\S+/g, // urls
  /^\s*\/\/.*$/gm, // source comments
  /^\s*title:.*$/gm, // frontmatter/yaml titles: `Page — Site` separators, not prose
];
const toRegExp = (entry) => (Array.isArray(entry) ? new RegExp(entry[0], entry[1] ?? 'gm') : new RegExp(entry, 'gm'));
const CONFIG_ALLOW = (CONFIG.allow ?? []).map(toRegExp);

function strip(text) {
  let out = text;
  for (const re of [...BUILTIN_ALLOW, ...CONFIG_ALLOW]) out = out.replace(re, ' ');
  return out;
}

const WORD = /[A-Za-z][A-Za-z'’-]*/g;
const wordCount = (text) => (text.match(WORD) ?? []).length;
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

// ---------- prose structure (md/txt/yaml only) ----------

const FRONTMATTER = /^---\n[\s\S]*?\n---\n/;
const unmark = (s) =>
  s
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1') // links/images -> text
    .replace(/(\*\*|__|\*|_)(?=\S)([^*_\n]+?)\1/g, '$2') // emphasis
    .replace(/<[^>]+>/g, ' ');

/** Paragraph blocks: body prose only — headings, lists, tables, quotes excluded. */
function paragraphs(text) {
  return text
    .replace(FRONTMATTER, '')
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter((b) => b && !/^(#|[-*+]\s|\d+[.)]\s|\||>|:::|<|\{|---)/.test(b))
    .map((b) => unmark(b.replace(/\s*\n\s*/g, ' ')));
}

const SENTENCE_SPLIT = /(?<=[.!?…])["'”’)\]]*\s+(?=["'“‘(\[]?[A-Z0-9])/;
const sentences = (para) => para.split(SENTENCE_SPLIT).map((s) => s.trim()).filter(Boolean);
const isDialogue = (s) => /^["'“‘]/.test(s);

const FUNCTION_WORDS = new Set(
  'a an and as at but by for from in into nor of on or per so the to up via vs with is are was were be its it'.split(' '),
);
function isTitleCase(heading) {
  const words = heading.replace(/[^A-Za-z' -]/g, ' ').split(/\s+/).filter(Boolean);
  if (words.length < 3) return false;
  const rest = words.slice(1).filter((w) => !FUNCTION_WORDS.has(w.toLowerCase()));
  if (rest.length < 2) return false;
  const caps = rest.filter((w) => /^[A-Z]/.test(w)).length;
  return caps / rest.length > 0.6;
}

// ---------- rules ----------

const flagsFor = (entry) => (entry.case ? 'g' : 'gi');
const BANNED = TELLS.banned
  .filter((b) => !b.profiles || b.profiles.includes(profileName))
  .filter((b) => !disabled.has(b.term))
  .map((b) => ({ ...b, rx: new RegExp(b.re, flagsFor(b)) }));
const BUDGETED = TELLS.budgeted
  .filter((b) => PROFILE.families[b.family] && !disabled.has(b.term))
  .map((b) => ({ ...b, rx: new RegExp(b.re, flagsFor(b)) }));

/** Regex metrics, counted like tell words. proseOnly = .md/.yaml/.txt only. */
const PATTERN_METRICS = [
  { key: 'dash', label: 'dash (em-dash, spaced en-dash, or typed --)', rx: /—| – |(?<=[\w,.!?'"’”] ?)---?(?= ?[\w'"‘“])/g },
  { key: 'semicolon', label: 'semicolon', rx: /;/g, proseOnly: true },
  {
    key: 'not-x-but-y',
    label: 'not-X-but-Y contrast ("not just", "It\'s not X. It\'s Y.")',
    rx: /\bnot (?:just|only|merely|simply)\b|\b(?:isn|wasn|aren|weren|doesn|don|didn)(?:'|’)t (?:just|only|merely|simply|about)\b|\b(?:it|this|that)(?:'s|’s| is| was) not\b[^.!?\n]{1,80}[.!?]\s+(?:it|this|that)(?:'s|’s| is| was)\b|(?:^|[.!?]\s+)not (?:a|an|the|just|only)\b[^.!?\n]{1,40}[.!?]\s+(?:a|an|the|it|just)\b|\bno longer\b[^.!?\n]{1,60}[.;—]\s*(?:it|this|that)(?:'s|’s| is| was)\b/gi,
  },
  {
    // The tic is the trailing appositive that editorialises ("..., which is a
    // strange fate for a Dutch firm"). Causal relatives ("which is why") are
    // ordinary English and deliberately not matched.
    key: 'appositive',
    label: 'trailing appositive ("..., which is a/the/worth ...")',
    rx: /,\s*which\s+(?:is|was|makes|means)\s+(?!why\b|where\b|when\b|how\b)(?:a|an|the|worth|only|exactly|precisely|fitting|convenient|him|her|them|it)\b/gi,
  },
  {
    key: 'participle',
    label: 'trailing significance participle (", highlighting/reflecting/ensuring ...")',
    rx: /,\s+(?:highlighting|underscoring|reflecting|symboli[sz]ing|ensuring|showcasing|fostering|emphasi[sz]ing|cementing|solidifying|contributing to|signall?ing|illustrating)\b/gi,
  },
  { key: 'bold-lead', label: 'bold-lead list item ("- **Term:** ...")', rx: /^\s*(?:[-*+]|\d+\.)\s+\*\*[^*\n]+\*\*/gm, proseOnly: true, raw: true },
];

// ---------- scan ----------

let totalWords = 0;
let proseWords = 0;
const bannedHits = [];
const termHits = new Map(BUDGETED.map((b) => [b.term, []]));
const metricHits = new Map(PATTERN_METRICS.map((m) => [m.key, []]));
const sentenceLengths = []; // per file: { file, lengths }
let fragmentCount = 0;
const fragmentHits = [];
let kickerEligible = 0;
const kickerHits = [];
let headingTotal = 0;
const titleCaseHits = [];
const openerStats = []; // per file
const corpusTokens = [];

for (const file of files) {
  const raw = readFileSync(file, 'utf8');
  const text = strip(raw);
  const prose = isProse(file);
  const words = wordCount(text);
  totalWords += words;
  if (prose) proseWords += words;

  for (const b of BANNED) {
    for (const m of text.matchAll(b.rx)) bannedHits.push({ file, line: lineOf(text, m.index), label: b.term, match: m[0] });
  }
  for (const b of BUDGETED) {
    for (const m of text.matchAll(b.rx)) termHits.get(b.term).push({ file, line: lineOf(text, m.index), match: m[0] });
  }
  for (const m of PATTERN_METRICS) {
    if (m.proseOnly && !prose) continue;
    const source = m.raw ? raw : text;
    for (const hit of source.matchAll(m.rx)) metricHits.get(m.key).push({ file, line: lineOf(source, hit.index), match: hit[0].trim().slice(0, 60) });
  }

  if (!prose) continue;

  // headings
  for (const h of text.matchAll(/^#{1,6}\s+(.+)$/gm)) {
    headingTotal++;
    if (isTitleCase(h[1])) titleCaseHits.push({ file, line: lineOf(text, h.index), match: h[1].trim() });
  }

  // paragraphs and sentences
  const paras = paragraphs(text);
  const lengths = [];
  const openers = new Map();
  for (const para of paras) {
    const sents = sentences(para);
    for (const s of sents) {
      const n = wordCount(s);
      if (n === 0) continue;
      lengths.push(n);
      corpusTokens.push(...(s.match(WORD) ?? []));
      if (n <= 3 && !isDialogue(s)) {
        fragmentCount++;
        fragmentHits.push({ file, match: s.slice(0, 60) });
      }
    }
    if (sents.length >= 3) {
      kickerEligible++;
      const last = sents[sents.length - 1];
      if (wordCount(last) <= 6 && !isDialogue(last)) kickerHits.push({ file, match: last.slice(0, 60) });
    }
    const opener = (para.match(WORD) ?? []).slice(0, 2).join(' ').toLowerCase();
    if (opener) openers.set(opener, (openers.get(opener) ?? 0) + 1);
  }
  if (lengths.length) sentenceLengths.push({ file, lengths });
  if (paras.length >= 8) {
    const [top, count] = [...openers.entries()].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
    openerStats.push({ file, top, share: count / paras.length, paras: paras.length });
  }
}

// ---------- mine mode ----------

const STOP = new Set(
  `about above after again against all also although always among another any anyone anything around away back
  because been before being below between both came cannot could did didn't does doesn't doing done don't down
  during each either else even ever every first from further gets give given goes going gone good got great had
  hadn't has hasn't have haven't having he'd he'll her here here's hers herself him himself his how i'd i'll i'm
  i've into isn't it's itself just know last least less let's like little long made make many might more most
  much must myself need never next none nothing now off once one only other others ought our ours ourselves out
  over own part perhaps quite rather really right said same saw say says see seem seemed seems shall she'd
  she'll should shouldn't since some something still such sure take than that that's their theirs them
  themselves then there there's these they they'd they'll they're they've thing things think this those though
  three through thus time to together too took two under until upon used very want wasn't way we'd we'll we're
  we've well went were weren't what what's when where where's whether which while who who's whom whose why will
  with within without won't would wouldn't yes yet you you'd you'll you're you've your yours yourself
  the and for are but not was with his her him she they them this that from have had has were been being which
  what when where who why how all any can our out its one two may also into than then there their these those
  some such only own same just very will would could should shall must might each both more most other`.split(/\s+/),
);

function contentRates(tokens) {
  const lower = new Map();
  const capital = new Map();
  for (const t of tokens) {
    const w = t.replace(/[’]/g, "'");
    const k = w.toLowerCase();
    if (k.length < 4 || STOP.has(k)) continue;
    const bucket = /^[A-Z]/.test(w) ? capital : lower;
    bucket.set(k, (bucket.get(k) ?? 0) + 1);
  }
  // Mostly-capitalised words are names; a name repeated is a character, not a tic.
  return [...lower.entries()]
    .filter(([k, n]) => n >= (capital.get(k) ?? 0) * 4)
    .map(([k, n]) => [k, n + (capital.get(k) ?? 0)])
    .sort((a, b) => b[1] - a[1]);
}

if (flag('--mine')) {
  const basis = corpusTokens.length || 1;
  console.log(`voice-check --mine: ${files.length} files, ${corpusTokens.length} body-prose words\n`);
  console.log('Top content words (per 1000):');
  for (const [w, n] of contentRates(corpusTokens).slice(0, 30)) console.log(`  ${((n / basis) * 1000).toFixed(2).padStart(6)}  ${w} (${n})`);
  const grams = new Map();
  const lower = corpusTokens.map((t) => t.toLowerCase().replace(/[’]/g, "'"));
  for (let i = 0; i + 2 < lower.length; i++) {
    const g = lower.slice(i, i + 3);
    if (g.every((w) => STOP.has(w) || w.length < 3)) continue;
    const key = g.join(' ');
    grams.set(key, (grams.get(key) ?? 0) + 1);
  }
  console.log('\nTop trigrams:');
  for (const [g, n] of [...grams.entries()].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log(`  ${String(n).padStart(4)}  ${g}`);
  console.log('\nA phrase that recurs across independent pages or chapters, and that you would not have written, is a candidate for tell-words.json (record its evidence).');
  exit(0);
}

// ---------- report ----------

const rate = (n, basis) => (basis ? (n / basis) * 1000 : 0);
const show = (hits) => (VERBOSE ? hits : hits.slice(0, 5));
const where = (h) => (h.line ? `${h.file}:${h.line}` : h.file);
let failed = false;
let warned = false;

function verdict(over, level) {
  if (!over) return 'ok';
  if (level === 'fail' || STRICT) {
    failed = true;
    return 'OVER';
  }
  warned = true;
  return 'warn';
}
function printHits(hits, total) {
  for (const h of show(hits)) console.log(`        ${where(h)}  "${h.match}"`);
  if (!VERBOSE && total > 5) console.log(`        ... ${total - 5} more (--all)`);
}

console.log(`voice-check [${profileName}] tell list ${TELLS.version}: ${files.length} files, ${totalWords} words (${proseWords} in prose files)\n`);

if (bannedHits.length) {
  failed = true;
  console.log(`BANNED (${bannedHits.length})`);
  for (const h of show(bannedHits)) console.log(`  ${where(h)}  ${h.label} -> "${h.match}"`);
  if (!VERBOSE && bannedHits.length > 5) console.log(`  ... ${bannedHits.length - 5} more (--all)`);
  console.log('');
}

console.log('Tell-word families');
for (const [family, budget] of Object.entries(PROFILE.families)) {
  if (!budget) continue;
  const [limit, level] = budget;
  const members = BUDGETED.filter((b) => b.family === family);
  const hits = members.flatMap((b) => termHits.get(b.term).map((h) => ({ ...h, term: b.term })));
  const r = rate(hits.length, totalWords);
  const v = verdict(r > limit, level);
  console.log(`${v.padEnd(5)} ${family}: ${hits.length} (${r.toFixed(2)}/1000, budget ${limit.toFixed(2)})`);
  if (v !== 'ok' || VERBOSE) {
    const byTerm = members.map((b) => [b.term, termHits.get(b.term).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
    if (byTerm.length) console.log(`        ${byTerm.map(([t, n]) => `${t} ×${n}`).join(', ')}`);
    if (v !== 'ok') printHits(hits.map((h) => ({ ...h, match: h.match })), hits.length);
  }
}

console.log('\nPatterns & rhythm');
const metric = (key) => (disabled.has(key) ? null : PROFILE.metrics[key]);
for (const m of PATTERN_METRICS) {
  const budget = metric(m.key);
  if (!budget) continue;
  const [limit, level] = budget;
  const hits = metricHits.get(m.key);
  const r = rate(hits.length, m.proseOnly ? proseWords : totalWords);
  const v = verdict(r > limit, level);
  console.log(`${v.padEnd(5)} ${m.label}: ${hits.length} (${r.toFixed(2)}/1000, budget ${limit.toFixed(2)})`);
  if (v !== 'ok') printHits(hits, hits.length);
}

function shareLine(key, label, hits, eligible, minEligible) {
  const budget = metric(key);
  if (!budget || eligible < minEligible) return;
  const [limit, level] = budget;
  const share = hits.length / eligible;
  const v = verdict(share > limit, level);
  console.log(`${v.padEnd(5)} ${label}: ${hits.length}/${eligible} (${(share * 100).toFixed(0)}%, budget ${(limit * 100).toFixed(0)}%)`);
  if (v !== 'ok') printHits(hits, hits.length);
}

{
  const budget = metric('fragment');
  if (budget && proseWords) {
    const [limit, level] = budget;
    const r = rate(fragmentCount, proseWords);
    const v = verdict(r > limit, level);
    console.log(`${v.padEnd(5)} staccato fragments (≤3-word sentences, dialogue excluded): ${fragmentCount} (${r.toFixed(2)}/1000, budget ${limit.toFixed(2)})`);
    if (v !== 'ok') printHits(fragmentHits, fragmentHits.length);
  }
}
shareLine('kicker', 'kicker endings (paragraph closes on a ≤6-word sentence)', kickerHits, kickerEligible, 5);
shareLine('title-case', 'Title Case headings', titleCaseHits, headingTotal, 3);

{
  const budget = metric('openers');
  if (budget) {
    const [limit, level] = budget;
    const over = openerStats.filter((o) => o.share > limit);
    if (openerStats.length) {
      const v = verdict(over.length > 0, level);
      console.log(`${v.padEnd(5)} repeated paragraph openers: ${over.length}/${openerStats.length} files over ${(limit * 100).toFixed(0)}% on one opening`);
      if (v !== 'ok') for (const o of show(over)) console.log(`        ${o.file}  "${o.top} …" opens ${(o.share * 100).toFixed(0)}% of ${o.paras} paragraphs`);
    }
  }
}

{
  const budget = metric('sentence-cv');
  if (budget) {
    const [minimum, level] = budget;
    const scored = sentenceLengths
      .filter((s) => s.lengths.length >= 15)
      .map(({ file, lengths }) => {
        const mean = lengths.reduce((a, b) => a + b, 0) / lengths.length;
        const sd = Math.sqrt(lengths.reduce((a, b) => a + (b - mean) ** 2, 0) / lengths.length);
        let runs = 0;
        for (let i = 0, start = 0; i <= lengths.length; i++) {
          if (i === lengths.length || Math.abs(lengths[i] - lengths[start]) > 3) {
            if (i - start >= 5) runs++;
            start = i;
          }
        }
        return { file, cv: sd / mean, mean, runs, n: lengths.length };
      });
    if (scored.length) {
      const low = scored.filter((s) => s.cv < minimum).sort((a, b) => a.cv - b.cv);
      const v = verdict(low.length > 0, level);
      console.log(`${v.padEnd(5)} sentence-length variation (CV, minimum ${minimum.toFixed(2)}): ${low.length}/${scored.length} files below`);
      if (v !== 'ok') for (const s of show(low)) console.log(`        ${s.file}  CV ${s.cv.toFixed(2)}, mean ${s.mean.toFixed(1)} words, ${s.runs} run(s) of 5+ similar-length sentences`);
    }
  }
}

{
  const budget = metric('fixation');
  if (budget && corpusTokens.length >= 3000) {
    const [limit, level] = budget;
    const over = contentRates(corpusTokens).filter(([, n]) => rate(n, corpusTokens.length) > limit);
    const v = verdict(over.length > 0, level);
    console.log(`${v.padEnd(5)} single-word fixation (content word > ${limit.toFixed(1)}/1000): ${over.length} word(s)`);
    if (v !== 'ok') console.log(`        ${show(over).map(([w, n]) => `${w} ${rate(n, corpusTokens.length).toFixed(1)}`).join(', ')}  (topic words are expected; look for motifs and tics)`);
  }
}

console.log('');
if (failed) {
  console.log('voice-check FAILED. Run the personal-voice and humanize passes, then re-run this (rewrites introduce their own tells).');
  exit(1);
}
console.log(warned ? 'voice-check passed with warnings. Read the warn lines; a human still reads it.' : 'voice-check passed. Mechanical tells only — a human still reads it.');
