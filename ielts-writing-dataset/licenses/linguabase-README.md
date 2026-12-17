---
license: cc0-1.0
language:
  - en
pretty_name: "Linguabase"
tags:
  - lexical
  - semantics
  - word-games
  - word-associations
  - antonyms
  - english
  - nlp
size_categories:
  - 10M<n<100M
configs:
  - config_name: vocabulary_core
    default: true
    data_files:
      - split: train
        path: vocabulary/vocabulary.core.parquet
  - config_name: vocabulary_full
    data_files:
      - split: train
        path: vocabulary/vocabulary.full.parquet
  - config_name: associations_core
    data_files:
      - split: train
        path: associations/associations.core.parquet
  - config_name: associations_full
    data_files:
      - split: train
        path: associations/associations.full.parquet
  - config_name: senses_core
    data_files:
      - split: train
        path: senses/senses.core.parquet
  - config_name: senses_full
    data_files:
      - split: train
        path: senses/senses.full.parquet
  - config_name: sense_associations_core
    data_files:
      - split: train
        path: sense_associations/sense_associations.core.parquet
  - config_name: sense_associations_full
    data_files:
      - split: train
        path: sense_associations/sense_associations.full.parquet
  - config_name: word_families_core
    data_files:
      - split: train
        path: word_families/word_families.core.parquet
  - config_name: word_families_full
    data_files:
      - split: train
        path: word_families/word_families.full.parquet
  - config_name: antonyms_core
    data_files:
      - split: train
        path: antonyms/antonyms.core.parquet
  - config_name: antonyms_full
    data_files:
      - split: train
        path: antonyms/antonyms.full.parquet
  - config_name: definitions_core
    data_files:
      - split: train
        path: definitions/definitions.core.parquet
  - config_name: definitions_full
    data_files:
      - split: train
        path: definitions/definitions.full.parquet
  - config_name: clues_core
    data_files:
      - split: train
        path: clues/clues.core.parquet
  - config_name: clues_full
    data_files:
      - split: train
        path: clues/clues.full.parquet
  - config_name: scores_labels_core
    data_files:
      - split: train
        path: scores_labels/scores_labels.core.parquet
  - config_name: scores_labels_full
    data_files:
      - split: train
        path: scores_labels/scores_labels.full.parquet
  - config_name: opposite_pairs
    data_files:
      - split: train
        path: opposite_pairs/opposite_pairs.full.parquet
  - config_name: category_antonyms
    data_files:
      - split: train
        path: category_antonyms/category_antonyms.full.parquet
  - config_name: categories
    data_files:
      - split: train
        path: categories/categories.full.parquet
  - config_name: topics
    data_files:
      - split: train
        path: topics/topics.full.parquet
---

# Linguabase

A large, sense-aware map of English word meaning — released free to the
public domain by [IDEA.org](https://idea.org), a nonprofit.

Linguabase is a set of flat tables describing how English words relate to
one another: which words are associated, which are opposed, which share a
root, what senses a word has, how to define or clue it, and how to filter
it for an audience. It is built for people who want rich semantic data they
can build on — game makers first, but also educators, researchers,
generative artists, accessibility engineers, and anyone building language
tooling who isn't well served by ad-hoc calls to a language model.

More than **250 million word-to-word relationships**, across **13 tables**.
No attribution required. No royalties. Commercial use welcome.

The release spans two of IDEA.org's own word games — **In Other Words**
(associations, senses, word families, pathfinding) and **OtherWordly**
(topics, category opposites, groupings) — so it serves more than one
word-game style.

---

## At a glance

- **Spine + spokes.** One table, `vocabulary`, lists ~2M ranked words.
  Almost every other table is keyed on that same `word`, so the whole
  release joins together like a star schema.
- **Two tiers** for word-keyed tables: `core` (the curated ~400,000-word
  vocabulary used in production word games) and `full` (the complete ~2M
  superset, including a graded low-familiarity tail).
- **Two formats** for every table: `.tsv.gz` (canonical, human-readable,
  gzip) and `.parquet` (typed, columnar, zstd).
- **License:** CC0 1.0 Universal — dedicated to the public domain, no
  rights reserved.

---

## The star schema

```
                          word_families
                                |
            senses              |              definitions
                \               |              /
   sense_associations --- [ vocabulary ] --- clues
                /               |              \
         associations           |               scores_labels
                                |
                            antonyms

   (joins on `word`; sense_associations also keys on `sense`,
    antonyms also keys on `axis`, clues also keys on `meaning`)

   Four tables stand apart — they are not keyed on a single word:
     opposite_pairs     curated topic-vs-topic opposites (two member pools)
     categories         inverse index: a topic  ->  its member words
     category_antonyms  category-level opposites: a category vs. its
                        opposing pool, by axis
     topics             iconic-headword idea sets + audience classification

   (category_antonyms and topics were built for the grouping-style game
    OtherWordly; see their READMEs.)
```

Everything in the upper cluster joins to `vocabulary` on `word`. Start from
the spine, pull in whichever spokes you need.

---

## Manifest

| Table | Folder | Key | Full rows | Core rows | Tiers | What it gives you |
|---|---|---|--:|--:|---|---|
| Vocabulary | `vocabulary/` | `word` | 1,983,143 | 399,996 | core + full | Word list, familiarity score & rank, flags |
| Associations | `associations/` | `word` | 2,056,954 | 399,940 | core + full | Ranked cloud of related words (~116M edges) |
| Senses | `senses/` | `word` | 1,561,710 | 363,842 | core + full | Distinct senses ("flavors") per word |
| Sense associations | `sense_associations/` | `word`, `sense` | 6,123,433 | 1,613,541 | core + full | A per-sense association cloud |
| Word families | `word_families/` | `word` | 1,448,456 | 357,949 | core + full | Morphological & etymological kin |
| Antonyms | `antonyms/` | `word`, `axis` | 4,030,320 | 1,594,196 | core + full | Opposites along a named axis, rated 1–7 |
| Opposite pairs | `opposite_pairs/` | pair | 162,942 | — | single | Curated topic-vs-topic opposites, two pools |
| Category antonyms | `category_antonyms/` | `category·axis` | 197,447 | — | single | Category-level opposites: a category and its opposing pool, by axis |
| Definitions | `definitions/` | `word` | 2,023,418 | 398,053 | core + full | One readable paragraph per word |
| Clues | `clues/` | `word`, `meaning` | 1,694,311 | 435,622 | core + full | 26 clue types per word, for puzzles; 30,653 words have extra rows for other meanings |
| Categories | `categories/` | `category` | 72,802 | — | single | Inverse index: topic → member words |
| Topics | `topics/` | `headword·sense` | 373,382 | — | single | Iconic-headword idea sets with member words + audience classification (built for OtherWordly) |
| Scores & labels | `scores_labels/` | `word` | 1,521,318 | 399,984 | core + full | Per-word filtering/theming scores |

Each folder has its own `README.md` with the full column list, sizes, an
example, and a load snippet.

---

## Tiers: `core` vs `full`

Every word-keyed table ships in two tiers.

- **`core`** — the curated ~400,000-word vocabulary, the same selection used
  in production word games. Cleaner and smaller.
- **`full`** — the complete superset (~2 million ranked words), including a
  deliberately graded, noisy low-familiarity tail.

A few nuances worth knowing:

- **`core ⊂ full` by headword.** Every core word also appears in full.
- **Core is *not* "the top 400K by score."** It's a curated selection.
  Some low-familiarity words are boosted in for their visual or topic value;
  some higher-scored words are demoted out. As a result, core
  `familiarity_score` values range roughly **0.012 – 1.0**.
- **The tier filters on the *headword* only.** The value lists (associates,
  relatives, members, …) are **not** pruned, so they can reference words
  outside the 400K. If you want everything restricted to core, join the
  value lists back against `vocabulary` and keep only `in_core` rows.
- **Why ship the noisy tail at all?** *Known-weak beats unknown.* A ranked
  term you can threshold out with `familiarity_score` is more useful than a
  term you have no signal for at all. The full tier is there so you can set
  your own bar rather than inherit ours.

One exception to the "core = filtered subset of full" rule: in
`word_families`, the `core` tier comes from an additionally **cleaned**
source (false etymological cognates removed, string-similarity filtered), so
core is genuinely higher-quality, not merely a row-subset of full. Its
table README explains this.

---

## Formats

Every table ships as both `.tsv.gz` and `.parquet`. They contain the same
rows; pick whichever your tools prefer.

**`.tsv.gz`** — canonical, human-readable, gzip-compressed.
- Tab-separated. Read with any standard CSV reader using tab as the
  delimiter.
- Multi-value fields are **pipe-delimited**: `a|b|c`. (One table,
  `categories`, uses commas instead — see its README.)
- Standard RFC-4180 quoting: a field is wrapped in double quotes only if it
  contains a tab, a newline, a double-quote, or a leading `#`; any embedded
  double-quote is doubled.

**`.parquet`** — typed, columnar, zstd-compressed.
- Multi-value fields are native `list<string>` columns (no string-splitting
  needed).
- Numeric and boolean columns carry their types.

### Loading

```python
import pandas as pd

# Parquet (recommended; list columns arrive as Python lists)
voc = pd.read_parquet("vocabulary/vocabulary.core.parquet")

# TSV (gzip is handled transparently; split pipe-lists yourself)
voc = pd.read_csv("vocabulary/vocabulary.core.tsv.gz", sep="\t")
```

```sql
-- DuckDB reads either format directly, no load step
SELECT * FROM 'associations/associations.full.parquet';
```

A typical join — pull associations for familiar words only:

```sql
SELECT a.word, a.associates
FROM   'associations/associations.full.parquet' a
JOIN   'vocabulary/vocabulary.full.parquet'     v USING (word)
WHERE  v.familiarity_score > 0.5;
```

---

## Provenance

Linguabase is the product of over a decade of work by IDEA.org.

Earlier foundations used pre-LLM methods — among them LDA and Word2Vec — and
roughly **2.3 million supercomputer hours**, drawing on sources such as
WordNet, Roget's Thesaurus, the NASA Thesaurus, and Library of Congress
classifications.

The most recent layers were built with about **$300,000 in Microsoft for
Startups compute credits**, using frontier large language models
(2024–2026). The models were used largely to **validate, rank, characterize,
and organize** relationships at scale rather than to generate them blindly:
they are better editors than authors. The familiarity ranking, for instance,
was reconstructed from millions of small, overlapping comparison sorts
rather than asked for directly.

Altogether the release contains more than **250 million** word-to-word
relationships.

---

## Why it's free

IDEA.org is a nonprofit. We're releasing Linguabase to the public domain to
support a new generation of game makers — and anyone in adjacent fields
(education, research, generative art, accessibility, AI tooling) — who can
build on rich semantic data but isn't well served by one-off language-model
calls.

Free for any purpose, commercial or not. No attribution required. No
royalties.

---

## What's *not* included

Two layers that exist internally are held back, for the same reason: they
aren't ours to give away.

- **Literary usage quotes** — drawn from copyrighted books. Kept private.
- **Dictionary entries compiled from third-party dictionaries** (e.g.
  Oxford, Merriam-Webster) — not ours to redistribute.

To be clear: the `definitions` table **is** included. Those definitions were
written independently (about 5,000 handcrafted for common and polysemous
words, the rest drafted by a language model in a format developed by a
lexicographer) and are **not** copied from any dictionary, so this exclusion
does not affect them.

---

## Caveats — please read

Linguabase is a rich **map**, not ground truth. Use it accordingly.

- **Built at scale with language models.** Expect occasional errors. It's
  large and broadly useful, but not hand-verified end to end.
- **The `full` tier deliberately includes a noisy, low-familiarity tail.**
  Filter it with `vocabulary.familiarity_score` or `in_core` to set your own
  quality bar.
- **Coverage varies by table.** Not every word carries every layer; row
  counts differ from table to table.
- **The two sense layers line up.** Each `sense_associations` row is the
  word cloud for one sense of its headword; in 99% of rows that sense is one
  of the headword's `sense_labels` in `senses`.
- **The data includes capitalization variants and multi-word expressions**
  (an MWE contains a space; see `vocabulary.is_mwe`).
- **Content warning.** Because Linguabase aims to map *all* of English, the
  data includes profanity, slurs, and sexual or otherwise sensitive terms.
  The `scores_labels` table (`sensitivity`, `content_rating`) and the
  sensitivity fields in `categories` are provided so you can filter. For any
  audience-facing use, **filter before you ship.**

---

## Versions

- **v1.1 (November 2026).** Same tables and file names.
  - `clues`: 30,653 words have extra rows for other meanings, with three new
    columns (`meaning`, `senses`, `sense_words`). For one row per word, keep
    `meaning` = `main`.
  - 140,000 more phrases have associations, definitions and clues, and
    218,000 more have a content rating.
  - Headwords and sense names are written with spaces, so the sense tables
    join to `vocabulary`.
  - `familiarity_rank` is one ranking by score.
  - `word_families` drops 288,000 false cognates.
- **v1.0 (June 2026).** First release.

---

## License

**CC0 1.0 Universal.** Linguabase is dedicated to the public domain. No
rights reserved, no attribution required, free for commercial use. See the
[`LICENSE`](./LICENSE) file for the full legal code, or
<https://creativecommons.org/publicdomain/zero/1.0/>.

---

## Contact & mirrors

- **Web:** [linguabase.org](https://linguabase.org)
- **Maintainer:** [IDEA.org](https://idea.org)
- **Email:** linguabase@idea.org

Mirrors (all carry the same files):

- Hugging Face — <https://huggingface.co/datasets/linguabase/linguabase>
- Zenodo — <https://doi.org/10.5281/zenodo.20788427> (DOI 10.5281/zenodo.20788427, which always resolves to the latest version)
- Kaggle — <https://www.kaggle.com/datasets/linguabase/linguabase>
