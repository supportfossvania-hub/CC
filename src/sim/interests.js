const INTERESTS = [
  "affordable housing", "local business", "public safety", "green space", "education",
  "reliable utilities", "nightlife", "quiet streets", "good jobs", "public health",
  "low taxes", "community events", "transport", "family services", "environment",
];

export function rollInterests(rng, count = 3) {
  const pool = [...INTERESTS];
  const interests = [];
  while (interests.length < count && pool.length) interests.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]);
  return interests;
}

export function interestsFromId(id, count = 3) {
  let hash = 2166136261;
  for (const character of String(id)) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  const start = Math.abs(hash) % INTERESTS.length;
  return Array.from({ length: count }, (_, index) => INTERESTS[(start + index * 5) % INTERESTS.length]);
}
