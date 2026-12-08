// Generates the light/dark SVG figures used by the profile README.
// Usage: GITHUB_TOKEN=... node readme-assets.mjs
// Only public repositories are counted. The README alt text is refreshed too.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const token = process.env.GITHUB_TOKEN;
const login = process.env.GITHUB_REPOSITORY_OWNER || "lucaslopes-ti";
if (!token) throw new Error("GITHUB_TOKEN is required");

const OUT = "assets/generated";
const SANS = "'DM Sans', 'Segoe UI', 'Helvetica Neue', Helvetica, Arial, sans-serif";
const MONO = "'JetBrains Mono', 'SFMono-Regular', Menlo, Consolas, monospace";
const W = 620;

const THEMES = {
  light: {
    bg: "#f3f2ec", ink: "#15181b", muted: "#5c625f", rule: "#d3d3c9",
    accent: "#1d6b49", track: "#e5e3d9",
  },
  dark: {
    bg: "#101411", ink: "#ecebe4", muted: "#a7ada7", rule: "#303833",
    accent: "#7fc7a3", track: "#232a25",
  },
};

const QUERY = `query($login: String!, $after: String) {
  user(login: $login) {
    followers { totalCount }
    repositories(first: 100, after: $after, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        stargazerCount
        languages(first: 12, orderBy: {field: SIZE, direction: DESC}) { edges { size node { name } } }
      }
    }
    contributionsCollection {
      contributionCalendar { totalContributions weeks { contributionDays { date contributionCount contributionLevel } } }
    }
  }
}`;

async function gql(after) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${token}`, "Content-Type": "application/json", "User-Agent": "lucaslopes-ti-readme" },
    body: JSON.stringify({ query: QUERY, variables: { login, after } }),
    signal: AbortSignal.timeout(20000),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(JSON.stringify(json.errors ?? json));
  return json.data.user;
}

const first = await gql(null);
const repos = [...first.repositories.nodes];
let after = first.repositories.pageInfo.endCursor;
let hasNext = first.repositories.pageInfo.hasNextPage;
while (hasNext) {
  const next = await gql(after);
  repos.push(...next.repositories.nodes);
  after = next.repositories.pageInfo.endCursor;
  hasNext = next.repositories.pageInfo.hasNextPage;
}

const calendar = first.contributionsCollection.contributionCalendar;
const languages = new Map();
for (const repo of repos) {
  for (const edge of repo.languages.edges) {
    const item = languages.get(edge.node.name) ?? { size: 0 };
    item.size += edge.size;
    languages.set(edge.node.name, item);
  }
}

const sortedLanguages = [...languages.entries()].sort((a, b) => b[1].size - a[1].size);
const data = {
  repos: first.repositories.totalCount,
  followers: first.followers.totalCount,
  stars: repos.reduce((sum, repo) => sum + repo.stargazerCount, 0),
  contributions: calendar.totalContributions,
  weeks: calendar.weeks.map((week) => week.contributionDays),
  languages: sortedLanguages,
};

const esc = (value) => String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const nf = (value) => value.toLocaleString("en-US");
const pct = (ratio) => (ratio * 100).toFixed(1) + "%";

function frame(height, p, label, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${height}" viewBox="0 0 ${W} ${height}" role="img" aria-label="${esc(label)}">
<rect width="${W}" height="${height}" rx="12" fill="${p.bg}"/>
<rect x="0.5" y="0.5" width="${W - 1}" height="${height - 1}" rx="11.5" fill="none" stroke="${p.rule}"/>
${body}
</svg>
`;
}

function statsSvg(p) {
  const cells = [
    [nf(data.contributions), "contributions", "last year"],
    [nf(data.repos), "public repositories", "owned, non-fork"],
    [nf(data.followers), "followers", "on GitHub"],
    [nf(data.stars), "stars", "on public repositories"],
  ];
  let body = `<line x1="310" y1="34" x2="310" y2="212" stroke="${p.rule}"/>
<line x1="30" y1="128" x2="590" y2="128" stroke="${p.rule}"/>`;
  cells.forEach(([value, label, note], i) => {
    const x = i % 2 === 0 ? 30 : 330;
    const y = i < 2 ? 0 : 98;
    body += `<text x="${x}" y="${76 + y}" font-family="${SANS}" font-size="42" font-weight="700" letter-spacing="-1" fill="${p.ink}">${esc(value)}</text>
<text x="${x}" y="${103 + y}" font-family="${MONO}" font-size="20" fill="${p.ink}">${esc(label)}</text>
<text x="${x}" y="${122 + y}" font-family="${MONO}" font-size="17" fill="${p.muted}">${esc(note)}</text>`;
  });
  const label = `GitHub: ${nf(data.contributions)} contributions in the last year, ${nf(data.repos)} public repositories, ${nf(data.followers)} followers and ${nf(data.stars)} stars on public repositories`;
  return frame(246, p, label, body);
}

function languagesSvg(p) {
  const total = data.languages.reduce((sum, [, item]) => sum + item.size, 0);
  const top = data.languages.slice(0, 6);
  if (!top.length) return frame(120, p, "No public language data", "");
  const max = top[0][1].size || 1;
  let body = "";
  top.forEach(([name, item], i) => {
    const y = 52 + i * 33;
    const width = Math.max(6, (item.size / max) * 300);
    body += `<text x="30" y="${y + 5}" font-family="${MONO}" font-size="20" fill="${p.ink}">${esc(name)}</text>
<rect x="210" y="${y - 9}" width="300" height="12" rx="6" fill="${p.track}"/>
<rect x="210" y="${y - 9}" width="${width.toFixed(1)}" height="12" rx="6" fill="${p.accent}"/>
<text x="590" y="${y + 5}" text-anchor="end" font-family="${MONO}" font-size="18" fill="${p.muted}">${pct(item.size / total)}</text>`;
  });
  const label = `Languages by code volume in public repositories: ${top.map(([name]) => name).join(", ")}`;
  return frame(48 + top.length * 33, p, label, body);
}

function activitySvg(p) {
  const step = 10.5;
  const cell = 8;
  const x0 = 56;
  const y0 = 62;
  const opacities = [0, 0.25, 0.45, 0.7, 1];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  let lastMonth = -1;
  let lastLabelX = -100;
  let body = "";
  data.weeks.forEach((days, week) => {
    const firstDay = days[0];
    if (firstDay) {
      const month = Number(firstDay.date.slice(5, 7)) - 1;
      const x = Math.min(x0 + week * step, W - 40);
      if (month !== lastMonth && x - lastLabelX > 40) {
        body += `<text x="${x}" y="${y0 - 12}" font-family="${MONO}" font-size="18" fill="${p.muted}">${months[month]}</text>`;
        lastMonth = month;
        lastLabelX = x;
      }
    }
    days.forEach((day, row) => {
      const level = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 }[day.contributionLevel] ?? 0;
      const fill = level === 0 ? p.track : p.accent;
      body += `<rect x="${(x0 + week * step).toFixed(1)}" y="${y0 + row * step}" width="${cell}" height="${cell}" rx="2" fill="${fill}" opacity="${level === 0 ? 1 : opacities[level]}"><title>${esc(day.date)}: ${day.contributionCount}</title></rect>`;
    });
  });
  [[1, "Mon"], [3, "Wed"], [5, "Fri"]].forEach(([row, label]) => {
    body += `<text x="${x0 - 10}" y="${y0 + row * step + 7}" text-anchor="end" font-family="${MONO}" font-size="16" fill="${p.muted}">${label}</text>`;
  });
  const legendY = y0 + 7 * step + 24;
  body += `<text x="${x0}" y="${legendY}" font-family="${MONO}" font-size="18" fill="${p.muted}">less</text>`;
  opacities.forEach((opacity, level) => {
    body += `<rect x="${x0 + 60 + level * 18}" y="${legendY - 11}" width="12" height="12" rx="2" fill="${level === 0 ? p.track : p.accent}" opacity="${level === 0 ? 1 : opacity}"/>`;
  });
  body += `<text x="${x0 + 60 + 5 * 18 + 8}" y="${legendY}" font-family="${MONO}" font-size="18" fill="${p.muted}">more</text>`;
  const label = `GitHub activity in the last year: ${nf(data.contributions)} contributions`;
  return frame(190, p, label, body);
}

mkdirSync(OUT, { recursive: true });
for (const [name, palette] of Object.entries(THEMES)) {
  writeFileSync(join(OUT, `stats-${name}.svg`), statsSvg(palette), "utf8");
  writeFileSync(join(OUT, `languages-${name}.svg`), languagesSvg(palette), "utf8");
  writeFileSync(join(OUT, `activity-${name}.svg`), activitySvg(palette), "utf8");
}

const readmePath = "README.md";
let readme = readFileSync(readmePath, "utf8");
const alts = {
  "stats-": `GitHub: ${nf(data.contributions)} contributions in the last year, ${nf(data.repos)} public repositories, ${nf(data.followers)} followers and ${nf(data.stars)} stars on public repositories`,
  "activity-": `GitHub activity in the last year: ${nf(data.contributions)} contributions`,
  "languages-": `Languages by code volume in public repositories, led by ${data.languages.slice(0, 3).map(([name]) => name).join(", ")}`,
};
for (const [file, alt] of Object.entries(alts)) {
  const pattern = new RegExp(`(<img alt=")[^"]*(" src="\\./assets/generated/${file})`);
  readme = readme.replace(pattern, `$1${alt}$2`);
}
writeFileSync(readmePath, readme, "utf8");

console.log(`figures generated from public data: ${data.repos} repos, ${data.stars} stars, ${nf(data.contributions)} contributions`);
