# Phase 4 human checkpoint

PHASE4ACCEPTED, independently verified by GPT-6 Astra Medium. Workers, resumable progress, history, and retained-source archive lifecycle are complete. All three audit findings are closed; no requested Phase4 work remains. Phase3 remains independently accepted. Root has verified the accepted bindings again and transitions to HUMAN_CHECKPOINT.

The worker and scheduler remain disabled by default. This workflow has made no stage, commit, push, deployment or production write. The final checkpoint is the authorized stopping boundary; Phase5 has not started.

## Evidence and exact diffs

| Artifact | SHA256 |
| --- | --- |
| [Independent Phase4 acceptance](/Users/king/Documents/vertsai/.agent/importer/PHASE_4_ACCEPTANCE.md) | `c4c3fadd28954888560045fdb8b3584c882c2c47001bfdfcc5ec94d67b8ef0b3` |
| [Independent final audit evidence](/Users/king/Documents/vertsai/.agent/importer/PHASE_4_FINAL_AUDIT_EVIDENCE.json) | `6125da5ff032ca68d917b438c5d18630eabb09494eb832543c9ba07934e595e8` |
| [Combined current159-file inventory](/Users/king/Documents/vertsai/.agent/importer/PHASE_4_CHECKPOINT_INVENTORY.json) | `a8764ea90abbbd934a0b80bd749cb46c80c183533e6433f348804ff12174165c` |
| [PHASE_4_CONTRACT.md](/Users/king/Documents/vertsai/.agent/importer/PHASE_4_CONTRACT.md) | `d78d0c35fd22f488f1f1205cd64e21ece91ad885ce4461f368e870ef38cdaa5d` |
| [PHASE_4_CORRECTION_PACKET.md](/Users/king/Documents/vertsai/.agent/importer/PHASE_4_CORRECTION_PACKET.md) | `5f9ead51739b6518195c0c0d52274afe982abf2db4a588b3740878f8200b166d` |
| [PHASE_4_VERIFICATION.json](/Users/king/Documents/vertsai/.agent/importer/PHASE_4_VERIFICATION.json) | `0698834d5dfde783f0add81862b06cae7eb04ad64adc77ee5d1dc727e597d574` |
| [PHASE_4_CANDIDATE.diff](/Users/king/Documents/vertsai/.agent/importer/PHASE_4_CANDIDATE.diff) | `558b32a6ed4a15113aac556101c006ddbdd0812cefa7cd88b5ed1cee7871d57a` |
| [PHASE_4_CORRECTION.diff](/Users/king/Documents/vertsai/.agent/importer/PHASE_4_CORRECTION.diff) | `50629d1351760493c8d743784db382980791e6f037b2d4478d00fdefab70f3e5` |
| [PHASE_4_ROOT_VERIFICATION.json](/Users/king/Documents/vertsai/.agent/importer/PHASE_4_ROOT_VERIFICATION.json) | `9cc1dd7269ba14ae5b6278e69735b475dd170a87390221babb10db0d0c7e8810` |
| [PHASE_4_CHROME_BROWSER_PASS.json](/Users/king/Documents/vertsai/.agent/importer/PHASE_4_CHROME_BROWSER_PASS.json) | `bf7df0a84954b91ef9f6698239086c02974a73908153e8b66e4c72d20dea0ba0` |
| [PHASE_4_CORRECTION_BROWSER_PASS.json](/Users/king/Documents/vertsai/.agent/importer/PHASE_4_CORRECTION_BROWSER_PASS.json) | `f13e76c7f09aa2690d003494fa74c4725daa157557fb7e141db2213c23986d5d` |
| [Final candidate manifest](/Users/king/Documents/vertsai/tests/fixtures/import-phase-4-hashes.json) | `91f54e696783955448030a213a10bbc06677a6a3d94296084206b0d7ce2f2c28` |

HEAD `ffa03c9c743e2684e603d157f5d20ebdfe94a7ad`; staging empty. The combined inventory binds159current files and their hashes. Phase4 complete baseline diff has47reviewfiles; its narrow audit correction diff has13. The frozen [Phase3 checkpoint](/Users/king/Documents/vertsai/.agent/importer/PHASE_3_HUMAN_CHECKPOINT.md) preserves the earlier acceptance and complete historical diff. Unrelated coach/Insights/Calendar work is preserved and excluded from importer attribution.

## Verified gates

| Gate | Result |
| --- | --- |
| phase4-focused | 50/50 |
| focused | 46/46 |
| slice11 | 65/65 |
| slice10 | 120/120 |
| accepted | 196/196 |
| foundations | 211/211 |
| legacy | 179/179 |
| ui-calendar | 270/270 |
| post-authorization-guards | 9/9 |
| engine-security | 258/258 |
| types-final | PASS |
| lint-final | PASS |
| whitespace | PASS |
| full-final | 3294/3295 |

Independent final audit controls also pass: four adapted original reproduction scenarios and nine selected regression/hash controls.

Full suite:3294/3295,525suites,0 cancelled/skipped/todo. The sole failure is the unchanged Account stale-empty fixture at tests/trade-validation.test.ts:768; the fixture omits QuerySnapshot.empty. Account production source and test are unchanged. Six added importer regressions and21 concurrent Insights tests explain the increase from the audited3268 tests; concurrent work remains preserved.

Native installed Chrome desktop and390×844 mobile visual and keyboard tests pass: queued/running/retry/paused/completed/archived states, explicit context/coverage recovery, history20→3 pagination, and source-removal consent. 28screenshots and28 accessibility snapshots are saved. Desktop and Chrome device emulation were tested; a physical phone was not used. Safe synthetic fixture only, no live-data validation; fixture/favicon404 is the sole console error. Temporary windows, device settings and processes were cleaned up.

[Actual Chrome completed-state screenshot](/Users/king/Documents/vertsai/.agent/importer/browser/phase4-chrome-desktop-final-completed.jpg) and [mobile history screenshot](/Users/king/Documents/vertsai/.agent/importer/browser/phase4-chrome-mobile-history-next.jpg). Chrome evidence links every capture and accessibility snapshot.

## Exact Phase 4 files

47reviewfiles:46candidate source/documentation/test/configuration paths plus inventory;17explicit baseline supersessions,112accepted files unchanged. The audited-to-corrected delta is12packet-authorized source paths plus manifest. Original full source/evidence/logs remain in phase4-pre-audit-corrections. Frozen Phase3 acceptance and checkpoint remain unchanged.

| File | Baseline kind | Prior SHA256 | Current SHA256 | Bytes |
| --- | --- | --- | --- | --- |
| [.env.example](/Users/king/Documents/vertsai/.env.example) | explicit-supersession | `b529027f3a825467bb1b622a93cc2454b564e560e04ff129ef64f75520557617` | `a9bd840ecf5f31d7bfe23049ebfe1e978d7b3e4d29306267ab0e186c2edf5376` | 1485 |
| [app/api/internal/import-worker/route.ts](/Users/king/Documents/vertsai/app/api/internal/import-worker/route.ts) | new | `new` | `67f3f7bbeaae5fa8b711552377e58dd7119fcf1cddaac305f2ad95ab5a671faf` | 250 |
| [app/app/trades/import/job-actions.ts](/Users/king/Documents/vertsai/app/app/trades/import/job-actions.ts) | new | `new` | `814449ed0a1d472d78f991e944bc3a8c9b271abc7028c39198932eb9f95b14bd` | 1358 |
| [app/app/trades/import/page.tsx](/Users/king/Documents/vertsai/app/app/trades/import/page.tsx) | explicit-supersession | `978bf041b52907c1e13aea854845a4c8a37df8f4478f0b43e6b924a65c380886` | `3a754669418ad970e18c209f4a0621c5a6d3826d00f8b86413ea97aeb25166c1` | 2992 |
| [components/app/import/GenericTradeImport.tsx](/Users/king/Documents/vertsai/components/app/import/GenericTradeImport.tsx) | explicit-supersession | `ee811cfbbbc2e02b74006115ec5ed09403ef270dd63afaa77cd5c877adb18c4c` | `eaed05d954fe2360ebf80ab1e86ecd47845ce6fd17fe23bf9fec649d5c9ecf20` | 9489 |
| [components/app/import/ImportJobHistory.tsx](/Users/king/Documents/vertsai/components/app/import/ImportJobHistory.tsx) | new | `new` | `fe7292194d6dd0bc6b088e67a71bfd67c28cd12cda9a0f4b58a308fa37c64fdc` | 2844 |
| [components/app/import/ImportSessionRecovery.tsx](/Users/king/Documents/vertsai/components/app/import/ImportSessionRecovery.tsx) | explicit-supersession | `922dbd41f45f4a3c1a86662ef112e9a14783079afdf0a36d8176c327183b8fea` | `5c333259e71626bb923d5d30435eda457d18a9c350503adc198402646d2004bf` | 6025 |
| [components/app/import/ImportSourceRetention.tsx](/Users/king/Documents/vertsai/components/app/import/ImportSourceRetention.tsx) | new | `new` | `1e68be60cf35b53b902a299aee39d77d55f44af2ff3398d4da016077d230e256` | 2611 |
| [components/app/import/TradeImportEntry.tsx](/Users/king/Documents/vertsai/components/app/import/TradeImportEntry.tsx) | explicit-supersession | `29bf87075dd9b40071ec67c54bdd92417b57eae42737b0753c0bfa7c7f27c6d1` | `ec9d27edcf6b4346ea66b7481df9e003b56835e2b2961817745009ba1aa29df6` | 3662 |
| [components/app/import/import-client-port.ts](/Users/king/Documents/vertsai/components/app/import/import-client-port.ts) | explicit-supersession | `36495ec1c46d5552d89e8665191e94ac4dc7b5112f7a160f28f512db19d1c409` | `dfd6893b456d5f33cf70df81a1f7f9c47ccd58aaaad4099bb753d97db520b9f6` | 5799 |
| [components/app/import/import-job-polling.ts](/Users/king/Documents/vertsai/components/app/import/import-job-polling.ts) | new | `new` | `b4b1abd67440da61de463c5f5a0ce0293acb23c9db0e73f04973fb90deb69011` | 2160 |
| [docs/import-phase-4-operations.md](/Users/king/Documents/vertsai/docs/import-phase-4-operations.md) | new | `new` | `a6f4cebb67104e6761e4fa63104cbae5fef8056350536d00784cdc4a6ef6b6a7` | 6627 |
| [docs/import-phase-4.md](/Users/king/Documents/vertsai/docs/import-phase-4.md) | new | `new` | `1e452ed274f982961c4b02bfef4dce767d51620c7268399238faec4e7018e8cf` | 5577 |
| [firestore.indexes.json](/Users/king/Documents/vertsai/firestore.indexes.json) | explicit-supersession | `90b970271d37b90516b9a745fe367445abe00d11be6c41fba6745248f5259f7c` | `47e681a6cc51530faa753a707331db150655cea440179169766ee88ffb0caf05` | 8278 |
| [lib/firestore/import-job-progress.ts](/Users/king/Documents/vertsai/lib/firestore/import-job-progress.ts) | new | `new` | `aa86e4a0ffcd7de5fbe510b95bbf9557429e5d9eeeaf1ff8d8789a53ac137258` | 8105 |
| [lib/firestore/import-jobs.ts](/Users/king/Documents/vertsai/lib/firestore/import-jobs.ts) | explicit-supersession | `686ef1e0dd5b3132a9d65bc7456b8fe22cc2a0fe0adfa3dd5b262db7f7c809f4` | `ef31783c3eaf4782a9f83efcca5060f5d20b9bebf4ff9aa1c9dede3413be1754` | 15975 |
| [lib/firestore/import-sessions.ts](/Users/king/Documents/vertsai/lib/firestore/import-sessions.ts) | explicit-supersession | `8edd79628dbf6d1620cd337ae50d978cb672ae2772502f7d1413017c5660740f` | `c544d479b0a8ec3aa7301d0b9c7019c3425290b6c4d8c4773ae0a0ae023a2f96` | 33324 |
| [lib/firestore/import-source-retention.ts](/Users/king/Documents/vertsai/lib/firestore/import-source-retention.ts) | new | `new` | `10fd218421e7fc5f62f7252befdb065663a37bffe42dbb7836833c20a3340bab` | 8451 |
| [lib/firestore/import-worker-control.ts](/Users/king/Documents/vertsai/lib/firestore/import-worker-control.ts) | new | `new` | `3bddd4ad2caee504362763b7ae39591432bb46975e9e1125d71e3ac48830b585` | 10956 |
| [lib/firestore/import-worker-queue.ts](/Users/king/Documents/vertsai/lib/firestore/import-worker-queue.ts) | new | `new` | `530479e6de7a2e5d42c9e3505c05d68ac37aa745e09c4c5adadcc9951287dcb1` | 3819 |
| [lib/firestore/imports.ts](/Users/king/Documents/vertsai/lib/firestore/imports.ts) | explicit-supersession | `d723cf7b72f1c4446d691f4f04f91be8e82c76ed58992685ce5a149f9600886e` | `b2f51a2659a0c7b7fdac81e251a9facc98c05e4c5c96c5a15ddb881299cd0728` | 5678 |
| [lib/server/import-job-progress.ts](/Users/king/Documents/vertsai/lib/server/import-job-progress.ts) | new | `new` | `f08985ff1484bc638c94255a3a7a6891c5e78f88ab58e36dcd2a23b329ba1550` | 423 |
| [lib/server/import-source-retention.ts](/Users/king/Documents/vertsai/lib/server/import-source-retention.ts) | new | `new` | `7a58e8035a015a1181da16fdc3808988cb1185533b6feed00af7df3d91a3e976` | 355 |
| [lib/server/import-worker.ts](/Users/king/Documents/vertsai/lib/server/import-worker.ts) | new | `new` | `c869f40058667d99ef63cf583a7fe8d47a7211f7d6f18e20171dd6a8b2ac61b2` | 6634 |
| [lib/trading/import/import-ui-labels.ts](/Users/king/Documents/vertsai/lib/trading/import/import-ui-labels.ts) | explicit-supersession | `d5d38cab93d6c73a8b2a5e58dde5cdb31e8cc5e874ca43c9d49fd26f7756aab8` | `03db9bc8611e63b2094b90692abeb929e56c65474ec20176cd479cfa06f53607` | 9193 |
| [lib/trading/import/import-ui-state.ts](/Users/king/Documents/vertsai/lib/trading/import/import-ui-state.ts) | explicit-supersession | `fcfc90187ab784800a66337991d71c593b261abbe49a4911f909203f527a1917` | `979c2eae7d3d931f2fa3ca857b3fdd5b0549ddf99ba6c431dde3789ec338e9da` | 28329 |
| [lib/trading/import/job-progress-contract.ts](/Users/king/Documents/vertsai/lib/trading/import/job-progress-contract.ts) | new | `new` | `40051849ec33968b7585431ea29a3aa9919afbd16f862841afe0201e3661aaec` | 5496 |
| [lib/trading/import/session-archive-contract.ts](/Users/king/Documents/vertsai/lib/trading/import/session-archive-contract.ts) | new | `new` | `7724daed90c329962c0c6a31e1df380e72ce97898205ebf7a5225528617ea024` | 3971 |
| [lib/trading/import/worker-contract.ts](/Users/king/Documents/vertsai/lib/trading/import/worker-contract.ts) | new | `new` | `3c52a175357a00aa70a39cd800cdf51a3ec78bce6393935549f83e5bcfc71c6b` | 8029 |
| [scripts/import-phase-4-ui-preview.mjs](/Users/king/Documents/vertsai/scripts/import-phase-4-ui-preview.mjs) | new | `new` | `141b0a108d1da1d9c715bec6ac337b14c5921af3aabe35fd6b777fed1e0d10e8` | 5070 |
| [scripts/import-worker-schedule.example.json](/Users/king/Documents/vertsai/scripts/import-worker-schedule.example.json) | new | `new` | `8a50a409e641f5756178b2597c8ae8b4e30036b432781eff651fb2038c8faa2b` | 946 |
| [tests/fixtures/import-phase-4-hashes.json](/Users/king/Documents/vertsai/tests/fixtures/import-phase-4-hashes.json) | new-manifest | `new` | `91f54e696783955448030a213a10bbc06677a6a3d94296084206b0d7ce2f2c28` | 30410 |
| [tests/fixtures/import-phase-4-ui-preview.tsx](/Users/king/Documents/vertsai/tests/fixtures/import-phase-4-ui-preview.tsx) | new | `new` | `a0052c647269ce8c0f559f5b5b7210cdd5ac1fba370b3bb6b8246709852ab48c` | 7181 |
| [tests/helpers/import-firestore.ts](/Users/king/Documents/vertsai/tests/helpers/import-firestore.ts) | explicit-supersession | `4e60461de1e8b62a6928f8fba97b10b2bc355c3a6d812e43ef368febf267b81e` | `f484e44285303ffd03b592cf3c273907afd4a7b9696510ee64fda63af6fdcd0a` | 12056 |
| [tests/helpers/import-phase-4.ts](/Users/king/Documents/vertsai/tests/helpers/import-phase-4.ts) | new | `new` | `68a8e5881926af645449f25e70d1b9ee6cfe4b9f7d9256c8678c732710aff26e` | 2354 |
| [tests/import-duplicate-repository.test.ts](/Users/king/Documents/vertsai/tests/import-duplicate-repository.test.ts) | explicit-supersession | `a144a8d5c7ae6265c9e1140e4ccd8d0da9179615eeca25274761559ae515ef6a` | `f7b20012cb494dafa9c502e6167d6c4b67c5d7f483421a5a21b407eaeeb6f6dd` | 23038 |
| [tests/import-phase-3-handoff-repository.test.ts](/Users/king/Documents/vertsai/tests/import-phase-3-handoff-repository.test.ts) | explicit-supersession | `6aff55ab0ec562af4f4d8cd793cafdb000d044082e630b621be5a38d18fe4d08` | `c047cbc59065025de899234eb2c32d3a3918a03d9c07bf99829d8763b921bad2` | 20674 |
| [tests/import-phase-3-session-review.test.ts](/Users/king/Documents/vertsai/tests/import-phase-3-session-review.test.ts) | explicit-supersession | `9a96e9180be0ee3bba585a9025c3438ccc24e47d4619205246cec0f6f2896913` | `5fc1efca382b1526c39afc2a8f5b30ba0770e0a39ee09d07de77e6ed8471a53a` | 55280 |
| [tests/import-phase-3-ui-state.test.ts](/Users/king/Documents/vertsai/tests/import-phase-3-ui-state.test.ts) | explicit-supersession | `0ab79873ec2e5e2d2a8ea1b6ea044a09fb592b14d0a85465ea7d0ea293e8445d` | `aeb3faaa78c5075cdd508460f0583f91ee524962fb130d1f289ba146d3be4e18` | 9988 |
| [tests/import-phase-4-end-to-end.test.ts](/Users/king/Documents/vertsai/tests/import-phase-4-end-to-end.test.ts) | new | `new` | `993e5446526ff3a53508d03a2b964ed2e23cd1378a96f4d38532f33cae786d6e` | 6208 |
| [tests/import-phase-4-hashes.test.ts](/Users/king/Documents/vertsai/tests/import-phase-4-hashes.test.ts) | new | `new` | `6628ecf23ed1cdb0e7a9bbe9050c62389aafb302c7aaa968451f4907d42aca7a` | 4817 |
| [tests/import-phase-4-progress.test.ts](/Users/king/Documents/vertsai/tests/import-phase-4-progress.test.ts) | new | `new` | `e2bbed9f100c00fa79a776fae1dad2414562a2750e54773163c0a9c1ae1370d9` | 12561 |
| [tests/import-phase-4-retention.test.ts](/Users/king/Documents/vertsai/tests/import-phase-4-retention.test.ts) | new | `new` | `327b66ed0de1dace86728028daf949adf640c0405c8bfaf1d4e89d3bdea78b48` | 10932 |
| [tests/import-phase-4-ui.test.ts](/Users/king/Documents/vertsai/tests/import-phase-4-ui.test.ts) | new | `new` | `dd6515c88e4801991363c7f2fa5af617eb14654036125d043dc5026799a58be9` | 10882 |
| [tests/import-phase-4-worker-contract.test.ts](/Users/king/Documents/vertsai/tests/import-phase-4-worker-contract.test.ts) | new | `new` | `fd2f4399782007856216a1a8bb6020a7bd3890f7d2c8e6929a05ffb8c4eaeaa1` | 2328 |
| [tests/import-phase-4-worker-repository.test.ts](/Users/king/Documents/vertsai/tests/import-phase-4-worker-repository.test.ts) | new | `new` | `eaca35b3980d94893453809d0511bae9ddf0c4baea78ac6fb49815408d08e068` | 21056 |
| [tests/import-phase-4-worker-route.test.ts](/Users/king/Documents/vertsai/tests/import-phase-4-worker-route.test.ts) | new | `new` | `4dda510f9ae73a22f85c3f770009036c509955791cf81bf73e8bd0b05310023c` | 3657 |
