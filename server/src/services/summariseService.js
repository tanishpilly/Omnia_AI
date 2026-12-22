import { executeChat } from './chatService.js';
import { defaultRegistry } from '../adapters/registry.js';
import { defaultTelemetry } from './telemetry.js';
import { countWords, truncateToWordLimit } from '../utils/text.js';

export function isWithinTolerance(actualWords, targetWords, toleranceRatio = 0.1) {
  const minWords = Math.floor(Number((targetWords * (1 - toleranceRatio)).toFixed(6)));
  const maxWords = Math.ceil(Number((targetWords * (1 + toleranceRatio)).toFixed(6)));
  return {
    inTargetRange: actualWords >= minWords && actualWords <= maxWords,
    minWords,
    maxWords,
  };
}

export async function executeSummarise({
  text,
  wordLimit = 100,
  providerId = null,
  model = null,
  registry = defaultRegistry,
  telemetry = defaultTelemetry,
}) {
  const inputWordCount = countWords(text);
  const minTarget = Math.max(10, Math.floor(wordLimit * 0.9));
  const maxTarget = Math.ceil(wordLimit * 1.1);

  const systemPrompt =
    'You are a precise summarization engine. Output ONLY the summary text with no preamble, no word-count label, and no meta-commentary.';

  const userPrompt = [
    `Summarize the following text in approximately ${wordLimit} words.`,
    `Strict target range: ${minTarget} to ${maxTarget} words (aim closely for ${wordLimit} words).`,
    'Preserve key facts, numbers, and conclusions faithfully.',
    '',
    'Text:',
    text,
  ].join('\n');

  let result = await executeChat({
    providerId,
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.3,
    maxTokens: Math.min(4096, Math.max(1000, Math.ceil(wordLimit * 6))),
    smartRoutePreference: providerId ? null : 'fastest',
    registry,
    telemetry,
  });

  let summary = result.content.trim();
  let actualWordCount = countWords(summary);
  let refined = false;
  let rangeCheck = isWithinTolerance(actualWordCount, wordLimit, 0.1);

  // One refinement pass if outside ±10% tolerance
  if (!rangeCheck.inTargetRange && inputWordCount > minTarget) {
    refined = true;
    const direction = actualWordCount > maxTarget ? 'Shorten' : 'Expand';
    const refinePrompt = `${direction} the following summary so it contains strictly between ${minTarget} and ${maxTarget} words (ideally ${wordLimit} words). Current word count is ${actualWordCount}. Return ONLY the revised summary.\n\nDraft:\n${summary}\n\nSource text:\n${text.slice(0, 8000)}`;
    try {
      const refinedResult = await executeChat({
        providerId: result.providerId,
        model: result.model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: refinePrompt },
        ],
        temperature: 0.2,
        maxTokens: Math.min(4096, Math.max(1000, Math.ceil(wordLimit * 6))),
        allowFallback: false,
        registry,
        telemetry,
      });
      summary = refinedResult.content.trim();
      actualWordCount = countWords(summary);
      result = {
        ...result,
        latencyMs: result.latencyMs + refinedResult.latencyMs,
        usage:
          result.usage && refinedResult.usage
            ? {
                promptTokens: result.usage.promptTokens + refinedResult.usage.promptTokens,
                completionTokens: result.usage.completionTokens + refinedResult.usage.completionTokens,
                totalTokens: result.usage.totalTokens + refinedResult.usage.totalTokens,
              }
            : result.usage || refinedResult.usage,
        estimatedCostUsd:
          typeof result.estimatedCostUsd === 'number' && typeof refinedResult.estimatedCostUsd === 'number'
            ? Number((result.estimatedCostUsd + refinedResult.estimatedCostUsd).toFixed(7))
            : result.estimatedCostUsd ?? refinedResult.estimatedCostUsd,
      };
      rangeCheck = isWithinTolerance(actualWordCount, wordLimit, 0.1);
    } catch {
      // If refinement fails, keep first pass
    }
  }

  // Final safety cap only if wildly over maxTarget
  if (actualWordCount > Math.ceil(wordLimit * 1.25)) {
    summary = truncateToWordLimit(summary, maxTarget);
    actualWordCount = countWords(summary);
    rangeCheck = isWithinTolerance(actualWordCount, wordLimit, 0.1);
  }

  return {
    summary,
    inputWordCount,
    targetWordLimit: wordLimit,
    actualWordCount,
    minWords: rangeCheck.minWords,
    maxWords: rangeCheck.maxWords,
    inTargetRange: rangeCheck.inTargetRange,
    refined,
    providerId: result.providerId,
    providerName: result.providerName,
    model: result.model,
    latencyMs: result.latencyMs,
    usage: result.usage,
    estimatedCostUsd: result.estimatedCostUsd,
    fallbackUsed: result.fallbackUsed,
    fallbackReason: result.fallbackReason,
  };
}
