import { mkdir, readFile, writeFile } from 'node:fs/promises';

const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('GITHUB_TOKEN is not set: nothing fetched. Cards will use sample data.');
  process.exit(0);
}
const { username } = JSON.parse(await readFile(new URL('config.json', import.meta.url), 'utf8'));

const query = `query($login: String!, $cursor: String) {
  user(login: $login) {
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    contributionsCollection {
      totalCommitContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount contributionLevel } }
      }
    }
    repositories(first: 100, after: $cursor, ownerAffiliations: OWNER, privacy: PUBLIC) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        name stargazerCount isFork
        primaryLanguage { name }
        languages(first: 20) { edges { size node { name } } }
      }
    }
  }
}`;

async function request(cursor) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'User-Agent': 'profile-cards' },
    body: JSON.stringify({ query, variables: { login: username, cursor } }),
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status}: ${await res.text()}`);
  const { data, errors } = await res.json();
  if (errors || !data?.user) throw new Error(`GitHub API: ${JSON.stringify(errors ?? 'user not found')}`);
  return data.user;
}

const repos = [];
let user, cursor = null;
do {
  user = await request(cursor);
  repos.push(...user.repositories.nodes);
  cursor = user.repositories.pageInfo.hasNextPage ? user.repositories.pageInfo.endCursor : null;
} while (cursor);

const languages = {};
for (const repo of repos.filter((r) => !r.isFork))
  for (const { size, node } of repo.languages.edges) languages[node.name] = (languages[node.name] ?? 0) + size;

const LEVELS = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];
const calendar = user.contributionsCollection.contributionCalendar;
const data = {
  commits: user.contributionsCollection.totalCommitContributions,
  pullRequests: user.pullRequests.totalCount,
  issues: user.issues.totalCount,
  stars: repos.reduce((sum, r) => sum + r.stargazerCount, 0),
  repos: user.repositories.totalCount,
  followers: user.followers.totalCount,
  totalContributions: calendar.totalContributions,
  weeks: calendar.weeks.map((w) => w.contributionDays.map((d) => ({
    date: d.date, count: d.contributionCount, level: LEVELS.indexOf(d.contributionLevel),
  }))),
  languages,
  repoLanguages: Object.fromEntries(repos.map((r) => [r.name, r.primaryLanguage?.name ?? null])),
};

await mkdir(new URL('data/', import.meta.url), { recursive: true });
await writeFile(new URL('data/github.json', import.meta.url), JSON.stringify(data, null, 2));
console.log(`Saved data for ${username} to profile/data/github.json`);
