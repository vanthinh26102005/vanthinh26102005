import { readFile, writeFile, mkdir } from 'node:fs/promises';

const token = process.env.GITHUB_TOKEN;
if (!token) { console.log('No GITHUB_TOKEN, skipping fetch.'); process.exit(0); }
const { username } = JSON.parse(await readFile(new URL('config.json', import.meta.url)));
const query = `query($login:String!){user(login:$login){
  followers{totalCount} pullRequests{totalCount} issues{totalCount}
  repositories(first:100,ownerAffiliations:OWNER,isFork:false,privacy:PUBLIC){totalCount nodes{
    stargazerCount languages(first:20){edges{size node{name}}}}}
  contributionsCollection{totalCommitContributions contributionCalendar{totalContributions
    weeks{contributionDays{date contributionCount}}}}}}`;
const res = await fetch('https://api.github.com/graphql', {
  method: 'POST',
  headers: { authorization: `bearer ${token}`, 'user-agent': 'profile-cards' },
  body: JSON.stringify({ query, variables: { login: username } }),
});
const body = await res.json();
// fail loudly so a bad response never overwrites real cards with sample data
if (!res.ok || body.errors) throw new Error(JSON.stringify(body.errors ?? body));
await mkdir(new URL('data/', import.meta.url), { recursive: true });
await writeFile(new URL('data/github.json', import.meta.url), JSON.stringify(body.data.user));
console.log('Fetched.');
