const LABELS: Record<string, { singular: string; plural: string }> = {
  stamp: { singular: 'stamp', plural: 'stamps' },
  visit: { singular: 'visit', plural: 'visits' },
  purchase: { singular: 'purchase', plural: 'purchases' },
  appointment: { singular: 'appointment', plural: 'appointments' },
};

/** Human-readable visit/stamp label matching the merchant card setting. */
export function visitLabelWord(label: string | null | undefined, count: number): string {
  const key = (label ?? 'stamp').toLowerCase();
  // Sibilant endings take "es" (class → classes, wash → washes), not "s"
  const entry = LABELS[key] ?? {
    singular: key,
    plural: /(s|sh|ch|x|z)$/.test(key) ? `${key}es` : `${key}s`,
  };
  return count === 1 ? entry.singular : entry.plural;
}

// A label that opens with an amount ("$20 purchase", "5 lb bag") reads wrong
// after a number: "1 $20 purchase", "10 $20 purchases".
function startsWithAmount(label: string | null | undefined): boolean {
  return /^\s*[$\d]/.test(label ?? '');
}

/** The earn rule on a pill: "1 visit = 1 stamp", or "A $20 purchase = 1 stamp". */
export function earnRule(label: string | null | undefined): string {
  const key = (label ?? 'stamp').trim().toLowerCase();
  if (key === 'stamp') return '1 visit = 1 stamp';
  if (startsWithAmount(key)) {
    // "An $8 coffee", "An 11 oz cup": eight, eleven and eighteen open with a vowel sound
    const article = /^\$?(8|11|18)(?!\d)/.test(key) ? 'An' : 'A';
    return `${article} ${key} = 1 stamp`;
  }
  return `1 ${visitLabelWord(label, 1)} = 1 stamp`;
}

/** How many it takes, for a sentence: "10 cuts fill your card". */
export function fillsCard(label: string | null | undefined, count: number): string {
  const word = startsWithAmount(label) ? (count === 1 ? 'stamp' : 'stamps') : visitLabelWord(label, count);
  return `${count} ${word} ${count === 1 ? 'fills' : 'fill'} your card`;
}
