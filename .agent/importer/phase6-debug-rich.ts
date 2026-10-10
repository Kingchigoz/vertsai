import {phase6RichFixture} from '../../tests/helpers/import-phase-6.ts';
import {evaluateGenericImport} from '../../lib/trading/import/generic-evaluation.ts';
const f=phase6RichFixture('reversal'),e=evaluateGenericImport(f.input,2);console.log(JSON.stringify({source:f.source.rows,draft:f.draft,evaluation:{counts:e.counts,diagnostics:e.diagnostics,reconstructionStatus:e.reconstructionStatus,evidence:!!e.evidence}},null,2));
