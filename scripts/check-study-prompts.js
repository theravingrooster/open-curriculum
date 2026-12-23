#!/usr/bin/env node
// Fails if data/study-prompts.json is missing a core book, does not give
// exactly three Test Yourself questions, or points Read Against at a non-core slug.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const curriculum = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/curriculum.json'), 'utf8'));
const prompts = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/study-prompts.json'), 'utf8'));

const core = curriculum.books.filter((b) => !(b.tracks || []).includes('feynman'));
const coreSlugs = new Set(core.map((b) => b.slug));
const errors = [];

for (const slug of Object.keys(prompts)) {
  if (!coreSlugs.has(slug)) errors.push(`study-prompts.json: unexpected slug "${slug}"`);
}

for (const book of core) {
  const entry = prompts[book.slug];
  if (!entry) {
    errors.push(`study-prompts.json: missing core slug "${book.slug}"`);
    continue;
  }
  const questions = entry.testYourself;
  if (!Array.isArray(questions) || questions.length !== 3) {
    errors.push(`study-prompts.json: ${book.slug}: expected exactly 3 questions, found ${Array.isArray(questions) ? questions.length : 'none'}`);
  } else {
    questions.forEach((qa, i) => {
      if (!qa || typeof qa.question !== 'string' || typeof qa.answer !== 'string' || !qa.question.trim() || !qa.answer.trim()) {
        errors.push(`study-prompts.json: ${book.slug}: question ${i + 1} needs a question and an answer`);
      }
    });
  }
  if (entry.readAgainst !== undefined) {
    const against = entry.readAgainst && entry.readAgainst.slug;
    if (!against || !coreSlugs.has(against)) {
      errors.push(`study-prompts.json: ${book.slug}: readAgainst slug "${against}" is not a core book`);
    } else if (against === book.slug) {
      errors.push(`study-prompts.json: ${book.slug}: readAgainst cannot point at itself`);
    }
  }
}

if (errors.length) {
  console.error(`Study-prompt check failed: ${errors.length} error(s)\n` + errors.map((e) => '  ' + e).join('\n'));
  process.exit(1);
}
console.log(`Study-prompt check passed: ${core.length} core books`);
