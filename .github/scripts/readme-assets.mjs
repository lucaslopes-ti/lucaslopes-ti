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
const W = 760;

const THEMES = {
  light: {
    bg: "#ffffff", panel: "#fafafa", ink: "#0a0a0a", muted: "#525252", rule: "#c9c9c9",
    accent: "#0a0a0a", accentSoft: "#ededed", track: "#e5e5e5", dark: false,
  },
  dark: {
    bg: "#0b0b0c", panel: "#141414", ink: "#f5f5f5", muted: "#b3b3b3", rule: "#3a3a3a",
    accent: "#f5f5f5", accentSoft: "#1c1c1c", track: "#262626", dark: true,
  },
};

const MOTION = `
  @keyframes fade { from { opacity: 0 } }
  @keyframes draw { to { stroke-dashoffset: 0 } }
  @keyframes grow { from { width: 0 } }
  @keyframes seg { from { stroke-dasharray: 0 999 } }
  @keyframes pulse { 0%, 100% { opacity: 1 } 50% { opacity: .25 } }
  @keyframes dash { to { stroke-dashoffset: -48 } }
  @keyframes scan { to { transform: translateX(609px) } }
  @keyframes orbit { to { transform: rotate(360deg) } }
  .fade { animation: fade .9s ease both }
  .fade2 { animation: fade .9s ease .3s both }
  .draw { animation: draw 1.6s ease .2s both }
  .bar { animation: grow 1s cubic-bezier(.2,.7,.2,1) both }
  .seg { animation: seg 1.2s ease both }
  .pulse { animation: pulse 3s ease-in-out 2 }
  .dash { stroke-dasharray: 5 11; animation: dash 2.4s linear 2 }
  .scan { animation: scan 3.5s linear 2 }
  .orbit { animation: orbit 4s linear 1 }
  @media (prefers-reduced-motion: reduce) { * { animation: none !important } }
`;

const QUERY = `query($login: String!, $after: String) {
  user(login: $login) {
    followers { totalCount }
    repositories(first: 100, after: $after, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        stargazerCount
        languages(first: 12, orderBy: {field: SIZE, direction: DESC}) { edges { size node { name color } } }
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
    const item = languages.get(edge.node.name) ?? { size: 0, color: edge.node.color };
    item.size += edge.size;
    languages.set(edge.node.name, item);
  }
}

const sortedLanguages = [...languages.entries()].sort((a, b) => b[1].size - a[1].size);
const weeks = calendar.weeks.map((week) => week.contributionDays);
const weekly = weeks.map((days) => days.reduce((sum, day) => sum + day.contributionCount, 0));
const data = {
  repos: first.repositories.totalCount,
  followers: first.followers.totalCount,
  stars: repos.reduce((sum, repo) => sum + repo.stargazerCount, 0),
  contributions: calendar.totalContributions,
  weeks,
  weekly,
  languages: sortedLanguages,
};

const esc = (value) => String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const nf = (value) => value.toLocaleString("en-US");
const pct = (ratio) => (ratio * 100).toFixed(1) + "%";
const langColor = (name, item, p, i = 0) => (p.dark ? ["#f5f5f5", "#cfcfcf", "#ababab", "#888888", "#666666", "#4a4a4a"] : ["#0a0a0a", "#3f3f3f", "#5f5f5f", "#7f7f7f", "#a3a3a3", "#c7c7c7"])[i % 6];

function frame(height, p, label, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${height}" viewBox="0 0 ${W} ${height}" role="img" aria-label="${esc(label)}">
<defs><style>${MOTION}</style></defs>
<rect width="${W}" height="${height}" rx="12" fill="${p.bg}"/>
<rect x="0.5" y="0.5" width="${W - 1}" height="${height - 1}" rx="11.5" fill="none" stroke="${p.rule}"/>
${body}
</svg>
`;
}

function sparkline(p, x, y, width, height) {
  const values = data.weekly.slice(-52);
  const max = Math.max(...values, 1);
  const step = width / (values.length - 1);
  const points = values.map((value, i) => [x + i * step, y + height - (value / max) * height]);
  const line = points.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)} ${py.toFixed(1)}`).join(" ");
  const area = `${line} L${(x + width).toFixed(1)} ${y + height} L${x} ${y + height} Z`;
  const peaks = points
    .map(([px, py], i) => ({ px, py, value: values[i] }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 3);
  let peakMarkup = "";
  for (const [i, peak] of peaks.entries()) {
    peakMarkup += `<circle class="pulse" style="animation-delay:${(i * 0.6).toFixed(1)}s" cx="${peak.px.toFixed(1)}" cy="${peak.py.toFixed(1)}" r="4" fill="${p.accent}"/><circle cx="${peak.px.toFixed(1)}" cy="${peak.py.toFixed(1)}" r="7.5" fill="none" stroke="${p.accent}" stroke-opacity=".35"/>`;
  }
  let grid = "";
  for (let i = 1; i <= 3; i++) {
    const gy = y + (height / 4) * i;
    grid += `<line x1="${x}" y1="${gy}" x2="${x + width}" y2="${gy}" stroke="${p.rule}" stroke-dasharray="2 5" opacity=".7"/>`;
  }
  return `<g>
${grid}
<path class="fade2" d="${area}" fill="${p.accent}" fill-opacity=".12"/>
<path class="draw" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1" d="${line}" fill="none" stroke="${p.accent}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
${peakMarkup}
</g>`;
}

function statsSvg(p) {
  const cells = [
    [nf(data.contributions), "contributions"],
    [nf(data.repos), "public repos"],
    [nf(data.followers), "followers"],
    [nf(data.stars), "stars"],
  ];
  let body = "";
  cells.forEach(([value, label], i) => {
    const x = i % 2 === 0 ? 24 : 220;
    const y = i < 2 ? 0 : 96;
    body += `<text x="${x}" y="${82 + y}" font-family="${SANS}" font-size="44" font-weight="700" letter-spacing="-1" fill="${p.ink}">${esc(value)}</text>
<text x="${x}" y="${120 + y}" font-family="${MONO}" font-size="24" fill="${p.ink}">${esc(label)}</text>`;
  });
  body += `<line x1="390" y1="30" x2="390" y2="216" stroke="${p.rule}"/>`;
  body += `<text x="416" y="48" font-family="${MONO}" font-size="21" fill="${p.muted}">contributions \u00B7 last year</text>`;
  body += sparkline(p, 416, 72, 320, 104);
  body += `<text x="416" y="204" font-family="${MONO}" font-size="19" fill="${p.muted}">52w</text>
<text x="736" y="204" text-anchor="end" font-family="${MONO}" font-size="19" fill="${p.muted}">now</text>`;
  const label = `GitHub: ${nf(data.contributions)} contributions in the last year, ${nf(data.repos)} public repositories, ${nf(data.followers)} followers and ${nf(data.stars)} stars on public repositories`;
  return frame(246, p, label, body);
}

function languagesSvg(p) {
  const total = data.languages.reduce((sum, [, item]) => sum + item.size, 0);
  const top = data.languages.slice(0, 6);
  const other = total - top.reduce((sum, [, item]) => sum + item.size, 0);
  const slices = [...top.map(([name, item], i) => [name, item.size, langColor(name, item, p, i)]), ["Other", other, p.rule]];
  const cx = 126, cy = 146, radius = 66, thickness = 22;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  let donut = "";
  slices.forEach(([name, size, color], i) => {
    const length = (size / total) * circumference;
    donut += `<circle class="seg" style="animation-delay:${(i * 0.12).toFixed(2)}s" cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="${color}" stroke-width="${thickness}" stroke-dasharray="${length.toFixed(2)} ${(circumference - length).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})"><title>${esc(name)}: ${pct(size / total)}</title></circle>`;
    offset += length;
  });
  donut += `<circle class="orbit" style="transform-origin:${cx}px ${cy}px" cx="${cx}" cy="${cy}" r="${radius + 18}" fill="none" stroke="${p.accent}" stroke-width="1.5" stroke-dasharray="14 513" opacity=".55"/>`;
  donut += `<text x="${cx}" y="${cy - 8}" text-anchor="middle" font-family="${SANS}" font-size="32" font-weight="700" fill="${p.ink}">${data.languages.length}</text>
<text x="${cx}" y="${cy + 34}" text-anchor="middle" font-family="${MONO}" font-size="17" fill="${p.muted}">languages</text>
<text x="${cx}" y="${cy + 120}" text-anchor="middle" font-family="${MONO}" font-size="17" fill="${p.muted}">public code</text>`;

  let bars = "";
  top.forEach(([name, item], i) => {
    const y = 58 + i * 34;
    const width = Math.max(6, (item.size / top[0][1].size) * 210);
    bars += `<text x="272" y="${y + 5}" font-family="${MONO}" font-size="28" fill="${p.ink}">${esc(name)}</text>
<rect x="442" y="${y - 9}" width="210" height="12" rx="6" fill="${p.track}"/>
<rect class="bar" style="animation-delay:${(i * 0.09).toFixed(2)}s" x="442" y="${y - 9}" width="${width.toFixed(1)}" height="12" rx="6" fill="${langColor(name, item, p, i)}"/>
<text x="736" y="${y + 5}" text-anchor="end" font-family="${MONO}" font-size="23" fill="${p.muted}">${pct(item.size / total)}</text>`;
  });
  const label = `Languages by code volume in public repositories: ${top.map(([name]) => name).join(", ")}`;
  return frame(320, p, label, donut + bars);
}

function activitySvg(p) {
  const step = 11.5;
  const cell = 9;
  const x0 = 72;
  const y0 = 62;
  const opacities = [0, 0.25, 0.45, 0.7, 1];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const gridRight = x0 + 52 * step + cell;
  const candidates = [];
  let body = `<g class="scan" style="transform:translateX(0)"><rect x="${x0}" y="${y0}" width="18" height="${7 * step - 2}" fill="${p.accent}" opacity=".10"/></g>`;
  data.weeks.forEach((days, week) => {
    const firstDay = days[0];
    if (firstDay) {
      const month = Number(firstDay.date.slice(5, 7)) - 1;
      if (candidates[candidates.length - 1]?.month !== month) {
        const est = months[month].length * 14.4;
        let start = x0 + week * step;
        let end = start + est;
        if (end > gridRight - 8) { end = gridRight - 8; start = end - est; }
        candidates.push({ month, start, end });
      }
    }
    days.forEach((day, row) => {
      const level = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 }[day.contributionLevel] ?? 0;
      const fill = level === 0 ? p.track : p.accent;
      const opacity = level === 0 ? 1 : opacities[level];
      const peak = level === 4 ? ` class="pulse" style="animation-delay:${((week % 12) * 0.16).toFixed(2)}s"` : "";
      body += `<rect${peak} x="${(x0 + week * step).toFixed(1)}" y="${y0 + row * step}" width="${cell}" height="${cell}" rx="2" fill="${fill}" opacity="${opacity}"><title>${esc(day.date)}: ${day.contributionCount}</title></rect>`;
    });
  });
  const kept = [];
  let nextStart = Infinity;
  for (let i = candidates.length - 1; i >= 0; i--) {
    const candidate = candidates[i];
    if (candidate.end + 8 <= nextStart) {
      kept.push(candidate);
      nextStart = candidate.start;
    }
  }
  for (const candidate of kept.reverse()) {
    body += `<text x="${candidate.start.toFixed(1)}" y="${y0 - 14}" font-family="${MONO}" font-size="24" fill="${p.muted}">${months[candidate.month]}</text>`;
  }
  [[1, "Mon"], [3, "Wed"], [5, "Fri"]].forEach(([row, label]) => {
    body += `<text x="${x0 - 10}" y="${y0 + row * step + 7}" text-anchor="end" font-family="${MONO}" font-size="18" fill="${p.muted}">${label}</text>`;
  });
  const legendY = y0 + 7 * step + 26;
  body += `<text x="${x0}" y="${legendY}" font-family="${MONO}" font-size="24" fill="${p.muted}">less</text>`;
  opacities.forEach((opacity, level) => {
    body += `<rect x="${x0 + 66 + level * 20}" y="${legendY - 14}" width="14" height="14" rx="2" fill="${level === 0 ? p.track : p.accent}" opacity="${level === 0 ? 1 : opacity}"/>`;
  });
  body += `<text x="${x0 + 66 + 5 * 20 + 10}" y="${legendY}" font-family="${MONO}" font-size="24" fill="${p.muted}">more</text>`;
  const label = `GitHub activity in the last year: ${nf(data.contributions)} contributions`;
  return frame(200, p, label, body);
}

function stackSvg(p) {
  const nodes = [
    { x: 380, y: 52, id: "U1", title: "Data & Cloud", sub: "Python \u00B7 AWS" },
    { x: 618, y: 118, id: "U2", title: "Web", sub: "Vue \u00B7 Firebase" },
    { x: 527, y: 224, id: "U3", title: "Languages", sub: "C# \u00B7 Java \u00B7 C" },
    { x: 233, y: 224, id: "U4", title: "Hardware", sub: "IoT \u00B7 ESP32 \u00B7 Linux" },
    { x: 142, y: 118, id: "U5", title: "Games", sub: "Godot \u00B7 Unity" },
  ];
  const traces = [
    "M380 116 V85",
    "M430 137 C470 137 480 118 518 118",
    "M415 174 C450 180 490 191 527 191",
    "M345 174 C310 180 270 191 233 191",
    "M330 137 C300 137 280 118 242 118",
  ];
  let body = `<g fill="none" stroke="${p.rule}" stroke-width="1.2">${traces.map((d) => `<path d="${d}"/>`).join("")}</g>`;
  body += `<g fill="none" stroke="${p.accent}" stroke-width="1.6" stroke-linecap="round">${traces.map((d, i) => `<path class="dash" style="animation-delay:${(i * 0.3).toFixed(2)}s" d="${d}"/>`).join("")}</g>`;
  nodes.forEach((node, i) => {
    const x = node.x - 100;
    const y = node.y - 37;
    body += `<g class="fade" style="animation-delay:${(0.3 + i * 0.12).toFixed(2)}s">
  <rect x="${x}" y="${y}" width="200" height="74" rx="9" fill="${p.panel}" stroke="${p.rule}"/>
  <circle class="pulse" style="animation-delay:${(i * 0.4).toFixed(2)}s" cx="${x + 16}" cy="${y + 16}" r="3.5" fill="${p.accent}"/>
  <text x="${x + 184}" y="${y + 20}" text-anchor="end" font-family="${MONO}" font-size="12" letter-spacing="0.8" fill="${p.muted}">${node.id}</text>
  <text x="${x + 16}" y="${y + 44}" font-family="${SANS}" font-size="24" font-weight="600" fill="${p.ink}">${esc(node.title)}</text>
  <text x="${x + 16}" y="${y + 67}" font-family="${MONO}" font-size="16" fill="${p.muted}">${esc(node.sub)}</text>
</g>`;
  });
  body += `<g class="fade" style="animation-delay:.1s">
  <rect x="330" y="116" width="100" height="58" rx="9" fill="${p.accentSoft}" stroke="${p.accent}"/>
  <text x="380" y="146" text-anchor="middle" font-family="${MONO}" font-size="19" font-weight="600" fill="${p.ink}">LL</text>
  <text x="380" y="163" text-anchor="middle" font-family="${MONO}" font-size="9.5" letter-spacing="1" fill="${p.muted}">STACK</text>
</g>`;
  return frame(290, p, "Stack diagram: five domains around Lucas Lopes", body);
}

mkdirSync(OUT, { recursive: true });
for (const [name, palette] of Object.entries(THEMES)) {
  writeFileSync(join(OUT, `stats-${name}.svg`), statsSvg(palette), "utf8");
  writeFileSync(join(OUT, `languages-${name}.svg`), languagesSvg(palette), "utf8");
  writeFileSync(join(OUT, `activity-${name}.svg`), activitySvg(palette), "utf8");
  writeFileSync(join(OUT, `stack-${name}.svg`), stackSvg(palette), "utf8");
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


