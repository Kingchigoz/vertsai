import {writeFileSync,readFileSync} from "node:fs";
import {phase5BrowserModel,withFinancialWrites} from "../../tests/helpers/import-phase-5.ts";
await withFinancialWrites(async()=>{const models={desktop:await phase5BrowserModel("desktop"),reversal:await phase5BrowserModel("reversal"),crossDay:await phase5BrowserModel("reversal",readFileSync("tests/fixtures/import-phase-5-reversal.csv","utf8").replace("18.09.2026  09:32","19.09.2026  09:32").replace("18.09.2026  09:31","19.09.2026  09:31"))};writeFileSync(".agent/importer/PHASE_5_BROWSER_MODELS.json",JSON.stringify(models));});
