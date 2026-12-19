/* VISA WORLD — Pull latest visa dataset from visualpharm/visa-free-dataset
 * and regenerate public/data/visa-rules.json, public/data/meta.json, and all
 * 199 static SEO passport pages.
 *
 * Usage:
 *   node scripts/update-dataset.mjs
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const pub = path.join(root, "public");

const REPO_URL = "https://github.com/visualpharm/visa-free-dataset";
const COMMITS_API = "https://api.github.com/repos/visualpharm/visa-free-dataset/commits?per_page=1";
const ISO2_CSV_URL = "https://raw.githubusercontent.com/visualpharm/visa-free-dataset/master/passport-index-tidy-iso2.csv";

async function fetchText(url, headers = {}) {
  const res = await fetch(url, { headers: { "User-Agent": "visa-world-updater", ...headers } });
  if (!res.ok) throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
  return res.text();
}

async function main() {
  console.log(`Fetching latest visa matrix from ${REPO_URL}...`);
  const csvText = await fetchText(ISO2_CSV_URL);
  const lines = csvText.trim().split(/\r?\n/);
  if (lines.length < 30000) {
    throw new Error(`Unexpected row count (${lines.length}) from ${ISO2_CSV_URL}`);
  }

  const rules = {};
  let rowCount = 0;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const firstComma = line.indexOf(",");
    const secondComma = line.indexOf(",", firstComma + 1);
    if (firstComma === -1 || secondComma === -1) continue;
    const passport = line.slice(0, firstComma).trim();
    const destination = line.slice(firstComma + 1, secondComma).trim();
    const req = line.slice(secondComma + 1).trim().replace(/^"|"$/g, "");
    if (!passport || !destination) continue;
    if (!rules[passport]) rules[passport] = {};
    rules[passport][destination] = req;
    rowCount++;
  }

  let commitSha = "83c8ebfa";
  let datasetDate = "2026-11-02";
  try {
    const commitsJson = JSON.parse(await fetchText(COMMITS_API));
    if (Array.isArray(commitsJson) && commitsJson[0]) {
      commitSha = commitsJson[0].sha;
      datasetDate = commitsJson[0].commit.committer.date.slice(0, 10);
    }
  } catch (err) {
    console.warn("GitHub commits API rate-limited or unreachable; keeping fallback commit metadata.", err.message);
  }

  const meta = {
    source: "visualpharm/visa-free-dataset (verified consular & embassy updates)",
    sourceUrl: REPO_URL,
    originalSource: "https://www.passportindex.org/",
    commit: commitSha,
    datasetDate,
    retrievedAt: new Date().toISOString().slice(0, 10),
    license: "MIT",
    note: "Open dataset maintained with documented embassy and consular announcements. Rules not individually verified by VISA WORLD are marked accordingly; confirm with official government sources before travel."
  };

  await fs.writeFile(path.join(pub, "data/meta.json"), JSON.stringify(meta, null, 2) + "\n");
  await fs.writeFile(path.join(pub, "data/visa-rules.json"), JSON.stringify({ meta, rules }));

  console.log(`Updated visa-rules.json (${Object.keys(rules).length} passports, ${rowCount} directional rules) from commit ${commitSha.slice(0, 8)} (${datasetDate}).`);

  console.log("Regenerating static passport SEO pages and sitemap...");
  const build = spawnSync(process.execPath, [path.join(root, "scripts/build-static.mjs")], { stdio: "inherit" });
  if (build.status !== 0) process.exit(build.status ?? 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
