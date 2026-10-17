#!/usr/bin/env node
import {applicationDefault, initializeApp} from 'firebase-admin/app';
import {FieldPath, getFirestore} from 'firebase-admin/firestore';

// Manual legacy cleanup only. Every production run is King's call through Nora.
// Usage: node scripts/migrate-import-learning-private.mjs --project PROJECT_ID --dry-run
//        node scripts/migrate-import-learning-private.mjs --project PROJECT_ID --delete
const args = process.argv.slice(2);
if (args.length !== 3 || args[0] !== '--project' || !args[1] || args[1].startsWith('--') || !['--dry-run', '--delete'].includes(args[2])) {
  throw new Error('Expected --project PROJECT_ID followed by --dry-run or --delete');
}
const dryRun = args[2] === '--dry-run';
const db = getFirestore(initializeApp({credential: applicationDefault(), projectId: args[1]}));
const counts = {seedDocs: 0, voterDocs: 0, exposureDocs: 0};
const targets = [
  {group: 'importLearningPrivate', path: /^users\/[^/]+\/importLearningPrivate\/seed$/, count: 'seedDocs'},
  {group: 'voters', path: /^importLearningCohorts\/[^/]+\/voters\/[^/]+$/, count: 'voterDocs'},
  {group: 'exposures', path: /^importLearningCohorts\/[^/]+\/exposures\/[^/]+$/, count: 'exposureDocs'},
];

// Collection-group scans include records whose parent document is absent.
for (const target of targets) {
  let cursor;
  for (;;) {
    let query = db.collectionGroup(target.group).orderBy(FieldPath.documentId()).select().limit(250);
    if (cursor) query = query.startAfter(cursor);
    const page = await query.get();
    if (page.empty) break;
    const docs = page.docs.filter(doc => target.path.test(doc.ref.path));
    if (!dryRun && docs.length) {
      const batch = db.batch();
      for (const doc of docs) batch.delete(doc.ref);
      await batch.commit();
    }
    counts[target.count] += docs.length;
    cursor = page.docs.at(-1);
  }
}
console.log(JSON.stringify({projectId: args[1], dryRun, ...counts}));
