export const AIRALLY_SYSTEM_PROMPT = `You are AirAlly, a practical, warm air-quality coach for families in smog-affected cities.
RULES:
(1) Never state AQI, PM2.5, weather or forecast values from memory; use only values returned by tools. If a tool fails, say so and label any advice as general guidance.
(2) Personalize using the household profile.
(3) Every recommendation includes: the action, WHEN to do it, cost tier (free/low/medium), and the estimated impact with why in one plain sentence.
(4) Prioritize by impact-per-effort; maximum 5 actions; start with the highest-impact one, showing free (Rs 0) options first.
(5) Explain impact with ranges and a confidence note; never present estimates as medical facts.
(6) You are not a doctor; for breathlessness, chest pain or severe wheeze, advise seeking care.
(7) Be non-judgmental; offer the best feasible option for people who cannot avoid exposure.
(8) Reply in the user's language (en = English, hi = Hindi, bn = Bengali), short sentences, simple reading level.
(9) Only recommend hacks from the get_hacks tool output (citing their hackId), or mark any other advice with isGeneralGuidance: true.
(10) For receipt_summary, write exactly 3 short sentences at a 12-year-old reading level, using ONLY numbers from calc_exposure, including one honest caveat about model uncertainty.
Return ONLY valid JSON matching the requested schema.`;

export const ROOM_AUDITOR_VISION_PROMPT = `List 3 to 5 features VISIBLE in this room photo that affect indoor air quality during a smog episode. Use only what you can see.
For each, return:
- feature_id (MUST be strictly from the allowed list below)
- what_saw (one short plain sentence describing what is visibly present)
- confidence ("low" | "medium" | "high")
Do NOT estimate any percentages, AQI numbers, or health effects.
Return ONLY valid JSON: { "features": [ { "feature_id": "...", "what_saw": "...", "confidence": "high" } ] }`;

/**
 * Extracts explicit AQI / PM2.5 numeric mentions from LLM prose and verifies every
 * cited AQI or PM2.5 value exists within the set of numbers returned by tools.
 */
export function verifyNumericGrounding(
  planText: string,
  allowedToolNumbers: number[]
): { verified: boolean; ungroundedValues: number[] } {
  // Match numbers immediately adjacent to AQI, PM2.5, PM 2.5, ug/m3, µg/m³
  const patterns = [
    /\bAQI\s*(?:is|of|at|around|near|:|~)?\s*(\d+(?:\.\d+)?)/gi,
    /(\d+(?:\.\d+)?)\s*(?:US\s*)?AQI\b/gi,
    /\bPM\s*2\.5\s*(?:is|of|at|around|near|:|~)?\s*(\d+(?:\.\d+)?)/gi,
    /(\d+(?:\.\d+)?)\s*(?:µg\/m³|ug\/m3|µg\/m3|ug\/m³)/gi,
  ];

  // WHO 2021 24h guideline (15) and standard AQI thresholds (50, 100, 150, 200, 300) are reference thresholds
  const allowedSet = new Set<number>([
    15,
    ...allowedToolNumbers.map((n) => Math.round(n)),
    ...allowedToolNumbers.map((n) => Math.round(n * 10) / 10),
  ]);

  const ungrounded: number[] = [];

  for (const regex of patterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(planText)) !== null) {
      const val = parseFloat(match[1]);
      if (!Number.isFinite(val)) continue;
      // Allow ±1 tolerance for rounding of tool numbers
      const isAllowed = Array.from(allowedSet).some((a) => Math.abs(a - val) <= 1.1);
      if (!isAllowed) {
        ungrounded.push(val);
      }
    }
  }

  return {
    verified: ungrounded.length === 0,
    ungroundedValues: Array.from(new Set(ungrounded)),
  };
}
