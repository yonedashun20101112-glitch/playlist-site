'use strict';

const fs = require('fs');
const source = fs.readFileSync('admin.js', 'utf8');
const expected = {
  '花唄': '3vzerJweXcahCRrGl78ohE',
  '愛唄': '7CKNIPYunPhupoNZXdi4GS',
  '自分革命': '3mCsBzXdoYF4wK8ElA49Un',
  '快晴(cover)': '3svqSC2e5BHugSKvQ4QJE4',
  '鳥': '5Ij88F5dK7yib1RoNA8wGV'
};

for (const [title, id] of Object.entries(expected)) {
  if (!source.includes(`[norm('${title}')]:'${id}'`)) throw new Error(`Missing administrator mapping: ${title}`);
}

const start = source.indexOf('async function administratorCandidateV2');
const end = source.indexOf('function classifyMigrationV2', start);
const implementation = source.slice(start, end);
if (!implementation.includes("spotifyApi('/tracks/'")) throw new Error('Track ID lookup does not use the Spotify track API');
if (!implementation.includes("approved:true")) throw new Error('Administrator candidates are not pre-approved');
if (!implementation.includes("selected:candidate")) throw new Error('Spotify metadata is not selected as the migration candidate');
if (/applySpotifyMigration|dryRun:false/.test(implementation)) throw new Error('Administrator lookup must not write to DataBank');
if (!source.includes('const administrator=await administratorCandidateV2(m,target);if(administrator)return administrator')) throw new Error('Administrator candidates are not resolved before existing search results');

console.log('Administrator Spotify track tests passed');
