export const countFillers = (text) => {
  if (!text) return 0;
  const FILLER_WORDS = ['um', 'uh', 'er', 'like', 'you know', 'basically', 'actually', 'literally', 'sort of', 'kind of'];
  let count = 0;
  const lower = text.toLowerCase();
  for (let fw of FILLER_WORDS) {
    const regex = new RegExp(`\\b${fw}\\b`, 'g');
    const matches = lower.match(regex);
    if (matches) count += matches.length;
  }
  return count;
};

/** Format arbitrary LLM-generated coding task values safely for React text rendering. */
export const formatCodingValue = (value) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
};
