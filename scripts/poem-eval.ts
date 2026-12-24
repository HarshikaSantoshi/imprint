import * as fs from 'fs';
import * as path from 'path';
import { generateFoundPoems } from '../api/wordprint-poem';
import { analyzeText, SAMPLE_TEXT } from '../src/engine/analyze/text';
import {
  AI_POEM_LIMITS,
  AI_POEM_MODEL,
  estimatePoemCostUsd,
  indexedWordsFromTokens,
  validateIndexedWords,
  wordSurface,
} from '../src/engine/wordprintPoem';

declare const process: {
  env: Record<string, string | undefined>;
  cwd(): string;
  exit(code: number): never;
};

const PASSAGES: { name: string; text: string }[] = [
  { name: 'Reflection (sample passage)', text: SAMPLE_TEXT },
  {
    name: 'River at dusk',
    text:
      'At dusk the river carried the last light under the bridge like a letter no one had opened. ' +
      'Willows leaned into the water, writing slow green sentences. A heron stood still in the shallows, ' +
      'patient as a held breath, while the current folded the sky into small bright coins. ' +
      'On the far bank a child skipped a stone, and for a moment the evening had no edge. ' +
      'We stayed until the water went dark and the first star trembled in it like a word we had almost remembered.',
  },
  {
    name: 'Letter after loss',
    text:
      'I found your coat in the hall today, still carrying the shape of your shoulders and the smell of rain. ' +
      'The sleeves held their old arguments with the wind. I did not move it. ' +
      'Grief is a house with many rooms, and I keep finding new doors in the dark. ' +
      'You used to say that love was simply attention paid again and again. ' +
      'So I pay attention to the empty chair, the cup with your fingerprints, the garden you planted before you knew you would not see it bloom. ' +
      'The tulips came up anyway, red and unreasonable, and I stood there learning how to breathe around your absence.',
  },
  {
    name: 'City commute',
    text:
      'The train sighed into the station at seven, and a thousand tired faces lifted toward the doors. ' +
      'Rain streaked the windows like the city had been crying all night and was not ready to explain. ' +
      'On the platform a woman held a paper cup of coffee as if it were a small fire. ' +
      'We pressed together under the lights, strangers sharing the same silence, each of us carrying a morning we had not yet lived. ' +
      'Somewhere above the streets the office towers waited, their windows stacked like pages of a book no one had time to read. ' +
      'The doors closed. We moved forward together, each alone.',
  },
  {
    name: 'Dream weather',
    text:
      'In the dream the weather had a memory. It remembered the exact weight of my mother’s coat, ' +
      'the way snow fell upward from the roofs, the colour of a voice calling my name from an empty room. ' +
      'I walked through a market where clocks were sold by the hour and every clock was wrong in a different way. ' +
      'A white horse stood at the edge of the square, breathing winter into the lantern light. ' +
      'When I woke, the room was ordinary and bright, yet the sheets held the smell of pine and something older, ' +
      'like a door left open in a house I had never visited.',
  },
];

function loadApiKey(): string {
  const fromEnv = process.env.ANTHROPIC_API_KEY?.trim();
  if (fromEnv) return fromEnv;
  try {
    const envPath = path.join(process.cwd(), '.env.local');
    if (!fs.existsSync(envPath)) return '';
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const match = line.match(/^\s*ANTHROPIC_API_KEY\s*=\s*(.*)$/);
      if (!match) continue;
      let value = match[1].trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (value) return value;
    }
  } catch {
    return '';
  }
  return '';
}

async function main(): Promise<void> {
  const apiKey = loadApiKey();
  if (!apiKey) {
    console.error(
      'No ANTHROPIC_API_KEY found. Add it to .env.local (ignored by Git) or export it, then rerun npm run poem-eval.',
    );
    process.exit(1);
  }

  console.log(`AI found-poetry evaluation · model ${AI_POEM_MODEL}`);
  console.log(`Limits: ${AI_POEM_LIMITS.minWords}-${AI_POEM_LIMITS.maxWords} words, ${AI_POEM_LIMITS.maxChars} chars\n`);

  let totalLatency = 0;
  let totalCost = 0;
  let failures = 0;
  let completed = 0;

  for (const [index, passage] of PASSAGES.entries()) {
    const features = analyzeText(passage.text);
    const words = indexedWordsFromTokens(features.tokens);
    const validation = validateIndexedWords(words);
    console.log(`[${index + 1}/${PASSAGES.length}] ${passage.name}`);
    if (!validation.ok) {
      console.error(`  skipped: ${validation.error}\n`);
      failures += 1;
      continue;
    }
    console.log(`  ${features.words} words · ${features.tokens.length} indexed tokens`);
    const started = Date.now();
    try {
      const result = await generateFoundPoems(validation.value, apiKey);
      const latency = Date.now() - started;
      const cost = estimatePoemCostUsd(result.usage);
      totalLatency += latency;
      totalCost += cost;
      completed += 1;
      console.log(`  latency ${latency} ms · model ${result.model}`);
      if (result.usage) {
        console.log(
          `  tokens in ${result.usage.input_tokens} / out ${result.usage.output_tokens} · estimated cost $${cost.toFixed(6)}`,
        );
      } else {
        console.log('  usage not reported by API');
      }
      result.poems.forEach((poem, poemIndex) => {
        const reconstructed = poem.indices.map((i) => wordSurface(features.tokens[i])).join(' ');
        if (reconstructed !== poem.text) {
          throw new Error(`poem ${poemIndex + 1} did not reconstruct from original words`);
        }
        console.log(`\n  Poem ${poemIndex + 1} (${poem.indices.length} words)`);
        console.log(`  ${poem.text}`);
      });
      console.log('');
    } catch (error) {
      failures += 1;
      const latency = Date.now() - started;
      console.error(
        `  FAILED after ${latency} ms: ${error instanceof Error ? error.message : String(error)}\n`,
      );
    }
  }

  if (completed > 0) {
    console.log(
      `Completed ${completed}/${PASSAGES.length} passages · avg latency ${Math.round(totalLatency / completed)} ms · total estimated cost $${totalCost.toFixed(6)}`,
    );
  }
  if (failures > 0) process.exit(1);
}

void main();
