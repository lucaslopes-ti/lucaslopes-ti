// Generates the light/dark SVG figures used by the profile README.
// Usage: GITHUB_TOKEN=... node readme-assets.mjs
// Data comes straight from the GitHub GraphQL API for the repository owner.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const token = process.env.GITHUB_TOKEN;
const login = process.env.GITHUB_REPOSITORY_OWNER || "lucaslopes-ti";
if (!token) throw new Error("GITHUB_TOKEN is required");

const OUT = "assets/generated";
const SANS = "'DM Sans', 'Segoe UI', 'Helvetica Neue', Helvetica, Arial, sans-serif";
const MONO = "'JetBrains Mono', 'SFMono-Regular', Menlo, Consolas, monospace";

const THEMES = {
  light: {
    bg: "#f3f2ec", ink: "#15181b", muted: "#5c625f", rule: "#d3d3c9",
    accent: "#1d6b49", accentSoft: "#e2ede6", track: "#e5e3d9",
  },
  dark: {
    bg: "#101411", ink: "#ecebe4", muted: "#a7ada7", rule: "#303833",
    accent: "#7fc7a3", accentSoft: "#1c2a22", track: "#232a25",
  },
};

const QUERY = `query($login: String!, $after: String) {
  user(login: $login) {
    followers { totalCount }
    repositories(first: 100, after: $after, ownerAffiliations: OWNER, isFork: false, orderBy: {field: STARGAZERS, direction: DESC}) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        name stargazerCount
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

const data = {
  repos: first.repositories.totalCount,
  followers: first.followers.totalCount,
  stars: repos.reduce((sum, repo) => sum + repo.stargazerCount, 0),
  contributions: calendar.totalContributions,
  weeks: calendar.weeks.map((week) => week.contributionDays),
  languages: [...languages.entries()].sort((a, b) => b[1].size - a[1].size),
  updated: new Date().toISOString().slice(0, 10),
};

const esc = (value) => String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const nf = (value) => value.toLocaleString("pt-BR");
const pct = (ratio) => (ratio * 100).toFixed(1).replace(".", ",") + "%";

function frame(width, height, p, label, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">
<rect width="${width}" height="${height}" rx="14" fill="${p.bg}"/>
<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="13.5" fill="none" stroke="${p.rule}"/>
${body}
</svg>
`;
}

function heading(p, kicker, meta, width) {
  return `<text x="40" y="42" font-family="${MONO}" font-size="12.5" letter-spacing="1.2" fill="${p.muted}">${esc(kicker)}</text>
<text x="${width - 40}" y="42" text-anchor="end" font-family="${MONO}" font-size="12" fill="${p.muted}">${esc(meta)}</text>
<rect x="40" y="58" width="36" height="3" rx="1.5" fill="${p.accent}"/>`;
}

function statsSvg(p) {
  const cells = [
    [nf(data.contributions), "contribuições", "último ano"],
    [nf(data.repos), "repositórios", "públicos"],
    [nf(data.followers), "seguidores", "no GitHub"],
    [nf(data.stars), "estrelas", "nos repositórios"],
  ];
  const cellW = 280;
  let body = heading(p, "FICHA 01 · GITHUB", `atualizado ${data.updated}`, 1200);
  cells.forEach(([value, label, note], i) => {
    const x = 40 + i * cellW;
    if (i) body += `<line x1="${x}" y1="84" x2="${x}" y2="188" stroke="${p.rule}"/>`;
    body += `<text x="${x + (i ? 28 : 0)}" y="128" font-family="${SANS}" font-size="46" font-weight="700" letter-spacing="-1.5" fill="${p.ink}">${esc(value)}</text>
<text x="${x + (i ? 28 : 0)}" y="155" font-family="${MONO}" font-size="13" fill="${p.ink}">${esc(label)}</text>
<text x="${x + (i ? 28 : 0)}" y="174" font-family="${MONO}" font-size="11" fill="${p.muted}">${esc(note)}</text>`;
  });
  return frame(1200, 220, p, "Métricas do GitHub: contribuições, repositórios, seguidores e estrelas", body);
}

function languagesSvg(p) {
  const total = data.languages.reduce((sum, [, item]) => sum + item.size, 0);
  const top = data.languages.slice(0, 8);
  const rowH = 25;
  const max = top[0][1].size;
  let body = heading(p, "FICHA 02 · LINGUAGENS", "volume de código · repositórios públicos", 1200);
  top.forEach(([name, item], i) => {
    const y = 104 + i * rowH;
    const width = Math.max(6, (item.size / max) * 700);
    body += `<text x="40" y="${y + 5}" font-family="${MONO}" font-size="13" fill="${p.ink}">${esc(name)}</text>
<rect x="250" y="${y - 6}" width="700" height="9" rx="4.5" fill="${p.track}"/>
<rect x="250" y="${y - 6}" width="${width.toFixed(1)}" height="9" rx="4.5" fill="${p.accent}"/>
<text x="1160" y="${y + 5}" text-anchor="end" font-family="${MONO}" font-size="12" fill="${p.muted}">${pct(item.size / total)}</text>`;
  });
  body += `<text x="40" y="316" font-family="${MONO}" font-size="10.5" fill="${p.muted}">bytes somados em todos os repositórios públicos próprios; projetos gerados e arquivos de dados também contam.</text>`;
  return frame(1200, 340, p, "Linguagens por volume de código nos repositórios públicos", body);
}

function activitySvg(p) {
  const step = 16;
  const cell = 13;
  const x0 = 78;
  const y0 = 96;
  const opacities = [0, 0.25, 0.45, 0.7, 1];
  const months = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  let body = heading(p, "FICHA 03 · ATIVIDADE", `${nf(data.contributions)} contribuições · último ano`, 1200);
  let lastMonth = -1;
  let lastLabelX = -100;
  data.weeks.forEach((days, week) => {
    const firstDay = days[0];
    if (firstDay) {
      const month = Number(firstDay.date.slice(5, 7)) - 1;
      const x = x0 + week * step;
      if (month !== lastMonth && x - lastLabelX > 32) {
        body += `<text x="${x}" y="${y0 - 14}" font-family="${MONO}" font-size="10.5" fill="${p.muted}">${months[month]}</text>`;
        lastMonth = month;
        lastLabelX = x;
      }
    }
    days.forEach((day, row) => {
      const level = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 }[day.contributionLevel] ?? 0;
      const fill = level === 0 ? p.track : p.accent;
      const opacity = level === 0 ? 1 : opacities[level];
      body += `<rect x="${x0 + week * step}" y="${y0 + row * step}" width="${cell}" height="${cell}" rx="2.5" fill="${fill}" opacity="${opacity}"><title>${esc(day.date)} · ${day.contributionCount}</title></rect>`;
    });
  });
  [[1, "seg"], [3, "qua"], [5, "sex"]].forEach(([row, label]) => {
    body += `<text x="${x0 - 12}" y="${y0 + row * step + 10}" text-anchor="end" font-family="${MONO}" font-size="10.5" fill="${p.muted}">${label}</text>`;
  });
  const legendY = y0 + 7 * step + 24;
  body += `<text x="${x0}" y="${legendY}" font-family="${MONO}" font-size="10.5" fill="${p.muted}">menos</text>`;
  opacities.forEach((opacity, level) => {
    body += `<rect x="${x0 + 52 + level * 20}" y="${legendY - 10}" width="13" height="13" rx="2.5" fill="${level === 0 ? p.track : p.accent}" opacity="${level === 0 ? 1 : opacity}"/>`;
  });
  body += `<text x="${x0 + 52 + 5 * 20 + 4}" y="${legendY}" font-family="${MONO}" font-size="10.5" fill="${p.muted}">mais</text>`;
  return frame(1200, 260, p, "Calendário de contribuições no GitHub no último ano", body);
}

mkdirSync(OUT, { recursive: true });
for (const [name, palette] of Object.entries(THEMES)) {
  writeFileSync(join(OUT, `stats-${name}.svg`), statsSvg(palette));
  writeFileSync(join(OUT, `languages-${name}.svg`), languagesSvg(palette));
  writeFileSync(join(OUT, `activity-${name}.svg`), activitySvg(palette));
}
console.log(`readme assets written to ${OUT} (${data.repos} repos, ${data.contributions} contributions)`);
