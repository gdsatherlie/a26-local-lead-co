// Turns collected facts + scores into readable copy. Uses Claude when
// ANTHROPIC_API_KEY is set; otherwise falls back to rule-based text so the
// audit still works.

const MODEL = process.env.AUDIT_MODEL || 'claude-sonnet-5-5';

function fallback(input, scored) {
  const sorted = scored.sections.filter((x) => x.checked).sort((a, b) => a.score - b.score);
  const fixes = [];
  for (const s of sorted) {
    const bad = s.findings.find((f) => f.ok === false);
    if (!bad) continue;
    const map = {
      reviews: ['Ask every customer for a Google review', 'Send a review request by text after every job, with one reminder. Closing the review gap is the single biggest factor in who homeowners call.'],
      profile: ['Fill out your Google profile', 'Add hours, weekend availability, and at least 10 recent job photos. Complete profiles get more calls from the map.'],
      visibility: ['Climb the map results', 'Post weekly on your Google profile, build service and city pages, and keep listings consistent so Google ranks you higher.'],
      website: ['Make the website book jobs', 'Put a tap-to-call number at the top, add online booking, and speed up the mobile site.'],
      leads: ['Track and answer every lead', 'Add call tracking so you know which sources make the phone ring, and make sure after-hours calls are answered.'],
    };
    const [title, why] = map[s.key];
    fixes.push({ title, why, evidence: bad.text });
    if (fixes.length === 3) break;
  }
  return {
    headline: (() => {
      const me = scored.meReviews;
      const L = scored.leader;
      if (L && me != null && me >= L.reviews) return `${input.business} scores ${scored.overall}/100 and leads its market on Google reviews.`;
      if (L) return `${input.business} scores ${scored.overall}/100. ${L.name} is the shop to beat on reviews.`;
      return `${input.business} scores ${scored.overall}/100.`;
    })(),
    summary: `We checked your Google reviews, Google profile, map ranking, website, and lead tracking against the top shops in ${input.city}. Here is where you stand and the three changes that would bring in the most calls.`,
    sectionNotes: {},
    fixes,
  };
}

function compact(f) {
  const strip = (b) => b && { name: b.name, rating: b.rating, reviews: b.reviews, category: b.category, open24h: b.open24h, hoursListed: b.hoursListed, weekendHours: b.weekendHours };
  const g = f.google && { found: f.google.found, query: f.google.query, searchRank: f.google.searchRank, resultsChecked: f.google.resultsChecked, business: strip(f.google.business), competitors: (f.google.competitors || []).map(strip) };
  const site = f.site && Object.fromEntries(Object.entries(f.site).filter(([k, v]) => typeof v !== 'object' || v === null || Array.isArray(v) && v.length < 6));
  return { site, google: g, speed: f.speed };
}

function compactScored(s) {
  return { overall: s.overall, grade: s.grade, plan: s.plan, addReceptionist: s.addReceptionist,
    sections: (s.sections || []).map((x) => ({ key: x.key, label: x.label, score: x.score, checked: x.checked, findings: (x.findings || []).map((f) => ({ ok: f.ok, text: f.text })) })) };
}

async function writeUp(input, facts, scored, budgetMs) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { ...fallback(input, scored), ai: false };

  const prompt = `You write short, plain-English diagnostics for owners of home-service businesses (HVAC, plumbing, electrical). You work for a26 Local Lead Co, which sells Google review management, Google profile/local SEO, Google Ads management, and an AI receptionist add-on.

Rules:
- Use ONLY the facts and scores provided. Never invent numbers, competitors, or findings. If something was not checked, do not mention it.
- Address the owner as "you". Be direct and specific. No hype, no exclamation marks, no jargon.
- If facts.site.blocked is true, our scanner was blocked by the site's host: never say the site is down, broken or failing to load, and do not make a fix about it. Speed-test results can still be used.
- The competitors listed are only the top map results for the search, not every business in the area. Compare against them by name or as "the shops ranked above you"; never claim the business has the most (or fewest) reviews "nearby", "in the area" or "locally" unless a fact states it.
- Every fix must cite a specific fact from the data in its "evidence" field.

Business: ${input.business}, ${input.city}. Website: ${input.website}.
Facts (JSON): ${JSON.stringify(compact(facts))}
Scores and findings (JSON): ${JSON.stringify(compactScored(scored))}

Return ONLY a JSON object with:
{"headline": one sentence, max 20 words, naming the biggest gap,
 "summary": 2 sentences on overall position vs local competitors,
 "sectionNotes": {"reviews": 1 sentence, "profile": 1 sentence, "visibility": 1 sentence, "website": 1 sentence, "leads": 1 sentence},
 "fixes": [3 objects {"title": max 7 words, "why": 1-2 sentences on the business impact, "evidence": the specific fact}] ordered by impact}`;

  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), Math.max(8000, budgetMs || 20000));
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({ model: MODEL, max_tokens: 2500, messages: [{ role: 'user', content: prompt }] }),
      signal: ctrl.signal,
    });
    clearTimeout(t);
    if (!res.ok) throw new Error('Claude ' + res.status + ' ' + (await res.text()).slice(0, 200));
    const j = await res.json();
    const text = (j.content || []).filter((c) => c.type === 'text').map((c) => c.text || '').join('');
    const a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('No JSON (stop=' + j.stop_reason + ', blocks=' + (j.content || []).map((c) => c.type).join('/') + ', len=' + text.length + ')');
    const json = JSON.parse(text.slice(a, b + 1));
    if (!json.fixes || !json.headline) throw new Error('Bad AI output');
    return { ...json, ai: true };
  } catch (e) {
    return { ...fallback(input, scored), ai: false, aiError: String(e.message || e) };
  }
}

module.exports = { writeUp };
