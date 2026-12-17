# Elispeak Common English Mistakes

Small open dataset of common English learner mistakes with corrected examples, short explanations, and practice prompts.

This repository is maintained by the Elispeak team: https://elispeak.com/

Elispeak is an AI English speaking practice app for learners who want to practice real conversations, interviews, meetings, travel, exams, and everyday situations out loud. This dataset is a public, non-proprietary companion resource for educators, builders, and language-learning experiments.

## What Is Inside

- `data/common-english-mistakes.jsonl` - curated JSONL records of common learner mistakes.
- `data/schema.json` - JSON Schema for each JSONL record.
- `examples/read-jsonl.mjs` - dependency-free Node.js reader.
- `examples/usage.md` - simple ways to turn the records into practice activities.

Each record includes:

- learner sentence
- corrected sentence
- CEFR level
- mistake category
- short explanation
- practice prompt
- tags for filtering

## Example Record

```json
{
  "id": "cem-001",
  "category": "preposition",
  "cefr": "A2",
  "learner_sentence": "I am interested on improving my speaking.",
  "corrected_sentence": "I am interested in improving my speaking.",
  "explanation": "Use 'interested in' before a noun or gerund.",
  "practice_prompt": "Say three things you are interested in improving this month.",
  "tags": ["speaking", "collocation", "work"]
}
```

## Design Principles

- No user data. Examples are synthetic and generic.
- Some newer entries may be informed by aggregated production mistake patterns, but every public example is rewritten as a synthetic example before publication.
- No proprietary Elispeak scoring, pronunciation, prompt, or model logic.
- Useful for human teachers and AI-assisted practice tools.
- Plain JSONL so the dataset can be consumed by scripts, notebooks, and small apps.

## Run The Example

```bash
node examples/read-jsonl.mjs
```

## License

MIT. See `LICENSE`.

## Contributing

Contributions are welcome if they keep the dataset safe and reusable:

- Do not submit real learner messages, screenshots, transcripts, or private classroom data.
- Do not copy examples from copyrighted textbooks or paid courses.
- Keep examples short, realistic, and easy to practice out loud.
- Prefer clear explanations over grammar terminology when possible.
