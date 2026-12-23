import { writeFileSync } from 'node:fs';
import { productionShapedDocumentJson } from './chunk-runtime-browser-acceptance.js';

/** The island with its three far shores, for the throwaway world of `quest-upgrade-run.sh`. */
const path = process.argv[2]; if (path === undefined) throw new Error('quest_upgrade_island_needs_a_path');
writeFileSync(path, productionShapedDocumentJson());
