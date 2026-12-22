import { countWords, jaccardSimilarity, splitSentences, tokenizeKeyTerms } from '../utils/text.js';

/**
 * Deterministic lexical & structural analysis comparing real model responses.
 * Produces real overlap ratios, shared concepts, divergent terms, and length/latency stats.
 */
export function analyzeResponsesLexically(results) {
  const successful = results.filter((r) => r.status === 'ok' && typeof r.content === 'string' && r.content.trim().length > 0);
  if (successful.length < 2) {
    return {
      mode: 'insufficient',
      pairwiseAgreement: [],
      commonTerms: [],
      commonConclusions: [],
      disagreements: [],
      consensusSummary:
        successful.length === 1
          ? `Only ${successful[0].model} returned a valid response, so cross-model agreement could not be computed.`
          : 'No models returned valid responses to compare.',
    };
  }

  const termSets = successful.map((r) => new Set(tokenizeKeyTerms(r.content)));
  const pairwiseAgreement = [];
  for (let i = 0; i < successful.length; i += 1) {
    for (let j = i + 1; j < successful.length; j += 1) {
      const similarity = jaccardSimilarity(termSets[i], termSets[j]);
      pairwiseAgreement.push({
        modelA: successful[i].model,
        modelB: successful[j].model,
        termOverlapPct: Math.round(similarity * 100),
      });
    }
  }

  // Count how many models mention each term
  const termDocFreq = new Map();
  for (const set of termSets) {
    for (const term of set) {
      termDocFreq.set(term, (termDocFreq.get(term) || 0) + 1);
    }
  }

  const commonTerms = Array.from(termDocFreq.entries())
    .filter(([, freq]) => freq === successful.length)
    .map(([term]) => term)
    .slice(0, 12);

  // Extract sentences strongly supported by shared terms
  const allSentences = successful.flatMap((r) =>
    splitSentences(r.content).map((sentence) => {
      const tokens = new Set(tokenizeKeyTerms(sentence));
      let sharedHits = 0;
      for (const term of commonTerms) {
        if (tokens.has(term)) sharedHits += 1;
      }
      return {
        model: r.model,
        sentence,
        words: countWords(sentence),
        sharedHits,
      };
    })
  );

  const commonConclusions = allSentences
    .filter((s) => s.sharedHits >= Math.min(2, Math.max(1, commonTerms.length)) && s.words <= 45)
    .sort((a, b) => b.sharedHits - a.sharedHits)
    .slice(0, 3)
    .map((s) => `${s.sentence}`);

  const uniquePoints = successful.map((r, idx) => {
    const otherTerms = new Set();
    termSets.forEach((set, j) => {
      if (j !== idx) set.forEach((t) => otherTerms.add(t));
    });
    const unique = Array.from(termSets[idx]).filter((t) => !otherTerms.has(t)).slice(0, 6);
    return {
      model: r.model,
      uniqueTerms: unique,
      wordCount: countWords(r.content),
    };
  });

  const disagreements = uniquePoints
    .filter((u) => u.uniqueTerms.length > 0)
    .map((u) => `${u.model} uniquely emphasized: ${u.uniqueTerms.join(', ')} (${u.wordCount} words).`);

  const avgOverlap =
    pairwiseAgreement.reduce((acc, p) => acc + p.termOverlapPct, 0) / pairwiseAgreement.length;

  return {
    mode: 'lexical_only',
    avgTermOverlapPct: Math.round(avgOverlap),
    pairwiseAgreement,
    commonTerms,
    commonConclusions:
      commonConclusions.length > 0
        ? commonConclusions
        : commonTerms.length > 0
          ? [`All responding models referenced: ${commonTerms.slice(0, 8).join(', ')}.`]
          : ['Responses used distinct vocabulary; manual review recommended.'],
    disagreements:
      disagreements.length > 0
        ? disagreements
        : ['No strong vocabulary divergence detected across the responding models.'],
    consensusSummary:
      commonConclusions.length > 0
        ? commonConclusions.join(' ')
        : successful[0].content.slice(0, 500),
  };
}

function parseJuryJson(rawText) {
  if (!rawText) return null;
  const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : rawText.trim();
  try {
    const parsed = JSON.parse(candidate);
    if (
      parsed &&
      Array.isArray(parsed.commonConclusions) &&
      Array.isArray(parsed.disagreements) &&
      typeof parsed.consolidatedAnswer === 'string'
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Runs the Model Jury: combines deterministic lexical metrics with an optional
 * LLM-synthesized jury verdict using a configured provider adapter.
 */
export async function runModelJury({ prompt, results, judgeAdapter = null, judgeModel = null }) {
  const lexical = analyzeResponsesLexically(results);
  const successful = results.filter((r) => r.status === 'ok' && typeof r.content === 'string' && r.content.trim().length > 0);

  if (successful.length < 2 || !judgeAdapter || !judgeAdapter.isConfigured()) {
    return {
      method: 'lexical_analysis',
      judgeModel: null,
      judgeError: null,
      ...lexical,
      consolidatedAnswer: lexical.consensusSummary,
      synthesisNote:
        successful.length < 2
          ? 'At least two successful model responses are required for LLM Jury synthesis.'
          : 'Deterministic lexical analysis performed across real model outputs.',
    };
  }

  const formattedResponses = successful
    .map(
      (r, idx) =>
        `=== MODEL ${idx + 1}: ${r.providerName} / ${r.model} (${r.latencyMs}ms, ${countWords(r.content)} words) ===\n${r.content.slice(0, 2800)}`
    )
    .join('\n\n');

  const messages = [
    {
      role: 'system',
      content:
        'You are the OMNIA AI Model Jury. Compare the provided model answers objectively. Never invent facts not present in the answers or the user prompt. Respond ONLY with valid JSON containing keys: "commonConclusions" (array of 2-4 short strings), "disagreements" (array of 1-4 short strings describing differences, omissions, or conflicts; say "No substantive disagreement detected." if they align), and "consolidatedAnswer" (a clear, well-structured merged answer grounded in the responses).',
    },
    {
      role: 'user',
      content: `User Prompt:\n${prompt}\n\nResponses to evaluate:\n\n${formattedResponses}`,
    },
  ];

  try {
    const verdict = await judgeAdapter.chat({
      model: judgeModel || judgeAdapter.definition.defaultModel,
      messages,
      temperature: 0.2,
      maxTokens: 1500,
    });
    const parsed = parseJuryJson(verdict.content);

    if (parsed) {
      return {
        method: 'llm_synthesis',
        judgeProviderId: verdict.providerId,
        judgeModel: verdict.model,
        judgeLatencyMs: verdict.latencyMs,
        judgeUsage: verdict.usage,
        judgeEstimatedCostUsd: verdict.estimatedCostUsd,
        avgTermOverlapPct: lexical.avgTermOverlapPct,
        pairwiseAgreement: lexical.pairwiseAgreement,
        commonTerms: lexical.commonTerms,
        commonConclusions: parsed.commonConclusions.slice(0, 5),
        disagreements: parsed.disagreements.slice(0, 5),
        consolidatedAnswer: parsed.consolidatedAnswer,
        synthesisNote: `Synthesized by ${verdict.providerName} / ${verdict.model} from ${successful.length} real model responses.`,
      };
    }

    return {
      method: 'llm_synthesis_unstructured',
      judgeProviderId: verdict.providerId,
      judgeModel: verdict.model,
      judgeLatencyMs: verdict.latencyMs,
      judgeUsage: verdict.usage,
      judgeEstimatedCostUsd: verdict.estimatedCostUsd,
      avgTermOverlapPct: lexical.avgTermOverlapPct,
      pairwiseAgreement: lexical.pairwiseAgreement,
      commonTerms: lexical.commonTerms,
      commonConclusions: lexical.commonConclusions,
      disagreements: lexical.disagreements,
      consolidatedAnswer: verdict.content,
      synthesisNote: `Synthesized by ${verdict.providerName} / ${verdict.model} (structured JSON parsing fell back to lexical bullet extraction).`,
    };
  } catch (err) {
    return {
      method: 'lexical_fallback',
      judgeModel: judgeModel || judgeAdapter.definition.defaultModel,
      judgeError: err.message,
      ...lexical,
      consolidatedAnswer: lexical.consensusSummary,
      synthesisNote: `LLM Jury call failed (${err.message}). Showing deterministic lexical comparison instead.`,
    };
  }
}
